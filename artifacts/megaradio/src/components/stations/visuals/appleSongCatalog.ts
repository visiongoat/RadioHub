export type RadioSong = { artist: string; title: string };
export type AppleSong = RadioSong & {
  trackUrl: string;
  artworkUrl: string;
  previewUrl?: string;
};

// Keep version names (live, remix, cover). Normalize the script and punctuation
// used in broadcast tags, including Turkish stations sending ASCII-only ICY.
const spelling = (text: string) => text.normalize('NFKC').toLowerCase()
  .replace(/\u0307/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
// Dots/accents are often lost on Latin radio tags. In other scripts a mark
// may represent an entirely different vowel, consonant or syllable.
const fold = (text: string) => spelling(text).normalize('NFD')
  .replace(/(\p{Script=Latin})\p{M}+/gu, '$1').replace(/ı/g, 'i').normalize('NFC');

function broadcast(song: RadioSong) {
  const title = song.title
    .replace(/(?:\s+(?:ᴴᴰ|[\[(]\s*(?:HD|4K|official (?:music )?(?:video|audio))\s*[\])]))+$/i, '')
    .replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return {artist: song.artist.trim(), title};
}

// An undelimited tag is one search, not a series of guessed name boundaries.
// Only the catalog can establish where the artist ends and the title begins.
function searchableLine(text: string) {
  const line = fold(text);
  return line.length <= 140 && line.includes(' ') && /\p{L}/u.test(line) &&
    !/^(?:listen live|now playing|live radio|live stream|on air|en directo|en vivo|canli yayin)$/.test(line) &&
    !/(?:https?:|www\.|@)/i.test(text);
}

const contributors = (artist: string) => artist.split(/\s*&\s*|\s+(?:x|\/)\s+|,\s+/i);
function recording(song: RadioSong) {
  // A featured artist can appear in either field. Strip just the credit,
  // never any version suffix following the closing bracket.
  const features: string[] = [];
  function separate(text: string) {
    return text.replace(/\s*[(\[]\s*(?:feat(?:uring)?|ft)\.?\s+([^)\]]+)[)\]]|\s+(?:feat(?:uring)?|ft)\.?\s+(.+)$/gi,
      (_, enclosed, trailing) => {
        features.push(...contributors(enclosed ?? trailing));
        return ' ';
      }).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const artist = separate(song.artist).replace(/\s+Λ\s+/g, ' ');
  const title = separate(song.title);
  const names = contributors(artist);
  const artists = names.map(fold).filter(Boolean);
  const credits = [...artists, ...features.map(fold).filter(Boolean)].sort();
  return { artists, credits, title: fold(title), lead: names[0], term: names[0] + ' ' + title };
}

type Recording = ReturnType<typeof recording>;

function creditScore(request: Recording, candidate: Recording) {
  if (!request.artists.length || !candidate.artists.length || !request.title || request.title !== candidate.title) return 0;
  if (request.credits.length === candidate.credits.length &&
      request.credits.every((name, i) => name === candidate.credits[i])) return 4;
  // Either joint artist may be the only one named on air, but never accept
  // a guest mentioned only in the title or a substring of an artist name.
  if (request.credits.length === 1 && candidate.artists.includes(request.artists[0])) return 3;
  // Some ICY tags transcribe the final lowercase L of a collaborator as
  // uppercase I. Only tolerate that single glyph with exact lead AND title.
  if (request.credits.length === 2 && candidate.credits.length === 2 &&
      request.artists[0] === candidate.artists[0]) {
    const guest = request.credits.find(name => name !== request.artists[0]);
    if (guest && guest.length >= 7 && /[il]$/.test(guest) &&
        candidate.credits.includes(guest.slice(0, -1) + (guest.endsWith('i') ? 'l' : 'i'))) return 2;
  }
  return 0;
}

function appleUrl(value: unknown, hosts: RegExp): string | undefined {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password && !url.port && hosts.test(url.hostname)) return url.href;
  } catch { /* malformed catalog record */ }
  return undefined;
}

