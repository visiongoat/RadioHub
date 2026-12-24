import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RackRadio } from '../src/games/RackRadio'
import type { Room, Table } from '../src/games/connection'

const pauseStation = vi.fn()
vi.mock('@/hooks/useGlobalPlayer', () => ({
  useGlobalPlayer: () => ({
    currentStation: { _id: 'station', name: 'Radio' },
    volume: 1,
    isPlaying: true,
    pauseStation,
  }),
}))

afterEach(() => {
  cleanup()
  localStorage.removeItem('mega.hideRackRadio')
  vi.useRealTimers()
})

it('expands the rack across hands without pausing playback or dropping the listening heartbeat', () => {
  vi.useFakeTimers()
  const send = vi.fn()
  const room = { online: true, send } as unknown as Room
  const table = { id: 'table' } as Table
  const mount = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RackRadio room={room} table={table} />
      </QueryClientProvider>,
    )
  const first = mount()
  expect(screen.getByRole('button', { name: 'Radyo seç' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Istaka radyosunu gizle' }))
  expect(screen.queryByRole('button', { name: 'Radyo seç' })).toBeNull()
  expect(send).toHaveBeenCalledTimes(1)
  act(() => vi.advanceTimersByTime(15000))
  expect(send).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenLastCalledWith('listening', { id: 'station', table: 'table' })
  first.unmount()
  mount()
  expect(screen.queryByRole('button', { name: 'Radyo seç' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Istaka radyosunu göster' }))
  expect(screen.getByRole('button', { name: 'Radyo seç' })).toBeVisible()
  expect(pauseStation).not.toHaveBeenCalled()
})
