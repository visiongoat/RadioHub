-- Administrative country hint only. Never copy a connection or OS region to
-- the user's declared residence, catalogue, billing or messaging preferences.
ALTER TABLE user_login_devices
  ADD COLUMN country_code text,
  ADD COLUMN country_source text,
  ADD COLUMN country_seen_at timestamptz,
  ADD CONSTRAINT login_device_country_valid CHECK (
    (country_code IS NULL AND country_source IS NULL AND country_seen_at IS NULL)
    OR (country_code IS NOT NULL AND country_code ~ '^[A-Z]{2}$'
      AND country_source IS NOT NULL AND country_source IN ('device','network')
      AND country_seen_at IS NOT NULL)
  );
