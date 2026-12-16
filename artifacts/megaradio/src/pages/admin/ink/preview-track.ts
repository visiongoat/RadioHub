const SAMPLE_RATE = 48_000;
const WINDOW_SECONDS = 0.032;
const WINDOW_SIZE = Math.round(SAMPLE_RATE * WINDOW_SECONDS);
const FADE_END = 13;
// Keep the loop boundary on a complete analysis window, including the quiet tail.
const WINDOW_COUNT = Math.round((FADE_END + 0.82) / WINDOW_SECONDS);

type Bands = readonly [bass: number, mid: number, treble: number, level: number, brightness: number];

function sine(cycles: number) {
  return Math.sin(2 * Math.PI * cycles);
}

function frequency(midi: number) {
  return 440 * 2 ** ((midi - 69) / 12);
}

function synth() {
  const pcm = new Float32Array(WINDOW_COUNT * WINDOW_SIZE);
  let seed = 193;
  let lowNoise = 0;

  function highNoise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = seed / 2147483648 - 1;
    lowNoise += 0.55 * (value - lowNoise);
    return value - lowNoise;
  }

  function play(start: number, length: number, voice: (time: number) => number) {
    const offset = Math.round(start * SAMPLE_RATE);
    const samples = Math.round(length * SAMPLE_RATE);
    for (let i = 0; i < samples; i++) {
      const t = i / SAMPLE_RATE;
      pcm[offset + i] += voice(t) * Math.min(1, t / 0.002, (length - t) / 0.03);
    }
  }

  function pad(time: number, root: number, intervals: number[], hold: number) {
    const fade = 0.23;
    const end = hold + fade;
    for (const interval of intervals) {
      const f = frequency(root + interval);
      play(
        time,
        end,
        (t) => 0.047 * Math.min(1, t / fade, (end - t) / fade) * (sine(f * t) + 0.47 * sine(f * 1.0048 * t) + 0.15 * sine(2 * f * t)),
      );
    }
  }

  function bell(time: number, midi: number, power: number) {
    const f = frequency(midi);
    play(
      time,
      1.8,
      (t) =>
        power *
        (1 - Math.exp(-t * 95)) *
        Math.exp(-t * 3.1) *
        (sine(f * t) + 0.4 * sine(f * 2.003 * t) * Math.exp(-t * 2.3) + 0.19 * sine(f * 3.98 * t) * Math.exp(-t * 4)),
    );
  }

  function kick(time: number, power: number) {
    play(time, 0.4, (t) => power * (sine(56 * t + 1.91 * (1 - Math.exp(-39 * t))) + 0.08 * sine(112 * t)) * Math.exp(-t * 10.4));
  }

  function bass(time: number, midi: number, power: number, length = 0.43) {
    const f = frequency(midi);
    play(
      time,
      length,
      (t) => power * (1 - Math.exp(-t * 110)) * Math.exp(-t * 3.3) * (sine(f * t) + 0.31 * sine(2 * f * t) + 0.08 * sine(3 * f * t)),
    );
  }

  function hat(time: number, power: number, decay = 29) {
    play(time, 0.24, (t) => power * highNoise() * Math.exp(-t * decay));
  }

  function snare(time: number, power: number) {
    play(time, 0.2, (t) => power * (0.86 * highNoise() + 0.52 * sine(183 * t + 0.46 * (1 - Math.exp(-50 * t)))) * Math.exp(-t * 17));
  }

  pad(0, 41, [0, 12, 19, 24, 28], 1.5);
  pad(1.5, 40, [0, 12, 19, 24, 27], 1.5);
  const intro = [
    [0.23, 69],
    [0.85, 72],
    [1.4, 76],
    [1.89, 71],
    [2.28, 67],
    [2.75, 64],
  ];
  for (const [time, midi] of intro) bell(time, midi, 0.076);

  const offsets = [0, 0.375, 0.75, 1.25, 1.625];
  const bars = [
    { root: 38, third: 27, accent: 0.51, melody: [69, 65, 72, 76, 64] },
    { root: 34, third: 28, accent: 0.64, melody: [65, 74, 69, 72, 64] },
    { root: 41, third: 28, accent: 0.59, melody: [69, 72, 77, 79, 76] },
    { root: 36, third: 28, accent: 0.79, melody: [67, 71, 74, 79, 72] },
    { root: 38, third: 27, accent: 0.69, melody: [69, 65, 64] },
  ];
  bars.forEach(({ root, third, accent, melody }, bar) => {
    const start = 3 + bar * 2;
    const finalBar = bar === bars.length - 1;
    pad(start, root, [12, 19, 24, third], finalBar ? 1.32 : 2);
    melody.forEach((midi, i) => bell(start + offsets[i], midi, i === 2 ? 0.18 : 0.13));
    kick(start, accent);
    bass(start, root, 0.24, 0.63);
    if (finalBar) return;

    kick(start + (bar % 2 ? 0.875 : 1), 0.31 + 0.075 * bar);
    bass(start + 0.75, root + 7, 0.17);
    bass(start + 1.25, root + 12, 0.13);
    snare(start + 0.5, bar % 2 ? 0.32 : 0.25);
    snare(start + 1.5, bar === 3 ? 0.46 : 0.28);
    hat(start + 0.25, 0.13);
    hat(start + 0.75, 0.12);
    hat(start + 1.25, 0.25, 17);
    hat(start + 1.75, 0.1);
    if (bar % 2) {
      hat(start + 1.625, 0.13);
      hat(start + 1.875, 0.17);
    }
  });

  for (let i = 0; i < pcm.length; i++) {
    const fade = Math.max(0, Math.min(1, (FADE_END - i / SAMPLE_RATE) * 1.58));
    pcm[i] = Math.tanh(pcm[i] * 1.12) * 0.88 * fade;
  }
  return pcm;
}

