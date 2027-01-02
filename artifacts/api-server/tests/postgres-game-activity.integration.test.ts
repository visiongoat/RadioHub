import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import pg from 'pg'
import express from 'express'
import { once } from 'node:events'
import { registerGameRoutes } from '../src/routes/game-activity-routes'
import { settleHand, rankings, seasonKey, trackTable } from '../src/games/standings'
import { isGameActivity, recordGame, gameTotals } from '../src/routes/game-activity-routes'

const hand = randomUUID()
const start = { hand, mode: 'classic', guest: true, status: 'playing' } as const
test('game counters only accept anonymous hand events, never scores or player identities', () => {
  assert.equal(isGameActivity(start), true)
  for (const body of [
    null,
    {},
    [],
    { ...start, hand: 'not-an-id' },
    { ...start, score: 105 },
    { ...start, username: 'foo' },
    { ...start, mode: 'test' },
    { ...start, status: 'won' },
    { ...start, guest: 1 },
  ]) {
    assert.equal(isGameActivity(body), false)
  }
})
test('the mobile rollout probe reports the server switch, without caching or exposing credentials', async () => {
  const prior = process.env.MEGA_GAME_TABLES
  try {
    for (const enabled of [false, true]) {
      process.env.MEGA_GAME_TABLES = enabled ? '1' : '0'
      const app = express()
      registerGameRoutes(app, (_req, res) => {
        res.sendStatus(403)
      })
      const server = app.listen(0, '127.0.0.1')
      try {
        await once(server, 'listening')
        const address = server.address()
        assert.ok(address && typeof address === 'object')
        const response = await fetch('http://127.0.0.1:' + address.port + '/api/games/availability')
        assert.equal(response.status, 200)
        assert.equal(response.headers.get('cache-control'), 'no-store')
        assert.deepEqual(await response.json(), { tables: enabled })
      } finally {
        server.close()
      }
    }
  } finally {
    if (prior === undefined) delete process.env.MEGA_GAME_TABLES
    else process.env.MEGA_GAME_TABLES = prior
  }
})
const connectionString = process.env.PG_TEST_DATABASE_URL
test(
  'game activity is idempotent and expires paused or disconnected players without inflating distinct deals',
  { skip: !connectionString },
  async () => {
    const schema = 'game_test_' + randomUUID().replaceAll('-', '')
    const admin = new pg.Pool({ connectionString, max: 1 })
    const url = new URL(connectionString!)
    const oldUrl = process.env.DATABASE_URL
    url.searchParams.set('options', '-c search_path=' + schema)
    await admin.query('CREATE SCHEMA ' + schema)
    const runtime = await import('../src/postgres-runtime')
    try {
      process.env.DATABASE_URL = url.toString()
      const db = runtime.getPostgresPool()
      assert.equal((await db.query('SELECT current_schema() AS name')).rows[0].name, schema)
      await db.query(
        'CREATE TABLE users(id text primary key,username text,is_public_profile boolean,status text,avatar text,source jsonb)',
      )
      const ddl = await readFile(
        new URL('../../../lib/db/migrations/0095_game_activity.sql', import.meta.url),
        'utf8',
      )
      await db.query(ddl)
      await db.query(ddl)
      await db.query(
        await readFile(
          new URL('../../../lib/db/migrations/0096_okey_results_and_reports.sql', import.meta.url),
          'utf8',
        ),
      )
      const classic = async () => (await gameTotals()).games.find((r) => r.mode === 'classic')
      await Promise.all([recordGame(start), recordGame(start)])
      assert.equal((await classic()).playing, 1)
      assert.equal((await classic()).guests, 1)
      assert.deepEqual((await classic()).occupancy, [0, 0, 0, 0])
      await recordGame({ ...start, status: 'paused' })
      assert.equal((await classic()).playing, 0)
      await recordGame(start)
      await db.query("UPDATE game_activity SET last_seen=now()-interval '2 min'")
      assert.equal((await classic()).playing, 0)
      await recordGame({ ...start, status: 'finished' })
      await recordGame(start)
      await recordGame({ ...start, status: 'left' })
      const final = await classic()
      assert.equal(final.completed, 1)
      assert.equal(final.starts, 1)
      assert.equal(final.abandoned, 0)
      assert.equal(final.playing, 0)
      assert.equal((await gameTotals()).games.length, 4)
      await db.query('CREATE TABLE user_follows(follower_id text,following_id text)')
      const players = ['p1', 'p2', 'p3', 'p4'].map((id) => ({ id, country: 'TR' }))
      for (const p of players) await db.query("INSERT INTO users VALUES($1,$1,true,'active',NULL)", [p.id])
      const match = randomUUID()
      const occupancy = async () => (await gameTotals()).games.find((r) => r.mode === '101').occupancy
      await trackTable(match, '101', 2, 1, true, true, 'playing')
      assert.deepEqual(await occupancy(), [0, 1, 0, 0])
      await trackTable(match, '101', 4, 0, true, true, 'playing')
      assert.deepEqual(await occupancy(), [0, 0, 0, 1])
      await recordGame({ ...start, hand: match, mode: '101', status: 'left' })
      const live = (await gameTotals()).games.find((r) => r.mode === '101')
      assert.equal(live.playing, 4)
      assert.equal(live.tables, 1)
      assert.equal(live.radio, 1)
      assert.equal(live.league, 1)
      const results = await Promise.all([
        settleHand(match, '101', players, 0, { joker: true, pot: 0 }),
        settleHand(match, '101', players, 0, { joker: true, pot: 0 }),
      ])
      assert.deepEqual(results.filter(Boolean), [[12, 0, 0, 0]])
      await trackTable(match, '101', 4, 0, true, true, 'finished')
      assert.deepEqual(await occupancy(), [0, 0, 0, 0])
      assert.equal((await gameTotals()).games.find((r) => r.mode === '101').playing, 0)
      players[0].country = 'GB'
      assert.deepEqual(await settleHand(randomUUID(), '101', players, 2), [-4, 0, 12, 0])
      assert.deepEqual((await rankings(seasonKey())).get('p1')?.stats['101'], {
        country: 'TR',
        points: 8,
        games: 2,
        wins: 1,
        jokerWins: 1,
        bowls: 0,
      })
      await settleHand(randomUUID(), 'canak', players, 0, { joker: true, pot: 12 })
      const scored = await rankings(seasonKey())
      assert.equal(scored.get('p1')?.stats.canak?.bowls, 1)
      assert.equal(scored.get('p1')?.stats.canak?.jokerWins, 1)
      assert.equal(scored.get('p2')?.stats.canak?.bowls, 0)
      // Mixed tables use absolute seats. Never turn a bot or a re-sent hand into a ranking.
      const mixed = [players[0], null, players[1], null]
      const mixedHand = randomUUID()
      const tries = await Promise.all([0, 1].map(() => settleHand(mixedHand, 'classic', mixed, 2)))
      assert.deepEqual(tries.filter(Boolean), [[0, 0, 4, 0]])
      assert.deepEqual(await settleHand(randomUUID(), 'classic', mixed, 1), [0, 0, 0, 0])
      assert.deepEqual(await settleHand(randomUUID(), 'classic', mixed, -1), [0, 0, 0, 0])
      const two = await rankings(seasonKey())
      assert.equal(two.get('p2')?.stats.classic?.games, 3)
      assert.equal(two.get('p2')?.stats.classic?.wins, 1)
      assert.equal(two.get('p2')?.stats.classic?.points, 4)
      assert.equal(two.get('p1')?.stats.classic?.points, 0)
      assert.equal(two.get('p3')?.stats.classic, undefined)
      const three = [players[0], null, players[1], players[2]]
      assert.deepEqual(await settleHand(randomUUID(), 'classic', three, 3), [0, 0, -4, 8])
      assert.deepEqual(await settleHand(randomUUID(), '101', mixed, 0), [4, 0, 0, 0])
      assert.deepEqual(
        await settleHand(randomUUID(), 'canak', mixed, 2, { joker: true, pot: 8 }),
        [-4, 0, 4, 0],
      )
      const updated = await rankings(seasonKey())
      assert.equal(updated.get('p2')?.stats.canak?.bowls, 1)
      assert.equal(updated.get('p2')?.stats.canak?.jokerWins, 1)
      assert.equal(updated.get('p2')?.stats.classic?.points, 0)
      assert.equal(updated.get('p1')?.stats['101']?.country, 'TR')
      await db.query("INSERT INTO users VALUES('solo','solo',true,'active',NULL)")
      const solo = [null, null, { id: 'solo', country: 'AT' }, null]
      for (const mode of ['classic', '101', 'canak'] as const) {
        const id = randomUUID()
        const attempts = await Promise.all([settleHand(id, mode, solo, 2), settleHand(id, mode, solo, 2)])
        assert.deepEqual(attempts.filter(Boolean), [[0, 0, 2, 0]])
        assert.deepEqual(await settleHand(randomUUID(), mode, solo, 0), [0, 0, 0, 0])
        assert.deepEqual(await settleHand(randomUUID(), mode, solo, -1), [0, 0, 0, 0])
        assert.deepEqual((await rankings(seasonKey())).get('solo')?.stats[mode], {
          country: 'AT', points: 2, games: 3, wins: 1, jokerWins: 0, bowls: 0,
        })
      }
      await assert.rejects(() => settleHand(randomUUID(), '101', [null, null, null, null], 0))
      await assert.rejects(() => settleHand(randomUUID(), '101', [players[0], null, players[0], null], 0))
      await assert.rejects(() => settleHand(randomUUID(), '101', players.slice(1), 0))
      // Separate queues per mode. A batch cannot exceed 64 independent hands.
      const simultaneous = Array.from({ length: 65 }, (_, i) => ({ id: 'batch' + i, country: 'TR' }))
      await db.query('INSERT INTO users SELECT id,id,true,\'active\',NULL FROM unnest($1::text[]) AS u(id)',
        [simultaneous.map(p => p.id)])
      const ids = simultaneous.map(() => randomUUID())
      const canak = randomUUID()
      const batchAwards = await Promise.all([
        ...simultaneous.map((p, i) => settleHand(ids[i], 'classic', [p, null, null, null], 0)),
        settleHand(canak, 'canak', [simultaneous[0], null, null, null], 0, { joker: true, pot: 8 }),
      ])
      assert.ok(batchAwards.every(row => row?.[0] === 2))
      const batches = await db.query(
        'SELECT count(*)::int AS size FROM game_league_hands WHERE hand_id = ANY($1::uuid[]) GROUP BY xmin ORDER BY size DESC',
        [ids],
      )
      assert.deepEqual(batches.rows.map(row => row.size), [64, 1])
      const totals = (await rankings(seasonKey())).get(simultaneous[0].id)!.stats
      assert.equal(totals.classic?.games, 1)
      assert.equal(totals.classic?.jokerWins, 0)
      assert.equal(totals.canak?.bowls, 1)
      assert.equal(totals.canak?.jokerWins, 1)
      await db.query(`UPDATE users SET source='{"isActive":false}' WHERE id='p2'`)
      assert.equal((await rankings(seasonKey())).has('p2'), false)
      await db.query("UPDATE users SET is_public_profile=false WHERE id='p1'")
      assert.equal((await rankings(seasonKey())).has('p1'), false)
    } finally {
      await runtime.closePostgres()
      if (oldUrl === undefined) delete process.env.DATABASE_URL
      else process.env.DATABASE_URL = oldUrl
      await admin.query('DROP SCHEMA ' + schema + ' CASCADE')
      await admin.end()
    }
  },
)
