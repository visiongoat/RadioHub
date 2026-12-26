// @vitest-environment-options {"url": "https://themegaradio.com/"}
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GlobalPlayerProvider, useGlobalPlayer } from '../src/hooks/useGlobalPlayer';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useChromecast } from '../src/hooks/useChromecast';
import { castMedia } from '../src/lib/cast-media';

vi.mock('@/services/metadata-client', () => ({ createMetadataClient: () => ({ subscribe: vi.fn(), trackStream: vi.fn(), disconnect: vi.fn() }) }));
vi.mock('@/lib/logger', () => ({ logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const station = { _id: 'abc', name: 'Radio Test', country: 'Türkiye', countryCode: 'TR',
  tags: 'sports,talk', url: 'https://stream.example.invalid/live' };
function sender() {
  const events = new Map<string, Set<() => void>>();
  function emit(type: string) { events.get(type)?.forEach(listener => listener()); }
  const emitter = {
    addEventListener(type: string, listener: () => void) {
      if (!events.has(type)) events.set(type, new Set());
      events.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: () => void) { events.get(type)?.delete(listener); },
  };
  let connected = false;
  const status = { playerState: 'BUFFERING', media: null as any };
  const session = {
    getCastDevice: () => ({ friendlyName: 'Living room' }),
    getMediaSession: () => status,
    loadMedia: vi.fn(async request => { status.media = request.media; }),
  };
  const context = {
    ...emitter, setOptions: vi.fn(), getCastState: () => 'NOT_CONNECTED',
    getCurrentSession: () => connected ? session : null,
    requestSession: vi.fn(async () => { connected = true; emit('session'); }),
    endCurrentSession: vi.fn(() => { connected = false; emit('session'); }),
  };
  const controls = { ...emitter, playOrPause: vi.fn(), muteOrUnmute: vi.fn(), setVolumeLevel: vi.fn() };
  vi.stubGlobal('chrome', { cast: { AutoJoinPolicy: { TAB_AND_ORIGIN_SCOPED: 'tab' },
    Image: class { constructor(public url: string) {} }, media: {
      MediaInfo: class { constructor(public contentId: string, public contentType: string) {} },
      MusicTrackMediaMetadata: class {}, LoadRequest: class { constructor(public media: any) {} },
      StreamType: { LIVE: 'LIVE' },
    } } });
  vi.stubGlobal('cast', { framework: {
    CastContext: { getInstance: () => context }, CastState: { NO_DEVICES_AVAILABLE: 'unavailable' },
    CastContextEventType: { CAST_STATE_CHANGED: 'cast', SESSION_STATE_CHANGED: 'session' },
    RemotePlayer: class { volumeLevel = .8; isMuted = false; },
    RemotePlayerController: class { constructor() { return controls; } },
    RemotePlayerEventType: { PLAYER_STATE_CHANGED: 'player', MEDIA_INFO_CHANGED: 'media', VOLUME_LEVEL_CHANGED: 'volume', IS_MUTED_CHANGED: 'muted' },
  } });
  return { context, status, controls, session, emit };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

it('keeps the local player until the matching live radio starts, then controls the receiver from either subscriber', async () => {
  const { context, status, controls, session, emit } = sender();
  const panel = renderHook(useChromecast).result;
  const player = renderHook(useChromecast).result;
  expect(context.setOptions).toHaveBeenCalledWith({ receiverApplicationId: '94952E1F', autoJoinPolicy: 'tab' });
  let transfer!: Promise<boolean>;
  await act(async () => { transfer = panel.current.sendStation(station, 'tr', null, 'Spor'); });
  expect(panel.current.busy).toBe(true);
  expect(player.current.station).toBeNull();
  expect(session.loadMedia).toHaveBeenCalledWith(expect.objectContaining({ autoplay: true, media: expect.objectContaining({
    streamType: 'LIVE', contentId: station.url, contentType: 'audio/mpeg',
    customData: expect.objectContaining({ stationId: 'abc', stationName: 'Radio Test', language: 'tr', genre: 'Spor', castIntentId: expect.any(String) }),
  }) }));
  const intent = status.media.customData.castIntentId;
  status.media.customData.castIntentId = 'older';
  status.playerState = 'PLAYING';
  act(() => emit('player'));
  expect(player.current.station).toBeNull();
  status.media.customData.castIntentId = intent;
  await act(async () => { emit('player'); await transfer; });
  expect(player.current).toMatchObject({ station, playing: true, busy: false, deviceName: 'Living room', volume: .8 });
  player.current.pause();
  status.playerState = 'PAUSED';
  act(() => emit('player'));
  expect(panel.current.playing).toBe(false);
  player.current.play();
  player.current.toggleMute();
  player.current.setVolume(.6);
  expect(controls.playOrPause).toHaveBeenCalledTimes(2);
  expect(controls.setVolumeLevel).toHaveBeenCalledOnce();
  expect(controls.muteOrUnmute).toHaveBeenCalledOnce();
  await act(async () => {
    status.playerState = 'PLAYING';
    await panel.current.sendStation({ ...station, _id: 'second' }, 'tr');
  });
  expect(context.requestSession).toHaveBeenCalledOnce();
  expect(player.current.station?._id).toBe('second');
  act(() => panel.current.stopCasting());
  expect(context.endCurrentSession).toHaveBeenCalledWith(true);
  expect(player.current.station).toBeNull();
});

it('cancels a pending handoff and ignores late events', async () => {
  const { status, emit, context } = sender();
  const { result } = renderHook(useChromecast);
  let transfer!: Promise<boolean>;
  await act(async () => { transfer = result.current.sendStation(station, 'tr'); });
  await act(async () => { result.current.cancelTransfer(); await transfer; });
  status.playerState = 'PLAYING';
  act(() => emit('player'));
  expect(context.endCurrentSession).toHaveBeenCalledWith(true);
  expect(result.current).toMatchObject({ busy: false, station: null, playing: false });
});

it('does not switch playback on a failed or timed out LOAD', async () => {
  vi.useFakeTimers();
  const { session } = sender();
  const { result } = renderHook(useChromecast);
  session.loadMedia.mockRejectedValueOnce(new Error('receiver rejected'));
  await act(async () => { await expect(result.current.sendStation(station, 'tr')).rejects.toThrow('receiver rejected'); });
  await act(async () => {
    const rejected = expect(result.current.sendStation(station, 'tr')).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(18001);
    await rejected;
  });
  expect(result.current).toMatchObject({ busy: false, station: null });
});

it('supports late SDK initialization and a cancelled device picker', async () => {
  const { result } = renderHook(useChromecast);
  expect(result.current.supported).toBe(false);
  const { context, session } = sender();
  act(() => { window.dispatchEvent(new Event('mega:cast-ready')); });
  expect(result.current.supported).toBe(true);
  context.requestSession.mockRejectedValueOnce('cancel');
  await act(async () => { await expect(result.current.sendStation(station, 'tr')).rejects.toBe('cancel'); });
  expect(session.loadMedia).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ busy: false, station: null });
});

it('uses public HTTPS playback and artwork, and never forwards another station’s or expired metadata', () => {
  const data = castMedia({ ...station, url: 'http://example.invalid/a.m3u8' }, 'en');
  const relay = new URL(data.url);
  expect(relay.protocol).toBe('https:');
  expect(relay.pathname).toBe('/api/stream/' + Buffer.from('http://example.invalid/a.m3u8').toString('base64url'));
  expect(data.contentType).toBe('application/x-mpegURL');
  const track = { title: 'Track', artist: 'Artist', observedAt: Date.now() };
  expect(castMedia(station, 'tr', track).customData.nowPlaying).toMatchObject(track);
  expect(castMedia(station, 'tr', { ...track, station: 'elsewhere' }).customData.nowPlaying).toBeNull();
  expect(castMedia(station, 'tr', { ...track, observedAt: Date.now() - 150000 }).customData.nowPlaying).toBeNull();
  expect(() => castMedia({ ...station, url: 'file:///local' }, 'tr')).toThrow();
});

it('stops local audio only after confirmed receiver playback, and routes the player controls to Cast', async () => {
  const { status, emit, controls } = sender();
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}), text: async () => '' })));
  const client = new QueryClient();
  client.setQueryData(['/api/auth/me'], { authenticated: false, user: null });
  const { result, unmount } = renderHook(() => ({ player: useGlobalPlayer(), cast: useChromecast() }), {
    wrapper: ({ children }) => <QueryClientProvider client={client}><GlobalPlayerProvider>{children}</GlobalPlayerProvider></QueryClientProvider>,
  });
  await act(async () => { await result.current.player.playStation(station); });
  expect(play).toHaveBeenCalled();
  pause.mockClear();
  play.mockClear();
  let handoff!: Promise<boolean>;
  await act(async () => { handoff = result.current.cast.sendStation(station, 'tr'); });
  expect(pause).not.toHaveBeenCalled();
  status.playerState = 'PLAYING';
  await act(async () => { emit('player'); await handoff; });
  expect(pause).toHaveBeenCalled();
  expect(result.current.player.isPlaying).toBe(true);
  act(() => result.current.player.pauseStation());
  expect(controls.playOrPause).toHaveBeenCalledOnce();
  act(() => result.current.cast.stopCasting());
  expect(result.current.player.isPlaying).toBe(false);
  expect(play).not.toHaveBeenCalled();
  unmount();
  client.clear();
});
