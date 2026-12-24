// Two physical copies of 52 faces. 104 and 105 are the printed (false) jokers.
export type BotLevel = 'easy' | 'normal' | 'expert'
export type Mode = 'classic' | '101' | 'canak'
export type Meld = { kind: 'set' | 'run' | 'pair'; tiles: number[]; faces: number[] }
export type Plan = { melds: Meld[]; score: number; used: number }
export type Game = {
  mode: Mode
  round: number
  seriesHand: number
  starter?: number
  redeal?: boolean
  // Only public tiles. During a 101 game this tracks who laid each tile, including extensions.
  laid: number[][]
  victory?: { groups: Meld[]; last: number; own?: number[] }
  hands: number[][]
  stock: number[]
  discards: number[][]
  indicator: number
  wild: number
  turn: number
  drawn: boolean
  pile: Meld[]
  opened: ('pair' | 'run' | null)[]
  last: number | null
  openedAt: number[]
  winner: number | null
  // Public result of the winning discard. Never infer a bonus from localized text.
  finish?: { joker: boolean; pot: number }
  reason: string
  scores: number[]
  pot: number
  penalties: number[]
  pendingSide?: number
  // Local engine / server only. Public views expose just canCollect101 to the acting seat.
  beforeMelds?: {
    seat: number
    move: number
    hand: number[]
    opened: Game['opened'][number]
    openedAt: number
    laid: number[][]
    pile: Meld[]
    last: number | null
    side?: number
  }
  canCollect101?: boolean
  moves: number
}
export const names = ['Sen', 'Ece', 'Deniz', 'Lina']
export const modes = { classic: 'Klasik Okey', '101': '101 Okey', canak: 'Çanak Okey' }
export const color = (face: number) => Math.floor(face / 13)
export const rank = (face: number) => (face % 13) + 1
export const isWild = (tile: number, wild: number) => tile < 104 && tile % 52 === wild
export const faceOf = (tile: number, wild: number) => (tile >= 104 ? wild : tile % 52)
export function jokerFor(indicator: number) {
  const face = indicator % 52
  return face % 13 === 12 ? face - 12 : face + 1
}

// Only count physical locations. last, pendingSide, laid and victory are
// references to stones already in a hand, discard stack or public meld.
export function completeSet(g: Game) {
  if (g.indicator >= 104 || jokerFor(g.indicator) !== g.wild) return false
  const seen = new Uint8Array(106)
  let count = 0
  if (!Array.isArray(g.hands) || !Array.isArray(g.discards) || !Array.isArray(g.pile)) return false
  for (const tiles of [[g.indicator], g.stock, ...g.hands, ...g.discards, ...g.pile.map((m) => m?.tiles)]) {
    if (!Array.isArray(tiles)) return false
    for (const id of tiles) {
      if (!Number.isInteger(id) || id < 0 || id >= seen.length || seen[id]) return false
      seen[id] = 1
      count++
    }
  }
  return count === seen.length
}

export function deal(mode: Mode, previous?: Game, random = Math.random): Game {
  const bag = Array.from({ length: 106 }, (_, i) => i)
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[bag[i], bag[j]] = [bag[j], bag[i]]
  }
  // If a printed joker is drawn as indicator, exchange it with a uniformly
  // chosen numbered tile. Skipping it would always put it in seat zero.
  let indicator = bag.shift()!
  if (indicator >= 104) {
    const numbered = Math.floor(random() * 104)
    bag[bag.indexOf(numbered)] = indicator
    indicator = numbered
  }
  const wild = jokerFor(indicator)
  const round = (previous?.round ?? 0) + 1,
    repeat = mode === '101' && previous?.redeal === true,
    turn = previous ? ((previous.starter ?? previous.round - 1) + (repeat ? 0 : 1)) % 4 : 0
  const hands = names.map((_, i) => bag.splice(0, (mode === '101' ? 21 : 14) + Number(i === turn)))
  return {
    mode,
    round,
    starter: turn,
    seriesHand: repeat ? previous.seriesHand : ((previous?.seriesHand ?? 0) % 3) + 1,
    laid: names.map(() => []),
    hands,
    stock: bag,
    discards: names.map(() => []),
    indicator,
    wild,
    turn,
    drawn: true,
    pile: [],
    opened: names.map(() => null),
    last: null,
    openedAt: [-1, -1, -1, -1],
    winner: null,
    reason: '',
    scores: previous && (repeat || previous.seriesHand !== 3) ? [...previous.scores] : [0, 0, 0, 0],
    pot: mode === 'canak' ? (previous?.pot ?? 0) + 4 : 0,
    penalties: [0, 0, 0, 0],
    moves: 0,
  }
}
type Pattern = Pick<Meld, 'kind' | 'faces'>
const patterns: Pattern[] = [],
  pairs: Pattern[] = []
