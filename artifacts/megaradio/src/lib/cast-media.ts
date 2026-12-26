import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { getStationCountryName } from '@workspace/seo-shared/seo-config';
import { normalizePublicStationLogoUrl } from '@workspace/seo-shared/station-logo-url';
import { resolveStreamUrl } from './utils';

export const MEGA_CAST_APP_ID = '94952E1F';
export interface CastTrack {
  title?: string;
  artist?: string;
  observedAt?: number;
  station?: string;
}

export function castMedia(station: Station, language: string, track?: CastTrack | null, genre?: string) {
  const raw = station.urlResolved?.trim() || station.url?.trim();
  if (!raw || !/^https?:\/\//i.test(raw)) throw new Error('Invalid radio URL');
  const source = new URL(raw);
  if (source.username || source.password) throw new Error('Private stream');
  const url = new URL(resolveStreamUrl(raw, station), location.origin).href;
  const path = source.pathname.toLowerCase();
  const codec = station.codec?.toLowerCase() || '';
  const contentType = station.hls || path.endsWith('.m3u8') ? 'application/x-mpegURL'
    : path.endsWith('.aac') || codec.startsWith('aac') ? 'audio/aac'
    : path.endsWith('.ogg') || /^(opus|vorbis|ogg)$/.test(codec) ? 'audio/ogg'
    : path.endsWith('.flac') || codec === 'flac' ? 'audio/flac' : 'audio/mpeg';
  const logo = normalizePublicStationLogoUrl(station.logoAssets?.webp256 || station.logoAssets?.webp96 ||
    station.favicon || '/images/logo-icon.webp');
  const image = new URL(logo || '/images/logo-icon.webp', location.origin);
  const imageUrl = image.protocol === 'https:' && !image.username && !image.password ? image.href : undefined;
  const genres = (station.tags || station.genre || '').split(/[,;]/).map(t => t.trim()).filter(Boolean).slice(0, 8);
  const observedAt = track?.observedAt;
  const now = Date.now();
  const title = track?.title?.trim();
  const nowPlaying = title && title !== station.name && (!track?.station || track.station === station.name) &&
    typeof observedAt === 'number' && observedAt <= now + 5000 && observedAt + 120000 > now
    ? { title, artist: track?.artist, observedAt, expiresAt: observedAt + 120000 } : null;
  return {
    url, contentType, imageUrl,
    customData: {
      stationId: station._id, stationName: station.name, language, genres, genre: genre || genres[0] || '',
      country: getStationCountryName(station, language), playbackState: 'playing', nowPlaying,
    },
  };
}
