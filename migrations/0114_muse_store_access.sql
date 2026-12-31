-- Preserve explicit grants and denials. Role-based connections must lose
-- access when a full store becomes a redemption-only account.
ALTER TABLE muse_tokens ADD COLUMN requires_vendor INTEGER NOT NULL DEFAULT 0 CHECK(requires_vendor IN (0,1));