function band(value: number) {
  return value <= 0.65 ? value : 1 - 0.35 * Math.exp((0.65 - value) / 0.35);
}

// Analyse the same mono samples used for playback. Filter state spans windows.
function sampleBands(pcm: Float32Array) {
  const lowPass = 1 - Math.exp((-2 * Math.PI * 155) / SAMPLE_RATE);
  const midPass = 1 - Math.exp((-2 * Math.PI * 2400) / SAMPLE_RATE);
  const scale = 1 / WINDOW_SIZE;
  const windows: Bands[] = [];
  let low = 0,
    middle = 0,
    previous = 0;
  for (let start = 0; start < pcm.length; start += WINDOW_SIZE) {
    let bass = 0,
      mid = 0,
      treble = 0,
      power = 0,
      peak = 0,
      slope = 0;
    for (let i = start; i < start + WINDOW_SIZE; i++) {
      const sample = pcm[i];
      low += lowPass * (sample - low);
      middle += midPass * (sample - middle);
      bass += low * low;
      mid += (middle - low) ** 2;
      treble += (sample - middle) ** 2;
      power += sample * sample;
      peak = Math.max(peak, Math.abs(sample));
      slope += (sample - previous) ** 2;
      previous = sample;
    }
    const rms = Math.sqrt(power * scale);
    const db = 20 * Math.log10(Math.max(rms, peak * 0.25, 1e-5));
    const level = Math.max(0, Math.min(1, (db + 48) / 42));
    const brightness = power > 0 ? Math.min(1, Math.log2(1 + (SAMPLE_RATE / (200 * Math.PI)) * Math.sqrt(slope / power)) / 7) : 0;
    windows.push([
      band(Math.sqrt(bass * scale) * 3.8),
      band(Math.sqrt(mid * scale) * 4.7),
      band(Math.sqrt(treble * scale) * 8),
      level,
      brightness,
    ]);
  }
  return windows;
}

export function createPreviewTrack() {
  const pcm = synth();
  const windows = sampleBands(pcm);
  const duration = pcm.length / SAMPLE_RATE;

  function bandsAt(seconds: number): Bands {
    if (!Number.isFinite(seconds)) return windows[0];
    const position = (seconds % duration) / WINDOW_SECONDS;
    // Compensate for round-off at exact boundaries after a loop.
    const index = Math.floor(position + 1e-10);
    return windows[(index + windows.length) % windows.length];
  }

  return { sampleRate: SAMPLE_RATE, pcm, duration, bandsAt };
}
