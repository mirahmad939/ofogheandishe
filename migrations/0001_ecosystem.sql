-- Ofogh Andisheh Ecosystem v1.0 initial schema
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ecosystem_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS modules (
  id TEXT PRIMARY KEY,
  title_fa TEXT NOT NULL,
  description_fa TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','maintenance','disabled')),
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','private')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','invited')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  title_fa TEXT NOT NULL,
  description_fa TEXT NOT NULL DEFAULT '',
  is_system INTEGER NOT NULL DEFAULT 0 CHECK(is_system IN (0,1))
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  UNIQUE(module_id, action)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  module_id TEXT REFERENCES modules(id) ON DELETE CASCADE,
  granted_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id, role_id, module_id)
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY(role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  module_id TEXT REFERENCES modules(id),
  ip_hash TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS content_items (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users(id),
  type TEXT NOT NULL DEFAULT 'article',
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(module_id, slug)
);

CREATE TABLE IF NOT EXISTS media_objects (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  uploader_id TEXT REFERENCES users(id),
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('public','private')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_expiry ON sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_content_module_status_date ON content_items(module_id,status,published_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_roles_user ON user_roles(user_id,module_id);

INSERT OR IGNORE INTO modules(id,title_fa,description_fa,status,visibility) VALUES
('core-platform','پلتفرم مرکزی','هویت، مدیریت، مجوزها و درگاه یکپارچه','active','public'),
('media-publishing','رسانه و نشر','خبر، مقاله، پادکست و رسانه‌های دیداری و شنیداری','active','public'),
('learning-library','آموزش و کتابخانه','منابع دانشی، دوره‌ها و محتوای آموزشی','active','public'),
('public-services','خدمات عمومی','میز خدمت، درخواست‌ها و خدمات عام‌المنفعه','active','public'),
('marketplace','بازارچه و نیازمندی‌ها','آگهی‌ها، کسب‌وکارها و خدمات محلی','active','public'),
('civic-projects','پروژه‌ها و مشارکت اجتماعی','طرح‌ها، داوطلبی و مشارکت عمومی','active','public'),
('association-network','شبکه انجمن‌ها و گروه‌ها','فضاهای مستقل انجمن‌ها و گروه‌ها','active','public'),
('utility-apps','ابزارهای کاربردی','اپلیکیشن‌های تخصصی و ابزارهای روزمره','active','public');

INSERT OR IGNORE INTO roles(id,name,title_fa,description_fa,is_system) VALUES
('role-superadmin','superadmin','مدیرکل زیست‌بوم','مدیریت سراسری و ایجاد مدیران',1),
('role-platform-admin','platform_admin','مدیر پلتفرم','مدیریت هسته و تنظیمات',1),
('role-module-admin','module_admin','مدیر بخش','مدیریت بخش‌های واگذارشده',1),
('role-editor','editor','مدیر محتوا','مدیریت محتوای مجاز',1),
('role-member','member','عضو','استفاده از خدمات عمومی',1);

INSERT OR IGNORE INTO permissions(id,module_id,action)
SELECT id || ':' || action, id, action FROM modules
CROSS JOIN (SELECT 'view' action UNION ALL SELECT 'manage' UNION ALL SELECT 'publish' UNION ALL SELECT 'users' UNION ALL SELECT 'settings');

INSERT OR IGNORE INTO role_permissions(role_id,permission_id)
SELECT 'role-superadmin', id FROM permissions;

-- Least-privilege default grants
INSERT OR IGNORE INTO role_permissions(role_id,permission_id)
SELECT 'role-platform-admin', id FROM permissions WHERE action IN ('view','manage','publish','users','settings');

INSERT OR IGNORE INTO role_permissions(role_id,permission_id)
SELECT 'role-module-admin', id FROM permissions WHERE action IN ('view','manage','publish');

INSERT OR IGNORE INTO role_permissions(role_id,permission_id)
SELECT 'role-editor', id FROM permissions WHERE action IN ('view','publish');

INSERT OR IGNORE INTO role_permissions(role_id,permission_id)
SELECT 'role-member', id FROM permissions WHERE action='view';
