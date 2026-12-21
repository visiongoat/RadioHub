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
  async () => {
    const schema = 'restart_' + randomUUID().replaceAll('-', '')
    const root = new pg.Pool({ connectionString: url })
    const old = process.env.DATABASE_URL
    await root.query('CREATE SCHEMA ' + schema)
    const connection = new URL(url!)
    connection.searchParams.set('options', '-c search_path=' + schema)
    process.env.DATABASE_URL = connection.toString()
    const runtime = await import('../src/postgres-runtime')
    const pool = runtime.getPostgresPool()
    let wss = gameSockets()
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
      const open = async (token?: string, discovery = false, resume?: string) => {
        const ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/games')
        all.push(ws)
        const messages: any[] = []
        ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())))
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
        emit('auth', { token, discovery, resume })
        return { ws, emit, wait }
      }

      const n = Math.min(500, Math.max(4, Number(process.env.GAME_TEST_ROOMS) || 4))
      await pool.query(
        `INSERT INTO users SELECT 'load'||i, 'Player'||i,true,'active' FROM generate_series(1,$1::int) i`,
        [n + 1],
      )
      await pool.query("INSERT INTO auth_tokens(token,user_id) SELECT 'test-'||id,id FROM users")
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
      assert.equal(new Set(tables.map((t) => t.room.id)).size, n)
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
      // Exercise the first move and a journal update at every table at once.
      const attempts = tables.map(({ client, room }) => {
        client.emit('discard', { table: room.id, rev: 0, tile: room.state.hands[0][0] })
        return client
          .wait('table', (m) => m.table.rev === 1)
          .then(({ table }) => {
            assert.equal(table.id, room.id)
            assert.deepEqual(table.state.discards[0], [room.state.hands[0][0]])
            return table
          })
      })
      await Promise.all(guests.map((g) => g.wait('table', (m) => m.table.rev === 1)))
      const [state] = await Promise.all(attempts)
      assert.equal(state.state.hands[0].length, 14)
      const { rows } = await pool.query('select payload from game_checkpoints')
      assert.equal(rows.length, n)
      assert.ok(!JSON.stringify(rows).includes(first.token))
      assert.ok(!JSON.stringify(rows).includes(state.resume))
      // Drop the worker and all in-memory connections, keep only the database.
      for (const ws of wss.clients) ws.terminate()
      await new Promise<void>((resolve) => wss.close(() => resolve()))
      await wss.flush()
      wss = gameSockets()
      const wrong = await open('test-load' + (n + 1), true, state.resume)
      await wrong.wait('left')
      const reclaimed = await open(first.token, true, state.resume)
      const same = (await reclaimed.wait('table')).table
      assert.equal(same.id, state.id)
      assert.equal(same.rev, state.rev)
      assert.notEqual(same.resume, state.resume)
      assert.deepEqual(same.state.hands, state.state.hands)
      assert.deepEqual(same.state.discards, state.state.discards)
      assert.equal(same.seated, 4)
      assert.equal(same.people[1].mic, false)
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