for (let n = 0; n < 13; n++) {
  const faces = [0, 13, 26, 39].map((i) => i + n)
  patterns.push({ kind: 'set', faces })
  for (const f of faces) {
    pairs.push({ kind: 'pair', faces: [f, f] })
    patterns.push({ kind: 'set', faces: faces.filter((t) => t !== f) })
    const run = [f]
    for (let i = n + 1; i <= 13; i++) {
      run.push(f - n + (i % 13))
      // Any longer run is two or more legal runs of 3–5. Splitting bounds
      // duplicate-copy permutations while preserving every face and point.
      if (run.length >= 3 && run.length <= 5) patterns.push({ kind: 'run', faces: [...run] })
    }
  }
}
// Only the selected melds are copied to a table. Templates are read-only during search.
const scored = (pattern: Pattern) => ({
  ...pattern,
  score: pattern.faces.reduce((sum, f) => sum + rank(f), 0),
})
const classicShapes = patterns.map(scored)
const hundredShapes = classicShapes.filter(
  ({ kind, faces }) => kind !== 'run' || rank(faces[faces.length - 1]) !== 1,
)
const doubleShapes = pairs.map(scored)

// Enumerate legal shapes, then partition by physical tile, so an overlapping set and run
// cannot both claim a tile. A finish must cover the hand even if a partial plan scores more.
export function plan(
  hand: number[],
  wild: number,
  mode: Mode,
  pair = false,
  keep = false,
  required?: number,
  cover = false,
): Plan {
  // Matching copies are interchangeable. Keep adjacent copies next to each other
  // and leave flexible jokers until last, independent of the player's rack order.
  const key = (t: number) => (isWild(t, wild) ? 52 : faceOf(t, wild))
  hand = [...hand].sort((a, b) => key(a) - key(b) || Number(b === required) - Number(a === required))
  // A hand has at most 22 tiles. Index physical copies by bit, in the same
  // order as the sorted hand. Two identical faces still occupy distinct bits.
  const byFace = Array<number>(52).fill(0)
  let joker = 0,
    jokerCount = 0,
    firstCopies = 0
  for (let i = 0; i < hand.length; i++) {
    const v = hand[i]
    if (i && key(v) === key(hand[i - 1])) firstCopies |= 1 << (i - 1)
    if (isWild(v, wild)) {
      joker |= 1 << i
      jokerCount++
    } else byFace[faceOf(v, wild)] |= 1 << i
  }
  type Choice = {
    mask: number
    skipIfAvailable: number
    shape: (typeof classicShapes)[number]
    tiles: number[]
    weight: number
  }
  const choices: (Choice[] | undefined)[] = new Array(hand.length)
  const unique = new Map<number, number>()
  if (required !== undefined && !hand.includes(required)) return { melds: [], used: 0, score: 0 }
  const need = required === undefined ? 0 : 1 << hand.indexOf(required)
  const candidates = pair ? doubleShapes : mode === '101' ? hundredShapes : classicShapes
  const indices: number[] = []
  shapes: for (const shape of candidates) {
    const { faces, score } = shape
    let missing = 0
    for (let i = 0; i < faces.length; i++) if (!byFace[faces[i]] && ++missing > jokerCount) continue shapes
    if (pair && !joker) {
      const copies = byFace[faces[0]]
      if (!(copies & (copies - 1))) continue
    }
    function match(i: number, mask: number) {
      if (i === faces.length) {
        if ((unique.get(mask) ?? -1) >= score) return
        unique.set(mask, score)
        const weight =
          (mode === '101' && !pair && !cover ? score * 64 + faces.length : faces.length * 1024 + score) +
          (mask & need ? 1000000 : 0)
        // solve always pivots on the lowest remaining bit. A meld cannot
        // match any later pivot once its first tile has already been removed.
        const pivot = 31 - Math.clz32(mask & -mask)
        // Prefer the earlier physical copy while both are available (the
        // required tile sorts first). Still allow both copies within a meld.
        const skipIfAvailable = (mask >>> 1) & firstCopies & ~mask
        const entry = { mask, skipIfAvailable, weight, shape, tiles: indices.map((ix) => hand[ix]) }
        ;(choices[pivot] ??= []).push(entry)
        return
      }
      // Jokers are sorted last. Low bits first preserves natural-copy preference.
      let free = (byFace[faces[i]] | joker) & ~mask
      while (free) {
        const bit = free & -free
        free ^= bit
        indices.push(31 - Math.clz32(bit))
        match(i + 1, mask | bit)
        indices.pop()
      }
    }
    match(0, 0)
  }
  type Best = { weight: number; used: number; score: number; head?: Choice; tail?: Best }
  const empty: Best = { weight: 0, used: 0, score: 0 }
  const memo = new Map<number, Best>()
  function solve(mask: number): Best {
    if (!mask) return empty
    const cached = memo.get(mask)
    if (cached) return cached
    const bit = mask & -mask
    let best = solve(mask ^ bit)
    const options = choices[31 - Math.clz32(bit)]
    if (options)
      for (const c of options) {
        if ((c.mask & mask) !== c.mask || c.skipIfAvailable & mask) continue
        const other = solve(mask ^ c.mask),
          weight = other.weight + c.weight
        if (weight > best.weight)
          best = {
            weight,
            used: c.tiles.length + other.used,
            score: other.score + c.shape.score,
            head: c,
            tail: other,
          }
      }
    memo.set(mask, best)
    return best
  }
  const mask = (1 << hand.length) - 1
  let result = solve(mask)
  if (keep && result.used === hand.length) {
    result = empty
    for (let i = 0; i < hand.length; i++) {
      const alt = solve(mask ^ (1 << i))
      if (alt.weight > result.weight) result = alt
    }
  }
  if (need && result.weight < 1000000) result = empty
  const melds: Meld[] = []
  for (let node: Best | undefined = result; node?.head; node = node.tail) {
    const { shape, tiles } = node.head
    // attach() can extend a meld in place, so never leak template faces.
    melds.push({ kind: shape.kind, faces: [...shape.faces], tiles })
  }
  const { weight, used, score } = result
  const plan = { weight, used, score, melds }
  return plan
}

