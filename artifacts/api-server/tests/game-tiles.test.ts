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
function withRack(indicator: number, rack: number[], mode: 'classic' | 'canak' = 'classic') {
  const game = deal(mode)
  const rest = Array.from({ length: 106 }, (_, i) => i).filter((i) => i !== indicator && !rack.includes(i))
  game.indicator = indicator
  game.wild = jokerFor(indicator)
  game.hands = [rack, rest.splice(0, 14), rest.splice(0, 14), rest.splice(0, 14)]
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
