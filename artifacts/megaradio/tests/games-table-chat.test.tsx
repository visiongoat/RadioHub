import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ChatEvent } from '../../api-server/src/games/chatTypes'
import type { Room, Table } from '../src/games/connection'
import { TableChat } from '../src/games/TableChat'

vi.mock('@/components/chat-media-picker', () => ({
  ChatMediaPicker: () => null,
  MessageGif: ({ reference }: { reference: string }) => <span data-testid="gif">{reference}</span>,
}))
afterEach(cleanup)

it('renders a mobile GIF, adds a heart on the original message and removes only my reaction', () => {
  let receive!: (event: { type: 'tableChat'; table: string; event: ChatEvent }) => void
  const send = vi.fn()
  const room = {
    online: true, member: true, send,
    subscribe: (fn: typeof receive) => { receive = fn; return () => {} },
  } as unknown as Room
  const view = { id: 'one', people: [{ id: 'b' }] } as Table
  const emit = (event: ChatEvent) => act(() => receive({ type: 'tableChat', table: view.id, event }))
  const message = {
    id: 'a1', author: 'a', name: 'A', body: 'klipy:bravo', reply: null, spectator: false,
    pinned: false, sent: '2026-01-02T13:00:00Z',
  }
  render(<TableChat room={room} view={view} />)
  emit({ action: 'history', messages: [message] })
  expect(screen.getByTestId('gif').textContent).toBe('klipy:bravo')
  fireEvent.click(screen.getByLabelText('Mesajı beğen'))
  expect(send).toHaveBeenLastCalledWith('tableChat', { action: 'post', reply: 'a1', body: '♥️' })
  emit({ action: 'post', message: { ...message, id: 'b1', author: 'b', body: '♥️', reply: 'a1' } })
  expect(screen.getAllByRole('article')).toHaveLength(1)
  fireEvent.click(screen.getByLabelText('Beğeniyi geri al · 1'))
  expect(send).toHaveBeenLastCalledWith('tableChat', { action: 'remove', ids: ['b1'], everyone: true })
  emit({ action: 'remove', ids: ['b1'] })
  expect(screen.getByLabelText('Mesajı beğen')).toBeTruthy()
  expect(screen.getByTestId('gif')).toBeTruthy()
})
