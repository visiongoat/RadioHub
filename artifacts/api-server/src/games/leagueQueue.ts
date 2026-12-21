// Shared by the preview and API (tools/frekans/export-server.cjs).
// A search owns at most one ticket. Only players who opted in to a casual
// table share its deadline. A ranked-only player can still be the fourth.
type Ticket<M> = { mode: M; until: number | null }
type Options<P, M> = {
  eligible: (p: P) => boolean
  blocked: (p: P, q: P) => boolean
  portrait: (p: P) => { name: string; avatar?: string; photo: number }
  start: (players: P[], mode: M, ranked: boolean) => void
  waitMs?: number
}

export function leagueQueue<P, M>(options: Options<P, M>) {
  const tickets = new Map<P, Ticket<M>>()
  const waitMs = options.waitMs ?? 180_000
  let alarm: ReturnType<typeof setTimeout> | undefined
  function groups() {
    const groups: { mode: M; players: P[]; until: number | null }[] = []
    for (const [peer, ticket] of tickets) {
      if (!options.eligible(peer)) continue
      let group = groups.find(
        (g) =>
          g.mode === ticket.mode &&
          g.players.length < 4 &&
          g.players.every((other) => !options.blocked(peer, other)),
      )
      if (!group) {
        group = { mode: ticket.mode, players: [], until: null }
        groups.push(group)
      }
      group.players.push(peer)
      if (ticket.until !== null && (group.until === null || ticket.until < group.until))
        group.until = ticket.until
    }
    return groups
  }

  function match() {
    clearTimeout(alarm)
    const now = Date.now()
    const ready: { players: P[]; mode: M; ranked: boolean }[] = []
    let next = Infinity
    for (const group of groups()) {
      const { players, mode, until } = group
      const ranked = players.length === 4
      if (!ranked && (until === null || until > now)) {
        if (until !== null) {
          // The shared clock must not jump backwards when the first player leaves.
          for (const p of players) {
            const ticket = tickets.get(p)!
            if (ticket.until !== null) ticket.until = until
          }
          next = Math.min(next, until)
        }
        continue
      }
      const seated = ranked ? players : players.filter((p) => tickets.get(p)!.until !== null)
      // Claim all seats before publishing a single lobby or match update.
      for (const p of seated) tickets.delete(p)
      ready.push({ players: seated, mode, ranked })
    }
    if (Number.isFinite(next)) alarm = setTimeout(match, Math.max(0, next - Date.now()))
    for (const result of ready) options.start(result.players, result.mode, result.ranked)
  }
  return {
    has: (p: P) => tickets.has(p),
    mode: (p: P) => tickets.get(p)?.mode,
    join(p: P, mode: M, casual: boolean) {
      const prior = tickets.get(p)
      const until = casual ? ((prior?.mode === mode ? prior.until : null) ?? Date.now() + waitMs) : null
      tickets.set(p, { mode, until })
      match()
    },
    remove(p: P) {
      if (tickets.delete(p)) match()
    },
    refresh: match,
    view(p: P) {
      const ticket = tickets.get(p)
      if (!ticket) return null
      const group = groups().find((g) => g.players.includes(p))
      if (!group) return null
      return {
        mode: ticket.mode,
        count: group.players.length,
        until: ticket.until === null ? null : group.until,
        players: group.players.map((member) => ({ ...options.portrait(member), self: member === p })),
      }
    },
    close() {
      clearTimeout(alarm)
      tickets.clear()
    },
  }
}
