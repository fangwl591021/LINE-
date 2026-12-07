CREATE TABLE IF NOT EXISTS friend_invite_short_links (
  code TEXT PRIMARY KEY,
  ticket TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL
);
