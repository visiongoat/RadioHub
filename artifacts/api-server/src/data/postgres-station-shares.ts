import { getPostgresPool } from '../postgres-runtime';
import { resolveStationId } from './station-identity-store';

type Store = Pick<ReturnType<typeof getPostgresPool>, 'query'>;

export interface StationShareEvent {
  eventId: string;
  method: 'native' | 'clipboard';
  platform: 'web';
}

export async function pgRecordStationShare(id: string, event: StationShareEvent, db: Store = getPostgresPool()) {
  const stationId = await resolveStationId(id, db);
  if (!stationId) return false;
  // The primary key also deduplicates concurrent retries on different API replicas.
  const query = {
    text: `INSERT INTO station_share_events(event_id, station_id, method, platform)
           VALUES ($1, $2, $3, $4) ON CONFLICT (event_id) DO NOTHING`,
    values: [event.eventId, stationId, event.method, event.platform],
    query_timeout: 3000,
  };
  await db.query(query);
  return true;
}

export async function pgStationShareTotals(db: Store = getPostgresPool()) {
  const query = {
    text: `WITH calendar AS (
      SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Berlin')::date AS today
    ), bounds AS MATERIALIZED (
      SELECT today::timestamp AT TIME ZONE 'Europe/Berlin' AS day_start,
             (today + 1)::timestamp AT TIME ZONE 'Europe/Berlin' AS day_end
      FROM calendar
    )
    SELECT count(*) FILTER (WHERE method = 'native')::float8 AS native,
           count(*) FILTER (WHERE method = 'clipboard')::float8 AS clipboard,
           count(*) FILTER (WHERE method = 'native' AND recorded_at >= day_start AND recorded_at < day_end)::float8 AS "todayNative",
           count(*) FILTER (WHERE method = 'clipboard' AND recorded_at >= day_start AND recorded_at < day_end)::float8 AS "todayClipboard",
           min(recorded_at) AS "startedAt"
    FROM station_share_events CROSS JOIN bounds`,
    query_timeout: 5000,
  };
  const { rows: [totals] } = await db.query<{
    native: number; clipboard: number; todayNative: number; todayClipboard: number; startedAt: Date | null;
  }>(query);
  return { ...totals, startedAt: totals.startedAt?.toISOString() ?? null };
}
