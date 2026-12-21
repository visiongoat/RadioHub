import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { deal, plan, type Mode } from '../../api-server/src/games/okey'
import { sortedRack, slots } from '../src/games/rackOrder'
import { seatProfiles } from '../src/games/seatProfiles'
import { Okey } from '../src/games/Okey'
import { PremiumBadge, PremiumOffer } from '../src/games/PremiumBadge'
import type { Room, Table } from '../src/games/connection'

afterEach(cleanup)

it.each<Mode>(['classic', '101', 'canak'])(
  'keeps every physical tile and never splits completed groups in %s',
  (mode) => {
    let seed = 41
    for (let i = 0; i < 24; i++) {
      const { hands, wild } = deal(mode, undefined, () => (seed = (seed * 16807) % 2147483647) / 2147483647)
      for (const pairs of [false, true]) {
        const hand = Object.freeze(hands[i % 4]) as number[]
        const sorted = sortedRack(hand, wild, mode, pairs)
        expect(sorted).toHaveLength(2 * slots)
        expect(sorted.filter((t) => t !== -1).sort()).toEqual([...hand].sort())
        for (const { tiles } of plan(hand, wild, mode, pairs).melds) {
          const first = sorted.indexOf(tiles[0])
          expect(sorted.slice(first, first + tiles.length)).toEqual(tiles)
          expect((first % slots) + tiles.length).toBeLessThanOrEqual(slots)
        }
      }
    }
  },
)

it('fits eleven complete pairs and distinguishes printed and true jokers', () => {
  const eleven = Array.from({ length: 11 }, (_, i) => [i, 52 + i]).flat()
  const sorted = sortedRack(eleven, 51, '101', true).filter((t) => t >= 0)
  expect(sorted).toHaveLength(22)
  for (let i = 0; i < 22; i += 2) expect(sorted[i] % 52).toBe(sorted[i + 1] % 52)
  expect(sortedRack([104, 2, 0], 1, 'classic', false).filter((t) => t >= 0)).toEqual([0, 104, 2])
  expect(sortedRack([0, 42, 2], 42, 'classic', false).filter((t) => t >= 0)).toEqual([0, 42, 2])
})

it('sorts locally, preserves the order after a presence update and protects manual selections', () => {
  const g = deal('101')
  g.hands[0] = [2, 0, 52, 1, 6]
  g.wild = 35
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { people: [{ name: 'Ada' }], rev: 12 } as Table
  const game = (viewers: number) => (
    <Okey game={g} room={room} table={{ ...table, viewers }} sound={false} fast />
  )
  const { container, rerender } = render(game(0))
  const order = () =>
    Array.from(container.querySelectorAll('.mg-piece')).map((t) => t.getAttribute('aria-label'))
  fireEvent.click(screen.getByRole('button', { name: 'Seri diz' }))
  expect(order().slice(0, 3)).toEqual(['kırmızı 1', 'kırmızı 2', 'kırmızı 3'])
  fireEvent.click(screen.getByRole('button', { name: 'Çift diz' }))
  rerender(game(1))
  expect(order().slice(0, 2)).toEqual(['kırmızı 1', 'kırmızı 1'])
  fireEvent.click(screen.getByRole('button', { name: 'kırmızı 3' }))
  expect(screen.getByRole('button', { name: 'Çift diz' })).toBeDisabled()
  expect(send).not.toHaveBeenCalled()
})

it('keeps the same named bot seats after rotating spectator and player views', () => {
  const people = [
    { name: 'Selin', photo: -1 },
    { name: 'Bot 1', photo: 1, bot: true },
    { name: 'Bot 2', photo: 2, bot: true },
  ]
  const a = seatProfiles(people)
  expect(a.map((p) => p.name)).toEqual(['Selin', 'Mert', 'Arda'])
  expect(seatProfiles([...people].reverse())).toEqual([...a].reverse())
})

it('only links a visible badge for non-subscribers, without selecting the chat row', () => {
  const click = vi.fn()
  const badge = (offer: string | null) => (
    <PremiumOffer.Provider value={offer}>
      <article onClick={click}>
        <PremiumBadge active />
        <PremiumBadge active={false} />
      </article>
    </PremiumOffer.Provider>
  )
  const { rerender } = render(badge('/tr/premium'))
  const link = screen.getByRole('link')
  expect(link).toHaveAttribute('href', '/tr/premium')
  expect(link).toHaveAttribute('target', '_blank')
  fireEvent.click(link)
  expect(click).not.toHaveBeenCalled()
  rerender(badge(null))
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getAllByAltText('Premium')).toHaveLength(1)
})