export function remaining(hand: number[], p: Plan) {
  const used = new Set(p.melds.flatMap((m) => m.tiles))
  return hand.filter((t) => !used.has(t))
}
// Only inspect the active player's rack and public information. Clients
// propose these groups; the server always checks the submitted physical IDs.
function candidate101(g: Game, pair: boolean, hand: number[], must?: number) {
  const best = plan(hand, g.wild, '101', pair, true, must)
  if (pair || best.used === hand.length - 1 || !best.used) return best
  // A joker in a high set can outscore a complete low run.
  const full = plan(hand, g.wild, '101', false, true, must, true)
  return full.used === hand.length - 1 ? full : best
}
function allows101(g: Game, p: Plan, pair: boolean) {
  const opened = g.opened[g.turn]
  if (!p.used) return false
  if (opened) return pair ? g.opened.includes('pair') : opened === 'run'
  return pair ? p.used >= 10 : p.score >= 101 || p.used === 21
}
export function opening101(g: Game, preferPairs = false) {
  if (g.mode !== '101' || !g.drawn || g.winner !== null) return null
  const hand = g.hands[g.turn]
  const runs = candidate101(g, false, hand, g.pendingSide)
  const pairs = candidate101(g, true, hand, g.pendingSide)
  const canRun = allows101(g, runs, false)
  const canPair = allows101(g, pairs, true)
  const choice = canPair && (!canRun || preferPairs) ? pairs : canRun ? runs : null
  return {
    score: runs.score,
    pairs: pairs.melds.length,
    choice,
    pair: choice === pairs,
    runs: canRun ? runs : null,
    doubles: canPair ? pairs : null,
  }
}
// A player's own score remains visible between turns. Never evaluate another
// seat's masked tiles or use another player's side draw as a constraint.
export function rack101(g: Game, seat = 0) {
  if (g.mode !== '101' || g.winner !== null) return null
  const hand = g.hands[seat]
  const opening = seat === g.turn ? opening101(g) : null
  const opened = !!g.opened[seat]
  if (opened) return { opening, opened, value: handPoints101(hand, g.wild), pairs: 0 }
  // An unplayable side draw disables opening, but does not erase existing melds.
  const side = g.turn === seat && g.pendingSide !== undefined
  return {
    opening,
    opened,
    value: opening && (!side || opening.runs) ? opening.score : plan(hand, g.wild, '101').score,
    pairs:
      opening && (!side || opening.doubles) ? opening.pairs : plan(hand, g.wild, '101', true).melds.length,
  }
}
function handPoints101(hand: number[], wild: number) {
  return hand.reduce((sum, t) => sum + (isWild(t, wild) ? 101 : rank(faceOf(t, wild))), 0)
}

// Save one bounded snapshot per turn, after drawing and before the first
// successful table edit. A side draw must still be used or returned after undo.
function remember101(g: Game) {
  if (g.beforeMelds || g.mode !== '101') return
  const i = g.turn
  g.beforeMelds = {
    seat: i,
    move: g.moves,
    hand: [...g.hands[i]],
    opened: g.opened[i],
    openedAt: g.openedAt[i],
    laid: g.laid.map((row) => [...row]),
    pile: g.pile.map((m) => ({ kind: m.kind, tiles: [...m.tiles], faces: [...m.faces] })),
    last: g.last,
    side: g.pendingSide,
  }
}

