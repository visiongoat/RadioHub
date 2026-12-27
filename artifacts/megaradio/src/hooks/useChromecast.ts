import { useSyncExternalStore } from 'react';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { listTVs, online, transferToTV, tvCommand, tvStatus, type PairedTV } from '@/lib/paired-tv';
import { castMedia, MEGA_CAST_APP_ID, type CastTrack } from '@/lib/cast-media';
import { waitForDevicePicker } from '@/lib/device-picker';

declare global {
  interface Window {
    cast?: any;
    chrome?: any;
  }
}

interface CastState {
  tv: (PairedTV & { accountId: string; requestId: string }) | null;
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
  tv: null, supported: false, isAvailable: false, deviceName: '', busy: false,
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
  if (state.tv) return publish({ supported: true, isAvailable: available });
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
      if (!context.getCurrentSession() && state.station && !state.tv) transfer?.abort();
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
    publish({ supported: false, isAvailable: false });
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
    clearTV();
    teardown?.();
    context = remote = controller = teardown = undefined;
    state = idle;
  };
}

let pendingAccount: string | undefined;
let tvControl: AbortController | undefined;
let monitor: ReturnType<typeof setTimeout> | undefined;
let volumeTimer: ReturnType<typeof setTimeout> | undefined;
let lastVolume = 0.7;
let lastAudible = 0.7;

function clearTV() {
  clearTimeout(monitor);
  clearTimeout(volumeTimer);
  tvControl?.abort();
  tvControl = undefined;
  if (state.tv) publish({ tv: null, deviceName: '', station: null, playing: false, buffering: false });
}

export function checkTVAccount(accountId?: string) {
  if (pendingAccount && pendingAccount !== accountId) transfer?.abort();
  if (state.tv && state.tv.accountId !== accountId) clearTV();
}

function watchTV(tv: NonNullable<CastState['tv']>, signal: AbortSignal, failures = 0, checkedAt = Date.now()) {
  clearTimeout(monitor);
  monitor = setTimeout(async () => {
    if (signal.aborted || state.tv !== tv) return;
    try {
      // Playback reports can outlive a powered-off TV. Check its heartbeat too.
      if (Date.now() - checkedAt >= 30_000) {
        const devices = await listTVs(signal);
        if (signal.aborted || state.tv !== tv) return;
        if (!devices.some(device => device.deviceId === tv.deviceId && online(device))) return clearTV();
        checkedAt = Date.now();
      }
      const now = await tvStatus(tv.deviceId, signal);
      if (signal.aborted || state.tv !== tv) return;
      failures = 0;
      if (!transfer) {
        const sameStation = now.stationId ? now.stationId === state.station?._id : now.stationName === state.station?.name;
        if (now.requestId ? now.requestId !== tv.requestId : !sameStation) return clearTV();
        publish({ playing: now.isPlaying === true });
      }
    } catch (error) {
      if (signal.aborted || state.tv !== tv) return;
      if (/^(401|403|404):/.test(String((error as Error).message)) || ++failures >= 3) return clearTV();
    }
    watchTV(tv, signal, failures, checkedAt);
  }, 6000);
}

async function sendToTV(device: PairedTV, accountId: string, station: Station) {
  if (!accountId || transfer || (state.station && !state.tv)) return false;
  const pending = new AbortController();
  transfer = pending;
  pendingAccount = accountId;
  publish({ busy: true });
  const deadline = setTimeout(() => pending.abort(new DOMException('TV timeout', 'TimeoutError')), 18_000);
  try {
    const requestId = await transferToTV(device, station, pending.signal);
    if (pending.signal.aborted) throw pending.signal.reason;
    const tv = { ...device, accountId, requestId };
    tvControl?.abort();
    tvControl = new AbortController();
    if (!state.tv) lastVolume = lastAudible = 0.7;
    publish({ tv, station, playing: true, buffering: false, deviceName: device.deviceName,
      volume: lastVolume, muted: lastVolume === 0 });
    watchTV(tv, tvControl.signal);
    return true;
  } finally {
    clearTimeout(deadline);
    if (transfer === pending) {
      pendingAccount = undefined;
      transfer = undefined;
      publish({ busy: false });
    }
  }
}

function controlTV(action: 'pause' | 'resume' | 'stop') {
  const tv = state.tv;
  if (!tv || !tvControl) return;
  void tvCommand(tv.deviceId, action, tvControl.signal).then(() => {
    if (state.tv !== tv) return;
    if (action === 'stop') clearTV();
    else publish({ playing: action === 'resume' });
  }).catch((error: Error) => {
    if (state.tv === tv && /^(401|403|404):/.test(error.message)) clearTV();
  });
}

function setTVVolume(value: number) {
  const tv = state.tv;
  if (value > 0) lastAudible = value;
  publish({ volume: value, muted: value === 0 });
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(() => {
    if (!tv || state.tv !== tv || !tvControl || value === lastVolume) return;
    const volumeDelta = value - lastVolume;
    lastVolume = value;
    void tvCommand(tv.deviceId, 'volume', tvControl.signal, { volumeDelta }).catch(() => {
      if (state.tv === tv && value === lastVolume) {
        lastVolume -= volumeDelta;
        publish({ volume: lastVolume, muted: lastVolume === 0 });
      }
    });
  }, 180);
}

function stopCasting() {
  transfer?.abort();
  if (state.tv) return controlTV('stop');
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
  if (state.tv) return sendToTV(state.tv, state.tv.accountId, station);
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
      // Some embedded browsers expose CAF but never settle a session request.
      // Ignore any late selection after cancellation or timeout.
      await waitForDevicePicker(receiver.requestSession(), pending.signal, state.isAvailable ? 60_000 : 12_000);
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
    ...snapshot, sendStation, sendToTV, stopCasting,
    refresh: () => {
      initialize();
      if (context) trackReceiver();
      else window.dispatchEvent(new Event('mega:cast-request'));
    },
    cancelTransfer: () => transfer?.abort(),
    play: () => {
      if (state.tv) return controlTV('resume');
      if (state.station && !state.playing && !state.buffering) controller.playOrPause();
    },
    pause: () => {
      if (state.tv) return controlTV('pause');
      if (state.playing) controller.playOrPause();
    },
    toggleMute: () => state.tv ? setTVVolume(state.muted ? lastAudible : 0) : controller.muteOrUnmute(),
    setVolume: (value: number) => {
      if (!Number.isFinite(value)) return;
      const level = Math.min(1, Math.max(0, value));
      if (state.tv) return setTVVolume(level);
      remote.volumeLevel = level;
      controller.setVolumeLevel();
      if (value > 0 && remote.isMuted) controller.muteOrUnmute();
    },
  };
}
