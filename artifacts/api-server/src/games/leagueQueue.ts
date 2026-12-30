// Shared by the preview and API (tools/frekans/export-server.cjs).
// Set MEGA_OKEY_SOLO_LEAGUE=0 to restore the two-member minimum for future hands.
export const soloOkeyWin = process.env.MEGA_OKEY_SOLO_LEAGUE === '0' ? 0 : 2

export function leagueWinPoints(mode: string, members: number, occupied = members) {
  if (members < 1 || members > 4) return 0
  if (members > 1) return 4 * (members - 1)
  if (mode === 'frekans') return 4
  // A guest, private member or idle player must never be treated as a bot.
  return occupied === 1 && (mode === 'classic' || mode === '101' || mode === 'canak') ? soloOkeyWin : 0
}

// Keep the four physical seat indices, including null for each bot. The
// server computes the result. A bot win counts as a hand but costs no points.
export function leagueChanges(ids: (string | null)[], winner: number, mode: string = 'classic') {
  const members = ids.filter((id): id is string => id !== null)
  const winPoints = leagueWinPoints(mode, members.length)
  if (
    ids.length !== 4 ||
    !winPoints ||
    members.some((id) => !id) ||
    new Set(members).size !== members.length ||
    !Number.isInteger(winner) ||
    winner < -1 ||
    winner > 3
  )
    return null
  return ids.map((id, seat) => {
    if (!id || !ids[winner]) return 0
    return seat === winner ? winPoints : -4
  })
}

// Eligibility follows the completed hand, independently of the matchmaking
// route. Keep physical indices intact for late joins, guest seats and bot wins.
export function leagueParticipants<T extends { id: string; private?: boolean; guest?: boolean }>(
  seats: (T | null)[],
  acted: ReadonlySet<string>,
) {
  return seats.map((p) => (p && !p.guest && !p.private && acted.has(p.id) ? p : null))
}

// A search owns at most one ticket. Only bot-fill players share its deadline.
// Older clients were promised a casual fallback and cannot lose league points.
type Ticket<M> = { mode: M; until: number | null; mixedLeague: boolean }
type Options<P, M> = {
  eligible: (p: P) => boolean
  blocked: (p: P, q: P) => boolean
  portrait: (p: P) => { name: string; avatar?: string; photo: number }
  start: (players: P[], mode: M, ranked: boolean, unscored?: boolean) => void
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
    const ready: { players: P[]; mode: M; ranked: boolean; unscored: boolean }[] = []
    let next = Infinity
    for (const group of groups()) {
      const { players, mode, until } = group
      const full = players.length === 4
      if (!full && (until === null || until > now)) {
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
      const seated = full ? players : players.filter((p) => tickets.get(p)!.until !== null)
      const ranked = full || (seated.length >= 2 && seated.every((p) => tickets.get(p)!.mixedLeague))
      // Claim all seats before publishing a single lobby or match update.
      ready.push({
        players: seated,
        mode,
        ranked,
        unscored: !full && seated.some((p) => !tickets.get(p)!.mixedLeague),
      })
      for (const p of seated) tickets.delete(p)
    }
    if (Number.isFinite(next)) alarm = setTimeout(match, Math.max(0, next - Date.now()))
    for (const result of ready) options.start(result.players, result.mode, result.ranked, result.unscored)
  }
  return {
    has: (p: P) => tickets.has(p),
    mode: (p: P) => tickets.get(p)?.mode,
    join(p: P, mode: M, casual: boolean, mixedLeague = false) {
      const prior = tickets.get(p)
      const until = casual ? ((prior?.mode === mode ? prior.until : null) ?? Date.now() + waitMs) : null
      tickets.set(p, { mode, until, mixedLeague })
      match()
    },
    startNow(p: P, mode: M) {
      // Only pull players who opted into bot fill in this compatible group.
      // An old tap cannot create a table after cancellation or a full match.
      const group = groups().find((g) => g.mode === mode && g.players.includes(p))
      if (!group) return false
      const seated = group.players.filter((q) => {
        const t = tickets.get(q)!
        return q === p || (t.until !== null && t.mixedLeague)
      })
      for (const q of seated) tickets.delete(q)
      options.start(seated, mode, false, false)
      match()
      return true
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
        instantStart: true,
        count: group.players.length,
        mixedLeague: group.players.every((q) => {
          const t = tickets.get(q)!
          return t.until === null || t.mixedLeague
        }),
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
