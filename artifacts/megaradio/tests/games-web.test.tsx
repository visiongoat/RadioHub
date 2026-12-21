import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Okey } from '../src/games/Okey'
import { targets } from '../src/games/Frekans'
import { leaderboard, type League } from '../src/games/league'
import {
  dealtOrder,
  moveSpan,
  contiguousGroup,
  rackTarget,
  discardTarget,
  cancelled,
} from '../src/games/rackOrder'
import { deal } from '../../api-server/src/games/okey'
import type { Room, Table, Cards } from '../src/games/connection'

afterEach(cleanup)
it('restricts quick discards to the player turn and preserves keyboard selection', () => {
  const g = deal('classic')
  g.wild = 4
  g.hands[0] = [0, 4, 56, 104]
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { people: [{ name: 'Ada' }, { name: 'Ege' }] } as Table
  const { rerender } = render(<Okey game={g} room={room} table={table} sound={false} fast />)
  const first = screen.getByRole('button', { name: 'kırmızı 1' })
  fireEvent.click(first, { detail: 0 })
  expect(first.getAttribute('aria-pressed')).toBe('true')
  expect(send).not.toHaveBeenCalled()
  fireEvent.keyDown(first, { key: 'Enter' })
  expect(send).toHaveBeenCalledWith('discard', { tile: 0, waitForJoker: false })
  rerender(<Okey game={{ ...g, turn: 1 }} room={room} table={{ ...table }} sound={false} fast />)
  fireEvent.keyDown(first, { key: 'Delete' })
  expect(send).toHaveBeenCalledTimes(1)
})
it('moves only a held group, keeps the adjacent shelf fixed, and distinguishes cancel from throw', () => {
  const order = dealtOrder([1, 2, 3, 4, 5, 6])
  const from = order.indexOf(2)
  expect(contiguousGroup(order, from)).toEqual([1, 2, 3])
  const next = moveSpan(order, from, 15, contiguousGroup(order, from))
  expect(next.slice(13, 16)).toEqual([1, 2, 3])
  expect(next.slice(16)).toEqual(order.slice(16))
  expect(rackTarget(order, from, 0, -110, 44, 55, false)).toBe(discardTarget)
  expect(rackTarget(order, from, 0, 180, 44, 55, false)).toBe(cancelled)
})
it('restricts Frekans bonus plays to matching numbers or colors on the bonus lane', () => {
  const g = {
    lanes: [
      { n: 2, c: 1 },
      { n: 7, c: 2 },
    ],
    bonus: -1,
  } as Cards
  expect(targets(g, { id: 5, c: 2, n: 3 })).toEqual([0, 1])
  expect(targets({ ...g, bonus: 1 }, { id: 5, c: 2, n: 3 })).toEqual([1])
  expect(targets({ ...g, bonus: 1 }, { id: 7, fx: 'dj' })).toEqual([])
})
it('filters league standings by ranked country and social graph, excluding samples and hidden players', () => {
  const players = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({
    id,
    name: id,
    private: id === 'd',
    sample: id === 'e',
    country: 'TR',
    stats: { classic: { country: i === 1 ? 'GB' : 'TR', points: i * 4, wins: i, games: 10 } },
  }))
  const data = { me: 'a', people: players, follows: ['b'], fans: [] } as unknown as League
  expect(leaderboard(data, 'classic', 'world').map((r) => r.person.id)).toEqual(['c', 'b', 'a'])
  expect(leaderboard(data, 'classic', 'country').map((r) => r.person.id)).toEqual(['c', 'a'])
  expect(leaderboard(data, 'classic', 'friends').map((r) => r.person.id)).toEqual(['b', 'a'])
  expect(leaderboard(data, '101', 'world')).toEqual([])
})

it('commits dragged tiles directly, without changing their base coordinates during preview', () => {
  const g = deal('classic')
  g.hands[0] = [0, 1, 2, 3, 4, 5]
  g.wild = 10
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { rev: 4, people: [{ name: 'Ada' }] } as Table
  const { container } = render(<Okey game={g} room={room} table={table} sound={false} fast />)
  const shelf = container.querySelector<HTMLElement>('.mg-slots')!
  shelf.getBoundingClientRect = () => ({ width: 800, height: 140, left: 0, top: 0, x: 0, y: 0 }) as DOMRect
  const tile = shelf.querySelector<HTMLElement>('[data-slot="6"]')!
  const neighbour = shelf.querySelector<HTMLElement>('[data-slot="22"]')!
  tile.setPointerCapture = vi.fn()
  function pointer(type: string, x: number, y: number) {
    const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
    Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true } })
    fireEvent(tile, e)
  }
  pointer('pointerdown', 325, 35)
  pointer('pointermove', 325, 105)
  expect(tile).toHaveClass('moving')
  expect(shelf).toHaveClass('sorting')
  expect(neighbour.style.top).toBe('50%')
  expect(neighbour.style.transform).toContain('translate3d')
  pointer('pointerup', 325, 105)
  expect(tile).not.toHaveClass('moving')
  expect(shelf).not.toHaveClass('sorting')
  expect(tile).toHaveAttribute('data-slot', '22')
  expect(tile.style.top).toBe('50%')
  expect(neighbour.style.transform).toBe('')
  pointer('pointerdown', 325, 105)
  pointer('pointermove', 625, 35)
  pointer('pointercancel', 625, 35)
  expect(tile).toHaveAttribute('data-slot', '22')
  expect(send).not.toHaveBeenCalled()
})

it('keeps the intended draw slot through unrelated seat updates and releases on acknowledgement', () => {
  const g = deal('classic')
  g.hands[0] = [0, 1, 2]
  g.drawn = false
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { rev: 3, people: [{ name: 'Ada' }] } as Table
  const ui = (game: typeof g, rev: number) => (
    <Okey game={game} room={room} table={{ ...table, rev }} sound={false} fast />
  )
  const { container, rerender } = render(ui(g, 3))
  const shelf = container.querySelector<HTMLElement>('.mg-slots')!
  shelf.getBoundingClientRect = () => ({ width: 800, height: 140, x: 0, y: 0 }) as DOMRect
  const stock = container.querySelector<HTMLElement>('.mg-stock')!
  stock.setPointerCapture = vi.fn()
  for (const [type, x, y] of [
    ['pointerdown', 400, -100],
    ['pointermove', 55, 90],
    ['pointerup', 55, 90],
  ] as const) {
    const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
    Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true } })
    fireEvent(stock, e)
  }
  expect(send).toHaveBeenCalledWith('draw', { side: false })
  rerender(ui(g, 3))
  expect(stock).toHaveClass('moving')
  rerender(ui({ ...g, hands: [[0, 1, 2, 4]], drawn: true, last: 4 }, 4))
  expect(stock).not.toHaveClass('moving')
  expect(shelf.querySelector('.fresh')).toHaveAttribute('data-slot', '17')
})
