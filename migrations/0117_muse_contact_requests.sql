-- Only explicit contact requests. Never join a visitor stamp to an identity.
CREATE TABLE muse_contact_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender TEXT NOT NULL,
  recipient TEXT NOT NULL,
  workspace TEXT NOT NULL,
  revision TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('card','shop','product','post')),
  resource TEXT NOT NULL,
  subject TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('card','interest')),
  display_name TEXT NOT NULL,
  card_id TEXT NOT NULL,
  consent TEXT NOT NULL CHECK(consent='contact-v1'),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  seen INTEGER NOT NULL DEFAULT 0,
  notified INTEGER NOT NULL DEFAULT 0,
  CHECK(sender<>recipient)
);
CREATE INDEX muse_contact_receiver ON muse_contact_requests(recipient,id);
CREATE INDEX muse_contact_sender ON muse_contact_requests(sender,created_at);
CREATE INDEX muse_contact_notify ON muse_contact_requests(revision,notified,id);
CREATE INDEX muse_contact_expiry ON muse_contact_requests(created_at);
