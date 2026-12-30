-- LINE- only. workspace_id on the wire is always store_shop_stores.id.
-- No row = disabled. Keep the entitlement and its complete binding history together.
CREATE TABLE muse_tokens (
  workspace_id TEXT PRIMARY KEY NOT NULL REFERENCES store_shop_stores(id),
  owner_uid TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  changed_by TEXT NOT NULL,
  binding_id TEXT UNIQUE,
  token_hash TEXT UNIQUE CHECK(token_hash IS NULL OR length(token_hash)=64),
  scopes TEXT CHECK(scopes IN ('bind','tasks:claim tasks:complete')),
  issued_by TEXT, issued_at INTEGER, bound_at INTEGER, revoked_at INTEGER, revoked_by TEXT,
  expires_at INTEGER,
  audit_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(audit_json)),
  CHECK(token_hash IS NULL OR (enabled=1 AND issued_by=owner_uid AND binding_id IS NOT NULL
    AND scopes IS NOT NULL AND expires_at IS NOT NULL AND revoked_at IS NULL))
);
CREATE TABLE muse_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES store_shop_stores(id),
  type TEXT NOT NULL CHECK(type IN ('echo_test','daily_briefing','low_stock_alert','product_copy','promo_copy','cs_reply_draft')),
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','claimed','pending_approval','completed','approved','rejected','failed')),
  priority INTEGER NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 9),
  claim_token TEXT CHECK(claim_token IS NULL OR length(claim_token)=64), -- hash only
  lease_expires_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
  audit_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(audit_json)),
  claims_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(claims_json)),
  claimed_by TEXT,
  result_json TEXT CHECK(result_json IS NULL OR json_valid(result_json)),
  created_by TEXT NOT NULL,
  completed_at INTEGER,
  reviewed_by TEXT,
  reviewed_at INTEGER,
  review_note TEXT,
  adopted_copy TEXT,
  execution_result TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER NOT NULL,
  CHECK((status='claimed')=(lease_expires_at IS NOT NULL)),
  CHECK((status='approved')=(adopted_copy IS NOT NULL)),
  CHECK(status NOT IN ('pending_approval','approved','rejected') OR type IN ('product_copy','promo_copy','cs_reply_draft'))
);
CREATE INDEX muse_queue ON muse_tasks(workspace_id,status,priority DESC,created_at,id);
CREATE INDEX muse_history ON muse_tasks(workspace_id,created_at DESC,id DESC);
CREATE INDEX muse_leases ON muse_tasks(lease_expires_at) WHERE status='claimed';
CREATE INDEX muse_expiry ON muse_tasks(expires_at) WHERE status IN ('pending','claimed','pending_approval');


-- Record successful state changes in the same transaction. Do not log any credentials.
CREATE TRIGGER muse_state_history AFTER UPDATE OF status ON muse_tasks
WHEN NEW.status <> OLD.status
BEGIN
  UPDATE muse_tasks SET audit_json=json_insert(audit_json,'$[#]',json_object(
    'from',OLD.status,'to',NEW.status,'at',NEW.updated_at,'reason',NEW.execution_result,
    'attempt',NEW.attempts,'binding_id',NEW.claimed_by,'reviewer',NEW.reviewed_by))
  WHERE id=NEW.id;
END;
CREATE TRIGGER muse_binding_history AFTER UPDATE OF enabled,token_hash,revoked_at ON muse_tokens
BEGIN
  UPDATE muse_tokens SET audit_json=json_insert(audit_json,'$[#]',json_object(
    'event',CASE WHEN NEW.enabled=0 THEN 'disabled'
      WHEN OLD.enabled=0 OR OLD.owner_uid<>NEW.owner_uid THEN 'enabled'
      WHEN NEW.revoked_at IS NOT NULL THEN 'revoked'
      WHEN NEW.scopes='bind' THEN 'issued' ELSE 'bound' END,
    'by',NEW.changed_by,'at',unixepoch(),'binding_id',NEW.binding_id,
    'previous_binding',OLD.binding_id,'owner',NEW.owner_uid,'expires_at',NEW.expires_at))
  WHERE workspace_id=NEW.workspace_id;
END;
