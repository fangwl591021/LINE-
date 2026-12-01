CREATE TABLE IF NOT EXISTS store_order_buyer_line_notices (
  order_id TEXT PRIMARY KEY,
  retry_key TEXT NOT NULL UNIQUE,
  buyer_uid TEXT NOT NULL,
  shop_label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  lease_until INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  target_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','skipped','failed'))
);
CREATE INDEX IF NOT EXISTS store_order_buyer_line_notices_pending
  ON store_order_buyer_line_notices(due_at,order_id) WHERE status='pending';

-- This also shares the seller notice's checkout scope. It only runs for new jobs.
CREATE TRIGGER IF NOT EXISTS store_order_buyer_line_notice_on_insert
AFTER INSERT ON store_order_line_notices
BEGIN
  INSERT INTO store_order_buyer_line_notices(order_id,retry_key,buyer_uid,shop_label,created_at,due_at)
  SELECT NEW.order_id,lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||
    '-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
    o.buyer_uid,NEW.shop_label,NEW.created_at,NEW.due_at
  FROM store_commerce_orders o JOIN users u ON u.line_id=o.buyer_uid
  WHERE o.id=NEW.order_id AND length(o.buyer_uid)=33 AND substr(o.buyer_uid,1,1)='U'
    AND lower(substr(o.buyer_uid,2)) NOT GLOB '*[^0-9a-f]*';
END;