export function collect101(g: Game) {
  const b = g.beforeMelds,
    i = g.turn
  if (g.mode !== '101' || !g.drawn || g.winner !== null || !b || b.seat !== i || b.move !== g.moves)
    return false
  g.hands[i] = b.hand
  g.opened[i] = b.opened
  g.openedAt[i] = b.openedAt
  g.laid = b.laid
  g.pile = b.pile
  g.last = b.last
  if (b.side !== undefined) g.pendingSide = b.side
  else delete g.pendingSide
  delete g.beforeMelds
  return true
}

export function ready(g: Game, pair = false, hand = g.hands[g.turn], must = g.pendingSide) {
  const opened = g.opened[g.turn]
  if (
    g.mode !== '101' ||
    (opened === 'pair' && !pair) ||
    (pair && opened === 'run' && !g.opened.includes('pair'))
  )
    return null
  const p = candidate101(g, pair, hand, must)
  return allows101(g, p, pair) ? p : null
}
function lay(g: Game, p: Plan) {
  const i = g.turn
  if (!g.opened[i]) {
    g.opened[i] = p.melds[0].kind === 'pair' ? 'pair' : 'run'
    g.openedAt[i] = g.moves
  }
  g.hands[i] = remaining(g.hands[i], p)
  g.pile.push(...p.melds)
  g.laid[i].push(...p.melds.flatMap((m) => m.tiles))
  delete g.pendingSide
  // With 21 tiles, pair players need at least one open run/set to finish.
  if (g.opened.every((kind) => kind === 'pair')) voidDeal(g, 'Herkes çift açtı. El tekrarlanacak.')
}
export function openHand(g: Game, pair = false) {
  if (g.winner !== null || !g.drawn) return false
  const p = ready(g, pair)
  if (!p) return false
  remember101(g)
  lay(g, p)
  return true
}
// Validate both automatic and hand-picked groups, including the final discard reserve.
export function declare(g: Game, groups: number[][]) {
  const i = g.turn,
    hand = g.hands[i]
  if (
    g.mode !== '101' ||
    g.winner !== null ||
    !g.drawn ||
    !Array.isArray(groups) ||
    !groups.length ||
    groups.length > 10
  )
    return false
  if (groups.some((a) => !Array.isArray(a) || a.length < 2 || a.length > 13)) return false
  const tiles = groups.flat(),
    pair = groups[0].length === 2,
    opened = g.opened[i]
  if (
    tiles.length >= hand.length ||
    new Set(tiles).size !== tiles.length ||
    !tiles.every((t) => hand.includes(t))
  )
    return false
  const side = g.pendingSide
  // Identical physical copies are interchangeable, but a printed joker
  // must never pay the obligation to use a real joker (or vice versa).
  if (
    side !== undefined &&
    !tiles.some((t) => t >= 104 === side >= 104 && faceOf(t, g.wild) === faceOf(side, g.wild))
  )
    return false
  if ((!pair && opened === 'pair') || (pair && opened === 'run' && !g.opened.includes('pair'))) return false
  const melds: Meld[] = []
  let score = 0
  for (const group of groups) {
    if ((group.length === 2) !== pair) return false
    const p = plan(group, g.wild, '101', pair, false, undefined, true)
    if (p.used !== group.length) return false
    // A long declared run is one continuous run, not several unrelated sets.
    if (p.melds.length !== 1) {
      const fixed = group.filter((t) => !isWild(t, g.wild)).map((t) => faceOf(t, g.wild))
      const high = Math.min(color(fixed[0]) * 13 + 12, Math.min(...fixed) + group.length - 1)
      if (
        fixed.some((f) => color(f) !== color(fixed[0])) ||
        new Set(fixed).size !== fixed.length ||
        Math.max(...fixed) > high
      )
        return false
      const faces = Array.from({ length: group.length }, (_, n) => high - group.length + 1 + n)
      const jokers = group.filter((t) => isWild(t, g.wild))
      const ordered = faces.map(
        (f) => group.find((t) => !isWild(t, g.wild) && faceOf(t, g.wild) === f) ?? jokers.pop()!,
      )
      melds.push({ kind: 'run', tiles: ordered, faces })
      score += faces.reduce((n, f) => n + rank(f), 0)
    } else {
      melds.push(p.melds[0])
      score += p.score
    }
  }
  if (!opened && (pair ? groups.length < 5 : score < 101 && tiles.length !== 21)) return false
  remember101(g)
  lay(g, { melds, score, used: tiles.length })
  return true
}
export function takeTile(g: Game, side = false) {
  if (g.mode !== '101' || !side) return draw(g, side)
  if (g.drawn || g.winner !== null || neighbor(g) === undefined) return false
  const tile = g.discards[(g.turn + 3) % 4].pop()!
  g.pendingSide = g.last = tile
  g.hands[g.turn].push(tile)
  g.drawn = true
  return true
}
export function returnSide(g: Game) {
  if (g.pendingSide === undefined || g.winner !== null) return false
  const h = g.hands[g.turn],
    ix = h.indexOf(g.pendingSide)
  if (ix < 0) return false
  g.discards[(g.turn + 3) % 4].push(h.splice(ix, 1)[0])
  delete g.pendingSide
  g.last = null
  g.drawn = false
  return true
}
// An empty stock does not cancel the next seat's right to play the discard.
// Only the authoritative engine decides whether that seat has a legal play.
function canUseLastDiscard(g: Game) {
  const tile = neighbor(g)
  if (tile === undefined) return false
  if (g.opened[g.turn] && (extension(g, tile) || fixedJoker(g, tile))) return true
  const hand = [...g.hands[g.turn], tile]
  return !!(ready(g, false, hand, tile) || ready(g, true, hand, tile))
}