export function matchAppleSong(song: RadioSong, results: unknown): AppleSong | null {
  if (!Array.isArray(results)) return null;
  const source = broadcast(song);
  const expected = recording(source);
  const inline = !source.artist;
  if (inline ? !searchableLine(source.title) : !expected.artists.length || !expected.title) return null;
  const reversed = recording({ artist: source.title, title: source.artist });
  const line = fold(source.title);
  let best: AppleSong | null = null;
  let bestScore = 0;
  let identity = '';
  let ambiguous = false;
  for (const item of results) {
    if (item?.kind !== 'song' || typeof item.artistName !== 'string' || typeof item.trackName !== 'string') continue;
    const artist = item.artistName.trim();
    const title = item.trackName.trim();
    const candidate = recording({ artist, title });
    if (!candidate.artists.length || !candidate.title) continue;
    // For stations sending "Title - Artist", require both fields to match exactly.
    let score: number;
    if (inline) {
      const full = [artist + ' ' + title, title + ' ' + artist];
      if (!full.some(label => fold(label) === line)) continue;
      score = full.some(label => spelling(label) === spelling(source.title)) ? 5 : 4;
    } else {
      score = creditScore(expected, candidate) || (creditScore(reversed, candidate) === 4 ? 1 : 0);
      if (score === 4 && spelling(source.artist) === spelling(artist) && spelling(source.title) === spelling(title)) score++;
    }
    if (!score || score < bestScore) continue;
    const trackUrl = appleUrl(item.trackViewUrl, /^(?:music|itunes)\.apple\.com$/);
    const images = /(?:^|\.)mzstatic\.com$/;
    const artworkUrl = appleUrl(item.artworkUrl100, images) ?? appleUrl(item.artworkUrl60, images);
    if (!trackUrl || !artworkUrl) continue;
    const previewUrl = appleUrl(item.previewUrl, /(?:^|\.)(?:itunes\.apple\.com|mzstatic\.com)$/);
    const credits = JSON.stringify([candidate.credits, spelling(title), spelling(artist), item.artistId]);
    if (score === bestScore) {
      // A partial duet credit can identify more than one recording.
      if (identity !== credits) ambiguous = true;
      if (best?.previewUrl || !previewUrl) continue;
    } else {
      ambiguous = false;
    }
    bestScore = score;
    identity = credits;
    best = { artist, title, trackUrl, artworkUrl, previewUrl };
  }
  return ambiguous ? null : best;
}

// Cache only catalog metadata in memory, never audio. Artist lookups and
// individual songs share one sliding request budget across station changes.
const MINUTE = 60_000;
const searches: number[] = [];
let limitedUntil = 0;
type Cached<T> = { expires: number; value: T };
const cache = new Map<string, Cached<AppleSong | null>>();
const pending = new Map<string, {result: Promise<AppleSong | null>; retries: Set<(ms: number) => void>}>();
const catalogs = new Map<string, Cached<unknown[]>>();
const loading = new Map<string, Promise<unknown[]>>();

export function storefront(region?: string | null) {
  return region && /^[a-z]{2}$/i.test(region) ? region.toUpperCase() : 'US';
}

class RetryLookup {
  constructor(readonly delay: number) {}
}

async function appleRequest(path: string): Promise<any[]> {
  const now = Date.now();
  while (searches.length && searches[0] <= now - MINUTE) searches.shift();
  if (limitedUntil > now) throw new RetryLookup(limitedUntil - now + 50);
  if (searches.length >= 18) throw new RetryLookup(searches[0] + MINUTE - now + 50);
  searches.push(now);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch('https://itunes.apple.com/' + path, {
      signal: controller.signal, credentials: 'omit',
    });
    if (response.status === 429) {
      limitedUntil = Date.now() + MINUTE;
      throw new RetryLookup(MINUTE);
    }
    if (!response.ok) throw new RetryLookup(3500);
    const rows = (await response.json())?.results;
    if (!Array.isArray(rows)) throw new RetryLookup(3500);
    return rows;
  } finally { clearTimeout(timeout); }
}

