-- Aggregate analytics for on-device games. No account, station, IP address or hand contents.
CREATE TABLE IF NOT EXISTS game_activity (
  hand_id uuid PRIMARY KEY,
  mode text NOT NULL CHECK (mode IN ('classic','101','canak','frekans')),
  guest boolean NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN ('playing','paused','finished','left'))
);
CREATE INDEX IF NOT EXISTS game_activity_mode_start ON game_activity (mode, started_at);


-- Server-run hands have a separate authority from device telemetry.
ALTER TABLE game_activity ADD COLUMN IF NOT EXISTS network boolean NOT NULL DEFAULT false;
ALTER TABLE game_activity ADD COLUMN IF NOT EXISTS ranked boolean NOT NULL DEFAULT false;
ALTER TABLE game_activity ADD COLUMN IF NOT EXISTS with_radio boolean NOT NULL DEFAULT false;
ALTER TABLE game_activity ADD COLUMN IF NOT EXISTS seats smallint NOT NULL DEFAULT 1;
ALTER TABLE game_activity ADD COLUMN IF NOT EXISTS guests smallint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS game_league_hands (
  hand_id uuid PRIMARY KEY,
  settled_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS game_league_totals (
  season text NOT NULL, mode text NOT NULL,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  country text,
  points int NOT NULL DEFAULT 0 CHECK(points>=0),
  games int NOT NULL DEFAULT 0,
  wins int NOT NULL DEFAULT 0,
  PRIMARY KEY (season,mode,user_id)
);
CREATE INDEX IF NOT EXISTS game_league_standings ON game_league_totals(season,mode,points DESC,wins DESC,games);
