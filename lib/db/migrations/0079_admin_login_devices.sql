CREATE TABLE user_login_devices (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device text NOT NULL,
  last_seen_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, device)
);
