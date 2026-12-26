import { useSyncExternalStore } from 'react';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { castMedia, MEGA_CAST_APP_ID, type CastTrack } from '@/lib/cast-media';

declare global {
  interface Window {
    cast?: any;
    chrome?: any;
  }
}

interface CastState {
  supported: boolean;
  isAvailable: boolean;
  deviceName: string;
  busy: boolean;
  station: Station | null;
  playing: boolean;
  buffering: boolean;
  volume: number;
  muted: boolean;
}

const idle: CastState = {
  supported: false, isAvailable: false, deviceName: '', busy: false,
  station: null, playing: false, buffering: false, volume: 0, muted: false,
};
let state = idle;
const subscribers = new Set<() => void>();
let context: any, remote: any, controller: any;
let teardown: (() => void) | undefined;
let transfer: AbortController | undefined;
let owner = '';
let sequence = 0;
let activeIntent = '';

function publish(patch: Partial<CastState>) {
  const next = { ...state, ...patch };
  if ((Object.keys(patch) as Array<keyof CastState>).every(key => state[key] === next[key])) return;
  state = next;
  subscribers.forEach(update => update());
}

function trackReceiver() {
  const session = context.getCurrentSession();
  const media = session?.getMediaSession();
  const station = state.station;
  const matches = !!activeIntent && media?.media?.customData?.castIntentId === activeIntent;
  const available = context.getCastState() !== window.cast.framework.CastState.NO_DEVICES_AVAILABLE;
  const playing = media?.playerState === 'PLAYING';
  const buffering = media?.playerState === 'BUFFERING';
  const ended = !session || !matches || media.playerState === 'IDLE';
  publish({
    supported: true, isAvailable: available, deviceName: session?.getCastDevice()?.friendlyName || '',
    volume: remote.volumeLevel ?? 0, muted: !!remote.isMuted,
    ...(station && !transfer && (ended
      ? { station: null, playing: false, buffering: false }
      : { playing, buffering })),
  });
}

// One sender context across the station page, mini player and lazy audio provider.
function initialize() {
  const framework = window.cast?.framework;
  if (context || !framework || !window.chrome?.cast?.media) return;
  try {
    context = framework.CastContext.getInstance();
    context.setOptions({
      receiverApplicationId: MEGA_CAST_APP_ID,
      autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.TAB_AND_ORIGIN_SCOPED,
    });
    remote = new framework.RemotePlayer();
    controller = new framework.RemotePlayerController(remote);
    const events = framework.CastContextEventType;
    const sessionChange = () => {
      if (!context.getCurrentSession() && state.station) transfer?.abort();
      trackReceiver();
    };
    const types = framework.RemotePlayerEventType;
    const updates = [types.PLAYER_STATE_CHANGED, types.MEDIA_INFO_CHANGED, types.VOLUME_LEVEL_CHANGED, types.IS_MUTED_CHANGED];
    context.addEventListener(events.CAST_STATE_CHANGED, trackReceiver);
    context.addEventListener(events.SESSION_STATE_CHANGED, sessionChange);
    updates.forEach(type => controller.addEventListener(type, trackReceiver));
    teardown = () => {
      context.removeEventListener(events.CAST_STATE_CHANGED, trackReceiver);
      context.removeEventListener(events.SESSION_STATE_CHANGED, sessionChange);
      updates.forEach(type => controller.removeEventListener(type, trackReceiver));
    };
    trackReceiver();
  } catch {
    teardown?.();
    context = remote = controller = teardown = undefined;
    publish(idle);
  }
}

function subscribe(update: () => void) {
  subscribers.add(update);
  if (subscribers.size === 1) {
    window.addEventListener('mega:cast-ready', initialize);
    initialize();
  }
  return () => {
    subscribers.delete(update);
    if (subscribers.size) return;
    window.removeEventListener('mega:cast-ready', initialize);
    transfer?.abort();
    teardown?.();
    context = remote = controller = teardown = undefined;
    state = idle;
  };
}

function stopCasting() {
  transfer?.abort();
  context?.endCurrentSession(true);
  activeIntent = '';
  publish({ station: null, playing: false, buffering: false, deviceName: '' });
}

