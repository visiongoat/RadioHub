import { OkeyResult } from '../src/games/OkeyResult'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { GameTable } from '../src/games/GameTable'
import { voiceIndicators } from '../src/games/voiceMeter'
import { Clock } from '../src/games/Clock'
import { TableVoice } from '../src/games/TableVoice'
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

it.each(['classic', '101', 'canak'])('renders the %s friend lobby before scores exist', (mode) => {
  const send = vi.fn()
  const room = { online: true, subscribe: () => () => {}, friends: [], send } as unknown as Room
  const table = {
    id: 'waiting',
    state: { mode, round: 1, winner: null },
    waiting: true,
    host: false,
    public: false,
    seated: 2,
    people: [{ id: 'one', name: 'Ali' }, { id: 'two', name: 'Ada' }, {}, {}],
  } as unknown as Table
  const { container } = render(
    <GameTable
      table={table}
      room={room}
      controls={null}
      expanded={false}
      immersive={false}
      mutedSeats={new Set()}
      toggleSeat={vi.fn()}
      indicators={voiceIndicators()}
    />,
  )
  expect(container.querySelector('.mg-rack, .mg-rotate')).toBeNull()
  expect(screen.queryByText('1. el')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Hazırım' }))
  expect(send).toHaveBeenCalledWith('prepare', { ready: true })
})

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
it.each(['classic', 'canak'] as const)('only confirms a winning one-tap discard in %s', (mode) => {
  const g = deal(mode)
  g.indicator = 18
  g.wild = 19
  g.hands[0] = [0, 1, 2, 13, 14, 15, 27, 28, 29, 30, 35, 22, 9, 48, 36]
  const send = vi.fn()
  const room = { online: true, offset: 0, send } as unknown as Room
  const table = { rev: 4, people: [{ name: 'Ada' }] } as Table
  render(<Okey game={g} room={room} table={table} sound={false} fast />)
  const tile = screen.getByRole('button', { name: 'siyah 11' })
  tile.setPointerCapture = vi.fn()
  function tap() {
    for (const type of ['pointerdown', 'pointerup']) {
      const e = new MouseEvent(type, { bubbles: true, clientX: 44, clientY: 72, button: 0 })
      Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true } })
      fireEvent(tile, e)
    }
  }
  tap()
  expect(screen.getByRole('dialog')).toHaveTextContent('Eli bitirmek istiyor musun?')
  fireEvent.click(screen.getByText('Vazgeç'))
  expect(send).not.toHaveBeenCalled()
  expect(g.hands[0]).toHaveLength(15)
  tap()
  fireEvent.click(screen.getByText('Eli bitir'))
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith('discard', { tile: 36, waitForJoker: false })
})

it.each([false, true])(
  'returns an invalid centre drop without sending a discard (rotated: %s)',
  (rotated) => {
    const g = deal('classic')
    g.indicator = 11
    g.wild = 12
    g.hands[0] = [104, 27, 14, 40, 30, 4, 43, 39, 51, 50, 49, 48, 47, 46, 12]
    const send = vi.fn()
    const room = { online: true, send } as unknown as Room
    const table = { rev: 4, people: [{ name: 'Ada' }] } as Table
    const { container } = render(<Okey game={g} room={room} table={table} sound={false} fast />)
    if (rotated) {
      container.className = 'mg-stage'
      container.setAttribute('data-rotated', '')
    }
    const rect = (selector: string, x: number, y: number, w: number, h: number) => {
      container.querySelector(selector)!.getBoundingClientRect = () =>
        rotated ? new DOMRect(440 - y - h, x, h, w) : new DOMRect(x, y, w, h)
    }
    rect('.mg-slots', 0, 300, 800, 140)
    rect('.mg-middle', 340, 90, 120, 80)
    rect('.pile-0', 590, 90, 60, 80)
    function drag(name: RegExp, destination: number) {
      const tile = screen.getByRole('button', { name })
      tile.setPointerCapture = vi.fn()
      const slot = Number(tile.getAttribute('data-slot'))
      const at = (type: string, x: number, y: number) => {
        if (rotated) [x, y] = [440 - y, x]
        const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
        Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true } })
        fireEvent(tile, e)
      }
      at('pointerdown', (slot % 16) * 50 + 25, slot < 16 ? 335 : 405)
      at('pointermove', destination, 130)
      at('pointerup', destination, 130)
      if (!send.mock.calls.length) expect(tile).not.toHaveClass('moving')
    }
    drag(/^Okey kırmızı 13/, 400)
    expect(screen.getByText('El bitmiyor. Baklavalı taş sahte okey.')).toBeInTheDocument()
    drag(/^sarı 9$/, 400)
    expect(screen.getByText('El bitmiyor. Taş ıstakada kaldı.')).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()
    expect(container.querySelectorAll('.mg-piece')).toHaveLength(15)
    drag(/^Sahte okey/, 400)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('discard', {
      tile: 104,
      waitForJoker: false,
      finishOnly: true,
    })
  },
)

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

