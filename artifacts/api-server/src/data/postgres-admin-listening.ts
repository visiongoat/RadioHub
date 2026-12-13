import { getPostgresPool } from '../postgres-runtime';
import { listeningSecondsWithHistorySql } from './public-listening-total-sql';

export interface AdminListeningTotals {
  source: 'account-history' | 'google-analytics';
  allTimeSeconds: number;
  recentSeconds: number;
  recentStartsOn: string;
  throughDate: string;
  firstRecordedDate: string | null;
  partial: boolean;
  today?: { date: string; seconds: number | null };
}

type Reader = Pick<ReturnType<typeof getPostgresPool>, 'query'>;

export async function pgAdminListeningTotals(pool: Reader = getPostgresPool()): Promise<AdminListeningTotals> {
  const query = {
    text: `WITH dates AS (
      SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AS today
    ), recorded AS (
      SELECT h.user_id, SUM(h.listen_duration) AS all_seconds,
        SUM(h.listen_duration) FILTER (WHERE h.listened_at >= (dates.today - INTERVAL '3 months') AT TIME ZONE 'UTC') AS recent_seconds,
        MIN(h.listened_at) AS first_recorded
      FROM listening_history h CROSS JOIN dates
      WHERE h.interaction_type='listen' AND h.user_id IS NOT NULL AND h.listen_duration > 0 AND h.listened_at <= CURRENT_TIMESTAMP
      GROUP BY h.user_id
    ), totals AS (
      SELECT COALESCE(SUM(GREATEST(${listeningSecondsWithHistorySql('COALESCE(r.all_seconds,0)')}, COALESCE(r.all_seconds,0))),0) AS all_seconds,
        COALESCE(SUM(r.recent_seconds),0) AS recent_seconds, MIN(r.first_recorded) AS first_recorded
      FROM users u LEFT JOIN recorded r ON r.user_id=u.id
    ) SELECT all_seconds::float8 AS "allTimeSeconds", recent_seconds::float8 AS "recentSeconds",
      to_char(dates.today - INTERVAL '3 months','YYYY-MM-DD') AS "recentStartsOn",
      to_char(dates.today,'YYYY-MM-DD') AS "throughDate",
      to_char(first_recorded AT TIME ZONE 'UTC','YYYY-MM-DD') AS "firstRecordedDate"
    FROM dates CROSS JOIN totals`,
    query_timeout: 5_000,
  };
  const { rows: [row] } = await pool.query(query);
  if (!row || !Number.isFinite(row.allTimeSeconds) || !Number.isFinite(row.recentSeconds)) {
    throw new Error('Invalid account listening totals');
  }
  return { ...row, source: 'account-history', partial: true };
}
