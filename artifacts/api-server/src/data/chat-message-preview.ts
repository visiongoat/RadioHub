import { getPostgresPool } from '../postgres-runtime';

const visibleDirect = `m.to_user_id = $1 AND m.deleted_at IS NULL AND NOT ($1 = ANY(m.hidden_for))
  AND NOT EXISTS (
    SELECT 1 FROM direct_chat_blocks b
    WHERE (b.user_id = $1 AND b.blocked_user_id = m.from_user_id)
       OR (b.blocked_user_id = $1 AND b.user_id = m.from_user_id)
  )`;

const visibleGroup = `m.from_user_id <> $1 AND m.created_at >= membership.joined_at
  AND m.deleted_at IS NULL AND NOT ($1 = ANY(m.hidden_for))`;

type Preview = {
  id: string;
  kind: 'direct' | 'group';
  targetId: string;
  name: string;
  avatar: string | null;
  profileImageUrl: string | null;
  senderName: string | null;
  text: string | null;
  messageType: string;
  createdAt: Date;
  unread: boolean;
};

type ReadReceipt = { partnerId: string; messageIds: string[] };

const previewCtes = `
    WITH active_groups AS MATERIALIZED (
      SELECT group_id, joined_at, read_at FROM chat_group_members
      WHERE user_id = $1 AND status = 'active'
    ),
    direct_preview AS (
      SELECT m.id, 'direct' AS kind, u.id AS "targetId",
        COALESCE(NULLIF(u.full_name, ''), u.username) AS name,
        u.avatar, u.source->>'profileImageUrl' AS "profileImageUrl",
        NULL::text AS "senderName", m.message_type AS "messageType",
        CASE WHEN m.message_type IN ('text','emoji') THEN left(m.content, 220) END AS text,
        m.created_at AS "createdAt", NOT m.is_read AS unread
      FROM direct_messages m JOIN users u ON u.id = m.from_user_id
      WHERE ${visibleDirect} AND (NOT $2::boolean OR NOT m.is_read)
      ORDER BY m.created_at DESC, m.id DESC LIMIT 4
    ),
    group_preview AS (
      SELECT m.id, 'group' AS kind, g.id AS "targetId", g.name, g.avatar,
        NULL::text AS "profileImageUrl",
        COALESCE(NULLIF(u.full_name, ''), u.username) AS "senderName",
        m.message_type AS "messageType",
        CASE WHEN m.message_type IN ('text','emoji') THEN left(m.content, 220) END AS text,
        m.created_at AS "createdAt", m.created_at > membership.read_at AS unread
      FROM active_groups membership
      JOIN chat_group_messages m ON m.group_id = membership.group_id
      JOIN chat_groups g ON g.id = m.group_id
      JOIN users u ON u.id = m.from_user_id
      WHERE ${visibleGroup} AND (NOT $2::boolean OR m.created_at > membership.read_at)
      ORDER BY m.created_at DESC, m.id DESC LIMIT 4
    ),
    preview AS (
      SELECT * FROM direct_preview UNION ALL SELECT * FROM group_preview
      ORDER BY "createdAt" DESC, id DESC LIMIT 4
    )
`;

export async function pgInboxUnread(userId: string) {
  const { rows } = await getPostgresPool().query<{ count: number; latest: Preview | null; observedAt: Date }>(`
    ${previewCtes}
    SELECT ((
      SELECT count(*) FROM direct_messages m WHERE ${visibleDirect} AND NOT m.is_read
    ) + (
      SELECT count(*) FROM chat_group_members membership
      JOIN chat_group_messages m ON m.group_id = membership.group_id
      WHERE membership.user_id = $1 AND membership.status = 'active'
        AND ${visibleGroup} AND m.created_at > membership.read_at
    ))::int AS count,
    (SELECT to_jsonb(preview) FROM preview LIMIT 1) AS latest,
    statement_timestamp() AS "observedAt"
  `, [userId, true]);
  return rows[0];
}

/** Preview and mark read against the same snapshot. Later arrivals stay unread. */
export async function pgOpenMessagePreview(userId: string) {
  const { rows } = await getPostgresPool().query<{ messages: Preview[]; receipts: ReadReceipt[] }>(`
    ${previewCtes},
    read_direct AS (
      UPDATE direct_messages m SET is_read = true, read_at = COALESCE(read_at, statement_timestamp())
      WHERE ${visibleDirect} AND NOT m.is_read
      RETURNING m.from_user_id, m.id, m.created_at
    ),
    group_cutoffs AS (
      SELECT membership.group_id, membership.joined_at, latest.created_at
      FROM active_groups membership
      CROSS JOIN LATERAL (
        SELECT m.created_at FROM chat_group_messages m
        WHERE m.group_id = membership.group_id AND ${visibleGroup} AND m.created_at > membership.read_at
        ORDER BY m.created_at DESC LIMIT 1
      ) latest
    ),
    read_groups AS (
      UPDATE chat_group_members membership SET read_at = cutoff.created_at
      FROM group_cutoffs cutoff WHERE membership.user_id = $1 AND membership.status = 'active'
        AND membership.group_id = cutoff.group_id AND membership.joined_at = cutoff.joined_at
        AND membership.read_at < cutoff.created_at
    ),
    clear_marked_unread AS (
      UPDATE chat_inbox_state p SET marked_unread = false, updated_at = statement_timestamp()
      WHERE p.user_id = $1 AND p.marked_unread AND NOT p.deleted AND (
        (p.kind = 'group' AND EXISTS (SELECT 1 FROM active_groups membership WHERE membership.group_id = p.target_id))
        OR (p.kind = 'direct' AND EXISTS (SELECT 1 FROM direct_messages m WHERE m.from_user_id = p.target_id AND ${visibleDirect}))
      )
    ),
    read_notifications AS (
      UPDATE user_notifications n SET is_read = true, read_at = COALESCE(read_at, statement_timestamp())
      WHERE n.user_id = $1 AND NOT n.is_read AND n.type IN ('new_message', 'group_mention') AND (
        (COALESCE(n.data->>'groupId', '') = '' AND n.type = 'new_message' AND EXISTS (
          SELECT 1 FROM direct_messages m WHERE ${visibleDirect} AND m.from_user_id = n.from_user_id
            AND (m.id = n.data->>'messageId' OR (COALESCE(n.data->>'messageId', '') = '' AND n.created_at <= statement_timestamp()))
        )) OR EXISTS (
          SELECT 1 FROM active_groups membership JOIN chat_group_messages m ON m.group_id = membership.group_id
          WHERE membership.group_id = n.data->>'groupId' AND m.id = n.data->>'messageId' AND ${visibleGroup}
        )
      )
    ),
    receipts AS (
      SELECT changes.from_user_id AS "partnerId", ARRAY(
        SELECT m.id FROM read_direct m WHERE m.from_user_id = changes.from_user_id
        ORDER BY m.created_at DESC, m.id DESC LIMIT 100
      ) AS "messageIds"
      FROM (SELECT DISTINCT from_user_id FROM read_direct) changes
    )
    SELECT COALESCE((SELECT jsonb_agg(preview ORDER BY "createdAt" DESC, id DESC) FROM preview), '[]') AS messages,
      COALESCE((SELECT jsonb_agg(receipts) FROM receipts), '[]') AS receipts
  `, [userId, false]);
  return rows[0];
}
