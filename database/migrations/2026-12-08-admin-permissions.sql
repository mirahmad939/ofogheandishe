-- Add delegated administration for Ofogh Andisheh.
-- Safe additive migration: preserves existing users and content.
ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS user_permissions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL CHECK(permission IN ('site','campaigns')),
  PRIMARY KEY(user_id, permission)
);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
