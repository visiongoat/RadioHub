import test from 'node:test'
import assert from 'node:assert/strict'
import {
  autoTurn,
  completeSet,
  deal,
  expireTurn,
  isWild,
  jokerFor,
  rank,
  color,
  faceOf,
  takeTile,
  returnSide,
  discard,
  declare,
  attach,
  canakFinish,
  exchangeJoker,
  opening101,
  rack101,
  collect101,
  suggestedAttachment,
  discardOutcome,
  discardPenalty,
} from '../src/games/okey'

test('two copies, including wraparound, and two printed jokers of fixed value', () => {
  for (let id = 0; id < 104; id++) {
    const wild = jokerFor(id)
    assert.equal(color(wild), color(id % 52))
    assert.equal(rank(wild), (rank(id) % 13) + 1)
    assert.deepEqual(
      Array.from({ length: 106 }, (_, i) => i).filter((i) => isWild(i, wild)),
      [wild, wild + 52],
    )
    for (const special of [104, 105]) assert.equal(faceOf(special, wild), wild)
  }
  const g = deal('classic')
  g.hands[0][0] = g.hands[1][0]
  assert.equal(completeSet(g), false)
})
for (const mode of ['classic', '101', 'canak'] as const) {
  test(mode + ': every move preserves all 106 stones', () => {
    let seed = 712
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    for (let n = 0; n < 40; n++) {
      const g = deal(mode, undefined, random)
      const size = mode === '101' ? 21 : 14
      assert.deepEqual(
        g.hands.map((h) => h.length),
        [size + 1, size, size, size],
      )
      assert.equal(completeSet(g), true)
      const first = g.hands[0][0]
      assert.ok(discard(g, first))
      assert.equal(discard(g, first), false)
      if (g.winner !== null) continue
      assert.ok(takeTile(g, true))
      assert.equal(takeTile(g, true), false)
      assert.ok(completeSet(g))
      if (mode === '101') assert.ok(returnSide(g))
      for (let move = 0; g.winner === null; move++) {
        assert.ok(move < 225)
        if (move === 0 || random() < 0.14) expireTurn(g)
        else autoTurn(g)
        assert.ok(completeSet(g), mode + ' deal ' + n + ' turn ' + move)
      }
    }
  })
}

// Make a complete, physically possible deal with exactly the specified first rack.
function withRack(indicator: number, rack: number[], mode: 'classic' | 'canak' | '101' = 'classic') {
  const game = deal(mode)
  const rest = Array.from({ length: 106 }, (_, i) => i).filter((i) => i !== indicator && !rack.includes(i))
  game.indicator = indicator
  game.wild = jokerFor(indicator)
  const size = mode === '101' ? 21 : 14
  game.hands = [rack, rest.splice(0, size), rest.splice(0, size), rest.splice(0, size)]
  game.stock = rest
  assert.ok(completeSet(game))
  return game
}
test('blue 6 makes both blue sevens wild, but neither printed joker substitutes for a missing red 3', () => {
  const ready = [0, 1, 3, 13, 14, 15, 16, 26, 27, 28, 39, 40, 41]
  for (const id of [19, 71, 104, 105]) {
    const g = withRack(18, [...ready, id, 45])
    assert.ok(discard(g, 45))
    assert.equal(g.winner, id < 104 ? 0 : null)
    assert.ok(completeSet(g))
  }
})
test('a printed joker can stand for blue 7 in a blue run but cannot earn a joker finish', () => {
  const run = [0, 1, 2, 3, 13 + 4, 13 + 5, 13 + 7, 26, 27, 28, 39, 40, 41]
  for (const id of [19, 71, 105]) {
    const g = withRack(70, [...run, 104, id], 'canak')
    assert.ok(discard(g, id))
    assert.equal(g.winner, 0)
    assert.equal(!!g.finish?.joker, id < 104)
    assert.equal(!!g.finish?.pot, id < 104)
    assert.equal(g.victory?.last, id)
    assert.ok(completeSet(g))
  }
})

test('a printed indicator is exchanged at a random numbered position, not pushed onto the first rack', () => {
  for (const id of [104, 105]) {
    // Fisher-Yates: exchange only slots zero and id. Pick 90 to replace the printed joker.
    let index = 105
    const g = deal('101', undefined, () => {
      if (!index) return 90 / 104
      return index-- === id ? 0 : 0.99999
    })
    assert.equal(g.indicator, 90)
    assert.equal(g.hands[0][0], 1)
    assert.ok(g.stock.includes(id))
    assert.ok(completeSet(g))
  }
})

