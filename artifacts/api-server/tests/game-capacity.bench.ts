// Local, isolated capacity check. The client and server share a process, so timings
// are comparative and include client parsing, not an estimate of Internet latency.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import pg from 'pg'
import WebSocket from 'ws'
import { initializeGameFixture } from './games-fixture'
import { gameSockets } from '../src/games/tables'
import { seasonKey } from '../src/games/standings'

const seats = Number(process.argv[2] || 100)
const turns = Number(process.argv[3] || 12)
assert.ok(Number.isInteger(seats) && seats >= 4 && seats <= 1200 && seats % 4 === 0)
assert.ok(Number.isInteger(turns) && turns > 0 && turns <= 50)
// The discovery case starts on the radio screen. The mixed case also
// authenticates direct web clients and loads a populated season before play.
const mixed = process.env.GAME_BENCH_MIXED === '1'
const paceMs = Number(process.env.GAME_BENCH_PACE_MS || 50)
assert.ok(Number.isInteger(paceMs) && paceMs >= 50 && paceMs <= 2000)
const url = new URL(process.env.PG_TEST_DATABASE_URL || 'about:blank')
assert.ok(
  ['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname === '127.0.0.1' && !url.search,
  'Use a disposable local PG_TEST_DATABASE_URL on 127.0.0.1',
)
const lobby = Math.ceil(seats / 10)
const total = seats + lobby
const schema = 'capacity_' + randomUUID().replaceAll('-', '')
const root = new pg.Pool({ connectionString: url.href, ssl: false })
url.searchParams.set('options', '-c search_path=' + schema)
process.env.DATABASE_URL = url.href
process.env.POSTGRES_SSL = 'disable'
process.env.MEGA_TURN_SECRET = randomUUID()
process.env.MEGA_TURN_URLS = 'turn:voice.test:3478'
delete process.env.MEGA_CF_TURN_TOKEN
delete process.env.MEGA_CF_TURN_ID
const stats = new Map<string, number[]>()
function record(key: string, value: number) {
  if (!stats.has(key)) stats.set(key, [])
  stats.get(key)!.push(value)
}
function summary(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  return [
    values.length,
    ...[0.5, 0.95, 0.99, 1].map((q) => Math.round(sorted[Math.ceil(values.length * q) - 1] * 10) / 10),
  ]
}
type Client = {
  ws: WebSocket
  table?: any
  wait?: (msg: any) => void
  seat: number
  rtc: number
}
const clients: Client[] = []
let errors = 0,
  closing = false
const packets: Record<string, number> = {}
const bytes: Record<string, number> = {}
const send = (c: Client, data: unknown) => c.ws.send(JSON.stringify(data))
function receive(c: Client, match: (m: any) => boolean, metric: string) {
  assert.ok(!c.wait)
  const start = performance.now()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(metric + ' timed out for client ' + c.seat)), 15000)
    timer.unref()
    c.wait = (m) => {
      if (!match(m)) return
      clearTimeout(timer)
      c.wait = undefined
      record(metric, performance.now() - start)
      resolve()
    }
  })
}
async function run() {
  await root.query('CREATE SCHEMA ' + schema)
  const runtime = await import('../src/postgres-runtime')
  const pool = runtime.getPostgresPool()
  const wss = gameSockets(undefined, async () => {})
  const server = createServer()
  server.on('upgrade', (req, socket, head) =>
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req)),
  )
  const lag = monitorEventLoopDelay({ resolution: 10 })
  let queue = 0
  const sampler = setInterval(() => {
    queue = Math.max(queue, pool.waitingCount)
  }, 5)
  try {
    assert.equal((await pool.query('select current_schema() as n')).rows[0].n, schema)
    await initializeGameFixture(pool)
    await pool.query(
      "insert into users(id,username,is_public_profile,status) select 'u'||n,'player'||n,true,'active' from generate_series(1,$1::int) n",
      [total],
    )
    await pool.query("insert into auth_tokens(token,user_id) select 'fixture-'||id,id from users")
    await pool.query(
      "insert into user_follows select 'u'||n, 'u'||(n%$1::int+1) from generate_series(1,$1::int) n",
      [total],
    )
    await pool.query(
      "insert into game_league_totals(season,mode,user_id,country,points,games) select $1,'classic',id,'AT',4,1 from users limit $2",
      [seasonKey(), Math.ceil(seats / 4)],
    )
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('No local listener')
    const socketUrl = 'ws://127.0.0.1:' + address.port + '/ws/games'
    async function open(seat: number, resume?: string) {
      const ws = new WebSocket(socketUrl)
      const c: Client = { ws, seat, rtc: 0 }
      clients[seat - 1] = c
      ws.on('error', () => errors++)
      ws.on('close', (code) => {
        if (!closing && code !== 1006) errors++
      })
      ws.on('message', (raw) => {
        const m = JSON.parse(raw.toString())
        packets[m.type] = (packets[m.type] || 0) + 1
        bytes[m.type] = (bytes[m.type] || 0) + Buffer.byteLength(raw.toString())
        if (m.type === 'error') errors++
        if (m.type === 'table') c.table = m.table
        if (m.type === 'rtc') c.rtc++
        c.wait?.(m)
      })
      const done = receive(
        c,
        (m) => (resume ? m.type === 'table' : m.type === 'lobby'),
        resume ? 'resume' : 'login',
      )
      await once(ws, 'open')
      send(c, {
        type: 'auth',
        token: 'fixture-u' + seat,
        discovery: !mixed || seat % 2 === 1,
        webGames: seat % 2 === 0,
        resume,
      })
      await done
    }
    lag.enable()
    const begin = performance.now()
    for (let n = 0; n < total; n += 50)
      await Promise.all(Array.from({ length: Math.min(50, total - n) }, (_, i) => open(n + i + 1)))
    const players = clients.slice(0, seats)
    const seated = players.map((c) => receive(c, (m) => m.type === 'table' && m.table.seated === 4, 'seat'))
    for (const c of players) send(c, { type: 'match', mode: 'classic' })
    await Promise.all(seated)
    const rooms = new Map<string, Client[]>()
    for (const c of players) {
      const id = c.table.id
      if (!rooms.has(id)) rooms.set(id, [])
      rooms.get(id)!.push(c)
      assert.ok(
        c.table.state.hands
          .slice(1)
          .flat()
          .every((tile: any) => tile === null),
      )
    }
    assert.equal(rooms.size, seats / 4)
    const voices = players.map((c) =>
      receive(c, (m) => m.type === 'table' && m.table.people.every((p: any) => p.mic), 'voice'),
    )
    for (const c of players) send(c, { type: 'audio', table: c.table.id, ready: true, mic: true })
    await Promise.all(voices)
    const signals = players.map((c) => receive(c, () => c.rtc === 3, 'signal'))
    for (const c of players)
      for (const p of c.table.people.slice(1))
        send(c, {
          type: 'rtc',
          table: c.table.id,
          to: p.id,
          signal: { candidate: { candidate: 'candidate:1 1 udp 10 192.0.2.1 30000 typ relay', sdpMid: '0' } },
        })
    await Promise.all(signals)
    const startup = performance.now() - begin
    const peakAuthQueue = queue
    queue = 0
    const initialLag = lag.percentile(99) / 1e6
    lag.reset()
    async function moves(group: Client[]) {
      for (let i = 0; i < turns; i++) {
        const c = group.find((c) => c.table.state.turn === 0)!
        const { id, rev, state } = c.table
        if (state.winner !== null) return
        const action = state.drawn ? 'discard' : 'draw'
        const updated = group.map((q) =>
          receive(q, (m) => m.type === 'table' && m.table.rev > rev, q === c ? action : 'other'),
        )
        send(c, { type: action, table: id, rev, tile: state.hands[0][0] })
        await Promise.all(updated)
        await delay(paceMs)
      }
    }
    await Promise.all([...rooms.values()].map(moves))
    const playLag = lag.percentile(99) / 1e6
    const playQueue = queue
    const selected = [...rooms.values()].slice(0, Math.ceil(seats / 20)).map((group) => group[0])
    await Promise.all(
      selected.map(async (c) => {
        const { id, resume } = c.table
        c.ws.terminate()
        await open(c.seat, resume)
        assert.equal(clients[c.seat - 1].table.id, id)
      }),
    )
    await delay(180)
    assert.equal(errors, 0)
    assert.equal(clients.filter((c) => c.ws.readyState === 1).length, total)
    console.log(
      JSON.stringify({
        seats,
        lobby,
        rooms: rooms.size,
        errors,
        startup: Math.round(startup),
        peakAuthQueue,
        playQueue,
        initialLag,
        playLag,
        rssMB: Math.round(process.memoryUsage().rss / 1048576),
        paceMs,
        mixed,
        packets,
        kb: Object.fromEntries(Object.entries(bytes).map(([k, b]) => [k, Math.round(b / 1024)])),
        msCountMedian95_99Max: Object.fromEntries([...stats].map(([k, v]) => [k, summary(v)])),
      }),
    )
  } finally {
    closing = true
    lag.disable()
    clearInterval(sampler)
    for (const c of clients) c?.ws.terminate()
    for (const ws of wss.clients) ws.terminate()
    server.close()
    await new Promise<void>((resolve) => wss.close(() => resolve()))
    await wss.flush()
    await runtime.closePostgres()
  }
}
run()
  .finally(async () => {
    await root.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
    await root.end()
  })
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
