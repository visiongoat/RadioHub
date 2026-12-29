import { getStreamProxyUrl, resolveStreamUrl, safeBase64Encode } from './utils';

type StationSource = { url?: string | null; urlResolved?: string | null; sslError?: boolean | null };
type PlaybackState = 'connecting' | 'playing' | 'paused' | 'failed';
type Source = { url: string; hls: boolean };

const stallMs = 15_000;
const maxAttempts = 10;
const isPlaylist = (url: string) => /\.(pls|m3u)(?=$|[?#])/i.test(url);
const isHls = (url: string) => /\.m3u8(?=$|[?#])/i.test(url);

function sourcesFor(station: StationSource, candidates: string[]): Source[] {
  const sources: Source[] = [];
  const fallback: Source[] = [];
  for (const raw of new Set([...candidates, station.urlResolved, station.url])) {
    if (!raw || !/^https?:\/\//i.test(raw) || isPlaylist(raw)) continue;
    const hls = isHls(raw);
    const url = hls ? raw : resolveStreamUrl(raw, station);
    sources.push({ url, hls });
    // Proxy the chosen stream, never the playlist or an already proxied URL.
    // Retry an HLS manifest through its player, not as ordinary HTML audio.
    const encoded = !hls && url === raw && !raw.includes('/api/stream/') && safeBase64Encode(raw);
    fallback.push(encoded
      ? { url: getStreamProxyUrl('/api/stream/' + encoded), hls: false }
      : { url, hls });
  }
  return [...sources, ...fallback].slice(0, maxAttempts);
}

// The user selection owns all retries. React renders and audio pause events
// dispatched after a media error must not cancel the next attempt.
export function startWebPlayback(
  audio: HTMLAudioElement,
  station: StationSource,
  signal: AbortSignal,
  onState: (state: PlaybackState) => void,
) {
  let retry: ReturnType<typeof setTimeout> | undefined;
  let disposeAttempt: (() => void) | undefined;
  signal.addEventListener('abort', () => {
    clearTimeout(retry);
    disposeAttempt?.();
  }, { once: true });

  // Use a known endpoint immediately. Refresh the original playlist only
  // if that endpoint is missing or fails, before trying the relay.
  const playlist = [station.urlResolved, station.url].find(url => url && isPlaylist(url));
  let needsLookup = !!playlist;
  let sources = sourcesFor(station, []);
  const plainSources = new Set<string>();

  async function resolvePlaylist(index: number) {
    if (!playlist || signal.aborted) return;
    needsLookup = false;
    const lookup = new AbortController();
    const cancel = () => lookup.abort();
    const timeout = setTimeout(cancel, 10_000);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const url = getStreamProxyUrl('/api/stream/resolve?url=' + encodeURIComponent(playlist));
      const response = await fetch(url, { signal: lookup.signal });
      const list = response.ok && (await response.json()).candidates;
      if (Array.isArray(list)) {
        const updated = sourcesFor(station, list.filter(url => typeof url === 'string'));
        const previous = sources.slice(0, index);
        sources = [...previous, ...updated.filter(s => !previous.some(p => p.url === s.url))]
          .slice(0, maxAttempts);
      }
    } catch {
      // A stale but proxyable endpoint may still work if lookup is down.
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
    if (signal.aborted) return;
    if (sources[index]) attempt(index);
    else onState('failed');
  }

  function attempt(index: number) {
    if (signal.aborted) return;
    const { url, hls } = sources[index];
    const readable = !hls && !plainSources.has(url) && audio.dataset.stationMeter !== undefined
      && typeof AudioContext !== 'undefined' && ('captureStream' in audio || 'mozCaptureStream' in audio)
      && !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const events = new AbortController();
    const options = { signal: events.signal };
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let destroyHls: (() => void) | undefined;
    let position = 0;
    let initialPosition: number | undefined;
    let playing = false;

    const dispose = () => {
      events.abort();
      clearTimeout(watchdog);
      destroyHls?.();
      disposeAttempt = undefined;
    };
    disposeAttempt = dispose;

    function recover() {
      if (events.signal.aborted) return;
      const retryPlain = readable && initialPosition === undefined && !!audio.error;
      dispose();
      // Cancel a hanging download as well as a pending play() promise.
      audio.removeAttribute('src');
      audio.load();
      // A stream may be playable but not readable (CORS). Retry it normally
      // before advancing the playlist, using the proxy or reporting failure.
      if (retryPlain) {
        plainSources.add(url);
        attempt(index);
        return;
      }
      if (needsLookup) {
        onState('connecting');
        retry = setTimeout(() => void resolvePlaylist(index + 1), 500);
        return;
      }
      // Count media progress, never time spent stalled or repeated "play" events.
      const next = index + 1 < sources.length ? index + 1 : 0;
      const sustained = initialPosition !== undefined && position - initialPosition >= stallMs / 1000;
      if (!next && !sustained) return onState('failed');
      onState('connecting');
      retry = setTimeout(() => attempt(next), 500);
    }
    function watch() {
      clearTimeout(watchdog);
      watchdog = setTimeout(recover, stallMs);
    }
    function play() {
      if (events.signal.aborted) return;
      void audio.play().catch(error => {
        if (events.signal.aborted) return;
        if (error?.name === 'NotAllowedError') {
          dispose();
          audio.removeAttribute('src');
          audio.load();
          onState('paused');
        } else if (error?.name !== 'AbortError') recover();
      });
    }
    audio.addEventListener('error', recover, options);
    audio.addEventListener('ended', recover, options);
    audio.addEventListener('playing', () => {
      initialPosition ??= audio.currentTime;
      if (!playing) watch();
      playing = true;
      onState('playing');
    }, options);
    audio.addEventListener('waiting', () => onState('connecting'), options);
    audio.addEventListener('timeupdate', () => {
      if (playing && audio.currentTime > position) {
        position = audio.currentTime;
        watch();
      }
    }, options);
    audio.addEventListener('pause', () => {
      if (audio.error || audio.ended) return recover();
      if (!playing || !audio.paused) return;
      if (document.hidden) return recover();
      playing = false;
      clearTimeout(watchdog);
      onState('paused');
    }, options);

    watch();
    const streamUrl = url.includes('/api/stream/') ? url
      : url + (url.includes('?') ? '&' : '?') + '_t=' + Date.now();
    if (readable) audio.crossOrigin = 'anonymous';
    else audio.removeAttribute('crossorigin');
    if (!hls) {
      audio.setAttribute('src', streamUrl);
      play(); // Preserve the click's user activation.
      return;
    }
    void import('hls.js').then(({ default: Hls }) => {
      if (events.signal.aborted) return;
      if (Hls.isSupported()) {
        const player = new Hls({ enableWorker: false, lowLatencyMode: true, backBufferLength: 30 });
        destroyHls = () => player.destroy();
        player.once(Hls.Events.MANIFEST_PARSED, play);
        player.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) recover(); });
        player.loadSource(streamUrl);
        player.attachMedia(audio);
      } else if (audio.canPlayType('application/vnd.apple.mpegurl')) {
        audio.setAttribute('src', streamUrl);
        play();
      } else recover();
    }).catch(recover);
  }
  if (sources.length) attempt(0);
  else if (needsLookup) void resolvePlaylist(0);
  else onState('failed');
}
