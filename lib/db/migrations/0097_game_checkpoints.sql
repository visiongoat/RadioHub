-- Short-lived, server-only hands. No auth tokens or microphone data.
CREATE TABLE IF NOT EXISTS game_checkpoints (
  room uuid PRIMARY KEY,
  payload jsonb NOT NULL,
  expires_at timestamptz NOT NULL
);
REVOKE ALL ON game_checkpoints FROM PUBLIC;
ALTER TABLE game_reports DROP CONSTRAINT IF EXISTS game_reports_mode_check;
ALTER TABLE game_reports ADD CONSTRAINT game_reports_mode_check CHECK(mode IN ('classic','101','canak','frekans'));
CREATE INDEX IF NOT EXISTS game_checkpoints_expiry ON game_checkpoints(expires_at);
