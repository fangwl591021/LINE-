-- Count at ingestion, never while checking reminders. No viewer identifier in rollups.
ALTER TABLE muse_radar_events ADD COLUMN resource TEXT NOT NULL DEFAULT '';
CREATE TABLE muse_radar_rollup (
  revision TEXT NOT NULL,
  kind TEXT NOT NULL,
  resource TEXT NOT NULL,
  total INTEGER NOT NULL,
  recent INTEGER NOT NULL,
  last_id INTEGER NOT NULL,
  PRIMARY KEY(revision,kind,resource)
);
-- An event arriving during migration is either picked up here or by the trigger.
CREATE TRIGGER muse_radar_capture AFTER INSERT ON muse_radar_events
BEGIN
  INSERT INTO muse_radar_rollup(revision,kind,resource,total,recent,last_id)
  VALUES(NEW.revision,NEW.kind,NEW.resource,1,1,NEW.id)
  ON CONFLICT(revision,kind,resource) DO UPDATE SET
    total=total+1,
    recent=CASE WHEN last_id>coalesce((SELECT json_extract(nullif(g.radar_cursor,''),'$[3]')
      FROM muse_shop_access g WHERE g.revision=NEW.revision),0) THEN recent+1 ELSE 1 END,
    last_id=NEW.id;
END;
-- Old stamps cannot identify their source item. Preserve the retained counts only.
INSERT INTO muse_radar_rollup(revision,kind,resource,total,recent,last_id)
SELECT e.revision,e.kind,e.resource,count(*),
  sum(e.id>coalesce(json_extract(nullif(g.radar_cursor,''),'$[3]'),0)),max(e.id)
FROM muse_radar_events e JOIN muse_shop_access g ON e.revision=g.revision
GROUP BY e.revision,e.kind,e.resource
ON CONFLICT(revision,kind,resource) DO UPDATE SET
  total=excluded.total,recent=excluded.recent,last_id=excluded.last_id;
