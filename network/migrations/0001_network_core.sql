-- Association network core schema. Apply only to a dedicated/test D1 database.
-- Do NOT apply to the existing ofogheandishe-cms database before a reviewed migration plan.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS network_bootstrap (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0,1)),
  completed_at TEXT
);
INSERT OR IGNORE INTO network_bootstrap(id,completed) VALUES(1,0);

CREATE TABLE IF NOT EXISTS network_users (
  id TEXT PRIMARY KEY,
  email_normalized TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  account_status TEXT NOT NULL DEFAULT 'invited'
    CHECK (account_status IN ('invited','active','suspended','closed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS network_invitations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES network_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  created_by TEXT REFERENCES network_users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_network_invitation_expiry ON network_invitations(expires_at);

CREATE TABLE IF NOT EXISTS network_roles (
  id TEXT PRIMARY KEY,
  role_key TEXT NOT NULL UNIQUE,
  title_fa TEXT NOT NULL,
  is_system_role INTEGER NOT NULL DEFAULT 0 CHECK (is_system_role IN (0,1))
);

CREATE TABLE IF NOT EXISTS network_permissions (
  id TEXT PRIMARY KEY,
  permission_key TEXT NOT NULL UNIQUE,
  description_fa TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS network_role_permissions (
  role_id TEXT NOT NULL REFERENCES network_roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES network_permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- Role assignment can be global or scoped to a specific committee.
CREATE TABLE IF NOT EXISTS network_user_roles (
  user_id TEXT NOT NULL REFERENCES network_users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES network_roles(id) ON DELETE RESTRICT,
  scope_type TEXT NOT NULL DEFAULT 'global'
    CHECK (scope_type IN ('global','committee')),
  scope_id TEXT NOT NULL DEFAULT '',
  granted_by TEXT REFERENCES network_users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role_id, scope_type, scope_id)
);

CREATE TABLE IF NOT EXISTS network_login_attempts (
  key_hash TEXT PRIMARY KEY,
  window_started TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0)
);

CREATE TABLE IF NOT EXISTS network_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES network_users(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL UNIQUE,
  csrf_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT,
  user_agent_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_network_sessions_user ON network_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_network_sessions_expiry ON network_sessions(expires_at);

CREATE TABLE IF NOT EXISTS network_committees (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_by TEXT REFERENCES network_users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS network_committee_members (
  committee_id TEXT NOT NULL REFERENCES network_committees(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES network_users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'member'
    CHECK (member_role IN ('member','secretary','moderator')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  appointed_by TEXT REFERENCES network_users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (committee_id, user_id)
);

CREATE TABLE IF NOT EXISTS network_rooms (
  id TEXT PRIMARY KEY,
  room_type TEXT NOT NULL CHECK (room_type IN ('committee','group','direct')),
  title TEXT NOT NULL DEFAULT '',
  committee_id TEXT REFERENCES network_committees(id) ON DELETE CASCADE,
  created_by TEXT REFERENCES network_users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((room_type = 'committee' AND committee_id IS NOT NULL)
      OR (room_type != 'committee' AND committee_id IS NULL))
);

CREATE TABLE IF NOT EXISTS network_room_members (
  room_id TEXT NOT NULL REFERENCES network_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES network_users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'member'
    CHECK (member_role IN ('member','moderator')),
  joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS network_messages (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES network_rooms(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES network_users(id) ON DELETE RESTRICT,
  body TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text'
    CHECK (message_type IN ('text','system')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  edited_at TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_network_messages_room_time
  ON network_messages(room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS network_polls (
  id TEXT PRIMARY KEY,
  committee_id TEXT REFERENCES network_committees(id) ON DELETE CASCADE,
  room_id TEXT REFERENCES network_rooms(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','closed')),
  visibility TEXT NOT NULL DEFAULT 'members'
    CHECK (visibility IN ('public','members','committee')),
  created_by TEXT REFERENCES network_users(id) ON DELETE SET NULL,
  opens_at TEXT,
  closes_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS network_poll_options (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL REFERENCES network_polls(id) ON DELETE CASCADE,
  option_text TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS network_poll_votes (
  poll_id TEXT NOT NULL REFERENCES network_polls(id) ON DELETE CASCADE,
  option_id TEXT NOT NULL REFERENCES network_poll_options(id) ON DELETE CASCADE,
  voter_id TEXT NOT NULL REFERENCES network_users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (poll_id, voter_id)
);
CREATE INDEX IF NOT EXISTS idx_network_votes_option ON network_poll_votes(option_id);

CREATE TABLE IF NOT EXISTS network_audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES network_users(id) ON DELETE SET NULL,
  action_key TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_network_audit_time ON network_audit_log(created_at DESC);

-- Seed stable system roles and initial permission vocabulary.
INSERT OR IGNORE INTO network_roles(id,role_key,title_fa,is_system_role) VALUES
  ('role-super-admin','super_admin','مدیر اصلی',1),
  ('role-system-admin','system_admin','مدیر سامانه',1),
  ('role-membership-admin','membership_admin','مدیر عضویت',1),
  ('role-committee-manager','committee_manager','مدیر کمیته',1),
  ('role-committee-secretary','committee_secretary','دبیر کمیته',1),
  ('role-member','member','عضو',1);

INSERT OR IGNORE INTO network_permissions(id,permission_key,description_fa) VALUES
  ('perm-system-manage','system.manage','مدیریت تنظیمات سامانه'),
  ('perm-admins-manage','admins.manage','انتصاب و تعلیق مدیران'),
  ('perm-roles-manage','roles.manage','مدیریت نقش‌ها و مجوزها'),
  ('perm-members-manage','members.manage','مدیریت عضویت‌ها'),
  ('perm-committees-manage','committees.manage','مدیریت کمیته‌ها'),
  ('perm-committee-members-manage','committee_members.manage','مدیریت اعضای کمیته در محدوده مجاز'),
  ('perm-room-moderate','rooms.moderate','مدیریت اتاق در محدوده مجاز'),
  ('perm-messages-send','messages.send','ارسال پیام در اتاق مجاز'),
  ('perm-polls-manage','polls.manage','مدیریت نظرسنجی در محدوده مجاز'),
  ('perm-polls-vote','polls.vote','شرکت در نظرسنجی مجاز'),
  ('perm-audit-read','audit.read','مشاهده گزارش ممیزی');

-- Only super_admin receives unrestricted system permissions by default.
INSERT OR IGNORE INTO network_role_permissions(role_id,permission_id)
SELECT 'role-super-admin', id FROM network_permissions;

-- Delegated roles are scoped; the API must also enforce the scope_id on every request.
INSERT OR IGNORE INTO network_role_permissions(role_id,permission_id)
SELECT 'role-committee-manager', id FROM network_permissions
WHERE permission_key IN ('committee_members.manage','rooms.moderate','messages.send','polls.manage','polls.vote');
INSERT OR IGNORE INTO network_role_permissions(role_id,permission_id)
SELECT 'role-committee-secretary', id FROM network_permissions
WHERE permission_key IN ('rooms.moderate','messages.send','polls.manage','polls.vote');
INSERT OR IGNORE INTO network_role_permissions(role_id,permission_id)
SELECT 'role-member', id FROM network_permissions
WHERE permission_key IN ('messages.send','polls.vote');

INSERT OR IGNORE INTO network_role_permissions(role_id,permission_id)
SELECT 'role-system-admin', id FROM network_permissions
WHERE permission_key NOT IN ('system.manage','admins.manage','roles.manage');
INSERT OR IGNORE INTO network_role_permissions(role_id,permission_id)
SELECT 'role-membership-admin', id FROM network_permissions
WHERE permission_key IN ('members.manage');
