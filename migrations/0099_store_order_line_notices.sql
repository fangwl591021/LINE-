-- Keep the existing effective-owner view on installations that support identity
-- consolidation. A standalone installation uses its shop's registered owner.
CREATE VIEW IF NOT EXISTS store_effective_owners AS
  SELECT id AS shop_id, owner_uid AS original_owner_uid, owner_uid AS manager_uid FROM store_shop_stores;

CREATE TABLE IF NOT EXISTS store_order_line_notices (
  order_id TEXT PRIMARY KEY,
  owner_uid TEXT NOT NULL,
  shop_label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  lease_until INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  target_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','skipped','failed'))
);
CREATE INDEX IF NOT EXISTS store_order_line_notices_pending
  ON store_order_line_notices(due_at,order_id) WHERE status='pending';

-- The order and its notice are committed together. Existing orders are not backfilled.
CREATE TRIGGER IF NOT EXISTS store_order_line_notice_on_insert
AFTER INSERT ON store_commerce_orders
WHEN NEW.payment_status!='cancelled'
BEGIN
  INSERT INTO store_order_line_notices(order_id,owner_uid,shop_label,created_at,due_at)
  SELECT NEW.id,u.line_id,coalesce(nullif(substr(trim(s.name),1,18),''),'您的店家'),unixepoch('now'),unixepoch('now')
  FROM store_shop_stores s JOIN store_effective_owners e ON e.shop_id=s.id JOIN users u ON u.line_id=e.manager_uid
  WHERE s.id=NEW.shop_id AND s.status='active' AND lower(trim(u.role)) IN ('store','店長')
    AND length(u.line_id)=33 AND substr(u.line_id,1,1)='U'
    AND lower(substr(u.line_id,2)) NOT GLOB '*[^0-9a-f]*';
END;
