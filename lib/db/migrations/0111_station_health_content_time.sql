-- The general set_updated_at trigger runs first (alphabetical order).
-- Only a probe's transaction opts in. A normal edit, including an edit
-- of the stream URL, must still advance the article's modification date.
SET LOCAL lock_timeout = '2s';
CREATE FUNCTION preserve_station_content_time_on_probe() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := OLD.updated_at;
  RETURN NEW;
END;
$$;
CREATE TRIGGER station_health_content_time BEFORE UPDATE OF availability_checked_at ON stations
FOR EACH ROW WHEN (current_setting('radiohub.health_probe', true) = 'on')
EXECUTE FUNCTION preserve_station_content_time_on_probe();
