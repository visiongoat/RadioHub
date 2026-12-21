-- A table spans hands. Audience contains opaque participant keys, never account IDs.
CREATE TABLE IF NOT EXISTS game_table_chat (
  id uuid PRIMARY KEY,
  room uuid NOT NULL,
  author uuid NOT NULL,
  name text NOT NULL,
  spectator boolean NOT NULL,
  audience uuid[] NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
  reply uuid,
  pinned boolean NOT NULL DEFAULT false,
  sent timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS game_table_chat_room ON game_table_chat(room, sent DESC);
CREATE INDEX IF NOT EXISTS game_table_chat_expiry ON game_table_chat(sent);
REVOKE ALL ON game_table_chat FROM PUBLIC;
