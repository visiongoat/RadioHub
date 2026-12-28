import { getPostgresPool } from '../postgres-runtime';
import { loginDevice } from '../auth/admin-device-history';
import { adminMemberSummary } from '../utils/admin-profile-discovery';
import { pgListAdminUsers } from './postgres-user-store';
import { listeningSecondsWithHistorySql } from './public-listening-total-sql';

export async function pgAdminMemberDetails(id: string) {
  const { users: [user] } = await pgListAdminUsers({ userId: id, page: 1, limit: 1 });
  if (!user) return null;
  const { rows: [totals] } = await getPostgresPool().query(
    `WITH plays AS (
       SELECT station_id, (array_agg(station_name ORDER BY listened_at DESC))[1] AS name,
              sum(listen_duration) AS seconds, max(listened_at) AS latest
       FROM listening_history WHERE user_id=$1 AND interaction_type='listen' GROUP BY station_id
     )
     SELECT ${listeningSecondsWithHistorySql('COALESCE((SELECT sum(seconds) FROM plays),0)')}::float8 AS seconds,
       (SELECT count(*)::int FROM plays) AS stations,
       (SELECT max(latest) FROM plays) AS "lastPlayed",
       (SELECT count(*)::int FROM user_follows WHERE follower_id=u.id) AS following,
       ARRAY(SELECT json_build_object('name',COALESCE(s.name,p.name),'seconds',p.seconds)
         FROM plays p LEFT JOIN stations s ON s.id=p.station_id
         ORDER BY p.seconds DESC,p.latest DESC,p.station_id LIMIT 5) AS "topStations"
     FROM users u WHERE u.id=$1`, [id]);
  if (!totals) return null;
  return {
    ...adminMemberSummary(user), ...totals, role: user.role, lastLoginAt: user.lastLoginAt,
    emailVerified: user.emailVerified, publicProfile: user.isPublicProfile, bio: user.bio,
  };
}

// Fetch only the requested tab. The extra row indicates another page without
// a second scan of the orders view or the member's listening history.
const sections = {
  favorites: `SELECT s.name, s.country, s.tags_raw AS genre, f.created_at AS "at"
    FROM user_favorites f JOIN stations s ON s.id=f.station_id WHERE f.user_id=$1
    ORDER BY f.created_at DESC,f.station_id`,
  listening: `SELECT COALESCE(s.name,h.station_name) AS name,h.listen_duration AS seconds,
      h.listened_at AS "at",h.genre,h.country
    FROM listening_history h LEFT JOIN stations s ON s.id=h.station_id
    WHERE h.user_id=$1 AND h.interaction_type='listen' ORDER BY h.listened_at DESC,h.id`,
  orders: `SELECT provider,plan,status,environment,currency,amount,minor_units,purchased_at AS "at"
    FROM admin_orders WHERE resolved_user_id=$1 AND plan IS NOT NULL
    ORDER BY purchased_at DESC,provider,transaction_id`,
  logins: `SELECT ts AS "at",method,event,ok,user_agent,
      CASE WHEN method='admin' AND event='product_assigned' THEN detail->>'plan' END AS plan
    FROM auth_event_logs
    WHERE user_id=$1 AND event IN ('token_issued','login_success_with_token','login_success_session',
      'session_fallback_redirect','browser_session_created','login_failed','login_account_inactive','account_inactive','member_banned','member_unbanned','product_assigned')
    ORDER BY ts DESC,id`,
  feedback: `SELECT subject,type,message,status,created_at AS "at" FROM feedback
    WHERE user_id=$1 ORDER BY created_at DESC,id`,
};

export async function pgAdminMemberSection(id: string, section: string, page: number) {
  if (!Object.hasOwn(sections, section)) return null;
  const limit = 20;
  const sql = sections[section as keyof typeof sections];
  const { rows } = await getPostgresPool().query(sql + ' LIMIT $2 OFFSET $3', [id, limit + 1, (page - 1) * limit]);
  const items = rows.slice(0, limit);
  return {
    items: section === 'logins' ? items.map(({ user_agent, ...entry }) => ({
      ...entry, device: user_agent ? loginDevice({ 'user-agent': user_agent }) : null,
    })) : items,
    hasMore: rows.length > limit,
  };
}