// A successful LOAD only acknowledges the request. The browser continues to
// play until CAF reports PLAYING for this station and this exact transfer.
function loadAndConfirm(session: any, request: any, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const target = controller;
    const event = window.cast.framework.RemotePlayerEventType.PLAYER_STATE_CHANGED;
    const expected = request.media.customData;
    const timer = setTimeout(() => finish(new Error('Cast playback timeout')), 18000);
    const abort = () => finish(new DOMException('Cancelled', 'AbortError'));
    let settled = false;
    function finish(error?: unknown) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      target.removeEventListener(event, check);
      if (error) reject(error);
      else resolve();
    }
    function check() {
      if (signal.aborted || context?.getCurrentSession() !== session) return abort();
      const media = session.getMediaSession();
      const actual = media?.media?.customData;
      if (!actual || actual.castIntentId !== expected.castIntentId || actual.stationId !== expected.stationId ||
          actual.castOwnerId !== expected.castOwnerId || actual.castSequence !== expected.castSequence) return;
      if (media.playerState === 'PLAYING') finish();
      else if (media.playerState === 'IDLE' && media.idleReason === 'ERROR') finish(new Error('Cast media error'));
    }
    signal.addEventListener('abort', abort, { once: true });
    target.addEventListener(event, check);
    try {
      session.loadMedia(request).then(check, (error: unknown) => finish(error || new Error("Cast load failed")));
    } catch (error) { finish(error); }
  });
}

async function sendStation(station: Station, language: string, track?: CastTrack | null, genre?: string) {
  if (transfer || !context) return false;
  const data = castMedia(station, language, track, genre);
  const pending = new AbortController();
  transfer = pending;
  publish({ busy: true });
  const receiver = context;
  const existing = receiver.getCurrentSession();
  let session = existing;
  try {
    if (!session) {
      await receiver.requestSession();
      session = receiver.getCurrentSession();
    }
    if (!session) return false;
    if (pending.signal.aborted) {
      if (!existing) receiver.endCurrentSession(true);
      return false;
    }
    const api = window.chrome.cast;
    const media = new api.media.MediaInfo(data.url, data.contentType);
    media.streamType = api.media.StreamType.LIVE;
    owner ||= crypto.randomUUID();
    const intent = owner + '-' + ++sequence;
    media.customData = { ...data.customData, castOwnerId: owner, castIntentId: intent, castSequence: sequence, metadataSequence: 1 };
    const metadata = new api.media.MusicTrackMediaMetadata();
    metadata.title = data.customData.nowPlaying?.title || station.name;
    metadata.albumName = 'MegaRadio';
    if (data.customData.nowPlaying?.artist) metadata.artist = data.customData.nowPlaying.artist;
    if (data.imageUrl) metadata.images = [new api.Image(data.imageUrl)];
    media.metadata = metadata;
    const request = new api.media.LoadRequest(media);
    request.autoplay = true;
    await loadAndConfirm(session, request, pending.signal);
    if (pending.signal.aborted || receiver.getCurrentSession() !== session) return false;
    activeIntent = intent;
    publish({ station, playing: true, buffering: false });
    return true;
  } catch (error) {
    if (!existing && session && receiver.getCurrentSession() === session) receiver.endCurrentSession(true);
    if (!pending.signal.aborted) throw error;
    return false;
  } finally {
    if (transfer === pending) {
      transfer = undefined;
      publish({ busy: false });
      if (context) trackReceiver();
    }
  }
}

export function useChromecast() {
  const snapshot = useSyncExternalStore(subscribe, () => state, () => idle);
  return {
    ...snapshot, sendStation, stopCasting,
    cancelTransfer: () => transfer?.abort(),
    play: () => { if (state.station && !state.playing && !state.buffering) controller.playOrPause(); },
    pause: () => { if (state.playing) controller.playOrPause(); },
    toggleMute: () => controller.muteOrUnmute(),
    setVolume: (value: number) => {
      if (!Number.isFinite(value)) return;
      remote.volumeLevel = Math.min(1, Math.max(0, value));
      controller.setVolumeLevel();
      if (value > 0 && remote.isMuted) controller.muteOrUnmute();
    },
  };
}
