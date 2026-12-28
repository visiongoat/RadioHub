-- Keep proposed metadata separate from both the published station and the reviewer's decision.
ALTER TABLE station_requests
  ADD COLUMN proposed_changes jsonb,
  ADD CONSTRAINT station_requests_changes_check CHECK (
    proposed_changes IS NULL OR
    (kind = 'update' AND jsonb_typeof(proposed_changes) = 'object' AND proposed_changes <> '{}'::jsonb)
  );
