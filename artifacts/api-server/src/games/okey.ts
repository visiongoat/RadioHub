// Two physical copies of 52 faces. 104 and 105 are the printed (false) jokers.
export type BotLevel = 'easy' | 'normal' | 'expert'
export type Mode = 'classic' | '101' | 'canak'
export type Meld = { kind: 'set' | 'run' | 'pair'; tiles: number[]; faces: number[] }
export type Plan = { melds: Meld[]; score: number; used: number }
export type Game = {
  mode: Mode
  round: number
  seriesHand: number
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
  const indicator = bag.splice(
    bag.findIndex((t) => t < 104),
    1,
  )[0]
  const wild = jokerFor(indicator)
  const round = (previous?.round ?? 0) + 1,
    turn = (round - 1) % 4
  const hands = names.map((_, i) => bag.splice(0, (mode === '101' ? 21 : 14) + Number(i === turn)))
  return {
    mode,
    round,
    seriesHand: ((previous?.seriesHand ?? 0) % 3) + 1,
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
    scores: previous && previous.seriesHand !== 3 ? [...previous.scores] : [0, 0, 0, 0],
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
// Enumerate legal shapes, then partition by physical tile, so an overlapping set and run
// cannot both claim a tile. Only the bots and final hand checks search the entire hand.
export function plan(
  hand: number[],
  wild: number,
  mode: Mode,
  pair = false,
  keep = false,
  required?: number,
): Plan {
  // Matching copies are interchangeable. Keep adjacent copies next to each other
  // and leave flexible jokers until last, independent of the player's rack order.
  const key = (t: number) => (isWild(t, wild) ? 52 : faceOf(t, wild))
  hand = [...hand].sort((a, b) => key(a) - key(b) || Number(b === required) - Number(a === required))
  const byFace: number[][] = Array.from({ length: 52 }, () => [])
  let joker = 0
  hand.forEach((v, i) => {
    if (isWild(v, wild)) joker |= 1 << i
    else byFace[faceOf(v, wild)].push(i)
  })
  const choices = hand.map(() => [] as { mask: number; meld: Meld; weight: number; score: number }[])
  const unique = new Map<number, number>()
  const need = required === undefined ? 0 : 1 << hand.indexOf(required)
  const candidates = pair ? pairs : patterns
  for (const { kind, faces } of candidates) {
    if (mode === '101' && kind === 'run' && rank(faces[faces.length - 1]) === 1) continue
    let missing = 0
    for (const f of faces) if (!byFace[f].length) missing++
    if (missing > (joker ? 2 : 0)) continue
    const indices: number[] = []
    function match(i: number, mask: number) {
      if (i === faces.length) {
        const score = faces.reduce((s, f) => s + rank(f), 0)
        if ((unique.get(mask) ?? -1) >= score) return
        unique.set(mask, score)
        const weight =
          (mode === '101' && !pair ? score * 64 + faces.length : faces.length * 1024 + score) +
          (mask & need ? 1000000 : 0)
        // attach extends melds in place. Never hand a table a reference to the shared templates.
        const entry = {
          mask,
          weight,
          score,
          meld: { kind, faces: [...faces], tiles: indices.map((ix) => hand[ix]) },
        }
        for (const ix of indices) choices[ix].push(entry)
        return
      }
      for (const ix of byFace[faces[i]])
        if (!(mask & (1 << ix))) {
          indices.push(ix)
          match(i + 1, mask | (1 << ix))
          indices.pop()
        }
      let free = joker & ~mask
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
  type Best = Plan & { weight: number }
  const empty: Best = { weight: 0, used: 0, score: 0, melds: [] }
  const memo = new Map<number, Best>()
  function solve(mask: number): Best {
    if (!mask) return empty
    const cached = memo.get(mask)
    if (cached) return cached
    const bit = mask & -mask
    let best = solve(mask ^ bit)
    for (const c of choices[31 - Math.clz32(bit)]) {
      if ((c.mask & mask) !== c.mask) continue
      const other = solve(mask ^ c.mask),
        weight = other.weight + c.weight
      if (weight > best.weight)
        best = {
          weight,
          used: c.meld.tiles.length + other.used,
          score: other.score + c.score,
          melds: [c.meld, ...other.melds],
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
  return need && result.weight < 1000000 ? empty : result
}

export function remaining(hand: number[], p: Plan) {
  const used = new Set(p.melds.flatMap((m) => m.tiles))
  return hand.filter((t) => !used.has(t))
}
export function ready(g: Game, pair = false, hand = g.hands[g.turn], must?: number) {
  const opened = g.opened[g.turn]
  if (
    g.mode !== '101' ||
    (opened === 'pair' && !pair) ||
    (pair && opened === 'run' && !g.opened.includes('pair'))
  )
    return null
  const p = plan(hand, g.wild, g.mode, pair, true, must)
  return p.used && (opened || (pair ? p.used >= 10 : p.score >= 101 || p.used === 21)) ? p : null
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
}
export function openHand(g: Game, pair = false) {
  if (g.winner !== null || !g.drawn) return false
  const p = ready(g, pair)
  if (!p) return false
  lay(g, p)
  return true
}
// Human 101 players declare their own groups. Never search the rack on their behalf.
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
  if (g.pendingSide !== undefined && !tiles.includes(g.pendingSide)) return false
  if ((!pair && opened === 'pair') || (pair && opened === 'run' && !g.opened.includes('pair'))) return false
  const melds: Meld[] = []
  let score = 0
  for (const group of groups) {
    if ((group.length === 2) !== pair) return false
    const p = plan(group, g.wild, '101', pair)
    if (p.used !== group.length) return false
    // A long declared run is one continuous run, not several unrelated sets.
    if (p.melds.length !== 1) {
      const fixed = group.filter((t) => !isWild(t, g.wild)).map((t) => faceOf(t, g.wild))
      const high = Math.min(color(fixed[0]) * 13 + 12, Math.min(...fixed) + group.length - 1)
      if (new Set(fixed).size !== fixed.length || Math.max(...fixed) > high) return false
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
  lay(g, { melds, score, used: tiles.length })
  delete g.pendingSide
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
export function expireTurn(g: Game) {
  if (g.winner !== null) return
  returnSide(g)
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
    }
  }
  return null
}
export function attach(g: Game, tile: number) {
  const hand = g.hands[g.turn]
  if (g.winner !== null || !g.drawn || !g.opened[g.turn] || hand.length < 2 || !hand.includes(tile))
    return false
  if (g.pendingSide !== undefined && g.pendingSide !== tile) return false
  const e = extension(g, tile)
  if (!e) return false
  delete g.pendingSide
  hand.splice(hand.indexOf(tile), 1)
  g.laid[g.turn].push(tile)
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
  g.drawn = true
  g.last = t
  return true
}
function settle(g: Game, winner: number, pair = false, wild = false) {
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
    const handFinish = winner >= 0 && g.openedAt[winner] === g.moves - 1
    const multiplier = (wild ? 2 : 1) * (handFinish ? 2 : 1) * (pair ? 2 : 1)
    g.scores = g.scores.map((n, i) => {
      const left = g.hands[i].reduce((v, t) => v + (isWild(t, g.wild) ? 101 : rank(faceOf(t, g.wild))), 0)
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
// Also used by web quick play before asking for confirmation. Never mutate the hand here.
export function discardOutcome(g: Game, tile: number, waitForJoker = false) {
  const i = g.turn
  const h = g.hands[i].filter((t) => t !== tile)
  const hundred = g.mode === '101'
  const pairs = hundred ? null : plan(h, g.wild, g.mode, true)
  const pair = hundred ? g.opened[i] === 'pair' : pairs?.used === 14
  const groups = hundred ? null : pair ? pairs : plan(h, g.wild, g.mode)
  const win = hundred ? h.length === 0 : groups?.used === 14
  const joker = isWild(tile, g.wild)
  // A deliberate one-discard choice. It does not expose a winning hand or
  // change 101, a seven-pair win, a joker finish, or the final stock draw.
  const wait =
    waitForJoker && !hundred && !pair && !joker && g.stock.length > 0 && h.some((t) => isWild(t, g.wild))
  return { hundred, pair, groups, joker, finish: win && !wait }
}

export function discard(g: Game, tile: number, waitForJoker = false, finishOnly = false) {
  const i = g.turn,
    h = g.hands[i]
  if (g.winner !== null || g.pendingSide !== undefined || !g.drawn || !h.includes(tile)) return false
  const { hundred, pair, groups, joker, finish } = discardOutcome(g, tile, waitForJoker)
  // A centre drop is an attempt to finish. Never downgrade it to a discard.
  if (finishOnly && !finish) return false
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
    if (hundred && (joker || extension(g, tile))) g.penalties[i] += 101
    if (!g.stock.length || g.moves > 220) settle(g, -1)
    else g.turn = (i + 1) % 4
  }
  return true
}
// Prefer a higher-value finish over keeping the joker for an already complete hand.
function finishWithJoker(g: Game) {
  const h = g.hands[g.turn]
  const joker = h.find((t) => isWild(t, g.wild))
  if (joker === undefined) return false
  const rest = h.filter((t) => t !== joker)
  if (g.mode === '101') {
    if (!rest.length) return discard(g, joker)
    for (const pair of [false, true]) {
      const p = plan(rest, g.wild, g.mode, pair)
      if (
        p.used === rest.length &&
        declare(
          g,
          p.melds.map((m) => m.tiles),
        )
      )
        return discard(g, joker)
    }
    return false
  }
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
  return { tile: options.sort((a, b) => cost(a) - cost(b))[0], wins }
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
    if (!g.drawn && (g.mode !== '101' || !draw(g, true))) draw(g)
  }
  if (finishWithJoker(g)) return
  if (g.mode === '101') {
    while (
      openHand(g) ||
      openHand(g, true) ||
      g.hands[i].some((t) => !isWild(t, g.wild) && attach(g, t)) ||
      g.hands[i].some((t) => isWild(t, g.wild) && attach(g, t))
    ) {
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
