import { subscriptionAccess } from '@workspace/db-shared/subscription-access';

export const publicProfileSubscriptionColumns = `
  sub.plan AS premium_plan, sub.is_active AS premium_active, sub.expires_at AS premium_expires_at
`;

export interface PublicProfileSubscriptionRow {
  premium_plan?: string | null;
  premium_active?: boolean | null;
  premium_expires_at?: Date | string | null;
}

export function publicProfileHasPremium(row: PublicProfileSubscriptionRow): boolean {
  return row.premium_plan?.startsWith('premium_') === true && subscriptionAccess({
    plan: row.premium_plan,
    isActive: row.premium_active,
    expiresAt: row.premium_expires_at,
  }).active;
}

export function topRecentGenreSql(userId: 'u.id' | '$1', visibleOnly = false) {
  return `SELECT genre FROM (
    SELECT lower(regexp_replace(trim(split_part(
      coalesce(nullif(nullif(lower(trim(h.genre)), ''), 'unknown'), s.tags_raw, ''), ',', 1
    )), '[[:space:]_]+', '-', 'g')) AS genre, h.listen_duration
    FROM listening_history h LEFT JOIN stations s ON s.id=h.station_id
    WHERE ${visibleOnly ? '(s.is_list_visible IS TRUE OR s.visibility_expires_at<=now()) AND ' : ''}h.user_id=${userId} AND h.interaction_type='listen' AND h.listen_duration>0
      AND h.listened_at >= now() - interval '30 days'
  ) recent WHERE genre NOT IN ('','unknown') AND length(genre)<=80
  GROUP BY genre ORDER BY sum(listen_duration) DESC, genre LIMIT 1`;
}
