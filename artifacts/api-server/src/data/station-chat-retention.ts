import { getPostgresPool } from '../postgres-runtime';

export const stationChatRetentionHours = 48;
export const stationChatRetention = `interval '${stationChatRetentionHours} hours'`;

export async function pruneExpiredStationChatMessages() {
  return getPostgresPool().query(`WITH expired AS (
    DELETE FROM station_chat_messages WHERE id IN (
      SELECT id FROM station_chat_messages WHERE created_at <= now() - ${stationChatRetention}
      ORDER BY created_at LIMIT 1000 FOR UPDATE SKIP LOCKED
    ) RETURNING id, station_id
  ) SELECT pg_notify('mega_station_chat', json_build_object(
    'stationId', station_id, 'event', json_build_object('type', 'deleted', 'messageId', id)
  )::text) FROM expired`);
}