export function pass101(g: Game) {
  if (
    g.mode !== '101' ||
    g.winner !== null ||
    g.stock.length ||
    g.drawn ||
    g.pendingSide !== undefined ||
    neighbor(g) === undefined
  )
    return false
  settle(g, -1)
  return true
}

export function expireTurn(g: Game) {
  if (g.winner !== null) return
  returnSide(g)
  if (pass101(g)) return
  if (!g.drawn) draw(g)
  const hand = g.hands[g.turn]
  discard(g, hand[hand.length - 1])
}
function extension(g: Game, tile: number) {
  const f = faceOf(tile, g.wild),
    wild = isWild(tile, g.wild)
  for (const m of g.pile) {
    const first = m.faces[0],
      last = m.faces[m.faces.length - 1]
    if (m.kind === 'run') {
      if (rank(first) > 1 && (wild || first - 1 === f)) return { m, f: first - 1, left: true }
      if (rank(last) < 13 && (wild || last + 1 === f)) return { m, f: last + 1, left: false }
    }
    if (m.kind === 'set' && m.faces.length === 3) {
      const extra = [0, 13, 26, 39].map((x) => x + (first % 13)).find((v) => !m.faces.includes(v))!
      if (wild || f === extra) return { m, f: extra, left: false }
      // A joker in a three-colour set has no fixed suit until the fourth tile.
      const index = m.faces.indexOf(f)
      if (index >= 0 && isWild(m.tiles[index], g.wild))
        return { m, f, left: false, reassign: { index, extra } }
    }
  }
  return null
}
// Only a fixed joker can be exchanged. A three-colour set has two possible
// missing suits. A four-colour set with two jokers is ambiguous too.
export function exchangeableJoker(g: Game, tile: number) {
  const seat = g.turn
  if (
    g.mode !== '101' ||
    g.winner !== null ||
    !g.drawn ||
    !g.opened[seat] ||
    !g.hands[seat].includes(tile) ||
    (g.pendingSide !== undefined && g.pendingSide !== tile)
  )
    return null
  return fixedJoker(g, tile)
}
function fixedJoker(g: Game, tile: number) {
  if (isWild(tile, g.wild)) return null
  const face = faceOf(tile, g.wild)
  for (const meld of g.pile) {
    if (
      meld.kind === 'pair' ||
      (meld.kind === 'set' &&
        (meld.tiles.length !== 4 || meld.tiles.filter((t) => isWild(t, g.wild)).length !== 1))
    )
      continue
    const slot = meld.faces.indexOf(face)
    if (slot >= 0 && isWild(meld.tiles[slot], g.wild)) return { meld, slot }
  }
  return null
}
export function exchangeJoker(g: Game, tile: number) {
  const target = exchangeableJoker(g, tile)
  if (!target) return false
  const { meld, slot } = target
  const joker = meld.tiles[slot]
  const prior = g.laid.find((tiles) => tiles.includes(joker))
  if (!prior) return false
  const hand = g.hands[g.turn]
  remember101(g)
  hand[hand.indexOf(tile)] = joker
  meld.tiles[slot] = tile
  prior.splice(prior.indexOf(joker), 1)
  g.laid[g.turn].push(tile)
  g.last = joker
  delete g.pendingSide
  return true
}
export function discardPenalty(g: Game, tile: number) {
  return g.mode === '101' &&
    g.drawn &&
    g.winner === null &&
    g.pendingSide === undefined &&
    g.hands[g.turn].length > 1 &&
    g.hands[g.turn].includes(tile) &&
    (isWild(tile, g.wild) || extension(g, tile))
    ? 101
    : 0
}
export function suggestedAttachment(g: Game) {
  if (g.mode !== '101' || !g.drawn || g.winner !== null || !g.opened[g.turn]) return undefined
  const hand = g.hands[g.turn]
  if (hand.length < 2) return undefined
  return hand.find(
    (t) => (g.pendingSide === undefined || g.pendingSide === t) && !isWild(t, g.wild) && extension(g, t),
  )
}
export function attach(g: Game, tile: number) {
  const hand = g.hands[g.turn]
  if (g.winner !== null || !g.drawn || !g.opened[g.turn] || hand.length < 2 || !hand.includes(tile))
    return false
  if (g.pendingSide !== undefined && g.pendingSide !== tile) return false
  const e = extension(g, tile)
  if (!e) return false
  remember101(g)
  delete g.pendingSide
  hand.splice(hand.indexOf(tile), 1)
  g.laid[g.turn].push(tile)
  if (e.reassign) e.m.faces[e.reassign.index] = e.reassign.extra
  if (e.left) {
    e.m.faces.unshift(e.f)
    e.m.tiles.unshift(tile)
  } else {
    e.m.faces.push(e.f)
    e.m.tiles.push(tile)
  }
  return true
}
export function neighbor(g: Game) {
  const pile = g.discards[(g.turn + 3) % 4]
  return pile[pile.length - 1]
}
export function draw(g: Game, side = false) {
  if (g.drawn || g.winner !== null) return false
  const h = g.hands[g.turn],
    t = side ? neighbor(g) : g.stock[g.stock.length - 1]
  if (t === undefined) return false
  if (side && g.mode === '101') {
    const hand = [...h, t]
    const p = ready(g, false, hand, t) || ready(g, true, hand, t)
    if (p) {
      h.push(t)
      lay(g, p)
    } else if (g.opened[g.turn] && extension(g, t)) {
      h.push(t)
      g.drawn = true
      attach(g, t)
    } else return false
  } else h.push(t)
  if (side) g.discards[(g.turn + 3) % 4].pop()
  else g.stock.pop()
  if (g.winner !== null) return true
  g.drawn = true
  g.last = t
  return true
}
function voidDeal(g: Game, reason: string) {
  g.winner = -1
  delete g.beforeMelds
  g.redeal = true
  g.reason = reason
  g.drawn = false
}
function settle(g: Game, winner: number, pair = false, wild = false) {
  if (g.mode === '101' && winner < 0 && !g.stock.length && g.opened.every((v) => !v))
    return voidDeal(g, 'Kimse açmadı. El tekrarlanacak.')
  g.winner = winner
  const crack = pair || wild,
    factor = (pair ? 2 : 1) * (wild ? 2 : 1)
  if (winner >= 0 && (wild || (g.mode === 'canak' && crack))) {
    g.finish = { joker: wild, pot: g.mode === 'canak' ? g.pot : 0 }
  }
  g.reason =
    winner < 0
      ? g.stock.length
        ? 'Hamle sınırına ulaşıldı'
        : 'Taşlar bitti'
      : wild
        ? 'Okeyle bitiş'
        : pair
          ? 'Çifte bitiş'
          : 'Normal bitiş'
  if (g.mode === '101') {
    const handFinish =
      winner >= 0 &&
      g.openedAt[winner] === g.moves - 1 &&
      g.opened.every((kind, seat) => seat === winner || !kind)
    if (handFinish) g.reason = wild ? 'Elden okeyle bitiş' : 'Elden bitiş'
    const multiplier = (wild ? 2 : 1) * (handFinish ? 2 : 1) * (pair ? 2 : 1)
    g.scores = g.scores.map((n, i) => {
      const left = handPoints101(g.hands[i], g.wild)
      return (
        n +
        g.penalties[i] +
        multiplier * (i === winner ? -101 : !g.opened[i] ? 202 : left * (g.opened[i] === 'pair' ? 2 : 1))
      )
    })
  } else if (winner >= 0) {
    g.scores[winner] += factor * 2
    if (g.mode === 'canak' && crack) {
      g.scores[winner] += g.pot
      g.reason += ' · Çanak kırıldı! +' + g.pot
      g.pot = 0
    }
  }
}
// Prefer breaking the pot. Leave the suggested discard on the rack until
// the player acts, even when the opening deal already wins.
export function canakFinish(g: Game) {
  if (g.mode !== 'canak' || !g.drawn || g.winner !== null) return null
  const hand = g.hands[g.turn]
  if (hand.length !== 15) return null
  const joker = hand.find((t) => isWild(t, g.wild))
  if (joker !== undefined && discardOutcome(g, joker).finish) return { tile: joker, crack: true }
  for (const pair of [true, false]) {
    const p = plan(hand, g.wild, g.mode, pair, true)
    if (p.used === 14) return { tile: remaining(hand, p)[0], crack: pair }
  }
  return null
}

