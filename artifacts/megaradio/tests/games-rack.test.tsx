import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { collect101, deal, declare, plan, type Mode } from '../../api-server/src/games/okey'
import { drawSlot, reconcile, sortedRack, slots } from '../src/games/rackOrder'
import { Tile, TileStack } from '../src/games/visuals'
import { seatProfiles } from '../src/games/seatProfiles'
import { Okey } from '../src/games/Okey'
import { PremiumBadge, PremiumOffer } from '../src/games/PremiumBadge'
import type { Room, Table } from '../src/games/connection'

afterEach(cleanup)

it('keeps printed and wild stones distinct in the rack and in represented melds', () => {
  const { container } = render(
    <>
      <Tile id={12} wild={12} />
      <Tile id={104} wild={12} />
      <Tile id={104} wild={12} represented={12} />
      <Tile id={11} wild={12} />
    </>,
  )
  expect(container.querySelector('.mg-joker')).toHaveTextContent('13OKEY')
  expect(container.querySelector('.mg-printed svg')).toBeInTheDocument()
  expect(container.querySelectorAll('.mg-printed')[1]).toHaveTextContent('13SAHTE')
  expect(container.querySelectorAll('.mg-stone > i')).toHaveLength(1)
})

it.each([20, 48])('lowers the pile from %s stones to a single tile and clears it at zero', (capacity) => {
  const stack = (count: number) => <TileStack count={count} hundred={capacity === 20} />
  const { container, rerender } = render(stack(capacity))
  const layers = () => container.querySelectorAll('.mg-layer').length
  expect(layers()).toBe(5)
  rerender(stack(capacity / 2))
  expect(layers()).toBe(3)
  rerender(stack(1))
  expect(layers()).toBe(0)
  expect(container.querySelector('.mg-remaining')).toHaveTextContent('1')
  rerender(stack(0))
  expect(container.querySelector('.mg-stone')).toBeNull()
})

it('draws near the centre, respects explicit drops and rejects a full destination shelf', () => {
  const rack = Array<number>(slots * 2).fill(-1)
  rack[7] = 3
  rack[9] = 5
  const tap = reconcile(rack, [3, 5, 4])
  expect(tap[8]).toBe(-1)
  expect(tap[slots + 8]).toBe(4)
  expect(reconcile(rack, [3, 5, 4], 8)[8]).toBe(4)
  rack.fill(1, 0, slots)
  expect(drawSlot(rack, 95, 10, 10, 12)).toBe(-1)
  expect(drawSlot(rack, 95, 16, 10, 12)).toBe(slots + 9)
})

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
  const { rerender } = render(badge('/tr?offer=premium_yearly'))
  const link = screen.getByRole('link')
  expect(link).toHaveAttribute('href', '/tr?offer=premium_yearly')
  expect(link).not.toHaveAttribute('target')
  fireEvent.click(link)
  expect(click).not.toHaveBeenCalled()
  rerender(badge(null))
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getAllByAltText('Premium')).toHaveLength(1)
})

it('starts classic runs on the left and leaves loose colours on the second shelf', () => {
  const order = sortedRack([20, 2, 1, 0, 40], 51, 'classic', false)
  expect(order.slice(0, 4)).toEqual([0, 1, 2, -1])
  expect(order.slice(slots, slots + 3)).toEqual([20, -1, 40])
})

it('separates unfinished runs, same ranks and loose tiles in the reported black three hand', () => {
  const hand = [0, 3, 4, 6, 16, 20, 23, 24, 26, 30, 34, 45, 47, 48]
  const row = sortedRack(hand, 29, 'classic', false)
  expect(row.slice(0, 14)).toEqual([3, 4, -1, 23, 24, -1, 47, 48, -1, 0, 26, -1, 6, 45])
  expect(row.slice(16, 23)).toEqual([16, -1, 20, -1, 30, -1, 34])
  const pairs = sortedRack(hand, 29, 'classic', true)
  expect(pairs.slice(0, 9)).toEqual([0, 3, 4, 6, -1, 26, 30, 34, -1])
  expect(pairs.slice(slots, slots + 9)).toEqual([16, 20, 23, 24, -1, 45, 47, 48, -1])
})

it.each<Mode>(['classic', 'canak'])('isolates pairs and packs singles by colour in %s', (mode) => {
  const hand = [7, 59, 3, 10, 13, 14, 16, 18, 19, 23, 24, 28, 41, 47, 48]
  const row = sortedRack(hand, 39, mode, true)
  expect(row.slice(0, 10)).toEqual([7, 59, -1, 3, 10, -1, 41, 47, 48, -1])
  expect(row.slice(slots, slots + 10)).toEqual([13, 14, 16, 18, 19, 23, 24, -1, 28, -1])
  expect(
    sortedRack(
      row.filter((t) => t >= 0),
      39,
      mode,
      true,
    ),
  ).toEqual(row)
})

