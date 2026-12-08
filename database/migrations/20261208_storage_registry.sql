-- Storage registry with a no-card external-link provider.
-- Additive only: does not alter existing CMS or campaign records.
CREATE TABLE IF NOT EXISTS storage_providers (
  id TEXT PRIMARY KEY,
  provider_key TEXT NOT NULL UNIQUE,
  provider_type TEXT NOT NULL CHECK(provider_type IN ('r2','podcast_host','video_host','s3_compatible','external')),
  display_name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  priority INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO storage_providers
  (id, provider_key, provider_type, display_name, enabled, priority)
VALUES
  ('provider-cloudflare-r2', 'cloudflare-r2', 'r2', 'Cloudflare R2 (optional)', 0, 10),
  ('provider-external-links', 'external-links', 'external', 'پیوندهای میزبان بیرونی (بدون کارت)', 1, 20);

CREATE TABLE IF NOT EXISTS media_storage_locations (
  id TEXT PRIMARY KEY,
  media_id TEXT NOT NULL UNIQUE REFERENCES media(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL REFERENCES storage_providers(id),
  bucket_name TEXT NOT NULL,
  object_key TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','private')),
  public_url TEXT NOT NULL DEFAULT '',
  is_primary INTEGER NOT NULL DEFAULT 1 CHECK(is_primary IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_media_storage_provider ON media_storage_locations(provider_id, visibility, created_at);

CREATE TABLE IF NOT EXISTS storage_events (
  id TEXT PRIMARY KEY,
  provider_id TEXT REFERENCES storage_providers(id),
  event_type TEXT NOT NULL,
  object_key TEXT NOT NULL DEFAULT '',
  bytes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('ok','error')),
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_storage_events_created ON storage_events(created_at DESC);