test('101 validates the whole declared run even when a shorter joker run scores more', () => {
  const g = deal('101')
  g.wild = 51
  g.opened[0] = 'run'
  g.hands[0] = [51, 1, 103, 3, 10]
  const preview = opening101(g)
  assert.equal(preview?.choice?.used, 4)
  assert.ok(declare(g, [[51, 1, 103, 3]]))
  assert.equal(g.pile[0].tiles.length, 4)
  assert.ok(discard(g, 10))
  assert.equal(g.winner, 0)
})

test('101 rejects wrapping, duplicated IDs, a missing discard and a short opening without mutation', () => {
  const g = deal('101')
  g.wild = 51
  g.hands[0] = [11, 12, 0, 7, 8, 9, 10, 4, 17, 30]
  for (const groups of [
    [[11, 12, 0]],
    [
      [4, 17, 30],
      [7, 8, 9],
      [8, 9, 10],
    ],
    [[7, 8, 9, 10, 11, 12]],
  ]) {
    g.opened[0] = groups.length === 1 && groups[0].length === 6 ? null : 'run'
    const before = structuredClone(g)
    assert.equal(declare(g, groups), false)
    assert.deepEqual(g, before)
  }
  g.opened[0] = 'run'
  g.hands[0] = [4, 17, 30]
  assert.equal(declare(g, [[4, 17, 30]]), false)
})

test('101 preserves a complete 21-tile finish below 101, including from the side, and limits doubling', () => {
  const rack = [0, 1, 2, 3, 4, 5, 6, 13, 14, 15, 16, 17, 18, 19, 26, 27, 28, 29, 30, 31, 32, 12]
  for (const alreadyOpen of [true, false]) {
    const g = deal('101')
    g.wild = 51
    g.hands[0] = [...rack]
    if (alreadyOpen) g.opened[1] = 'run'
    g.pendingSide = 0
    const before = structuredClone(g)
    const preview = opening101(g)
    assert.equal(preview?.score, 84)
    assert.equal(preview?.choice?.used, 21)
    assert.equal(discardOutcome(g, 12, false, true).finish, true)
    assert.equal(discard(g, 0, false, true), false)
    assert.equal(discard(g, 12), false)
    assert.deepEqual(g, before)
    assert.ok(discard(g, 12, false, true))
    assert.equal(g.winner, 0)
    assert.equal(g.pendingSide, undefined)
    assert.equal(g.reason, alreadyOpen ? 'Normal bitiş' : 'Elden bitiş')
    assert.equal(g.scores[0], alreadyOpen ? -101 : -202)
    assert.equal(g.scores[2], alreadyOpen ? 202 : 404)
    assert.equal(g.laid[0].length, 21)
    assert.equal(g.victory?.last, 12)
  }
})

test('101 lets the fourth colour displace the flexible joker in a set without changing its ID', () => {
  const g = deal('101')
  g.wild = 49
  g.opened[0] = 'pair'
  g.pile = [{ kind: 'set', tiles: [5, 18, 49], faces: [5, 18, 31] }]
  g.hands[0] = [57, 31, 39]
  g.pendingSide = 31
  assert.equal(suggestedAttachment(g), 31)
  assert.equal(attach(g, 57), false)
  assert.ok(attach(g, 31))
  assert.deepEqual(g.pile[0], { kind: 'set', tiles: [5, 18, 49, 31], faces: [5, 18, 44, 31] })
  assert.equal(g.pendingSide, undefined)
})

test('101 replays a closed or four-pairs table without losing the starter, hand number or scores', () => {
  for (const allPairs of [false, true]) {
    const g = deal('101')
    g.scores = [-101, 202, 202, 202]
    g.seriesHand = 3
    g.wild = 51
    if (allPairs) {
      g.opened = [null, 'pair', 'pair', 'pair']
      const pairs = [
        [1, 53],
        [3, 55],
        [5, 57],
        [7, 59],
        [9, 61],
      ]
      g.hands[0] = [...pairs.flat(), 12]
      assert.ok(declare(g, pairs))
    } else {
      g.stock = []
      assert.ok(discard(g, g.hands[0][0]))
    }
    assert.equal(g.redeal, true)
    assert.equal(g.winner, -1)
    const next = deal('101', g)
    assert.equal(next.turn, 0)
    assert.equal(next.seriesHand, 3)
    assert.deepEqual(next.scores, [-101, 202, 202, 202])
    assert.equal(next.redeal, undefined)
    assert.ok(completeSet(next))
  }
})

