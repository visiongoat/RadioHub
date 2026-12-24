import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LeagueEntry } from '../src/games/LeagueEntry'
import type { League } from '../src/games/league'
import { apiRequest } from '@/lib/queryClient'

vi.mock('@/lib/queryClient', () => ({
  apiRequest: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
}))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
function setup(country: string | null, hidden = false, mixedLeague = false) {
  const start = vi.fn()
  const send = vi.fn()
  const league: League = {
    mixedLeague,
    me: 'a',
    month: '2026-12',
    follows: [],
    fans: [],
    people: [{ id: 'a', name: 'Ada', photo: -1, stats: {}, country, followers: 0, private: hidden }],
  }
  render(
    <LeagueEntry
      room={{ account: 'a', league, online: true, send }}
      settings="/profile/settings"
      start={start}
    />,
  )
  return { start, send }
}
it('enters ranked directly only when the public account has a profile country', () => {
  const { start } = setup('TR')
  fireEvent.click(screen.getByRole('button', { name: /Lig maçı/ }))
  expect(start).toHaveBeenCalledOnce()
  expect(apiRequest).not.toHaveBeenCalled()
})
it('only advertises mixed league points after the server enables them', () => {
  setup('TR')
  expect(screen.queryByText(/2–4 üye/)).toBeNull()
  cleanup()
  setup('TR', false, true)
  expect(screen.getByText(/2–4 üye/).textContent).toContain('+4 / +8 / +12')
})
it('leaves visibility changes to the member in profile settings', () => {
  setup(null, true)
  expect(screen.getByRole('link').getAttribute('href')).toBe('/profile/settings')
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(apiRequest).not.toHaveBeenCalled()
})
it('saves just the selected country, then refreshes the socket without automatically queuing', async () => {
  const { start, send } = setup(null)
  const save = screen.getByRole('button', { name: 'Kaydet' })
  expect(save.hasAttribute('disabled')).toBe(true)
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'TR' } })
  const preferences = { profileCountryCode: 'TR' }
  vi.mocked(apiRequest).mockResolvedValueOnce(Response.json({ user: { _id: 'a', preferences } }))
  fireEvent.click(save)
  await waitFor(() => expect(send).toHaveBeenCalledWith('graph'))
  expect(apiRequest).toHaveBeenCalledWith(
    'PUT',
    '/api/auth/profile',
    expect.objectContaining({ body: { preferences } }),
  )
  expect(start).not.toHaveBeenCalled()
})
it('keeps the selection open when a profile write was not confirmed for this user', async () => {
  const { start, send } = setup(null)
  vi.mocked(apiRequest).mockResolvedValueOnce(
    Response.json({ user: { _id: 'b', preferences: { profileCountryCode: 'DE' } } }),
  )
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'DE' } })
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }))
  await screen.findByRole('alert')
  expect(send).not.toHaveBeenCalled()
  expect(start).not.toHaveBeenCalled()
})
