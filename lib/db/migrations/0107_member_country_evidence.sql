-- Admin estimates only. Never copy into residence, catalog or billing.
-- Legacy device 'network' values can describe a proxy; keep them out of this table.
CREATE TABLE member_country_evidence (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  registration_code text CHECK (registration_code ~ '^[A-Z]{2}$'),
  network_code text CHECK (network_code ~ '^[A-Z]{2}$'),
  network_at timestamptz,
  network_source text CHECK (network_source IN ('network','history')),
  device_code text CHECK (device_code ~ '^[A-Z]{2}$'),
  device_at timestamptz,
  CHECK (num_nonnulls(network_code,network_at,network_source) IN (0,3)),
  CHECK ((device_code IS NULL) = (device_at IS NULL))
);
INSERT INTO member_country_evidence (user_id,device_code,device_at)
SELECT DISTINCT ON (user_id) user_id,country_code,country_seen_at FROM user_login_devices
WHERE country_source='device' ORDER BY user_id,country_seen_at DESC,device;
