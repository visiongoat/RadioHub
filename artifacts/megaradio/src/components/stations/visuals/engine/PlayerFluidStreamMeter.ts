import { playerFluidHlsMeter } from './PlayerFluidHlsMeter';

// Read complete radio frames inside the isolated renderer when the player cannot supply PCM.
export const playerFluidStreamMeter = playerFluidHlsMeter + String.raw`
const mpeg1Rates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const mpeg2Rates = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const sampleRates = [44100, 48000, 32000];
const adtsRates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

function mp3FrameSize(bytes, start) {
  const second = bytes[start + 1], third = bytes[start + 2];
  if ((second & 0xe6) !== 0xe2) return 0;
  const version = second >> 3 & 3;
  const mpeg1 = version === 3;
  const bitrate = (mpeg1 ? mpeg1Rates : mpeg2Rates)[third >> 4];
  const rate = sampleRates[third >> 2 & 3];
  if (version === 1 || !bitrate || !rate) return 0;
  return Math.floor(bitrate * (version === 0 ? 288000 : 144000) / rate) + (third >> 1 & 1);
}

function aacFrameSize(bytes, start) {
  if ((bytes[start + 1] & 0xf6) !== 0xf0 || (bytes[start + 2] >> 2 & 15) > 12) return 0;
  const length = ((bytes[start + 3] & 3) << 11) | (bytes[start + 4] << 3) | (bytes[start + 5] >> 5);
  return length > 7 ? length : 0;
}

// Match the native tap: leave quiet dynamics alone and reserve headroom for
// loud, compressed stations. Filtering L/R separately avoids phase cancellation.
function createStreamSampler(rate, emit) {
  const lowPass = 1 - Math.exp(-2 * Math.PI * 155 / rate);
  const midPass = 1 - Math.exp(-2 * Math.PI * 2400 / rate);
  const windowSize = Math.round(rate * .032);
  const band = x => x <= .65 ? x : 1 - .35 * Math.exp((.65 - x) / .35);
  let lowL = 0, lowR = 0, midL = 0, midR = 0, lastL = 0, lastR = 0;
  let bass = 0, mid = 0, treble = 0, power = 0, peak = 0, slope = 0, samples = 0;
  return (left, right = left) => {
    for (let i = 0; i < left.length; i++) {
      const l = left[i], r = right[i];
      lowL += lowPass * (l - lowL);
      lowR += lowPass * (r - lowR);
      midL += midPass * (l - midL);
      midR += midPass * (r - midR);
      bass += lowL * lowL + lowR * lowR;
      mid += (midL - lowL) ** 2 + (midR - lowR) ** 2;
      treble += (l - midL) ** 2 + (r - midR) ** 2;
      power += l * l + r * r;
      peak = Math.max(peak, Math.abs(l), Math.abs(r));
      slope += (l - lastL) ** 2 + (r - lastR) ** 2;
      lastL = l;
      lastR = r;
      if (++samples < windowSize) continue;
      const scale = .5 / samples;
      const rms = Math.sqrt(power * scale);
      const level = Math.max(0, Math.min(1, (20 * Math.log10(Math.max(rms, peak * .25, 1e-5)) + 48) / 42));
      // Relative high-frequency content, even when a melody stays in one band.
      const brightness = power > 0 ? Math.min(1, Math.log2(1 + rate / (200 * Math.PI) * Math.sqrt(slope / power)) / 7) : 0;
      emit([band(Math.sqrt(bass * scale) * 3.8), band(Math.sqrt(mid * scale) * 4.7),
        band(Math.sqrt(treble * scale) * 8), level, brightness]);
      bass = mid = treble = power = peak = slope = samples = 0;
    }
  };
}

function subscribeStreamMeter(url, update, lagMs) {
  let retries = 0, retryTimer, stop;
  function connect() {
    stop = readStreamMeter(url, update, () => { retries = 0; }, () => {
      if (retries < 5) retryTimer = window.setTimeout(connect, 1000 * 2 ** retries++);
    }, lagMs);
  }
  connect();
  return () => {
    window.clearTimeout(retryTimer);
    stop?.();
  };
}

function readStreamMeter(url, update, onStable, onRetry, lagMs) {
  let context;
  try { context = new AudioContext(); } catch { return; }
  const controller = new AbortController();
  const bands = [];
  const sample = createStreamSampler(context.sampleRate, values => bands.push(values));
  const timer = window.setInterval(() => {
    const next = bands.shift();
    if (next) update(next);
  }, 32);
  let deadline;
  function stop() {
    if (controller.signal.aborted) return;
    controller.abort();
    window.clearInterval(timer);
    window.clearTimeout(deadline);
    void context.close().catch(() => {});
  }
  function retry() {
    if (controller.signal.aborted) return;
    stop();
    onRetry();
  }
  function watchForStall(ms = 12000) {
    window.clearTimeout(deadline);
    deadline = window.setTimeout(retry, ms);
  }

  const read = async () => {
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
    if (!response.ok) return response.status >= 500 || response.status === 408 || response.status === 429;
    const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!response.body?.getReader) return;
    const reader = response.body.getReader();
    // Some stations identify HLS only by its body, e.g. extensionless URLs
    // relayed as audio/mpeg. Do not lose the first frames of a direct stream.
    let first = await reader.read();
    if (controller.signal.aborted) return;
    if (first.done) return true;
    const header = first.value;
    const offset = header[0] === 239 && header[1] === 187 && header[2] === 191 ? 3 : 0;
    if (/mpegurl|m3u8/i.test(contentType) ||
        (header[offset] === 35 && (header.length === offset+1 || header[offset+1] === 69))) {
      return readFluidHls(url, reader, first, controller.signal, context, sample, () => bands.length * 32,
        watchForStall, onStable, lagMs);
    }
    if (contentType && !/^(?:audio\/(?:x-)?(?:mpeg|mp3|aac|aacp|aac\+)|application\/octet-stream)$/.test(contentType)) return;
    let tail = new Uint8Array(0);
    // Prime the decoder with overlapping frames for MP3's bit reservoir and
    // AAC's initial delay. Keep just the new interval on the PCM timeline.
    const packetFrames = 9;
    let history, historyParser, historyFrames = 0;
    let failures = 0, decoded = 0;
    try {
      while (!controller.signal.aborted) {
        const { value, done } = first || await reader.read();
        first = null;
        if (controller.signal.aborted) return;
        if (done) return true;
        const bytes = new Uint8Array(tail.length + value.length);
        bytes.set(tail);
        bytes.set(value, tail.length);
        const frameSize = (index, parse) => index + 7 <= bytes.length && bytes[index] === 255 ? parse(bytes, index) : 0;
        let start = 0, end = 0, frames = 0, keepFrom = 0, keepFrames = 0;
        let parse;
        while (end + 7 <= bytes.length) {
          if (!frames) parse = (bytes[end + 1] & 6) === 2 ? mp3FrameSize : aacFrameSize;
          const length = frameSize(end, parse);
          if (length && end + length + 7 > bytes.length) break;
          if (length && frameSize(end + length, parse)) {
            if (!frames) keepFrames = parse === mp3FrameSize ? (length < 192 ? 7 : 4) : 3;
            end += length;
            frames++;
            if (frames === packetFrames - keepFrames) keepFrom = end;
            if (frames < packetFrames) continue;
            try {
              const prefix = historyParser === parse ? historyFrames : 0;
              const prefixBytes = prefix ? history.length : 0;
              const packet = new Uint8Array(prefixBytes + end - start);
              if (prefix) packet.set(history);
              packet.set(bytes.subarray(start, end), prefixBytes);
              history = bytes.slice(keepFrom, end);
              historyFrames = keepFrames;
              historyParser = parse;
              const pcm = await context.decodeAudioData(packet.buffer);
              if (controller.signal.aborted) return;
              watchForStall();
              // One valid packet before another disconnect must not reset the backoff.
              if (++decoded === 32) onStable();
              failures = 0;
              const left = pcm.getChannelData(0);
              // Some MP3 decoders pad the last half-frame with zeros. Read the
              // last frame with the next block instead. AAC decoders can trim
              // priming samples, so use the ADTS rate for its actual duration.
              const mp3 = parse === mp3FrameSize;
              const frameSamples = mp3 ? left.length / (packetFrames + prefix)
                : 1024 * context.sampleRate / adtsRates[bytes[start + 2] >> 2 & 15];
              const until = mp3 ? left.length - Math.round(frameSamples) : left.length;
              const skip = prefix ? Math.max(0, until - Math.round(frameSamples * packetFrames)) : 0;
              sample(left.subarray(skip, until), pcm.numberOfChannels > 1 ? pcm.getChannelData(1).subarray(skip, until) : undefined);
              // Some relays send several seconds in a burst. Bound the sample queue.
              if (bands.length > 38) bands.splice(0, bands.length - 38);
            } catch {
              if (controller.signal.aborted) return;
              historyFrames = 0;
              if (++failures >= 3) return decoded > 0;
            }
          } else {
            historyFrames = 0;
            if (!frames) end++;
          }
          start = end;
          frames = 0;
        }
        tail = bytes.slice(start);
      }
    } finally {
      void reader.cancel().catch(() => {});
    }
  };
  watchForStall();
  void read().then(transient => transient ? retry() : stop(), retry);
  return stop;
}
`;
