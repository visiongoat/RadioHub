import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import MobileStationSongs from '../src/components/stations/mobile-station-songs';

const mocks = vi.hoisted(() => ({
  request: vi.fn(), lookup: vi.fn(), toast: vi.fn(), restore: vi.fn(), pause: vi.fn(),
  cast: { busy: false, station: null as null | { _id: string } },
  player: { isLoading: false, isPlaying: false, currentStation: { _id: 'main' } },
}));
vi.mock('@/lib/queryClient', () => ({ apiRequest: mocks.request }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: 'tr', t: (_key: string, value: string) => value }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/hooks/useGlobalPlayer', () => ({ useGlobalPlayer: () => ({
  ...mocks.player, pauseForPreview: mocks.pause, volume: 0.6, isMuted: false,
}) }));
vi.mock('@/hooks/useChromecast', () => ({ useChromecast: () => mocks.cast }));
vi.mock('../src/components/stations/visuals/appleSongCatalog', () => ({
  lookupAppleSong: mocks.lookup, storefront: () => 'TR',
}));

const clips: Clip[] = [];
class Clip {
  constructor() { clips.push(this); }
  play = vi.fn(async () => {});
  pause = vi.fn();
  removeAttribute = vi.fn();
  load = vi.fn();
  onplaying?: () => void;
  onended?: () => void;
  onerror?: () => void;
  onwaiting?: () => void;
  ontimeupdate?: () => void;
  currentTime = 0;
}
const station = { _id: 'main', name: 'Test Radio' };
const tracks = Array.from({ length: 7 }, (_, i) => ({ artist: 'Artist', title: 'Track ' + i }));
function mount(playing = false, track?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
  const ui = (playing: boolean, track?: string) => <QueryClientProvider client={client}>
    <MobileStationSongs station={station} playing={playing} track={track} />
  </QueryClientProvider>;
  const view = render(ui(playing, track));
  return { ...view, update: (playing: boolean, track?: string) => view.rerender(ui(playing, track)) };
}
const row = (n: number) => screen.findByRole('button', { name: new RegExp('Track ' + n + ', Önizlemeyi dinle') });
beforeEach(() => {
  vi.clearAllMocks();
  clips.length = 0;
  vi.stubGlobal('Audio', Clip);
  mocks.player.isPlaying = false;
  mocks.player.currentStation = station;
  mocks.cast.busy = false;
  mocks.cast.station = null;
  mocks.request.mockResolvedValue({ json: async () => ({ recentTracks: [{ title: station.name }, tracks[0], ...tracks] }) });
  mocks.lookup.mockImplementation(async song => ({ ...song, trackUrl: 'https://music.apple.com/test',
    artworkUrl: '/test.png', previewUrl: 'https://audio.invalid/' + song.title }));
  mocks.pause.mockReturnValue(mocks.restore);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('limits the station snapshot to five distinct songs, without starting media', async () => {
  mount();
  await row(4);
  expect(screen.getAllByRole('listitem')).toHaveLength(5);
  expect(mocks.request.mock.calls[0][1]).toBe('/api/now-playing/main?snapshot=1');
  expect(screen.queryByText(/Track 5/)).toBeNull();
  expect(clips).toHaveLength(0);
  expect(mocks.lookup).toHaveBeenCalledTimes(5);
  expect(mocks.pause).not.toHaveBeenCalled();
});

it('hides missing history and ads, keeps observed changes on pause and ignores expired rows', async () => {
  mocks.request.mockResolvedValue({ json: async () => ({ title: 'Advertising', isAd: true,
    recentTracks: [{ ...tracks[3], playedAt: Date.now() - 3 * 60 * 60_000 }] }) });
  const view = mount();
  await act(async () => {});
  expect(screen.queryByRole('region')).toBeNull();
  view.update(true, 'Artist - Track 0');
  await row(0);
  view.update(true, 'Artist - Track 1');
  await row(1);
  view.update(false);
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(2));
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Track 1');
});

it('plays only the selected preview, shows bars on playing and restores once on a second tap', async () => {
  const view = mount();
  const first = await row(0);
  const second = await row(1);
  fireEvent.click(first);
  expect(clips[0].play).toHaveBeenCalledOnce();
  expect(view.container.querySelector('[data-playing]')).toBeNull();
  const late = clips[0].onended;
  act(() => clips[0].onplaying?.());
  expect(first.querySelector('[data-playing]')).not.toBeNull();
  fireEvent.click(second);
  expect(clips[0].pause).toHaveBeenCalledOnce();
  act(() => { late?.(); clips[1].onplaying?.(); });
  expect(mocks.pause).toHaveBeenCalledOnce();
  expect(mocks.restore).not.toHaveBeenCalled();
  expect(second.querySelector('[data-playing]')).not.toBeNull();
  fireEvent.click(second);
  expect(clips[1].removeAttribute).toHaveBeenCalledWith('src');
  expect(mocks.restore).toHaveBeenCalledOnce();
  expect(view.container.querySelector('[data-playing]')).toBeNull();
});

it.each(['deadline', 'media time', 'ended', 'error', 'stalled', 'unmount'])('releases audio on %s', async reason => {
  const view = mount();
  const button = await row(0);
  vi.useFakeTimers();
  fireEvent.click(button);
  const audio = clips[0];
  act(() => {
    audio.onplaying?.();
    if (reason === 'deadline') {
      vi.advanceTimersByTime(29_999);
      expect(audio.pause).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
    }
    if (reason === 'media time') { audio.currentTime = 30; audio.ontimeupdate?.(); }
    if (reason === 'error') audio.onerror?.();
    if (reason === 'stalled') { audio.onwaiting?.(); vi.advanceTimersByTime(12_000); }
    if (reason === 'ended') audio.onended?.();
    if (reason === 'unmount') view.unmount();
  });
  expect(audio.pause).toHaveBeenCalledOnce();
  expect(mocks.restore).toHaveBeenCalledOnce();
  expect(mocks.toast).toHaveBeenCalledTimes(reason === 'error' || reason === 'stalled' ? 1 : 0);
});

it.each(['station', 'resume', 'cast'])('does not resume stale audio after %s takes over', async reason => {
  const view = mount();
  fireEvent.click(await row(0));
  if (reason === 'station') mocks.player.currentStation = { _id: 'different' };
  if (reason === 'resume') mocks.player.isPlaying = true;
  if (reason === 'cast') mocks.cast.busy = true;
  view.update(false);
  expect(clips[0].pause).toHaveBeenCalledOnce();
  expect(mocks.restore).not.toHaveBeenCalled();
});

it('does not play unverifiable songs or mix with Chromecast', async () => {
  mocks.lookup.mockResolvedValueOnce(null);
  mocks.cast.station = station;
  mount();
  await screen.findByRole('link', { name: 'Artist - Track 1, iTunes Store' });
  expect(screen.getAllByRole('listitem')[0].querySelector('a,button')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(clips).toHaveLength(0);
});
