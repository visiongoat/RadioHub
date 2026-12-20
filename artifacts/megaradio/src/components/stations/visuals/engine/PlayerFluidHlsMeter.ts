// Runs only in the isolated visualizer when decoded player PCM is unavailable.
// No second player, audio output, microphone or third-party decoder is needed.
export const playerFluidHlsMeter = String.raw`
function fluidRelaySource(relay) {
  try {
    const encoded = relay.slice(relay.lastIndexOf('/') + 1).replace(/-/g, '+').replace(/_/g, '/');
    const source = new URL(new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0))));
    if (/^https?:$/.test(source.protocol) && !source.username && !source.password) return source;
  } catch {}
}

function fluidHlsPlaylist(bytes, base) {
  const text = new TextDecoder().decode(bytes).trim();
  if (!text.startsWith('#EXTM3U') || /^#EXT-X-(?:MAP|BYTERANGE|I-FRAMES-ONLY|(?:SESSION-)?KEY:(?!METHOD=NONE\b))/mi.test(text)) return;
  const variants = [], segments = [];
  let bandwidth, duration, sequence, end = false, skip = false;
  // Some publishers use sibling HTTPS hosts for media and manifests.
  // All reads still go through the public-address-validated stream relay.
  const publisher = base.hostname.split('.').slice(1).join('.');
  function link(value) {
    try {
      const url = new URL(value, base);
      if (url.username || url.password || url.href.length > 4096) return;
      if (url.origin === base.origin) return url;
      if (base.protocol === 'https:' && url.protocol === 'https:' && !url.port &&
          /^[^.]+(?:\.[^.]+)*\.[a-z]{3,}$/i.test(publisher) &&
          url.hostname.split('.').slice(1).join('.') === publisher) return url;
    } catch {}
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      bandwidth = /RESOLUTION=|avc[13]|hvc1|hev1|vp09|av01/i.test(line) ? 0
        : Number(line.match(/[:,]BANDWIDTH=(\d+)/)?.[1]);
    } else if (line.startsWith('#EXT-X-MEDIA:') && /TYPE=AUDIO\b/.test(line)) {
      const uri = line.match(/[:,]URI="([^"]+)"/)?.[1];
      const url = uri && link(uri);
      if (url) variants.push({ url, bandwidth: line.includes('DEFAULT=YES') ? 1 : 2 });
    } else if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) sequence = Number(line.slice(22));
    else if (line.startsWith('#EXTINF:')) duration = parseFloat(line.slice(8));
    else if (line === '#EXT-X-GAP') skip = true;
    else if (line === '#EXT-X-ENDLIST') end = true;
    else if (line && !line.startsWith('#')) {
      const url = link(line);
      if (url && bandwidth > 0 && bandwidth <= 512000) variants.push({ url, bandwidth });
      if (url && !skip && duration >= .25 && duration <= 15) segments.push({ url, duration, sequence });
      if (Number.isSafeInteger(sequence)) sequence++;
      bandwidth = duration = undefined;
      skip = false;
    }
  }
  return { variant: variants.sort((a,b) => a.bandwidth - b.bandwidth)[0]?.url, segments, end };
}

// Live radio HLS usually carries packed ADTS/MP3 or an MPEG-TS audio PES.
// Strip transport headers and adaptation fields without decoding video or metadata.
function fluidHlsAudio(bytes) {
  if (bytes[0] !== 0x47 || bytes[188] !== 0x47) {
    let i = 0;
    if (bytes[0] === 73 && bytes[1] === 68 && bytes[2] === 51 && bytes.length > 10) {
      i = 10 + (bytes[6] << 21) + (bytes[7] << 14) + (bytes[8] << 7) + bytes[9];
    }
    if (i + 7 <= bytes.length && bytes[i] === 255 && (aacFrameSize(bytes,i) || mp3FrameSize(bytes,i))) return bytes.slice(i);
    return;
  }
  const audio = new Uint8Array(bytes.length);
  let audioPid, length = 0;
  for (let start = 0; start + 188 <= bytes.length; start += 188) {
    const flags = bytes[start + 3];
    if (bytes[start] !== 0x47 || bytes[start+1] & 128 || flags & 192 || !(flags & 16)) continue;
    const pid = ((bytes[start+1] & 31) << 8) | bytes[start+2];
    let i = start + 4;
    if (flags & 32) i += 1 + bytes[i];
    if (bytes[start+1] & 64) {
      if (i + 9 > start + 188 || bytes[i] || bytes[i+1] || bytes[i+2] !== 1 || (bytes[i+3] & 224) !== 192) continue;
      if (audioPid === undefined) audioPid = pid;
      i += 9 + bytes[i+8];
    }
    if (pid !== audioPid || i >= start + 188) continue;
    audio.set(bytes.subarray(i, start + 188), length);
    length += start + 188 - i;
  }
  if (length) return audio.slice(0, length);
}

async function readFluidHls(relay, firstReader, initial, signal, context, sample, queuedMs, watch, stable, lagMs) {
  let base = fluidRelaySource(relay);
  if (!base) return;
  const prefix = relay.slice(0, relay.lastIndexOf('/') + 1);
  const manifestLimit = 128 * 1024;
  async function bytes(reader, limit, chunk) {
    const parts = [];
    let size = 0;
    try {
      while (!signal.aborted) {
        const { value, done } = chunk || await reader.read();
        chunk = null;
        if (done) break;
        if ((size += value.length) > limit) return;
        parts.push(value);
      }
    } finally { void reader.cancel().catch(() => {}); }
    if (signal.aborted) return;
    const out = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
  }
  async function get(url, limit) {
    // URL.href already percent-encodes non-ASCII path and query text.
    const key = btoa(url.href).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    const response = await fetch(prefix + key, { signal, credentials: 'omit', cache: 'no-store' });
    if (!response.ok || !response.body) throw Error('HLS relay unavailable');
    return bytes(response.body.getReader(), limit);
  }
  function wait(ms) {
    return new Promise(resolve => {
      if (signal.aborted || ms <= 0) return resolve();
      const id = window.setTimeout(done, ms);
      function done() {
        window.clearTimeout(id);
        signal.removeEventListener('abort', done);
        resolve();
      }
      signal.addEventListener('abort', done);
    });
  }
  window.ReactNativeWebView?.postMessage('mega-fluid-hls');
  let manifest = await bytes(firstReader, manifestLimit, initial);
  if (!manifest) return;
  let list = fluidHlsPlaylist(manifest, base);
  if (list?.variant) {
    base = list.variant;
    manifest = await get(base, manifestLimit);
    if (!manifest) return;
    list = fluidHlsPlaylist(manifest, base);
  }
  if (!list?.segments.length) return;
  if (window.ReactNativeWebView && !(lagMs?.() > 0)) await wait(60);
  // Seek behind the published edge by the main player's buffer length.
  // Without a clock hint, start three complete segments back at most.
  let index = list.segments.length - 1;
  let offset = lagMs?.() / 1000;
  if (!(offset > 0)) { index = Math.max(0, index - 2); offset = 0; }
  else {
    while (index > 0 && offset > list.segments[index].duration) offset -= list.segments[index--].duration;
    offset = Math.max(0, list.segments[index].duration - offset);
  }
  let decoded = 0, due = Date.now() - offset * 1000;
  while (!signal.aborted) {
    const segment = list.segments[index];
    const data = await get(segment.url, 1024 * 1024);
    if (!data || signal.aborted) return;
    const audio = fluidHlsAudio(data);
    if (!audio) return;
    let pcm;
    try { pcm = await context.decodeAudioData(audio.buffer); } catch { return decoded > 0; }
    if (signal.aborted || pcm.duration > 18) return;
    if (++decoded === 3) stable();
    // Discard missed audio if a request stalls or rendering falls behind.
    const late = Math.max(0, Date.now() + queuedMs() - due);
    const skip = Math.round(late / 1000 * context.sampleRate);
    due += segment.duration * 1000;
    sample(pcm.getChannelData(0).subarray(skip), pcm.numberOfChannels > 1 ? pcm.getChannelData(1).subarray(skip) : undefined);
    // Keep at most one segment plus a short prefetch window, never a backlog.
    watch(20000);
    await wait(queuedMs() - 1500);
    if (++index < list.segments.length) continue;
    if (list.end) { await wait(queuedMs()); return; }
    while (!signal.aborted) {
      const next = await get(base, manifestLimit);
      if (!next) return;
      list = fluidHlsPlaylist(next, base);
      if (!list?.segments.length) return;
      if (Number.isSafeInteger(segment.sequence) && list.segments[0].sequence > 0) {
        index = list.segments.findIndex(s => s.sequence > segment.sequence);
      } else {
        // Several radio CDNs reset MEDIA-SEQUENCE to zero at every refresh.
        // Match the overlap by URI instead of waiting for a non-existent index.
        const match = list.segments.findIndex(s => s.url.href === segment.url.href);
        index = match + 1;
      }
      if (index >= 0 && index < list.segments.length) {
        if (segment.sequence + 1 < list.segments[index].sequence) due = Date.now() + queuedMs();
        break;
      }
      if (list.end) { await wait(queuedMs()); return; }
      await wait(Math.max(500, Math.min(2500, segment.duration * 400)));
    }
  }
}
`;
