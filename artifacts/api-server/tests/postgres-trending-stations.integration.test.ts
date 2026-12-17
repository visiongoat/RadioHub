import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TrendingStation } from '../src/services/user-engagement-service';
import { createNativePostgresFixture } from './helpers/native-postgres-fixture';

test('trending ranks active favorites added in the last seven days separately from all-time totals',
  { skip: !process.env.PG_TEST_DATABASE_URL }, async t => {
    const fixture = await createNativePostgresFixture('trending_stations');
    t.after(() => fixture.close());
    const { pgTrendingStations, pgCommunityFavorites, pgSetFavorite } = await import('../src/data/postgres-engagement-store');
    await fixture.pool.query(`
      INSERT INTO users (id, username, email, full_name)
        SELECT id, id, id || '@example.invalid', id FROM unnest(ARRAY['a','b','c','d']) id;
      INSERT INTO stations (id, station_uuid, name, url, country, votes, is_list_visible)
        VALUES ('recent','s1','Recent','https://example.invalid/1','Austria',25,true),
               ('older','s2','Older','https://example.invalid/2','Austria',9000,true),
               ('other','s3','Other','https://example.invalid/3','Germany',0,true),
               ('hidden','s4','Hidden','https://example.invalid/4','Austria',10000,false);
      INSERT INTO user_favorites (user_id, station_id, created_at)
        VALUES ('a','recent',now() - interval '167 hours'),
               ('b','recent',now()),
               ('c','recent',now() - interval '169 hours'),
               ('d','recent',now() + interval '1 hour'),
               ('a','older',now() - interval '8 days'),
               ('b','older',now() - interval '90 days'),
               ('c','older',now() - interval '1 year'),
               ('a','other',now()),
               ('a','hidden',now());
    `);

    const { trending, meta } = await pgTrendingStations(undefined, 10);
    assert.equal(meta.country, 'global');
    assert.equal(meta.count, 3);
    assert.deepEqual(trending.map((item: TrendingStation) =>
      [item.stationId, item.totalFavorites, item.weeklyFavorites, item.trendingScore]), [
      ['recent', 4, 2, 2.5],
      ['other', 1, 1, 1],
      ['older', 3, 0, 0],
    ]);
    assert.equal((await pgTrendingStations('Austria', 1)).trending[0].stationId, 'recent');
    assert.equal((await pgTrendingStations('Germany', 1)).trending[0].stationId, 'other');

    await pgSetFavorite('a', 'other', false);
    assert.equal((await pgTrendingStations('Germany', 1)).meta.count, 0);
    await pgSetFavorite('a', 'other', true);
    await pgSetFavorite('a', 'other', true);
    const [restored] = (await pgTrendingStations('Germany', 1)).trending;
    assert.equal(restored.totalFavorites, 1);
    assert.equal(restored.weeklyFavorites, 1);

    // TR used to match ausTRia via substring matching, while Turkey missed Türkiye.
    await fixture.pool.query(`
      INSERT INTO stations (id, station_uuid, name, url, country, votes, is_list_visible)
        VALUES ('turkish','s5','Turkish','https://example.invalid/5','Türkiye',1,true);
      INSERT INTO user_favorites (user_id, station_id, created_at) VALUES ('a','turkish',now());
    `);
    for (const country of ['TR', 'tur', ' Turkey ', 'Türkiye', 'Turkiye']) {
      const popular = (await pgTrendingStations(country, 10)).trending;
      const community = (await pgCommunityFavorites(country, undefined, 10)).favorites;
      assert.deepEqual(popular.map((r: TrendingStation) => r.stationId), ['turkish'], country);
      assert.deepEqual(community.map((r: {stationId: string}) => r.stationId), ['turkish'], country);
    }
    assert.equal((await pgTrendingStations('AT', 10)).meta.count, 2);
    assert.equal((await pgTrendingStations('%', 10)).meta.count, 0);
    assert.equal((await pgTrendingStations('Global', 10)).meta.count, 4);
  });
