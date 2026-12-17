import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { after, before, describe, it, mock } from 'node:test';
import pg from 'pg';

let client: pg.Client | undefined;
const query = mock.fn((config: pg.QueryConfig) => client ? client.query(config) : Promise.resolve({ rows: [] }));
mock.module('../src/postgres-runtime', { namedExports: { getPostgresPool: () => ({ query }) } });
const { getHomePopularityMetrics } = await import('../src/data/home-popular-store');

it('keeps an empty selection empty and bounds explicit batches before querying', async () => {
  assert.deepEqual(await getHomePopularityMetrics([]), new Map());
  await assert.rejects(getHomePopularityMetrics(Array(5_001).fill('station')), RangeError);
  assert.equal(query.mock.callCount(), 0);
});

it('binds deduplicated candidate ids in one query with a deadline', async () => {
  await getHomePopularityMetrics(['first', 'second', 'first']);
  assert.equal(query.mock.callCount(), 1);
  const [config] = query.mock.calls[0].arguments;
  assert.deepEqual(config.values, [['first', 'second']]);
  assert.equal((config as pg.QueryConfig & { query_timeout: number }).query_timeout, 5_000);
});

const connectionString = process.env.PG_TEST_DATABASE_URL;
describe('weekly home popularity', { skip: !connectionString }, () => {
  const schema = 'home_popular_' + randomBytes(8).toString('hex');
  const db = new pg.Client({ connectionString, ssl: process.env.PG_TEST_SSL === 'require' });
  before(async () => {
    await db.connect();
    await db.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}", public`);
    const migrations = new URL('../../../lib/db/migrations/', import.meta.url);
    for (const file of (await readdir(migrations)).filter(f => /^\d+.*\.sql$/.test(f)).sort()) {
      await db.query(await readFile(new URL(file, migrations), 'utf8'));
    }
    // Keep now() fixed at the bucket boundaries for inserts and both reads.
    await db.query(`BEGIN;
      INSERT INTO users (id, username, email, full_name, status)
        SELECT id, id, id || '@example.invalid', id, CASE WHEN id = 'blocked' THEN 'blocked' ELSE 'active' END
        FROM unnest(ARRAY['a', 'b', 'c', 'd', 'blocked', 'legacy']) AS id;
      UPDATE users SET source='{"isActive":false}' WHERE id='legacy';
      INSERT INTO stations (id, station_uuid, name, url, country, is_list_visible, visibility_expires_at, no_index)
        SELECT id, id, id, 'https://example.invalid/' || id, country, visible, expires, true FROM (VALUES
          ('main', 'Türkiye', true, null), ('rising', 'Germany', true, null),
          ('saved', null, false, now() - interval '1 minute'), ('hidden', 'France', false, null),
          ('empty', 'Spain', true, null)
        ) AS s(id, country, visible, expires);
      INSERT INTO listening_history
        (id, user_id, session_id, station_id, station_name, listen_duration, interaction_type, listened_at)
        SELECT (row_number() OVER ())::text, uid, coalesce(uid, 'guest'), station, station, seconds, kind, now() - age::interval
        FROM (VALUES
          ('a', 'main', 10, 'listen', '0 hours'), ('a', 'main', 20, 'listen', '1 hour'),
          ('a', 'main', 40, 'listen', '24 hours'), ('a', 'main', 50, 'listen', '48 hours'),
          ('b', 'main', 15, 'listen', '1 hour'), ('b', 'main', 15, 'listen', '26 hours'),
          ('c', 'main', 29, 'listen', '1 hour'), ('d', 'main', 80, 'listen', '25 hours'),
          ('a', 'main', 60, 'play', '1 hour'), ('a', 'main', 60, 'favorite', '1 hour'),
          (null, 'main', 60, 'listen', '1 hour'), ('blocked', 'main', 60, 'listen', '1 hour'), ('legacy', 'main', 60, 'listen', '1 hour'),
          ('a', 'main', 90, 'listen', '168 hours'), ('a', 'main', 90, 'listen', '-1 second'),
          ('a', 'main', -30, 'listen', '1 hour'), ('a', 'empty', 0, 'listen', '1 hour'),
          ('a', 'rising', 2147483647, 'listen', '1 hour'), ('a', 'rising', 600, 'listen', '2 hours'),
          ('a', 'rising', 15000, 'listen', '27 hours'), ('b', 'rising', 60, 'listen', '167 hours'),
          ('b', 'missing', 80, 'listen', '1 hour'), ('c', 'hidden', 80, 'listen', '1 hour')
        ) AS h(uid, station, seconds, kind, age);
      INSERT INTO user_favorites (user_id, station_id, created_at) VALUES
        ('a', 'main', now()), ('c', 'main', now() - interval '167 hours'),
        ('b', 'main', now() - interval '168 hours'), ('d', 'main', now() + interval '1 minute'),
        ('blocked', 'main', now()), ('a', 'saved', now());
    `);
    client = db;
  });
  after(async () => {
    client = undefined;
    try { await db.query(`ROLLBACK; DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
    finally { await db.end(); }
  });

  const main = { listeners: 3, seconds: 230, today: 1, yesterday: 2, favorites: 2 };
  const saved = { listeners: 0, seconds: 0, today: 0, yesterday: 0, favorites: 1 };
  it('counts unique active accounts per window, combines short batches and keeps favorite-only stations', async () => {
    const result = await getHomePopularityMetrics(['main', 'saved', 'empty', 'main']);
    assert.deepEqual(result, new Map([['main', main], ['saved', saved]]));
  });
  it('discovers low-vote stations globally, caps daily time and omits hidden and missing stations', async () => {
    const result = await getHomePopularityMetrics();
    assert.deepEqual(result, new Map([
      ['main', { ...main, votes: 0, country: 'Türkiye' }],
      ['saved', { ...saved, votes: 0, country: '' }],
      ['rising', { listeners: 2, seconds: 28_860, today: 1, yesterday: 1, favorites: 0, votes: 0, country: 'Germany' }],
    ]));
  });
});
