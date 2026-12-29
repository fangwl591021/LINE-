-- Private, immutable merchant proposals. Only approved campaign snapshots are public.
CREATE TABLE pp_envelope_offers (
  id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, owner TEXT NOT NULL, store_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('product','coupon')), product_id TEXT, image_url TEXT,
  name TEXT NOT NULL, terms TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
  expires INTEGER NOT NULL, created INTEGER NOT NULL, withdrawn INTEGER
);
CREATE INDEX pp_envelope_offer_provider ON pp_envelope_offers(shop_id,owner,created);
CREATE INDEX pp_envelope_offer_available ON pp_envelope_offers(withdrawn,expires);
