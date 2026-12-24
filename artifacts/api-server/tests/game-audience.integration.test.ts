import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { initializeGameFixture } from './games-fixture'
import { WebSocket } from 'ws'
import pg from 'pg'
import { gameSockets } from '../src/games/tables'

const url = process.env.PG_TEST_DATABASE_URL
test(
  'public games isolate spectators, host audio permissions, table messages and private racks',
  { skip: !url, timeout: 25000 },
  async () => {
    const schema = 'audience_' + randomUUID().replaceAll('-', '')
    const root = new pg.Pool({ connectionString: url })
    const saved = { ...process.env }
    await root.query('CREATE SCHEMA ' + schema)
    const connection = new URL(url!)
    connection.searchParams.set('options', '-c search_path=' + schema)
    process.env.DATABASE_URL = connection.toString()
    process.env.MEGA_TURN_SECRET = randomUUID()
    process.env.MEGA_TURN_URLS = 'turn:127.0.0.1:22565'
    const runtime = await import('../src/postgres-runtime')
    const pool = runtime.getPostgresPool()
    const wss = gameSockets()
    const server = createServer()
    server.on('upgrade', (req, socket, head) =>
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req)),
    )
    try {
      assert.equal((await pool.query('select current_schema() as n')).rows[0].n, schema)
      await initializeGameFixture(pool)
      await pool.query(`insert into subscriptions values
        ('Ada','premium_monthly',true,now()+interval '1 day'),
        ('Ege','premium_yearly',true,now()-interval '1 day'),
        ('Elif','remove_ads',true,now()+interval '1 day')`)
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') throw Error()
      const open = async (name?: string) => {
        if (name) {
          await pool.query("insert into users values ($1,$1,true,'active',null)", [name])
          await pool.query('insert into auth_tokens(token,user_id) values ($1,$1)', [name])
        }
        const ws = new WebSocket('ws://127.0.0.1:' + address.port + '/ws/games')
        const inbox: any[] = []
        ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())))
        const wait = async (type: string, check: (msg: any) => boolean = () => true) => {
          for (let i = 0; i < 200; i++) {
            const idx = inbox.findIndex((m) => m.type === type && check(m))
            if (idx >= 0) return inbox.splice(idx, 1)[0]
            await delay(6)
          }
          throw Error('Missing ' + name + ' ' + type + ' ' + inbox.map((m) => m.type + ':' + m.event?.action))
        }
        const send = (type: string, data = {}) => ws.send(JSON.stringify({ type, ...data }))
        const chat = async (table: string, action: string, extra = {}, expected = action) => {
          send('tableChat', { table, action, ...extra })
          return (await wait('tableChat', (m) => m.event.action === expected)).event
        }
        await once(ws, 'open')
        send('auth', { token: name, webGames: true })
        await wait('league')
        return { ws, send, wait, inbox, chat }
      }
      const host = await open('Ada'),
        other = await open('Ege'),
        watcher = await open('Elif'),
        guest = await open()
      host.send('create', { mode: 'classic', play: 'invite' })
      const locked = (await host.wait('table')).table.id
      guest.send('watch', { id: locked })
      await guest.wait('error')
      host.send('leave', { table: locked })
      await host.wait('left')
      host.send('match', { mode: 'classic' })
      const original = (await host.wait('table')).table
      assert.equal(original.people[0].premium, true)
      const table = original.id
      await host.chat(table, 'post', { body: 'Oyuncuya özel' })
      other.send('join', { id: table })
      await other.wait('table')
      for (const q of [await open(), await open()]) {
        q.send('join', { id: table })
        await q.wait('table')
      }
      await guest.wait('lobby', (m) =>
        m.tables.some((row: any) => row.id === table && row.watch && !row.join),
      )
      for (const p of [guest, watcher]) {
        p.send('watch', { id: table })
        const { watch } = await p.wait('watching')
        assert.equal(watch.people.length, 4)
        assert.equal(watch.premium, false)
        assert.deepEqual(
          watch.people.filter((s: any) => s.premium).map((s: any) => s.name),
          ['Ada'],
        )
        assert.equal(watch.allowListeners, false)
        assert.equal(watch.ice, undefined)
        assert.equal(watch.board.indicator, original.state.indicator)
        assert.deepEqual(Object.keys(watch.board).sort(), ['discards', 'indicator', 'pile', 'stock', 'wild'])
        assert.doesNotMatch(JSON.stringify(watch), /"(hands|last|resume|deck|raw|state|profileId|hand)"/)
        assert.deepEqual((await p.chat(table, 'history')).messages, [])
      }
      guest.send('discard', { table, rev: original.rev, tile: original.state.hands[0][0] })
      watcher.send('audience', { table, enabled: true })
      watcher.send('audio', { table, ready: true, mic: true })
      await guest.chat(table, 'post', { body: 'Misafir' }, 'error')
      guest.send('tableChat', { table: locked, action: 'post', body: 'Başka masa' })
      const first = await host.chat(table, 'post', {
        body: ' Merhaba ',
        author: 'sahte',
        name: 'ali',
        sent: 0,
        premium: false,
      })
      assert.equal(first.message.author, original.people[0].id)
      assert.equal(first.message.body, 'Merhaba')
      assert.equal(first.message.premium, true)
      const id = first.message.id
      assert.equal((await guest.wait('tableChat')).event.message.id, id)
      await watcher.wait('tableChat')
      await watcher.chat(table, 'pin', { id }, 'error')
      const second = await watcher.chat(table, 'post', { body: 'Selam', reply: id, premium: true })
      assert.equal(second.message.spectator, true)
      assert.equal(second.message.premium, false)
      assert.deepEqual(
        (await guest.chat(table, 'history')).messages.map((m: any) => m.premium),
        [true, false],
      )
      await host.chat(table, 'pin', { id })
      await other.chat(table, 'remove', { ids: [id], everyone: true }, 'error')
      await host.chat(table, 'remove', { ids: [id, second.message.id], everyone: true }, 'error')
      await other.chat(table, 'remove', { ids: [id] })
      assert.deepEqual(
        (await other.chat(table, 'history')).messages.map((x: any) => x.body),
        ['Selam'],
      )
      assert.equal((await watcher.chat(table, 'history')).messages[0].pinned, true)
      await host.chat(table, 'remove', { ids: [id], everyone: true })
      assert.equal((await guest.chat(table, 'history')).messages.length, 1)
      await pool.query("update game_table_chat set sent=now()-interval '49 hours' where id=$1", [
        second.message.id,
      ])
      await watcher.chat(table, 'remove', { ids: [second.message.id], everyone: true }, 'error')
      assert.equal((await pool.query('select count(*)::int as n from game_table_chat')).rows[0].n, 2)
      const after = (await host.wait('table', (m) => m.table.viewers === 2)).table
      assert.equal(after.allowListeners, false)
      assert.deepEqual(after.state.hands[0], original.state.hands[0])
      assert.equal(after.rev, original.rev)
      host.send('audience', { table, enabled: true })
      const { watch } = await watcher.wait('watching', (m) => m.watch.allowListeners)
      assert.equal(watch.ready, false)
      assert.ok(watch.ice.length)
      watcher.send('audio', { table, ready: true, mic: true })
      const t = (await host.wait('table', (m) => m.table.listeners.length === 1)).table
      assert.deepEqual(t.listeners, [{ id: watch.self, guest: true, ready: true }])
      host.send('audio', { table, ready: true, mic: true })
      await watcher.wait('watching', (m) => m.watch.people[0].mic)
      watcher.send('rtc', {
        table,
        to: original.people[0].id,
        signal: { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n' },
      })
      host.send('audience', { table, enabled: false })
      await watcher.wait(
        'watching',
        (m) => m.watch.people[0].mic && !m.watch.allowListeners && !m.watch.ready,
      )
      assert.ok(!host.inbox.some((x) => x.type === 'rtc'))
      assert.ok(!watcher.inbox.some((x) => x.type === 'table'))
      watcher.send('leave', { table })
      await watcher.wait('left')
      watcher.send('match', { mode: 'frekans' })
      const cards = (await watcher.wait('cards')).table
      guest.send('leave', { table })
      await guest.wait('left')
      guest.send('watch', { id: cards.id })
      const frekans = (await guest.wait('watching', (m) => m.watch.id === cards.id)).watch
      assert.deepEqual(Object.keys(frekans.board), ['lanes'])
      assert.doesNotMatch(JSON.stringify(frekans), /"(hands|deck|history|raw|gained)"/)
      watcher.send('leave', { table: cards.id })
      await guest.wait('left')
    } finally {
      for (const ws of wss.clients) ws.terminate()
      server.close()
      await new Promise<void>((resolve) => wss.close(() => resolve()))
      await wss.flush()
      await runtime.closePostgres()
      for (const k of ['DATABASE_URL', 'MEGA_TURN_SECRET', 'MEGA_TURN_URLS']) {
        if (saved[k] === undefined) delete process.env[k]
        else process.env[k] = saved[k]
      }
      await root.query('DROP SCHEMA ' + schema + ' CASCADE')
      await root.end()
    }
  },
)