test('Çanak distinguishes an ordinary high ace from seven pairs and a real joker finish', () => {
  const high = [11, 12, 0, 13, 14, 15, 16, 26, 27, 28, 39, 40, 41, 42]
  const pairs = [1, 53, 3, 55, 5, 57, 7, 59, 9, 61, 17, 69, 20, 72]
  for (const [rack, last, crack] of [
    [high, 104, false],
    [pairs, 35, true],
    [high, 50, true],
  ] as const) {
    const g = withRack(49, [...rack, last], 'canak')
    const before = structuredClone(g)
    assert.deepEqual(canakFinish(g), { tile: last, crack })
    assert.deepEqual(g, before)
    assert.ok(discard(g, last, false, true))
    assert.equal(g.winner, 0)
    assert.equal(g.pot, crack ? 0 : 4)
    assert.ok(completeSet(g))
  }
  const bad = withRack(49, [12, 0, 1, ...high.slice(3), 104], 'canak')
  const before = structuredClone(bad)
  assert.equal(canakFinish(bad), null)
  assert.equal(discard(bad, 104, false, true), false)
  assert.deepEqual(bad, before)
})

test('101 server validates suggested physical tiles for automatic openings', () => {
  let seed = 9197
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  let played = 0
  for (let i = 0; i < 500; i++) {
    const g = deal('101', undefined, rand)
    if (i % 2) {
      discard(g, g.hands[0][0])
      assert.ok(takeTile(g, true))
    }
    const before = structuredClone(g)
    const selected = opening101(g, i % 3 === 0)?.choice
    assert.deepEqual(g, before)
    if (!selected) continue
    assert.ok(
      declare(
        g,
        selected.melds.map((m) => m.tiles),
      ),
    )
    assert.equal(g.pendingSide, undefined)
    assert.ok(g.hands[g.turn].length >= 1)
    assert.ok(completeSet(g))
    played++
  }
  assert.ok(played > 10)
})

test('101 counts disjoint melds between turns, then remaining tiles, preserving the side draw on undo', () => {
  // 5–8, 1–3, three 2s, 10–12 and three 13s. The printed joker is a fixed 11.
  const rack = [4, 5, 6, 7, 12, 26, 27, 28, 14, 1, 40, 48, 49, 50, 41, 23, 25, 64, 51, 34, 104]
  const g = withRack(9, [...rack, 101], '101')
  g.discards[3].push(g.hands[0].pop()!)
  g.drawn = false
  g.turn = 1
  assert.equal(rack101(g)?.value, 110)
  assert.equal(rack101(g)?.opening, null)
  g.turn = 0
  assert.ok(takeTile(g, true))
  const before = structuredClone(g)
  const meter = rack101(g)!
  assert.equal(meter.value, 143)
  const groups = meter.opening!.runs!.melds.map((m) => m.tiles)
  assert.ok(declare(g, groups))
  assert.equal(rack101(g)?.value, 25)
  assert.ok(completeSet(g))
  assert.ok(collect101(g))
  assert.deepEqual(g, before)
  assert.equal(discard(g, 41), false)
  assert.ok(returnSide(g))
  assert.equal(rack101(g)?.value, 110)
  assert.ok(takeTile(g, true))
  assert.ok(declare(g, groups))
  assert.ok(discard(g, 41))
  assert.equal(rack101(g)?.value, 22)
  assert.equal(collect101(g), false)
  assert.ok(completeSet(g))
})

test('101 five pairs open independently of series points and can be collected once', () => {
  const g = withRack(
    9,
    [0, 52, 2, 54, 4, 56, 6, 58, 8, 60, 14, 16, 18, 20, 22, 25, 28, 30, 32, 34, 36, 38],
    '101',
  )
  const meter = rack101(g)!
  assert.equal(meter.pairs, 5)
  assert.equal(meter.opening!.runs, null)
  assert.ok(
    declare(
      g,
      meter.opening!.doubles!.melds.map((m) => m.tiles),
    ),
  )
  assert.equal(g.opened[0], 'pair')
  assert.ok(collect101(g))
  assert.equal(collect101(g), false)
  assert.equal(g.hands[0].length, 22)
  assert.ok(completeSet(g))
})

