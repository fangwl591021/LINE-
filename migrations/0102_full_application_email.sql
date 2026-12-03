CREATE TABLE IF NOT EXISTS member_application_emails (
  owner_uid TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS full_application_email_jobs (
  application_id TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('signed','accepted','rejected')),
  recipient TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','sending','submitted','failed','uncertain','cancelled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  available_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attempted_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  delivery_reference TEXT,
  PRIMARY KEY (application_id,event)
);

CREATE INDEX IF NOT EXISTS full_application_email_jobs_ready
  ON full_application_email_jobs(state,available_at,created_at);

CREATE TRIGGER IF NOT EXISTS full_application_email_signed AFTER INSERT ON full_applications
BEGIN
  INSERT INTO full_application_email_jobs(application_id,event,recipient)
  SELECT NEW.id,'signed',e.email FROM member_application_emails e WHERE e.owner_uid=NEW.owner_uid
  ON CONFLICT DO NOTHING;
END;

CREATE TRIGGER IF NOT EXISTS full_application_email_reviewed AFTER INSERT ON full_application_reviews
WHEN NEW.decision IN ('accepted','rejected')
BEGIN
  INSERT INTO full_application_email_jobs(application_id,event,recipient)
  SELECT a.id,NEW.decision,e.email
  FROM full_applications a JOIN member_application_emails e ON e.owner_uid=a.owner_uid
  WHERE a.id=NEW.application_id
  ON CONFLICT DO NOTHING;
END;
