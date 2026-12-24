import { readFile } from 'node:fs/promises'
import type pg from 'pg'

// Only used with a fresh, isolated test schema.
export async function initializeGameFixture(pool: pg.Pool) {
  await pool.query(
    `CREATE TABLE users(id text primary key,username text,is_public_profile boolean,status text,avatar text,
          preferences jsonb default '{"profileCountryCode":"AT"}', source jsonb default '{}',full_name text);
        CREATE TABLE auth_tokens(token text primary key,user_id text,expires_at timestamptz default now()+interval '1 hour',is_revoked boolean default false,device_type text default 'mobile',device_name text);
        CREATE TABLE subscriptions(user_id text,plan text,is_active boolean,expires_at timestamptz);
        CREATE TABLE user_notifications(id text primary key,user_id text,from_user_id text,type text,title text,message text,data jsonb,is_read boolean,read_at timestamptz,expires_at timestamptz,created_at timestamptz);
        CREATE TABLE direct_chat_blocks(user_id text,blocked_user_id text,primary key(user_id,blocked_user_id));
        CREATE TABLE user_follows(follower_id text,following_id text);
        CREATE TABLE stations(id text,name text,last_check_ok boolean,redirect_to_slug text);
        CREATE TABLE listening_activity(user_id text primary key, audience text);
        INSERT INTO stations VALUES ('metro','Metro FM',true,null), ('best','Best FM',true,null),
          ('dead','Unavailable FM',false,null)`,
  )
  await pool.query(
    await readFile(new URL('../../../lib/db/migrations/0095_game_activity.sql', import.meta.url), 'utf8'),
  )
  await pool.query(
    await readFile(
      new URL('../../../lib/db/migrations/0096_okey_results_and_reports.sql', import.meta.url),
      'utf8',
    ),
  )
  await pool.query(
    await readFile(new URL('../../../lib/db/migrations/0097_game_checkpoints.sql', import.meta.url), 'utf8'),
  )
  await pool.query(
    await readFile(new URL('../../../lib/db/migrations/0098_game_table_chat.sql', import.meta.url), 'utf8'),
  )
  await pool.query(
    await readFile(new URL('../../../lib/db/migrations/0099_game_chat_premium.sql', import.meta.url), 'utf8'),
  )
}