test('101 exchanges only a determined joker after opening, keeping all 106 IDs and contribution records', () => {
  const g = deal('101')
  const used = [50, 0, 51, 2, 1, 25]
  const rest = Array.from({ length: 106 }, (_, i) => i).filter((t) => !used.includes(t))
  g.indicator = 50
  g.wild = 51
  g.pile = [{ kind: 'run', tiles: [0, 51, 2], faces: [0, 1, 2] }]
  g.laid[1] = [0, 51, 2]
  g.opened[1] = 'run'
  g.hands = [[1, 25, ...rest.splice(0, 20)], rest.splice(0, 18), rest.splice(0, 21), rest.splice(0, 21)]
  g.stock = rest
  assert.ok(completeSet(g))
  assert.equal(exchangeJoker(g, 1), false)
  g.opened[0] = 'run'
  g.pendingSide = 25
  const prev = structuredClone(g)
  assert.equal(exchangeJoker(g, 1), false)
  assert.deepEqual(g, prev)
  g.pendingSide = 1
  const beforeSwap = structuredClone(g)
  assert.ok(exchangeJoker(g, 1))
  assert.equal(g.pendingSide, undefined)
  assert.deepEqual(g.pile[0].tiles, [0, 1, 2])
  assert.deepEqual(g.laid, [[1], [0, 2], [], []])
  assert.ok(g.hands[0].includes(51))
  assert.equal(exchangeJoker(g, 1), false)
  assert.ok(completeSet(g))
  assert.ok(attach(g, 3))
  assert.ok(collect101(g))
  assert.deepEqual(g, beforeSwap)
  assert.ok(completeSet(g))
  const set = deal('101')
  set.wild = 51
  set.opened[0] = 'pair'
  set.hands[0] = [26, 35]
  set.pile = [{ kind: 'set', tiles: [0, 13, 51], faces: [0, 13, 26] }]
  set.laid[1] = [0, 13, 51]
  assert.equal(exchangeJoker(set, 26), false)
  assert.ok(attach(set, 26))
  assert.deepEqual(set.pile[0].faces, [0, 13, 39, 26])
})

test('101 permits exactly 101 points and five pairs, never mixes declarations or consumes the final discard', () => {
  const g = deal('101')
  g.wild = 51
  const runs = [
    [10, 11, 12],
    [23, 24, 25],
    [30, 31, 32, 33],
  ]
  // 36 + 36 + 26 = 98. The next opening scores 46 + 36 + 15 + 4 = 101.
  const exactly = [
    [9, 10, 11, 12],
    [23, 24, 25],
    [30, 43, 4],
    [0, 13, 26, 39],
  ]
  g.hands[0] = [...runs.flat(), 1]
  assert.equal(declare(g, runs), false)
  g.hands[0] = [...exactly.flat(), 1]
  assert.equal(declare(g, exactly), true)
  const pairs = [
    [0, 52],
    [1, 53],
    [2, 54],
    [3, 55],
    [4, 56],
  ]
  const h = deal('101')
  h.wild = 51
  h.hands[0] = [...pairs.flat(), 17, 18, 19, 25]
  assert.equal(declare(h, pairs.slice(0, 4)), false)
  assert.ok(declare(h, pairs))
  assert.equal(declare(h, [[17, 18, 19]]), false)
  assert.ok(discard(h, 25))
})

test('101 rejects two runs of different colours packed backwards as one long run', () => {
  const g = deal('101')
  g.wild = 51
  g.opened[0] = 'run'
  g.hands[0] = [15, 14, 13, 12, 11, 10, 30]
  assert.equal(declare(g, [[15, 14, 13, 12, 11, 10]]), false)
  assert.ok(
    declare(g, [
      [15, 14, 13],
      [12, 11, 10],
    ]),
  )
})

test('101 discard warnings agree with the penalty and exclude the finishing tile', () => {
  for (const tile of [3, 51, 10]) {
    const g = deal('101')
    g.wild = 51
    g.opened[0] = 'run'
    g.hands[0] = [tile, 17]
    g.pile = [{ kind: 'run', tiles: [0, 1, 2], faces: [0, 1, 2] }]
    const warning = discardPenalty(g, tile)
    assert.equal(warning, tile === 10 ? 0 : 101)
    assert.ok(discard(g, tile))
    assert.equal(g.penalties[0], warning)
  }
  const h = deal('101')
  h.wild = 51
  h.opened[0] = 'run'
  h.hands[0] = [51]
  assert.equal(discardPenalty(h, 51), 0)
  assert.ok(discard(h, 51))
  assert.equal(h.penalties[0], 0)
})
