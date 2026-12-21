import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { readFile } from 'node:fs/promises'
import { WebSocket } from 'ws'
import pg from 'pg'
import { readGamePeople } from '../src/routes/game-people'
import { gameSockets } from '../src/games/tables'
import { gameTotals, pendingGameReports, reviewGameReport } from '../src/routes/game-activity-routes'

const url = process.env.PG_TEST_DATABASE_URL
test(
  'server issues identities, keeps private hands hidden and verifies each ranked move',
  { skip: !url, timeout: 33000 },
  async () => {
    const schema = 'sockets_' + randomUUID().replaceAll('-', '')
    const root = new pg.Pool({ connectionString: url })
    const old = process.env.DATABASE_URL
    await root.query('CREATE SCHEMA ' + schema)
    const connection = new URL(url!)
    connection.searchParams.set('options', '-c search_path=' + schema)
    process.env.DATABASE_URL = connection.toString()
    const runtime = await import('../src/postgres-runtime')
    const pool = runtime.getPostgresPool()
    const pushes: any[] = []
    const wss = gameSockets(750, async (to, payload) => {
      pushes.push({ to, ...payload })
    })
    const server = createServer()
    server.on('upgrade', (req, socket, head) =>
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req)),
    )
    const all: WebSocket[] = []
    try {
      assert.equal((await pool.query('select current_schema() as n')).rows[0].n, schema)
      await pool.query(
        `CREATE TABLE users(id text primary key,username text,is_public_profile boolean,status text,avatar text,
          preferences jsonb default '{"profileCountryCode":"AT"}', source jsonb default '{}',full_name text);
        CREATE TABLE auth_tokens(token text primary key,user_id text,expires_at timestamptz default now()+interval '1 hour',is_revoked boolean default false,device_type text default 'mobile',device_name text);
        CREATE TABLE subscriptions(user_id text);
        CREATE TABLE user_notifications(id text primary key,user_id text,from_user_id text,type text,title text,message text,data jsonb,is_read boolean,read_at timestamptz,expires_at timestamptz,created_at timestamptz);
        CREATE TABLE direct_chat_blocks(user_id text,blocked_user_id text,primary key(user_id,blocked_user_id));
        CREATE TABLE user_follows(follower_id text,following_id text);
        CREATE TABLE stations(id text,name text,last_check_ok boolean,redirect_to_slug text);
        CREATE TABLE listening_activity(user_id text primary key, audience text);
        INSERT INTO stations VALUES ('metro','Metro FM',true,null), ('best','Best FM',true,null),
          ('dead','Unavailable FM',false,null)`,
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
          for (let i = 0; i < 180; i++) {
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
      const rejected = await open('invalid')
      assert.equal((await once(rejected.ws, 'close'))[0], 1008)
      const guest = await open(undefined, true)
      await guest.wait('welcome')
      assert.deepEqual((await guest.wait('lobby')).friends, [])
      guest.emit('standings')
      await guest.wait('league')
      guest.emit('member')
      guest.emit('ranked', { mode: '101', points: 999 })
      await guest.wait('error')
      const people = []
      for (let i = 0; i < 4; i++) {
        const name = 'member' + i
        await pool.query("INSERT INTO users VALUES($1,$1,true,'active',null)", [name])
        await pool.query('INSERT INTO auth_tokens(token,user_id) VALUES($1,$2)', ['test-' + name, name])
        const person = await open('test-' + name)
        const { league } = await person.wait('league')
        assert.equal(league.me, name)
        assert.equal(league.people.find((p: any) => p.id === name).country, 'AT')
        await person.wait('lobby')
        people.push(person)
      }
      await pool.query("INSERT INTO auth_tokens(token,user_id,is_revoked) VALUES('revoked','member0',true)")
      const revoked = await open('revoked')
      assert.equal((await once(revoked.ws, 'close'))[0], 1008)
      await pool.query(
        "INSERT INTO auth_tokens(token,user_id,expires_at) VALUES('expired','member0',now()-interval '2 hours')",
      )
      const expired = await open('expired')
      assert.equal((await once(expired.ws, 'close'))[0], 1008)
      await pool.query(`INSERT INTO users VALUES('hidden','Public name',false,'active','avatar-url');
        INSERT INTO auth_tokens(token,user_id) VALUES('test-hidden','hidden');
        INSERT INTO direct_chat_blocks VALUES('hidden','member0')`)
      const hidden = await open('test-hidden')
      const own = (await hidden.wait('league')).league
      assert.equal(own.people[0].name, 'Oyuncu')
      assert.equal(own.people[0].avatar, undefined)
      assert.notEqual(own.me, 'hidden')
      hidden.emit('ranked', { mode: '101' })
      await hidden.wait('error')
      const duplicate = await open('test-member0')
      assert.equal((await once(duplicate.ws, 'close'))[0], 4009)
      const host = people[0]
      // A late entrant takes a bot seat, never a private seat, and the original
      // 15 tiles survive. No result or score can originate in free play.
      const observer = await open(undefined, true)
      await observer.wait('welcome')
      observer.emit('standings')
      const firstSeason = (await observer.wait('league')).league
      assert.equal(
        firstSeason.people.some((v: any) => Object.keys(v.stats).length || v.sample),
        false,
      )
      assert.deepEqual(firstSeason.waiting, { classic: 0, '101': 0, canak: 0 })
      host.emit('match', { mode: 'classic', ranked: true, points: 9999 })
      const free = (await host.wait('table')).table
      assert.equal(free.public, true)
      const hints = (viewer: string) => readGamePeople(viewer, ['member0','hidden'], wss.playing)
      assert.deepEqual(await hints('member1'), [])
      await pool.query(`UPDATE users SET preferences=preferences || '{"gameAudience":"everyone"}'::jsonb WHERE id IN ('member0','hidden')`)
      assert.deepEqual(await hints('member0'), [])
      assert.deepEqual(await hints('hidden'), [])
      const [liveHint] = await hints('member1')
      assert.equal(liveHint.kind, 'playing')
      assert.equal(liveHint.mode, 'classic')
      assert.deepEqual(Object.keys(liveHint).sort(), ['expiresAt','kind','mode','userId'])
      await pool.query(`UPDATE users SET preferences=preferences || '{"gameAudience":"followers","favoriteGame":"frekans"}'::jsonb WHERE id='member0'`)
      assert.deepEqual(await hints('member1'), [])
      assert.equal(free.ranked, false)
      assert.equal(free.seated, 1)
      assert.equal(free.state.hands[0].length, 15)
      assert.equal(free.people.filter((v: any) => v.bot).length, 3)
      hidden.emit('match', { mode: 'classic' })
      const separate = (await hidden.wait('table')).table
      assert.notEqual(separate.id, free.id)
      hidden.emit('leave', { table: separate.id })
      await hidden.wait('left')
      guest.emit('match', { mode: 'canak' })
      const other = (await guest.wait('table')).table
      assert.notEqual(other.id, free.id)
      guest.emit('leave', { table: other.id })
      await guest.wait('left')
      const lateMs = Number(process.env.GAME_TEST_JOIN_DELAY_MS || 40)
      await delay(lateMs)
      for (const q of people.slice(1)) q.emit('match', { mode: 'classic' })
      const joinedFree = await Promise.all(
        people.map(async (q) => (await q.wait('table', (m) => m.table.seated === 4)).table),
      )
      assert.ok(joinedFree.every((v) => v.id === free.id && !v.ranked && v.people.every((q: any) => !q.bot)))
      assert.equal(new Set(joinedFree.map((v) => v.people[0].id)).size, 4)
      assert.deepEqual(joinedFree[0].state.hands[0], free.state.hands[0])
      assert.ok(
        joinedFree.every((v) =>
          v.state.hands
            .slice(1)
            .flat()
            .every((tile: unknown) => tile === null),
        ),
      )
      assert.ok(joinedFree[0].until > Date.now())
      guest.emit('match', { mode: 'classic' })
      const overflow = (await guest.wait('table')).table
      assert.notEqual(overflow.id, free.id)
      assert.equal(overflow.seated, 1)
      guest.emit('leave', { table: overflow.id })
      await guest.wait('left')
      for (const q of people) {
        q.emit('leave', { table: free.id })
        await q.wait('left')
      }
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM game_league_hands')).rows[0].n, 0)

      {
        // A sleeping phone has no socket. The notification and reservation must
        // belong to the authenticated account, never the transient peer ID.
        await pool.query(`INSERT INTO users VALUES('asleep','Ada',true,'active','ada.png');
        INSERT INTO auth_tokens(token,user_id) VALUES('test-asleep','asleep');
        INSERT INTO user_follows VALUES('member0','asleep'),('member1','member0'),('member0','hidden')`)
        host.emit('create', { mode: 'classic', play: 'invite' })
        const waiting = (await host.wait('table', (m: any) => m.table.waiting)).table
        const table = waiting.id
        const [fav] = await hints('member1')
        assert.equal(fav.kind, 'favorite')
        assert.equal(fav.mode, 'frekans')
        await pool.query("INSERT INTO game_league_totals(season,mode,user_id,games,wins) VALUES($1,'101','member0',5,2)", [new Date().toISOString().slice(0,7)])
        const [won] = await hints('member1')
        assert.equal(won.kind, 'wins')
        assert.equal(won.mode, '101')
        assert.equal((won as {wins?: number}).wins, 2)
        await pool.query("DELETE FROM game_league_totals WHERE user_id='member0' AND mode='101'")
        assert.equal(waiting.until, null)
        assert.equal(waiting.state.hands, undefined)
        assert.ok(!waiting.people.some((q: any) => q.bot))
        host.emit('ready', { table })
        await host.wait('error')
        host.emit('inviteFriends', { table })
        const { friends } = await host.wait('inviteFriends')
        assert.equal(friends.length, 2)
        const ada = friends.find((f: any) => f.name === 'Ada')
        assert.equal(ada.avatar, 'ada.png')
        host.emit('invite', { table, id: ada.id })
        const first = (await host.wait('table', (m: any) => m.table.pending?.length === 1)).table
        const invitationId = first.pending[0].id
        assert.equal(pushes.length, 1)
        assert.equal(pushes[0].to, 'asleep')
        assert.equal(pushes[0].body, 'member0 seni Klasik Okey oynamaya davet ediyor.')
        assert.equal(pushes[0].data.tableId, table)
        assert.equal(pushes[0].data.invitationId, invitationId)
        assert.equal(pushes[0].data.recipientUserId, 'asleep')
        const activeInvites = async () =>
          (await pool.query('select id from user_notifications where expires_at>now()')).rows.length
        assert.equal(await activeInvites(), 1)
        const { pgListNotifications } = await import('../src/data/postgres-notification-store')
        const bell = await pgListNotifications('asleep', 1, 10, 'messages')
        assert.equal(bell.unreadCount, 1)
        assert.equal(bell.notifications[0].data.invitationId, invitationId)
        host.emit('invite', { table, id: ada.id })
        await host.wait('error')
        assert.equal(pushes.length, 1)
        people[2].emit('join', { id: table, invitationId })
        await people[2].wait('error')
        host.emit('invite', { table, id: friends.find((f: any) => f.name === 'member1').id })
        const second = (await host.wait('table', (m: any) => m.table.pending?.length === 2)).table
        assert.equal(pushes.length, 2)
        const sleeping = await open('test-asleep', true)
        const listening = await sleeping.wait('lobby', (m: any) =>
          m.tables.some((r: any) => r.invitationId === invitationId),
        )
        const incoming = listening.tables.find((r: any) => r.invitationId === invitationId)
        assert.deepEqual(listening.friends, [])
        assert.equal(incoming.host, 'member0')
        assert.equal(incoming.invitationExpiresAt, first.pending[0].expiresAt)
        assert.ok(incoming.invitationExpiresAt > listening.serverNow)
        sleeping.emit('standings')
        await sleeping.wait('league')
        sleeping.emit('join', { id: table, invitationId: 'stale' })
        await sleeping.wait('error')
        sleeping.emit('join', { id: table, invitationId })
        const seated = (await sleeping.wait('table')).table
        assert.equal(seated.waiting, true)
        assert.equal(seated.until, null)
        assert.equal(seated.state.stock, undefined)
        sleeping.emit('startHand', { table, rev: seated.rev, bots: 2 })
        await sleeping.wait('error')
        host.emit('discard', { table, rev: seated.rev, tile: 1 })
        await host.wait('error')
        sleeping.emit('prepare', { table, ready: true })
        const prepared = (await host.wait('table', (m: any) => m.table.people[1].prepared)).table
        host.emit('startHand', { table, rev: prepared.rev, bots: 2 })
        await host.wait('error')
        host.emit('cancelInvite', { table, id: second.pending[1].id })
        const ready = (await host.wait('table', (m: any) => m.table.pending?.length === 0)).table
        people[1].emit('join', { id: table, invitationId: second.pending[1].id })
        await people[1].wait('error')
        host.emit('startHand', { table, rev: ready.rev, bots: 0 })
        await host.wait('error')
        host.emit('startHand', { table, rev: ready.rev, bots: 2 })
        const dealt = (await sleeping.wait('table', (m: any) => !m.table.waiting)).table
        assert.equal(dealt.seated, 2)
        assert.equal(dealt.state.hands[0].length, 14)
        assert.equal(dealt.people.filter((p: any) => p.bot).length, 2)
        assert.equal(dealt.ranked, false)
        assert.ok(dealt.until > Date.now())
        assert.equal(await activeInvites(), 0)
        for (const player of [sleeping, host]) {
          player.emit('leave', { table })
          await player.wait('left')
        }
        assert.equal((await pgListNotifications('asleep', 1, 10, 'messages')).unreadCount, 0)
        sleeping.ws.close(1000)
        await pool.query("insert into user_follows values ('member0','member2'),('member0','member3')")
        host.emit('create', { mode: 'frekans', play: 'invite' })
        const cardRoom = (await host.wait('cards')).table
        assert.equal(cardRoom.state.hands, undefined)
        const cardId = cardRoom.id
        host.emit('inviteFriends', { table: cardId, query: 'member' })
        const directory = (await host.wait('inviteFriends')).friends
        for (const who of ['member2', 'member3']) {
          host.emit('invite', { table: cardId, id: directory.find((q: any) => q.name === who).id })
        }
        const reserved = (await host.wait('cards', (m) => m.table.pending.length === 2)).table.pending
        const invitation = { id: cardId, invitationId: reserved[0].id }
        await pool.query("insert into direct_chat_blocks values ('member2','member0')")
        people[2].emit('join', invitation)
        await people[2].wait('error')
        await pool.query("delete from direct_chat_blocks where user_id='member2'")
        people[2].emit('decline', invitation)
        await host.wait('cards', (m) => m.table.pending.length === 1)
        const later = Date.now() + 301000
        const time = mock.method(Date, 'now', () => later)
        try {
          const expired = (await host.wait('cards', (m) => m.table.pending.length === 0)).table
          assert.equal(expired.waiting, true)
          assert.equal(expired.until, null)
          assert.equal(expired.state.hands, undefined)
        } finally {
          time.mock.restore()
        }
        people[3].emit('join', { id: cardId, invitationId: reserved[1].id })
        await people[3].wait('error')
        host.emit('leave', { table: cardId })
        await host.wait('left')
        await pool.query("delete from user_follows where follower_id='member0' or following_id='member0'")
      }
      // Keep the following burst of engine moves in a new 24-message window.
      await delay(1050)
      host.emit('create', { mode: 'frekans', play: 'public' })
      const cards = (await host.wait('cards')).table
      assert.equal(cards.state.hands[0].length, 7)
      assert.ok(
        cards.state.hands
          .slice(1)
          .flat()
          .every((c: unknown) => c === null),
      )
      assert.equal(cards.state.deck.length, 0)
      for (const player of people.slice(1)) player.emit('match', { mode: 'frekans' })
      const four = await Promise.all(
        people.map(async (p) => (await p.wait('cards', (m) => m.table.seated === 4)).table),
      )
      assert.equal(four[0].state.turn, 0)
      people[2].emit('cardMove', { table: cards.id, rev: 0, action: { draw: true } })
      await people[2].wait('error')
      host.emit('cardMove', { table: cards.id, rev: 0, action: { id: 12345 } })
      await host.wait('error')
      const engine = (await import('../src/games/frekans-engine.cjs')).default
      const live = (await pool.query('select payload from game_checkpoints where room=$1', [cards.id]))
        .rows[0].payload.game.raw
      const next = engine.bot(live)
      host.emit('cardMove', { table: cards.id, rev: 0, action: next })
      const played = await Promise.all(
        people.map(async (p) => (await p.wait('cards', (m) => m.table.rev === 1)).table),
      )
      assert.equal(played[1].state.event.who, 3)
      assert.equal(played[1].state.event.gained, undefined)
      let cardStates = played
      for (let rev = 1; cardStates[0].state.winner < 0 && rev < 120; rev++) {
        const seat = cardStates.findIndex((t) => t.state.turn === 0)
        assert.ok(seat >= 0)
        const saved = (await pool.query('select payload from game_checkpoints where room=$1', [cards.id]))
          .rows[0].payload.game.raw
        people[seat].emit('cardMove', { table: cards.id, rev, action: engine.bot(saved) })
        cardStates = await Promise.all(
          people.map(async (p) => (await p.wait('cards', (m) => m.table.rev === rev + 1)).table),
        )
        assert.ok(
          cardStates.every((t) =>
            t.state.hands
              .slice(1)
              .flat()
              .every((card: unknown) => card === null),
          ),
        )
        if (rev % 32 === 0) await delay(1050)
      }
      assert.equal(cardStates.filter((t) => t.state.winner === 0).length, 1)
      assert.ok(cardStates.every((t) => t.state.scores[t.state.winner] === 1))
      const replay = { table: cards.id, rev: cardStates[0].rev, ready: true }
      for (const player of people.slice(0, 3)) player.emit('again', replay)
      const pendingReplay = (await host.wait('cards', (m) => m.table.votes === 3)).table
      assert.equal(pendingReplay.state.round, 1)
      people[3].emit('again', replay)
      const nextHand = await Promise.all(
        people.map(async (p) => (await p.wait('cards', (m) => m.table.state.round === 2)).table),
      )
      assert.ok(
        nextHand.every((t) => t.state.hands[0].length === 7 && t.state.winner === -1 && t.votes === 0),
      )
      assert.equal(nextHand[0].state.turn, 1)
      await delay(1030)
      for (const player of people) {
        player.emit('leave', { table: cards.id })
        await player.wait('left')
      }
      host.emit('create', { mode: 'canak', play: 'public', station: { id: 'metro', name: 'forged' } })
      const room = (await host.wait('table')).table
      assert.equal(room.station.name, 'Metro FM')
      hidden.emit('join', { id: room.id })
      await hidden.wait('error')
      guest.emit('join', { id: room.id })
      const joined = (await guest.wait('table')).table
      assert.equal(joined.seated, 2)
      assert.notEqual(joined.resume, room.resume)
      {
        // Personal listening is seat-local, including for guests without an account.
        // The room recommendation is optional and never controls somebody else's station.
        const table = room.id
        host.emit('radio', { table, station: null })
        await guest.wait('table', (m) => m.table.station === null)
        guest.emit('listening', { table, id: 'best', name: 'forged' })
        const personal = (await host.wait('table', (m) => m.table.people[1].listeningStation)).table
        assert.deepEqual(personal.people[1].listeningStation, { id: 'best', name: 'Best FM' })
        assert.equal(personal.people[1].listening, false)
        assert.equal(personal.station, null)
        assert.equal(personal.rev, joined.rev)
        assert.equal(personal.until, joined.until)
        guest.emit('radio', { table, station: { id: 'best' } })
        host.emit('radio', { table, station: { id: 'metro' } })
        const suggested = (await guest.wait('table', (m) => m.table.station?.id === 'metro')).table
        assert.equal(suggested.people[0].listeningStation.id, 'best')
        await pool.query("INSERT INTO listening_activity VALUES ('member0','everyone')")
        host.emit('listening', { table, id: 'metro' })
        const both = (await guest.wait('table', (m) => m.table.people[3].listening)).table
        assert.equal(both.people[3].listeningStation.name, 'Metro FM')
        assert.equal(both.people[0].listeningStation.name, 'Best FM')
        await pool.query("UPDATE listening_activity SET audience='followers' WHERE user_id='member0'")
        host.emit('listening', { table, id: 'metro' })
        await guest.wait('table', (m) => !m.table.people[3].listeningStation)
        guest.emit('listening', { table, id: 'dead' })
        await host.wait(
          'table',
          (m) => m.table.station?.id === 'metro' && !m.table.people[1].listeningStation,
        )
        guest.emit('listening', { table, id: 'metro' })
        await host.wait('table', (m) => m.table.people[1].listening)
      }
      guest.ws.terminate()
      const held = (await host.wait('table', (m) => m.table.people[1].awayUntil)).table
      assert.equal(held.seated, 2)
      assert.equal(held.people[1].listeningStation, undefined)
      assert.ok(Math.abs(held.people[1].awayUntil - Date.now() - 30000) < 1000)
      const unauthorized = await open(undefined, true, 'invalid')
      await unauthorized.wait('left')
      const returned = await open(undefined, true, joined.resume)
      const back = (await returned.wait('table')).table
      assert.deepEqual(back.state.hands[0], joined.state.hands[0])
      assert.notEqual(back.resume, joined.resume)
      assert.equal(back.people[0].id, joined.people[0].id)
      const who = { table: room.id, id: back.people[3].id, round: back.state.round }
      returned.emit('report', { ...who, reason: 'invalid' })
      await returned.wait('error')
      for (let i = 0; i < 2; i++) {
        returned.emit('report', { ...who, reason: 'spam' })
        await returned.wait('reported')
      }
      assert.equal((await pool.query('SELECT reason FROM game_reports WHERE reporter_guest')).rows.length, 1)
      const pending = await pendingGameReports()
      assert.equal(pending.length, 1)
      assert.equal(pending[0].player, 'member0')
      assert.equal(pending[0].reporterGuest, true)
      assert.equal(await reviewGameReport(pending[0].id), true)
      assert.equal(await reviewGameReport(pending[0].id), false)
      assert.deepEqual(await pendingGameReports(), [])
      returned.emit('block', who)
      assert.equal((await returned.wait('left')).blocked, true)
      returned.emit('join', { id: room.id })
      await returned.wait('error')
      host.emit('leave', { table: room.id })
      await host.wait('left')
      // Last login had a valid country. The current profile, never a socket
      // parameter or an old session, determines eligibility for a new league hand.
      for (const country of [null, 'ZZ']) {
        await pool.query("UPDATE users SET preferences=$1::jsonb WHERE id='member0'", [
          JSON.stringify({ profileCountryCode: country }),
        ])
        host.emit('ranked', { mode: '101', country: 'GB' })
        assert.match((await host.wait('error')).error, /ülkeni/)
      }
      await pool.query("UPDATE users SET preferences=DEFAULT WHERE id='member0'")
      // Only a member of this matching group may see the public portraits.
      // Test a switch to ranked-only, a cancellation and a shared casual start.
      await pool.query("UPDATE users SET avatar='/images/one.jpg' WHERE id='member1'")
      host.emit('ranked', { mode: 'canak', casual: true, name: 'fake', until: 0 })
      const first = await host.wait('league', (m) => m.queue?.mode === 'canak')
      assert.equal(first.queue.players[0].name, 'member0')
      assert.ok(first.queue.until > first.serverNow && first.queue.until - first.serverNow <= 750)
      people[1].emit('ranked', { mode: 'canak', casual: true })
      const second = await people[1].wait('league', (m) => m.queue?.count === 2)
      assert.equal(second.queue.until, first.queue.until)
      people[2].emit('ranked', { mode: 'canak', casual: true })
      await people[2].wait('league', (m) => m.queue?.count === 3)
      people[2].emit('ranked', { mode: 'canak', casual: false })
      await people[2].wait('league', (m) => m.queue?.count === 3 && m.queue.until === null)
      const audience = await observer.wait('waiting', (m) => m.waiting.canak === 3)
      assert.equal(audience.queue, null)
      assert.doesNotMatch(JSON.stringify(audience), /member|one.jpg/)
      const trio = await host.wait('waiting', (m) => m.queue?.count === 3)
      assert.deepEqual(trio.queue.players[1], {
        name: 'member1',
        photo: -1,
        avatar: '/images/one.jpg',
        self: false,
      })
      assert.equal(trio.queue.until, first.queue.until)
      const fallback = (await host.wait('table', (m) => m.table.fromQueue)).table
      assert.equal(fallback.ranked, false)
      assert.equal(fallback.public, true)
      assert.equal(fallback.seated, 2)
      assert.equal(fallback.people.filter((p: any) => p.bot).length, 2)
      assert.equal((await people[1].wait('table', (m) => m.table.fromQueue)).table.id, fallback.id)
      await people[2].wait('waiting', (m) => m.queue?.count === 1 && m.queue.until === null)
      people[2].emit('ranked', { mode: null })
      await people[2].wait('league', (m) => m.queue === null)
      people[3].emit('match', { mode: 'canak' })
      const late = (await people[3].wait('table', (m) => m.table.id === fallback.id)).table
      assert.equal(late.ranked, false)
      assert.ok(!late.fromQueue)
      for (const q of [host, people[1], people[3]]) {
        q.emit('leave', { table: fallback.id })
        await q.wait('left')
      }
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM game_league_hands')).rows[0].n, 0)
      for (const person of people.slice(0, 3)) person.emit('ranked', { mode: '101', casual: true })
      const waitingList = await observer.wait('waiting', (m) => m.waiting['101'] === 3)
      assert.deepEqual(waitingList.waiting, { classic: 0, '101': 3, canak: 0 })
      host.emit('match', { mode: '101' })
      await host.wait('error', (m) => m.error.includes('lig sırasından'))
      people[3].emit('ranked', { mode: '101' })
      const start = await Promise.all(
        people.map(async (p) => (await p.wait('table', (m) => m.table.ranked)).table),
      )
      await observer.wait('waiting', (m) => m.waiting['101'] === 0)
      const table = start[0].id
      for (const initial of start) {
        assert.equal(initial.id, table)
        assert.equal(initial.seated, 4)
        assert(
          initial.state.hands
            .slice(1)
            .flat()
            .every((t: unknown) => t === null),
        )
        assert(initial.state.stock.every((t: unknown) => t === null))
      }
      // Leaving the lobby screen after the fourth player joins must not be
      // mistaken for an illegal move, regardless of whose turn it is.
      for (const person of people) person.emit('ranked', { mode: null, table, rev: 0 })
      const waiting = start.findIndex((state) => state.state.turn !== 0)
      people[waiting].emit('discard', { table, rev: 0, tile: start[waiting].state.hands[0][0] })
      assert.equal((await people[waiting].wait('error')).error, 'Sıranı bekle.')
      let states = start
      for (let rev = 0; rev < 85; rev++) {
        const player = states.findIndex((v) => v.state.turn === 0)
        const g = states[player].state
        if (g.winner !== null) break
        people[player].emit(g.drawn ? 'discard' : 'draw', { table, rev, tile: g.hands[0][0] })
        states = await Promise.all(
          people.map(async (p) => (await p.wait('table', (m) => m.table.rev === rev + 1)).table),
        )
      }
      assert.ok(states.every((s) => s.state.winner === -1 && s.award === 0))
      assert.equal(
        (await pool.query('SELECT count(*) AS n FROM game_league_totals WHERE games=1')).rows[0].n,
        '4',
      )
      const refreshed = (
        await observer.wait('league', (m) => m.league.people.some((v: any) => v.stats['101']))
      ).league
      assert.equal(refreshed.people.filter((v: any) => v.stats['101']?.games === 1).length, 4)
      assert.ok(refreshed.people.every((v: any) => !v.sample && !v.stats.classic && !v.stats.canak))
      // Simulate an existing season started without a country. The authenticated
      // preference, not the socket payload, fills that gap exactly once.
      await pool.query(`UPDATE game_league_totals SET country=NULL,points=24 WHERE user_id='member0';
        UPDATE users SET preferences='{"profileCountryCode":"TR","profileGender":"female"}' WHERE id='member0'`)
      host.emit('graph', { country: 'GB' })
      const profile = (m: any) => m.league.people.find((p: any) => p.id === m.league.me)
      const filled = await host.wait('league', (m) => profile(m)?.country === 'TR')
      assert.equal(profile(filled).stats['101'].country, 'TR')
      assert.equal(profile(filled).stats['101'].points, 24)
      assert.ok(!JSON.stringify(filled).includes('profileGender'))
      await pool.query(`UPDATE users SET preferences='{"profileCountryCode":"DE"}' WHERE id='member0'`)
      host.emit('graph')
      const moved = await host.wait('league', (m) => profile(m)?.country === 'DE')
      assert.equal(profile(moved).stats['101'].country, 'TR')
      const counts = (await gameTotals()).games.find((r) => r.mode === '101')
      assert.equal(counts.starts, 1)
      assert.equal(counts.completed, 1)
      assert.equal(counts.playing, 0)
      const again = { table, rev: states[0].rev }
      people[1].emit('again', again)
      assert.equal((await people[1].wait('table', (m) => m.table.voted)).table.votes, 1)
      for (const player of people) player.emit('again', again)
      const rematch = (await host.wait('table', (m) => m.table.state.round === 2)).table
      assert.equal(rematch.ranked, false)
      assert.equal(rematch.state.seriesHand, 2)
      assert.equal(rematch.votes, 0)
      host.emit('block', { table, round: 2, id: rematch.people[1].id })
      assert.equal((await host.wait('left')).blocked, true)
      assert.equal((await pool.query("SELECT * FROM direct_chat_blocks WHERE user_id='member0'")).rowCount, 1)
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
