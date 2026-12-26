import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import pg from 'pg';
import { PostgresCatalogStore } from '../src/data/postgres-catalog-store';

describe('Native PostgreSQL public catalog', { skip: !process.env.PG_TEST_DATABASE_URL }, () => {
  const schema = `public_catalog_${process.pid}_${randomBytes(6).toString('hex')}`;
  const options = { connectionString: process.env.PG_TEST_DATABASE_URL, ssl: process.env.PG_TEST_SSL === 'require' ? { rejectUnauthorized: true } : false };
  const admin = new pg.Pool({ ...options, max: 1 });
  const pool = new pg.Pool({ ...options, max: 8, options: `-c search_path=${schema},public` });
  const catalog = new PostgresCatalogStore(pool);
  const cache = new Map<string, any>();
  let read: typeof import('../src/data/station-read-store');
  let write: typeof import('../src/data/station-write-store');
  let taxonomy: typeof import('../src/data/postgres-taxonomy-store');
  let server: Server;
  let schemaCreated = false;
  let base = '';
  const station = (id: string, extra: Record<string, unknown> = {}) => ({ _id: id, stationuuid: `uuid-${id}`, name: id, url: `https://stream.invalid/${id}`, country: 'Germany', countryCode: 'DE', ...extra });
  before(async () => {
    assert.match(schema, /^public_catalog_\d+_[a-f0-9]{12}$/);
    await admin.query(`CREATE SCHEMA "${schema}"`); schemaCreated = true;
    const migrations = path.resolve(import.meta.dirname, '../../../lib/db/migrations');
    for (const file of (await readdir(migrations)).filter((file) => /^\d+.*\.sql$/.test(file)).sort()) await pool.query(await readFile(path.join(migrations, file), 'utf8'));
    mock.module('../src/postgres-runtime', { namedExports: { getPostgresPool: () => pool, getPostgresCoordinationPool: () => pool } });
    const manager = {
      get: async (key: string) => cache.get(key) ?? null,
      getSWR: async (key: string) => cache.get(key) ?? null,
      set: async (key: string, value: any) => { cache.set(key, value); },
      getOrSetSingleFlight: async (key: string, compute: () => Promise<any>) => {
        if (cache.has(key)) return cache.get(key);
        const value = await compute(); cache.set(key, value); return value;
      },
      getOrSetSWR: async (key: string, compute: () => Promise<any>) => cache.get(key) ?? compute(),
    };
    mock.module('../src/cache', { defaultExport: manager, namedExports: { CacheManager: manager, CacheKeys: { genres: (...args: any[]) => JSON.stringify(args) } } });
    mock.module('../src/services/precomputed-genres', { namedExports: { PrecomputedGenresService: { refreshAll: async () => {} } } });
    mock.module('../src/services/recommendation-engine', { namedExports: { RecommendationEngine: {} } });
    // The shared UI helpers also start an unrelated slug-job cleanup interval.
    mock.module('../src/routes/shared-utils', { namedExports: {
      stripPlaceholders: (value: any) => value, tvSlimStation: (value: any) => value, tvSlimGenre: (value: any) => value,
      tvValidateParams: (query: any) => ({ page: Number(query.page) || 1, limit: Number(query.limit) || 25 }),
    } });
    read = await import('../src/data/station-read-store');
    write = await import('../src/data/station-write-store');
    taxonomy = await import('../src/data/postgres-taxonomy-store');
    const { registerPublicStationRoutes } = await import('../src/routes/station-public-routes');
    const { registerGenresCountriesRoutes } = await import('../src/routes/genres-countries-routes');
    const app = express(); app.use(express.json());
    const deps = { requireAdmin: (req: any, res: any, next: () => void) => req.headers['x-test-admin'] === 'true' ? next() : res.status(401).end() };
    registerPublicStationRoutes(app, deps); registerGenresCountriesRoutes(app, deps);
    server = await new Promise<Server>((resolve) => { const result = app.listen(0, '127.0.0.1', () => resolve(result)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(async () => { cache.clear(); await pool.query('TRUNCATE stations,genres CASCADE'); });
  it('paginates only playable siblings of the requested station in its own media group', async () => {
    const member = (id: string, extra = {}) => station(id, { mediaGroupId: 'TRT', ...extra });
    await catalog.insertMany([
      member('source'), member('hidden', { isListVisible: false }), member('redirect', { redirectToSlug: 'source' }),
      station('different', { mediaGroupId: 'ABC' }), station('none'), station('other'),
      ...Array.from({ length: 31 }, (_, i) => member('s' + i, { votes: i, secret: 'private' })),
    ]);
    const get = (id: string, offset = '0') => fetch(base + '/api/stations/' + id + '/media-group?offset=' + offset);
    const first = await (await get('source')).json();
    assert.equal(first.stations.length, 30);
    assert.equal(first.stations[0]._id, 's30');
    assert.equal(first.stations[0].secret, undefined);
    assert.equal(first.nextOffset, 30);
    const second = await (await get('source', '30')).json();
    assert.deepEqual(second.stations.map((s: any) => s._id), ['s0']);
    assert.equal(second.nextOffset, null);
    for (const id of ['hidden', 'none', 'different']) assert.deepEqual((await (await get(id)).json()).stations, []);
    assert.equal((await get('source', '-1')).status, 400);
  });
  after(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    mock.restoreAll(); await pool.end();
    try { if (schemaCreated) { assert.match(schema, /^public_catalog_\d+_[a-f0-9]{12}$/); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); } }
    finally { await admin.end(); }
  });
  it('keeps global mobile discovery unscoped, preserves explicit countries and returns catalog genres without raw tags', async () => {
    await catalog.insertMany([
      station('tr', { name: 'Radio 1', country: 'Türkiye', countryCode: 'TR', votes: 50, language: 'Turkish' }),
      station('de', { name: 'Radio 1', votes: 30, language: 'German' }),
      station('hidden', { votes: 100, isListVisible: false }),
    ]);
    await pool.query("INSERT INTO station_genres(station_id,genre_slug,position) VALUES ('tr','rock',1),('tr','pop',0),('de','rock',0),('hidden','rock',0)");
    for (const country of ['Global', 'global', 'ALL', 'TR', 'Türkiye', 'DE']) {
      const expected = country === 'DE' ? ['de'] : ['TR', 'Türkiye'].includes(country) ? ['tr'] : ['tr', 'de'];
      for (const path of ['stations/popular?country=', 'stations?genre=rock&country=', 'stations/precomputed?countryName=']) {
        const response = await fetch(base + '/api/' + path + encodeURIComponent(country) + '&slim=1');
        assert.equal(response.status, 200);
        const result = await response.json();
        const rows = Array.isArray(result) ? result : result.stations;
        assert.deepEqual(rows.map((s: any) => s._id), expected, country + path);
        for (const row of rows) {
          assert.deepEqual(row.genres, row._id === 'tr' ? ['pop', 'rock'] : ['rock']);
          assert.equal(row.language, row._id === 'tr' ? 'Turkish' : 'German');
          assert.equal(row._catalog_genres, undefined);
        }
      }
    }
  });
  it('isolates the Home opt-in, discovers a low-vote rising station beyond rank 400 and preserves playback', async () => {
    await pool.query(`
      INSERT INTO stations (id, station_uuid, name, url, country, votes, is_list_visible)
        SELECT 'old'||i, 'uuid'||i, 'Old '||i, 'https://radio.invalid/'||i, 'Austria', 5000-i, true
        FROM generate_series(1,405) i;
      INSERT INTO users (id, username, email, full_name)
        SELECT 'member'||i, 'member'||i, i||'@example.invalid', 'Listener' FROM generate_series(1,10) i;
    `);
    await catalog.insertMany([
      station('rising',{country:'Austria',votes:1,urlHigh:'https://example.invalid/hq'}),
      station('bad',{country:'Austria',votes:12000,lastCheckOk:false}),
      station('de',{country:'Germany',votes:30000}),
      station('hidden',{country:'Austria',votes:31000,isListVisible:false}),
    ]);
    await pool.query(`INSERT INTO listening_history
      (id,user_id,session_id,station_id,station_name,listen_duration,interaction_type,listened_at)
      SELECT 'listen'||i, 'member'||i, 's'||i, 'rising', 'Rising', 900, 'listen', now()
      FROM generate_series(1,10) i`);
    const url = base + '/api/stations/popular?country=Austria&limit=100&slim=1&excludeBroken=true';
    const legacy = await (await fetch(url)).json();
    const rows = await (await fetch(url+'&home=1')).json();
    assert.equal(rows.length, 100);
    assert.equal(new Set(rows.map((s:any)=>s._id)).size, 100);
    assert.equal(rows[0]._id, 'rising');
    assert.deepEqual(await (await fetch(url+'&home=1&tv=1')).json(), rows);
    const tv = await (await fetch(url+'&tv=1')).json();
    assert.ok(tv.every((s:any) => !s.homePopularity));
    assert.ok(rows[0].homePopularity.rise > 0);
    assert.deepEqual(Object.keys(rows[0].homePopularity).sort(), ['rise','score']);
    assert.equal(rows[0].urlHigh, 'https://example.invalid/hq');
    assert.ok(rows.every((s:any) => s.country==='Austria' && !['bad','hidden'].includes(s._id)));
    assert.ok(legacy.every((s:any) => s._id!=='rising' && !s.homePopularity));
    assert.deepEqual(await (await fetch(url)).json(), legacy);
  });

  it('keeps global coverage and a positive rise even when the top 100 are dominated by one country', async () => {
    await pool.query(`
      INSERT INTO stations (id, station_uuid, name, url, country, votes, is_list_visible)
        SELECT 'main'||i, 'uuid'||i, 'Old '||i, 'https://radio.invalid/'||i, 'Austria', 5000-i, true
        FROM generate_series(1,150) i`);
    await catalog.insertMany(['Germany','France','Spain','Portugal'].map((country,i) =>
      station('local'+i, {country,votes:4-i})));
    const activity = new Map([
      ['local3',{listeners:2, today:2, yesterday:0, seconds:60, favorites:0}],
      ...Array.from({length:150}, (_,i) => ['main'+(i+1), {
        listeners:50, today:5, yesterday:5, seconds:5000, favorites:30,
      }] as const),
    ]);
    const result = await read.getPopularStationsFromPostgres({limit:100,compact:true,activity});
    assert.equal(result.length, 100);
    assert.ok(new Set(result.map(s => s.country)).size >= 4);
    assert.ok(result.some(s => s._id==='local3' && s.homePopularity.rise > 0));
    assert.equal(result[0]._id, 'main1');
  });
  it('retains distinct global names and collapses exact simulcasts before returning popular cards', async () => {
    await catalog.insertMany([
      station('amor', { name: 'Amor FM', votes: 6 }), station('or', { name: 'Or FM', votes: 5 }),
      station('news', { name: '新闻 1', votes: 4 }), station('music', { name: '音乐 1', votes: 3 }),
      station('duplicate', { name: 'Radio Amor', votes: 2 }),
      station('simulcast', { name: 'Simulcast', votes: 1, urlResolved: 'https://stream.invalid/amor' }),
    ]);
    const result = await read.getPopularStationsFromPostgres({ limit: 10, compact: true });
    assert.deepEqual(result.map(s => s._id), ['amor', 'or', 'news', 'music']);
  });
  it('matches spelling aliases without merging distinct catalog genres from one SEO category', async () => {
    await catalog.insertMany([station('a'), station('b'), station('c'), station('d')]);
    await pool.query("INSERT INTO station_genres(station_id,genre_slug,position) VALUES ('a','quran',0),('b','christian',0),('c','rnb',0),('d','r-b',0)");
    const byGenre = async (genre: string) => (await read.listStationsFromPostgres({ genre, compact: true })).stations.map(s => s._id).sort();
    assert.deepEqual(await byGenre('quran'), ['a']);
    assert.deepEqual(await byGenre('r-b'), ['c', 'd']);
    assert.deepEqual(await read.getRelatedStationsFromPostgres('a', 5), []);
    assert.deepEqual((await read.getRelatedStationsFromPostgres('d', 5))!.map(s => s._id), ['c']);
  });
  it('does not turn a partial tag into a similar station or ignore catalog-only genre matches', async () => {
    await catalog.insertMany([
      station('anchor', { tags: 'pop' }),
      station('same', { tags: 'news, Pop', votes: 20 }),
      station('taxonomy', { votes: 30 }),
      station('legacy', { genre: 'Pop', votes: 10 }),
      station('other', { tags: 'k-pop', votes: 40 }),
      station('wrong-country', { tags: 'pop', votes: 50, country: 'France' }),
      station('offline', { tags: 'pop', votes: 60, isListVisible: false }),
    ]);
    await pool.query("INSERT INTO station_genres(station_id,genre_slug,position) VALUES ('taxonomy','pop',0)");
    for (const slim of [true, false]) {
      const response = await fetch(base + '/api/stations/similar/anchor?slim=' + Number(slim));
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).map((s: any) => s._id), ['taxonomy', 'same', 'legacy']);
    }
    assert.deepEqual((await read.getRelatedStationsFromPostgres('taxonomy', 5))!.map(s => s._id), ['same', 'legacy', 'anchor']);
  });
  it('always uses PostgreSQL, resolves aliases and keeps canonical columns authoritative', async () => {
    assert.equal(read.stationReadMode, 'postgres'); assert.equal(write.stationWriteMode, 'postgres');
    await catalog.insertMany([station('one', { slug: 'canonical', slugAliases: ['old-name'], descriptions: { de: 'Beschreibung' } })]);
    await pool.query("UPDATE stations SET source=source||'{\"name\":\"stale\",\"votes\":999}'::jsonb WHERE id='one'");
    assert.equal((await read.getStationByIdentifier('old-name')).name, 'one');
    assert.equal((await read.getStationByIdentifier('canonical')).votes, 0);
    assert.equal(await read.getStationByIdentifier('missing'), null);
    assert.equal(await read.stationSlugExists('canonical', 'two'), true);
    await read.updateStationDerivedFields('one', { slug: 'renamed', noIndex: true });
    assert.equal((await read.getStationByIdentifier('renamed')).noIndex, true);
  });
  it('matches literal wildcards and exact genre tokens with deterministic totals on empty pages', async () => {
    await catalog.insertMany([station('literal', { name: '100% Music', tags: 'rock' }),station('other', { name: '1000 Music', tags: 'rockabilly' })]);
    assert.deepEqual((await read.listStationsFromPostgres({ search: '100%', page: 1, limit: 10 })).stations.map((s) => s._id), ['literal']);
    assert.equal((await read.listStationsFromPostgres({ country: '%', page: 1, limit: 10 })).totalCount, 0);
    const empty = await read.listStationsFromPostgres({ genre: 'rock', page: 3, limit: 1 });
    assert.equal(empty.totalCount, 1); assert.deepEqual(empty.stations, []); assert.equal(empty.pagination.pages, 1);
  });
  it('ranks literal station brands above popular subchannels and preserves joined localized names', async () => {
    await catalog.insertMany([
      station('maximum-exact',{name:'MAXIMUM',votes:1}), station('maximum-target',{name:'Radyo Maximum',votes:0}),
      ...Array.from({length:40},(_,i)=>station(`theme-${i}`,{name:`Radio Maximum - Theme ${i}`,votes:90000+i})),
      station('viyana',{name:'ViyanaFM'}),station('vienna',{name:'Vienna FM',votes:90000}),
      station('siran',{name:'Radyo ŞİRAN'}),station('unrelated',{name:'Radyo Seven',votes:999999}),
    ]);
    assert.deepEqual((await read.listStationsFromPostgres({search:'maximum',page:1,limit:2})).stations.map(s=>s._id),['maximum-exact','maximum-target']);
    for(const search of ['viyana','viyana fm','VİYANA FM','viyana-fm'])
      assert.equal((await read.listStationsFromPostgres({search,page:1,limit:10})).stations[0]._id,'viyana');
    assert.equal((await read.listStationsFromPostgres({search:'siran',page:1,limit:10})).stations[0]._id,'siran');
    assert.ok(!(await read.listStationsFromPostgres({search:'radyo maximum',page:1,limit:10})).stations.some(s=>s._id==='unrelated'));
  });
  it('SSR genre native pages stay compact and match the public native membership/order', async () => {
    const archive = 'ARCHIVED_ARTICLE_NOT_A_CARD '.repeat(1000);
    await catalog.insertMany(Array.from({ length: 32 }, (_, i) => station(`genre-${String(i).padStart(2, '0')}`, {
      slug: `genre-${i}`, tags: 'jazz', votes: 32 - i, descriptions: { en: { full: archive }, de: { full: archive } },
    })));
    const { readSeoGenrePage } = await import('../src/data/postgres-seo-directory-store');
    const first = await readSeoGenrePage('jazz', 1);
    const second = await readSeoGenrePage('jazz', 2);
    const expected = await read.listStationsFromPostgres({ genre: 'jazz', sort: 'votes', page: 2, limit: 15 });
    assert.equal(first.stations.length, 15); assert.equal(second.stations.length, 15);
    assert.equal(second.total, 32); assert.equal(second.totalPages, 3);
    assert.deepEqual(second.stations.map(row => row._id), expected.stations.map(row => row._id));
    assert.ok(first.stations.every(row => !second.stations.some(next => next._id === row._id)));
    assert.ok(!JSON.stringify(second).includes(archive));
    assert.ok(second.stations.every(row => Object.keys(row.descriptions).length === 0));
    assert.equal((await readSeoGenrePage('jazz', 3)).stations.length, 2);
    assert.deepEqual((await readSeoGenrePage('jazz', 4)).stations, []);
  });
  it('SSR city pagination reads country AND city aliases, not country=city or a country-wide fallback', async () => {
    await catalog.insertMany([
      ...Array.from({ length: 62 }, (_, i) => station(`berlin-${String(i).padStart(2, '0')}`, { slug: `berlin-${i}`, name: `Berlin Radio ${i}`, tags: 'news' })),
      station('outside-city', { slug: 'outside-city', name: 'Hamburg Radio', votes: 100000 }),
      station('other-country', { slug: 'other-country', name: 'Berlin Radio France', country: 'France', votes: 100000 }),
      station('vienna-name', { slug: 'vienna-name', name: 'Vienna Radio', country: 'Austria' }),
      station('wien-tag', { slug: 'wien-tag', name: 'Austria Radio', country: 'Austria', tags: 'wien' }),
    ]);
    const { readSeoCityPage } = await import('../src/data/postgres-seo-directory-store');
    const first = await readSeoCityPage('Germany', 'berlin', 1);
    const second = await readSeoCityPage('Germany', 'berlin', 2);
    assert.equal(first.total, 62); assert.equal(first.stations.length, 60); assert.equal(second.stations.length, 2);
    assert.ok([...first.stations, ...second.stations].every(row => row.country === 'Germany' && row.name.startsWith('Berlin Radio')));
    assert.ok(first.stations.every(row => !second.stations.some(next => next._id === row._id)));
    for (const city of ['wien', 'vienna']) assert.equal((await readSeoCityPage('Austria', city, 1)).total, 2);
  });
  it('explicit US genre SSR and API pages share the canonical DB country, count, slice and cache scope', async () => {
    await catalog.insertMany(Array.from({ length: 31 }, (_, i) => station(`us-${String(i).padStart(2, '0')}`, {
      slug: `us-${i}`, tags: 'jazz', country: 'The United States Of America', countryCode: 'US', votes: 31 - i,
    })));
    const { readSeoGenrePage } = await import('../src/data/postgres-seo-directory-store');
    const first = await readSeoGenrePage('jazz', 1, 'United States');
    const second = await readSeoGenrePage('jazz', 2, 'United States');
    const response = await fetch(`${base}/api/genres/jazz/stations?country=United%20States&page=2&limit=15`);
    assert.equal(response.status, 200);
    const api = await response.json() as any;
    assert.equal(first.total, 31); assert.equal(second.total, api.total);
    assert.equal(second.totalPages, api.pages); assert.equal(second.stations.length, 15);
    assert.deepEqual(second.stations.map(row => row._id), api.stations.map((row: any) => row._id));
    assert.deepEqual(await readSeoGenrePage('jazz', 2, 'The United States Of America'), second);
  });
  it('genre quality sample filters noindex/missing slugs before LIMIT and does not prefer logos over votes', async () => {
    await catalog.insertMany([
      ...Array.from({ length: 12 }, (_, i) => station(`excluded-${i}`, { slug: `excluded-${i}`, tags: 'jazz', votes: 10000, noIndex: true, favicon: 'https://logo.invalid/a.png' })),
      ...Array.from({ length: 12 }, (_, i) => station(`no-slug-${i}`, { slug: null, tags: 'jazz', votes: 10000, favicon: 'https://logo.invalid/a.png' })),
      station('empty-slug', { slug: '', tags: 'jazz', votes: 10000 }),
      ...Array.from({ length: 8 }, (_, i) => station(`eligible-${i}`, { slug: `eligible-${i}`, tags: 'jazz', votes: 1000 - i, favicon: '' })),
      ...Array.from({ length: 24 }, (_, i) => station(`junk-${i}`, { name: 'Audio Test Stream', slug: `test-stream-${i}`, tags: 'jazz', votes: 10, favicon: 'https://logo.invalid/a.png' })),
    ]);
    const { readSeoGenreQualityPage } = await import('../src/data/postgres-seo-directory-store');
    const { isJunkStation } = await import('../src/seo/junk-station-rules');
    const sample = await readSeoGenreQualityPage('jazz');
    assert.equal(sample.stations.length, 24);
    assert.deepEqual(sample.stations.slice(0, 8).map(row => row._id), Array.from({ length: 8 }, (_, i) => `eligible-${i}`));
    assert.ok(sample.stations.every(row => row.slug && row.noIndex !== true));
    assert.equal(sample.stations.filter(row => !isJunkStation(row)).length, 8);
  });
  it('prioritizes canonical slug then ID without scanning legacy aliases on a direct hit', async () => {
    await catalog.insertMany([
      station('canonical-owner', { slug: 'collision', slugAliases: ['old-canonical'], descriptions: { de: { full: 'Kept article' } } }),
      station('collision', { slug: 'id-owner' }),
      station('alias-owner', { slug: 'alias-owner', slugAliases: ['collision', 'alias-only', 'id-owner'] }),
    ]);
    const observe = mock.method(pool, 'query');
    let sql = '';
    try {
      assert.equal((await read.getStationByIdentifier('collision'))._id, 'canonical-owner');
      sql = observe.mock.calls[0].arguments[0] as string;
      assert.equal(observe.mock.callCount(), 1, 'The lookup stays a single snapshot/round trip');
    } finally { observe.mock.restore(); }
    const plan = (await pool.query('EXPLAIN (ANALYZE,FORMAT JSON) ' + sql, ['collision'])).rows[0]['QUERY PLAN'][0].Plan;
    const nodes = (node: any): any[] => [node, ...(node.Plans || []).flatMap(nodes)];
    const aliases = nodes(plan).filter(node => String(node.Filter || '').includes('ANY (slug_aliases)'));
    assert.ok(aliases.length > 0, 'The legacy alias fallback remains present');
    assert.ok(aliases.every(node => node['Actual Loops'] === 0), 'Canonical hits must not execute the full alias scan');
    assert.equal((await read.getStationByIdentifier('id-owner'))._id, 'collision');
    assert.equal((await read.getStationByIdentifier('alias-only'))._id, 'alias-owner');
    assert.equal((await read.getStationByIdentifier('old-canonical')).descriptions.de.full, 'Kept article');
    assert.equal(await read.getStationByIdentifier('not-a-station'), null);
    await pool.query("UPDATE stations SET slug='new-canonical' WHERE id='canonical-owner'");
    assert.equal((await read.getStationByIdentifier('collision'))._id, 'collision', 'ID must beat another station alias');
  });
  it('bounds IDs before loading wide list rows while preserving all sorts, pages and exact totals', async () => {
    const article = { de: { full: 'Full station text '.repeat(2000) } };
    await catalog.insertMany([
      station('a', { name: 'Alpha', favicon: 'https://logo.invalid/a', votes: 5, tags: 'rock', descriptions: article, createdAt: '2020-01-01' }),
      station('b', { name: 'Beta', favicon: 'https://logo.invalid/b', votes: 10, tags: 'rock', descriptions: article, createdAt: '2021-01-01' }),
      station('c', { name: '123 Radio', favicon: 'https://logo.invalid/c', votes: 20, tags: 'rock', descriptions: article, createdAt: '2022-01-01' }),
      station('d', { name: 'No logo', votes: 999, tags: 'jazz', descriptions: article, createdAt: '2023-01-01' }),
    ]);
    const sorts: Record<string, string[]> = { votes: ['d', 'c', 'b', 'a'], az: ['a', 'b', 'd', 'c'], za: ['d', 'b', 'a', 'c'], newest: ['d', 'c', 'b', 'a'], oldest: ['a', 'b', 'c', 'd'] };
    for (const [sort, expected] of Object.entries(sorts)) {
      for (const compact of [false, true]) {
        const ids: string[] = [];
        for (const page of [1, 2, 3]) {
          const response = await read.listStationsFromPostgres({ page, limit: 2, sort, compact });
          assert.equal(response.totalCount, 4); assert.equal(response.pagination.pages, 2);
          ids.push(...response.stations.map(s => s._id));
          for (const row of response.stations) assert.deepEqual(row.descriptions, compact ? {} : article);
        }
        assert.deepEqual(ids, expected, `${sort}/${compact}`);
      }
    }
    const observe = mock.method(pool, 'query');
    try {
      const filtered = await read.listStationsFromPostgres({ genre: 'rock', search: 'Alpha', page: 1, limit: 1, compact: true });
      assert.deepEqual(filtered.stations.map(s => s._id), ['a']); assert.equal(filtered.totalCount, 1);
      assert.equal(observe.mock.callCount(), 1, 'Count and page retain one MVCC snapshot');
      const sql = observe.mock.calls[0].arguments[0] as string;
      assert.match(sql, /page_ids AS MATERIALIZED \(SELECT id FROM stations[\s\S]*?LIMIT \$\d+ OFFSET \$\d+\)/);
      assert.match(sql, /WHERE id IN \(SELECT id FROM page_ids\)/);
    } finally { observe.mock.restore(); }
  });
  it('filters codec, bitrate and logos before pagination in the precomputed public API', async () => {
    await catalog.insertMany([
      station('top-rejected', { codec: 'AAC', bitrate: 64, votes: 999 }),
      station('accepted-a', { codec: 'MP3', bitrate: 192, favicon: 'https://logo.invalid/a', votes: 20 }),
      station('accepted-b', { codec: 'MP3', bitrate: 128, favicon: 'https://logo.invalid/b', votes: 10 }),
    ]);
    const response = await fetch(base + '/api/stations/precomputed?codec=mp3&bitrate=128&hasLogo=true&limit=1&page=2');
    assert.equal(response.status, 200); const body = await response.json() as any;
    assert.equal(body.total, 2); assert.equal(body.totalPages, 2); assert.equal(body.stations[0]._id, 'accepted-b');
  });
  it('indexed genre candidates preserve normalized tags, standalone source genres and literal raw-token fallbacks', async () => {
    await catalog.insertMany([
      station('normalized', { tags: 'Türkçe Pop', votes: 30 }),
      station('source-only', { genre: 'Türkçe pOP', votes: 20 }),
      station('unrelated', { tags: 'popcorn', votes: 999 }),
      station('literal-percent', { tags: '100% music', votes: 10 }),
      station('wildcard-impostor', { tags: '1000 music', votes: 999 }),
      station('raw-unicode', { tags: '音乐', country: 'China' }),
    ]);
    // Exercise a raw token without a normalized relation, as with non-ASCII
    // tags whose original normalizer cannot produce a non-empty ASCII slug.
    await pool.query("DELETE FROM station_genres WHERE station_id='literal-percent'");
    const result = await read.listStationsFromPostgres({ genre: 'Türkçe Pop', page: 1, limit: 10, compact: true });
    assert.deepEqual(result.stations.map(s => s._id), ['normalized', 'source-only']);
    assert.equal(result.totalCount, 2);
    assert.deepEqual((await read.listStationsFromPostgres({ genre: '100% music', page: 1, limit: 10 })).stations.map(s => s._id), ['literal-percent']);
    assert.deepEqual((await read.listStationsFromPostgres({ genre: '音乐', page: 1, limit: 10 })).stations.map(s => s._id), ['raw-unicode']);
    const absent = await read.listStationsFromPostgres({ genre: 'Türkçe Pop', country: 'China', page: 1, limit: 1 });
    assert.equal(absent.totalCount, 0); assert.deepEqual(absent.stations, []);
    const pageTwo = await read.listStationsFromPostgres({ genre: 'Türkçe Pop', page: 2, limit: 1 });
    assert.equal(pageTwo.totalCount, 2); assert.equal(pageTwo.stations[0]._id, 'source-only');
  });
  it('compact list opt-in preserves ordering, filters and player fields without full translated articles', async () => {
    await catalog.insertMany([station('compact', { slug:'compact',votes:20,lastCheckOk:true,
      urlResolved:'https://stream.invalid/resolved',logoAssets:{status:'completed',webp256:'https://s3.invalid/logo.webp'},
      descriptions:{de:{full:'Long article '.repeat(3000)}},genre:'Jazz',sslError:true,customSecret:'unneeded',
    })]);
    const full=await read.listStationsFromPostgres({page:1,limit:10});
    const compact=await read.listStationsFromPostgres({page:1,limit:10,compact:true});
    assert.deepEqual(compact.pagination,full.pagination);
    for (const field of ['_id','stationuuid','slug','name','votes','url','urlResolved','logoAssets','genre','sslError']) {
      assert.deepEqual(compact.stations[0][field],full.stations[0][field],field);
    }
    assert.deepEqual(compact.stations[0].descriptions,{});
    assert.equal(compact.stations[0].customSecret,undefined);
    assert.ok(JSON.stringify(compact).length<JSON.stringify(full).length/10);
    const response=await fetch(base+'/api/stations/precomputed?slim=1&limit=10');
    assert.equal(response.status,200);
    const body=await response.json() as any;
    assert.deepEqual(body.stations,JSON.parse(JSON.stringify(compact.stations)));
    assert.deepEqual(body.data,body.stations);
    const detail=await read.getStationByIdentifier('compact');
    assert.ok(detail.descriptions.de.full.length>30000);
  });
  it('legacy slim opt-in preserves card/player/logo fields and filters while the default stays full', async () => {
    const article = { de: { full: 'Full station article '.repeat(3000) } };
    await catalog.insertMany([
      station('card-a', { name: 'Radio Wien A', slug: 'radio-wien-a', state: 'Vienna', tags: 'jazz', votes: 20,
        urlResolved: 'https://stream.invalid/resolved', hls: true, codec: 'AAC', bitrate: 128,
        homepage: 'https://station.invalid', favicon: 'https://logo.invalid/a', hasLogo: true,
        logoAssets: { folder: 'fixture', status: 'completed', webp48: '48.webp', webp96: '96.webp', webp256: '256.webp' },
        localImagePath: 'fixture.png', sslError: true, genre: 'Jazz', genres: ['Jazz'], mood: 'calm',
        geoLat: 48.2, geoLong: 16.3, lastCheckOk: true, noIndex: true,
        isFeatured: true, showInGlobalPopular: true, descriptions: article, extraArchiveField: 'full-only' }),
      station('card-b', { name: 'Radio Wien B', state: 'Wien', tags: 'jazz', votes: 10, lastCheckOk: true }),
      station('wrong-city', { state: 'Berlin', tags: 'jazz', votes: 999, lastCheckOk: true }),
      station('broken', { state: 'Wien', tags: 'jazz', votes: 999, lastCheckOk: false, isListVisible: false }),
    ]);
    const path = '/api/stations?country=Germany&state=Wien&tags=jazz&excludeBroken=true&sort=votes&limit=1&page=1';
    const request = async (suffix = '') => {
      const response = await fetch(base + path + suffix); assert.equal(response.status, 200);
      return await response.json() as any;
    };
    const full = await request(); const compact = await request('&slim=1');
    assert.deepEqual(compact.pagination, { page: 1, limit: 1, total: 2, pages: 2 });
    assert.deepEqual(compact.pagination, full.pagination);
    assert.deepEqual(compact.stations.map((s: any) => s._id), full.stations.map((s: any) => s._id));
    for (const field of ['_id','stationuuid','slug','name','country','countryCode','state','votes','url','urlResolved',
      'hls','codec','bitrate','homepage','favicon','hasLogo','logoAssets','localImagePath','sslError','genre','genres',
      'mood','geoLat','geoLong','lastCheckOk','noIndex','isFeatured','showInGlobalPopular']) {
      assert.deepEqual(compact.stations[0][field], full.stations[0][field], field);
    }
    assert.deepEqual(full.stations[0].descriptions, article);
    assert.equal(full.stations[0].extraArchiveField, 'full-only');
    assert.deepEqual(compact.stations[0].descriptions, {});
    assert.equal(compact.stations[0].extraArchiveField, undefined);
    assert.ok(JSON.stringify(compact).length < JSON.stringify(full).length / 10);
    for (const suffix of ['&slim=0', '&slim=true']) assert.deepEqual(await request(suffix), full);
    // Both warm shapes must stay independently usable without touching PostgreSQL.
    const fault = mock.method(pool, 'query', async () => { throw new Error('Unexpected warm-cache query'); });
    try { assert.deepEqual(await request(), full); assert.deepEqual(await request('&slim=1'), compact); }
    finally { fault.mock.restore(); }
  });
  it('legacy slim search keeps synonyms and ranking without exposing full descriptions', async () => {
    await catalog.insertMany([
      station('search', { name: 'Vienna FM', descriptions: { de: { full: 'Search article' } } }),
      station('other-search', { name: 'Unrelated station' }),
    ]);
    const request = async (suffix: string) => {
      const response = await fetch(base + '/api/stations?search=Viyana%20FM&limit=20' + suffix);
      assert.equal(response.status, 200); return await response.json() as any;
    };
    const full = await request(''); const compact = await request('&slim=1');
    assert.deepEqual(compact.stations.map((s: any) => s._id), ['search']);
    assert.deepEqual(compact.pagination, full.pagination);
    assert.deepEqual(compact.stations[0].descriptions, {});
    assert.equal(full.stations[0].descriptions.de.full, 'Search article');
  });
  it('fallback caches cannot cross shapes or filters and only unexpired exact requests remain usable', async () => {
    await catalog.insertMany([station('fallback', { descriptions: { de: { full: 'Preserved full article' } } })]);
    for (const [warm, cold] of [['', '&slim=1'], ['&slim=1', '']]) {
      cache.clear();
      assert.equal((await fetch(base + '/api/stations?country=Germany' + warm)).status, 200);
      const fault = mock.method(pool, 'query', async () => { throw new Error('Injected catalog outage'); });
      try {
        const wrongShape = await fetch(base + '/api/stations?country=Germany&state=Berlin' + cold);
        assert.equal(wrongShape.status, 503); assert.equal(wrongShape.headers.get('cache-control'), 'no-store');
        const sameShape = await fetch(base + '/api/stations?country=Germany&state=Berlin' + warm);
        assert.equal(sameShape.status, 503);
        const exact = await fetch(base + '/api/stations?country=Germany' + warm);
        assert.equal(exact.status, 200); assert.equal(exact.headers.get('cdn-cache-control'), 'no-store');
        assert.equal(exact.headers.get('cloudflare-cdn-cache-control'), 'no-store');
        const body = await exact.json() as any;
        assert.deepEqual(body.stations[0].descriptions, warm ? {} : { de: { full: 'Preserved full article' } });
        const search = await fetch(base + '/api/stations?country=Germany&search=missing' + warm);
        assert.equal(search.status, 503);
      } finally { fault.mock.restore(); }
    }
  });
  it('concurrent PostgreSQL counters never lose increments and retain click timestamps', async () => {
    await catalog.insertMany([station('counter')]);
    await Promise.all(Array.from({ length: 24 }, () => write.incrementStationClick('counter')));
    await Promise.all(Array.from({ length: 24 }, () => write.incrementStationVote('counter')));
    const result = await read.getStationByIdentifier('counter');
    assert.equal(result.clickCount, 24); assert.equal(result.votes, 24); assert.ok(Number.isFinite(new Date(result.clickTimestamp).getTime()));
    assert.equal(await write.incrementStationClick('absent'), false); assert.equal(await write.incrementStationVote('absent'), null);
  });
  it('filters distance before LIMIT and finds nearby stations across the antimeridian', async () => {
    await catalog.insertMany([
      station('outside', { geoLat: 0.8, geoLong: 0.8, votes: 999, favicon: 'https://logo.invalid/out' }),
      station('inside', { geoLat: 0.1, geoLong: 0.1 }),
      station('dateline', { geoLat: 0, geoLong: -179.9 }),
    ]);
    assert.equal((await read.getNearbyStationsFromPostgres({ latitude: 0, longitude: 0, radiusKm: 100, limit: 1 }))[0]._id, 'inside');
    assert.equal((await read.getNearbyStationsFromPostgres({ latitude: 0, longitude: 179.9, radiusKm: 30, limit: 1 }))[0]._id, 'dateline');
    await assert.rejects(read.getNearbyStationsFromPostgres({ latitude: 100, longitude: 0, radiusKm: 100, limit: 5 }), TypeError);
  });
  it('native genre CRUD preserves rich fields, clears demotion and rejects duplicate slugs atomically', async () => {
    await catalog.insertMany([station('rock-member', { tags: 'rock' })]);
    const created = await taxonomy.pgCreateGenre({ name: 'Rock', slug: 'rock', isDiscoverable: true, description: 'Original', displayOrder: 0 });
    await pool.query('UPDATE genres SET source=source||$1::jsonb WHERE id=$2', [JSON.stringify({ cleanupDemotion: { cause: 'test' }, posterImage: '/poster.png' }), created._id]);
    const updated = await taxonomy.pgUpdateGenre(created._id, { name: 'Rock Music' }, true);
    assert.equal(updated.posterImage, '/poster.png'); assert.equal(updated.description, 'Original'); assert.equal(updated.cleanupDemotion, undefined);
    await assert.rejects(taxonomy.pgCreateGenre({ name: 'Duplicate', slug: 'rock' }), (e: any) => e.code === '23505');
    assert.equal((await taxonomy.pgDiscoverableGenres(undefined, 10))[0].displayOrder, 0);
    assert.equal((await taxonomy.pgDeleteGenre(created._id))._id, created._id); assert.equal(await taxonomy.pgStoredGenreBySlug('rock'), null);
  });
  it('nearby compact reads preserve distance and cache keys separate limit, shape and country preference', async () => {
    await catalog.insertMany([
      station('near-a',{geoLat:0.1,geoLong:0.1,country:'Austria',descriptions:{de:{full:'Nearby article'}}}),
      station('near-b',{geoLat:0.2,geoLong:0.2,country:'Germany'}),
    ]);
    const request=async (suffix:string) => {
      const response=await fetch(base+'/api/stations/nearby?lat=0&lng=0&radius=100'+suffix);
      assert.equal(response.status,200);return await response.json() as any[];
    };
    const full=await request('&limit=1');
    const compact=await request('&limit=1&slim=1');
    assert.equal(full[0]._id,compact[0]._id);
    assert.equal(full[0].distance,compact[0].distance);
    assert.deepEqual(full[0].descriptions,{de:{full:'Nearby article'}});
    assert.deepEqual(compact[0].descriptions,{});
    assert.equal((await request('&limit=2&slim=1')).length,2);
    assert.equal((await request('&limit=1&slim=1&userCountry=Germany'))[0]._id,'near-b');
    assert.equal((await request('&limit=1&slim=1'))[0]._id,'near-a');
  });
  it('protects genre mutations and returns real dynamic genre lookups and country counts', async () => {
    await catalog.insertMany([station('jazz-a', { tags: 'jazz' }),station('jazz-b', { tags: 'jazz' })]);
    assert.equal((await taxonomy.pgGenreBySlug('jazz')).stationCount, 2);
    assert.deepEqual(await taxonomy.pgCountryCounts(), [{ name: 'Germany', count: 2 }]);
    assert.equal((await fetch(base + '/api/genres', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Jazz', slug: 'jazz' }) })).status, 401);
    const response = await fetch(base + '/api/genres', { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-admin': 'true' }, body: JSON.stringify({ name: 'Jazz', slug: 'jazz' }) });
    assert.equal(response.status, 201);
  });
  it('lists all three indexed Jazz members after an editorial rename without matching Jazz Music instead', async () => {
    await catalog.insertMany([
      station('jazz-one', { tags: 'jazz', votes: 30, country: 'Austria' }),
      station('jazz-two', { tags: 'jazz', votes: 20, country: 'Austria' }),
      station('jazz-three', { tags: 'jazz', votes: 10 }),
      station('jazz-music-other', { tags: 'jazz music', votes: 100 }),
    ]);
    await taxonomy.pgCreateGenre({ name: 'Jazz Music', slug: 'jazz', stationCount: 3, isDiscoverable: true });
    const request = async (suffix = '') => {
      const response = await fetch(base + '/api/genres/jazz/stations' + suffix);
      assert.equal(response.status, 200); return await response.json() as any;
    };
    const first = await request('?limit=2');
    assert.equal(first.genre.name, 'Jazz Music'); assert.equal(first.genre.slug, 'jazz');
    assert.equal(first.total, 3); assert.equal(first.pages, 2);
    assert.deepEqual(first.stations.map((s: any) => s._id), ['jazz-one', 'jazz-two']);
    assert.equal(first.genre.stationCount, 3);
    assert.deepEqual((await request('?limit=2&page=2')).stations.map((s: any) => s._id), ['jazz-three']);
    const detail = await (await fetch(base + '/api/genres/slug/jazz')).json() as any;
    assert.equal(detail.stationCount, first.total);
    assert.equal((await request('?country=Austria')).total, 2);
  });
  it('browses populated non-featured genres without changing homepage selections or trusting stale counters', async () => {
    await catalog.insertMany([
      station('pop-at', { tags: 'pop', country: 'Austria' }),
      station('pop-de', { tags: 'pop' }),
      station('dance-at', { tags: 'dance', country: 'Austria' }),
      station('classical-at', { tags: 'classical', country: 'Austria' }),
    ]);
    for (const slug of ['pop', 'dance', 'classical']) await taxonomy.pgCreateGenre({ name: slug, slug, isDiscoverable: false });
    const before = (await pool.query('SELECT slug,is_discoverable,station_count,source FROM genres ORDER BY slug')).rows;
    const response = await fetch(base + '/api/genres/precomputed?country=Austria&limit=200');
    assert.equal(response.status, 200);
    const listed = (await response.json() as any).data;
    assert.deepEqual(listed.map((genre: any) => [genre.slug, genre.stationCount]), [['classical', 1], ['dance', 1], ['pop', 1]]);
    assert.ok(listed.every((genre: any) => genre.isDiscoverable === false));
    assert.equal((await taxonomy.pgPublicGenres()).find(genre => genre.slug === 'pop').stationCount, 2);
    assert.deepEqual(await taxonomy.pgDiscoverableGenres('Austria', 50), []);
    assert.deepEqual((await pool.query('SELECT slug,is_discoverable,station_count,source FROM genres ORDER BY slug')).rows, before);
  });
  it('returns unavailable status on a cold database failure instead of a fabricated empty success', async () => {
    const fault = mock.method(pool, 'query', async () => { throw new Error('Injected PostgreSQL catalog outage'); });
    try {
      for (const url of ['/api/station/missing','/api/stations/stats','/api/stations/precomputed','/api/countries','/api/genres']) {
        const response = await fetch(base + url); assert.equal(response.status, 503, url); assert.equal(response.headers.get('cache-control'), 'no-store');
      }
    } finally { fault.mock.restore(); }
  });
});
