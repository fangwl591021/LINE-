-- Formal confirmation events for bonus order sequences. Confirmation only
-- creates review_required bonus_transactions; it never creates a statement,
-- confirms a deal, or pays anything. Linking a confirmed batch into
-- settlement is a later step, not this migration.
CREATE TABLE IF NOT EXISTS bonus_order_sequence_confirm_events (
 event_id TEXT PRIMARY KEY,
 batch_id TEXT NOT NULL,
 request_key TEXT NOT NULL UNIQUE,
 -- version is the draft version for confirmed events. A cancellation
 -- carries 0: it cancels a request key and is not tied to a draft version.
 version INTEGER NOT NULL CHECK(version >= 0),
 preview_token TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('confirmed','cancelled')),
 receipts_json TEXT NOT NULL,
 result_json TEXT NOT NULL,
 reason TEXT NOT NULL DEFAULT '',
 recorded_by TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 UNIQUE(batch_id, request_key)
);
CREATE INDEX IF NOT EXISTS bonus_sequence_confirm_batch ON bonus_order_sequence_confirm_events(batch_id, recorded_at);
CREATE INDEX IF NOT EXISTS bonus_sequence_confirm_status ON bonus_order_sequence_confirm_events(batch_id, status);
