-- Special finishes are counted once inside the existing, idempotent league transaction.
ALTER TABLE game_league_totals ADD COLUMN IF NOT EXISTS joker_wins int NOT NULL DEFAULT 0;
ALTER TABLE game_league_totals ADD COLUMN IF NOT EXISTS bowls int NOT NULL DEFAULT 0;
-- Guest ids refer only to a game session. No audio, messages or private tiles are retained.
CREATE TABLE IF NOT EXISTS game_reports (
  id uuid PRIMARY KEY,
  hand_id uuid NOT NULL,
  mode text NOT NULL CHECK(mode IN ('classic','101','canak')),
  reporter text NOT NULL,
  player text NOT NULL,
  reporter_guest boolean NOT NULL,
  player_guest boolean NOT NULL,
  reason text NOT NULL CHECK(reason IN ('harassment','spam','cheating','other')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  UNIQUE(hand_id,reporter,player)
);
CREATE INDEX IF NOT EXISTS game_reports_queue ON game_reports(created_at DESC) WHERE reviewed_at IS NULL;
