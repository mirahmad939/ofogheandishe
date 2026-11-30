-- Incremental features for the isolated network D1.
ALTER TABLE network_rooms ADD COLUMN direct_pair_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_network_direct_pair
  ON network_rooms(direct_pair_key)
  WHERE room_type='direct' AND direct_pair_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS network_message_attachments (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES network_messages(id) ON DELETE CASCADE,
  attachment_type TEXT NOT NULL CHECK (attachment_type IN ('file','voice')),
  object_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 600),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_network_attachment_message ON network_message_attachments(message_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_network_poll_option_pair ON network_poll_options(id,poll_id);
