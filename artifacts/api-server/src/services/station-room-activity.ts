import { stationChatRetention } from '../data/station-chat-retention';
import { getPostgresPool } from '../postgres-runtime';
import { stationVisibilitySql } from '../utils/station-visibility';

const limit = 96;
export function activityStationIds(input: unknown): string[] {
  const ids = typeof input === 'string' && input.length <= limit * 25 - 1 ? input.split(',') : [];
  if (!ids.length || ids.some(id => !/^[a-f0-9]{24}$/.test(id))) {
    throw Object.assign(Error('INVALID_STATIONS'), { status: 400 });
  }
  return [...new Set(ids)].sort();
}

/**
 * One index seek per requested station. A retained message can make a room
 * discoverable without a connected listener or a public preview. Never join
 * rooms or expose sender, message or presence data on discovery cards.
 */
export async function stationRoomActivity(input: unknown, viewer: string) {
  const ids = activityStationIds(input);
  const { rows } = await getPostgresPool().query<{
    stationId: string; lastMessageAt: Date; expiresAt: Date;
  }>(`
    SELECT s.id AS "stationId", latest.created_at AS "lastMessageAt",
      latest.created_at + ${stationChatRetention} AS "expiresAt"
    FROM stations s
    CROSS JOIN LATERAL (
      SELECT m.created_at FROM station_chat_messages m
      JOIN users u ON u.id=m.user_id AND u.status='active'
        AND COALESCE(u.source->>'isActive','true') <> 'false'
      WHERE m.station_id=s.id AND m.deleted_at IS NULL
        AND m.created_at > now()-${stationChatRetention} AND m.created_at <= now()
        AND NOT EXISTS (SELECT 1 FROM station_chat_reports r WHERE r.message_id=m.id AND r.status<>'dismissed')
        AND NOT EXISTS (SELECT 1 FROM station_chat_sanctions n WHERE n.user_id=m.user_id AND n.expires_at>now())
        AND NOT EXISTS (SELECT 1 FROM station_chat_blocks b
          WHERE (b.user_id=$2 AND b.blocked_user_id=m.user_id) OR (b.user_id=m.user_id AND b.blocked_user_id=$2))
        AND NOT EXISTS (SELECT 1 FROM direct_chat_blocks b
          WHERE (b.user_id=$2 AND b.blocked_user_id=m.user_id) OR (b.user_id=m.user_id AND b.blocked_user_id=$2))
      ORDER BY m.created_at DESC, m.id DESC LIMIT 1
    ) latest
    WHERE s.id=ANY($1::text[]) AND ${stationVisibilitySql('s')} AND s.redirect_to_slug IS NULL
    ORDER BY s.id`, [ids, viewer]);
  return { rooms: rows, updatedAt: new Date().toISOString() };
}
