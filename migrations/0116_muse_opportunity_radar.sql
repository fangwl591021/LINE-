-- Views and confirmed shop interest only. The pairing revision isolates re-grants.
CREATE TABLE muse_radar_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  revision TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('card','shop','product','post','shop_interest')),
  stamp TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX muse_radar_events_delta ON muse_radar_events(revision,id);
CREATE INDEX muse_radar_events_recent ON muse_radar_events(revision,stamp,created_at);
CREATE INDEX muse_radar_events_age ON muse_radar_events(created_at);
ALTER TABLE muse_shop_access ADD COLUMN radar_cursor TEXT NOT NULL DEFAULT '';
-- Establish a watermark without notifying on pre-release likes or interests.
UPDATE muse_shop_access SET radar_cursor=json_array(
  coalesce((SELECT max(rowid) FROM card_social_likes),0),
  coalesce((SELECT max(like_id) FROM exchange_zone_post_likes),0),
  coalesce((SELECT max(interest_id) FROM ai_match_interests),0),
  coalesce((SELECT max(id) FROM muse_radar_events),0))
WHERE enabled=1 AND reminder='muse' AND radar_cursor='';
