CREATE TABLE IF NOT EXISTS alliance_carriage_visits (
  owner_uid TEXT NOT NULL,
  city_id TEXT NOT NULL CHECK (city_id IN ('wei', 'shu', 'wu')),
  shop_id TEXT NOT NULL,
  PRIMARY KEY (owner_uid, city_id, shop_id)
);
