import assert from 'node:assert/strict';
import { after, before, beforeEach, mock, test } from 'node:test';
import { createNativePostgresFixture, type NativePostgresFixture } from './helpers/native-postgres-fixture';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import type pg from 'pg';

const connectionString = process.env.PG_TEST_DATABASE_URL;
let fixture: NativePostgresFixture; let pool: pg.Pool; let server: Server; let base: string;
let users: typeof import('../src/data/postgres-user-store');
let engagement: typeof import('../src/data/postgres-engagement-store');
const cache = new Map<string, unknown>();
let profileReads = 0;
before(async () => {
  if (!connectionString) return;
  const url = new URL(connectionString);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/radiohub_test');
  // Use the migrated tables, including the subscription fields used by the public cache key.
  fixture = await createNativePostgresFixture('profile_privacy');
  pool = fixture.pool;
  await pool.query(`INSERT INTO stations(id,station_uuid,name,url,is_list_visible)
    VALUES ('private-history','station-1','Listening history','https://radio.invalid/live',true)`);
  users = await import('../src/data/postgres-user-store');
  engagement = await import('../src/data/postgres-engagement-store');
  mock.module('../src/cache', { defaultExport: { get: async (key: string) => cache.get(key), set: async (key: string, value: unknown) => cache.set(key, value) } });
  mock.module('../src/services/user-engagement-service', { namedExports: { engagementStore: 'postgres', UserEngagementService: class {
    async getUserProfileBySlug() { profileReads++; return { _id: 'owner', displayName: `Revision ${profileReads}`, isPublic: true }; }
    async getUserFavoritesBySlug() { return { favorites: [{ _id: 'favorite' }] }; }
    async getRecentlyPlayed(value: string, limit: number) { return engagement.pgRecentlyPlayed(value, limit); }
  } } });
  mock.module('../src/data/auth-token-store', { namedExports: { findActiveAuthToken: async () => null } });
  mock.module('../src/services/pushNotificationService', { namedExports: { PushNotificationService: {} } });
  mock.module('../src/utils/quota-guard', { namedExports: { isQuotaExceeded: () => false, handleQuotaError() {}, isQuotaError: () => false, safeWrite() {} } });
  mock.module('../src/data/postgres-notification-store', { namedExports: { notificationStore: 'postgres', pgCreateNotification: async () => {} } });
  const { userEngagementRouter } = await import('../src/routes/user-engagement');
  const app = express(); app.use('/engagement', userEngagementRouter);
  server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/engagement`;
});
beforeEach(async () => {
  if (!pool) return;
  cache.clear(); profileReads = 0;
  await pool.query('DELETE FROM user_sessions; DELETE FROM users');
  const source = { resetPasswordToken: 'fixture-token-hash', resetPasswordExpires: new Date(Date.now() + 60000).toISOString(),
    recentlyPlayedStations: [{ stationId: 'private-history' }], notificationSettings: { favorites: true, nowPlaying: true, newStations: false, recommendations: false } };
  await pool.query(`INSERT INTO users(id,username,full_name,email,slug,password_hash,is_public_profile,status,source)
    VALUES ('owner','listener','Listener','owner@example.test','listener-slug','old-hash',true,'active',$1),
    ('other','other','Other','other@example.test','other-slug','unrelated',false,'active','{}')`, [JSON.stringify(source)]);
  await pool.query(`INSERT INTO auth_tokens(id,token,user_id,last_used_at,expires_at)
      SELECT id || '-token',id || '-fixture',id,now(),now()+interval '1 hour' FROM users;
    INSERT INTO user_sessions(sid,sess,expire) VALUES
      ('direct','{"userId":"owner"}',now()+interval '1 hour'),
      ('nested','{"user":{"userId":"owner"}}',now()+interval '1 hour'),
      ('passport','{"passport":{"user":"owner"}}',now()+interval '1 hour'),
      ('other','{"userId":"other"}',now()+interval '1 hour')`);
});
after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await fixture?.close();
  mock.restoreAll();
});

test('concurrent password resets consume the native token exactly once and revoke only the owner sessions', { skip: !connectionString }, async () => {
  const results = await Promise.all([users.pgResetUserPassword('fixture-token-hash', 'new-one'), users.pgResetUserPassword('fixture-token-hash', 'new-two')]);
  assert.equal(results.filter(Boolean).length, 1);
  const row = (await pool.query("SELECT password_hash,source FROM users WHERE id='owner'")).rows[0];
  assert.equal(row.password_hash, results[0] ? 'new-one' : 'new-two');
  assert.equal(row.source.passwordHash, row.password_hash);
  assert.equal('resetPasswordToken' in row.source, false); assert.equal('resetPasswordExpires' in row.source, false);
  assert.ok(row.source.recentlyPlayedStations);
  assert.equal(await users.pgResetUserPassword('fixture-token-hash', 'replay'), false);
  assert.deepEqual((await pool.query('SELECT id,is_revoked FROM auth_tokens ORDER BY id')).rows,
    [{ id: 'other-token', is_revoked: false }, { id: 'owner-token', is_revoked: true }]);
  assert.deepEqual((await pool.query('SELECT sid FROM user_sessions')).rows, [{ sid: 'other' }]);
});
test('expired tokens cannot update a password or revoke existing sessions', { skip: !connectionString }, async () => {
  await pool.query(`UPDATE users SET source=jsonb_set(source,'{resetPasswordExpires}',to_jsonb('2000-01-01T00:00:00Z'::text)) WHERE id='owner'`);
  assert.equal(await users.pgResetUserPassword('fixture-token-hash', 'new'), false);
  assert.equal((await pool.query("SELECT password_hash FROM users WHERE id='owner'")).rows[0].password_hash, 'old-hash');
  assert.equal((await pool.query('SELECT count(*)::int n FROM user_sessions')).rows[0].n, 4);
});
test('session revocation failure rolls back password and reset-token consumption', { skip: !connectionString }, async () => {
  await pool.query('ALTER TABLE auth_tokens ADD CONSTRAINT reject_revoke CHECK (NOT is_revoked)');
  try { await assert.rejects(users.pgResetUserPassword('fixture-token-hash', 'new'), { code: '23514', constraint: 'reject_revoke' }); }
  finally { await pool.query('ALTER TABLE auth_tokens DROP CONSTRAINT reject_revoke'); }
  const row = (await pool.query("SELECT password_hash,source FROM users WHERE id='owner'")).rows[0];
  assert.equal(row.password_hash, 'old-hash'); assert.equal(row.source.resetPasswordToken, 'fixture-token-hash');
});
test('concurrent partial notification changes preserve other preferences and source fields', { skip: !connectionString }, async () => {
  await Promise.all([users.pgUpdateUser('owner', { notificationSettings: { favorites: false } }), users.pgUpdateUser('owner', { notificationSettings: { recommendations: true } })]);
  const user = await users.pgFindUserById('owner');
  assert.deepEqual(user.notificationSettings, { favorites: false, nowPlaying: true, newStations: false, recommendations: true });
  assert.equal(user.resetPasswordToken, 'fixture-token-hash');
});
test('native public history and cache identity reject private profiles by ID, slug and username', { skip: !connectionString }, async () => {
  for (const value of ['owner', 'listener-slug', 'listener']) {
    assert.ok(await engagement.pgPublicProfileCacheIdentity(value));
    assert.equal((await engagement.pgRecentlyPlayed(value, 20)).length, 1);
  }
  await pool.query("UPDATE users SET is_public_profile=false WHERE id='owner'");
  for (const value of ['owner', 'listener-slug', 'listener']) {
    assert.equal(await engagement.pgPublicProfileCacheIdentity(value), null);
    assert.deepEqual(await engagement.pgRecentlyPlayed(value, 20), []);
  }
});
test('all four public HTTP routes recheck privacy before serving warm caches', { skip: !connectionString }, async () => {
  const paths = ['', '/favorites', '/full', '/recently-played'];
  for (const path of paths) assert.equal((await fetch(`${base}/profile/listener-slug${path}`)).status, 200);
  assert.equal(cache.size, 4);
  await users.pgUpdateUser('owner', { isPublicProfile: false });
  for (const path of paths) assert.equal((await fetch(`${base}/profile/listener-slug${path}`)).status, 404);
});
test('inactive public accounts cannot expose profiles through warm HTTP caches', { skip: !connectionString }, async () => {
  const paths = ['', '/favorites', '/full', '/recently-played'];
  for (const path of paths) assert.equal((await fetch(`${base}/profile/listener-slug${path}`)).status, 200);
  await pool.query("UPDATE users SET status='suspended' WHERE id='owner'");
  for (const value of ['owner', 'listener-slug', 'listener']) {
    assert.equal(await engagement.pgPublicProfileCacheIdentity(value), null);
    assert.deepEqual(await engagement.pgRecentlyPlayed(value, 20), []);
  }
  for (const path of paths) assert.equal((await fetch(`${base}/profile/listener-slug${path}`)).status, 404);
});
test('public cache identity and Premium visibility change even when only the subscription expires', { skip: !connectionString }, async () => {
  const identity = () => engagement.pgPublicProfileCacheIdentity('listener-slug');
  const standard = await identity();
  assert.ok(standard);
  await pool.query(`INSERT INTO subscriptions(user_id, plan, is_active, expires_at)
    VALUES ('owner', 'premium_monthly', true, now() + interval '1 hour')`);
  assert.notEqual(await identity(), standard);
  assert.equal((await engagement.pgPublicProfile('listener-slug')).isPremium, true);
  await pool.query("UPDATE subscriptions SET expires_at = now() - interval '1 minute' WHERE user_id = 'owner'");
  assert.equal(await identity(), standard);
  assert.equal((await engagement.pgPublicProfile('listener-slug')).isPremium, false);
});
test('profile revisions bypass obsolete cached public content without evicting unrelated entries', { skip: !connectionString }, async () => {
  const first = await (await fetch(`${base}/profile/listener-slug`)).json();
  const warm = await (await fetch(`${base}/profile/listener-slug`)).json(); assert.deepEqual(warm, first);
  await users.pgUpdateUser('owner', { fullName: 'Updated' });
  const updated = await (await fetch(`${base}/profile/listener-slug`)).json();
  assert.notEqual(updated.displayName, first.displayName); assert.equal(profileReads, 2);
});
