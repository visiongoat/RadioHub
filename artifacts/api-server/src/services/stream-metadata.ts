import fetch, { Request } from 'node-fetch';
import type { Readable } from 'node:stream';
import { logger } from '../utils/logger';

interface RecentTrack {
  title: string;
  artist?: string;
  spotifyTrackId?: string;
  /** First observation of this play on the current upstream connection, in epoch ms. */
  playedAt: number;
}

interface StationSource {
  name?: string | null;
  countryCode?: string | null;
  url?: string | null;
  urlResolved?: string | null;
  url_resolved?: string | null;
}

export interface MetadataResult {
  /** Positive ICY ad evidence only. A missing title or station ID is not an ad. */
  isAd?: true;
  title?: string;
  artist?: string;
  /** Supplied with this ICY title by the broadcaster, never inferred from a search. */
  spotifyTrackId?: string;
  station?: string;
  genre?: string;
  /** Real upstream transport activity; never renewed by a REST cache read. */
  observedAt?: number;
  /** Last distinct ICY title, separate from transport freshness for long songs. */
  titleChangedAt?: number;
  recentTracks?: RecentTrack[];
}

interface StreamAnalysis {
  title: string;
  contentType: string | null;
  icyName: string | null;
  icyGenre: string | null;
}

interface StreamConnection {
  controller: AbortController;
  countryCode?: string | null;
  stationName?: string | null;
  sockets: Set<string>;
  nowPlaying: string | undefined;
  noMetadata?: boolean;
  metadata: MetadataResult;
  recentTracks: RecentTrack[];
  lastUpdate: number;
  lastActivity: number;
  destroy: () => void;
}

enum ReadAction {
  PASS_SEGMENT,
  DECODE_META_SIZE,
  EXTRACT_TITLE,
}

