import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNativePostgresFixture } from './helpers/native-postgres-fixture';

test('R&B public station lists, genre directory and detail counts agree without changing stored aliases',
  { skip: !process.env.PG_TEST_DATABASE_URL }, async () => {
    const fixture = await createNativePostgresFixture('seo_genre_membership');
    try {
      const { pgPublicGenres, pgGenreBySlug } = await import('../src/data/postgres-taxonomy-store');
      const { listStationsFromPostgres } = await import('../src/data/station-read-store');
      await fixture.insert('genres', { slug: 'rnb', name: 'R&B', isDiscoverable: true });
      const keys = [['r-b', 'rnb'], ['rnb'], ['r-and-b'], ['rock']];
      for (const [i, tags] of keys.entries()) {
        const id = String(i + 1).repeat(24);
        await fixture.insert('stations', { _id: id, slug: 'radio-' + i, name: 'Radio ' + i,
          stationuuid: 'test-uuid-' + i, url: 'https://stream.invalid/' + i, country: 'Austria',
          noIndex: false, lastCheckOk: true, isListVisible: true });
        for (const [position, genre_slug] of tags.entries()) {
          await fixture.insert('station_genres', { station_id: id, genre_slug, position });
        }
      }
      const list = await listStationsFromPostgres({ genre: 'rnb', limit: 15, page: 1, compact: true });
      assert.deepEqual(list.stations.map(row => row.slug).sort(), ['radio-0', 'radio-1', 'radio-2']);
      const genres = await pgPublicGenres('Austria', true);
      assert.equal(genres.find(g => g.slug === 'rnb')?.stationCount, 3);
      assert.ok(!genres.some(g => g.slug === 'r-b' || g.slug === 'r-and-b'));
      assert.equal((await pgGenreBySlug('rnb'))?.stationCount, 3);
      assert.equal((await fixture.pool.query('SELECT count(*)::int AS n FROM station_genres')).rows[0].n, 5);
    } finally { await fixture.close(); }
  });
