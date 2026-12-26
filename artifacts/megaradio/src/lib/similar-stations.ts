import { isExplicitlyFailedStation } from '@/utils/station-availability';

export interface RelatedStation {
  _id: string;
  name?: string;
  country?: string;
  countryCode?: string;
  tags?: string;
  genres?: unknown;
  genre?: unknown;
  url?: string;
  urlResolved?: string;
  [key: string]: any;
}

// Keep the catalogue's genre order. The first genre is the filter, not an
// interchangeable hint: "sports, talk" must not admit a talk-only station.
export function stationGenres(station?: RelatedStation): string[] {
  const values = [station?.genres, station?.genre, station?.tags].flat();
  const genres = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') continue;
    for (const part of value.split(/[,;|]/)) {
      const key = part.normalize('NFKC').trim().toLowerCase().replace(/[\s_]+/g, '-');
      if (!key || key.length > 100 || !/\p{L}/u.test(key) ||
          /^(?:fm|am|radio|radyo|music|online|stream|stereo|hd|mp3|aac\+?|other|unknown|null|undefined)$/.test(key)) continue;
      genres.add(key);
    }
  }
  return [...genres];
}

export function stationBaseName(name = '') {
  if (typeof name !== 'string') return '';
  return name.normalize('NFKC').toLowerCase().replace(/\s+(?:hd|hq|mp3|aac\+?)\s*$/, '').replace(/[^\p{L}\p{M}\p{N}\s]/gu, '')
    .trim().split(/\s+/).slice(0, 2).join(' ');
}

function streamUrls(station: RelatedStation) {
  return [station.url, station.urlResolved].flatMap(url =>
    typeof url === 'string' && /^https?:\/\//i.test(url.trim()) ? [url.trim()] : []);
}

export const SIMILAR_LIMIT = 12;

/** Rank each country pool separately. Equal scores retain the catalogue's
 * popularity order. A global result never displaces a local match. */
export function similarStations(source: RelatedStation, genres: string[], pools: RelatedStation[][]) {
  const [primary] = genres;
  if (!primary) return [];
  const result: RelatedStation[] = [];
  const ids = new Set([source._id]);
  const names = new Set([stationBaseName(source.name)]);
  const streams = new Set(streamUrls(source));
  for (const pool of pools) {
    const matches = pool.flatMap(station => {
      if (!station?._id || isExplicitlyFailedStation(station)) return [];
      const tags = stationGenres(station);
      if (!tags.includes(primary)) return [];
      const shared = genres.filter(genre => tags.includes(genre)).length;
      return [{ station, primaryFirst: tags[0] === primary, shared, extra: tags.length - shared }];
    });
    matches.sort((a, b) => Number(b.primaryFirst) - Number(a.primaryFirst) ||
      b.shared - a.shared || a.extra - b.extra);
    for (const { station } of matches) {
      const name = stationBaseName(station.name);
      const urls = streamUrls(station);
      if (!name || !urls.length || ids.has(station._id) || names.has(name) || urls.some(url => streams.has(url))) continue;
      result.push(station);
      ids.add(station._id);
      names.add(name);
      for (const url of urls) streams.add(url);
      if (result.length === SIMILAR_LIMIT) return result;
    }
  }
  return result;
}
