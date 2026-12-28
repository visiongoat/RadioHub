import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { getPostgresPool } from '../postgres-runtime';

export async function recordMemberAction(client: PoolClient, id: string, actor: string,
  event: 'member_banned' | 'member_unbanned' | 'product_assigned', plan?: string) {
  await client.query(
    `INSERT INTO auth_event_logs (id, method, event, ok, user_id, detail)
     VALUES ($1,'admin',$2,true,$3,$4)`, [randomUUID(), event, id, { actor, plan }]);
}

// A moderation ban is reversible here. Never reactivate an account disabled
// for a different reason. Old sessions stay signed out even after unbanning.
export async function pgSetMemberBan(id: string, banned: boolean, actor: string) {
  const client = await getPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const changed = await client.query(
      `UPDATE users SET status=CASE WHEN $2 THEN 'suspended' ELSE 'active' END,
         source=source || jsonb_build_object('adminBanned',$2::boolean,'isActive',NOT $2)
       WHERE id=$1 AND role='user' AND (
         ($2 AND status='active' AND source->'isActive' IS DISTINCT FROM 'false'::jsonb) OR
         (NOT $2 AND status='suspended' AND source->'adminBanned'='true'::jsonb)
       ) RETURNING id`, [id, banned]);
    if (changed.rowCount) {
      if (banned) {
        await client.query('UPDATE auth_tokens SET is_revoked=true WHERE user_id=$1 AND NOT is_revoked', [id]);
        await client.query(`DELETE FROM user_sessions WHERE sess->>'userId'=$1
           OR sess#>>'{user,userId}'=$1 OR sess#>>'{passport,user}'=$1`, [id]);
      }
      await recordMemberAction(client, id, actor, banned ? 'member_banned' : 'member_unbanned');
    }
    await client.query('COMMIT');
    return !!changed.rowCount;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); }
}
