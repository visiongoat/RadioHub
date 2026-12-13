ALTER TABLE tv_diagnostic_daily
  DROP CONSTRAINT IF EXISTS tv_diagnostic_daily_platform_check;
--> statement-breakpoint
ALTER TABLE tv_diagnostic_daily
  ADD CONSTRAINT tv_diagnostic_daily_platform_check
  CHECK (platform IN ('tizen', 'webos', 'androidtv', 'firetv'));
