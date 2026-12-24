import { randomUUID } from 'node:crypto'

type Seat = { id: string; mic?: boolean; awayUntil?: number; ws: { readyState: number } }
type Room = {
  public: boolean
  ranked: boolean
  seats: (Seat | null)[]
  game: { round: number; mode: string; winner: number | null }
}
type Poll = {
  key: string
  seats: string[]
  target: string
  round: number
  until: number
  ranked: boolean
  yes: Set<string>
  timer: ReturnType<typeof setTimeout>
}
type Safety = {
  expelled: Set<string>
  locked: Set<string>
  poll?: Poll
  recentlyOpen: Map<string, number>
  next: number
}
const safety = new WeakMap<Room, Safety>()
function state(r: Room) {
  let s = safety.get(r)
  if (!s) {
    s = { expelled: new Set(), locked: new Set(), recentlyOpen: new Map(), next: 0 }
    safety.set(r, s)
  }
  return s
}
export function removed(r: Room, account: string) {
  return safety.get(r)?.expelled.has(account) ?? false
}
export function locked(r: Room, id: string) {
  return safety.get(r)?.locked.has(id) ?? false
}

function roster(r: Room) {
  if ((!r.public && !r.ranked) || r.game.mode === 'frekans' || r.game.winner !== null) return []
  return r.seats.flatMap((p) => (p && !p.awayUntil && p.ws.readyState === 1 ? [p.id] : []))
}
function close(s: Safety) {
  if (s.poll) clearTimeout(s.poll.timer)
  s.poll = undefined
}
function current(r: Room, ids: string[]) {
  const s = state(r)
  const v = s.poll
  if (
    v &&
    (v.until <= Date.now() ||
      v.ranked !== r.ranked ||
      v.round !== r.game.round ||
      ids.length !== 4 ||
      v.seats.some((id, i) => id !== ids[i]))
  )
    close(s)
  return s
}

// Only seats get the count and their own eligibility. Votes are never public.
export function voiceSafety(r: Room, self: string) {
  const ids = roster(r)
  const s = current(r, ids)
  const now = Date.now()
  for (const id of s.recentlyOpen.keys()) if (!ids.includes(id)) s.recentlyOpen.delete(id)
  for (const p of r.seats) if (p?.mic) s.recentlyOpen.set(p.id, now + 30000)
  const poll = s.poll
  return {
    voiceLocked: s.locked.has(self) || undefined,
    voiceTargets:
      ids.length === 4 && !poll && now >= s.next
        ? ids.filter((id) => id !== self && !s.locked.has(id) && (s.recentlyOpen.get(id) ?? 0) > now)
        : undefined,
    voicePoll: poll && {
      key: poll.key,
      target: poll.target,
      mute: poll.ranked,
      yes: poll.yes.size,
      respond: self !== poll.target && !poll.yes.has(self),
      remaining: Math.max(0, poll.until - now),
    },
  }
}

export function voiceVote(
  r: Room,
  self: string,
  msg: Record<string, unknown>,
  refresh: () => void,
  account: (id: string) => string,
) {
  const ids = roster(r)
  const s = current(r, ids)
  const target = msg.target
  if (
    ids.length !== 4 ||
    !ids.includes(self) ||
    msg.round !== r.game.round ||
    typeof target !== 'string' ||
    self === target ||
    !ids.includes(target)
  )
    return
  const p = s.poll
  if (msg.key === undefined) {
    if (p || msg.yes !== true || !voiceSafety(r, self).voiceTargets?.includes(target)) return
    const key = randomUUID()
    const timer = setTimeout(() => {
      if (s.poll?.key !== key) return
      close(s)
      refresh()
    }, 25000)
    if (typeof timer === 'object' && timer && 'unref' in timer) (timer as { unref: () => void }).unref()
    s.next = Date.now() + 60000
    s.poll = {
      key,
      target,
      seats: ids,
      round: r.game.round,
      ranked: r.ranked,
      yes: new Set([self]),
      until: Date.now() + 25000,
      timer,
    }
    return 'update'
  }
  if (!p || msg.key !== p.key || target !== p.target || p.yes.has(self) || typeof msg.yes !== 'boolean')
    return
  if (!msg.yes) {
    close(s)
    return 'update'
  }
  p.yes.add(self)
  if (p.yes.size < 3) return 'update'
  close(s)
  if (p.ranked) {
    s.locked.add(target)
    return 'mute'
  }
  s.expelled.add(account(target))
  return 'remove'
}
