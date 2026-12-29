-- Isolated LINE- campaign and redemption history. No alteration of the existing ledger.
CREATE TABLE pp_envelope_campaigns (
  id TEXT PRIMARY KEY, creator TEXT NOT NULL, shop_id TEXT, store_name TEXT NOT NULL,
  title TEXT NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL, expires INTEGER NOT NULL,
  chance INTEGER NOT NULL CHECK(chance BETWEEN 1 AND 100),
  attempts INTEGER NOT NULL CHECK(attempts BETWEEN 1 AND 9),
  prizes TEXT NOT NULL CHECK(json_valid(prizes)), prize_order TEXT NOT NULL CHECK(json_valid(prize_order)),
  state TEXT NOT NULL CHECK(state IN ('pending','active','paused','closed')),
  created INTEGER NOT NULL, updated INTEGER NOT NULL, operator TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
  CHECK(starts<ends AND ends<=expires)
);
CREATE INDEX pp_envelope_state ON pp_envelope_campaigns(state,ends);
CREATE INDEX pp_envelope_owner ON pp_envelope_campaigns(creator,created);
CREATE TABLE pp_envelope_draws (
  id TEXT PRIMARY KEY, campaign TEXT NOT NULL REFERENCES pp_envelope_campaigns(id),
  member TEXT NOT NULL, position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 9), drawn INTEGER NOT NULL,
  prize_index INTEGER, code TEXT UNIQUE, redeemed INTEGER, redeemed_by TEXT,
  wallet TEXT, award_state TEXT CHECK(award_state IN ('pending','sent')), transaction_id TEXT,
  UNIQUE(campaign,member,position), UNIQUE(campaign,prize_index)
);
CREATE INDEX pp_envelope_history ON pp_envelope_draws(member,drawn);
CREATE INDEX pp_envelope_pending ON pp_envelope_draws(award_state,drawn);
