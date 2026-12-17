-- radiohub:concurrent-index
-- Support the shared seven-day favorites scan while users can still save stations.
CREATE INDEX CONCURRENTLY favorites_home_window_brin ON user_favorites USING brin (created_at) WITH (pages_per_range = 32);
