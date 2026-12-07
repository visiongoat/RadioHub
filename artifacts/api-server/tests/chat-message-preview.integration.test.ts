import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import pg from 'pg';

const connectionString = process.env.PG_TEST_DATABASE_URL;
const schema = `chat_preview_${randomBytes(8).toString('hex')}`;
let admin: pg.Pool;
let pool: pg.Pool;
let store: typeof import('../src/data/chat-message-preview');

before(async () => {
  if (!connectionString) return;
  const url = new URL(connectionString);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/radiohub_test');
  admin = new pg.Pool({ connectionString, ssl: false });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  pool = new pg.Pool({ connectionString, ssl: false, options: `-c search_path=${schema}` });
  mock.module('../src/postgres-runtime', { namedExports: { getPostgresPool: () => pool } });
  store = await import('../src/data/chat-message-preview');
  await pool.query(`
    CREATE TABLE users(id text PRIMARY KEY, username text, full_name text, avatar text, source jsonb DEFAULT '{}');
    CREATE TABLE direct_chat_blocks(user_id text, blocked_user_id text);
    CREATE TABLE direct_messages(id text PRIMARY KEY, from_user_id text, to_user_id text, content text,
      message_type text DEFAULT 'text', created_at timestamptz, deleted_at timestamptz, hidden_for text[] DEFAULT '{}',
      is_read boolean NOT NULL DEFAULT false, read_at timestamptz);
    CREATE TABLE chat_groups(id text PRIMARY KEY, name text, avatar text);
    CREATE TABLE chat_group_members(group_id text, user_id text, status text, joined_at timestamptz, read_at timestamptz);
    CREATE TABLE chat_group_messages(id text PRIMARY KEY, group_id text, from_user_id text, content text,
      message_type text DEFAULT 'text', created_at timestamptz, deleted_at timestamptz, hidden_for text[] DEFAULT '{}');
    CREATE TABLE chat_inbox_state(user_id text, target_id text, kind text, marked_unread boolean, deleted boolean, updated_at timestamptz);
    CREATE TABLE user_notifications(id text PRIMARY KEY, user_id text, from_user_id text, type text, created_at timestamptz,
      data jsonb, is_read boolean NOT NULL DEFAULT false, read_at timestamptz);

    INSERT INTO users VALUES ('owner','owner','Owner',NULL,'{}'),('sender','sender','Sender',NULL,'{}'),('blocked','blocked','Blocked',NULL,'{}');
    INSERT INTO direct_chat_blocks VALUES ('blocked','owner');
    INSERT INTO direct_messages(id,from_user_id,to_user_id,content,created_at) VALUES
      ('d1','sender','owner','Old direct','2026-01-03'),('d2','sender','owner','New direct','2026-01-07'),
      ('d3','sender','owner','Extra direct','2026-01-04'),('d4','sender','owner','More direct','2026-01-05'),
      ('blocked1','blocked','owner','Blocked private text','2026-02-01'),
      ('hidden1','sender','owner','Hidden private text','2026-02-02'),
      ('deleted1','sender','owner','Deleted private text','2026-02-03'),
      ('other1','sender','elsewhere','Other private text','2026-02-04');
    UPDATE direct_messages SET hidden_for=ARRAY['owner'] WHERE id='hidden1';
    UPDATE direct_messages SET deleted_at=now() WHERE id='deleted1';
    INSERT INTO chat_groups VALUES ('active','Group',NULL),('left','Left',NULL),('invited','Invited',NULL);
    INSERT INTO chat_group_members VALUES
      ('active','owner','active','2026-01-01','2026-01-01'),
      ('left','owner','left','2026-01-01','2026-01-01'),
      ('invited','owner','invited','2026-01-01','2026-01-01'),
      ('active','elsewhere','active','2026-01-01','2026-01-01');
    INSERT INTO chat_group_messages(id,group_id,from_user_id,content,message_type,created_at) VALUES
      ('g1','active','sender','Private photo caption','image','2026-01-08'),
      ('g0','active','sender','Before membership','text','2025-12-31'),
      ('g2','left','sender','Former group private text','text','2026-02-01'),
      ('g3','invited','sender','Invited group private text','text','2026-02-02');
    INSERT INTO chat_inbox_state VALUES ('owner','sender','direct',true,false,NULL),('owner','active','group',true,false,NULL),('elsewhere','sender','direct',true,false,NULL);
    INSERT INTO user_notifications(id,user_id,from_user_id,type,created_at,data) VALUES
      ('n1','owner','sender','new_message','2026-01-07','{"messageId":"d2"}'),
      ('n2','owner','sender','group_mention','2026-01-08','{"groupId":"active","messageId":"g1"}'),
      ('n3','owner','sender','group_invitation','2026-01-08','{"groupId":"invited"}'),
      ('n4','elsewhere','sender','new_message','2026-01-07','{"messageId":"other1"}');
  `);
});

after(async () => {
  await pool?.end();
  if (admin) {
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
  mock.restoreAll();
});

test('preview marks incoming messages across both conversation types and keeps account, membership and media boundaries', { skip: !connectionString }, async () => {
  const before = await store.pgInboxUnread('owner');
  assert.equal(before.count, 5);
  assert.equal(before.latest?.id, 'g1');
  assert.equal(before.latest?.text, null);
  const opened = await store.pgOpenMessagePreview('owner');
  assert.deepEqual(opened.messages.map(message => message.id), ['g1','d2','d4','d3']);
  assert.ok(opened.messages.every(message => message.unread));
  assert.deepEqual(opened.receipts, [{ partnerId:'sender', messageIds:['d2','d4','d3','d1'] }]);
  assert.equal((await store.pgInboxUnread('owner')).count, 0);
  assert.equal((await store.pgInboxUnread('elsewhere')).count, 2);
  assert.deepEqual((await pool.query('SELECT id FROM user_notifications WHERE is_read ORDER BY id')).rows.map(row => row.id), ['n1','n2']);
  assert.deepEqual((await pool.query('SELECT user_id FROM chat_inbox_state WHERE marked_unread')).rows, [{ user_id:'elsewhere' }]);
  await pool.query("INSERT INTO chat_group_messages(id,group_id,from_user_id,content,created_at) VALUES ('g4','active','sender','A later message','2026-01-09')");
  assert.equal((await store.pgInboxUnread('owner')).count, 1);
  assert.equal((await store.pgInboxUnread('owner')).latest?.id, 'g4');
});
