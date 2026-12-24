// Server-only keys. Never send account ids, or the inactive roster, to clients.
type Entry = { points: number; hands: number; wins: number; series: number }
export type TableHistory = { completed: number; hands: number; rows: Record<string, Entry> }
type Table = {
  seats: ({ user: { id: string } } | null)[]
  game: { mode: string; scores: number[]; round: number; winner: number | null; redeal?: boolean }
  history?: TableHistory
}
const key = (t: Table, seat: number) => (t.seats[seat] ? 'player:' + t.seats[seat]!.user.id : 'bot:' + seat)
const empty = (): Entry => ({ points: 0, hands: 0, wins: 0, series: 0 })

// The newly occupied chair keeps the rack, never the previous occupant's score.
export function switchScore(t: Table, seat: number) {
  if (t.game.winner !== null) return
  t.game.scores[seat] = t.history?.rows[key(t, seat)]?.series ?? 0
}

export function completeHand(t: Table) {
  const g = t.game
  if (g.winner === null || g.mode === 'frekans') return
  const h: TableHistory = (t.history ??= { completed: 0, hands: 0, rows: {} })
  if (h.completed >= g.round) return
  h.completed = g.round
  if (g.redeal) return
  h.hands++
  t.seats.forEach((_, i) => {
    const id = key(t, i)
    const row = h.rows[id] ?? empty()
    row.points += g.scores[i] - row.series
    row.hands++
    row.wins += Number(g.winner === i)
    row.series = g.scores[i]
    // Keep only recent players at long-running public tables.
    delete h.rows[id]
    h.rows[id] = row
  })
  const ids = Object.keys(h.rows)
  for (const id of ids.slice(0, Math.max(0, ids.length - 64))) delete h.rows[id]
}

export function beginHand(t: Table, resetSeries: boolean) {
  if (resetSeries && t.history) {
    for (const row of Object.values(t.history.rows)) row.series = 0
  }
  t.seats.forEach((_, i) => switchScore(t, i))
}

export function standings(t: Table) {
  const h = t.history
  if (!h) return
  return t.seats.map((_, i) => {
    const { points, hands, wins } = h.rows[key(t, i)] ?? empty()
    return { points, hands, wins }
  })
}
