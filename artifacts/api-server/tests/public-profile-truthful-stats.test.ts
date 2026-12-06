import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';

let favoriteRows: any[] = [];
let userBio: string | null = null;
let profileSocial: unknown;
let subscription: { premium_plan: string; premium_active: boolean; premium_expires_at: Date | null } | undefined;
mock.module('../src/postgres-runtime', { namedExports: { getPostgresPool: () => ({ query: async (sql: string) => {
  if (sql.includes('AS revision')) return { rows: [{ id: 'fixture-user', revision: 'same-revision', ...subscription }] };
  if (sql.includes('SELECT u.*')) return { rows: [{ id: 'fixture-user', username: 'Listener', email: 'private@example.test',
    created_at: new Date('2024-03-12T12:00:00Z'), updated_at: new Date('2026-09-08T12:00:00Z'), is_public_profile: true,
    followers_count: 0, following_count: 0, is_following: false, bio: userBio, source: { profileSocial }, ...subscription }] };
  assert.match(sql, /FROM user_favorites/);
  return { rows: favoriteRows, rowCount: favoriteRows.length };
} }) } });
const { pgPublicProfile, pgPublicProfileCacheIdentity } = await import('../src/data/postgres-engagement-store');
after(() => mock.restoreAll());
test('empty favorite data never manufactures listening hours, unique played stations or peak hours', async () => {
  favoriteRows = [];
  const profile = await pgPublicProfile('fixture-user');
  assert.equal(profile.listeningStats.totalListenHours, null);
  assert.equal(profile.listeningStats.uniqueStationsListened, null);
  assert.deepEqual(profile.listeningStats.peakListeningHours, []);
  assert.equal(profile.favoriteStationsCount, 0);
  assert.equal(new Date(profile.createdAt).toISOString(), '2024-03-12T12:00:00.000Z');
  assert.equal(profile.email, undefined);
  assert.equal(profile.bio, '', 'an unset bio must not manufacture an English description');
});
test('real favorites determine favorite total/preferences only, never fabricated playback metrics', async () => {
  favoriteRows = [{ tags_raw: 'rock', country: 'Austria' }, { tags_raw: 'pop', country: 'Germany' }];
  const profile = await pgPublicProfile('fixture-user');
  assert.equal(profile.favoriteStationsCount, 2);
  assert.equal(profile.listeningStats.favoriteGenres.length, 2);
  assert.equal(profile.listeningStats.totalListenHours, null);
  assert.equal(profile.listeningStats.uniqueStationsListened, null);
});

test('counts genre aliases once per visible favorite and uses primary genres to break ties', async () => {
  favoriteRows = [{ tags_raw: 'hits, pop, HITS', country: 'Russia' }];
  const profile = await pgPublicProfile('fixture-user');
  assert.deepEqual(profile.listeningStats.favoriteGenres, [
    { genre: 'hits', count: 1, percentage: 100 },
    { genre: 'pop', count: 1, percentage: 100 },
  ]);

  favoriteRows = [
    { tags_raw: 'K-pop, kpop, K_POP, Pop, unknown', country: 'Germany' },
    { tags_raw: 'rock, kpop', country: 'Türkiye' },
    { tags_raw: 'pop, rock', country: 'Austria' },
  ];
  const expected = [
    { genre: 'k-pop', count: 2, percentage: 67 },
    { genre: 'pop', count: 2, percentage: 67 },
    { genre: 'rock', count: 2, percentage: 67 },
  ];
  assert.deepEqual((await pgPublicProfile('fixture-user')).listeningStats.favoriteGenres, expected);
  favoriteRows.reverse();
  assert.deepEqual((await pgPublicProfile('fixture-user')).listeningStats.favoriteGenres, expected);
});

test('public profiles preserve custom biography text', async () => {
  userBio = 'I listen to jazz / Ich höre Jazz.';
  try { assert.equal((await pgPublicProfile('fixture-user')).bio, userBio); }
  finally { userBio = null; }
});

test('only opted-in, validated social links leave the public profile projection', async () => {
  const links = { youtube: 'https://www.youtube.com/@megaradio', spotify: 'https://open.spotify.com/user/megafm?si=tracking' };
  try {
    profileSocial = { enabled: false, links };
    assert.equal((await pgPublicProfile('fixture-user')).socialLinks, undefined);
    profileSocial = { enabled: true, links };
    const profile = await pgPublicProfile('fixture-user');
    assert.deepEqual(profile.socialLinks, { ...links, spotify: 'https://open.spotify.com/user/megafm' });
    assert.equal(profile.profileSocial, undefined);
    profileSocial = { enabled: true, links: { facebook: 'https://facebook.com@example.org/radio' } };
    assert.equal((await pgPublicProfile('fixture-user')).socialLinks, undefined);
  } finally { profileSocial = undefined; }
});

test('publishes the Premium badge only for active Premium and invalidates the cached badge when access ends', async () => {
  const expiry = new Date(Date.now() + 60_000);
  try {
    assert.equal((await pgPublicProfile('fixture-user')).isPremium, false);
    subscription = { premium_plan: 'premium_monthly', premium_active: true, premium_expires_at: expiry };
    const active = await pgPublicProfile('fixture-user');
    assert.equal(active.isPremium, true);
    assert.equal(active.subscription, undefined);
    assert.equal(active.premium_expires_at, undefined);
    const activeKey = await pgPublicProfileCacheIdentity('fixture-user');
    subscription.premium_expires_at = new Date(Date.now() - 60_000);
    assert.equal((await pgPublicProfile('fixture-user')).isPremium, false);
    assert.notEqual(await pgPublicProfileCacheIdentity('fixture-user'), activeKey);
    subscription = { premium_plan: 'remove_ads', premium_active: true, premium_expires_at: expiry };
    assert.equal((await pgPublicProfile('fixture-user')).isPremium, false);
    subscription = { premium_plan: 'premium_lifetime', premium_active: true, premium_expires_at: null };
    assert.equal((await pgPublicProfile('fixture-user')).isPremium, true);
  } finally { subscription = undefined; }
});
