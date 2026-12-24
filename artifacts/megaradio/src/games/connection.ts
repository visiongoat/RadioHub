import { seatProfiles } from './seatProfiles'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { API_BASE, oauthBearerHeader } from '@/lib/queryClient'
import type { Game, Mode } from '../../../api-server/src/games/okey'
import { trackStructuredEvent } from '@/lib/analytics'
import { gameMeasurement } from './measurement'
import type { League } from './league'
import type { ChatEvent } from '../../../api-server/src/games/chatTypes'

export type SideEvent =
  | { type: 'reaction'; table: string; from: string; index: number; round: number }
  | { type: 'tableChat'; table: string; event: ChatEvent }
  | {
      type: 'rtc'
      table: string
      from: string
      signal: { type: 'answer' | 'offer'; sdp: string } | { candidate: RTCIceCandidateInit }
    }

export type Kind = Mode | 'frekans'
export const titles = {
  classic: 'Klasik Okey',
  '101': '101 Okey',
  canak: 'Çanak Okey',
  frekans: 'Mega Frekans',
}
export const kinds: Kind[] = ['classic', 'frekans', '101', 'canak']
export type Person = {
  premium?: boolean
  id?: string
  name: string
  avatar?: string
  photo?: number
  bot?: boolean
  guest?: boolean
  listeningStation?: { id: string; name: string }
  mic?: boolean
  ready?: boolean
  owner?: boolean
  prepared?: boolean
  busy?: boolean
  pending?: boolean
  awayUntil?: number
}
type LobbyRow = {
  id: string
  public: boolean
  mode: Kind
  count: number
  host: string
  invitationId?: string
  inProgress?: boolean
  hostPortrait?: Pick<Person, 'avatar' | 'photo'>
  viewers?: number
  watch?: boolean
  join?: boolean
}
type Queue = {
  instantStart?: boolean
  mixedLeague?: boolean
  mode: Mode
  count: number
  players: Person[]
  until: number | null
}
export type Card = { id: number; n?: number; c?: number; fx?: string }
export type Cards = {
  hands: Card[][]
  turn: number
  round: number
  move: number
  winner: number
  bonus: number
  deck: Card[]
  lanes: Card[]
  scores: number[]
  event?: { who: number; text: string }
}
type Audience = {
  id: string
  ice?: RTCIceServer[]
  viewers?: number
  allowListeners?: boolean
}
export type Watch = Audience & {
  premium?: boolean
  self: string
  canSit: boolean
  ready: boolean
  until: number | null
  mode: Kind
  round: number
  scores: number[]
  turn: number
  winner: number | null
  people: (Person & { count: number })[]
  board:
    | { lanes: Card[] }
    | { indicator?: number; wild: number; stock: number; discards: (number | null)[]; pile: number[][] }
}
export type Table = Audience & {
  voiceLocked?: boolean
  voiceTargets?: string[]
  voicePoll?: { key: string; target: string; mute: boolean; yes: number; respond: boolean; remaining: number }
  listeners?: Person[]
  rev: number
  resume: string
  seated: number
  host: boolean
  waiting: boolean
  botsAfter?: number
  pending?: (Person & { slot?: number; ref?: string; expiresAt?: number })[]
  until: number | null
  serverNow: number
  people: Person[]
  public: boolean
  award?: number
  station?: { id: string; name: string } | null
  ranked: boolean
  scoring?: boolean
  voted: boolean
  votes: number
  state: Game | Cards
}
export type Send = (type: string, data?: Record<string, unknown>) => void

