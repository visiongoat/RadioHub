// Older player builds and the microphone may only provide the three bands.
export type FluidBands = [bass: number, mid: number, treble: number, level?: number, brightness?: number];
export type FluidAudioListener = (bands: FluidBands, source: 'stream' | 'microphone') => void;

export function hasPlayerFluidMicrophone() {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

export async function startPlayerFluidMicrophone(update: FluidAudioListener, onEnd: () => void, signal: AbortSignal) {
  if (!hasPlayerFluidMicrophone() || signal.aborted) throw new Error('unavailable');
  const microphoneContext = new AudioContext();
  const resumed = microphoneContext.resume().catch(() => {});
  let stream: MediaStream | undefined;
  let timer: number | undefined;
  const stop = () => {
    signal.removeEventListener('abort', stop);
    window.clearInterval(timer);
    stream?.getTracks().forEach(track => track.stop());
    if (microphoneContext.state !== 'closed') void microphoneContext.close().catch(() => {});
  };
  signal.addEventListener('abort', stop, { once: true });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1,
    } });
    if (signal.aborted) {
      stop();
      return;
    }
    await resumed;
    if (signal.aborted) return;
    const source = microphoneContext.createMediaStreamSource(stream);
    const analyser = microphoneContext.createAnalyser();
    analyser.fftSize = 1024;
    analyser.minDecibels = -66;
    analyser.maxDecibels = 0;
    analyser.smoothingTimeConstant = .28;
    source.connect(analyser);
    const sample = createFluidBandSampler(microphoneContext, analyser, -14);
    timer = window.setInterval(() => update(sample(), 'microphone'), 32);
    stream.getAudioTracks().forEach(track => track.addEventListener('ended', onEnd, { once: true }));
  } catch (error) {
    stop();
    throw error;
  }
}

function createFluidBandSampler(ctx: AudioContext, analyser: AnalyserNode, referenceDb: number) {
  const spectrum = new Uint8Array(analyser.frequencyBinCount);
  const waveform = new Float32Array(analyser.fftSize);
  const hzPerBin = ctx.sampleRate / analyser.fftSize;
  // Keep the original quiet-band response, with headroom above the old FFT ceiling.
  const dbScale = (analyser.maxDecibels - analyser.minDecibels) / (referenceDb - analyser.minDecibels);
  const slopeScale = ctx.sampleRate / (200 * Math.PI);
  const ranges = [[40, 200], [220, 2900], [3000, 10000]].map(([low, high]) =>
    [Math.max(1, Math.round(low / hzPerBin)), Math.min(spectrum.length, Math.ceil(high / hzPerBin))]);
  return () => {
    analyser.getByteFrequencyData(spectrum);
    analyser.getFloatTimeDomainData(waveform);
    let power = 0;
    let peak = 0;
    let slope = 0;
    let previous = waveform[0];
    for (const sample of waveform) {
      power += sample * sample;
      slope += (sample - previous) ** 2;
      previous = sample;
      peak = Math.max(peak, Math.abs(sample));
    }
    const rms = Math.sqrt(power / waveform.length);
    const level = Math.max(0, Math.min(1, (20 * Math.log10(Math.max(rms, peak * .25, 1e-5)) + 48) / 42));
    const bands = ranges.map(([first, end], band) => {
      let sum = 0;
      let peak = 0;
      for (let index = first; index < end; index++) {
        const magnitude = spectrum[index] / 255;
        sum += magnitude * magnitude;
        peak = Math.max(peak, magnitude);
      }
      const energy = band === 0 ? peak : Math.sqrt(sum / Math.max(1, end - first));
      const x = Math.max(0, (energy * dbScale - .035) * [1.04, 1.23, 1.35][band]);
      return x <= .65 ? x : 1 - .35 * Math.exp((.65 - x) / .35);
    });
    const brightness = power > 0 ? Math.min(1, Math.log2(1 + slopeScale * Math.sqrt(slope / power)) / 7) : 0;
    return [bands[0], bands[1], bands[2], level, brightness] as FluidBands;
  };
}

// Never take ownership of the global media element. A MediaElementSource
// could silence the next station when the player switches to a non-CORS URL.
type Capturable = HTMLAudioElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

export function captureBands(audio: Capturable, update: FluidAudioListener, fallback: () => void) {
  let capture: MediaStream | undefined;
  let context: AudioContext | undefined;
  let timer: number | undefined;
  function stop() {
    window.clearInterval(timer);
    capture?.getTracks().forEach(track => track.stop());
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  }
  try {
    capture = (audio.captureStream ?? audio.mozCaptureStream)?.call(audio);
    const track = capture?.getAudioTracks()[0];
    if (!capture || !track || track.muted) { stop(); return; }
    context = new AudioContext();
    const source = context.createMediaStreamSource(capture);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.minDecibels = -72;
    analyser.maxDecibels = 0;
    analyser.smoothingTimeConstant = .22;
    source.connect(analyser);
    const sample = createFluidBandSampler(context, analyser, -15);
    const onEnd = () => { stop(); fallback(); };
    track.addEventListener('ended', onEnd, { once: true });
    timer = window.setInterval(() => update(sample(), 'stream'), 32);
    return () => { track.removeEventListener('ended', onEnd); stop(); };
  } catch {
    stop();
    return;
  }
}
