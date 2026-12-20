-- No historical mail is generated. A report from the footer may target
-- content outside the station directory or a page which no longer exists.
ALTER TABLE station_requests
  ALTER COLUMN station_id DROP NOT NULL,
  ADD COLUMN content_url text,
  ADD COLUMN language text NOT NULL DEFAULT 'en' CHECK (language IN ('tr','de','en')),
  ADD COLUMN removal_record jsonb,
  ADD CONSTRAINT station_requests_target CHECK (
    (station_id IS NOT NULL AND content_url IS NULL) OR
    (kind='rights' AND station_id IS NULL AND content_url IS NOT NULL)
  );
ALTER TABLE station_request_checks ADD COLUMN language text NOT NULL DEFAULT 'en';
--> statement-breakpoint
CREATE TABLE station_request_mail (
  id text PRIMARY KEY,
  request_id text NOT NULL REFERENCES station_requests(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('receipt','approved','rejected','revoked','removed')),
  public_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  provider_id text,
  UNIQUE (request_id,event)
);
CREATE INDEX station_request_mail_due ON station_request_mail(next_attempt_at)
  WHERE accepted_at IS NULL AND attempts < 5;
CREATE INDEX station_request_removal_source ON station_blacklist ((source->>'_id'))
  WHERE NULLIF(source#>>'{mergeAudit,survivorId}','') IS NULL;
