import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { apiRequest } from './queryClient';

export type PairedTV = { deviceId: string; deviceName: string; lastSeenAt: string; receiver?: string };

// Keep the same heartbeat and clock-skew bounds as the mobile TV picker.
export function online(tv: PairedTV, now = Date.now()) {
  const age = now - Date.parse(tv.lastSeenAt);
  return age >= -20_000 && age < 20_000;
}

export function onlineTVs(devices: PairedTV[], now = Date.now()) {
  const seen = new Set<string>();
  return devices.filter(tv => online(tv, now))
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))
    .filter(tv => {
      // Re-pairing a receiver can create a new device ID. Names are not unique.
      const key = tv.receiver ? 'receiver:' + tv.receiver.toLowerCase() : 'device:' + tv.deviceId;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export async function listTVs(signal: AbortSignal): Promise<PairedTV[]> {
  const response = await apiRequest('GET', '/api/cast/devices', { signal });
  const { devices } = await response.json();
  if (!Array.isArray(devices)) throw new Error('Invalid TV list');
  return devices.filter(tv => typeof tv?.deviceId === 'string' && tv.deviceId)
    .map(tv => ({
      deviceId: tv.deviceId, deviceName: tv.deviceName || tv.platform || 'TV', lastSeenAt: tv.lastSeenAt,
      receiver: typeof tv.receiver === 'string' ? tv.receiver.trim() : undefined,
    }));
}

export async function tvCommand(deviceId: string, type: 'play' | 'resume' | 'pause' | 'stop' | 'volume',
  signal: AbortSignal, payload?: Record<string, unknown>) {
  const res = await apiRequest('POST', '/api/cast/command', {
    signal, body: { deviceId, type: 'cast:' + type, ...payload },
  });
  if ((await res.json()).ok !== true) throw new Error('TV rejected command');
}

export async function tvStatus(deviceId: string, signal: AbortSignal) {
  const res = await apiRequest('GET', '/api/cast/now-playing?deviceId=' + encodeURIComponent(deviceId), { signal });
  return res.json() as Promise<{isPlaying: boolean; requestId?: string; stationId?: string; stationName?: string; updatedAt?: string}>;
}

function delay(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, 900);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

// The queue acknowledges delivery separately from actual playback on the TV.
export async function transferToTV(tv: PairedTV, station: Station, signal: AbortSignal) {
  const requestId = crypto.randomUUID();
  const sent = Date.now();
  const { _id, name, url, urlResolved, favicon, country, countryCode, codec, bitrate, tags } = station;
  await tvCommand(tv.deviceId, 'play', signal, { requestId, station: {
    _id, name, url, url_resolved: urlResolved || url, favicon, country, countrycode: countryCode, codec, bitrate, tags,
  } });
  while (!signal.aborted) {
    const status = await tvStatus(tv.deviceId, signal).catch(error => {
      if (signal.aborted || /^(401|403|404):/.test(error.message)) throw error;
      return null;
    });
    if (status?.isPlaying === true) {
      // Older receivers have no request ID. Never accept a stale report.
      const matches = status.stationId ? status.stationId === _id : status.stationName === name;
      if (status.requestId ? status.requestId === requestId : matches && Date.parse(status.updatedAt || '') >= sent - 1500) {
        return requestId;
      }
    }
    if (!signal.aborted) await delay(signal);
  }
  throw signal.reason;
}
