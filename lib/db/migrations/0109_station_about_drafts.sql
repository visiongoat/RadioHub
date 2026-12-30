-- Only stations selected for editorial work have a draft. No changes to public descriptions.
SET LOCAL lock_timeout = '5s';
CREATE TABLE station_about_drafts (
  station_id text PRIMARY KEY REFERENCES stations(id) ON UPDATE CASCADE ON DELETE CASCADE,
  station_slug text NOT NULL,
  station_name text NOT NULL,
  country_code text NOT NULL,
  web_snapshot jsonb,
  baseline jsonb NOT NULL CHECK (jsonb_typeof(baseline) = 'object'),
  full_text text NOT NULL CHECK (length(btrim(full_text)) BETWEEN 1 AND 20000),
  meta_text text NOT NULL CHECK (length(btrim(meta_text)) BETWEEN 1 AND 1000),
  sources text[] NOT NULL CHECK (cardinality(sources) BETWEEN 1 AND 8),
  checked_on date NOT NULL
);
