import { acquireGameWriter } from './ownership'
import { switchScore, completeHand, beginHand, standings, type TableHistory } from './tableResults'
import { removed, locked, voiceSafety, voiceVote } from './voiceVote'
import { subscriptionAccess } from '@workspace/db-shared/subscription-access'
import { clearChat, tableChat } from './tableChat'
import type { ChatEvent } from './chatTypes'
import { gameSessionReader } from './webSession'
import {
  contacts,
  expireOffer,
  inviteDuration,
  newOffer,
  pushOffer,
  storeOffer,
  type Offer,
} from './friendInvites'
import { leagueParticipants, leagueQueue, leagueWinPoints, soloOkeyWin } from './leagueQueue'
import { dealCards, cardView, playCards, type CardHand } from './frekans'
import { seatIce, relaySignal, voiceLoad } from './voice'
import { checkpoints, seatKey } from './checkpoints'
import { randomUUID, randomInt } from 'node:crypto'
import { WebSocketServer, type WebSocket } from 'ws'
import { findActiveAuthToken } from '../data/auth-token-store'
import { pgFindUserById } from '../data/postgres-user-store'
import { directBlockedPeers, setDirectBlock } from '../data/direct-chat-safety'
import { getPostgresPool } from '../postgres-runtime'
import {
  type Game,
  type Mode,
  deal,
  completeSet,
  discard,
  attach,
  exchangeJoker,
  declare,
  returnSide,
  collect101,
  takeTile,
  autoTurn,
  expireTurn,
} from './okey'
import {
  type Profile,
  completeLeagueCountry,
  rankings,
  relations,
  seasonKey,
  settleHand,
  tableActivity,
} from './standings'

type Station = { id: string; name: string }
type Peer = {
  ws: Pick<WebSocket, 'readyState' | 'bufferedAmount' | 'send' | 'terminate' | 'ping' | 'close'>
  savedKey?: string
  lateSeat?: { table: string; round: number; seat: number }
  ready?: boolean
  mic?: boolean
  id: string
  user: Profile
  token?: string | (() => Promise<string>)
  blocked: Set<string>
  follows: string[]
  fans: string[]
  room?: Room
  webGames?: boolean
  watching?: Room
  chatTimes?: number[]
  fromQueue?: boolean
  listening?: Station
  lastListen?: number
  lastReaction?: number
  lastInvite?: number
  lastSearch?: number
  prepared?: boolean
  contacts?: Map<string, string>
  compactOkey?: boolean
  discovery?: boolean
  lastLobby?: number
  lastWaiting?: string
  seatedFriends?: string
  resume?: string
  sessionBlocks: Set<string>
  expiry?: NodeJS.Timeout
  awayUntil?: number
  alive: boolean
}
type Room = {
  id: string
  hand: string
  host: Peer
  seats: (Peer | null)[]
  game: Game | CardHand
  rev: number
  station: Station | null
  public: boolean
  ranked: boolean
  invitations: Set<Peer>
  viewers: Set<Peer>
  allowListeners?: boolean
  chatQueue?: Promise<void>
  // Defined only between creating a friends table and dealing its first hand.
  offers?: Offer[]
  // A started private table can still have bot seats reserved for invitees.
  lateOffers?: Offer[]
  botsAfter?: number
  awards?: number[]
  timer?: NodeJS.Timeout
  until: number | null
  clock?: string
  active: boolean
  settling: boolean
  acted: Set<string>
  votes?: Set<Peer>
  history?: TableHistory
  rematchUntil?: number
  rematchTimer?: NodeJS.Timeout
  unscored?: boolean
  quickLeague?: boolean
}
const regionNames = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
const online = (room: Room) => room.seats.filter((p): p is Peer => p !== null)
const send = (p: Peer, data: unknown) => {
  if (p.ws.readyState === 1) {
    if (p.ws.bufferedAmount > 1048576) return p.ws.terminate()
    p.ws.send(JSON.stringify(data))
  }
}
const fail = (p: Peer, error: string) => send(p, { type: 'error', error })
const blocked = (a: Peer, b: Peer) =>
  (a !== b && a.user.id === b.user.id) ||
  a.sessionBlocks.has(b.id) ||
  b.sessionBlocks.has(a.id) ||
  a.blocked.has(b.user.id) ||
  b.blocked.has(a.user.id)
const friend = (p: Peer, q: Peer) =>
  !p.user.guest &&
  !q.user.guest &&
  p !== q &&
  !blocked(p, q) &&
  (p.follows.includes(q.user.id) || p.fans.includes(q.user.id))
const validMode = (mode: unknown): mode is Mode => mode === 'classic' || mode === '101' || mode === 'canak'
const secureShuffle = () => randomInt(0x100000000) / 0x100000000