// Some releases exist in the artist catalog but not in Apple's text search.
// A small group of exact namesakes can share one query. Compare recordings
// only if Apple returns all requested artist identities in the same storefront.
function artistTracks(name: string, country: string): Promise<unknown[]> {
  const artist = spelling(name);
  if (!artist || artist.length > 100) return Promise.resolve([]);
  const key = JSON.stringify([country, artist]);
  const cached = catalogs.get(key);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.value);
  const running = loading.get(key);
  if (running) return running;
  const request = (async () => {
    const artists = await appleRequest('search?term=' + encodeURIComponent(name) +
      '&country=' + country + '&media=music&entity=musicArtist&limit=10');
    const exact = artists.filter(row => row?.wrapperType === 'artist' &&
      typeof row.artistName === 'string' && spelling(row.artistName) === artist &&
      Number.isSafeInteger(row.artistId) && row.artistId > 0);
    const ids = new Set(exact.map(row => row.artistId));
    const tracks = [];
    if (ids.size > 0 && ids.size <= 3) {
      const rows = await appleRequest('lookup?id=' + [...ids].join(',') + '&country=' + country + '&entity=song&limit=100');
      if (ids.size > 1) {
        const confirmed = new Set(rows.filter(row => row?.wrapperType === 'artist' &&
          typeof row.artistName === 'string' && spelling(row.artistName) === artist).map(row => row.artistId));
        if ([...ids].some(id => !confirmed.has(id))) return [];
      }
      for (const row of rows) {
        if (row?.kind !== 'song' || !ids.has(row.artistId)) continue;
        const { kind, artistId, artistName, trackName, trackViewUrl, artworkUrl100, artworkUrl60, previewUrl } = row;
        tracks.push({kind, artistId, artistName, trackName, trackViewUrl, artworkUrl100, artworkUrl60, previewUrl});
      }
    }
    if (catalogs.size >= 12) catalogs.delete(catalogs.keys().next().value!);
    catalogs.set(key, {value: tracks, expires: Date.now() + (tracks.length ? 15 : 3) * MINUTE});
    return tracks;
  })().finally(() => loading.delete(key));
  loading.set(key, request);
  return request;
}

export function lookupAppleSong(song: RadioSong, region: string, defer?: (delayMs: number) => void): Promise<AppleSong | null> {
  const source = broadcast(song);
  const parsed = recording(source);
  if (!source.artist ? !searchableLine(source.title) : !parsed.artists.length || !parsed.title) return Promise.resolve(null);
  const term = source.artist ? parsed.term : source.title;
  const country = storefront(region);
  const key = JSON.stringify([country, spelling(source.artist), spelling(source.title), parsed.credits]);
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.value);
  let request = pending.get(key);
  if (!request) {
    const retries = new Set<(ms: number) => void>();
    const result = (async () => {
      const results = await appleRequest('search?term=' + encodeURIComponent(term) +
        '&country=' + country + '&media=music&entity=song&limit=10');
      let value = matchAppleSong(song, results);
      if (!value && source.artist) {
        const tracks = await artistTracks(parsed.lead, country);
        // Keep ambiguous or conflicting credits in view during the second pass.
        if (tracks.length) value = matchAppleSong(song, [...results, ...tracks]);
      }
      if (cache.size >= 80) cache.delete(cache.keys().next().value!);
      cache.set(key, {value, expires: Date.now() + (value ? 15 : 3) * MINUTE});
      return value;
    })().catch(error => {
      // A transient failure never becomes a negative catalog hit. Notify each
      // still-visible consumer, including one that joined a pending request.
      for (const retry of retries) retry(error instanceof RetryLookup ? error.delay : 3500);
      return null;
    }).finally(() => pending.delete(key));
    request = { result, retries };
    pending.set(key, request);
  }
  if (defer) request.retries.add(defer);
  return request.result;
}
