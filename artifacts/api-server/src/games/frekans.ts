import engine from './frekans-engine.cjs'
export type CardHand = {
  mode: 'frekans'
  turn: number
  round: number
  seriesHand: number
  scores: number[]
  moves: number
  winner: number | null
  raw: ReturnType<typeof engine.newGame>
  event?: ReturnType<typeof engine.play>
  radar?: number
}
export function dealCards(old?: CardHand): CardHand {
  const round = (old?.round ?? 0) + 1
  const raw = engine.newGame(round, old?.scores ?? [0, 0, 0, 0], false)
  raw.turn = (round - 1) % 4
  return {
    mode: 'frekans',
    raw,
    turn: raw.turn,
    round,
    seriesHand: 1,
    scores: raw.scores,
    moves: 0,
    winner: null,
  }
}
export function playCards(g: CardHand, action?: unknown, automatic = false) {
  // Revealing the top cards commits this turn to a Signal play. A timeout
  // after the reveal must also consume the card rather than grant a free peek.
  let move = action
  if (g.radar === g.turn) {
    const cards = g.raw.hands[g.turn].filter((c) => c.fx === 'radar')
    if (automatic) move = { id: cards[0]?.id, keep: g.raw.deck[0]?.id }
    if (!cards.some((c) => c.id === (move as { id?: number } | undefined)?.id)) return false
  } else if (automatic) move = engine.bot(g.raw)
  const e = engine.play(g.raw, move)
  if (!e) return false
  g.event = e
  delete g.radar
  g.turn = g.raw.turn
  g.moves = g.raw.move
  g.winner = g.raw.winner < 0 ? null : g.raw.winner
  return true
}
export function cardView(g: CardHand, seat: number) {
  const s = g.raw
  const relative = (v: number) => (v < 0 ? -1 : (v + 4 - seat) % 4)
  const rotate = <T>(a: T[]) => a.slice(seat).concat(a.slice(0, seat))
  const event = g.event
  return {
    ...s,
    turn: relative(s.turn),
    winner: relative(s.winner),
    used: [],
    deck: g.radar === seat && seat === g.turn ? s.deck.slice(0, 3) : [],
    hands: rotate(s.hands.map((h, i) => (i === seat ? h : Array(h.length).fill(null)))),
    mixes: rotate(s.mixes),
    scores: rotate(s.scores),
    history: s.history.map((h) => ({ ...h, who: relative(h.who) })),
    event: event
      ? { ...event, who: relative(event.who), gained: event.who === seat ? event.gained : undefined }
      : undefined,
  }
}
