CREATE TABLE IF NOT EXISTS admin_push_campaigns (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  translations jsonb NOT NULL CHECK (jsonb_typeof(translations) = 'object'),
  fallback_language text NOT NULL CHECK (translations ? fallback_language),
  station_id text,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'scheduled', 'sending', 'sent', 'failed', 'uncertain', 'cancelled')),
  target_device_ids text[] NOT NULL DEFAULT '{}' CHECK (cardinality(target_device_ids) <= 10),
  scheduled_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  accepted_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  uncertain_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_push_campaigns_scheduled_idx
  ON admin_push_campaigns (scheduled_at, id) WHERE state = 'scheduled';
