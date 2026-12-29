// @vitest-environment-options {"url": "https://themegaradio.com/"}
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { startWebPlayback } from '../src/lib/web-playback-session';
import { GlobalPlayerProvider, useGlobalPlayer } from '../src/hooks/useGlobalPlayer';

vi.mock('@/services/metadata-client', () => ({
  createMetadataClient: () => ({ subscribe: vi.fn(), trackStream: vi.fn(), disconnect: vi.fn() }),
}));
vi.mock('@/lib/logger', () => ({ logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));

const first = { _id: 'first', name: 'Test Radio', url: 'https://one.example.invalid/live?channel=1' };
const second = { _id: 'second', name: 'Other Radio', url: 'https://two.example.invalid/stream' };

afterEach(() => {
  cleanup();
  document.getElementById('global-radio-player')?.remove();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

async function start(options: {
  station?: typeof first & { urlResolved: string };
  playlistCandidate?: string;
  autoplayBlocked?: boolean;
} = {}) {
  vi.useFakeTimers();
  const resolutions: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname === '/api/stream/resolve') {
      const playlist = url.searchParams.get('url')!;
      resolutions.push(playlist);
      return Response.json({ playlistType: 'm3u', candidates: [options.playlistCandidate, playlist] });
    }
    return Response.json({});
  }));
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  if (options.autoplayBlocked) play.mockRejectedValue(new DOMException('User activation required', 'NotAllowedError'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['/api/auth/me'], { authenticated: false, user: null });
  const { result } = renderHook(useGlobalPlayer, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <GlobalPlayerProvider>{children}</GlobalPlayerProvider>
      </QueryClientProvider>
    ),
  });
  const select = async (station: typeof first) => {
    await act(async () => { await result.current.playStation(station); });
  };
  await select(options.station ?? first);
  const audio = result.current.audioElement!;
  let paused = true;
  let ended = false;
  let mediaError: MediaError | null = null;
  Object.defineProperties(audio, {
    paused: { get: () => paused },
    ended: { get: () => ended },
    error: { get: () => mediaError },
  });
  const emit = (event: string) => {
    if (event === 'play') {
      paused = ended = false;
      mediaError = null;
    }
    if (event === 'pause' || event === 'ended') paused = true;
    if (event === 'ended') ended = true;
    if (event === 'error') mediaError = { code: 2, message: 'Network error' } as MediaError;
    // Separate browser tasks let React commit the playback state between events.
    act(() => { audio.dispatchEvent(new Event(event)); });
  };
  const fail = () => {
    emit('error');
    emit('pause');
  };
  const playing = () => {
    emit('play');
    emit('canplay');
    emit('playing');
  };
  expect(play).toHaveBeenCalledOnce();
  if (!options.autoplayBlocked) {
    expect(new URL(audio.src).origin).toBe(new URL(options.station?.urlResolved ?? first.url).origin);
  }
  return { audio, result, select, play, emit, fail, playing, resolutions };
}

function expectFirstStationProxy(audio: HTMLAudioElement) {
  const match = new URL(audio.src).pathname.match(/^\/api\/stream\/([\w-]+)$/);
  expect(match).not.toBeNull();
  const target = new URL(Buffer.from(match![1], 'base64url').toString('utf8'));
  expect(target.origin + target.pathname).toBe('https://one.example.invalid/live');
  expect(target.searchParams.get('channel')).toBe('1');
}

it('retries an unreadable broadcast without CORS before using the relay', () => {
  const audio = new Audio();
  const selection = new AbortController();
  const state = vi.fn();
  audio.dataset.stationMeter = '';
  vi.stubGlobal('AudioContext', class {});
  Object.defineProperty(audio, 'captureStream', { value: vi.fn() });
  vi.spyOn(audio, 'load').mockImplementation(() => {});
  const play = vi.spyOn(audio, 'play').mockResolvedValue();
  startWebPlayback(audio, first, selection.signal, state);
  expect(audio.crossOrigin).toBe('anonymous');
  Object.defineProperty(audio, 'error', { value: { code: 4 } });
  audio.dispatchEvent(new Event('error'));
  expect(play).toHaveBeenCalledTimes(2);
  expect(audio.hasAttribute('crossorigin')).toBe(false);
  expect(audio.src).toContain(first.url);
  audio.dispatchEvent(new Event('playing'));
  expect(state).toHaveBeenCalledWith('playing');
  selection.abort();
  audio.dispatchEvent(new Event('error'));
  expect(play).toHaveBeenCalledTimes(2);
});

