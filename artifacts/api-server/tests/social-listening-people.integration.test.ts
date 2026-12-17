import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import type { Server } from 'node:http';
import express from 'express';
import { createNativePostgresFixture } from './helpers/native-postgres-fixture';

describe('Listening activity follow evidence', { skip: !process.env.PG_TEST_DATABASE_URL }, () => {
  let fixture: Awaited<ReturnType<typeof createNativePostgresFixture>>;
  let server: Server, endpoint: string;
  const people = ['viewer', 'other', 'public', 'followers', 'reverse', 'stranger', 'off',
    'private', 'suspended', 'expired', 'offline', 'blocked', 'blockedby'];
  before(async () => {
    fixture = await createNativePostgresFixture('social_listening_people');
    const { pool } = fixture;
    await pool.query(`INSERT INTO users (id, username, email, full_name, is_public_profile, status)
      SELECT id, id, id || '@example.invalid', id, id <> 'private',
             CASE WHEN id = 'suspended' THEN 'suspended' ELSE 'active' END
      FROM unnest($1::text[]) id`, [people]);
    await pool.query(`
      INSERT INTO auth_tokens (id, token, user_id, last_used_at, expires_at)
        SELECT id, 'test-' || id, id, now(), now() + interval '1 hour' FROM users
        WHERE id IN ('viewer', 'other', 'suspended');
      INSERT INTO stations (id, station_uuid, name, url, is_list_visible)
        VALUES ('radio', 'a', 'Live', 'https://radio.invalid/a', true),
               ('hidden', 'b', 'Hidden', 'https://radio.invalid/b', false);
      INSERT INTO listening_activity (user_id, audience, revision, station_id, expires_at)
        SELECT id, CASE WHEN id IN ('followers', 'stranger') THEN 'followers'
                        WHEN id IN ('other', 'off') THEN 'off' ELSE 'everyone' END,
               'test', CASE WHEN id = 'offline' THEN 'hidden' ELSE 'radio' END,
               CASE WHEN id = 'expired' THEN now() - interval '1 minute' ELSE now() + interval '1 minute' END
        FROM users;
      INSERT INTO user_follows (follower_id, following_id)
        SELECT 'viewer', id FROM users WHERE id NOT IN ('viewer', 'other', 'reverse', 'stranger');
      INSERT INTO user_follows (follower_id, following_id) VALUES ('reverse', 'viewer');
      INSERT INTO direct_chat_blocks (user_id, blocked_user_id) VALUES ('viewer', 'blocked'), ('blockedby', 'viewer');
    `);
    const { registerSocialListeningRoutes } = await import('../src/routes/social-listening-routes');
    const app = express();
    registerSocialListeningRoutes(app);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    endpoint = 'http://127.0.0.1:' + address.port + '/api/listening/activity/people?ids=';
  });
  after(async () => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    await fixture?.close();
  });
  const request = (ids: string[], viewer = 'viewer', followingOnly = false) =>
    fetch(endpoint + ids.join(',') + (followingOnly ? '&followingOnly=1' : ''), {
      headers: viewer ? { Authorization: 'Bearer test-' + viewer } : {},
    });
  async function evidence(ids: string[], viewer = 'viewer', followingOnly = false) {
    const response = await request(ids, viewer, followingOnly);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const { listeners } = await response.json();
    return listeners.map((row: any) => [row.userId, row.isFollowing]).sort();
  }
  it('distinguishes following from a reverse follow and filters private or unavailable activity', async () => {
    assert.deepEqual(await evidence([...people, 'public']), [['followers', true], ['public', true], ['reverse', false]]);
    assert.deepEqual(await evidence(people, 'viewer', true), [['followers', true], ['public', true]]);
  });
  it('uses the authenticated viewer and never grants another viewer followers-only access', async () => {
    const ids = ['public', 'followers'];
    assert.deepEqual(await evidence(ids), [['followers', true], ['public', true]]);
    assert.deepEqual(await evidence(ids, 'other'), [['public', false]]);
    assert.deepEqual(await evidence(ids, 'other', true), []);
  });
  it('requires an active member and keeps ID validation and read bounds', async () => {
    assert.equal((await request(['public'], '')).status, 401);
    assert.equal((await request(['public'], 'suspended')).status, 403);
    assert.equal((await request(['bad!'])).status, 400);
    assert.equal((await request(Array.from({ length: 41 }, (_, i) => String(i)))).status, 400);
  });
});