// A deliberate centre drop can declare an entire 101 hand. It cannot
// silently extend someone else's meld or consume the chosen last tile.
function closing101(g: Game, rest: number[]) {
  if (!rest.length || (g.pendingSide !== undefined && !rest.includes(g.pendingSide))) return null
  for (const pair of [false, true]) {
    const p = plan(rest, g.wild, '101', pair, false, undefined, true)
    if (p.used === rest.length && allows101(g, p, pair)) return p
  }
  return null
}

// Also used by quick play before asking for confirmation. Never mutate the hand here.
export function discardOutcome(g: Game, tile: number, waitForJoker = false, finishOnly = false) {
  const i = g.turn
  const h = g.hands[i].filter((t) => t !== tile)
  const hundred = g.mode === '101'
  const pairs = hundred ? null : plan(h, g.wild, g.mode, true)
  const pair = hundred ? g.opened[i] === 'pair' : pairs?.used === 14
  const groups = hundred ? null : pair ? pairs : plan(h, g.wild, g.mode)
  const closing = hundred && finishOnly ? closing101(g, h) : null
  const win = hundred ? h.length === 0 || !!closing : groups?.used === 14
  const joker = isWild(tile, g.wild)
  // A deliberate one-discard choice. It does not expose a winning hand or
  // change 101, a seven-pair win, a joker finish, or the final stock draw.
  const wait =
    waitForJoker && !hundred && !pair && !joker && g.stock.length > 0 && h.some((t) => isWild(t, g.wild))
  const legal =
    g.winner === null && g.drawn && g.hands[i].includes(tile) && (g.pendingSide === undefined || !!closing)
  return { hundred, pair, groups, joker, closing, finish: legal && win && !wait }
}

