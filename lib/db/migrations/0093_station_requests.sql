-- These snapshots must survive station removals, catalog merges and slug changes.
CREATE TABLE station_requests (
  id text PRIMARY KEY,
  station_id text NOT NULL,
  station_name text NOT NULL,
  homepage text,
  kind text NOT NULL CHECK (kind IN ('claim','update','remove','rights')),
  name text NOT NULL,
  email text NOT NULL,
  details text NOT NULL,
  email_verified_at timestamptz,
  last_notice_at timestamptz,
  domain_match boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','review','approved','rejected','revoked')),
  history jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'rights' OR email_verified_at IS NOT NULL)
);
CREATE INDEX station_requests_queue ON station_requests(status,created_at DESC);
CREATE INDEX station_requests_station ON station_requests(station_id,created_at DESC);
CREATE UNIQUE INDEX station_requests_one_owner ON station_requests(station_id) WHERE kind='claim' AND status='approved';
CREATE UNIQUE INDEX station_requests_open ON station_requests(station_id,email,kind)
  WHERE status IN ('pending','review') AND kind <> 'rights';
--> statement-breakpoint
-- Short-lived, one-use challenges. No unverified form content or plaintext codes.
CREATE TABLE station_request_checks (
  id text PRIMARY KEY,
  recipient_hash text NOT NULL,
  input_hash text NOT NULL,
  otp_hash text,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX station_request_checks_created ON station_request_checks(created_at);
CREATE INDEX station_request_checks_address ON station_request_checks(recipient_hash,created_at DESC);
