import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { getStationLogoUrl } from '@/components/ui/station-logo';
import { chatGet } from '@/lib/chat-workflow';
import { getStreamProxyUrl, resolveStreamUrl } from '@/lib/utils';
import type Hls from 'hls.js';

type CatalogStation = Station & { genres?: string[] };
export type DiscoveryStation = CatalogStation & { artwork: string };
const verified = new Map<string, { station: DiscoveryStation; until: number }>();
const quarantine = new Map<string, number>();
const history = new Map<string, string[]>();

function prune(cache: Map<string, number> | typeof verified) {
  for (const [id, value] of cache) if ((typeof value === 'number' ? value : value.until) <= Date.now()) cache.delete(id);
}

export function rejectDiscoveryStation(id: string) {
  verified.delete(id);
  prune(quarantine);
  quarantine.set(id, Date.now() + 90_000);
}

export function recentlyDiscovered(owner: string) { return history.get(owner) ?? []; }

export function rememberDiscovery(owner: string, id: string) {
  history.set(owner, [id, ...recentlyDiscovered(owner).filter(value => value !== id)].slice(0, 60));
}

const genreAliases: Record<string, string[]> = {
  love: ['romantic', 'romance', 'romantica', 'romanticas', 'romantico', 'romanticos'],
  electronic: ['electronica', 'dance', 'house', 'techno', 'trance'],
  'hip-hop': ['hiphop', 'rap'],
  rnb: ['r&b', 'rhythm and blues'],
  folk: ['traditional'],
  turkish: ['turkce'],
  world: ['world music'],
  ambient: ['chillout'],
  latin: ['latino', 'salsa', 'reggaeton'],
};

function genreTerm(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-_]/g, ' ').trim();
}

function matchesGenre(station: CatalogStation, genre: string) {
  const values = [...(station.genres ?? []), station.genre ?? '', ...(station.tags ?? '').split(','),
    ...(genre === 'turkish' ? [station.language ?? ''] : [])].map(genreTerm);
  return [genre, ...(genreAliases[genre] ?? [])].map(genreTerm)
    .some(term => values.some(value => value === term || value.startsWith(term + ' ')));
}

export function discoveryStationIsEligible(id: string) {
  const blockedUntil = quarantine.get(id);
  return blockedUntil === undefined || blockedUntil <= Date.now();
}

export async function loadDiscoveryDeck(genres: string[], signal: AbortSignal): Promise<DiscoveryStation[]> {
  const pools = await Promise.all(genres.map(async genre => {
    const terms = genre === 'love' ? ['love', 'romantic'] : [genre];
    const pages = await Promise.all(terms.map(term => chatGet<{ stations?: CatalogStation[]; data?: CatalogStation[] } | CatalogStation[]>(
      '/api/stations?' + new URLSearchParams({ genre: term, page: '1', limit: '64', sort: 'clickCount', order: 'desc', excludeBroken: 'true' }), signal)));
    return pages.flatMap(result => Array.isArray(result) ? result : result.stations ?? result.data ?? [])
      .filter(station => station.lastCheckOk !== false && (station.urlResolved || station.url)
        && matchesGenre(station, genre))
      .map(station => ({ ...station, artwork: getStationLogoUrl(station, 256) }))
      .filter(station => !/(?:no-image|logo-icon|default[-_]?station[-_]?logo|placeholder|\/logo\.)/i.test(station.artwork));
  }));
  const deck = new Map<string, DiscoveryStation>();
  for (let index = 0; index < Math.max(...pools.map(pool => pool.length), 0); index++) {
    for (const pool of pools) {
      const station = pool[index];
      if (station && /^[a-f0-9]{24}$/i.test(station._id)) deck.set(station._id, station);
    }
  }
  return [...deck.values()];
}

function checkArtwork(url: string, signal: AbortSignal) {
  return new Promise<boolean>(resolve => {
    const artwork = new Image();
    const finish = (ok: boolean) => {
      artwork.onload = null;
      artwork.onerror = null;
      signal.removeEventListener('abort', abort);
      if (!ok) artwork.removeAttribute('src');
      resolve(ok);
    };
    const abort = () => finish(false);
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    artwork.onload = () => finish(artwork.naturalWidth > 0 && artwork.naturalHeight > 0);
    artwork.onerror = abort;
    artwork.src = url;
  });
}

function decodeSilently(url: string, signal: AbortSignal) {
  return new Promise<boolean>(resolve => {
    const audio = new Audio();
    audio.muted = true;
    audio.preload = 'auto';
    let engine: Hls | undefined;
    let done = false;
    const finish = (valid: boolean) => {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', abort);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('error', abort);
      engine?.destroy();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      resolve(valid);
    };
    const abort = () => finish(false);
    const onTime = () => {
      if (!audio.paused && audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && audio.currentTime > .1) finish(true);
    };
    const play = () => { void audio.play().catch(abort); };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('error', abort);
    if (/\.m3u8(?:[?#]|$)/i.test(url) && !audio.canPlayType('application/vnd.apple.mpegurl')) {
      void import('hls.js').then(({ default: HlsPlayer }) => {
        if (done) return;
        if (!HlsPlayer.isSupported()) { abort(); return; }
        engine = new HlsPlayer({ enableWorker: false });
        engine.on(HlsPlayer.Events.ERROR, (_event, error) => { if (error.fatal) abort(); });
        engine.on(HlsPlayer.Events.MANIFEST_PARSED, play);
        engine.loadSource(url);
        engine.attachMedia(audio);
      }).catch(abort);
    } else {
      audio.src = url;
      play();
    }
  });
}

export async function verifyDiscoveryStation(station: DiscoveryStation, signal: AbortSignal): Promise<DiscoveryStation | null> {
  if (signal.aborted) return null;
  prune(verified);
  prune(quarantine);
  if (quarantine.has(station._id)) return null;
  const cached = verified.get(station._id);
  if (cached) return cached.station;
  const budget = AbortSignal.any([signal, AbortSignal.timeout(4900)]);
  try {
    let source = station.urlResolved || station.url;
    if (!/^https?:\/\//i.test(source)) return null;
    if (/\.(?:pls|m3u)(?:[?#]|$)/i.test(source)) {
      const response = await fetch(getStreamProxyUrl('/api/stream/resolve?url=' + encodeURIComponent(source)), { signal: budget });
      const playlist = response.ok ? await response.json() : null;
      source = playlist?.candidates?.find((candidate: unknown) => typeof candidate === 'string' && /^https?:\/\//i.test(candidate)) ?? '';
    }
    if (source && await checkArtwork(station.artwork, budget) &&
      await decodeSilently(resolveStreamUrl(source, station), budget) && !signal.aborted) {
      const entry = { ...station, url: source, urlResolved: source };
      verified.set(station._id, { station: entry, until: Date.now() + 45_000 });
      return entry;
    }
  } catch {
    // Network and decoder errors both disqualify a candidate.
  }
  if (!signal.aborted) rejectDiscoveryStation(station._id);
  return null;
}
