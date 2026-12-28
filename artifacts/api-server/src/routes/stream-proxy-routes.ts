import type { Express } from "express";
import { Readable } from "node:stream";
import { logger } from "../utils/logger";
import { validateOutboundUrl } from "../utils/safe-fetch";

// Shared port BLOCKLIST for radio stream / Shoutcast / Icecast endpoints.
//
// Radio stations legitimately bind to thousands of non-standard ports
// (DB audit: 3418 distinct ports across 51.797 stations). A narrow
// allowlist silently rejected legitimate streams (e.g. Shoutcast hosts
// on :5032, :8201, :2199, :8200). SSRF defense remains: validateOutboundUrl
// rejects any private/loopback/link-local/CGNAT/cloud-metadata IP — so
// even with a permissive port policy, an attacker cannot pivot into
// internal infrastructure. This blocklist only blocks well-known
// internal-service ports that public hosts should never expose.
const STREAM_BLOCKED_PORTS: ReadonlySet<number> = new Set([
  21,    // FTP control
  22,    // SSH
  23,    // Telnet
  25,    // SMTP
  53,    // DNS
  110,   // POP3
  111,   // Portmapper / RPC
  135,   // MSRPC
  139,   // NetBIOS
  143,   // IMAP
  389,   // LDAP
  445,   // SMB
  465,   // SMTPS
  587,   // SMTP submission
  631,   // CUPS
  636,   // LDAPS
  993,   // IMAPS
  995,   // POP3S
  1433,  // MSSQL
  1521,  // Oracle
  2049,  // NFS
  2375,  // Docker daemon (unauthenticated)
  2376,  // Docker daemon (TLS)
  2379,  // etcd client
  2380,  // etcd peer
  3306,  // MySQL
  3389,  // RDP
  4444,  // Metasploit default
  5432,  // PostgreSQL
  5672,  // AMQP / RabbitMQ
  5984,  // CouchDB
  6379,  // Redis
  6380,  // Redis alt
  6443,  // Kubernetes API server
  9092,  // Kafka broker
  9200,  // Elasticsearch HTTP
  9300,  // Elasticsearch transport
  10250, // kubelet API
  10255, // kubelet read-only
  11211, // Memcached
  15672, // RabbitMQ management
  27017, 27018, 27019, // Non-HTTP database protocols remain blocked.
]);

const MAX_CONCURRENT_STREAMS = parseInt(process.env.MAX_CONCURRENT_STREAMS || '25', 10);
const MAX_STREAM_DURATION_MS = parseInt(process.env.MAX_STREAM_DURATION_MIN || '120', 10) * 60 * 1000;
const STREAM_IDLE_TIMEOUT_MS = 60 * 1000;
const MAX_STREAMS_PER_IP = 5;
const PRESSURE_STREAM_TTL_MS = 5 * 60 * 1000;
let activeStreamCount = 0;
const activeStreamsPerIp = new Map<string, number>();

interface StreamEntry {
  cleanup: () => void;
  startedAt: number;
  ip: string;
}
const activeStreamRegistry = new Map<number, StreamEntry>();
let streamIdCounter = 0;

export function getActiveStreamCount(): number {
  return activeStreamCount;
}

export function getStreamRegistrySize(): number {
  return activeStreamRegistry.size;
}

export function forceCloseAllStreams(reason: string): number {
  const count = activeStreamRegistry.size;
  if (count === 0) return 0;
  console.log(`🔪 FORCE CLOSING ${count} active streams: ${reason}`);
  for (const [id, entry] of activeStreamRegistry) {
    try { entry.cleanup(); } catch {}
  }
  activeStreamRegistry.clear();
  activeStreamCount = 0;
  activeStreamsPerIp.clear();
  return count;
}

export function forceCloseOldStreams(maxAgeMs: number): number {
  const now = Date.now();
  let closed = 0;
  for (const [id, entry] of activeStreamRegistry) {
    if (now - entry.startedAt > maxAgeMs) {
      try { entry.cleanup(); } catch {}
      activeStreamRegistry.delete(id);
      closed++;
    }
  }
  if (closed > 0) {
    console.log(`🔪 PRESSURE: Closed ${closed} streams older than ${Math.round(maxAgeMs / 60000)}min`);
  }
  return closed;
}

function getClientIp(req: any): string {
  return req.ip || req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
}

function incrementIpStream(ip: string): boolean {
  const current = activeStreamsPerIp.get(ip) || 0;
  if (current >= MAX_STREAMS_PER_IP) return false;
  activeStreamsPerIp.set(ip, current + 1);
  return true;
}

function decrementIpStream(ip: string): void {
  const current = activeStreamsPerIp.get(ip) || 0;
  if (current <= 1) activeStreamsPerIp.delete(ip);
  else activeStreamsPerIp.set(ip, current - 1);
}