async function identity(token: Peer['token']) {
  if (token === undefined)
    return {
      user: {
        id: randomUUID(),
        name: 'Misafir',
        photo: -1,
        guest: true,
        country: null,
        followers: 0,
        stats: {},
      } as Profile,
      blocked: new Set<string>(),
      follows: [] as string[],
      fans: [] as string[],
    }
  if (typeof token !== 'function' && (!token || typeof token !== 'string' || token.length > 4096))
    throw Error('Authentication required')
  const session =
    typeof token === 'function' ? { userId: await token() } : await findActiveAuthToken(token, false)
  if (!session) throw Error('Authentication required')
  const record = await pgFindUserById(session.userId)
  if (!record || record.status !== 'active' || record.isActive === false) throw Error('Inactive account')
  const id = String(record.id)
  const [blocked, graph] = await Promise.all([directBlockedPeers(id), relations(id)])
  const hidden = !record.isPublicProfile
  const country = record.preferences?.profileCountryCode
  const subscription = record.subscription
  const user: Profile = {
    id,
    premium:
      !!subscription &&
      ['premium_monthly', 'premium_quarterly', 'premium_yearly', 'premium_lifetime'].includes(
        subscription.plan,
      ) &&
      subscriptionAccess(subscription).active,
    name: hidden ? 'Oyuncu' : record.username || 'Oyuncu',
    photo: -1,
    private: hidden,
    avatar: hidden ? undefined : record.avatar,
    country:
      typeof country === 'string' && /^[A-Z]{2}$/.test(country) && country !== 'ZZ' && regionNames.of(country)
        ? country
        : null,
    followers: hidden ? 0 : graph.fans.length,
    stats: {},
  }
  return { user, blocked, ...graph }
}
async function station(value: unknown, listener?: string) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    value.id.length > 96
  )
    return null
  const found = await getPostgresPool().query(
    `SELECT id,name FROM stations WHERE id=$1 AND last_check_ok AND redirect_to_slug IS NULL` +
      (listener
        ? ` AND EXISTS (
        SELECT 1 FROM listening_activity a JOIN users u ON u.id=a.user_id
        WHERE a.user_id=$2 AND a.audience='everyone' AND u.is_public_profile AND u.status='active'
      )`
        : ''),
    listener ? [value.id, listener] : [value.id],
  )
  return (found.rows[0] as Station | undefined) ?? null
}
// Keep the legacy flag specific to the recommendation. Older clients
// would otherwise display the host's station for someone hearing another one.
function listeningAtSeat(q: Peer, room: Room) {
  const active = !q.user.private && !q.awayUntil && Date.now() - (q.lastListen ?? 0) < 34000
  const listeningStation = active ? q.listening : undefined
  return { listeningStation, listening: !!listeningStation && listeningStation.id === room.station?.id }
}
const participants = (r: Room) => [...online(r), ...r.viewers]
const maxViewers = 8
function canWatch(p: Peer, r: Room) {
  return (
    !removed(r, p.user.id) &&
    r.public &&
    !r.ranked &&
    !r.offers &&
    r.active &&
    r.game.winner === null &&
    r.viewers.size < maxViewers &&
    online(r).some((q) => !q.awayUntil) &&
    participants(r).every((q) => !blocked(p, q))
  )
}
// Only prepare relay access for a live conversation with a member.
function canUseVoice(r: Room, p: Peer) {
  if (r.offers || p.awayUntil || p.ws.readyState !== 1 || locked(r, p.id)) return false
  if (p.room !== r && !(p.watching === r && r.allowListeners)) return false
  const active = online(r).filter((q) => !q.awayUntil && q.ws.readyState === 1)
  return (
    active.some((q) => !q.user.guest) &&
    (active.length >= 2 || !!r.allowListeners || !!(p.webGames && r.viewers.size))
  )
}
function tableIce(r: Room, p: Peer) {
  if (!canUseVoice(r, p)) return
  return seatIce(
    p,
    () => publish(r),
    Date.now(),
    () => canUseVoice(r, p),
  )
}
function soundRoster(r: Room) {
  return r.allowListeners
    ? [...r.viewers].filter((v) => v.ready).map((v) => ({ id: v.id, guest: true, ready: true }))
    : []
}
// Build spectators' data from an allow-list. A rotated player hand or the
// Frekans player view can contain concealed tiles, radar results and deck data.
function publishWatch(r: Room) {
  if (!r.viewers.size) return
  const g = r.game
  const board =
    g.mode === 'frekans'
      ? { lanes: g.raw.lanes }
      : {
          indicator: g.indicator,
          wild: g.wild,
          stock: g.stock.length,
          discards: g.discards.map((p) => p.at(-1)),
          pile: g.pile.map((m) => m.tiles),
        }
  const people = r.seats.map((q, i) => ({
    id: q?.id,
    name: q?.user.name ?? 'Bot ' + i,
    avatar: q?.user.avatar,
    photo: q ? -1 : i,
    bot: !q,
    premium: !!q?.user.premium,
    mic: !!q?.mic,
    ready: !!q?.ready,
    guest: !!q?.user.guest,
    awayUntil: q?.awayUntil,
    count: g.mode === 'frekans' ? g.raw.hands[i].length : g.hands[i].length,
  }))
  for (const viewer of r.viewers)
    send(viewer, {
      type: 'watching',
      watch: {
        id: r.id,
        self: viewer.id,
        premium: !!viewer.user.premium,
        canSit: r.seats.includes(null) && g.winner === null && online(r).every((q) => !q.awayUntil),
        mode: g.mode,
        round: g.round,
        turn: g.turn,
        winner: g.winner,
        scores: g.scores,
        people,
        board,
        viewers: r.viewers.size,
        until: r.until,
        allowListeners: !!r.allowListeners,
        ice: r.allowListeners ? tableIce(r, viewer) : undefined,
        ready: !!viewer.ready,
      },
      serverNow: Date.now(),
    })
}
// Ranked controls seat locking and moderation. A scoring hand can also be
// public or invite-only, so keep its eligibility independent of that flag.
function scoringSeats(r: Room) {
  if (r.unscored || r.offers || (r.game.mode !== 'frekans' && r.game.redeal)) return null
  const members = leagueParticipants(
    r.seats.map((q) => q?.user ?? null),
    r.acted,
  )
  return leagueWinPoints(r.game.mode, members.filter(Boolean).length, r.seats.filter(Boolean).length)
    ? members
    : null
}
function publish(r: Room) {
  // Hold presence updates until scoring has committed and checkRematch publishes.
  if (r.settling) return
  publishWatch(r)
  const g = r.game
  const scoring = scoringSeats(r)
  const totals = standings(r)
  for (const p of online(r)) {
    const own = r.seats.indexOf(p)
    const rotate = <T>(a: T[]) => a.slice(own).concat(a.slice(0, own))
    const rel = (n: number) => (n + 4 - own) % 4
    const state = r.offers
      ? { mode: g.mode, round: g.round, winner: g.mode === 'frekans' ? -1 : null }
      : g.mode === 'frekans'
        ? cardView(g, own)
        : {
            ...g,
            beforeMelds: undefined,
            canCollect101: own === g.turn && !!g.beforeMelds,
            turn: rel(g.turn),
            starter: g.starter === undefined ? undefined : rel(g.starter),
            winner: g.winner === null || g.winner < 0 ? g.winner : rel(g.winner),
            // Opt-in wire format. Do not serialize a null for every hidden tile.
            stock: p.compactOkey ? g.stock.length : Array(g.stock.length).fill(null),
            hands: rotate(g.hands.map((hand, i) =>
              own === i ? hand : p.compactOkey ? hand.length : Array(hand.length).fill(null))),
            last: own === g.turn ? g.last : null,
            opened: rotate(g.opened),
            laid: rotate(g.laid),
            openedAt: rotate(g.openedAt),
            discards: rotate(g.discards),
            scores: rotate(g.scores),
            penalties: rotate(g.penalties),
          }
    send(p, {
      type: g.mode === 'frekans' ? 'cards' : 'table',
      table: {
        id: r.id,
        rev: r.rev,
        resume: (p.resume ??= randomUUID()),
        votes: r.votes?.size ?? 0,
        voted: !!r.votes?.has(p),
        rematchUntil: r.rematchUntil,
        totals: totals && { hands: r.history!.hands, seats: rotate(totals) },
        ...voiceSafety(r, p.id),
        host: r.host === p,
        ranked: r.ranked,
        scoring: !!scoring?.[own],
        fromQueue: p.fromQueue,
        public: r.public,
        award: !p.user.private && !p.user.guest && r.acted.has(p.user.id) ? r.awards?.[own] : undefined,
        station: r.station,
        seated: online(r).length,
        ice: tableIce(r, p),
        viewers: r.viewers.size,
        ...(p.webGames ? { allowListeners: !!r.allowListeners, listeners: soundRoster(r) } : {}),
        until: r.until,
        serverNow: Date.now(),
        canWait: true,
        waiting: !!r.offers,
        botsAfter: r.offers ? r.botsAfter : undefined,
        pending: r.offers?.map(({ id, name, avatar, expiresAt, seat, member }) => {
          const slot = seat == null ? undefined : rel(seat)
          if (r.host !== p) return { name: '', photo: -1, slot }
          const ref = [...(p.contacts ?? [])].find(([, account]) => account === member)?.[0]
          return { id, name, avatar, expiresAt, photo: -1, slot, ref }
        }),
        invited: r.host === p ? [...r.invitations].map((x) => x.id) : [],
        state,
        people: rotate(
          r.seats.map((q, i) =>
            q
              ? {
                  id: q.id,
                  profileId: q.user.private ? q.id : q.user.id,
                  name: q.user.name,
                  photo: -1,
                  avatar: q.user.avatar,
                  guest: q.user.guest,
                  premium: !!q.user.premium,
                  awayUntil: q.awayUntil,
                  owner: r.host === q,
                  prepared: q === r.host || !!q.prepared,
                  rematchReady: r.votes?.has(q),
                  ready: !!q.ready,
                  mic: !!q.mic,
                  ...listeningAtSeat(q, r),
                }
              : r.offers
                ? { name: '', photo: -1 }
                : { name: 'Bot ' + i, photo: i, bot: true },
          ),
        ),
      },
    })
  }
}

