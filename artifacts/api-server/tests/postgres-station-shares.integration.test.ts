import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import pg from 'pg';
import { pgRecordStationShare, pgStationShareTotals } from '../src/data/postgres-station-shares';

const connectionString = process.env.PG_TEST_DATABASE_URL;
test('station share retries, aliases and Berlin dates on PostgreSQL', { skip: !connectionString }, async () => {
  const schema = 'test_shares_' + randomBytes(10).toString('hex');
  const db = new pg.Pool({
    connectionString, options: `-c search_path=${schema} -c timezone=Asia/Tokyo`,
    ssl: process.env.PG_TEST_SSL === 'require' ? { rejectUnauthorized: true } : false,
  });
  let created = false;
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await db.query(`CREATE TABLE stations (id text PRIMARY KEY, station_uuid text UNIQUE);
      CREATE TABLE station_merge_aliases (alias text PRIMARY KEY, station_id text REFERENCES stations(id) ON DELETE CASCADE);
      INSERT INTO stations VALUES ('radio', 'station-uuid');
      INSERT INTO station_merge_aliases VALUES ('old-id', 'radio')`);
    const migration = new URL('../../../lib/db/migrations/0104_station_share_events.sql', import.meta.url);
    await db.query(await readFile(migration, 'utf8'));
    assert.deepEqual(await pgStationShareTotals(db), {
      native: 0, clipboard: 0, todayNative: 0, todayClipboard: 0, startedAt: null,
    });

    const event = { eventId: randomUUID(), method: 'native', platform: 'web' } as const;
    assert.equal(await pgRecordStationShare('missing', event, db), false);
    const ids = ['radio', 'station-uuid', 'old-id'];
    const retries = await Promise.all(Array.from({ length: 20 }, (_, i) => pgRecordStationShare(ids[i % 3], event, db)));
    assert.ok(retries.every(Boolean));
    await pgRecordStationShare('radio', { ...event, method: 'clipboard' }, db);
    const { rows } = await db.query('SELECT station_id, method, platform FROM station_share_events');
    assert.deepEqual(rows, [{ station_id: 'radio', method: 'native', platform: 'web' }]);
    await pgRecordStationShare('old-id', { ...event, eventId: randomUUID(), method: 'clipboard' }, db);
    await db.query('DELETE FROM stations');

    // Set a copy one millisecond before Berlin midnight and a share exactly at it.
    // A Tokyo session would put both into the same local calendar day.
    const { rows: [first] } = await db.query(`WITH changed AS (UPDATE station_share_events
      SET recorded_at = date_trunc('day', now(), 'Europe/Berlin') -
        CASE WHEN method = 'clipboard' THEN interval '1 millisecond' ELSE interval '0' END
      RETURNING recorded_at) SELECT min(recorded_at) AS recorded_at FROM changed`);
    assert.deepEqual(await pgStationShareTotals(db), {
      native: 1, clipboard: 1, todayNative: 1, todayClipboard: 0, startedAt: first.recorded_at.toISOString(),
    });
  } finally {
    try { if (created) await db.query(`DROP SCHEMA "${schema}" CASCADE`); }
    finally { await db.end(); }
  }
});