it('shows own 101 points between turns, opens valid groups in one tap and restores the rack before discarding', () => {
  const g = deal('101')
  g.wild = 51
  g.hands[0] = [10, 11, 12, 23, 24, 25, 36, 37, 38, 1]
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { people: [{ name: 'Ada' }, { name: 'Ece' }], rev: 12 } as Table
  const view = (rev: number) => (
    <Okey
      game={{ ...g, canCollect101: !!g.beforeMelds, beforeMelds: undefined }}
      room={room}
      table={{ ...table, rev }}
      sound={false}
      fast
    />
  )
  g.turn = 1
  const { container, rerender } = render(view(10))
  const meter = () => container.querySelector('.mg-rack-score')
  const order = () => Array.from(container.querySelectorAll('.mg-piece'), (t) => t.getAttribute('aria-label'))
  const button = (name: string) => screen.getByRole('button', { name })
  expect(meter()).toHaveTextContent('108')
  expect(button('Seri aç')).toBeDisabled()
  g.turn = 0
  rerender(view(11))
  expect(button('Çift aç')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Geri topla' })).toBeNull()
  fireEvent.click(button('Çift diz'))
  const sorted = order()
  expect(send).not.toHaveBeenCalled()
  fireEvent.click(button('Seri aç'))
  expect(send).toHaveBeenCalledTimes(1)
  const [action, payload] = send.mock.calls[0]
  expect(action).toBe('open')
  expect(declare(g, payload.groups)).toBe(true)
  expect(g.hands[0]).toEqual([1])
  rerender(view(12))
  expect(meter()).toHaveTextContent(/Kalan\s*2/)
  expect(screen.queryByRole('button', { name: 'Seri aç' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Çift aç' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Seri diz' })).toBeNull()
  expect(container.querySelectorAll('.mg-mini-per b')).toHaveLength(9)
  fireEvent.click(button('Perler · 3'))
  expect(container.querySelectorAll('.mg-melds .mg-stone')).toHaveLength(9)
  fireEvent.click(button('Kapat'))
  fireEvent.click(button('Geri topla'))
  expect(send).toHaveBeenLastCalledWith('collect101', undefined)
  expect(collect101(g)).toBe(true)
  rerender(view(13))
  expect(order()).toEqual(sorted)
  expect(container.querySelector('.mg-mini-per')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Geri topla' })).toBeNull()
})

it('opens five pairs directly even below 101 points', () => {
  const g = deal('101')
  g.wild = 51
  g.hands[0] = [0, 52, 2, 54, 4, 56, 6, 58, 8, 60, 14]
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { people: [{ name: 'Ada' }], rev: 12 } as Table
  render(<Okey game={g} room={room} table={table} sound={false} fast />)
  expect(screen.getByRole('button', { name: 'Çift aç' })).toHaveAccessibleDescription('5 / 5 çift')
  expect(screen.getByRole('button', { name: 'Seri aç' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Çift aç' }))
  expect(send).toHaveBeenCalledTimes(1)
  expect(declare(g, send.mock.calls[0][1].groups)).toBe(true)
  expect(g.opened[0]).toBe('pair')
})

it('offers a joker swap only for the matching tile of a public run', () => {
  const g = deal('101')
  g.wild = 51
  g.hands[0] = [1, 8]
  g.pile = [{ kind: 'run', faces: [0, 1, 2], tiles: [0, 51, 2] }]
  g.opened[0] = 'run'
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { people: [{ name: 'Ada' }], rev: 12 } as Table
  render(<Okey game={g} room={room} table={table} sound={false} fast />)
  expect(screen.queryByRole('button', { name: 'Okeyi al' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'kırmızı 2' }))
  fireEvent.click(screen.getByRole('button', { name: 'Okeyi al' }))
  expect(send).toHaveBeenCalledWith('exchangeJoker', { tile: 1 })
})

it('shows a real Çanak finish without committing a move', () => {
  const g = deal('canak')
  g.wild = 50
  g.hands[0] = [11, 12, 0, 13, 14, 15, 16, 26, 27, 28, 39, 40, 41, 42, 50]
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { people: [{ name: 'Ada' }], rev: 12 } as Table
  render(<Okey game={g} room={room} table={table} sound={false} fast />)
  expect(screen.getByText('Çanağı kır · Okeyi ortaya bırak')).toBeTruthy()
  expect(send).not.toHaveBeenCalled()
})
