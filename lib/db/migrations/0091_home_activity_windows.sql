-- radiohub:concurrent-index
-- Limit the shared seven-day scan to recent authenticated playback records.
CREATE INDEX CONCURRENTLY listening_home_window_brin ON listening_history USING brin (listened_at) WITH (pages_per_range = 32) WHERE interaction_type='listen' AND user_id IS NOT NULL;
