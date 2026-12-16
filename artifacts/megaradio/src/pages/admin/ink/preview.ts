import { createInkMotion } from "./motion";
import { createPavelMotion } from "./pavel-motion";
import { createPavelFluid } from "./pavel-renderer";
import { createPreviewTrack } from "./preview-track";
import { createInkRenderer } from "./renderer";

let sample: ReturnType<typeof createPreviewTrack> | undefined;

export type Illusion = "ink" | "colour";

function createScene(canvas: HTMLCanvasElement, mode: Illusion, selected: number) {
  if (mode === "colour") {
    const fluid = createPavelFluid(canvas);
    let motion = createPavelMotion(fluid, selected);
    let pending = 0;
    return {
      select(id: number) {
        fluid.reset();
        motion = createPavelMotion(fluid, id);
        pending = 0;
      },
      excite: (now: number, bands: readonly number[]) => motion.excite(now, bands),
      draw(delta: number, bands: readonly number[]) {
        // Keep listening to every analysis window between GPU frames, as on mobile.
        pending += delta;
        if (pending < 1 / 42) return false;
        motion.step(Math.min(pending, 0.07), bands);
        pending = 0;
        fluid.render();
        return true;
      },
      dispose: fluid.dispose,
    };
  }

  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw Error("WebGL is unavailable");
  let motion = createInkMotion(selected);
  const renderer = createInkRenderer(gl, motion.capacity);
  return {
    select(id: number) {
      motion = createInkMotion(id);
    },
    excite: (now: number, bands: readonly number[]) => motion.excite(now, bands),
    draw(delta: number, bands: readonly number[]) {
      renderer.render(motion.step(delta, bands));
      return true;
    },
    dispose: renderer.dispose,
  };
}

// A canvas cannot switch between WebGL 1 and 2. Keep a dedicated surface for
// each tab, but only run the selected scene, with one shared audio clock.
export function createInkPreview(
  surfaces: Record<Illusion, HTMLCanvasElement>,
  initialFigure: number,
  onUnavailable: (unavailable: boolean) => void,
  onAudioError: () => void,
) {
  let selected = initialFigure;
  let mode: Illusion = "ink";
  let canvas = surfaces[mode];
  let scene: ReturnType<typeof createScene> | undefined;
  let playing = false;
  let disposed = false;
  let frameId = 0;
  let lastTime = 0;
  let position = 0;
  let elapsed = 0;
  let previousBands: readonly number[] | undefined;
  let audio: { context: AudioContext; source: AudioBufferSourceNode; gain: GainNode; start: number } | undefined;

  function closeAudio() {
    if (!audio) return;
    const { source, gain, context } = audio;
    audio = undefined;
    source.stop();
    source.disconnect();
    gain.disconnect();
    void context.close().catch(() => {});
  }

  function audioError(context: AudioContext) {
    if (disposed || context !== audio?.context) return;
    closeAudio();
    onAudioError();
  }

  function setSound(enabled: boolean) {
    if (!audio && enabled) {
      // Called directly from a click, never on page load or figure selection.
      let context: AudioContext | undefined;
      try {
        const track = (sample ??= createPreviewTrack());
        context = new AudioContext();
        const buffer = context.createBuffer(1, track.pcm.length, track.sampleRate);
        buffer.copyToChannel(track.pcm, 0);
        const gain = context.createGain();
        gain.gain.value = 0;
        gain.connect(context.destination);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain);
        const start = context.currentTime - position;
        source.start(0, position);
        audio = { context, source, gain, start };
        syncPlayback();
      } catch {
        if (context) void context.close().catch(() => {});
        onAudioError();
        return;
      }
    }
    if (audio) audio.gain.gain.setTargetAtTime(enabled ? 0.5 : 0, audio.context.currentTime, 0.008);
  }

  function draw(now: number) {
    if (!scene) return;
    try {
      const track = (sample ??= createPreviewTrack());
      const delta = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
      lastTime = now;
      elapsed += delta;
      // The audio clock runs even while muted. Pausing suspends both clocks.
      position = audio ? (audio.context.currentTime - audio.start) % track.duration : (position + delta) % track.duration;
      const bands = track.bandsAt(position);
      if (bands !== previousBands) {
        scene.excite(1000 + elapsed * 1000, bands);
        previousBands = bands;
      }
      if (scene.draw(delta, bands)) canvas.style.visibility = "visible";
      frameId = requestAnimationFrame(draw);
    } catch {
      unavailable();
    }
  }

  function syncPlayback() {
    const active = playing && !document.hidden && !!scene;
    cancelAnimationFrame(frameId);
    lastTime = 0;
    if (active) frameId = requestAnimationFrame(draw);
    if (audio) {
      const { context } = audio;
      void (active ? context.resume() : context.suspend()).catch(() => audioError(context));
    }
  }

  function unavailable(event?: Event) {
    event?.preventDefault();
    scene?.dispose();
    scene = undefined;
    canvas.style.visibility = "hidden";
    syncPlayback();
    onUnavailable(true);
  }

  function init() {
    try {
      previousBands = undefined;
      elapsed = 0;
      canvas.style.visibility = "hidden";
      scene = createScene(canvas, mode, selected);
      onUnavailable(false);
      syncPlayback();
    } catch {
      unavailable();
    }
  }

  function attach() {
    canvas.addEventListener("webglcontextlost", unavailable);
    canvas.addEventListener("webglcontextrestored", init);
    init();
  }

  function detach() {
    canvas.removeEventListener("webglcontextlost", unavailable);
    canvas.removeEventListener("webglcontextrestored", init);
    scene?.dispose();
    scene = undefined;
    canvas.style.visibility = "hidden";
  }

  document.addEventListener("visibilitychange", syncPlayback);
  attach();
  return {
    setSound,
    setPlaying(value: boolean) {
      playing = value;
      syncPlayback();
    },
    setMode(next: Illusion) {
      if (next === mode) return;
      detach();
      mode = next;
      canvas = surfaces[mode];
      attach();
    },
    select(figure: number) {
      if (selected === figure) return;
      selected = figure;
      previousBands = undefined;
      elapsed = 0;
      canvas.style.visibility = "hidden";
      scene?.select(figure);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      document.removeEventListener("visibilitychange", syncPlayback);
      detach();
      closeAudio();
    },
  };
}