// One stateful game service per game origin. Only this process holds live hands.
// Season results and activity are durable, and never reconstructed from client claims.
export function gameSockets(
  queueWaitMs?: number,
  notify: typeof pushOffer = pushOffer,
  shuffle = secureShuffle,
  rematchMs = 12_000,
) {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 16384 })
  const away = new Map<string, Peer>()
  // A socket may drop while the results screen is open. An expired seat is
  // only an invitation to rejoin, never an entitlement to a live rack.
  const returns = new Map<string, { seat: NonNullable<Peer['lateSeat']>; user: string; guest?: boolean }>()
  // One group per 100ms, same 25s revalidation interval. Keep the heartbeat
  // separate so a slow database check cannot make a live socket miss a ping.
  const groups = 250
  const refreshSlot = new WeakMap<Peer, number>()
  const checking = new WeakSet<Peer['ws']>()
  let nextGroup = 0,
    currentGroup = 0
  const finishes = { sent: 0, over250ms: 0, over1s: 0, maxMs: 0, repeats: 0 }
  const finishing = new WeakMap<Room, { received: number; hand: string }>()
  const peers = new Set<Peer>(),
    rooms = new Map<string, Room>()
  const matchmaking = leagueQueue<Peer, Mode>({
    waitMs: queueWaitMs,
    eligible: (p) =>
      peers.has(p) &&
      p.ws.readyState === 1 &&
      !p.room &&
      !p.watching &&
      !p.user.private &&
      !p.user.guest &&
      !!p.user.country,
    blocked,
    portrait: ({ user }) => ({ name: user.name, avatar: user.avatar, photo: user.photo }),
    start(players, mode, ranked, unscored) {
      // Connection order must not decide who receives the opening tile.
      for (let i = players.length - 1; i > 0; i--) {
        const j = randomInt(i + 1)
        ;[players[i], players[j]] = [players[j], players[i]]
      }
      for (const player of players) player.fromQueue = true
      start(players, mode, ranked ? 'ranked' : 'public', null, unscored)
    },
  })
  const journal = checkpoints()
  const activity = tableActivity()
  const settlements = new Set<Promise<void>>()
  const broadcasts = new Set<Promise<void>>()
  let restored: Promise<void> | undefined
  let releaseWriter: (() => void) | undefined
  let closed = false
  async function restoreOnce() {
    if (process.env.RAILWAY_DEPLOYMENT_ID && !releaseWriter) {
      releaseWriter = await acquireGameWriter(() => {
        // Fail closed on loss of the dedicated session. Railway restarts the
        // process and the last durable hands can be resumed by their owners.
        console.error('Game writer lost its database session')
        process.exit(1)
      })
    }
    if (!closed) await recover()
  }
  function save(r: Room) {
    if (!rooms.has(r.id)) return journal.save(r.id)
    return journal.save(r.id, {
      id: r.id,
      hand: r.hand,
      game: r.game,
      rev: r.rev,
      host: r.seats.indexOf(r.host),
      offers: r.offers,
      lateOffers: r.lateOffers,
      botsAfter: r.botsAfter,
      active: r.active,
      public: r.public,
      ranked: r.ranked,
      station: r.station,
      until: r.until,
      clock: r.clock,
      history: r.history,
      readySeats: r.votes && [...r.votes].map((q) => r.seats.indexOf(q)),
      rematchUntil: r.rematchUntil,
      awards: r.awards,
      unscored: r.unscored,
      quickLeague: r.quickLeague,
      acted: [...r.acted],
      seats: r.seats.map((q) =>
        q
          ? {
              id: q.id,
              key: q.savedKey ?? seatKey((q.resume ??= randomUUID())),
              account: q.user.id,
              guest: q.user.guest,
              private: q.user.private,
              country: q.user.country,
              until: q.awayUntil,
              blocks: [...q.sessionBlocks],
            }
          : null,
      ),
    })
  }
  const publishing = new WeakMap<Room, symbol>()
  function sync(r: Room) {
    const rev = r.rev
    const commit = save(r)
    const version = Symbol()
    publishing.set(r, version)
    void commit.then(() => {
      if (r.settling || !rooms.has(r.id) || rev !== r.rev || publishing.get(r) !== version) return
      publish(r)
      const start = finishing.get(r)
      if (!start) return
      finishing.delete(r)
      if (start.hand !== r.hand || r.game.winner === null) return
      const ms = performance.now() - start.received
      finishes.sent++
      if (ms > 250) finishes.over250ms++
      if (ms > 1000) finishes.over1s++
      finishes.maxMs = Math.max(finishes.maxMs, Math.ceil(ms))
    })
  }
  async function recover() {
    void clearChat().catch(() => console.warn('Game chat cleanup unavailable'))
    for (const { payload: x, expires_at } of await journal.restore()) {
      if (rooms.has(x.id)) continue
      if (x.game.mode !== 'frekans' && !completeSet(x.game)) {
        console.error('Ignoring invalid Okey checkpoint', x.id)
        continue
      }
      const now = Date.now(),
        until = Math.min(now + 30000, expires_at.getTime())
      const seats = x.seats.map((s): Peer | null =>
        s
          ? {
              id: s.id,
              user: {
                id: s.account,
                name: 'Oyuncu',
                guest: s.guest,
                private: s.private,
                country: s.country,
                photo: -1,
                followers: 0,
                stats: {},
              },
              ws: { readyState: 3, bufferedAmount: 0, send() {}, terminate() {}, ping() {}, close() {} },
              alive: false,
              blocked: new Set(),
              sessionBlocks: new Set(s.blocks),
              follows: [],
              fans: [],
              savedKey: s.key,
              awayUntil: Math.min(s.until ?? until, until),
            }
          : null,
      )
      const host = seats[x.host]
      if (!host) continue
      // JSON round-trips break the shared score array on the card table.
      if (x.game.mode === 'frekans') x.game.scores = x.game.raw.scores
      const r: Room = {
        ...x,
        seats,
        host,
        viewers: new Set(),
        invitations: new Set(),
        settling: false,
        acted: new Set(x.acted),
        votes: new Set(seats.filter((q, i): q is Peer => !!q && !!x.readySeats?.includes(i))),
        rematchUntil: undefined,
      }
      rooms.set(r.id, r)
      for (const q of online(r)) {
        q.room = r
        away.set(q.savedKey!, q)
        q.expiry = setTimeout(() => leave(q), Math.max(0, q.awayUntil! - now))
      }
      // Restored seats must authenticate before their private hand can be sent.
      // Keep the remaining turn deadline. Never start multiple bot timers.
    }
  }

  let scores = new Map<string, Profile>(),
    season = '',
    loading: Promise<void> | undefined
  async function refresh() {
    if (loading) return loading
    const month = seasonKey()
    loading = rankings(month)
      .then((rows) => {
        scores = rows
        season = month
      })
      .finally(() => {
        loading = undefined
      })
    return loading
  }
  async function syncLeagueCountry(user: Profile) {
    const totals = scores.get(user.id)?.stats
    if (
      totals &&
      Object.values(totals).some((t) => t.country === null) &&
      (await completeLeagueCountry(user))
    ) {
      await refresh()
      for (const other of peers) if (other.user.id !== user.id) leaders(other)
    }
  }
  // Only counts of compatible seats are public, never the identities in the queue.
  function waitingFor(p: Peer, candidates: Iterable<Peer> = peers) {
    const waiting = { classic: 0, '101': 0, canak: 0 }
    for (const q of candidates) {
      const mode = matchmaking.mode(q)
      if (mode && !blocked(p, q)) waiting[mode] = Math.min(3, waiting[mode] + 1)
    }
    return waiting
  }
  // Coalesce league broadcasts from hands settled together, while preserving
  // per-viewer blocking and country filtering at the point of delivery.
  let announcement: Promise<void> | undefined
  function announceResults() {
    return (announcement ??= new Promise<void>((resolve) => setTimeout(resolve, 50)).then(async () => {
      announcement = undefined
      if (loading) await loading
      await refresh()
      for (const q of peers) leaders(q)
    }))
  }
  // The audio flags take effect immediately for signaling. Publish the last
  // microphone state once when several seats connect in the same tick.
  const audioUpdates = new Set<Room>()
  function announceAudio(r: Room) {
    if (audioUpdates.has(r)) return
    audioUpdates.add(r)
    setImmediate(() => {
      audioUpdates.delete(r)
      if (rooms.get(r.id) === r) publish(r)
    })
  }
  // Four match requests can fill a room in one tick. Send each player the
  // final roster once, before the batched checkpoint publishes the table.
  const seating = new Set<Room>()
  function seatLeaders(r: Room) {
    if (seating.has(r)) return
    seating.add(r)
    setImmediate(() => {
      seating.delete(r)
      if (rooms.get(r.id) === r) for (const q of online(r)) leaders(q)
    })
  }
  function leaders(p: Peer) {
    if (p.discovery && !p.room && !matchmaking.has(p)) return
    const people = new Map<string, Profile>()
    for (const [id, v] of scores) if (!p.blocked.has(id)) people.set(id, v)
    for (const q of p.room ? online(p.room) : [p]) {
      const id = q.user.private ? q.id : q.user.id
      // Only the owner sees their current profile country for modes not yet played.
      // Other participants see only the countries recorded with ranked scores.
      const scored = people.get(id)
      if (!scored) people.set(id, { ...q.user, id, country: p === q ? q.user.country : null })
      else if (p === q) people.set(id, { ...scored, country: q.user.country })
    }
    const waiting = waitingFor(p)
    const queue = matchmaking.view(p)
    p.lastWaiting = JSON.stringify({ waiting, queue })
    send(p, {
      type: 'league',
      league: {
        month: season,
        mixedLeague: true,
        soloOkeyWin,
        openLeague: true,
        cardLeague: true,
        waiting,
        me: p.user.private ? p.id : p.user.id,
        people: [...people.values()],
        follows: p.follows,
        fans: p.fans,
      },
      queue,
      serverNow: Date.now(),
    })
  }
  const cooldown = new Map<string, number>()
  const sent = new Map<string, number[]>()
  function offerFor(p: Peer, r: Room) {
    return (r.offers ?? r.lateOffers)?.find((x) => x.member === p.user.id && x.expiresAt > Date.now())
  }
  function removeOffer(r: Room, offer: Offer) {
    const list = r.offers ?? r.lateOffers
    if (!list?.includes(offer)) return
    list.splice(list.indexOf(offer), 1)
    expireOffer(offer)
    if (r.offers) {
      if (!r.offers.length) r.botsAfter = undefined
      r.rev++
    }
    changed()
  }
  function updateWaiting(r: Room) {
    r.rev++
    sync(r)
    changed()
  }
  const members = (r: Room) => online(r).map((q) => q.user.id)
  // Discovery, standings and invitations may be open on several devices.
  // Reserve the account only at the point it actually takes part in a game.
  const participating = (q: Peer) => !!(q.room || q.watching || matchmaking.has(q))
  function busy(id: string, except?: Peer) {
    for (const q of peers) if (q !== except && q.user.id === id && participating(q)) return true
    for (const q of away.values()) if (q !== except && q.user.id === id) return true
    return false
  }
  function canEnter(p: Peer) {
    if (!busy(p.user.id, p)) return true
    fail(p, 'Başka bir cihazda oyundasın. Önce oradaki masadan veya lig sırasından ayrıl.')
    return false
  }
  async function waitingCommand(p: Peer, r: Room, m: Record<string, unknown>) {
    if (!r.offers) return
    if (m.type === 'prepare' && p !== r.host) {
      p.prepared = m.ready === true
      return updateWaiting(r)
    }
    if (p !== r.host || p.user.guest) return fail(p, 'Masa sahibini bekle.')
    if (m.type === 'startHand') {
      const seats = online(r)
      if (
        r.rev !== m.rev ||
        (r.offers.length
          ? r.game.mode === 'frekans' || !r.botsAfter || Date.now() < r.botsAfter
          : seats.length < 2) ||
        m.bots !== 4 - seats.length ||
        seats.some((q) => q.awayUntil || q.ws.readyState !== 1 || (q !== p && !q.prepared))
      )
        return fail(p, 'Bekleme süresinin dolmasını ve masadakilerin hazır olmasını bekle.')
      r.lateOffers = r.offers.length ? r.offers : undefined
      r.offers = undefined
      r.botsAfter = undefined
      for (const q of seats) {
        q.prepared = false
        q.contacts = undefined
      }
      r.game = r.game.mode === 'frekans' ? dealCards() : deal(r.game.mode, undefined, shuffle)
      r.active = true
      r.rev++
      track(r, 'playing')
      advance(r)
      changed()
      return
    }
    if (m.type === 'cancelInvite') {
      const offer = r.offers.find((x) => x.id === m.id)
      if (offer) removeOffer(r, offer)
      return sync(r)
    }
    if (m.type === 'inviteFriends') {
      const query = typeof m.query === 'string' ? m.query.trim().slice(0, 60) : ''
      if (Date.now() - (p.lastSearch ?? 0) < 100) return
      p.lastSearch = Date.now()
      const friends = await contacts(p.user.id, members(r), query)
      if (p.room !== r || !r.offers || r.host !== p) return
      const refs = new Map<string, string>()
      const previous = new Map([...(p.contacts ?? [])].map(([key, id]) => [id, key]))
      const rows = friends.map((f) => {
        const id = previous.get(f.id) ?? randomUUID()
        refs.set(id, f.id)
        return {
          id,
          name: f.name || 'Oyuncu',
          photo: -1,
          avatar: f.avatar,
          busy: busy(f.id),
          pending: r.offers?.some((o) => o.member === f.id),
        }
      })
      p.contacts = refs
      return send(p, { type: 'inviteFriends', table: r.id, query, friends: rows })
    }
    if (m.type !== 'invite' || typeof m.id !== 'string') return fail(p, 'Arkadaşların bekleniyor.')
    const member = p.contacts?.get(m.id) ?? [...peers].find((q) => q.id === m.id && friend(p, q))?.user.id
    if (!member || member === p.user.id) return fail(p, 'Davet gönderilemedi.')
    const key = JSON.stringify([p.user.id, member])
    const recent = (sent.get(p.user.id) ?? []).filter((ts) => Date.now() - ts < 60_000)
    if (recent.length >= 12) return fail(p, 'Tekrar davet etmek için biraz bekle.')
    if ((cooldown.get(key) ?? 0) > Date.now()) return fail(p, 'Tekrar davet etmek için biraz bekle.')
    const [target] = await contacts(p.user.id, members(r), '', member)
    if (
      !target ||
      p.room !== r ||
      !r.offers ||
      r.host !== p ||
      busy(member) ||
      members(r).includes(member) ||
      r.offers.some((o) => o.member === member) ||
      online(r).length + r.offers.length >= 4
    )
      return fail(p, 'Davet gönderilemedi.')
    const offer = newOffer(target)
    const payload = await storeOffer(offer, p.user, r.id, r.game.mode)
    if (p.room !== r || !r.offers || r.host !== p || busy(member) || !peers.has(p)) {
      expireOffer(offer)
      return fail(p, 'Davet gönderilemedi.')
    }
    sent.set(p.user.id, [...recent, Date.now()])
    cooldown.set(key, Date.now() + 30_000)
    offer.seat = r.seats.findIndex((q, i) => !q && !r.offers!.some((o) => o.seat === i))
    if (offer.seat < 0) {
      expireOffer(offer)
      return fail(p, 'Masada boş koltuk kalmadı.')
    }
    if (r.game.mode !== 'frekans') r.botsAfter ??= offer.expiresAt - inviteDuration + 15_000
    r.offers.push(offer)
    updateWaiting(r)
    void notify(member, payload).catch(() => console.warn('Game invite push unavailable'))
  }
  function returningSeat(p: Peer, r: Room) {
    const late = p.lateSeat
    return late?.table === r.id && late.round === r.game.round ? late.seat : undefined
  }
  function canJoin(p: Peer, r: Room) {
    return (
      !removed(r, p.user.id) &&
      (!r.ranked || (r.quickLeague && !p.user.guest && !p.user.private && !!p.user.country)) &&
      r.game.winner === null &&
      r.seats.some(
        (q, i) => !q && !(r.offers ?? r.lateOffers)?.some((o) => o.seat === i && o.member !== p.user.id),
      ) &&
      (r.public ||
        (r.ranked && r.quickLeague) ||
        r.invitations.has(p) ||
        returningSeat(p, r) !== undefined ||
        !!offerFor(p, r)) &&
      online(r).every(
        (q) =>
          !blocked(p, q) &&
          ((!q.savedKey && !q.awayUntil && q.ws.readyState === 1) ||
            (!!r.offers && !!q.awayUntil && q.awayUntil > Date.now())),
      )
    )
  }
  function stopWatching(p: Peer, notify = true) {
    const r = p.watching
    if (!r) return
    p.ready = p.mic = false
    p.watching = undefined
    r.viewers.delete(p)
    send(p, { type: 'left' })
    if (notify) {
      publish(r)
      changed()
    }
  }
  function closeAudience(r: Room) {
    r.allowListeners = false
    for (const v of r.viewers) v.ready = false
  }
  function checkBlocks(r: Room) {
    const count = r.viewers.size
    for (const v of r.viewers)
      if (participants(r).some((q) => q !== v && blocked(v, q))) stopWatching(v, false)
    if (count !== r.viewers.size) {
      publish(r)
      changed()
    }
  }
  function chat(p: Peer, r: Room, m: Record<string, unknown>) {
    const socket = p.ws
    const reply = (event: ChatEvent) => send(p, { type: 'tableChat', table: r.id, event })
    const now = Date.now()
    const times = (p.chatTimes ?? []).filter((t) => now - t < 5000)
    if (times.length >= 10) return reply({ action: 'error', error: 'Biraz bekleyip tekrar dene.' })
    p.chatTimes = [...times, now]
    const audience = participants(r)
      .filter((q) => !blocked(p, q))
      .map((q) => q.id)
    // Only chat operations share this queue. Writing a message never consumes
    // the turn, changes the revision, or holds up a subsequent discard.
    r.chatQueue = (r.chatQueue ?? Promise.resolve())
      .then(async () => {
        if (socket !== p.ws || !participants(r).includes(p)) return
        await tableChat(
          r.id,
          {
            id: p.id,
            name: p.user.name,
            guest: p.user.guest,
            premium: p.user.premium,
            spectator: p.watching === r,
          },
          audience,
          m,
          (event, to) => {
            for (const q of participants(r)) {
              if (!q.webGames || (to ? !to.includes(q.id) : p !== q) || blocked(p, q)) continue
              send(q, { type: 'tableChat', table: r.id, event })
            }
          },
        )
      })
      .catch(() => {
        if (participants(r).includes(p))
          reply({ action: 'error', error: 'Sohbete ulaşılamadı. Tekrar dene.' })
      })
  }
  function sit(p: Peer, table: Room) {
    const offer = offerFor(p, table)
    const returning = returningSeat(p, table)
    const seat =
      offer?.seat ??
      (returning !== undefined &&
      !table.seats[returning] &&
      !table.lateOffers?.some((o) => o.seat === returning)
        ? returning
        : undefined) ??
      table.seats.findIndex((q, i) => !q && !(table.offers ?? table.lateOffers)?.some((o) => o.seat === i))
    if (seat < 0 || table.seats[seat] !== null) return fail(p, 'Bu koltuk artık boş değil.')
    if (offer) removeOffer(table, offer)
    table.invitations.delete(p)
    p.prepared = false
    p.lateSeat = undefined
    table.seats[seat] = p
    if (table.game.mode !== 'frekans') switchScore(table, seat)
    else table.game.scores[seat] = 0
    if (table.host.user.guest && !p.user.guest) {
      table.host = p
      closeAudience(table)
    }
    p.room = table
    checkBlocks(table)
    if (table.offers) return updateWaiting(table)
    table.active = true
    seatLeaders(table)
    track(table, 'playing')
    // Cancel the old bot timer and retain the hand, turn and other human deadlines.
    advance(table)
    changed()
  }
  function lobby(p: Peer, broadcastOnly = false) {
    const contacts = new Map<string, Peer>()
    if (!p.discovery && !p.user.guest && (p.follows.length || p.fans.length)) {
      for (const q of peers) {
        if (friend(p, q) && (!contacts.has(q.user.id) || participating(q))) contacts.set(q.user.id, q)
      }
    }
    const friends = [...contacts.values()].map((q) => ({
      id: q.id,
      name: q.user.name,
      photo: -1,
      avatar: q.user.avatar,
      busy: participating(q),
    }))
    // Seated players and spectators receive no table listings. Unrelated joins
    // should not wake up their UI. Always answer direct requests and resumes.
    if (p.room || p.watching) {
      const key = friends.length ? JSON.stringify(friends) : ''
      if (broadcastOnly && key === p.seatedFriends) return
      p.seatedFriends = key
    } else p.seatedFriends = undefined
    send(p, {
      type: 'lobby',
      serverNow: Date.now(),
      friends,
      tables:
        p.room || p.watching
          ? []
          : [...rooms.values()]
              .filter((r) => canJoin(p, r) || (p.webGames && canWatch(p, r)))
              .sort((a, b) => Number(a.public) - Number(b.public))
              .slice(0, 100)
              .map((r) => ({
                id: r.id,
                ...(p.webGames
                  ? { watch: canWatch(p, r), join: canJoin(p, r), viewers: r.viewers.size }
                  : {}),
                invitationId: offerFor(p, r)?.id,
                invitationExpiresAt: offerFor(p, r)?.expiresAt,
                public: r.public,
                host: r.host.user.name,
                inProgress: !r.offers,
                hostPortrait:
                  r.offers || r.lateOffers ? { avatar: r.host.user.avatar, photo: -1 } : undefined,
                mode: r.game.mode,
                count: online(r).length,
                station: r.public ? r.station : null,
              })),
    })
  }
  let broadcast: NodeJS.Timeout | undefined
  function changed() {
    if (!broadcast)
      broadcast = setTimeout(() => {
        broadcast = undefined
        const queued = [...peers].filter((q) => matchmaking.has(q))
        for (const p of peers) {
          lobby(p, true)
          if (!p.discovery && !p.room) {
            const waiting = waitingFor(p, queued)
            const queue = matchmaking.view(p)
            const key = JSON.stringify({ waiting, queue })
            if (p.lastWaiting !== key) {
              p.lastWaiting = key
              send(p, { type: 'waiting', waiting, queue, serverNow: Date.now() })
            }
          }
        }
      }, 100)
  }
  function track(r: Room, status: 'playing' | 'left' | 'finished') {
    if (!r.active) return
    const seats = online(r).filter((p) => !p.awayUntil)
    activity.record({
      hand: r.hand,
      mode: r.game.mode,
      seats: seats.length,
      guests: seats.filter((p) => p.user.guest).length,
      ranked: status === 'finished' ? !!scoringSeats(r) : r.ranked,
      radio: !!r.station,
      status,
    })
  }
  function advance(r: Room) {
    clearTimeout(r.timer)
    if (r.offers) {
      r.until = null
      return sync(r)
    }
    const g = r.game
    if (g.mode !== 'frekans' && !completeSet(g)) {
      r.unscored = true
      // Never award a bad deal, or let a subsequent player inherit it.
      console.error('Okey tile inventory mismatch', r.id, g.round, r.rev)
      r.ranked = false
      g.winner = -1
      delete g.finish
      delete g.victory
      g.reason = 'Taşlar doğrulanamadı. El iptal edildi, lig puanı değişmedi.'
    }
    if (g.winner !== null) {
      for (const offer of [...(r.lateOffers ?? [])]) removeOffer(r, offer)
      completeHand(r)
      // A brief outage must not cancel a result after every member has played.
      r.until = null
      track(r, 'finished')
      r.active = false
      changed()
      const participants = scoringSeats(r)
      if (participants && !r.awards && !r.settling) {
        r.settling = true
        const players = participants.map((user) => user && { id: user.id, country: user.country })
        const settlement = settleHand(
          r.hand,
          g.mode,
          players,
          g.winner,
          g.mode === 'frekans' ? undefined : g.finish,
        )
          .then((awards) => {
            r.awards = awards
            // The score transaction has committed. The result and its checkpoint
            // must not wait for the batched leaderboard read or lobby fan-out.
            const broadcast = announceResults()
            if (!broadcasts.has(broadcast)) {
              broadcasts.add(broadcast)
              void broadcast.catch(() => console.warn('Standings refresh unavailable'))
                .finally(() => broadcasts.delete(broadcast))
            }
          })
          .catch(() => {
            for (const q of online(r)) fail(q, 'Lig sonucu doğrulanamadı.')
          })
          .finally(() => {
            settlements.delete(settlement)
            r.settling = false
            if (rooms.has(r.id)) checkRematch(r)
          })
        settlements.add(settlement)
      } else sync(r)
      return
    }
    const current = r.seats[g.turn]
    // Network tables keep a deadline even while the remaining seats are bots.
    // Drawing, joining, voice changes and reconnecting must not restart this turn.
    const key = g.round + '-' + g.moves + '-' + (current?.id ?? 'bot')
    if (r.clock !== key || !r.until) {
      r.clock = key
      r.until =
        Date.now() +
        (current
          ? g.mode === 'frekans'
            ? g.raw.bonus < 0
              ? 8000
              : 5000
            : g.mode === '101'
              ? 30000
              : 20000
          : 1100)
    }
    r.timer = setTimeout(
      () => {
        if (!rooms.has(r.id)) return
        if (g.mode === 'frekans') {
          if (!playCards(g, undefined, true)) return
        } else if (current) expireTurn(g)
        else autoTurn(g)
        r.rev++
        advance(r)
      },
      Math.max(0, r.until - Date.now()),
    )
    sync(r)
  }
  function start(
    players: Peer[],
    mode: Mode | 'frekans',
    kind: 'ranked' | 'public' | 'invite',
    radio: Station | null = null,
    unscored = false,
  ) {
    const seats: (Peer | null)[] = [...players]
    while (seats.length < 4) seats.push(null)
    const r: Room = {
      id: randomUUID(),
      hand: randomUUID(),
      host: players[0],
      game: mode === 'frekans' ? dealCards() : deal(mode, undefined, shuffle),
      seats,
      viewers: new Set(),
      rev: 0,
      station: radio,
      ranked: kind === 'ranked',
      unscored,
      quickLeague: !!players[0].fromQueue && !unscored && players.length < 4,
      public: kind === 'public',
      invitations: new Set(),
      until: null,
      offers: kind === 'invite' ? [] : undefined,
      active: kind !== 'invite',
      settling: false,
      acted: new Set(),
    }
    rooms.set(r.id, r)
    for (const p of players) p.room = r
    seatLeaders(r)
    track(r, 'playing')
    advance(r)
    changed()
  }
  function stopCountdown(r: Room) {
    clearTimeout(r.rematchTimer)
    r.rematchTimer = undefined
    r.rematchUntil = undefined
  }

  function checkRematch(r: Room) {
    if (closed || !rooms.has(r.id) || r.game.winner === null) return
    const players = online(r)
    const ready = players.filter((q) => r.votes?.has(q) && !q.awayUntil && q.ws.readyState === 1)
    if (!ready.length) {
      stopCountdown(r)
      return sync(r)
    }
    const waiting = players.filter((q) => !ready.includes(q))
    if (waiting.length && r.game.mode !== 'frekans' && !r.rematchUntil) {
      const hand = r.hand
      r.rematchUntil = Date.now() + rematchMs
      r.rematchTimer = setTimeout(() => {
        if (r.hand !== hand) return
        r.rematchUntil = Date.now()
        checkRematch(r)
      }, rematchMs)
    }
    if (r.settling || (waiting.length && (!r.rematchUntil || Date.now() < r.rematchUntil))) return sync(r)
    stopCountdown(r)
    r.votes?.clear()
    // Never start a game on an idle phone. Late players can reclaim a bot
    // through the normal permission and capacity checks for this hand.
    for (const q of waiting) {
      q.lateSeat = { table: r.id, round: r.game.round + 1, seat: r.seats.indexOf(q) }
      const token = q.savedKey ?? (q.resume && seatKey(q.resume))
      if (token && q.awayUntil) {
        returns.set(token, { seat: q.lateSeat, user: q.user.id, guest: q.user.guest })
        setTimeout(() => returns.delete(token), 30_000).unref()
      }
      leave(q, false, true)
    }
    const g = r.game
    r.ranked = false
    r.unscored = false
    r.awards = undefined
    r.acted.clear()
    r.hand = randomUUID()
    r.game = g.mode === 'frekans' ? dealCards(g) : deal(g.mode, g, shuffle)
    if (g.mode !== 'frekans') beginHand(r, !g.redeal && g.seriesHand === 3)
    r.active = true
    r.rev++
    track(r, 'playing')
    advance(r)
    changed()
  }
  function leave(p: Peer, didBlock = false, late = false) {
    if (p.watching) return stopWatching(p)
    const r = p.room
    matchmaking.remove(p)
    p.fromQueue = false
    if (r) {
      clearTimeout(p.expiry)
      if (p.savedKey) away.delete(p.savedKey)
      if (p.resume) away.delete(seatKey(p.resume))
      p.contacts = undefined
      p.prepared = false
      if (p === r.host) {
        for (const offer of [...(r.offers ?? r.lateOffers ?? [])]) removeOffer(r, offer)
        r.botsAfter = undefined
      }
      if (r.offers) r.rev++
      p.ready = p.mic = false
      p.resume = undefined
      p.awayUntil = undefined
      r.acted.delete(p.user.id)
      r.votes?.delete(p)
      p.room = undefined
      p.listening = undefined
      const chair = r.seats.indexOf(p)
      r.seats[chair] = null
      if (r.game.mode !== 'frekans') switchScore(r, chair)
      else r.game.scores[chair] = 0
      if (r.ranked && r.game.winner === null) {
        r.unscored = true
        r.ranked = false
        for (const q of online(r)) fail(q, 'Oyuncu ayrıldı. El artık lig puanı getirmiyor.')
      }
      const remain = online(r)
      if (!remain.length) {
        clearTimeout(r.timer)
        stopCountdown(r)
        track(r, 'left')
        rooms.delete(r.id)
        for (const v of r.viewers) stopWatching(v, false)
        if (r.chatQueue)
          void r.chatQueue
            .then(() => clearChat(r.id))
            .catch(() => console.warn('Game chat cleanup unavailable'))
        void save(r)
      } else {
        if (p === r.host) {
          closeAudience(r)
          r.host = remain.find((q) => !q.user.guest) ?? remain[0]
          r.invitations.clear()
        }
        if (r.game.winner === null) {
          track(r, 'playing')
          advance(r)
        } else if (!late) checkRematch(r)
      }
      send(p, { type: 'left', blocked: didBlock, rematchId: late ? r.id : undefined })
    }
    changed()
  }

  async function handle(p: Peer, m: Record<string, unknown>, received = performance.now()) {
    const r = p.room
    const here = r ?? p.watching
    if (m.type === 'watch' && !here && p.webGames && !matchmaking.has(p) && typeof m.id === 'string') {
      if (!canEnter(p)) return
      const room = rooms.get(m.id)
      if (!room || !canWatch(p, room)) return fail(p, 'Bu masa artık izlenemiyor.')
      p.watching = room
      p.ready = p.mic = false
      room.viewers.add(p)
      publish(room)
      changed()
      return
    }
    if (here && m.table === here.id) {
      if (m.type === 'tableChat' && p.webGames) return chat(p, here, m)
      if (m.type === 'audience' && here.host === p && here.public && !here.ranked && p.webGames) {
        if (m.enabled === true && seatIce(p)) here.allowListeners = true
        else closeAudience(here)
        return publish(here)
      }
      if (m.type === 'audio' && !here.offers) {
        if (locked(here, p.id) || (p.watching && !here.allowListeners)) return
        if (m.ready === true && (!canUseVoice(here, p) || !seatIce(p))) return
        const ready = m.ready === true
        const mic = ready && !p.user.guest && !p.watching && m.mic === true
        if (p.ready === ready && p.mic === mic) return
        p.ready = ready
        p.mic = mic
        return announceAudio(here)
      }
      if (m.type === 'rtc' && !here.offers) {
        const to = participants(here).find((q) => q !== p && q.id === m.to)
        if (!p.ready || !to?.ready || (!to.mic && !p.mic) || blocked(p, to)) return
        if ((p.watching || to.watching) && (!here.allowListeners || !p.webGames || !to.webGames)) return
        const signal = relaySignal(m.signal, !!(p.user.guest || p.watching), !!(to.user.guest || to.watching))
        if (signal) send(to, { type: 'rtc', from: p.id, table: here.id, signal })
        return
      }
    }
    if (p.watching) {
      if (m.table !== p.watching.id) return
      if (m.type === 'leave') return stopWatching(p)
      if (m.type === 'sit') {
        const r = p.watching
        if (!canJoin(p, r)) return fail(p, 'Boş koltuk kalmadı.')
        r.viewers.delete(p)
        p.watching = undefined
        p.ready = p.mic = false
        return sit(p, r)
      }
      return
    }
    if (m.type === 'graph' && p.token) {
      const updated = await identity(p.token)
      if (!peers.has(p) || p.user.id !== updated.user.id) return
      Object.assign(p, updated)
      if (p.room) checkBlocks(p.room)
      if (p.user.private && p.listening) {
        p.listening = undefined
        if (p.room) publish(p.room)
      }
      if (!p.user.country || p.user.private) matchmaking.remove(p)
      else if (matchmaking.has(p)) matchmaking.refresh()
      changed()
      await refresh()
      await syncLeagueCountry(p.user)
      leaders(p)
      lobby(p)
      return
    }
    if (m.type === 'standings') {
      if (p.lastLobby && Date.now() - p.lastLobby < 2000) return
      p.lastLobby = Date.now()
      p.discovery = false
      if (season !== seasonKey()) await refresh()
      await syncLeagueCountry(p.user)
      leaders(p)
      lobby(p)
      return
    }
    // The ranking sheet unmounts after a match. Its leave-queue command can
    // arrive after all four seats have been assigned. It is not a game move.
    if (m.type === 'startNow') {
      if (!r && validMode(m.mode) && matchmaking.startNow(p, m.mode)) changed()
      return
    }
    if (m.type === 'ranked' && r) return
    if (m.type === 'ranked' && !r) {
      if (p.user.guest || !p.token) return fail(p, 'Lig için üye ol.')
      if (!validMode(m.mode)) {
        matchmaking.remove(p)
      } else if (matchmaking.mode(p) === m.mode) {
        matchmaking.join(p, m.mode, m.casual === true, m.mixedLeague === true)
      } else {
        matchmaking.remove(p)
        changed()
        // Check the authenticated account even when the profile was saved moments ago.
        const updated = await identity(p.token)
        if (!peers.has(p) || p.room || p.user.id !== updated.user.id) return
        if (!canEnter(p)) return
        Object.assign(p, updated)
        if (p.user.private || !p.user.country) {
          leaders(p)
          return fail(
            p,
            p.user.private ? 'Lig için herkese açık profil gerekir.' : 'Lig maçına katılmak için ülkeni seç.',
          )
        }
        // A bot-filled league table can accept a new search without resetting
        // the hand. Respect four-human searches and existing waiting groups.
        if (m.casual === true && m.mixedLeague === true && !waitingFor(p)[m.mode]) {
          for (const room of rooms.values()) {
            if (room.quickLeague && room.game.mode === m.mode && canJoin(p, room)) {
              p.fromQueue = true
              return sit(p, room)
            }
          }
        }
        matchmaking.join(p, m.mode, m.casual === true, m.mixedLeague === true)
      }
      leaders(p)
      changed()
      return
    }
    if (matchmaking.has(p)) return fail(p, 'Önce lig sırasından ayrıl.')
    if (m.type === 'create' && !r) {
      if (
        p.user.guest ||
        (m.mode !== 'frekans' && !validMode(m.mode)) ||
        !['public', 'invite'].includes(String(m.play))
      )
        return fail(p, 'Masa kurmak için üye ol.')
      const radio = await station(m.station)
      if (!peers.has(p) || p.room) return
      if (m.station && !radio) return fail(p, 'Radyo kullanılamıyor.')
      if (!canEnter(p)) return
      start([p], m.mode, m.play === 'public' ? 'public' : 'invite', radio)
      return
    }
    if (m.type === 'match') {
      if (r || (!validMode(m.mode) && m.mode !== 'frekans')) return fail(p, 'Geçersiz masa seçimi.')
      if (!canEnter(p)) return
      // No await between finding a seat and occupying it. Simultaneous taps cannot
      // split a table or claim the same hand. Prefer the fullest, then the oldest.
      let best: Room | undefined
      for (const room of rooms.values()) {
        if ((!room.public && !room.quickLeague) || room.game.mode !== m.mode || !canJoin(p, room)) continue
        if (!best || online(room).length > online(best).length) best = room
        if (online(best).length === 3) break
      }
      if (best) sit(p, best)
      else start([p], m.mode, 'public')
      return
    }
    if (m.type === 'decline' && !r && typeof m.id === 'string') {
      const room = rooms.get(m.id)
      const offer = room && offerFor(p, room)
      if (room && offer && offer.id === m.invitationId) {
        removeOffer(room, offer)
        sync(room)
      }
      return lobby(p)
    }
    if (m.type === 'join' && !r && typeof m.id === 'string') {
      const table = rooms.get(m.id)
      if (!table || !canJoin(p, table))
        return fail(p, m.invitationId ? 'Bu davet artık geçerli değil.' : 'Masa doldu veya artık açık değil.')
      const offer = offerFor(p, table)
      if (m.invitationId !== undefined && (!offer || offer.id !== m.invitationId))
        return fail(p, 'Bu davet artık geçerli değil.')
      if (offer) {
        const [eligible] = await contacts(table.host.user.id, members(table), '', p.user.id)
        if (
          !eligible ||
          !peers.has(p) ||
          p.room ||
          !rooms.has(table.id) ||
          offer !== offerFor(p, table) ||
          !canJoin(p, table)
        )
          return fail(p, 'Bu davet artık geçerli değil.')
      }
      if (!canEnter(p)) return
      return sit(p, table)
    }
    if (!r || m.table !== r.id) return
    if (m.type === 'leave') return leave(p)
    if (m.type === 'voiceVote') {
      const q = online(r).find((v) => v.id === m.target)
      if (!q) return
      const result = voiceVote(
        r,
        p.id,
        m,
        () => publish(r),
        () => q.user.id,
      )
      if (!result) return
      if (result === 'remove') {
        leave(q)
        fail(q, 'Diğer üç oyuncunun oyuyla masadan çıkarıldın.')
        return
      }
      if (result === 'mute') q.mic = q.ready = false
      return publish(r)
    }
    if (m.type === 'report' || m.type === 'block') {
      const q = online(r).find((v) => v !== p && v.id === m.id)
      if (!q || m.round !== r.game.round) return fail(p, 'Oyuncu artık masada değil.')
      if (m.type === 'report') {
        if (typeof m.reason !== 'string' || !['harassment', 'spam', 'cheating', 'other'].includes(m.reason))
          return fail(p, 'Geçersiz bildirim.')
        await getPostgresPool().query(
          'INSERT INTO game_reports(id,hand_id,mode,reporter,player,reporter_guest,player_guest,reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING',
          [randomUUID(), r.hand, r.game.mode, p.user.id, q.user.id, !!p.user.guest, !!q.user.guest, m.reason],
        )
        send(p, { type: 'reported', id: q.id, table: r.id, round: m.round })
      } else {
        if (!p.user.guest && !q.user.guest) {
          await setDirectBlock(p.user.id, q.user.id, true)
          p.blocked.add(q.user.id)
          q.blocked.add(p.user.id)
        } else {
          p.sessionBlocks.add(q.id)
          q.sessionBlocks.add(p.id)
        }
        if (p.room === r) leave(p, true)
        leaders(p)
        leaders(q)
      }
      return
    }
    if (r.offers && m.type !== 'radio') return waitingCommand(p, r, m)
    if (m.type === 'ready' && r.host === p) {
      if (!r.active && r.game.winner === null) {
        r.active = true
        track(r, 'playing')
      }
      return
    }
    if (m.type === 'reaction') {
      if (
        typeof m.index !== 'number' ||
        !Number.isInteger(m.index) ||
        m.index < 0 ||
        m.index >= 12 ||
        m.round !== r.game.round ||
        Date.now() - (p.lastReaction ?? 0) < 1200
      )
        return
      p.lastReaction = Date.now()
      for (const q of online(r))
        send(q, { type: 'reaction', from: p.id, index: m.index, table: r.id, round: m.round })
      return
    }
    if (m.type === 'invite' && r.host === p && !p.user.guest && !r.ranked) {
      const q = [...peers].find((q) => q.id === m.id)
      if (
        !q ||
        !friend(p, q) ||
        busy(q.user.id) ||
        !r.seats.includes(null) ||
        r.game.winner !== null ||
        online(r).some((v) => blocked(q, v))
      )
        return fail(p, 'Davet gönderilemedi.')
      if (r.invitations.has(q)) r.invitations.delete(q)
      else if (Date.now() - (p.lastInvite ?? 0) > 1000) {
        r.invitations.add(q)
        p.lastInvite = Date.now()
      }
      lobby(q)
      sync(r)
      return
    }
    if (m.type === 'radio' && r.host === p && !p.user.guest) {
      const radio = await station(m.station)
      if (r.host !== p || p.room !== r || r.game.winner !== null) return
      if (m.station !== null && !radio) return fail(p, 'Radyo bulunamadı.')
      r.station = radio
      sync(r)
      track(r, 'playing')
      changed()
      return
    }
    if (m.type === 'listening') {
      // Personal playback never changes the table or its discovery station.
      // Only server-resolved catalog metadata may reach another player's seat.
      const connection = p.ws
      const next =
        m.id && !p.user.private ? await station({ id: m.id }, p.user.guest ? undefined : p.user.id) : null
      if (p.room !== r || p.ws !== connection || !peers.has(p)) return
      const previous = p.listening
      p.listening = next ?? undefined
      p.lastListen = next ? Date.now() : undefined
      if (previous?.id !== next?.id || previous?.name !== next?.name) publish(r)
      return
    }
    const g = r.game
    if (m.rev !== r.rev) {
      // Older apps can repeat the winning throw while awaiting the result.
      // Only the same seat, immediately preceding revision and exact tile qualify.
      if (m.type === 'discard' && m.rev === r.rev - 1 && g.mode !== 'frekans' &&
          g.winner !== null && g.winner >= 0 && r.seats[g.winner] === p &&
          typeof m.tile === 'number' && g.victory?.last === m.tile) {
        finishes.repeats++
        return
      }
      return fail(p, 'Masa güncellendi. Yeniden dene.')
    }
    if (m.type === 'again' && g.winner !== null) {
      r.votes ??= new Set()
      if (m.ready === false) r.votes.delete(p)
      else r.votes.add(p)
      return checkRematch(r)
    }
    if (g.winner !== null || r.seats[g.turn] !== p || (r.until && Date.now() >= r.until))
      return fail(p, 'Sıranı bekle.')
    if (g.mode === 'frekans' && m.type === 'radar') {
      if (g.raw.bonus < 0 && g.raw.hands[g.turn].some((c) => c.fx === 'radar')) {
        g.radar = g.turn
        sync(r)
      }
      return
    }
    const ok =
      g.mode === 'frekans'
        ? m.type === 'cardMove' && playCards(g, m.action)
        : m.type === 'draw'
          ? takeTile(g, m.side === true)
          : m.type === 'return'
            ? returnSide(g)
            : m.type === 'discard' && typeof m.tile === 'number'
              ? discard(g, m.tile, m.waitForJoker === true, m.finishOnly === true)
              : m.type === 'open' && Array.isArray(m.groups)
                ? declare(g, m.groups)
                : m.type === 'exchangeJoker' && typeof m.tile === 'number'
                  ? exchangeJoker(g, m.tile)
                  : m.type === 'attach' && typeof m.tile === 'number'
                    ? attach(g, m.tile)
                    : m.type === 'collect101'
                      ? collect101(g)
                      : false
    if (!ok) return fail(p, 'Bu hamle uygun değil.')
    if (m.type === 'discard' && g.mode !== 'frekans' && g.winner !== null && g.winner >= 0)
      finishing.set(r, { received, hand: r.hand })
    if (!r.active) {
      r.active = true
      track(r, 'playing')
    }
    r.acted.add(p.user.id)
    r.rev++
    advance(r)
  }
  wss.on('connection', (ws, request) => {
    let p: Peer | undefined
    let budget = 24,
      signaling = 96,
      windowStart = Date.now(),
      waiting = 0,
      chain = Promise.resolve()
    const timeout = setTimeout(() => ws.terminate(), 8000)
    ws.on('error', () => ws.terminate())
    ws.on('pong', () => {
      if (p?.ws === ws) p.alive = true
    })
    ws.on('message', (raw) => {
      if (Date.now() - windowStart > 1000) {
        budget = 24
        signaling = 96
        windowStart = Date.now()
      }
      // Each connection can trickle several relay candidates at once. Keep
      // their bounded burst separate from the gameplay and chat limits.
      let m
      try {
        m = JSON.parse(raw.toString())
      } catch {
        return ws.close(1008)
      }
      if (m?.type === 'rtc' && p && p.ws === ws && p.ready && (p.room || p.watching)) {
        if (--signaling >= 0) void handle(p, m).catch(() => {})
        return
      }
      if (--budget < 0 || waiting >= 12) {
        ws.close(1008)
        return
      }
      const received = m?.type === 'discard' ? performance.now() : 0
      waiting++
      chain = chain
        .then(async () => {
          if (ws.readyState !== 1) return
          if (!m || typeof m.type !== 'string') return
          if (!p) {
            if (m.type !== 'auth') return ws.close(1008)
            const token = m.webSession === true ? gameSessionReader(request) : m.token
            const account = await identity(token)
            try {
              await (restored ??= restoreOnce().catch((e) => {
                restored = undefined
                throw e
              }))
            } catch {
              return ws.close(1013, 'games-retrying')
            }
            if (closed || ws.readyState !== 1) return
            const discovery = m.discovery === true
            // Mobile authenticates with discovery even when restoring a seat. A recovered
            // seat receives standings immediately, before it can request them itself.
            if (!discovery || (typeof m.resume === 'string' && m.resume)) {
              if (season !== seasonKey()) await refresh()
              await syncLeagueCountry(account.user)
            }
            if (ws.readyState !== 1) return
            // A transport can fail on the phone before the server observes the close.
            // Only the seat secret and matching identity may replace such a socket.
            const old =
              typeof m.resume === 'string' && m.resume
                ? (away.get(seatKey(m.resume)) ?? [...peers].find((q) => q.resume === m.resume))
                : undefined
            if (
              old?.room &&
              (!old.awayUntil || old.awayUntil > Date.now()) &&
              (old.user.guest
                ? account.user.guest
                : old.user.id === account.user.id && old.user.private === account.user.private)
            ) {
              p = old
              const prior = old.ws
              old.ws = ws
              old.listening = undefined
              if (prior.readyState === 1) prior.terminate()
              away.delete(seatKey(m.resume))
              old.savedKey = undefined
              if (old.room.offers) {
                old.prepared = false
                old.room.rev++
              }
              old.ready = old.mic = false
              clearTimeout(old.expiry)
              if (!old.user.guest) Object.assign(old, account)
              Object.assign(old, {
                ws,
                alive: true,
                discovery: false,
                token,
                awayUntil: undefined,
                resume: randomUUID(),
                lastLobby: undefined,
              })
            } else {
              p = {
                ...account,
                discovery,
                token,
                ws,
                id: randomUUID(),
                alive: true,
                sessionBlocks: new Set(),
              }
            }
            p.compactOkey = m.compactOkey === true
            p.webGames = m.webGames === true
            clearTimeout(timeout)
            if (p.token) {
              refreshSlot.set(p, nextGroup)
              nextGroup = (nextGroup + 1) % groups
            }
            peers.add(p)
            if (typeof m.resume === 'string' && m.resume && !p.room) {
              const key = seatKey(m.resume)
              const offer = returns.get(key)
              if (offer && (offer.guest ? p.user.guest : offer.user === p.user.id)) {
                returns.delete(key)
                p.lateSeat = offer.seat
              }
              send(p, { type: 'left', rematchId: p.lateSeat?.table })
            }
            if (p.discovery) send(p, { type: 'welcome' })
            else leaders(p)
            if (p.room) {
              if (online(p.room).some((q) => blocked(p!, q))) leave(p)
              else {
                if (!p.room.timer && p.room.game.winner === null) advance(p.room)
                else if (p.room.game.winner !== null) checkRematch(p.room)
                else sync(p.room)
                if (p.room.game.winner === null) track(p.room, 'playing')
              }
            }
            lobby(p)
            changed()
            return
          }
          if (p.ws === ws) await handle(p, m, received)
        })
        .catch(() => {
          if (!p) ws.close(1008)
          else fail(p, 'İşlem tamamlanamadı.')
        })
        .finally(() => {
          waiting--
        })
    })
    ws.on('close', (code) => {
      clearTimeout(timeout)
      if (!p || p.ws !== ws) return
      peers.delete(p)
      for (const room of rooms.values()) if (room.invitations.delete(p)) sync(room)
      if (p.room && p.resume && ![1000, 1008, 4009].includes(code)) {
        const seat = p
        p.listening = undefined
        if (p.room.offers) {
          p.prepared = false
          p.room.rev++
        }
        p.awayUntil = Date.now() + 30000
        p.ready = p.mic = false
        away.set(seatKey(p.resume), p)
        p.expiry = setTimeout(() => leave(seat), 30000)
        if (p.room.game.winner !== null) checkRematch(p.room)
        else {
          sync(p.room)
          track(p.room, 'playing')
        }
      } else leave(p)
    })
  })
  const expireInvites = setInterval(() => {
    const now = Date.now()
    for (const [id, times] of sent) if (now - times[times.length - 1] >= 60_000) sent.delete(id)
    for (const [key, until] of cooldown) if (until <= now) cooldown.delete(key)
    for (const room of rooms.values()) {
      const expired = (room.offers ?? room.lateOffers)?.filter((x) => x.expiresAt <= now)
      if (expired?.length) {
        for (const offer of expired) removeOffer(room, offer)
        sync(room)
      }
    }
  }, 1000)
  expireInvites.unref()
  const revalidate = setInterval(() => {
    currentGroup = (currentGroup + 1) % groups
    for (const p of peers) {
      const connection = p.ws
      if (
        !p.token ||
        refreshSlot.get(p) !== currentGroup ||
        checking.has(connection) ||
        connection.readyState !== 1
      )
        continue
      checking.add(connection)
      void identity(p.token)
        .then((account) => {
          if (!peers.has(p) || p.ws !== connection || connection.readyState !== 1) return
          if (account.user.id !== p.user.id || account.user.private !== p.user.private)
            return p.ws.close(1008)
          const badgeChanged = p.user.premium !== account.user.premium
          Object.assign(p, account)
          if (matchmaking.has(p) && !p.user.country) {
            matchmaking.remove(p)
            leaders(p)
            changed()
          }
          if (matchmaking.has(p)) {
            matchmaking.refresh()
            changed()
          }
          const table = p.room ?? p.watching
          if (table) checkBlocks(table)
          if (table && badgeChanged) publish(table)
          if (p.room && online(p.room).some((q) => blocked(p, q))) leave(p)
          lobby(p, true)
        })
        .catch(() => {
          if (p.ws === connection) connection.close(1008)
        })
        .finally(() => checking.delete(connection))
    }
  }, 100)
  revalidate.unref()
  const pulse = setInterval(() => {
    for (const p of peers) {
      if (!p.alive) {
        p.ws.terminate()
        continue
      }
      p.alive = false
      p.ws.ping()
    }
    for (const r of rooms.values()) {
      if (r.active) track(r, 'playing')
      if (online(r).some((q) => !q.awayUntil)) void save(r)
      if (online(r).some((p) => p.listening && Date.now() - (p.lastListen ?? 0) > 34000)) {
        for (const p of online(r)) if (Date.now() - (p.lastListen ?? 0) > 34000) p.listening = undefined
        sync(r)
      }
    }
    if ([...peers].some((p) => !p.discovery)) {
      const before = season
      const previous = scores
      void refresh()
        .then(() => {
          if (
            before !== season ||
            previous.size !== scores.size ||
            [...scores].some(([id, profile]) => JSON.stringify(previous.get(id)) !== JSON.stringify(profile))
          )
            for (const p of peers) leaders(p)
        })
        .catch(() => {})
    }
  }, 25000)
  pulse.unref()
  wss.once('close', () => {
    closed = true
    clearInterval(expireInvites)
    clearInterval(pulse)
    clearInterval(revalidate)
    matchmaking.close()
    for (const r of rooms.values()) {
      clearTimeout(r.timer)
      stopCountdown(r)
    }
    for (const p of away.values()) clearTimeout(p.expiry)
    away.clear()
    returns.clear()
    clearTimeout(broadcast)
  })
  function playing(ids: Set<string>) {
    const live = new Map<string, string>()
    if (!ids.size) return live
    for (const p of peers) {
      const r = p.room
      if (
        ids.has(p.user.id) &&
        !p.user.private &&
        !p.user.guest &&
        !p.awayUntil &&
        p.ws.readyState === 1 &&
        r?.active &&
        (r.public || r.ranked) &&
        r.game.winner === null &&
        r.seats.includes(p)
      )
        live.set(p.user.id, r.game.mode)
    }
    return live
  }
  async function flush() {
    if (closed) await restored?.catch(() => {})
    await Promise.allSettled([...settlements])
    await Promise.allSettled([...broadcasts])
    await Promise.all([journal.flush(), activity.flush()])
    if (closed && releaseWriter) {
      releaseWriter()
      releaseWriter = undefined
    }
  }
  function capacity() {
    let players = 0,
      microphones = 0,
      spectators = 0
    for (const p of peers) {
      if (p.room) players++
      if (p.watching) spectators++
      if (p.mic) microphones++
    }
    return {
      rooms: rooms.size,
      players,
      spectators,
      microphones,
      reconnecting: away.size,
      finishes: { ...finishes },
      relay: voiceLoad(),
    }
  }
  return Object.assign(wss, { flush, playing, capacity })
}
