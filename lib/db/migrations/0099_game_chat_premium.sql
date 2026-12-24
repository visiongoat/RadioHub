-- The badge reflects membership at send time. Historic posts remain unbadged.
ALTER TABLE game_table_chat ADD COLUMN IF NOT EXISTS premium boolean NOT NULL DEFAULT false;