it('retries the same HTTPS station through the proxy after a play, error and browser pause', async () => {
  const { audio, result, play, emit, fail, playing } = await start();
  emit('play');
  fail();
  await advance(3000);
  expect(play).toHaveBeenCalledTimes(2);
  expectFirstStationProxy(audio);
  playing();
  expect(result.current).toMatchObject({
    currentStation: { _id: first._id }, isPlaying: true, isLoading: false, hasError: false,
  });
});

it.each(['error', 'ended'] as const)('discards a scheduled %s retry when another station takes over', async event => {
  const { audio, result, select, play, emit, fail, playing } = await start();
  playing();
  if (event === 'error') fail();
  else emit('ended');
  await select(second);
  playing();
  const source = audio.src;
  expect(new URL(source).origin).toBe(new URL(second.url).origin);
  play.mockClear();
  for (let elapsed = 1; elapsed <= 12; elapsed++) {
    await advance(1000);
    audio.currentTime = elapsed;
    emit('timeupdate');
  }
  expect(play).not.toHaveBeenCalled();
  expect(audio.src).toBe(source);
  expect(result.current).toMatchObject({
    currentStation: { _id: second._id }, isPlaying: true, isLoading: false, hasError: false,
  });
});

it.each([
  ['pause', 'ended'], ['stop', 'ended'], ['pause', 'error'], ['stop', 'error'],
] as const)('respects manual %s while a retry after %s is pending', async (command, event) => {
  const { result, play, emit, fail, playing } = await start();
  playing();
  if (event === 'error') fail();
  else emit('ended');
  act(() => { result.current[command](); });
  play.mockClear();
  await advance(12_000);
  expect(play).not.toHaveBeenCalled();
  expect(result.current.isPlaying).toBe(false);
  expect(result.current.isLoading).toBe(false);
  expect(result.current.currentStation?._id).toBe(command === 'stop' ? undefined : first._id);
});

it('stops loading after both the direct and proxy attempts fail before playing', async () => {
  const { audio, result, play, emit, fail } = await start();
  emit('play');
  fail();
  await advance(3000);
  expect(play).toHaveBeenCalledTimes(2);
  expectFirstStationProxy(audio);
  emit('play');
  fail();
  await advance(3000);
  expect(result.current).toMatchObject({ isLoading: false, isPlaying: false, hasError: true });
  await advance(60_000);
  expect(play).toHaveBeenCalledTimes(2);
});

it('tries the proxy after 15 seconds without playback progress or an error event', async () => {
  const { audio, result, play, emit } = await start();
  emit('loadstart');
  emit('play');
  emit('waiting');
  await advance(14_999);
  expect(play).toHaveBeenCalledOnce();
  await advance(1001);
  expect(play).toHaveBeenCalledTimes(2);
  expectFirstStationProxy(audio);
  emit('loadstart');
  emit('play');
  emit('waiting');
  await advance(16_000);
  expect(result.current).toMatchObject({ isLoading: false, isPlaying: false, hasError: true });
  expect(play).toHaveBeenCalledTimes(2);
});

it('starts a new 15-second stall deadline when audio time advances', async () => {
  const { audio, play, emit, playing } = await start();
  playing();
  await advance(10_000);
  audio.currentTime = 10;
  emit('timeupdate');
  await advance(10_000);
  // A repeated event at the same timestamp is not playback progress.
  emit('timeupdate');
  await advance(4999);
  expect(play).toHaveBeenCalledOnce();
  await advance(1001);
  expect(play).toHaveBeenCalledTimes(2);
  expectFirstStationProxy(audio);
});

it('does not replenish retries when a brief start on the proxy is followed by a stall', async () => {
  const { audio, result, play, emit, fail, playing } = await start();
  emit('play');
  fail();
  await advance(3000);
  expectFirstStationProxy(audio);
  playing();
  await advance(250);
  audio.currentTime = 0.25;
  emit('timeupdate');
  emit('waiting');
  await advance(16_000);
  expect(play).toHaveBeenCalledTimes(2);
  expect(result.current).toMatchObject({ isLoading: false, isPlaying: false, hasError: true });
});

