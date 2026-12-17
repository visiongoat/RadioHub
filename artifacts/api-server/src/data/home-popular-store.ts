import { getPostgresPool } from '../postgres-runtime';

export interface HomePopularityMetrics {
  listeners: number;
  seconds: number;
  today: number;
  yesterday: number;
  favorites: number;
  country?: string;
  votes?: number;
}

/**
 * Omit ids only for the shared weekly snapshot. An empty candidate list never
 * triggers a global scan. Stations with no qualifying signals have no entry.
 */
export async function getHomePopularityMetrics(
  ids?: readonly string[],
): Promise<Map<string, HomePopularityMetrics>> {
  if (ids?.length === 0) return new Map();
  if (ids && ids.length > 5_000) throw new RangeError('Too many home popularity candidates');

  // Only authenticated listen records measure playback. Recommendation events
  // have client-chosen session ids and can duplicate an account's listening.
  // Sum short playback batches before applying the 30s threshold. Each account
  // contributes at most four hours per station in each rolling 24-hour bucket.
  const query = {
    text: `WITH daily AS (
      SELECT station_id, user_id,
        floor(extract(epoch FROM (now() - listened_at)) / 86400)::int AS days_ago,
        least(sum(listen_duration), 4 * 3600)::int AS seconds
      FROM listening_history
      WHERE interaction_type = 'listen' AND user_id IS NOT NULL AND listen_duration > 0
        AND listened_at > now() - interval '168 hours' AND listened_at <= now()
        ${ids ? 'AND station_id = ANY($1::text[])' : ''}
      GROUP BY station_id, user_id, days_ago
    ), listeners AS (
      SELECT station_id, user_id, sum(seconds) AS seconds,
        bool_or(days_ago = 0 AND seconds >= 30) AS today,
        bool_or(days_ago = 1 AND seconds >= 30) AS yesterday
      FROM daily
      GROUP BY station_id, user_id
      HAVING sum(seconds) >= 30
    ), saved AS (
      SELECT station_id, user_id FROM user_favorites
      WHERE created_at > now() - interval '168 hours' AND created_at <= now()
        ${ids ? 'AND station_id = ANY($1::text[])' : ''}
    ), metrics AS (
      SELECT station_id, count(l.seconds)::int AS listeners,
        coalesce(sum(l.seconds), 0)::float8 AS seconds,
        count(*) FILTER (WHERE l.today)::int AS today,
        count(*) FILTER (WHERE l.yesterday)::int AS yesterday,
        count(f.user_id)::int AS favorites
      FROM listeners l FULL JOIN saved f USING (station_id, user_id)
      JOIN users u ON u.id = user_id AND u.status = 'active' AND COALESCE(u.source->>'isActive','true') <> 'false'
      GROUP BY station_id
    )
    ${ids ? 'SELECT * FROM metrics' : `SELECT m.*, coalesce(s.country, '') AS country, s.votes
      FROM metrics m JOIN stations s ON s.id = m.station_id
      WHERE (s.is_list_visible IS TRUE OR s.visibility_expires_at <= now()) AND s.last_check_ok IS TRUE`}`,
    values: ids ? [[...new Set(ids)]] : [],
    query_timeout: 5_000,
  };
  const { rows } = await getPostgresPool().query<HomePopularityMetrics & { station_id: string }>(query);
  return new Map(rows.map(({ station_id, ...metrics }) => [station_id, metrics]));
}
