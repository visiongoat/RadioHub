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
    app.use(express.json());
    registerSocialListeningRoutes(app);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    endpoint = 'http://127.0.0.1:' + address.port + '/api/listening/activity';
  });
  after(async () => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    await fixture?.close();
  });
  const request = (ids: string[], viewer = 'viewer', followingOnly = false) =>
    fetch(endpoint + '/people?ids=' + ids.join(',') + (followingOnly ? '&followingOnly=1' : ''), {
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

  const activity = (id: string, route: 'preferences' | 'presence', body?: object) =>
    fetch(endpoint + '/' + route, {
      method: body ? 'PUT' : 'GET',
      headers: { Authorization: 'Bearer test-' + id, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  const authorize = (id: string) => fixture.pool.query(
    `INSERT INTO auth_tokens (id, token, user_id, last_used_at, expires_at)
     VALUES ($1, 'test-' || $1, $1, now(), now() + interval '1 hour')`, [id]);

  it('initializes active public email and social signups without fabricating a live station', async () => {
    const { pgCreateUser } = await import('../src/data/postgres-user-store');
    const signups = [
      { id: 'email', passwordHash: 'test' }, { id: 'google', googleId: 'gid' },
      { id: 'apple', appleId: 'aid' }, { id: 'facebook', facebookId: 'fid' },
    ];
    const revisions = new Set<string>();
    for (const signup of signups) {
      await pgCreateUser({ ...signup, email: signup.id + '@example.invalid' });
      await authorize(signup.id);
      const { audience, revision } = await (await activity(signup.id, 'preferences')).json();
      assert.equal(audience, 'everyone');
      assert.match(revision, /^[\da-f-]{36}$/);
      revisions.add(revision);
    }
    assert.equal(revisions.size, signups.length);
    assert.deepEqual(await evidence(signups.map(s => s.id)), []);
  });

  it('preserves missing and explicit preferences on existing profiles and never auto-enables private or inactive accounts', async () => {
    const { pgCreateUser, pgUpdateUser } = await import('../src/data/postgres-user-store');
    await fixture.pool.query(`INSERT INTO users (id, username, email, full_name, is_public_profile)
      VALUES ('legacy', 'legacy', 'legacy@example.invalid', 'Legacy', true)`);
    await pgCreateUser({ id: 'hidden-new', email: 'hidden-new@example.invalid', isPublicProfile: false });
    await pgCreateUser({ id: 'inactive-new', email: 'inactive-new@example.invalid', status: 'suspended' });
    for (const id of ['legacy', 'hidden-new', 'inactive-new']) {
      await pgUpdateUser(id, { isPublicProfile: true, status: 'active' });
      await authorize(id);
      assert.deepEqual(await (await activity(id, 'preferences')).json(), { audience: 'off', revision: null });
    }
    for (const [id, audience] of [['off', 'off'], ['followers', 'followers'], ['public', 'everyone']]) {
      await pgUpdateUser(id, { isPublicProfile: true });
      await authorize(id);
      assert.deepEqual(await (await activity(id, 'preferences')).json(), { audience, revision: 'test' });
    }
  });

  it('acknowledges only accepted publishes, rejects stale or hidden activity and allows idempotent clears', async () => {
    const { pgCreateUser, pgUpdateUser } = await import('../src/data/postgres-user-store');
    const id = 'publisher';
    await pgCreateUser({ id, email: id + '@example.invalid' });
    await authorize(id);
    const { revision } = await (await activity(id, 'preferences')).json();
    const publish = (stationId: string | null, version = revision, publisherId = 'phone') =>
      activity(id, 'presence', { stationId, publisherId, revision: version });
    for (const station of ['hidden', 'unknown']) {
      const rejected = await publish(station);
      assert.equal(rejected.status, 409);
      assert.equal((await rejected.json()).code, 'LISTENING_ACTIVITY_REJECTED');
    }
    assert.equal((await publish('radio')).status, 204);
    assert.equal((await publish(null, revision, 'another-phone')).status, 204);
    assert.deepEqual(await evidence([id]), [[id, false]]);
    assert.equal((await publish(null)).status, 204);
    assert.equal((await publish(null)).status, 204);
    assert.deepEqual(await evidence([id]), []);
    const next = await (await activity(id, 'preferences', { audience: 'followers' })).json();
    assert.equal((await publish('radio')).status, 409);
    assert.equal((await publish('radio', next.revision)).status, 204);
    assert.deepEqual(await evidence([id]), []);
    await pgUpdateUser(id, { isPublicProfile: false });
    assert.equal((await publish('radio', next.revision)).status, 409);
    const off = await (await activity(id, 'preferences', { audience: 'off' })).json();
    await pgUpdateUser(id, { isPublicProfile: true });
    assert.equal((await publish('radio', off.revision)).status, 409);
    assert.deepEqual(await evidence([id]), []);
  });
});