export function discard(g: Game, tile: number, waitForJoker = false, finishOnly = false) {
  const i = g.turn
  if (g.winner !== null || !g.drawn || !g.hands[i].includes(tile)) return false
  if (g.pendingSide !== undefined && !finishOnly) return false
  const { hundred, pair, groups, joker, finish, closing } = discardOutcome(g, tile, waitForJoker, finishOnly)
  // A centre drop is an attempt to finish. Never downgrade it to a discard.
  if (finishOnly && !finish) return false
  delete g.beforeMelds
  if (closing) lay(g, closing)
  if (!finish && hundred) g.penalties[i] += discardPenalty(g, tile)
  const h = g.hands[i]
  h.splice(h.indexOf(tile), 1)
  g.discards[i].push(tile)
  g.moves++
  g.drawn = false
  g.last = null
  if (finish) {
    // Capture only the winning combination, never the other racks. In 101
    // show public melds the winner contributed to, including the other players' extensions.
    const own = g.laid[i]
    g.victory = hundred
      ? { groups: g.pile.filter((m) => m.tiles.some((t) => own.includes(t))), last: tile, own }
      : { groups: groups!.melds, last: tile }
    settle(g, i, pair, joker)
  } else {
    if (g.moves > 220 || (!g.stock.length && g.mode !== '101')) settle(g, -1)
    else {
      g.turn = (i + 1) % 4
      if (!g.stock.length && !canUseLastDiscard(g)) settle(g, -1)
    }
  }
  return true
}
// Prefer a higher-value finish over keeping the joker for an already complete hand.
function finishWithJoker(g: Game) {
  const h = g.hands[g.turn]
  const joker = h.find((t) => isWild(t, g.wild))
  if (joker === undefined) return false
  if (g.mode === '101') return discard(g, joker, false, true)
  const rest = h.filter((t) => t !== joker)
  if (plan(rest, g.wild, g.mode).used === 14 || plan(rest, g.wild, g.mode, true).used === 14)
    return discard(g, joker)
  return false
}

