-- Independent of the reminder cursor. Boundary positions refer to events, never to visitors.
ALTER TABLE muse_shop_access ADD COLUMN last_event_cursor TEXT NOT NULL DEFAULT '';