export function registerStreamProxyRoutes(app: Express, deps: any) {
  const { requireAdmin } = deps;

  // RADIOLISE DIAGNOSTIC ENDPOINT - Simple streaming approach
  app.get("/api/hls-diagnostics", async (req, res) => {
    try {
      const diagnostics = {
        timestamp: new Date().toISOString(),
        approach: "RADIOLISE_SIMPLE_STREAMING",
        implementation: {
          streaming_mode: "✅ Direct streaming without FFmpeg",
          client_player: "✅ Simple audio element without background monitoring",
          server_proxy: "✅ Direct pipe without multiplexing or transcoding",
          reconnection: "✅ Simple 3-attempt reconnection (not aggressive)",
          media_session: "✅ Simple Media Session API without overrides"
        },
        removed_complexity: [
          "❌ FFmpeg multiplexer system (30-second cleanup intervals)",
          "❌ Aggressive 1-second background monitoring",
          "❌ Audio context overrides and pause prevention",
          "❌ Complex session management and transcoding layers",
          "❌ Stream timeout protection and aggressive reconnection"
        ],
        benefits: [
          "✅ No background monitoring triggering browser defensive mechanisms",
          "✅ No audio context conflicts with phone calls",
          "✅ Simple direct streaming like successful platforms",
          "✅ Reduced server complexity and resource usage"
        ]
      };
      
      res.json(diagnostics);
    } catch (error) {
      res.status(500).json({ error: 'Diagnostics failed' });
    }
  });

  const MAX_IMAGE_DOWNLOAD_BYTES = 2 * 1024 * 1024;
  const MAX_CONCURRENT_SHARP = 6;
  const MAX_SHARP_QUEUE = 20;
  const MAX_TARGET_DIMENSION = 512;
  let activeSharpOps = 0;
  const sharpQueue: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];

  function acquireSharpSlot(): Promise<void> {
    if (activeSharpOps < MAX_CONCURRENT_SHARP) {
      activeSharpOps++;
      return Promise.resolve();
    }
    if (sharpQueue.length >= MAX_SHARP_QUEUE) {
      return Promise.reject(new Error('Image processing queue full'));
    }
    return new Promise<void>((resolve, reject) => {
      sharpQueue.push({ resolve: () => { activeSharpOps++; resolve(); }, reject });
    });
  }

  function releaseSharpSlot(): void {
    activeSharpOps--;
    if (sharpQueue.length > 0) {
      const next = sharpQueue.shift()!;
      next.resolve();
    }
  }

  // ---- /api/image result cache + per-URL coalescing (2026-07-02 audit P1) --
  // The proxy used to recompute fetch+Sharp for EVERY request. /api/image URLs
  // have no file extension, so default CDN rules often do not cache them, and
  // the SSR station grids emit up to ~72 proxied favicons per page — a cold
  // crawl produced unbounded concurrent upstream fetches (they ran BEFORE the
  // Sharp slot gate) and queue-full 500s, re-breaking the very images this
  // proxy exists to fix. A small LRU of finished outputs plus per-key
  // coalescing bounds both: duplicate concurrent requests collapse into one
  // upstream fetch + one Sharp job, and repeat hits are served from memory.
  // Sizing: 500 entries × ~10-50 kB (256px webp/avif) ≈ ≤25 MB worst case.
  type ImageProxyCacheEntry =
    | { ok: true; buffer: Buffer; contentType: string; expiresAt: number | null }
    | { ok: false; status: number; error: string; expiresAt: number };
  const IMAGE_RESULT_CACHE_MAX = 500;
  const IMAGE_NEGATIVE_TTL_MS = 5 * 60 * 1000; // dead favicon: retry after 5 min
  const IMAGE_TRANSIENT_TTL_MS = 15 * 1000;    // queue-full: retry after 15 s
  const imageResultCache = new Map<string, ImageProxyCacheEntry>(); // Map = insertion-ordered LRU
  const imageInflight = new Map<string, Promise<ImageProxyCacheEntry>>();

  function imageCacheGet(key: string): ImageProxyCacheEntry | undefined {
    const entry = imageResultCache.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && Date.now() > entry.expiresAt) {
      imageResultCache.delete(key);
      return undefined;
    }
    // LRU touch: re-insert so the key moves to the tail (most recent).
    imageResultCache.delete(key);
    imageResultCache.set(key, entry);
    return entry;
  }

  function imageCacheSet(key: string, entry: ImageProxyCacheEntry): void {
    if (imageResultCache.size >= IMAGE_RESULT_CACHE_MAX) {
      const oldest = imageResultCache.keys().next().value;
      if (oldest !== undefined) imageResultCache.delete(oldest);
    }
    imageResultCache.set(key, entry);
  }

  /**
   * Fetch + validate + resize one image. Runs at most once per cache key at a
   * time (coalesced by imageInflight). Returns a cacheable entry instead of
   * writing to `res`, so concurrent waiters can all serve the same result.
   *
   * Also hardens two gaps the inline version had:
   *  - redirects are followed MANUALLY (≤3 hops) with the SSRF guard re-run on
   *    every hop — a favicon that 302s into 169.254.169.254/localhost no longer
   *    bypasses validation (the old `redirect: 'follow'` did);
   *  - the body read has a hard 10s deadline, so a slow-drip origin cannot
   *    hold sockets open indefinitely (the 8s abort only covered headers).
   */
  async function computeOptimizedImage(
    startUrl: string,
    targetWidth: number,
    targetHeight: number,
    useAVIF: boolean,
  ): Promise<ImageProxyCacheEntry> {
    const fail = (status: number, error: string, transient = false): ImageProxyCacheEntry => ({
      ok: false,
      status,
      error,
      expiresAt: Date.now() + (transient ? IMAGE_TRANSIENT_TTL_MS : IMAGE_NEGATIVE_TTL_MS),
    });

    const fetch = (await import('node-fetch')).default;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    let response: any = null;
    try {
      let currentUrl = startUrl;
      for (let hop = 0; hop <= 3; hop++) {
        const guarded = await validateOutboundUrl(currentUrl, {
          allowHttp: true,
          blockedPorts: STREAM_BLOCKED_PORTS,
        });
        if (!guarded.ok) return fail(400, 'URL not allowed');
        response = await fetch(currentUrl, {
          method: 'GET',
          signal: controller.signal as any,
          redirect: 'manual',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Accept': 'image/webp,image/apng,image/*,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            'Cache-Control': 'no-cache',
            'Connection': 'close'
          }
        });
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          try { (response.body as any)?.destroy?.(); } catch {}
          if (!location || hop === 3) return fail(404, 'Image not accessible');
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }
        break;
      }
    } catch {
      return fail(404, 'Image not accessible');
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response || !response.ok) {
      try { (response?.body as any)?.destroy?.(); } catch {}
      return fail(404, 'Image not found or inaccessible');
    }

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/html') || contentType.includes('text/xml') ||
        contentType.includes('application/json') || contentType.includes('application/xml')) {
      try { (response.body as any)?.destroy?.(); } catch {}
      return fail(404, 'Not an image');
    }

    const contentLength = parseInt(response.headers.get('content-length') || '0', 10);
    if (contentLength > MAX_IMAGE_DOWNLOAD_BYTES) {
      try { (response.body as any)?.destroy?.(); } catch {}
      return fail(413, 'Image too large');
    }

    let imageBuffer: Buffer | null = null;
    try {
      const chunks: Buffer[] = [];
      let totalSize = 0;
      const bodyDeadline = Date.now() + 10_000;
      for await (const chunk of response.body as any) {
        if (Date.now() > bodyDeadline) throw new Error('body-read-deadline');
        totalSize += chunk.length;
        if (totalSize > MAX_IMAGE_DOWNLOAD_BYTES) {
          throw new Error('Image exceeds size limit');
        }
        chunks.push(Buffer.from(chunk));
      }
      imageBuffer = Buffer.concat(chunks);
    } catch {
      try { (response.body as any)?.destroy?.(); } catch {}
      return fail(413, 'Image too large or download failed');
    }

    if (!imageBuffer || imageBuffer.length < 8) {
      return fail(404, 'Empty or invalid image');
    }

    const header = imageBuffer.slice(0, 16).toString('hex');
    const headerStr = imageBuffer.slice(0, 5).toString('ascii');
    const isLikelyImage = (
      header.startsWith('89504e47') ||    // PNG
      header.startsWith('ffd8ff') ||      // JPEG
      header.startsWith('47494638') ||    // GIF
      header.startsWith('52494646') ||    // WEBP (RIFF)
      header.startsWith('424d') ||        // BMP
      header.startsWith('00000') ||       // ICO / AVIF
      headerStr.startsWith('<?xml') ||    // SVG
      headerStr.startsWith('<svg')         // SVG
    );
    if (!isLikelyImage && (headerStr.startsWith('<!DOC') || headerStr.startsWith('<html') || headerStr.startsWith('<HTML'))) {
      return fail(404, 'HTML page returned instead of image');
    }

    try {
      await acquireSharpSlot();
    } catch {
      // Queue full — transient: short negative TTL so the next crawl retry
      // succeeds once the queue drains, instead of hammering a full queue.
      return fail(503, 'Image processing queue full', true);
    }
    try {
      const sharp = (await import('sharp')).default;
      const pipeline = sharp(imageBuffer, { limitInputPixels: 50_000_000 })
        .resize(targetWidth, targetHeight, { fit: 'cover', position: 'center' });
      const optimizedImage = useAVIF
        ? await pipeline.avif({ quality: 75, effort: 2 }).toBuffer()
        : await pipeline.webp({ quality: 80, effort: 3 }).toBuffer();
      return {
        ok: true,
        buffer: optimizedImage,
        contentType: useAVIF ? 'image/avif' : 'image/webp',
        expiresAt: null,
      };
    } catch {
      return fail(404, 'Image format not supported');
    } finally {
      releaseSharpSlot();
    }
  }

  // IMAGE PROXY: Serves optimized, resized images with WebP conversion
  app.get("/api/image/*path", async (req, res) => {
    try {
      const rawParam = (req.params as any).path ?? (req.params as any)[0];
      const urlPath = Array.isArray(rawParam) ? rawParam.join('/') : (rawParam ?? '');
      let originalUrl;
      
      try {
        if (!urlPath || urlPath.length === 0) {
          throw new Error('Empty URL path');
        }

        const base64 = urlPath.replace(/-/g, '+').replace(/_/g, '/');
        const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
        
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(padded)) {
          throw new Error('Invalid base64 format');
        }
        
        const decoded = Buffer.from(padded, 'base64').toString('utf8');
        
        if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
          try {
            new URL(decoded);
            originalUrl = decoded;
          } catch (urlError) {
            throw new Error('Invalid URL structure');
          }
        } else {
          throw new Error('URL must start with http:// or https://');
        }
      } catch (error: any) {
        return void res.status(400).json({ error: 'Invalid image URL encoding' });
      }

      // SSRF guard: image proxy can be invoked with arbitrary URL, so verify
      // the destination is public before fetching. Allow any port — many radio
      // hosts serve logos from non-standard CDN ports.
      {
        const guarded = await validateOutboundUrl(originalUrl, {
          allowHttp: true,
          blockedPorts: STREAM_BLOCKED_PORTS,
        });
        if (!guarded.ok) {
          return void res.status(400).json({ error: 'URL not allowed' });
        }
      }

      const width = req.query.w ? parseInt(req.query.w as string) : null;
      const height = req.query.h ? parseInt(req.query.h as string) : null;
      const size = req.query.size ? parseInt(req.query.size as string) : null;
      
      let targetWidth = Math.min(width || size || 180, MAX_TARGET_DIMENSION);
      let targetHeight = Math.min(height || size || 180, MAX_TARGET_DIMENSION);

      const acceptHeader = req.headers.accept || '';

      if (req.method === 'OPTIONS') {
        return void res.status(200).end();
      }

      // Result cache + coalescing: serve finished outputs from memory and
      // collapse concurrent identical requests into a single upstream
      // fetch + Sharp job (see computeOptimizedImage above).
      const useAVIF = acceptHeader.includes('image/avif');
      const cacheKey = `${originalUrl}|${targetWidth}x${targetHeight}|${useAVIF ? 'avif' : 'webp'}`;

      const sendEntry = (entry: ImageProxyCacheEntry): void => {
        if (!entry.ok) {
          // Short public TTL so the CDN absorbs repeated crawler hits on dead
          // favicons instead of every retry reaching the origin.
          res.setHeader('Cache-Control', 'public, max-age=300');
          res.status(entry.status).json({ error: entry.error });
          return;
        }
        res.setHeader('Content-Type', entry.contentType);
        res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800');
        res.setHeader('Vary', 'Accept');
        res.setHeader('Content-Length', entry.buffer.length);
        res.setHeader('Content-Encoding', 'identity');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(entry.buffer);
      };

      const cached = imageCacheGet(cacheKey);
      if (cached) return void sendEntry(cached);

      let inflight = imageInflight.get(cacheKey);
      if (!inflight) {
        inflight = computeOptimizedImage(originalUrl, targetWidth, targetHeight, useAVIF)
          .then((entry) => {
            imageCacheSet(cacheKey, entry);
            return entry;
          })
          .finally(() => { imageInflight.delete(cacheKey); });
        imageInflight.set(cacheKey, inflight);
      }
      const entry = await inflight;
      return void sendEntry(entry);
    } catch (error) {
      if (!res.headersSent) {
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.status(500).json({ error: 'Image proxy failed' });
      }
    }
  });

  // STREAM RESOLVER: Parse PLS/M3U playlists and return stream URL candidates
  app.get("/api/stream/resolve", async (req, res) => {
    try {
      const { url } = req.query;
      if (!url || typeof url !== 'string' || url.length > 2048) {
        return void res.status(400).json({ error: 'Missing url parameter' });
      }
      // SSRF guard. Stream URLs use a wide port range so we permit any port
      // except well-known internal-service ports.
      {
        const guarded = await validateOutboundUrl(url, {
          allowHttp: true,
          blockedPorts: STREAM_BLOCKED_PORTS,
        });
        if (!guarded.ok) {
          return void res.status(400).json({ error: 'URL not allowed' });
        }
      }

      const fetch = (await import('node-fetch')).default;
      const urlLower = url.toLowerCase();
      
      const isPLS = urlLower.includes('.pls') || urlLower.includes('listen.pls') || 
                    urlLower.includes('/pls') || urlLower.includes('-pls') || 
                    urlLower.includes('tunein') || urlLower.includes('sid=');
      const isM3U = (urlLower.includes('.m3u') || urlLower.includes('/m3u')) && !urlLower.includes('.m3u8');
      const isM3U8 = urlLower.includes('.m3u8');
      
      const candidates: string[] = [];
      let playlistType: string = 'direct';
      
      if (isPLS || isM3U) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        try {
          const response = await fetch(url, {
            signal: controller.signal,
            headers: {
              'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18',
              'Accept': '*/*'
            }
          });

          if (response.ok) {
            // Cap playlist body at 256KB. Real PLS/M3U files are well under
            // 8KB; without this cap a malicious server can return a multi-MB
            // body and amplify ext memory pressure.
            const MAX_PLAYLIST_BYTES = 256 * 1024;
            let content = '';
            try {
              const ct = (response.headers.get('content-type') || '').toLowerCase();
              // Streamtheworld and many shoutcast/icecast hosts serve .pls
              // with `audio/x-scpls` and .m3u with `audio/x-mpegurl`. We MUST
              // accept those, otherwise the body is dropped, the candidate
              // list is empty, and the resolver falls back to returning the
              // playlist URL itself as a "candidate" — which Chrome then
              // tries to play as audio and fails with FFmpegDemuxer error.
              if (ct && !/text|playlist|mpegurl|scpls|audio|x-mixed|application\/(?:x-)?(?:m3u|pls|octet-stream)|^$/.test(ct)) {
                // unexpected binary type — refuse
                content = '';
              } else if ((response as any).body && typeof (response as any).body.getReader === 'function') {
                const reader = (response as any).body.getReader();
                let received = 0;
                const decoder = new TextDecoder('utf-8', { fatal: false });
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  received += value.length;
                  if (received > MAX_PLAYLIST_BYTES) { try { await reader.cancel(); } catch {}; break; }
                  content += decoder.decode(value, { stream: true });
                }
                content += decoder.decode();
              } else {
                const buf = await response.buffer();
                content = buf.subarray(0, MAX_PLAYLIST_BYTES).toString('utf8');
              }
            } catch {
              content = '';
            }

            if (isPLS) {
              playlistType = 'pls';
              const fileMatches = content.match(/File\d+=(.+)/gi);
              if (fileMatches) {
                for (const match of fileMatches) {
                  const streamUrl = match.split('=')[1]?.trim();
                  if (streamUrl && (streamUrl.startsWith('http://') || streamUrl.startsWith('https://'))) {
                    candidates.push(streamUrl);
                  }
                }
              }
            } else if (isM3U) {
              playlistType = 'm3u';
              const lines = content.split('\n');
              for (const line of lines) {
                const trimmed = line.trim();
                if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
                  candidates.push(trimmed);
                }
              }
            }
          }
        } catch (e) {
          logger.log(`⚠️ Playlist fetch failed for ${url}:`, e);
        } finally {
          clearTimeout(timeoutId);
        }
      } else if (isM3U8) {
        playlistType = 'hls';
        candidates.push(url);
      }
      
      if (!candidates.includes(url)) {
        candidates.push(url);
      }
      
      const uniqueCandidates = [...new Set(candidates.filter(c => c && c.length > 0))];
      
      logger.log(`🎵 Stream resolved: ${playlistType} with ${uniqueCandidates.length} candidates`);
      
      res.json({
        originalUrl: url,
        playlistType,
        candidates: uniqueCandidates,
        resolvedAt: Date.now()
      });
      
    } catch (error) {
      console.error('❌ Stream resolve error:', error);
      res.status(500).json({ error: 'Stream resolution failed', candidates: [req.query.url] });
    }
  });

  // RADIOLISE-STYLE SIMPLE PROXY: Direct streaming without complex multiplexing
  app.get("/api/stream/*path", async (req, res) => {
    if (activeStreamCount >= MAX_CONCURRENT_STREAMS) {
      return void res.status(503).json({ error: 'Server at stream capacity, try again later' });
    }

    const clientIp = getClientIp(req);
    if (!incrementIpStream(clientIp)) {
      return void res.status(429).json({ error: 'Too many concurrent streams from this IP' });
    }

    activeStreamCount++;
    const streamId = ++streamIdCounter;
    let streamReleased = false;
    const releaseSlot = () => {
      if (streamReleased) return;
      streamReleased = true;
      if (activeStreamCount > 0) activeStreamCount--;
      decrementIpStream(clientIp);
    };

    // Stream termination signal: any of close/error/aborted on req or res
    // resolves the promise. The outer try/finally below awaits this and then
    // unconditionally removes the registry entry, so leaked entries cannot
    // outlive the underlying connection.
    const streamTerminated = new Promise<void>((resolve) => {
      const done = () => resolve();
      res.once('close', done);
      res.once('error', done);
      req.once('close', done);
      req.once('aborted', done);
      req.once('error', done);
    });

    let originalUrl: string | undefined;
    try {
      const rawParam = (req.params as any).path ?? (req.params as any)[0];
      const urlPath = Array.isArray(rawParam) ? rawParam.join('/') : (rawParam ?? '');
      try {
        const base64 = urlPath.replace(/-/g, '+').replace(/_/g, '/');
        const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
        const decoded = Buffer.from(padded, 'base64').toString('utf8');
        
        if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
          // SSRF guard: stream proxy is the largest attack surface (any user
          // can craft a base64-encoded URL). Reject internal/private IPs.
          const guarded = await validateOutboundUrl(decoded, {
            allowHttp: true,
            blockedPorts: STREAM_BLOCKED_PORTS,
          });
          if (!guarded.ok) {
            releaseSlot();
            return void res.status(400).json({ error: 'Stream URL not allowed' });
          }
          originalUrl = decoded;
        } else {
          throw new Error('Invalid decoded URL format');
        }
      } catch (e) {
        try {
          const fallback = decodeURIComponent(urlPath);
          if (!fallback.startsWith('http://') && !fallback.startsWith('https://')) {
            throw new Error('Invalid URL format after decoding');
          }
          // SSRF: this fallback path was previously unguarded — an attacker
          // could URL-encode an internal target and bypass the base64 guard.
          const guardedFallback = await validateOutboundUrl(fallback, {
            allowHttp: true,
            blockedPorts: STREAM_BLOCKED_PORTS,
          });
          if (!guardedFallback.ok) {
            releaseSlot();
            return void res.status(400).json({ error: 'Stream URL not allowed' });
          }
          originalUrl = fallback;
        } catch (fallbackError) {
          releaseSlot();
          return void res.status(400).json({ error: 'Invalid stream URL format' });
        }
      }
      
      logger.log(`🎵 RADIOLISE SIMPLE PROXY: Direct streaming for:`, originalUrl);
      
      const userAgent = req.get('User-Agent') || '';
      const isChrome = /Chrome/.test(userAgent) && !/Edg/.test(userAgent);
      logger.log(`🌐 Browser detection: ${isChrome ? 'Chrome' : 'Other'}`);
      
      const isKnownDirectStream = (
        originalUrl.includes('46.20.7.126') || 
        originalUrl.includes('/;stream.mp3') ||
        originalUrl.includes('stream.mp3') ||
        originalUrl.includes('/stream') ||
        originalUrl.includes('/audio') ||
        originalUrl.includes('/live') ||
        originalUrl.includes('/radio') ||
        originalUrl.includes('.mp3') ||
        originalUrl.includes('.aac') ||
        originalUrl.includes('.ogg') ||
        originalUrl.includes('.opus') ||
        originalUrl.match(/:(8000|8080|8443|9000|1935|3000|5000)\//) ||
        originalUrl.includes('icecast') ||
        originalUrl.includes('shoutcast') ||
        (originalUrl.startsWith('http://') && !originalUrl.includes('.m3u8') && !originalUrl.includes('.pls'))
      );
      
      if (isKnownDirectStream) {
        logger.log(`🎯 DIRECT STREAM DETECTED: Using consistent source without re-resolution`);
      }
      
      const fetch = (await import('node-fetch')).default;
      
      const isHLS = originalUrl.includes('.m3u8') || originalUrl.includes('/hls/');
      const isShoutcast = originalUrl.includes('radyositesihazir.com') || 
                         originalUrl.match(/:8\d{3}(\/|$)/) || 
                         originalUrl.match(/:9\d{3}(\/|$)/) || 
                         originalUrl.match(/:1\d{4}(\/|$)/) || 
                         originalUrl.match(/:7\d{3}(\/|$)/) || 
                         originalUrl.match(/:\d{4,5}(\/|$)/);
      
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Connection', 'close');
      
      // Some stations require a player UA, but some CDNs send VLC to an
      // icyx:// transport that an HTTP proxy cannot use. Retry the *same*
      // URL once as MegaRadio, never the icyx target. Both paths below
      // revalidate this URL and count the retry against the redirect limit.
      const vlcAgent = 'VLC/3.0.20 LibVLC/3.0.20';
      let streamAgent = vlcAgent;
      const nextStreamUrl = (current: string, location: string): string => {
        const redirect = new URL(location, current);
        if (redirect.protocol === 'icyx:' && streamAgent === vlcAgent) {
          streamAgent = 'MegaRadio/1.0';
          return current;
        }
        return redirect.toString();
      };

      if (isShoutcast) {
        logger.log('📻 SHOUTCAST DETECTED: Using native HTTP');
        const http = await import('http');
        const https = await import('https');
        const urlModule = await import('url');
        
        let activeProxyReq: any = null;
        let activeCleanup: (() => void) | null = null;

        let shoutcastMaxTimer: ReturnType<typeof setTimeout> | null = null;

        const destroyActiveProxy = () => {
          if (shoutcastMaxTimer) { clearTimeout(shoutcastMaxTimer); shoutcastMaxTimer = null; }
          if (activeCleanup) activeCleanup();
          else {
            if (activeProxyReq) { try { activeProxyReq.destroy(); } catch {} }
            releaseSlot();
          }
        };

        req.once('close', destroyActiveProxy);
        req.once('aborted', destroyActiveProxy);
        req.once('error', destroyActiveProxy);
        res.once('close', destroyActiveProxy);
        res.once('error', destroyActiveProxy);

        activeStreamRegistry.set(streamId, { cleanup: destroyActiveProxy, startedAt: Date.now(), ip: clientIp });

        shoutcastMaxTimer = setTimeout(() => {
          logger.log('⏰ Shoutcast max duration reached, closing stream');
          shoutcastMaxTimer = null;
          destroyActiveProxy();
        }, MAX_STREAM_DURATION_MS);

        const makeShoutcastRequest = (targetUrl: string, redirectCount = 0): void => {
          if (redirectCount > 5) {
            if (!res.headersSent) res.status(500).json({ error: 'Too many redirects' });
            destroyActiveProxy();
            return;
          }
          
          const parsedUrl = new urlModule.URL(targetUrl);
          const isHttps = parsedUrl.protocol === 'https:';
          const httpModule = isHttps ? https : http;
          
          const proxyReq = httpModule.request({
            hostname: parsedUrl.hostname,
            port: parsedUrl.port || (isHttps ? 443 : 80),
            path: parsedUrl.pathname + parsedUrl.search,
            method: 'GET',
            headers: {
              'User-Agent': streamAgent,
              'Accept': '*/*',
              'Icy-MetaData': '0',
              'Connection': 'close'
            },
            insecureHTTPParser: true
          }, (proxyRes) => {
            if (proxyRes.statusCode && proxyRes.statusCode >= 300 && proxyRes.statusCode < 400 && proxyRes.headers.location) {
              logger.log(`🔀 Shoutcast redirect (${proxyRes.statusCode}): ${proxyRes.headers.location}`);
              proxyRes.destroy();
              // SSRF: re-validate redirect target — a malicious origin could
              // 302 us into 169.254.169.254 or other internal addresses.
              const nextUrl = (() => {
                try { return nextStreamUrl(targetUrl, proxyRes.headers.location!); }
                catch { return null; }
              })();
              if (!nextUrl) {
                if (!res.headersSent) res.status(502).json({ error: 'Malformed redirect' });
                destroyActiveProxy();
                return;
              }
              validateOutboundUrl(nextUrl, { allowHttp: true, blockedPorts: STREAM_BLOCKED_PORTS })
                .then((guard) => {
                  if (!guard.ok) {
                    logger.log(`🚫 Shoutcast redirect blocked by SSRF guard: ${guard.reason}`);
                    if (!res.headersSent) res.status(502).json({ error: 'Redirect blocked' });
                    destroyActiveProxy();
                    return;
                  }
                  makeShoutcastRequest(nextUrl, redirectCount + 1);
                })
                .catch(() => {
                  if (!res.headersSent) res.status(502).json({ error: 'Redirect validation failed' });
                  destroyActiveProxy();
                });
              return;
            }
            
            if (!res.headersSent) {
              let contentType = proxyRes.headers['content-type'] || 
                                 (proxyRes.headers as any)['icy-content-type'] || 
                                 'audio/mpeg';
              if (contentType === 'audio/aacp' || contentType === 'audio/aac+') {
                contentType = 'audio/aac';
              }
              res.setHeader('Content-Type', contentType);
              res.setHeader('Cache-Control', 'no-cache');
              res.setHeader('Transfer-Encoding', 'chunked');
              logger.log(`✅ Shoutcast streaming: ${contentType}`);
            }

            let lastDataTime = Date.now();
            proxyRes.on('data', () => { lastDataTime = Date.now(); });

            const idleCheckInterval = setInterval(() => {
              if (Date.now() - lastDataTime > STREAM_IDLE_TIMEOUT_MS) {
                logger.log('⏰ Shoutcast stream idle timeout, closing');
                clearInterval(idleCheckInterval);
                cleanup();
              }
            }, 15_000);

            proxyRes.pipe(res);

            let cleaned = false;
            const cleanup = () => {
              if (cleaned) return;
              cleaned = true;
              if (shoutcastMaxTimer) { clearTimeout(shoutcastMaxTimer); shoutcastMaxTimer = null; }
              clearInterval(idleCheckInterval);
              try { proxyRes.unpipe(res); } catch {}
              try { proxyRes.destroy(); } catch {}
              try { proxyReq.destroy(); } catch {}
              try { if (!res.writableEnded) res.end(); } catch {}
              releaseSlot();
            };
            activeCleanup = cleanup;

            proxyRes.on('error', (e) => {
              if (!e.message?.includes('aborted')) {
                console.error('❌ Shoutcast stream error:', e.message);
              }
              if (!res.headersSent) res.status(500).json({ error: 'Stream failed' });
              cleanup();
            });

            proxyRes.on('end', cleanup);
            proxyRes.on('close', cleanup);
          });

          activeProxyReq = proxyReq;
          
          proxyReq.on('error', (e: any) => {
            if (shoutcastMaxTimer) { clearTimeout(shoutcastMaxTimer); shoutcastMaxTimer = null; }
            if (!e.message?.includes('aborted')) {
              console.error('❌ Shoutcast request error:', e.message);
            }
            if (!res.headersSent) res.status(500).json({ error: 'Connection failed' });
            releaseSlot();
          });
          
          proxyReq.end();
        };
        
        makeShoutcastRequest(originalUrl);
        await streamTerminated;
        return;
      }
      
      logger.log('🎵 Simple direct proxy streaming (no FFmpeg, no multiplexing)');
      
      const controller = new AbortController();
      const connectTimeoutId = setTimeout(() => controller.abort(), 30000);

      let streamResponse;
      try {
        // SSRF: manually follow redirects and revalidate every hop. A public
        // origin could 30x us into 169.254.169.254 / internal IPs otherwise.
        let currentUrl = originalUrl;
        const MAX_REDIRECTS = 5;
        let lastRes: Awaited<ReturnType<typeof fetch>>;
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
          const guard = await validateOutboundUrl(currentUrl, {
            allowHttp: true,
            blockedPorts: STREAM_BLOCKED_PORTS,
          });
          if (!guard.ok) {
            throw new Error(`Stream redirect blocked by SSRF guard: ${guard.reason}`);
          }
          // StreamABC serves LF-only HTTP status lines and redirects VLC to
          // icyx. Scope compatibility to a validated CDN hop on a standard
          // port. Never pool that socket or carry the parser to another hop.
          const streamAbc = !guard.url.port && guard.url.hostname.endsWith('.streamabc.net');
          lastRes = await fetch(currentUrl, {
            ...(streamAbc && { insecureHTTPParser: true, agent: () => false as const }),
            signal: controller.signal,
            redirect: 'manual',
            headers: {
              'User-Agent': streamAbc ? 'MegaRadio/1.0' : streamAgent,
              'Accept': 'audio/*, application/vnd.apple.mpegurl, */*',
              'Connection': 'close',
              ...(req.headers.range && { 'Range': req.headers.range as string })
            }
          });
          if (lastRes.status >= 300 && lastRes.status < 400) {
            // node-fetch returns a Node Readable, not a Web ReadableStream.
            if (lastRes.body instanceof Readable) lastRes.body.destroy();
            const loc = lastRes.headers.get('location');
            if (!loc) break;
            if (hop === MAX_REDIRECTS) {
              throw new Error('Stream redirect: too many hops');
            }
            try {
              currentUrl = nextStreamUrl(currentUrl, loc);
            } catch {
              throw new Error('Stream redirect: malformed Location');
            }
            continue;
          }
          break;
        }
        streamResponse = lastRes!;
      } finally {
        clearTimeout(connectTimeoutId);
      }

      if (!streamResponse.ok) {
        throw new Error(`Stream fetch failed: ${streamResponse.status}`);
      }

      const contentType = streamResponse.headers.get('Content-Type') || 'audio/mpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-cache');

      if (streamResponse.body) {
        const body = streamResponse.body as any;

        let lastDataTime = Date.now();
        body.on('data', () => { lastDataTime = Date.now(); });

        let cleaned = false;
        const cleanup = (reason: string) => {
          if (cleaned) return;
          cleaned = true;
          clearTimeout(maxDurationTimer);
          clearInterval(idleCheckInterval);
          try { controller.abort(); } catch {}
          try { body.unpipe(res); } catch {}
          try { if (typeof body.destroy === 'function') body.destroy(); } catch {}
          try { if (!res.writableEnded) res.end(); } catch {}
          releaseSlot();
        };

        activeStreamRegistry.set(streamId, { cleanup: () => cleanup('memory-pressure'), startedAt: Date.now(), ip: clientIp });

        const maxDurationTimer = setTimeout(() => {
          logger.log('⏰ Direct stream max duration reached, closing');
          cleanup('max-duration');
        }, MAX_STREAM_DURATION_MS);

        const idleCheckInterval = setInterval(() => {
          if (Date.now() - lastDataTime > STREAM_IDLE_TIMEOUT_MS) {
            logger.log('⏰ Direct stream idle timeout, closing');
            cleanup('idle-timeout');
          }
        }, 15_000);

        body.pipe(res);

        body.on('error', (e: any) => {
          if (!e.message?.includes('aborted')) {
            console.error('❌ Stream body error:', e.message);
          }
          cleanup('body-error');
        });

        body.on('end', () => cleanup('body-end'));
        body.on('close', () => cleanup('body-close'));

        // Cover every termination signal so cleanup() releases pipe/timer
        // resources promptly. The outer try/finally is the authoritative
        // guarantee that the registry entry itself is removed.
        req.on('close', () => cleanup('req-close'));
        req.on('aborted', () => cleanup('req-aborted'));
        req.on('error', () => cleanup('req-error'));
        res.on('close', () => cleanup('res-close'));
        res.on('error', () => cleanup('res-error'));

        await streamTerminated;
      } else {
        throw new Error('Response body is null');
      }

    } catch (error: any) {
      if (error?.name !== 'AbortError' && !error?.message?.includes('aborted')) {
        console.error('❌ Stream proxy error:', error.message);
      }
      if (!res.headersSent) {
        res.status(500).json({ error: 'Streaming failed' });
      }
      try { if (!res.writableEnded) res.end(); } catch {}
    } finally {
      // Authoritative lifecycle close: regardless of which branch ran or how
      // it terminated (success, throw, abort, pipe error), the registry entry
      // and per-IP / global counters are released exactly once here.
      activeStreamRegistry.delete(streamId);
      releaseSlot();
    }
  });
}
