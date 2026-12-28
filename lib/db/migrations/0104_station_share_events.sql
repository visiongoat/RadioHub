-- A fresh event UUID represents a single completed action, never a visitor.
-- Keep the station ID as a snapshot so merges and deletions preserve historical totals.
CREATE TABLE station_share_events (
  event_id uuid PRIMARY KEY,
  station_id text NOT NULL,
  method text NOT NULL CHECK (method IN ('native', 'clipboard')),
  platform text NOT NULL CHECK (platform IN ('web')),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
