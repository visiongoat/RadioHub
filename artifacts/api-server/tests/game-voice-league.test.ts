import assert from 'node:assert/strict'
import test from 'node:test'
import { seatIce } from '../src/games/voice'
import { leagueChanges, leagueParticipants, leagueWinPoints } from '../src/games/leagueQueue'

test('Frekans counts a member playing three bots, never a guest, idle or practice player', () => {
  const members = leagueParticipants(
    [{ id: 'a' }, { id: 'b', guest: true }, { id: 'c' }, null],
    new Set(['a', 'b']),
  )
  const seats = members.map((m) => m?.id ?? null)
  assert.deepEqual(leagueChanges(seats, 0, 'frekans'), [4, 0, 0, 0])
  assert.deepEqual(leagueChanges(seats, 3, 'frekans'), [0, 0, 0, 0])
  assert.equal(leagueWinPoints('classic', 1, 3), 0)
  assert.equal(leagueChanges([null, null, null, null], 0, 'frekans'), null)
  assert.equal(leagueChanges(['a', 'a', null, null], 1, 'frekans'), null)
})

for (const mode of ['classic', '101', 'canak']) {
  test(mode + ' scores one member against three bots and preserves multiplayer awards', () => {
    const solo = [null, 'a', null, null]
    assert.equal(leagueWinPoints(mode, 0, 1), 0)
    assert.equal(leagueWinPoints(mode, 1, 2), 0)
    assert.equal(leagueWinPoints(mode, 1, 1), 2)
    assert.deepEqual(leagueChanges(solo, 1, mode), [0, 2, 0, 0])
    assert.deepEqual(leagueChanges(solo, 2, mode), [0, 0, 0, 0])
    assert.deepEqual(leagueChanges(solo, -1, mode), [0, 0, 0, 0])
    assert.deepEqual(leagueChanges(['a', null, 'b', null], 2, mode), [-4, 0, 4, 0])
    assert.deepEqual(leagueChanges(['a', 'b', 'c', null], 1, mode), [-4, 8, -4, 0])
    assert.deepEqual(leagueChanges(['a', 'b', 'c', 'd'], 3, mode), [-4, -4, -4, 12])
    assert.equal(leagueChanges([null, null, null, null], 0, mode), null)
    assert.equal(leagueChanges(['a', 'a', null, null], 0, mode), null)
    assert.equal(leagueChanges(solo, 4, mode), null)
  })
}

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
  let oldNotified = false
  assert.equal(
    seatIce(
      p,
      () => {
        oldNotified = true
      },
      100,
    ),
    undefined,
  )
  seatIce(p, resolve, 101)
  await promise
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(requests, 1)
  assert.equal(oldNotified, false)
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

test('a burst of relay requests is bounded, deduplicated and drains without another move', async (t) => {
  const backup = { ...process.env }
  t.after(() => {
    process.env = backup
  })
  delete process.env.MEGA_TURN_SECRET
  process.env.MEGA_CF_TURN_ID = 'fixture'
  process.env.MEGA_CF_TURN_TOKEN = 'fixture'
  const gate = Promise.withResolvers<void>()
  let inflight = 0,
    peak = 0,
    calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    peak = Math.max(peak, ++inflight)
    await gate.promise
    inflight--
    return Response.json({
      iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'a', credential: 'b' }],
    })
  })
  const seats = Array.from({ length: 120 }, (_, i) => ({ id: String(i) }))
  const ready = new Set<string>()
  let left = false
  for (const seat of seats)
    for (let i = 0; i < 3; i++)
      seatIce(
        seat,
        () => ready.add(seat.id),
        100,
        () => !(left && seat.id === '99'),
      )
  assert.equal(calls, 32)
  left = true
  gate.resolve()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls, 119)
  assert.equal(peak, 32)
  assert.equal(ready.size, 119)
  assert.ok(!ready.has('99'))
  assert.equal(seatIce(seats[99], undefined, 200), undefined)
})
