import { expect, it, vi } from 'vitest'
import { gameMeasurement } from '../src/games/measurement'
import type { Table } from '../src/games/connection'

function table(people = 1, round = 1, winner: number | null = null) {
  return {
    id: 'private-room-key',
    public: true,
    people: Array.from({ length: 4 }, (_, i) => ({ guest: i === 0, bot: i >= people, name: 'Private' })),
    state: { mode: 'classic', round, winner },
  } as Table
}

it('counts a live seat once per hand, excluding the invite lobby, bots, reconnects and repeated snapshots', () => {
  const sink = vi.fn()
  const metrics = gameMeasurement(sink)
  metrics.update({ ...table(), waiting: true }, false)
  expect(sink).not.toHaveBeenCalled()
  metrics.update(table(), false)
  metrics.update(table(), true)
  const away = table(2)
  away.people[1].awayUntil = Date.now() + 30000
  metrics.update(away, false)
  expect(sink).toHaveBeenCalledTimes(1)
  metrics.update(table(2), false)
  metrics.update(table(3), false)
  metrics.update(table(3, 1, 0), false)
  metrics.update(table(3, 1, 0), false)
  metrics.update(table(3, 2), false)
  expect(sink.mock.calls.map(([name]) => name)).toEqual([
    'game_start', 'game_multiplayer', 'game_end', 'game_start', 'game_multiplayer',
  ])
  expect(sink.mock.calls[0][1]).toEqual({
    screen_name: 'games', game_name: 'classic', game_mode: 'public', human_players: 1, player_type: 'guest',
  })
  expect(sink.mock.calls[2][1].game_result).toBe('win')
})

it('counts watchers separately and handles Frekans winner semantics and newly restored seats', () => {
  const sink = vi.fn()
  const metrics = gameMeasurement(sink)
  metrics.watch('a', 'frekans')
  metrics.watch('a', 'frekans')
  expect(sink.mock.calls.map(([name]) => name)).toEqual(['game_spectate'])
  const cards = { ...table(), state: { round: 1, winner: -1 } } as Table
  metrics.update(cards, false)
  expect(sink.mock.calls[1][1].game_name).toBe('frekans')
  metrics.update({ ...cards, state: { ...cards.state, winner: 2 } }, false)
  expect(sink.mock.calls[2][1].game_result).toBe('loss')
  metrics.leave()
  metrics.update(table(3), true)
  metrics.update(table(3), false)
  expect(sink).toHaveBeenCalledTimes(3)
})
