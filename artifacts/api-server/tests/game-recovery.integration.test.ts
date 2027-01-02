import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { readFile } from 'node:fs/promises'
import { WebSocket } from 'ws'
import pg from 'pg'
import { cardView, dealCards, playCards } from '../src/games/frekans'
import { gameSockets } from '../src/games/tables'
import { checkpoints } from '../src/games/checkpoints'
import { completeSet, deal } from '../src/games/okey'
import { relaySignal } from '../src/games/voice'

test('Signal only reveals three cards to the active seat and commits the move even after a timeout', () => {
  const g = dealCards()
  const s = g.raw
  const swap = s.deck.findIndex((c) => c.fx === 'radar')
  const card = s.deck[swap] ?? s.hands.flat().find((c) => c.fx === 'radar')!
  s.hands[0] = [card, { id: 5, c: 0, n: 6 }]
  if (swap >= 0) s.deck.splice(swap, 1)
  s.lanes[0] = { id: 4, c: 0, n: 5 }
  g.radar = 0
  assert.deepEqual(cardView(g, 0).deck, s.deck.slice(0, 3))
  assert.equal(cardView(g, 1).deck.length, 0)
  assert.equal(playCards(g, { id: 5, lane: 0 }), false)
  const first = s.deck[0]
  assert.equal(playCards(g, undefined, true), true)
  assert.ok(s.hands[0].includes(first))
  assert.equal(g.radar, undefined)
  assert.equal(cardView(g, 1).event?.gained, undefined)
})
const url = process.env.PG_TEST_DATABASE_URL
test(
  'concurrent tables, turn isolation and recovery after a game worker restart',
  { skip: !url, timeout: 90000 },
  async (t) => {
    const schema = 'restart_' + randomUUID().replaceAll('-', '')
    const root = new pg.Pool({ connectionString: url })
    const old = process.env.DATABASE_URL
    await root.query('CREATE SCHEMA ' + schema)
    const connection = new URL(url!)
    connection.searchParams.set('options', '-c search_path=' + schema)
    process.env.DATABASE_URL = connection.toString()
    const runtime = await import('../src/postgres-runtime')
    const pool = runtime.getPostgresPool()
    let wss = gameSockets(500)
    const server = createServer()
    server.on('upgrade', (req, socket, head) =>
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req)),
    )
    const all: WebSocket[] = []
    try {
      assert.equal((await pool.query('select current_schema() as n')).rows[0].n, schema)
      await pool.query(
        `CREATE TABLE users(id text primary key,username text,is_public_profile boolean,status text,avatar text,
          preferences jsonb default '{"profileCountryCode":"AT"}', source jsonb default '{}');
        CREATE TABLE auth_tokens(token text primary key,user_id text,expires_at timestamptz default now()+interval '1 hour',is_revoked boolean default false,device_type text default 'mobile',device_name text);
        CREATE TABLE subscriptions(user_id text);
        CREATE TABLE direct_chat_blocks(user_id text,blocked_user_id text,primary key(user_id,blocked_user_id));
        CREATE TABLE user_follows(follower_id text,following_id text);
        CREATE TABLE stations(id text,name text,last_check_ok boolean,redirect_to_slug text);
        INSERT INTO stations VALUES ('metro','Metro FM',true,null)`,
      )
      await pool.query(
        await readFile(new URL('../../../lib/db/migrations/0095_game_activity.sql', import.meta.url), 'utf8'),
      )
      await pool.query(
        await readFile(
          new URL('../../../lib/db/migrations/0096_okey_results_and_reports.sql', import.meta.url),
          'utf8',
        ),
      )
      await pool.query(
        await readFile(
          new URL('../../../lib/db/migrations/0097_game_checkpoints.sql', import.meta.url),
          'utf8',
        ),
      )
      await pool.query(
        await readFile(
          new URL('../../../lib/db/migrations/0098_game_table_chat.sql', import.meta.url),
          'utf8',
        ),
      )
      await pool.query(
        await readFile(
          new URL('../../../lib/db/migrations/0099_game_chat_premium.sql', import.meta.url),
          'utf8',
        ),
      )
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') throw Error()
      const open = async (token?: string, discovery = false, resume?: string, compactOkey = false) => {
        const ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/games')
        all.push(ws)
        const messages: any[] = []
        let lobbyCount = 0
        ws.on('message', (raw) => {
          const message = JSON.parse(raw.toString())
          if (message.type === 'lobby') lobbyCount++
          if (message.type === 'table') message.receivedAt = performance.now()
          messages.push(message)
        })
        const wait = async (type: string, check: (m: any) => boolean = () => true) => {
          for (let i = 0; i < 1600; i++) {
            const idx = messages.findIndex((m) => m.type === type && check(m))
            if (idx !== -1) return messages.splice(0, idx + 1).pop()
            await delay(6)
          }
          throw Error('Missing ' + type)
        }
        const emit = (type: string, data = {}) => ws.send(JSON.stringify({ type, ...data }))
        await once(ws, 'open')
        emit('auth', { token, discovery, resume, compactOkey })
        return { ws, emit, wait, lobbyCount: () => lobbyCount }
      }

      const n = Math.min(500, Math.max(4, Number(process.env.GAME_TEST_ROOMS) || 4))
      await pool.query(
        `INSERT INTO users SELECT 'load'||i, 'Player'||i,true,'active' FROM generate_series(1,$1::int) i`,
        [n + 5],
      )
      await pool.query("INSERT INTO auth_tokens(token,user_id) SELECT 'test-'||id,id FROM users")
      // Reproduce two members tapping Quick match instead of joining the league.
      const free = []
      for (const i of [n + 4, n + 5]) {
        const token = 'test-load' + i
        const phone = await open(token, true)
        await phone.wait('welcome')
        phone.emit('match', { mode: 'classic' })
        const { table } = await phone.wait('table')
        assert.ok(!table.ranked && table.public && !table.fromQueue)
        free.push({ token, table })
      }
      assert.equal(free[0].table.id, free[1].table.id)
      const start = performance.now()
      const moveMs: number[] = []
      const tables = []
      for (let base = 0; base < n; base += 20) {
        const batch = await Promise.all(
          Array.from({ length: Math.min(20, n - base) }, async (_, i) => {
            const token = 'test-load' + (base + i + 1)
            const client = await open(token, true)
            await client.wait('welcome')
            client.emit('create', { mode: ['classic', '101', 'canak'][i % 3], play: 'public' })
            const room = (await client.wait('table')).table
            assert.equal(room.state.hands[0].length, room.state.mode === '101' ? 22 : 15)
            return { client, room, token }
          }),
        )
        tables.push(...batch)
      }
      const setupMs = performance.now() - start
      assert.equal(new Set(tables.map((t) => t.room.id)).size, n)
      // Leave one broadcast interval on each side of an unrelated lobby change.
      const players = tables.map(({ client }) => client)
      const countLobbies = () => players.reduce((count, client) => count + client.lobbyCount(), 0)
      if (process.env.GAME_TEST_ROOMS) await delay(200)
      const beforeJoin = countLobbies()
      const guests = await Promise.all(
        Array.from({ length: 3 }, async () => {
          const guest = await open(undefined, true)
          await guest.wait('welcome')
          guest.emit('join', { id: tables[0].room.id })
          await guest.wait('table')
          return guest
        }),
      )
      const first = tables[0]
      await first.client.wait('table', (m) => m.table.seated === 4)
      if (process.env.GAME_TEST_ROOMS) {
        await delay(200)
        console.log(
          'Lobby updates to seated clients without friends after join:',
          countLobbies() - beforeJoin,
        )
      }
      // Exercise the first move and a journal update at every table at once.
      const attempts = tables.map(({ client, room }) => {
        const sentAt = performance.now()
        client.emit('discard', { table: room.id, rev: 0, tile: room.state.hands[0][0] })
        return client
          .wait('table', (m) => m.table.rev === 1)
          .then(({ table, receivedAt }) => {
            moveMs.push(receivedAt - sentAt)
            assert.equal(table.id, room.id)
            assert.deepEqual(table.state.discards[0], [room.state.hands[0][0]])
            return table
          })
      })
      await Promise.all(guests.map((g) => g.wait('table', (m) => m.table.rev === 1)))
      const [state] = await Promise.all(attempts)
      if (process.env.GAME_TEST_ROOMS) {
        moveMs.sort((a, b) => a - b)
        const percentile = (q: number) => moveMs[Math.ceil(n * q) - 1].toFixed(1)
        console.log(
          `${n} rooms setup ${setupMs.toFixed(1)} ms, WS discard acknowledgement (ms) p50 ${percentile(0.5)} p95 ${percentile(0.95)} max ${percentile(1)}`,
        )
      }
      assert.equal(state.state.hands[0].length, 14)
      const { rows } = await pool.query('select payload from game_checkpoints')
      assert.equal(rows.length, n + 1)
      assert.ok(!JSON.stringify(rows).includes(first.token))
      assert.ok(!JSON.stringify(rows).includes(state.resume))
      await t.test(
        'batch independent snapshots, isolate invalid data and preserve delete order',
        async (t) => {
          const journal = checkpoints()
          const query = t.mock.method(pool, 'query')
          const ids = Array.from({ length: 70 }, () => randomUUID())
          const snapshot = (id: string, rev: number) => ({ ...rows[0].payload, id, rev })
          for (const id of ids) void journal.save(id, snapshot(id, 1))
          await journal.flush()
          const inserts = query.mock.calls.filter(({ arguments: args }) =>
            String(args[0]).startsWith('insert into game_checkpoints'),
          )
          assert.equal(inserts.length, 3)
          query.mock.restore()
          // One malformed UUID must not drop the other room's update.
          const warn = t.mock.method(console, 'warn', () => {})
          void journal.save(ids[0], snapshot(ids[0], 2))
          void journal.save('invalid', snapshot('invalid', 2))
          void journal.save(ids[1], snapshot(ids[1], 2))
          void journal.save(ids[1])
          void journal.save(ids[2])
          void journal.save(ids[2], snapshot(ids[2], 3))
          await journal.flush()
          assert.equal(warn.mock.calls.length, 1)
          warn.mock.restore()
          const result = await pool.query(
            'select room,payload from game_checkpoints where room=any($1::uuid[])',
            [ids],
          )
          const byRoom = new Map(result.rows.map((row) => [row.room, row.payload.rev]))
          assert.equal(byRoom.size, ids.length - 1)
          assert.equal(byRoom.get(ids[0]), 2)
          assert.equal(byRoom.has(ids[1]), false)
          assert.equal(byRoom.get(ids[2]), 3)
          await pool.query('delete from game_checkpoints where room=any($1::uuid[])', [ids])
        },
      )
      // Join through the same discovery and league messages as a phone.
      const duo = await Promise.all(
        [n + 2, n + 3].map(async (i) => {
          const token = 'test-load' + i
          const phone = await open(token, true)
          await phone.wait('welcome')
          phone.emit('standings')
          assert.equal((await phone.wait('league')).league.mixedLeague, true)
          phone.emit('ranked', { mode: 'classic', casual: true, mixedLeague: true })
          const { table } = await phone.wait('table')
          assert.ok(table.ranked && !table.public && table.fromQueue)
          assert.equal(table.seated, 2)
          assert.equal(table.people.filter((p: any) => p.bot).length, 2)
          return { token, table }
        }),
      )
      assert.equal(duo[0].table.id, duo[1].table.id)
      duo.sort((a, b) => Number(a.table.state.turn !== 0) - Number(b.table.state.turn !== 0))
      await pool.query(
        "insert into users(id,username,is_public_profile,status) values ('cardplayer','Card Player',true,'active')",
      )
      await pool.query("insert into auth_tokens(token,user_id) values ('card-session','cardplayer')")
      const solo = await open('card-session', true)
      await solo.wait('welcome')
      solo.emit('match', { mode: 'frekans' })
      const cardTable = (await solo.wait('cards')).table
      assert.equal(cardTable.seated, 1)
      // Drop the worker and all in-memory connections, keep only the database.
      for (const ws of wss.clients) ws.terminate()
      await new Promise<void>((resolve) => wss.close(() => resolve()))
      await wss.flush()
      // Supply a reproducible legal deal only inside this test schema. The original
      // server-issued identities, empty bot seats and move validation stay intact.
      const hand = deal('classic', undefined, () => 0.9999)
      ;[hand.hands[0][0], hand.stock[0]] = [hand.stock[0], hand.hands[0][0]]
      assert.ok(completeSet(hand))
      await pool.query(
        "update game_checkpoints set payload=jsonb_set(payload,'{game}',$1::jsonb) where room=$2",
        [JSON.stringify(hand), duo[0].table.id],
      )
      await pool.query(
        "update game_checkpoints set payload=jsonb_set(payload,'{game}',$1::jsonb) where room=$2",
        [JSON.stringify(hand), free[0].table.id],
      )
      const cards = dealCards()
      cards.raw.hands[0] = [{ id: 1, n: 2, c: 0 }]
      cards.raw.lanes[0] = { id: 2, n: 3, c: 0 }
      await pool.query(
        "update game_checkpoints set payload=jsonb_set(payload,'{game}',$1::jsonb) where room=$2",
        [JSON.stringify(cards), cardTable.id],
      )
      // Order new deals so a solo player can legally finish the first turn.
      wss = gameSockets(undefined, undefined, () => 0.99999)
      const wrong = await open('test-load' + (n + 1), true, state.resume)
      await wrong.wait('left')
      const reclaimed = await open(first.token, true, state.resume)
      const restored = await reclaimed.wait('league')
      assert.equal(restored.league.month, new Date().toISOString().slice(0, 7))
      const same = (await reclaimed.wait('table')).table
      assert.equal(same.id, state.id)
      assert.equal(same.rev, state.rev)
      assert.notEqual(same.resume, state.resume)
      assert.deepEqual(same.state.hands, state.state.hands)
      assert.deepEqual(same.state.discards, state.state.discards)
      assert.equal(same.seated, 4)
      assert.equal(same.people[1].mic, false)
      const table = duo[0].table.id
      const [a, b] = await Promise.all(
        duo.map(async ({ token, table }) => {
          const phone = await open(token, true, table.resume)
          await phone.wait('table', (m) => m.table.id === table.id && m.table.ranked)
          return phone
        }),
      )
      a.emit('discard', { table, rev: 0, tile: 8 })
      await b.wait('table', (m) => m.table.rev === 1)
      b.emit('draw', { table, rev: 1 })
      await b.wait('table', (m) => m.table.rev === 2)
      // Keep the standings read blocked until both clients see their confirmed
      // result. A repeated drop from an older app must not create another win.
      const read = pool.query.bind(pool)
      let release!: () => void
      const paused = new Promise<void>(resolve => { release = resolve })
      const blocked = t.mock.method(pool, 'query', async (sql: string, args: unknown[]) => {
        if (typeof sql === 'string' && sql.includes('FROM game_league_totals t JOIN users')) await paused
        return read(sql, args)
      })
      try {
        const throwAt = performance.now()
        for (let k = 0; k < 2; k++) b.emit('discard', { table, rev: 2, tile: 105, finishOnly: true, points: 999 })
        const results = await Promise.all([a, b].map(phone =>
          phone.wait('table', m => m.table.rev === 3 && m.table.award != null)))
        assert.deepEqual(results.map(r => r.table.award), [0, 4])
        assert.deepEqual(results.map(r => r.table.state.winner), [1, 0])
        console.log('Classic final confirmed on both sockets in ms', Math.ceil(Math.max(...results.map(r => r.receivedAt)) - throwAt))
        assert.equal(wss.capacity().finishes.sent, 1)
        assert.equal(wss.capacity().finishes.repeats, 1)
      } finally {
        release()
        blocked.mock.restore()
      }
      const standings = (
        await reclaimed.wait('league', (m) => m.league.people.some((p: any) => p.stats.classic?.points === 4))
      ).league
      const ranked = standings.people.filter((p: any) => p.stats.classic)
      assert.equal(ranked.length, 2)
      assert.equal(ranked.find((p: any) => p.stats.classic.wins === 1).id, duo[1].token.slice(5))
      assert.ok(ranked.every((p: any) => p.stats.classic.country === 'AT' && p.stats.classic.games === 1))
      for (const [i, phone] of [a, b].entries()) {
        const { league } = await phone.wait('league', (m) =>
          m.league.people.some((p: any) => p.stats.classic?.points === 4),
        )
        assert.equal(league.me, duo[i].token.slice(5))
        assert.deepEqual(
          league.people
            .filter((p: any) => p.stats.classic)
            .map((p: any) => p.id)
            .sort(),
          duo.map((player) => player.token.slice(5)).sort(),
        )
      }
      assert.equal((await pool.query('select count(*)::int as n from game_league_hands')).rows[0].n, 1)
      const newcomer = await open(undefined, true)
      await newcomer.wait('welcome')
      newcomer.emit('standings')
      const firstVisit = (await newcomer.wait('league')).league
      assert.equal(firstVisit.month, standings.month)
      assert.deepEqual(
        firstVisit.people
          .filter((p: any) => p.stats.classic)
          .map((p: any) => p.stats.classic.points)
          .sort(),
        [0, 4],
      )
      await t.test('two quick-match members earn real points with two bots', async () => {
        const table = free[0].table.id
        const [one, two] = await Promise.all(
          free.map(async (seat) => {
            const client = await open(seat.token, true, seat.table.resume)
            await client.wait('table', (m) => m.table.id === table && !m.table.ranked)
            return client
          }),
        )
        one.emit('discard', { table, rev: 0, tile: 8 })
        await two.wait('table', (m) => m.table.rev === 1)
        two.emit('draw', { table, rev: 1 })
        await two.wait('table', (m) => m.table.rev === 2)
        two.emit('discard', { table, rev: 2, tile: 105, points: 999 })
        const result = await two.wait('table', (m) => m.table.award != null)
        assert.equal(result.table.scoring, true)
        assert.equal(result.table.award, 4)
        assert.equal((await one.wait('table', (m) => m.table.award != null)).table.award, 0)
        const update = await newcomer.wait(
          'league',
          (m) => m.league.people.filter((p: any) => p.stats.classic?.games === 1).length === 4,
        )
        assert.equal(
          update.league.people.find((p: any) => p.id === free[1].token.slice(5)).stats.classic.points,
          4,
        )
        assert.equal((await pool.query('select count(*)::int as n from game_league_hands')).rows[0].n, 2)
        assert.equal(
          (
            await pool.query(
              "select count(*)::int as n from game_activity where status='finished' and ranked",
            )
          ).rows[0].n,
          2,
        )
      })
      await t.test('one member and three bots finish a ranked Frekans hand from quick match', async () => {
        const client = await open('card-session', true, cardTable.resume)
        const { table } = await client.wait('cards', (m) => m.table.id === cardTable.id)
        client.emit('cardMove', { table: table.id, rev: table.rev, action: { id: 1, lane: 0 } })
        const result = await client.wait('cards', (m) => m.table.award !== undefined)
        assert.equal(result.table.state.winner, 0)
        assert.equal(result.table.award, 4)
        const updated = await newcomer.wait('league', (m) =>
          m.league.people.some((u: any) => u.stats.frekans),
        )
        assert.ok(updated.league.cardLeague)
        assert.equal(updated.league.people.find((u: any) => u.id === 'cardplayer').stats.frekans.points, 4)
      })
      for (const mode of ['classic', '101', 'canak']) {
        await t.test(mode + ' awards a solo win through the app protocol', async () => {
          const id = 'solo-' + mode
          await pool.query("insert into users values ($1,$1,true,'active')", [id])
          await pool.query('insert into auth_tokens(token,user_id) values ($1,$2)', ['test-' + id, id])
          const client = await open('test-' + id, true, undefined, true)
          await client.wait('welcome')
          client.emit('standings')
          assert.equal((await client.wait('league')).league.soloOkeyWin, 2)
          client.emit('create', { mode, play: 'public' })
          const { table } = await client.wait('table')
          assert.equal(table.seated, 1)
          assert.equal(table.scoring, false)
          const size = mode === '101' ? 21 : 14
          assert.equal(table.state.stock, 104 - 4 * size)
          assert.deepEqual(table.state.hands.slice(1), [size, size, size])
          assert.equal(table.state.hands[0].length, size + 1)
          const legacy = { ...table, state: { ...table.state, stock: Array(table.state.stock).fill(null),
            hands: [table.state.hands[0], ...table.state.hands.slice(1).map((n: number) => Array(n).fill(null))] } }
          const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value))
          console.log(mode, 'opening snapshot bytes, legacy / compact', bytes(legacy), bytes(table))
          assert.ok(bytes(legacy) - bytes(table) >= 400)
          client.emit('discard', { table: table.id, rev: table.rev, tile: 8, finishOnly: true, points: 999 })
          const result = await client.wait('table', (m) => m.table.award != null)
          assert.equal(result.table.state.winner, 0)
          assert.equal(result.table.scoring, true)
          assert.equal(result.table.award, 2)
          const updated = await newcomer.wait('league', (m) =>
            m.league.people.some((u: any) => u.id === id && u.stats[mode]?.points === 2),
          )
          const score = updated.league.people.find((u: any) => u.id === id).stats[mode]
          assert.equal(score.games, 1)
          assert.equal(score.wins, 1)
        })
      }
      console.log(n, 'separate tables, four seats, restart and authenticated recovery')
    } finally {
      all.forEach((ws) => ws.terminate())
      for (const ws of wss.clients) ws.terminate()
      server.close()
      await new Promise<void>((resolve) => wss.close(() => resolve()))
      await wss.flush()
      await runtime.closePostgres()
      if (old === undefined) delete process.env.DATABASE_URL
      else process.env.DATABASE_URL = old
      await root.query('DROP SCHEMA ' + schema + ' CASCADE')
      await root.end()
    }
  },
)

test('voice signaling restricts guest direction, video and direct addresses', () => {
  const signal = (dir: string) => ({
    type: 'answer',
    sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=' + dir + '\r\n',
  })
  assert.ok(relaySignal(signal('recvonly'), true, false))
  assert.equal(relaySignal(signal('sendrecv'), true, false), undefined)
  assert.equal(relaySignal(signal('sendonly'), true, false), undefined)
  assert.equal(relaySignal(signal('recvonly'), true, true), undefined)
  assert.equal(relaySignal({ type: 'offer', sdp: 'm=video 123' }, false, false), undefined)
  assert.equal(relaySignal({ candidate: { candidate: 'candidate:a typ host' } }, false, false), undefined)
})