function safeRead(stream: Readable, bytes: number, handler: (chunk: Buffer) => void) {
  // read(n) also tells Node to buffer n bytes when the ICY interval is larger
  // than the stream's highWaterMark. A partial packet at EOF is not a frame.
  const data = stream.read(bytes);
  if (data?.length === bytes) handler(data);
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
const legacyTurkish = new TextDecoder('windows-1254');
const legacyWestern = new TextDecoder('windows-1252');

function decodeIcyMetadata(bytes: Buffer, charset: string | undefined, countryCode?: string | null) {
  // Even stations with a legacy header routinely send UTF-8. Recover the
  // original single-byte stream only when the UTF-8 sequence is invalid.
  try { return utf8.decode(bytes); } catch { /* try the broadcaster's charset */ }
  if (charset) {
    try { return new TextDecoder(charset, { fatal: true }).decode(bytes); }
    catch { /* unknown or incorrect charset */ }
  }
  return (countryCode?.toUpperCase() === 'TR' ? legacyTurkish : legacyWestern).decode(bytes);
}

function parseIcyMetadata(raw: string): Record<string, string> {
  const result: Record<string, string> = Object.create(null);
  let ambiguous = false;
  // Require a field boundary after the closing quote. Apostrophes and
  // semicolons inside a song title must not be interpreted as delimiters.
  const field = /(?:^|;)\s*([\w.-]+)\s*=\s*(?:(["'])(.*?)\2(?=\s*(?:;|$))|([^'";\s][^;]*))/gs;
  for (const match of raw.matchAll(field)) {
    const key = match[1].toLowerCase();
    const value = (match[3] ?? match[4]).trim();
    if (result[key] !== undefined && result[key] !== value) ambiguous = true;
    result[key] = value;
  }
  if (ambiguous) {
    // Conflicting fields could describe two recordings in one frame.
    delete result.streamurl;
    delete result.spotifytrackid;
    delete result.spotifytrackuri;
    delete result.spotifyuri;
  }
  return result;
}

function isAdvertisement(metadata: Record<string, string>): boolean {
  return [metadata.adcreativeid, metadata.adw_ad, metadata.adtitle, metadata.adid, metadata.insertiontype]
    .some(value => value && !/^(?:0|false|none|null|off|music|song|track)$/i.test(value));
}

// Never forward the broadcaster's URL, follow redirects or scan free text for IDs.
// Only an exact Spotify track reference in this title's metadata can supply a link.
function spotifyTrackIdForFrame(fields: Record<string, string>): string | undefined {
  if (!fields.streamtitle || !(fields.spotifytrackid || fields.spotifytrackuri || fields.spotifyuri || fields.streamurl)) return;
  const uri = /^spotify:track:([a-zA-Z0-9]{22})$/;
  const link = /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/([a-zA-Z0-9]{22})\/?(?:\?[^\s#]*)?$/;
  const ids = [
    /^[a-zA-Z0-9]{22}$/.exec(fields.spotifytrackid)?.[0],
    uri.exec(fields.spotifytrackuri)?.[1],
    uri.exec(fields.spotifyuri)?.[1],
    uri.exec(fields.streamurl)?.[1] ?? link.exec(fields.streamurl)?.[1],
  ].filter(Boolean);
  return ids.every(id => id === ids[0]) ? ids[0] : undefined;
}

export function parseArtistTitle(streamTitle: string): MetadataResult {
  const text = streamTitle?.trim().replace(/^text\s*=\s*(["'])(.*?)\1;?$/is, '$2').trim();
  if (!text) return {};
  const split = /^(.+?)\s+[-–—]\s+(.+)$/su.exec(text);
  return split ? { artist: split[1].trim(), title: split[2].trim() } : { title: text };
}

const MAX_RECENT_TRACKS = 5;
const MAX_SILENCE_MS = 45_000;
const MAX_HISTORY_AGE_MS = 2 * 60 * 60 * 1000;

function trackKey(value?: string | null): string {
  return value?.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase().replace(/\u0307/g, '') ?? '';
}

function sameTrack(a: MetadataResult, b: MetadataResult): boolean {
  return trackKey(a.title) === trackKey(b.title) && trackKey(a.artist) === trackKey(b.artist);
}

const breakLabel = /^(?:reklam(?:lar[ıi]?)?(?: aras[ıi]| ku[şs]a[ğg][ıi])?|werbung|werbeblock|werbepause|ad break|advertisement|commercial break|publicidad|pausa publicitaria|corte comercial|publicidade|jingle|laut\.?fm)[\s\d:_.…-]*$/u;

const siteAddress = /(?:^|[\s(])[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|fm|tr|at|de)(?:[/:)\s]|$)/u;

function isTrack(track: MetadataResult, stationName?: string | null): track is MetadataResult & { title: string } {
  const title = trackKey(track.title);
  const artist = trackKey(track.artist);
  if (!title) return false;
  for (const id of [trackKey(stationName), trackKey(track.station)]) {
    if (id && (title === id || artist === id)) return false;
  }
  if (/^(unknown( title| song| track)?|no title|n\/a|canl[ıi] yay[ıi]n)$/u.test(title)) return false;
  if (!artist && /^(untitled|live( stream| radio)?)$/u.test(title)) return false;
  const label = artist + ' ' + title;
  return label.length <= 512 && !breakLabel.test(artist) && !breakLabel.test(title) && !siteAddress.test(label)
    && !/https?:\/\/|www\.|<[^>]+>|\bverbraucherinformation(?:en)?\b/u.test(label);
}

const FETCH_HEADERS = {
  'Icy-MetaData': '1',
  'User-Agent': 'MegaRadio/2.0 (Radiolise-style)',
};

// SINGLETON ACCESSOR — prevents per-request leaks of stateful connection map.
// All callers should use getStreamMetadataService() instead of `new StreamMetadataService()`.
let _streamMetadataServiceInstance: StreamMetadataService | null = null;
export function getStreamMetadataService(): StreamMetadataService {
  if (!_streamMetadataServiceInstance) {
    _streamMetadataServiceInstance = new StreamMetadataService();
  }
  return _streamMetadataServiceInstance;
}

export class StreamMetadataService {
  private connections = new Map<string, StreamConnection>();
  private maxConnections = 50;

  private snapshot(conn: StreamConnection, historyFor?: StationSource): MetadataResult {
    if (conn.controller.signal.aborted) return {};
    const now = Date.now();
    if (now - conn.lastActivity > MAX_SILENCE_MS) return {};
    if (!conn.nowPlaying) return { ...conn.metadata };
    if (!isTrack(conn.metadata, historyFor?.name ?? conn.stationName)) {
      return { station: conn.metadata.station, genre: conn.metadata.genre };
    }
    const result: MetadataResult = {
      ...conn.metadata,
      observedAt: conn.lastActivity,
      titleChangedAt: conn.lastUpdate,
    };
    // Only the station REST endpoint needs history. Never expose a mutable
    // connection buffer or show an older song in place of a missing current one.
    if (historyFor) {
      const recentTracks: RecentTrack[] = [];
      for (const track of conn.recentTracks) {
        const previous = recentTracks.at(-1);
        if (previous && now - track.playedAt > MAX_HISTORY_AGE_MS) break;
        if (!isTrack(track, historyFor.name) || (previous && sameTrack(previous, track))) continue;
        recentTracks.push({ ...track });
      }
      if (recentTracks.length) result.recentTracks = recentTracks;
    }
    return result;
  }

  private analyzeStream(
    url: string,
    controller: AbortController,
    onTitle: (title: string | undefined, headers: Pick<StreamAnalysis, 'icyName' | 'icyGenre'>, spotifyTrackId?: string, isAd?: boolean) => void,
    onError: (err: Error) => void,
    onReset: (headers?: Pick<StreamAnalysis, 'icyName' | 'icyGenre'>, noMetadata?: boolean) => void,
    onActivity: () => void
  ): void {
    const request = new Request(url, {
      signal: controller.signal as any,
      headers: FETCH_HEADERS,
    });

    // CIRCUIT BREAKER: prevent infinite reconnect loop on dead streams.
    // After MAX_FAILURES, give up and let the connection idle out.
    const MAX_FAILURES = 5;
    const COOLDOWN_AFTER_GIVE_UP_MS = 10 * 60 * 1000; // 10 min
    let consecutiveFailures = 0;
    let givenUp = false;

    const reschedule = (delayMs: number) => {
      if (controller.signal.aborted) return;
      onReset();
      consecutiveFailures++;
      if (consecutiveFailures >= MAX_FAILURES && !givenUp) {
        givenUp = true;
        logger.log(`⛔ STREAM-META: giving up on ${url.substring(0, 60)} after ${MAX_FAILURES} failures (cooldown ${COOLDOWN_AFTER_GIVE_UP_MS / 60000}m)`);
        setTimeout(() => {
          if (controller.signal.aborted) return;
          consecutiveFailures = 0;
          givenUp = false;
          doAnalyze();
        }, COOLDOWN_AFTER_GIVE_UP_MS).unref?.();
        return;
      }
      if (givenUp) return;
      setTimeout(() => doAnalyze(), delayMs).unref?.();
    };

    // Normal stream closure ('end') is not a failure — many radio servers
    // routinely close and rotate the underlying TCP connection. Reconnect
    // without incrementing the circuit-breaker counter so a healthy station
    // never gets blackout-silenced for 10 minutes.
    const rescheduleSoft = (delayMs: number) => {
      if (controller.signal.aborted) return;
      onReset();
      if (givenUp) return;
      setTimeout(() => doAnalyze(), delayMs).unref?.();
    };

    const doAnalyze = () => {
      if(controller.signal.aborted)return;
      fetch(request).then((response) => {
        const stream = response.body as Readable | null;
        if (controller.signal.aborted || !response.ok || !stream) {
          stream?.destroy();
          if (controller.signal.aborted) return;
          onError(new Error(`HTTP ${response.status}`));
          reschedule(5000);
          return;
        }
        // Successful connect — reset failure counter
        consecutiveFailures = 0;

        const metaIntervalHeader = response.headers.get('icy-metaint');
        const icyName = response.headers.get('icy-name');
        const icyGenre = response.headers.get('icy-genre');
        const charset = response.headers.get('icy-charset')
          || /(?:^|;)\s*charset\s*=\s*["']?([\w-]+)/i.exec(response.headers.get('content-type') || '')?.[1];

        // Transport identity is not a song. Reconnecting must not expose the
        // previous connection's cached track while awaiting its first ICY frame.
        const metaInterval = Number(metaIntervalHeader);
        const noMetadata = !Number.isInteger(metaInterval) || metaInterval <= 0 || metaInterval > 65536;
        onReset({ icyName, icyGenre }, noMetadata);
        onActivity();
        if (noMetadata) {
          // No ICY frames can arrive. Release this independent reader and
          // briefly remember the miss instead of holding a live audio body.
          stream.destroy();
          return;
        }

        let currentRaw = '';
        let closed = false;
        let action = ReadAction.PASS_SEGMENT;
        let decodedMetaSize = 0;

        const passSegment = () => {
          action = ReadAction.PASS_SEGMENT;
          safeRead(stream, metaInterval, () => decodeMetaSize());
        };

        const decodeMetaSize = () => {
          action = ReadAction.DECODE_META_SIZE;
          safeRead(stream, 1, (chunk) => {
            decodedMetaSize = chunk[0] << 4;
            if (decodedMetaSize === 0) {
              return passSegment();
            }
            extractTitle();
          });
        };

        const extractTitle = () => {
          action = ReadAction.EXTRACT_TITLE;
          safeRead(stream, decodedMetaSize, (chunk) => {
            const decoded = decodeIcyMetadata(chunk, charset, this.connections.get(url)?.countryCode).replace(/\0/g, '').trim();
            if (currentRaw === decoded || !decoded) {
              return passSegment();
            }
            currentRaw = decoded;
            const parsed = parseIcyMetadata(decoded);
            if (isAdvertisement(parsed)) {
              onTitle('', { icyName, icyGenre }, undefined, true);
            } else {
              onTitle(parsed.streamtitle, { icyName, icyGenre }, spotifyTrackIdForFrame(parsed));
            }
            passSegment();
          });
        };

        stream.on('readable', () => {
          if (closed || controller.signal.aborted) return;
          onActivity();
          if (action === ReadAction.PASS_SEGMENT) return passSegment();
          if (action === ReadAction.DECODE_META_SIZE) return decodeMetaSize();
          if (action === ReadAction.EXTRACT_TITLE) return extractTitle();
        });

        stream.on('end', () => {
          if (closed) return;
          closed = true;
          rescheduleSoft(2000);
        });

        stream.on('error', () => {
          if (closed) return;
          closed = true;
          reschedule(5000);
        });
      }).catch((err: any) => {
        reschedule(5000);
      });
    };

    doAnalyze();
  }

  private getOrCreateConnection(streamUrl: string, station?: StationSource): StreamConnection {
    const existing = this.connections.get(streamUrl);
    if (existing) {
      // Socket clients can attach before the REST request supplies a country.
      existing.countryCode ??= station?.countryCode;
      existing.stationName ??= station?.name;
      // A silent socket must not serve its last song forever. Audio activity,
      // rather than song age, keeps long unchanged tracks valid.
      const hasSongData = existing.nowPlaying || existing.recentTracks.length > 0 || existing.metadata.isAd || existing.noMetadata;
      if (!hasSongData || Date.now() - existing.lastActivity <= MAX_SILENCE_MS) return existing;
      existing.destroy();
    }

    if (this.connections.size >= this.maxConnections) {
      let oldestUrl = '';
      let oldestTime = Infinity;
      Array.from(this.connections.entries()).forEach(([url, conn]) => {
        if (conn.sockets.size === 0 && conn.lastUpdate < oldestTime) {
          oldestTime = conn.lastUpdate;
          oldestUrl = url;
        }
      });
      // FIX: if no idle connection found, force-evict the absolute oldest
      // (otherwise cap is bypassed and connections grow unbounded).
      // Active subscribers will reconnect on next poll — degraded UX, not crash.
      if (!oldestUrl) {
        let fallbackOldestTime = Infinity;
        Array.from(this.connections.entries()).forEach(([url, conn]) => {
          if (conn.lastUpdate < fallbackOldestTime) {
            fallbackOldestTime = conn.lastUpdate;
            oldestUrl = url;
          }
        });
        if (oldestUrl) {
          console.warn(`⚠️ STREAM-META: cap=${this.maxConnections} reached, force-evicting active connection ${oldestUrl.substring(0, 60)}`);
        }
      }
      if (oldestUrl) {
        this.connections.get(oldestUrl)?.destroy();
        this.connections.delete(oldestUrl);
      }
    }

    const controller = new AbortController();
    const sockets = new Set<string>(existing?.sockets);
    const conn: StreamConnection = {
      controller,
      countryCode: station?.countryCode ?? existing?.countryCode,
      stationName: station?.name ?? existing?.stationName,
      sockets,
      nowPlaying: undefined,
      metadata: {},
      recentTracks: [],
      lastUpdate: Date.now(),
      lastActivity: Date.now(),
      destroy: () => {
        controller.abort();
        this.connections.delete(streamUrl);
      },
    };

    this.connections.set(streamUrl, conn);

    let staticSpotifyId: string | undefined;
    this.analyzeStream(
      streamUrl,
      controller,
      (title, headers, spotifyTrackId, isAd) => {
        if (isAd) {
          conn.nowPlaying = undefined;
          conn.metadata = { isAd: true, station: headers.icyName || undefined, genre: headers.icyGenre || undefined };
          return;
        }
        if (title !== undefined && conn.metadata.isAd) delete conn.metadata.isAd;
        // A non-title frame cannot donate a link to the previous title. Keep
        // the ICY song clock intact when only its link appears or disappears.
        const parsed = title === undefined ? conn.metadata : parseArtistTitle(title);
        const unchanged = sameTrack(conn.metadata, parsed);
        if (unchanged && conn.metadata.spotifyTrackId === spotifyTrackId) return;
        if (!unchanged) {
          conn.metadata = {
            ...parsed,
            station: headers?.icyName || undefined,
            genre: headers?.icyGenre || undefined,
          };
          conn.nowPlaying = parsed.title ? title : undefined;
          if (!conn.nowPlaying) return;
          conn.lastUpdate = Date.now();
        }
        if (!isTrack(conn.metadata, conn.stationName)) return;
        // A station-wide link is ambiguous for both titles. Discard it even
        // after the initial play falls out of the five-song history.
        if (spotifyTrackId && conn.recentTracks.some(track =>
          track.spotifyTrackId === spotifyTrackId && !sameTrack(track, conn.metadata))) {
          staticSpotifyId = spotifyTrackId;
          for (const track of conn.recentTracks) {
            if (track.spotifyTrackId === staticSpotifyId) delete track.spotifyTrackId;
          }
        }
        if (spotifyTrackId === staticSpotifyId) spotifyTrackId = undefined;
        if (spotifyTrackId) conn.metadata.spotifyTrackId = spotifyTrackId;
        else delete conn.metadata.spotifyTrackId;
        const { artist, title: song } = conn.metadata;
        const previous = conn.recentTracks[0];
        if (previous && sameTrack(previous, conn.metadata)) {
          if (spotifyTrackId) previous.spotifyTrackId = spotifyTrackId;
          else delete previous.spotifyTrackId;
          return;
        }
        conn.recentTracks.unshift({ title: song, ...(artist ? { artist } : {}), playedAt: conn.lastUpdate,
          ...(spotifyTrackId ? { spotifyTrackId } : {}) });
        if (conn.recentTracks.length > MAX_RECENT_TRACKS) conn.recentTracks.pop();
      },
      (err) => {
        logger.log(`❌ Stream metadata error for ${streamUrl}: ${err.message}`);
      },
      (headers, noMetadata) => {
        conn.noMetadata = noMetadata;
        staticSpotifyId = undefined;
        conn.nowPlaying=undefined;
        conn.recentTracks = [];
        conn.metadata={station:headers?.icyName||conn.metadata.station,genre:headers?.icyGenre||conn.metadata.genre};
      },
      ()=>{conn.lastActivity=Date.now();}
    );

    return conn;
  }

  subscribe(streamUrl: string, clientId: string): void {
    const conn = this.getOrCreateConnection(streamUrl);
    conn.sockets.add(clientId);
  }

  unsubscribe(streamUrl: string, clientId: string): void {
    const conn = this.connections.get(streamUrl);
    if (!conn) return;
    conn.sockets.delete(clientId);

    if (conn.sockets.size === 0) {
      setTimeout(() => {
        const check = this.connections.get(streamUrl);
        if (check && check.sockets.size === 0) {
          check.destroy();
          logger.log(`🛑 Stream connection closed (no listeners): ${streamUrl}`);
        }
      }, 30000);
    }
  }

  getMetadata(streamUrl: string): MetadataResult {
    const conn = this.connections.get(streamUrl);
    return conn ? this.snapshot(conn) : {};
  }

  async getStationMetadata(station: StationSource, options?: { includeRecentTracks?: boolean }): Promise<MetadataResult> {
    if (!station) return {};
    const streamUrl = station.url_resolved || station.urlResolved || station.url;
    if (!streamUrl) return {};

    const conn = this.getOrCreateConnection(streamUrl, station);
    const historyFor = options?.includeRecentTracks ? station : undefined;
    const ready = () => conn.nowPlaying || conn.metadata.isAd || conn.noMetadata || conn.controller.signal.aborted;
    if (ready()) return this.snapshot(conn, historyFor);

    return new Promise((resolve) => {
      let settled = false;
      const settle = (value: MetadataResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        clearInterval(check);
        resolve(value);
      };
      const timeout = setTimeout(() => settle(this.snapshot(conn, historyFor)), 8000);
      const check = setInterval(() => {
        if (ready()) settle(this.snapshot(conn, historyFor));
      }, 500);
    });
  }

  getActiveConnections(): number {
    return this.connections.size;
  }

  getConnectionStats(): { url: string; listeners: number; lastUpdate: number }[] {
    const stats: { url: string; listeners: number; lastUpdate: number }[] = [];
    this.connections.forEach((conn, url) => {
      stats.push({
        url: url.substring(0, 60),
        listeners: conn.sockets.size,
        lastUpdate: Date.now() - conn.lastUpdate,
      });
    });
    return stats;
  }

  cleanup(): void {
    this.connections.forEach((conn) => {
      conn.destroy();
    });
    this.connections.clear();
    logger.log('🧹 StreamMetadataService: All connections closed');
  }
}
