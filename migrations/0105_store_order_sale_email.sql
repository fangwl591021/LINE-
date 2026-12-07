CREATE TABLE IF NOT EXISTS store_order_email_settings (
  shop_id TEXT PRIMARY KEY REFERENCES store_shop_stores(id),
  owner_uid TEXT NOT NULL,
  email TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS store_order_sale_email_jobs (
  order_id TEXT NOT NULL REFERENCES store_commerce_orders(id),
  audience TEXT NOT NULL CHECK(audience IN ('merchant','buyer')),
  recipient_uid TEXT NOT NULL,
  settings_version INTEGER,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','submitted','skipped','failed','uncertain')),
  due_at INTEGER NOT NULL,
  attempted_at INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  delivery_reference TEXT,
  PRIMARY KEY(order_id,audience)
);

CREATE INDEX IF NOT EXISTS store_order_sale_email_pending
  ON store_order_sale_email_jobs(due_at,order_id) WHERE state='pending';
CREATE INDEX IF NOT EXISTS store_order_sale_email_sending
  ON store_order_sale_email_jobs(attempted_at) WHERE state='sending';

-- All three payment paths create a pending order and later mark it paid.
CREATE TRIGGER IF NOT EXISTS store_order_sale_email_on_paid
AFTER UPDATE OF payment_status ON store_commerce_orders
WHEN NEW.payment_status='paid' AND OLD.payment_status!='paid'
  AND NEW.points_status IN ('none','debited')
BEGIN
  INSERT INTO store_order_sale_email_jobs(order_id,audience,recipient_uid,settings_version,due_at)
  SELECT NEW.id,r.audience,r.uid,r.version,unixepoch('now')
  FROM (
    SELECT 'merchant' AS audience,c.owner_uid AS uid,c.version FROM store_order_email_settings c
    JOIN store_shop_stores s ON s.id=c.shop_id AND s.owner_uid=c.owner_uid
    WHERE c.shop_id=NEW.shop_id AND c.email!=''
    UNION ALL
    SELECT 'buyer',NEW.buyer_uid,NULL
    WHERE CASE WHEN json_valid(NEW.snapshot_json) THEN
      coalesce(json_extract(NEW.snapshot_json,'$.buyer.email'),'')!='' ELSE 0 END
  ) AS r WHERE NOT EXISTS (
    SELECT 1 FROM store_shopline_orders p JOIN store_shopline_accounts a
      ON a.shop_id=p.shop_id AND a.version=p.account_version
    WHERE p.order_id=NEW.id AND a.environment='sandbox'
  )
  ON CONFLICT(order_id,audience) DO NOTHING;
END;