it.each([false, true])('commits dragged tiles without a snap-back (portrait rotation: %s)', (rotated) => {
  const g = deal('classic')
  g.hands[0] = [0, 1, 2, 3, 4, 5]
  g.wild = 10
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { rev: 4, people: [{ name: 'Ada' }] } as Table
  const { container } = render(<Okey game={g} room={room} table={table} sound={false} fast />)
  const shelf = container.querySelector<HTMLElement>('.mg-slots')!
  if (rotated) {
    container.className = 'mg-stage'
    container.setAttribute('data-rotated', '')
  }
  shelf.getBoundingClientRect = () =>
    ({
      width: rotated ? 140 : 800,
      height: rotated ? 800 : 140,
      right: rotated ? 140 : 800,
      left: 0,
      top: 0,
      x: 0,
      y: 0,
    }) as DOMRect
  const tile = shelf.querySelector<HTMLElement>('[data-slot="6"]')!
  const neighbour = shelf.querySelector<HTMLElement>('[data-slot="22"]')!
  tile.setPointerCapture = vi.fn()
  function pointer(type: string, x: number, y: number) {
    if (rotated) [x, y] = [140 - y, x]
    const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
    Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true } })
    fireEvent(tile, e)
  }
  pointer('pointerdown', 325, 35)
  pointer('pointermove', 325, 105)
  expect(tile).toHaveClass('moving')
  expect(tile.style.getPropertyValue('--drag-y')).toBe('70px')
  expect(neighbour.style.getPropertyValue('--drag-y')).toBe('')
  expect(tile.closest<HTMLElement>('.mg-okey')!.style.getPropertyValue('--drag-y')).toBe('')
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