// The server sends only my rack. A seat key alone cannot impersonate a member.
export function useGames() {
  const { isLoading, isAuthenticated, user } = useAuth()
  const account = isAuthenticated ? user?._id : undefined
  const [online, setOnline] = useState(false)
  const [error, setError] = useState('')
  const [league, setLeague] = useState<League>()
  const [queue, setQueue] = useState<Queue | null>(null)
  const [rows, setRows] = useState<LobbyRow[]>([])
  const [friends, setFriends] = useState<Person[]>([])
  const [table, setTable] = useState<Table>()
  const [watch, setWatch] = useState<Watch>()
  const follow = useRef<string | undefined>(undefined)
  const watching = useRef<string | undefined>(undefined)
  // Keep the high-frequency signaling and chat streams off the rack render path.
  const handlers = useRef(new Set<(e: SideEvent) => void>())
  const subscribe = useCallback((fn: (e: SideEvent) => void) => {
    handlers.current.add(fn)
    return () => {
      handlers.current.delete(fn)
    }
  }, [])
  const [retry, setRetry] = useState(0)
  const [offset, setOffset] = useState(0)
  const socket = useRef<WebSocket | null>(null)
  const active = useRef<Table | undefined>(undefined)
  useEffect(() => {
    if (isLoading) return
    let dead = false,
      timer = 0,
      attempts = 0
    setLeague(undefined)
    setTable(undefined)
    active.current = undefined
    watching.current = undefined
    setWatch(undefined)
    setRows([])
    setFriends([])
    setQueue(null)
    setOnline(false)
    setError('')
    const metrics = gameMeasurement(trackStructuredEvent)
    const storage = 'mega.game.seat.' + (account || 'guest')
    const endpoint = new URL('/ws/games', API_BASE || location.origin)
    endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
    function connect() {
      let restoring = false
      const ws = new WebSocket(endpoint)
      socket.current = ws
      ws.onopen = () => {
        if (dead) return
        const token = isAuthenticated ? oauthBearerHeader().Authorization?.slice(7) : undefined
        let resume = active.current?.resume
        try {
          resume ||= sessionStorage.getItem(storage) || undefined
        } catch {}
        restoring = !!resume
        ws.send(
          JSON.stringify({
            type: 'auth',
            webGames: true,
            token,
            webSession: isAuthenticated && !token,
            resume,
          }),
        )
        if (follow.current && !resume) ws.send(JSON.stringify({ type: 'watch', id: follow.current }))
        follow.current = undefined
      }
      ws.onmessage = (e) => {
        if (dead) return
        const m = JSON.parse(e.data)
        if (m.serverNow || m.table?.serverNow) setOffset((m.serverNow ?? m.table.serverNow) - Date.now())
        switch (m.type) {
          case 'league':
            attempts = 0
            setOnline(true)
            setError('')
            setLeague(m.league)
            setQueue(m.queue)
            break
          case 'waiting':
            setQueue(m.queue)
            break
          case 'lobby':
            setRows(m.tables)
            break
          case 'tableChat':
          case 'reaction':
          case 'rtc':
            if (m.table === (active.current?.id ?? watching.current)) for (const fn of handlers.current) fn(m)
            break
          case 'watching':
            follow.current = watching.current = m.watch.id
            setWatch({ ...m.watch, people: seatProfiles(m.watch.people) })
            metrics.watch(m.watch.id, m.watch.mode)
            setError('')
            break
          case 'inviteFriends':
            if (m.table === active.current?.id) setFriends(m.friends)
            break
          case 'cards':
          case 'table':
            follow.current = watching.current = undefined
            setWatch(undefined)
            active.current = m.table
            setTable({ ...m.table, people: seatProfiles(m.table.people) })
            metrics.update(m.table, restoring)
            restoring = false
            setQueue(null)
            setError('')
            try {
              sessionStorage.setItem(storage, m.table.resume)
            } catch {}
            break
          case 'left':
            restoring = false
            metrics.leave()
            follow.current = undefined
            setWatch(undefined)
            watching.current = undefined
            active.current = undefined
            setTable(undefined)
            setFriends([])
            setError('')
            try {
              sessionStorage.removeItem(storage)
            } catch {}
            break
          case 'error':
            setError(m.error)
            break
        }
      }
      ws.onclose = (e) => {
        if (dead) return
        setOnline(false)
        watching.current = undefined
        setWatch(undefined)
        if (e.code === 1008 || e.code === 4009) {
          setError(
            e.code === 4009
              ? 'Hesabın başka bir oyun ekranında açık.'
              : 'Oyun oturumu doğrulanamadı. Yeniden giriş yap.',
          )
          return
        }
        if (++attempts > 6) {
          setError('Masa sunucusuna ulaşılamıyor.')
          return
        }
        timer = window.setTimeout(connect, Math.min(500 * 2 ** attempts, 5000))
      }
    }
    connect()
    return () => {
      dead = true
      clearTimeout(timer)
      socket.current?.close(1000)
    }
  }, [account, isAuthenticated, isLoading, retry])
  const send: Send = useCallback(
    (type, data = {}) => {
      const t = active.current
      if (!online || socket.current?.readyState !== WebSocket.OPEN) {
        setError('Bağlantı bekleniyor.')
        return
      }
      if (!['tableChat', 'audio', 'rtc', 'audience', 'listening', 'reaction'].includes(type)) setError('')
      socket.current.send(JSON.stringify({ type, table: t?.id ?? watching.current, rev: t?.rev, ...data }))
    },
    [online],
  )
  return {
    online,
    watch,
    subscribe,
    error,
    league,
    rows,
    queue,
    table,
    friends,
    offset,
    send,
    account,
    member: !!account,
    reconnect: () => setRetry((n) => n + 1),
  }
}
export type Room = ReturnType<typeof useGames>
