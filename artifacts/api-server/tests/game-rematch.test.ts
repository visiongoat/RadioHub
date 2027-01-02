import { test } from 'node:test'
import assert from 'node:assert/strict'
import { beginHand, switchScore, completeHand, standings } from '../src/games/tableResults'
import { acquireGameWriter, previousGameWriterBusy } from '../src/games/ownership'
import { closePostgres, getPostgresPool } from '../src/postgres-runtime'

test('table scores follow the player across seats, replacements, series and replayed hands', () => {
  const seat = (id: string) => ({ user: { id } })
  const t: Parameters<typeof completeHand>[0] = {
    seats: [seat('a'), seat('b'), seat('c'), null],
    game: { mode: 'classic', scores: [2, 0, 0, 0], round: 1, winner: 0 },
  }
  completeHand(t)
  completeHand(t)
  assert.equal(t.history?.hands, 1)
  t.game.winner = null
  t.seats[0] = null
  switchScore(t, 0)
  assert.deepEqual(t.game.scores, [0, 0, 0, 0])
  t.game.scores[0] = 2
  t.game.round++
  t.game.winner = 0
  completeHand(t)
  t.game.winner = null
  t.seats[0] = seat('d')
  t.seats[3] = seat('a')
  beginHand(t, false)
  assert.deepEqual(t.game.scores, [0, 0, 0, 2])
  assert.deepEqual(standings(t)?.[3], { points: 2, wins: 1, hands: 1 })
  t.game.round++
  t.game.winner = 3
  t.game.scores[3] += 4
  completeHand(t)
  t.game.winner = null
  beginHand(t, true)
  assert.deepEqual(t.game.scores, [0, 0, 0, 0])
  assert.deepEqual(standings(t)?.[3], { points: 6, hands: 2, wins: 2 })
  assert.equal(JSON.stringify(standings(t)).includes('player:'), false)
  t.game.redeal = true
  t.game.round++
  t.game.winner = -1
  completeHand(t)
  assert.equal(t.history?.hands, 3)
})

test(
  'handover cannot read live hands on two game writers at once',
  { skip: !process.env.PG_TEST_DATABASE_URL },
  async () => {
    const old = process.env.DATABASE_URL
    process.env.DATABASE_URL = process.env.PG_TEST_DATABASE_URL
    try {
      const onLoss = () => assert.fail('unexpected lease loss')
      const probe = await getPostgresPool().connect()
      try {
        await probe.query('CREATE TEMP TABLE game_checkpoints(expires_at timestamptz NOT NULL)')
        const first = await acquireGameWriter(onLoss)
        try {
          await assert.rejects(acquireGameWriter(onLoss, 0), /handover/)
          assert.equal(await previousGameWriterBusy(probe), false, 'lobby only')
          await probe.query("INSERT INTO game_checkpoints VALUES (now()-interval '1 minute')")
          assert.equal(await previousGameWriterBusy(probe), false, 'expired room')
          await probe.query("INSERT INTO game_checkpoints VALUES (now()+interval '55 seconds')")
          assert.equal(await previousGameWriterBusy(probe), true, 'do not switch a live room')
        } finally {
          first()
        }
        // A successful lease transfer also proves the previous session closed.
        const next = await acquireGameWriter(onLoss)
        next()
        for (let i = 0; i < 20 && await previousGameWriterBusy(probe); i++)
          await new Promise((resolve) => setTimeout(resolve, 10))
        assert.equal(await previousGameWriterBusy(probe), false, 'allow crash recovery')
      } finally {
        probe.release(true)
      }
    } finally {
      await closePostgres()
      if (old) process.env.DATABASE_URL = old
      else delete process.env.DATABASE_URL
    }
  },
)
