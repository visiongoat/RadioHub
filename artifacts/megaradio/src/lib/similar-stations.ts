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

// Only expand to a parent style or one of its direct subgenres. A secondary
// tag by itself (e.g. talk on a sports station) is not a similarity signal.
const genreFamilies = [
  ['folk', 'folk-music', 'turkish-folk', 'turku', 'türkü'],
  ['arabesk', 'arabesk-fantazi'],
  ['pop', 'hits', 'turkish-pop', 'top-40', 'top40', 'adult-contemporary'],
  ['rock', 'classic-rock', 'alternative-rock', 'hard-rock', 'indie-rock'],
  ['jazz', 'smooth-jazz', 'vocal-jazz', 'bebop', 'swing', 'big-band'],
  ['classical', 'baroque', 'opera', 'chamber-music', 'orchestral'],
  ['electronic', 'house', 'deep-house', 'techno', 'trance', 'edm', 'dance'],
  ['ambient', 'chillout', 'chill-out', 'downtempo', 'lounge', 'relaxation'],
  ['news', 'news-talk', 'current-affairs', 'political-talk'],
];

export function relatedGenre([primary, ...secondary]: string[]): string | undefined {
  const family = genreFamilies.find(group => group.includes(primary));
  if (!family) return;
  const [parent, ...children] = family;
  if (primary !== parent) return parent;
  return secondary.find(tag => children.includes(tag)) ?? children[0];
}

export interface GenrePool { genre: string; stations: RelatedStation[] }

/** Keep exact matches ahead of related styles and deduplicate across both.
 * Equal scores retain the catalogue's popularity order. */
export function similarStations(source: RelatedStation, genres: string[], pools: GenrePool[]) {
  if (!genres.length) return [];
  const result: RelatedStation[] = [];
  const ids = new Set([source._id]);
  const names = new Set([stationBaseName(source.name)]);
  const streams = new Set(streamUrls(source));
  for (const { genre, stations } of pools) {
    const matches = stations.flatMap(station => {
      if (!station?._id || isExplicitlyFailedStation(station)) return [];
      const tags = stationGenres(station);
      if (!tags.includes(genre)) return [];
      const shared = genres.filter(genre => tags.includes(genre)).length;
      return [{ station, primaryFirst: tags[0] === genre, shared, extra: tags.length - shared }];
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
