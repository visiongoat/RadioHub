import assert from 'node:assert/strict'
import test from 'node:test'
import { seatIce } from '../src/games/voice'
import { leagueChanges, leagueParticipants } from '../src/games/leagueQueue'

test('Frekans counts a member playing three bots, never a guest, idle or practice player', () => {
  const members = leagueParticipants(
    [{ id: 'a' }, { id: 'b', guest: true }, { id: 'c' }, null],
    new Set(['a', 'b']),
  )
  const seats = members.map((m) => m?.id ?? null)
  assert.deepEqual(leagueChanges(seats, 0, 'frekans'), [4, 0, 0, 0])
  assert.deepEqual(leagueChanges(seats, 3, 'frekans'), [0, 0, 0, 0])
  assert.equal(leagueChanges(seats, 0, 'classic'), null)
  assert.equal(leagueChanges([null, null, null, null], 0, 'frekans'), null)
  assert.equal(leagueChanges(['a', 'a', null, null], 1, 'frekans'), null)
})

test('temporary cloud voice credentials are cached per seat, renewed, and exclude STUN and blocked ports', async (t) => {
  const backup = { ...process.env }
  t.after(() => {
    process.env = backup
  })
  delete process.env.MEGA_TURN_SECRET
  process.env.MEGA_CF_TURN_ID = 'test'
  process.env.MEGA_CF_TURN_TOKEN = 'server-only'
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      iceServers: [
        { urls: ['stun:stun.cloudflare.com:3478'] },
        {
          urls: ['turn:turn.cloudflare.com:53', 'turns:turn.cloudflare.com:443?transport=tcp'],
          username: 'seat' + ++requests,
          credential: 'short',
        },
      ],
    }),
  )
  const p = { id: 'a' }
  const { promise, resolve } = Promise.withResolvers<void>()
  assert.equal(seatIce(p, resolve, 100), undefined)
  seatIce(p, resolve, 101)
  await promise
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(requests, 1)
  assert.equal(seatIce({ id: 'b' }, undefined, 200), undefined)
  assert.deepEqual(seatIce(p, undefined, 200), [
    { urls: ['turns:turn.cloudflare.com:443?transport=tcp'], username: 'seat1', credential: 'short' },
  ])
  const refreshed = Promise.withResolvers<void>()
  seatIce(p, refreshed.resolve, 800100)
  await refreshed.promise
  assert.equal(seatIce(p, undefined, 901000)?.[0].username, 'seat2')
  assert.equal(seatIce(p, undefined, 1801000), undefined)
})
