import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { gameDetailCopy, gameLobbyCopy, gameLobbyKinds } from '@workspace/seo-shared/community-page-seo-templates'
import { gamePaths } from '@workspace/seo-shared/game-paths'
import { GameSessionTitle, useSessionHead } from '../src/games/session-head'
import GamesPage from '../src/pages/games'

const mock = vi.hoisted(() => ({
  path: '/games',
  room: { online: true, rows: [], send: vi.fn(), member: false, table: null as unknown, watch: null as unknown },
}))
vi.mock('@/games/connection', () => ({
  kinds: ['classic', '101', 'canak', 'frekans'], titles: {}, useGames: () => mock.room,
}))
vi.mock('@/games/LeagueEntry', () => ({ LeagueEntry: () => null }))
vi.mock('@/games/TableStage', () => ({ TableStage: () => <div data-testid="stage" /> }))
vi.mock('@/games/landscape', () => ({ prepareLandscape: vi.fn(), releaseLandscape: vi.fn() }))
vi.mock('@/hooks/useSeoRouting', () => ({
  useSeoRouting: () => ({
    englishPath: mock.path, getLocalizedUrl: (path: string) => '/tr' + path.replace('/games', '/oyunlar'),
  }),
}))
vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({ language: 'tr', t: (_key: string, fallback: string) => fallback }),
}))

function Page() {
  const { setTitle, inSession } = useSessionHead()
  return <GameSessionTitle.Provider value={setTitle}>
    {!inSession && <span data-testid="public-head" />}
    <GamesPage />
  </GameSessionTitle.Provider>
}
afterEach(() => {
  cleanup()
  mock.path = '/games'
  mock.room.table = mock.room.watch = null
  mock.room.send.mockClear()
  document.head.querySelector('meta[name=robots]')?.remove()
  document.title = ''
})

it('links to all game pages without entering a table, preserves the game across login and starts the chosen mode', () => {
  const { rerender } = render(<Page />)
  for (const kind of gameLobbyKinds) {
    const target = '/tr' + gamePaths[kind].replace('/games', '/oyunlar')
    const copy = gameDetailCopy('tr', kind)
    mock.path = '/games'
    rerender(<Page />)
    const link = screen.getByRole('link', { name: copy.name })
    expect(link.getAttribute('href')).toBe(target)
    mock.path = gamePaths[kind]
    rerender(<Page />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(copy.name)
    expect(screen.getByText(copy.tip)).toBeTruthy()
    expect(document.querySelector('a[href*="returnTo"]')?.getAttribute('href')).toContain(encodeURIComponent(target))
    expect(mock.room.send).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(gameLobbyCopy('tr').casual))
    expect(mock.room.send).toHaveBeenCalledWith('match', { mode: kind })
    mock.room.send.mockClear()
  }
})

it('uses the game actually being played or watched and restores the public head on leaving', () => {
  mock.path = gamePaths.classic
  document.title = 'Klasik Okey Oyna | Mega Radio'
  const meta = document.createElement('meta')
  meta.name = 'robots'
  meta.content = 'index, follow'
  document.head.appendChild(meta)
  const { rerender } = render(<Page />)
  for (const kind of gameLobbyKinds) {
    for (const watch of [true, false]) {
      mock.room.watch = watch ? { id: 'hidden-code', mode: kind, people: [{}] } : null
      mock.room.table = watch ? null : { id: 'hidden-code', people: [{}], state: kind === 'frekans' ? {} : { mode: kind } }
      rerender(<Page />)
      expect(document.title).toBe(gameLobbyCopy('tr').names[kind] + ' | Mega Radio')
      expect(meta.content).toBe('noindex, follow')
      expect(screen.queryByTestId('public-head')).toBeNull()
    }
  }
  mock.room.table = mock.room.watch = null
  rerender(<Page />)
  expect(document.title).toBe('Klasik Okey Oyna | Mega Radio')
  expect(meta.content).toBe('index, follow')
  expect(screen.getByTestId('public-head')).toBeTruthy()
})
