import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { activityStationIds } from '../src/services/station-room-activity';
import { createNativePostgresFixture } from './helpers/native-postgres-fixture';

const id = (n: number) => n.toString(16).padStart(24, '0');
const ids = Array.from({length: 96}, (_, i) => id(i + 1));

test('activity requires a bounded nonempty batch of canonical station IDs', () => {
  assert.deepEqual(activityStationIds(ids.join(',')), ids);
  assert.deepEqual(activityStationIds([id(2), id(1), id(2)].join(',')), [id(1), id(2)]);
  for (const invalid of [undefined, '', ids, id(1)+',', 'A'.repeat(24), 'x', [...ids, id(97)].join(',')]) {
    assert.throws(() => activityStationIds(invalid), {status: 400});
  }
});

test('a discovery batch returns only the latest retained message time per eligible room without joining', {
  skip: !process.env.PG_TEST_DATABASE_URL,
}, async t => {
  const f = await createNativePostgresFixture('station_activity');
  t.after(() => f.close());
  const { registerStationChatRoutes } = await import('../src/routes/station-chat-routes');
  const app = express();
  registerStationChatRoutes(app, (req: any, _res, next) => {
    req.user = { _id: 'viewer' }; next();
  }, (_req, res) => { res.sendStatus(403); });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await new Promise(resolve => server.once('listening', () => resolve(true)));
  const base = 'http://127.0.0.1:' + (server.address() as {port: number}).port + '/api/station-chat/rooms/activity?stations=';
  const read = async (viewer: boolean) => {
    const result = await fetch(base + ids.join(','), {headers: viewer ? {Authorization:'Bearer test'} : {}});
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'private, no-store');
    const payload = await result.json();
    assert.ok(Date.parse(payload.updatedAt));
    return payload.rooms as {stationId: string; lastMessageAt: string; expiresAt: string}[];
  };
  assert.equal((await fetch(base+'bad')).status, 400);
  await f.pool.query(`
    INSERT INTO users (id, username, email, full_name, is_public_profile)
      SELECT id,id,id||'@example.invalid',id,false
      FROM unnest(ARRAY['viewer','member','blocked','reverse','sanctioned','disabled']) id;
    UPDATE users SET status='blocked' WHERE id='disabled';
    INSERT INTO stations (id, station_uuid, name, url, country, is_list_visible)
      SELECT lpad(to_hex(i),24,'0'), 's'||i, 'Radio '||i, 'https://test.invalid/'||i, 'France', i!=5
      FROM generate_series(1,97) i;
    INSERT INTO station_chat_messages (id, station_id, user_id, client_id, content, created_at, deleted_at)
      SELECT i::text, lpad(to_hex(i),24,'0'),
        CASE i WHEN 6 THEN 'blocked' WHEN 7 THEN 'reverse' WHEN 8 THEN 'sanctioned'
            WHEN 9 THEN 'disabled' ELSE 'member' END,
        md5(i::text)::uuid, 'Text '||i, now() - CASE WHEN i=2 THEN interval '49 hours' ELSE interval '1 minute' END,
        CASE WHEN i=3 THEN now() END FROM generate_series(1,97) i WHERE i<>4;
    INSERT INTO station_chat_sessions (token_hash,station_id,identity_id,connected)
      VALUES ('lease','${id(4)}','listener',true);
    INSERT INTO station_chat_blocks VALUES ('viewer','blocked');
    INSERT INTO direct_chat_blocks(user_id,blocked_user_id) VALUES ('reverse','viewer');
    INSERT INTO station_chat_sanctions(user_id, expires_at, reason) VALUES ('sanctioned',now()+interval '1 hour','test');
    INSERT INTO station_chat_reports(id, station_id, message_id, reporter_id, content_snapshot, reason)
      VALUES ('r','${id(10)}','10','viewer','Text 10','test');
    INSERT INTO station_chat_messages(id,station_id,user_id,client_id,content,created_at)
      VALUES ('fallback','${id(10)}','member',md5('fallback')::uuid,'Hello',now()-interval '2 hours');
  `);
  const rows = await read(true);
  assert.equal(rows.length, 88);
  assert.deepEqual(rows.map(row => row.stationId), [id(1), ...ids.slice(9)]);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['expiresAt', 'lastMessageAt', 'stationId']);
  assert.equal(Date.parse(rows[0].expiresAt) - Date.parse(rows[0].lastMessageAt), 48*3_600_000);
  assert.ok(Date.parse(rows[1].lastMessageAt) < Date.parse(rows[0].lastMessageAt));
  assert.equal((await read(false)).length, 90);
  await f.pool.query("UPDATE station_chat_reports SET status='dismissed'; UPDATE station_chat_messages SET deleted_at=now() WHERE id='1'");
  const changed = await read(true);
  assert.equal(changed[0].stationId, id(10));
  assert.equal(changed[0].lastMessageAt, rows[0].lastMessageAt);
  assert.equal((await f.pool.query('SELECT count(*)::int AS n FROM station_chat_sessions')).rows[0].n, 1);
});
