import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import StationLiveChat, { type StationChatDraft } from '../src/components/stations/station-live-chat';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { _id: 'member' }, isAuthenticated: true }) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({
  language: 'tr', t: (_key: string, fallback: string) => fallback,
}) }));
vi.mock('@/components/chat-media-picker', async load => ({
  ...await load<typeof import('@/components/chat-media-picker')>(),
  MessageGif: () => <div>GIF content</div>,
}));
vi.mock('@/hooks/useStationLiveChat', () => ({ useStationLiveChat: () => ({
  presence: 8, connected: true,
  messages: Array.from({ length: 10 }, (_, n) => ({
    _id: String(n), userId: 'other', sender: { fullName: 'DJ' + n },
    createdAt: '2026-12-27T13:00:00Z', messageType: n === 9 ? 'gif' : 'text',
    content: 'Private message', caption: 'GIF caption',
  })),
}) }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('keeps only recent names in the dock and restores the draft on expand', () => {
  const close = vi.fn();
  const draft = React.createRef<StationChatDraft>();
  const view = (compact: boolean) => <StationLiveChat draft={draft} stationId="station" onClose={close} docked compact={compact} />;
  const { container, rerender } = render(view(false));
  expect(document.activeElement).toBe(document.body);
  expect(screen.queryByRole('button', { name: 'Kapat' })).toBeNull();
  expect(screen.getByText('GIF content')).toBeVisible();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Unsent draft' } });
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  expect(close).toHaveBeenCalledTimes(1);
  rerender(view(true));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(container.innerHTML).not.toMatch(/Private message|GIF caption|GIF content|Unsent draft/);
  expect(screen.getAllByRole('listitem')).toHaveLength(9);
  expect(screen.queryByText('DJ0')).toBeNull();
  expect(screen.getByText('DJ9')).toBeVisible();
  expect(screen.getByLabelText('Dinleyiciler 8')).toBeVisible();
  rerender(view(false));
  expect(screen.getByRole('textbox')).toHaveValue('Unsent draft');
  expect(screen.getByText('GIF caption')).toBeVisible();

  // Crossing the tablet breakpoint closes the room, but the page is still mounted.
  rerender(<></>);
  rerender(view(true));
  expect(container.innerHTML).not.toContain('Unsent draft');
  rerender(view(false));
  expect(screen.getByRole('textbox')).toHaveValue('Unsent draft');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
  expect(draft.current).toBeNull();
});

it('keeps emoji selection open and the keyboard out of the way until the listener closes it', () => {
  const draft = React.createRef<StationChatDraft>();
  const close = vi.fn();
  render(<StationLiveChat draft={draft} stationId="station" onClose={close} docked compact={false} />);
  const input = screen.getByRole('textbox');
  const toggle = screen.getByRole('button', { name: 'Emoji / GIF' });
  fireEvent.click(toggle);
  const smile = screen.getByRole('button', { name: '😂' });
  for (let n = 0; n < 10; n++) fireEvent.click(smile);
  expect(input).toHaveValue('😂'.repeat(10));
  expect(input).not.toHaveFocus();
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(smile).toBeVisible();
  const dismiss = screen.getByRole('button', { name: 'Kapat' });
  expect(dismiss.querySelector('img')).toHaveAttribute('src', '/icons/mini-player/close-error.svg');
  fireEvent.click(dismiss);
  expect(input).toHaveFocus();
  expect(smile).not.toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
});

it('previews a GIF before sending and hides it during compact mode', async () => {
  vi.stubEnv('VITE_KLIPY_API_KEY', 'test');
  const media = { url: 'https://static.klipy.com/radio.webp', width: 220, height: 165 };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ result: true, data: { data: [
    { type: 'gif', slug: 'radio', title: 'Radio', file: { sm: { webp: media } } },
  ] } })));
  const draft = React.createRef<StationChatDraft>();
  const view = (compact: boolean) => <StationLiveChat draft={draft} stationId="station" onClose={vi.fn()} docked compact={compact} />;
  const { rerender } = render(view(false));
  fireEvent.click(screen.getByRole('button', { name: 'Emoji / GIF' }));
  fireEvent.click(screen.getByRole('tab', { name: 'GIF' }));
  const gif = await screen.findByRole('button', { name: 'GIF önizleme: Radio' });
  const panel = gif.closest('.chat-media-picker');
  expect(panel).not.toHaveAttribute('data-browsing-gifs');
  fireEvent.scroll(gif.closest('.chat-gif-results')!, { target: { scrollTop: 2 } });
  expect(panel).toHaveAttribute('data-browsing-gifs', 'true');
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('tab', { name: 'Emoji' }));
  expect(panel).not.toHaveAttribute('data-browsing-gifs');
  fireEvent.click(screen.getByRole('tab', { name: 'GIF' }));
  fireEvent.click(await screen.findByRole('button', { name: 'GIF önizleme: Radio' }));
  expect(screen.getByRole('img', { name: 'Radio' })).toHaveAttribute('src', media.url);
  expect(screen.getByRole('button', { name: 'Mesaj gönder' })).toBeEnabled();
  rerender(view(true));
  expect(screen.queryByRole('img', { name: 'Radio' })).toBeNull();
  rerender(view(false));
  fireEvent.click(screen.getByRole('button', { name: 'GIF’i kaldır' }));
  expect(screen.queryByRole('img', { name: 'Radio' })).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});
