CREATE TABLE IF NOT EXISTS line_recon_actors (
  line_uid TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('reviewer','assistant'))
);

CREATE TABLE IF NOT EXISTS line_recon_sessions (
  line_uid TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS line_recon_updates (
  message_id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  actor_uid TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('photo','edit')),
  at_ms INTEGER NOT NULL,
  data_json TEXT CHECK(data_json IS NULL OR json_valid(data_json))
);
CREATE INDEX IF NOT EXISTS line_recon_updates_month ON line_recon_updates(month,kind,at_ms DESC);
CREATE INDEX IF NOT EXISTS line_recon_updates_usage ON line_recon_updates(actor_uid,kind,at_ms);