// The same decision is used when considering a public discard and when playing.
// Never simulate a stock draw: its face is unknown until after the choice.
function chooseDiscard(g: Game, level: BotLevel, h: number[], last: number | null) {
  const i = g.turn
  const runs = plan(h, g.wild, g.mode, false, true)
  const doubles = plan(h, g.wild, g.mode, true, true)
  const best = doubles.used > runs.used || (doubles.used === 14 && g.mode !== '101') ? doubles : runs
  const free = remaining(h, best)
  const wins = g.mode === '101' ? h.length === 1 : best.used === 14
  if (wins) return { tile: free[0], wins }
  // A preferred partition may leave nothing but a joker or a 101 penalty
  // tile free. Break a meld if needed instead of paying an avoidable penalty.
  const safe = (t: number) => !isWild(t, g.wild) && !(g.mode === '101' && extension(g, t))
  let options = free.filter(safe)
  if (!options.length) options = h.filter(safe)
  if (!options.length) options = h.filter((t) => !isWild(t, g.wild))
  if (!options.length) options = free
  // Use only public discards and the bot's own rack. At expert level avoid
  // feeding the next player useful tiles and avoid giving away pairs early.
  const nextDiscards = g.discards[(i + 1) % 4]
  const cost = (t: number) =>
    (last === t ? 2 : 0) +
    (level === 'easy' ? 0 : free.reduce((n, x) => n + (x === t ? 0 : affinity(g, t, x)), 0)) +
    (level === 'expert'
      ? (h.some((x) => x !== t && faceOf(x, g.wild) === faceOf(t, g.wild)) ? 2 : 0) -
        (nextDiscards.some((x) => faceOf(x, g.wild) === faceOf(t, g.wild)) ? 1.5 : 0)
      : 0) +
    rank(faceOf(t, g.wild)) * (g.mode === '101' && !g.opened[i] && g.stock.length > 8 ? 0.14 : -0.04)
  // Only the minimum is needed. Keep the first candidate in case of a tie.
  let tile = options[0],
    minimum = Infinity
  for (const candidate of options) {
    const value = cost(candidate)
    if (value < minimum) {
      tile = candidate
      minimum = value
    }
  }
  return { tile, wins }
}

export function autoTurn(g: Game, level: BotLevel = 'normal') {
  if (g.winner !== null) return
  returnSide(g)
  const i = g.turn,
    before = g.hands[i],
    prev = neighbor(g)
  const joker = g.mode === 'canak' ? before.find((t) => isWild(t, g.wild)) : undefined
  const waiting = !g.drawn && joker !== undefined && plan(before, g.wild, g.mode).used === 14
  let choice: ReturnType<typeof chooseDiscard> | undefined
  if (!g.drawn) {
    if (prev !== undefined && g.mode !== '101') {
      const proposed = [...before, prev]
      const side = chooseDiscard(g, level, proposed, prev)
      const natural =
        waiting &&
        (plan(
          proposed.filter((t) => t !== joker),
          g.wild,
          g.mode,
        ).used === 14 ||
          plan(
            proposed.filter((t) => t !== joker),
            g.wild,
            g.mode,
            true,
          ).used === 14)
      // A guaranteed win or real joker takes priority over difficulty and
      // the periodic stock draw used to stop endless side exchanges.
      const useful =
        g.moves % 5 !== 0 &&
        (level !== 'easy' || g.moves % 3 !== 0) &&
        before.some((t) => affinity(g, prev, t) >= 2 || faceOf(prev, g.wild) === faceOf(t, g.wild))
      const keep = side.tile !== prev && faceOf(side.tile, g.wild) !== faceOf(prev, g.wild)
      if (waiting ? natural : isWild(prev, g.wild) || (keep && (side.wins || useful))) {
        if (draw(g, true)) choice = side
      }
    }
    // A side draw in 101 is legal only when immediately used on the table.
    if (!g.drawn && (g.mode !== '101' || !draw(g, true))) {
      // A fixed joker exchange can be the only legal use of the last discard.
      if (g.mode === '101' && !g.stock.length) {
        if (prev === undefined || !fixedJoker(g, prev) || !takeTile(g, true) || !exchangeJoker(g, prev)) {
          returnSide(g)
          pass101(g)
          return
        }
      } else draw(g)
    }
  }
  if (g.winner !== null || finishWithJoker(g)) return
  if (g.mode === '101') {
    while (
      openHand(g) ||
      openHand(g, true) ||
      g.hands[i].some((t) => !isWild(t, g.wild) && attach(g, t)) ||
      g.hands[i].some((t) => isWild(t, g.wild) && attach(g, t))
    ) {
      if (g.winner !== null) return
      // Attach natural tiles first to reserve a possible joker finish.
      if (finishWithJoker(g)) return
    }
  }
  choice ??= chooseDiscard(g, level, g.hands[i], g.last)
  // In Çanak wait at most one round for a natural replacement.
  const wait =
    !waiting && g.mode === 'canak' && level !== 'easy' && g.stock.length > (level === 'expert' ? 12 : 22)
  discard(g, choice.tile, wait)
}
function affinity(g: Game, a: number, b: number) {
  if (isWild(a, g.wild)) return 5
  const x = faceOf(a, g.wild),
    y = faceOf(b, g.wild)
  if (x === y) return 1
  if (rank(x) === rank(y)) return 2
  return color(x) === color(y) ? Math.max(0, 3 - Math.abs(x - y)) : 0
}
