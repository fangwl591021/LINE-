-- A new phone pairing never inherits the previous connector's opt-in.
CREATE TABLE muse_shop_access (
  binding_id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, owner_uid TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  reminder TEXT NOT NULL CHECK(reminder IN ('off','muse','line')),
  revision TEXT NOT NULL, updated_at INTEGER NOT NULL,
  last_order INTEGER NOT NULL DEFAULT 0, shipping INTEGER NOT NULL DEFAULT 0,
  waiting INTEGER NOT NULL DEFAULT 0, checked_at INTEGER NOT NULL DEFAULT 0,
  delivery TEXT NOT NULL DEFAULT '',
  sent_day TEXT NOT NULL DEFAULT '', audit_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX muse_shop_delivery ON muse_shop_access(reminder,enabled,sent_day);
CREATE TABLE muse_product_drafts (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, owner_uid TEXT NOT NULL,
  binding_id TEXT NOT NULL, request_key TEXT NOT NULL, content TEXT NOT NULL CHECK(json_valid(content)),
  status TEXT NOT NULL CHECK(status IN ('pending_approval','approved','rejected')),
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, reviewed_at INTEGER,
  review_note TEXT, product_id TEXT, final_product TEXT,
  UNIQUE(binding_id,request_key)
);
CREATE INDEX muse_product_review ON muse_product_drafts(workspace_id,binding_id,status,created_at);
