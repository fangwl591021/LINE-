CREATE TABLE IF NOT EXISTS store_venue_qr_settings (
  shop_id TEXT PRIMARY KEY REFERENCES store_shop_stores(id),
  code TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL DEFAULT '',
  latitude REAL CHECK(latitude BETWEEN -90 AND 90),
  longitude REAL CHECK(longitude BETWEEN -180 AND 180),
  radius INTEGER NOT NULL CHECK(radius BETWEEN 30 AND 300),
  discount_percent INTEGER NOT NULL CHECK(discount_percent BETWEEN 0 AND 100),
  gift_points INTEGER NOT NULL CHECK(gift_points BETWEEN 0 AND 1000000),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  version INTEGER NOT NULL CHECK(version > 0),
  CHECK((latitude IS NULL) = (longitude IS NULL)),
  CHECK(enabled=0 OR (latitude IS NOT NULL AND (discount_percent>0 OR gift_points>0)))
);

CREATE TABLE IF NOT EXISTS store_venue_qr_receipts (
  request_id TEXT PRIMARY KEY,
  cashier_id TEXT NOT NULL UNIQUE,
  shop_id TEXT NOT NULL REFERENCES store_shop_stores(id),
  owner_id TEXT NOT NULL,
  buyer_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL CHECK(mode IN ('reward','redeem')),
  amount INTEGER NOT NULL CHECK(amount >= 0),
  points INTEGER NOT NULL CHECK(points > 0),
  settings_version INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  gift_day TEXT,
  failed_reason TEXT,
  CHECK((mode='reward' AND gift_day IS NOT NULL AND amount=0) OR
        (mode='redeem' AND gift_day IS NULL AND amount>=points))
);

CREATE UNIQUE INDEX IF NOT EXISTS store_venue_qr_gift_per_day
ON store_venue_qr_receipts(shop_id,customer_id,gift_day) WHERE gift_day IS NOT NULL;

CREATE INDEX IF NOT EXISTS store_venue_qr_recent_receipts
ON store_venue_qr_receipts(shop_id,owner_id,created_at DESC);
