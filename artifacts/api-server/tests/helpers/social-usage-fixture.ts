import { readFile } from 'node:fs/promises';
import type pg from 'pg';

// The older narrow chat suites each build a subset of the application schema.
// Keep their real message writes covered by the same constraints as production.
export async function addSocialUsageTables(pool: pg.Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS subscriptions(user_id text PRIMARY KEY,plan text,is_active boolean,expires_at timestamptz);
    CREATE TABLE IF NOT EXISTS user_follows(follower_id text,following_id text,PRIMARY KEY(follower_id,following_id));
    CREATE TABLE IF NOT EXISTS chat_groups(id text PRIMARY KEY,created_by text);
    CREATE TABLE IF NOT EXISTS chat_group_members(group_id text,user_id text,status text);
  `);
  await pool.query(await readFile(new URL('../../../../lib/db/migrations/0105_social_usage.sql', import.meta.url), 'utf8'));
}
