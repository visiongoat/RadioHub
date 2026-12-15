CREATE TABLE listening_activity (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  audience text NOT NULL CHECK (audience IN ('off', 'followers', 'everyone')),
  revision text NOT NULL,
  station_id text REFERENCES stations(id) ON DELETE SET NULL,
  publisher_id text,
  expires_at timestamptz
);
