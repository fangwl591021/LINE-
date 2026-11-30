-- Keep a real UTC boundary for existing expiry and check-in queries.
ALTER TABLE member_hosted_events ADD COLUMN end_time_unspecified INTEGER NOT NULL DEFAULT 0
  CHECK(end_time_unspecified IN (0,1));