it('uses server time, catches up after sleep and resets on the next turn', () => {
  vi.useFakeTimers()
  try {
    const start = Date.now()
    const offset = 45000
    const clock = (at: number) => <Clock end={at + offset} offset={offset} seconds={20} />
    const { rerender, unmount } = render(clock(start + 20000))
    const timer = screen.getByRole('timer')
    expect(timer).toHaveTextContent('20 sn')
    act(() => {
      vi.advanceTimersByTime(1100)
    })
    expect(timer).toHaveTextContent('19 sn')
    vi.setSystemTime(start + 15100)
    fireEvent(document, new Event('visibilitychange'))
    expect(timer).toHaveClass('urgent')
    expect(timer).toHaveTextContent('5 sn')
    act(() => {
      vi.advanceTimersByTime(5200)
    })
    expect(timer).toHaveTextContent('0 sn')
    rerender(clock(Date.now() + 20000))
    expect(timer).toHaveTextContent('20 sn')
    expect(timer).not.toHaveClass('urgent')
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it('keeps the mic discoverable without a relay and explains the issue before requesting permission', () => {
  const send = vi.fn()
  const room = { online: true, member: true, send } as unknown as Room
  const view = { people: [{ id: 'Ada' }] } as Table
  const { rerender } = render(<TableVoice room={room} view={view} />)
  fireEvent.click(screen.getByRole('button', { name: 'Mikrofonu aç' }))
  expect(screen.getByRole('alert')).toHaveTextContent(/ses|HTTPS/)
  expect(send).not.toHaveBeenCalled()
  rerender(<TableVoice room={{ ...room, member: false }} view={view} />)
  expect(screen.getByRole('button', { name: 'Mikrofon için giriş yap' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Masayı dinle' })).toBeVisible()
})

it('renders two blue sevens, two distinct printed jokers and only the physical indicator in the middle', () => {
  const game = { ...deal('classic'), indicator: 18, wild: 19 }
  game.hands[0] = [19, 71, 104, 105]
  const { container } = render(
    <Okey
      game={game}
      room={{ online: true } as Room}
      table={{ people: [{ name: 'Ada' }] } as Table}
      sound={false}
      fast
    />,
  )
  const printed = container.querySelectorAll('.mg-piece .mg-printed.stone-1')
  expect(printed).toHaveLength(2)
  printed.forEach((stone) => {
    expect(stone).toHaveTextContent(/^SAHTE$/)
    expect(stone.querySelector('svg')).toBeTruthy()
  })
  const real = container.querySelectorAll('.mg-piece .mg-joker.stone-1')
  expect(real).toHaveLength(2)
  real.forEach((stone) => expect(stone).toHaveTextContent(/^7OKEY$/))
  expect(container.querySelectorAll('.mg-middle .mg-tile-tag')).toHaveLength(0)
  expect(container.querySelectorAll('.mg-middle .mg-stone.stone-1')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Gösterge mavi 6, okey mavi 7' }))
  expect(screen.getByText('Okey · mavi 7')).toBeTruthy()
})

it.each(['classic', '101', 'canak'] as const)(
  'explains both joker types on tap without discarding in %s',
  (mode) => {
    const game = { ...deal(mode), indicator: 51, wild: 39 }
    game.hands[0] = [39, 104, 0]
    const send = vi.fn()
    const { container } = render(
      <Okey
        game={game}
        room={{ online: true, send } as unknown as Room}
        table={{ people: [{ name: 'Ada' }] } as Table}
        sound={false}
        fast
      />,
    )
    const tap = (name: RegExp) => {
      const tile = screen.getByRole('button', { name })
      tile.setPointerCapture = vi.fn()
      for (const type of ['pointerdown', 'pointerup']) {
        const e = new MouseEvent(type, { bubbles: true, clientX: 71, clientY: 215, button: 0 })
        Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true } })
        fireEvent(tile, e)
      }
    }
    tap(/^Sahte okey/)
    expect(screen.getByText('Sahte okey · sarı 1')).toBeVisible()
    tap(/^Okey sarı 1/)
    expect(screen.getByText('Okey · Her taşın yerine geçer')).toBeVisible()
    expect(container.querySelector('.mg-piece .stone-0')).toHaveTextContent(/^1$/)
    expect(send).not.toHaveBeenCalled()
  },
)

it('uses the server finish and only shows the published winning groups on demand', () => {
  const game = deal('canak')
  game.winner = 0
  game.finish = { joker: true, pot: 4 }
  game.reason = 'Okeyle bitiş · Çanak kırıldı! +4'
  game.victory = { groups: [{ kind: 'run', tiles: [0, 1, 2], faces: [0, 1, 2] }], last: game.wild }
  const send = vi.fn(),
    react = vi.fn()
  const people = ['Ada', 'İlker', 'Aslan', 'Ege'].map((name) => ({ name, id: name }))
  const table = { people, seated: 4, votes: 2 } as Table
  const { container } = render(
    <OkeyResult
      table={table}
      game={game}
      room={{ online: true, send } as unknown as Room}
      reactions={{ messages: {}, react, disabled: false }}
    />,
  )
  expect(screen.getByText('Çanağı kırdın!')).toBeVisible()
  expect(container.querySelectorAll('.mg-shard')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Kazandım!' }))
  expect(react).toHaveBeenCalledWith(7)
  expect(container.querySelector('.mg-winning-rack')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Kazanan eli incele' }))
  expect(container.querySelectorAll('.mg-winning-rack .mg-stone')).toHaveLength(4)
  fireEvent.click(screen.getByRole('button', { name: 'Puana dön' }))
  expect(container.querySelector('.mg-winning-rack')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Rövanş · 2/4' }))
  expect(send).toHaveBeenCalledWith('again', { ready: true })
})

it('ranks 101 by lowest score and distinguishes the last hand from the series', () => {
  const game = deal('101')
  game.winner = 1
  game.seriesHand = 3
  game.scores = [20, 35, 40, 45]
  const people = ['Ada', 'İlker', 'Aslan', 'Ege'].map((name) => ({ name, id: name }))
  const table = { people, seated: 4, votes: 0 } as Table
  const send = vi.fn()
  const renderResult = () => (
    <OkeyResult
      table={table}
      game={game}
      room={{ online: true, send } as unknown as Room}
      reactions={{ messages: {}, react: vi.fn(), disabled: false }}
    />
  )
  const { container, rerender } = render(renderResult())
  expect(screen.getByText('İlker kazandı')).toBeVisible()
  expect(screen.getByText('Seriyi kazandın!')).toBeVisible()
  expect(container.querySelector('.mg-tally > div strong')).toHaveTextContent('Sen')
  game.scores[1] = 20
  rerender(renderResult())
  expect(screen.getByText('Seri berabere')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Yeni seri · 0/4' }))
  expect(send).toHaveBeenCalledWith('again', { ready: true })
})

it('keeps all the held tiles together without restyling the board on group drag', () => {
  vi.useFakeTimers()
  try {
    const g = deal('classic')
    g.hands[0] = [5, 18, 31, 2, 3, 4]
    const room = { online: true, send: vi.fn() } as unknown as Room
    const table = { rev: 1, people: [{ name: 'Ada' }] } as Table
    const { container } = render(<Okey game={g} room={room} table={table} sound={false} fast />)
    const shelf = container.querySelector<HTMLElement>('.mg-slots')!
    shelf.getBoundingClientRect = () => ({ width: 800, height: 140 }) as DOMRect
    const tile = shelf.querySelector<HTMLElement>('[data-slot="7"]')!
    tile.setPointerCapture = vi.fn()
    const pointer = (type: string, x: number) => {
      const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 35, button: 0 })
      Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true } })
      fireEvent(tile, e)
    }
    pointer('pointerdown', 375)
    act(() => {
      vi.advanceTimersByTime(400)
    })
    pointer('pointermove', 525)
    const bundle = shelf.querySelectorAll<HTMLElement>('.moving')
    expect(bundle).toHaveLength(3)
    bundle.forEach((piece) => expect(piece.style.getPropertyValue('--drag-x')).toBe('150px'))
    expect(container.querySelector<HTMLElement>('.mg-okey')!.style.getPropertyValue('--drag-x')).toBe('')
    pointer('pointerup', 525)
    expect(shelf.querySelectorAll('.moving')).toHaveLength(0)
    expect(Array.from(bundle, (piece) => piece.dataset.slot)).toEqual(['9', '10', '11'])
    expect(room.send).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it('uses the empty 101 pile for passing only before the final side draw', () => {
  const g = deal('101')
  g.hands[0] = [9]
  g.opened[0] = 'run'
  g.pile = [{ kind: 'run', tiles: [0, 1, 2], faces: [0, 1, 2] }]
  g.drawn = false
  g.stock = []
  g.discards[3] = [3]
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { people: [{ name: 'Ada' }], rev: 12 } as Table
  const renderGame = () => <Okey game={g} room={room} table={table} sound={false} fast />
  const view = render(renderGame())
  expect(screen.queryByLabelText('Ortadan taş çek')).toBeNull()
  fireEvent.click(screen.getByLabelText('Pas geç'))
  expect(send.mock.calls[0][0]).toBe('pass101')
  g.drawn = true
  g.pendingSide = 3
  g.hands[0].push(3)
  view.rerender(renderGame())
  expect(screen.queryByLabelText('Pas geç')).toBeNull()
})