it('refreshes a stale resolved URL from its original M3U once before trying the proxy', async () => {
  const station = {
    ...first,
    url: 'https://radio.example.invalid/play.m3u',
    urlResolved: 'https://stale.example.invalid/channel',
  };
  const playlistCandidate = 'https://fresh.example.invalid/live?channel=2';
  const { audio, result, play, emit, fail, playing, resolutions } = await start({ station, playlistCandidate });
  expect(resolutions).toEqual([]);
  emit('play');
  fail();
  await advance(3000);
  expect(resolutions).toEqual([station.url]);
  expect(play).toHaveBeenCalledTimes(2);
  const target = new URL(audio.src);
  expect(target.origin + target.pathname).toBe('https://fresh.example.invalid/live');
  expect(target.searchParams.get('channel')).toBe('2');
  playing();
  expect(result.current).toMatchObject({ isLoading: false, isPlaying: true, hasError: false });
});

it('leaves the station paused without retries when browser autoplay is blocked', async () => {
  const { result, play } = await start({ autoplayBlocked: true });
  const paused = { currentStation: { _id: first._id }, isPlaying: false, isLoading: false, hasError: false };
  expect(result.current).toMatchObject(paused);
  await advance(60_000);
  expect(play).toHaveBeenCalledOnce();
  expect(result.current).toMatchObject(paused);
});

it('routes mixed content via HTTPS on the first attempt without nesting the proxy on retry', async () => {
  vi.useFakeTimers();
  const audio = new Audio();
  const selection = new AbortController();
  const url = 'http://example.invalid:8000/radio?channel=other';
  vi.spyOn(audio, 'load').mockImplementation(() => {});
  vi.spyOn(audio, 'play').mockResolvedValue();
  startWebPlayback(audio, { url }, selection.signal, vi.fn());
  const source = new URL(audio.src);
  expect(source.protocol).toBe('https:');
  expect(source.pathname).toMatch(/^\/api\/stream\//);
  expect(Buffer.from(source.pathname.split('/').pop()!, 'base64url').toString()).toBe(url);
  audio.dispatchEvent(new Event('error'));
  await advance(500);
  expect(audio.src).toBe(source.href);
  selection.abort();
});

it('cancels the in-flight playlist lookup when a listener changes station', async () => {
  vi.useFakeTimers();
  const audio = new Audio();
  const selection = new AbortController();
  const state = vi.fn();
  const play = vi.spyOn(audio, 'play').mockResolvedValue();
  let resolve!: (value: Response) => void;
  const fetchList = vi.fn((_url: string, _init: RequestInit) =>
    new Promise<Response>(done => { resolve = done; }));
  vi.stubGlobal('fetch', fetchList);
  startWebPlayback(audio, { url: 'https://example.invalid/list.pls' }, selection.signal, state);
  selection.abort();
  expect(fetchList.mock.calls[0][1].signal?.aborted).toBe(true);
  resolve(Response.json({ candidates: [first.url] }));
  await advance(16_000);
  expect(play).not.toHaveBeenCalled();
  expect(state).not.toHaveBeenCalled();
});

it('keeps an HLS playlist in the native HLS player and ignores late errors after cancellation', async () => {
  vi.doMock('hls.js', () => ({ default: { isSupported: () => false } }));
  const selection = new AbortController();
  try {
    const audio = new Audio();
    const state = vi.fn();
    const play = vi.spyOn(audio, 'play').mockResolvedValue();
    vi.spyOn(audio, 'canPlayType').mockReturnValue('probably');
    const lookup = vi.fn();
    vi.stubGlobal('fetch', lookup);
    startWebPlayback(audio, { url: 'https://example.invalid/live.m3u8?channel=2' }, selection.signal, state);
    await vi.dynamicImportSettled();
    expect(play).toHaveBeenCalledOnce();
    expect(new URL(audio.src).pathname).toBe('/live.m3u8');
    expect(lookup).not.toHaveBeenCalled();
    selection.abort();
    audio.dispatchEvent(new Event('error'));
    expect(state).not.toHaveBeenCalled();
  } finally {
    selection.abort();
    vi.doUnmock('hls.js');
  }
});
