-- Only bring forward outstanding weekly checks. Spread the first renewal
-- across the remaining freshness window instead of rechecking everyone at boot.
SET LOCAL lock_timeout = '2s';
UPDATE station_stream_health
SET next_check_at = now() + greatest(interval '0 seconds',
  checked_at + interval '23 hours 50 minutes' - now())
  * ((hashtext(station_id)::bigint & 2147483647) / 2147483648.0)
WHERE outcome = 'healthy' AND checked_at IS NOT NULL
  AND next_check_at > checked_at + interval '24 hours'
  AND next_check_at > now() AND (lease_until IS NULL OR lease_until < now());
