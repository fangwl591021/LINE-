CREATE TABLE store_shopline_accounts (
 shop_id TEXT NOT NULL REFERENCES store_shop_stores(id),
 owner_uid TEXT NOT NULL,
 version INTEGER NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','production')),
 merchant_id TEXT NOT NULL,
 credentials TEXT NOT NULL,
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 created_at TEXT NOT NULL,
 PRIMARY KEY(shop_id,version)
);
CREATE INDEX store_shopline_accounts_merchant ON store_shopline_accounts(environment,merchant_id,shop_id);

CREATE TABLE store_shopline_orders (
 order_id TEXT PRIMARY KEY REFERENCES store_commerce_orders(id),
 reference_id TEXT NOT NULL UNIQUE,
 shop_id TEXT NOT NULL,
 account_version INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('creating','created','processing','expired','paid')),
 session_id TEXT UNIQUE,
 checkout_url TEXT,
 trade_id TEXT UNIQUE,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 FOREIGN KEY(shop_id,account_version) REFERENCES store_shopline_accounts(shop_id,version)
);
CREATE INDEX store_shopline_orders_shop ON store_shopline_orders(shop_id,created_at DESC,order_id);
