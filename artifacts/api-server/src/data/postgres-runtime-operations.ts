import { randomBytes } from 'node:crypto';
import { getPostgresPool } from '../postgres-runtime';

export async function pgTrackVisitor(ipAddress: string, userAgent?: string): Promise<void> {
  await getPostgresPool().query(`INSERT INTO visitor_sessions(id,ip_address,user_agent) VALUES ($1,$2,$3)
    ON CONFLICT(ip_address) DO UPDATE SET last_active_date=now(),user_agent=EXCLUDED.user_agent,visit_count=visitor_sessions.visit_count+1`,
    [randomBytes(12).toString('hex'),ipAddress,userAgent?.slice(0,2048) || null]);
}

export async function pgPruneVisitors(): Promise<number> {
  const result = await getPostgresPool().query("DELETE FROM visitor_sessions WHERE created_at < now()-interval '30 days'");
  return result.rowCount || 0;
}

export { pgRecordListening } from './postgres-listening-store';

export async function pgGetAppState(key: string): Promise<Record<string, any> | null> {
  return (await getPostgresPool().query('SELECT value FROM runtime_app_state WHERE key=$1',[key])).rows[0]?.value || null;
}
export async function pgSetAppState(key: string, value: Record<string, any>): Promise<void> {
  await getPostgresPool().query(`INSERT INTO runtime_app_state(key,value) VALUES ($1,$2::jsonb)
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`,[key,JSON.stringify(value)]);
}
