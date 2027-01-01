-- Optional private suggestion. Existing requests stay untouched and expire as before.
ALTER TABLE muse_contact_requests ADD COLUMN reply_draft TEXT;
