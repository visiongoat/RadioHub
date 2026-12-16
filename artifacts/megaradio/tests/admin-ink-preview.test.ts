import { afterEach, describe, expect, it, vi } from "vitest";
import { createInkPreview } from "../src/pages/admin/ink/preview";

const renderer = vi.hoisted(() => ({ render: vi.fn(), dispose: vi.fn() }));
vi.mock("../src/pages/admin/ink/renderer", () => ({ createInkRenderer: () => renderer }));

const fluid = vi.hoisted(() => ({
  step: vi.fn(),
  render: vi.fn(),
  splat: vi.fn(),
  paint: vi.fn(),
  reset: vi.fn(),
  dispose: vi.fn(),
}));
vi.mock("../src/pages/admin/ink/pavel-renderer", () => ({ createPavelFluid: () => fluid }));

function setup() {
  const canvas = document.createElement("canvas");
  const colour = document.createElement("canvas");
  vi.spyOn(canvas, "getContext").mockReturnValue({} as WebGLRenderingContext);
  const callbacks = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    callbacks.set(++id, fn);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (index: number) => callbacks.delete(index));
  const volume = vi.fn();
  const source = { start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), loop: false };
  const ctx = {
    currentTime: 0,
    createBuffer: () => ({ copyToChannel: vi.fn() }),
    createBufferSource: () => source,
    createGain: () => ({ gain: { setTargetAtTime: volume }, connect: vi.fn(), disconnect: vi.fn() }),
    resume: vi.fn(async () => {}),
    suspend: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
  vi.stubGlobal(
    "AudioContext",
    vi.fn(function () {
      return ctx;
    }),
  );
  const status = vi.fn();
  const audioError = vi.fn();
  const preview = createInkPreview({ ink: canvas, colour }, 65, status, audioError);
  let now = 1000;
  const tick = () => {
    const callback = callbacks.get(id)!;
    callbacks.delete(id);
    callback(now);
    now += 32;
  };
  return { canvas, colour, preview, status, audioError, ctx, source, volume, callbacks, tick };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("admin ink preview lifecycle", () => {
  it("uses one loop, suspends in the background and stops sound on exit", () => {
    const { preview, ctx, callbacks, source, volume, tick } = setup();
    preview.setPlaying(true);
    tick();
    expect(renderer.render).toHaveBeenCalledOnce();
    expect(AudioContext).not.toHaveBeenCalled();
    preview.setSound(true);
    expect(source.loop).toBe(true);
    expect(source.start).toHaveBeenCalledWith(0, 1 / 60);
    expect(volume).toHaveBeenCalledWith(0.5, 0, 0.008);
    preview.select(2);
    preview.setSound(false);
    expect(volume).toHaveBeenLastCalledWith(0, 0, 0.008);
    expect(callbacks.size).toBe(1);
    preview.setPlaying(false);
    expect(callbacks.size).toBe(0);
    expect(ctx.suspend).toHaveBeenCalledOnce();
    preview.setPlaying(true);
    preview.setSound(true);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(ctx.suspend).toHaveBeenCalledTimes(2);
    expect(callbacks.size).toBe(0);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(callbacks.size).toBe(1);
    expect(source.start).toHaveBeenCalledOnce();
    preview.dispose();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(callbacks.size).toBe(0);
    expect(renderer.dispose).toHaveBeenCalledOnce();
    expect(source.stop).toHaveBeenCalledOnce();
    expect(ctx.close).toHaveBeenCalledOnce();
  });

  it("shows a still on context loss and recovers without duplicating playback", () => {
    const { canvas, preview, status, callbacks } = setup();
    preview.setPlaying(true);
    canvas.dispatchEvent(new Event("webglcontextlost"));
    expect(status).toHaveBeenLastCalledWith(true);
    expect(callbacks.size).toBe(0);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(status).toHaveBeenLastCalledWith(false);
    expect(callbacks.size).toBe(1);
    preview.dispose();
  });

  it("plays the same track across modes and only renders the active selection", () => {
    const { preview, canvas, colour, ctx, callbacks, tick, source } = setup();
    preview.setPlaying(true);
    preview.setSound(true);
    tick();
    preview.setMode("colour");
    expect(renderer.dispose).toHaveBeenCalledOnce();
    expect(canvas.style.visibility).toBe("hidden");
    expect(callbacks.size).toBe(1);
    ctx.currentTime = 3;
    tick();
    tick();
    expect(fluid.paint).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 65 }), expect.any(Number), expect.any(Number));
    expect(colour.style.visibility).toBe("visible");
    expect(renderer.render).toHaveBeenCalledOnce();
    preview.select(10);
    expect(fluid.reset).toHaveBeenCalledOnce();
    tick();
    tick();
    expect(fluid.paint).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 10 }), expect.any(Number), expect.any(Number));
    preview.setPlaying(false);
    preview.setMode("ink");
    expect(fluid.dispose).toHaveBeenCalledOnce();
    expect(callbacks.size).toBe(0);
    preview.setPlaying(true);
    tick();
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(AudioContext).toHaveBeenCalledOnce();
    expect(source.start).toHaveBeenCalledOnce();
    expect(source.stop).not.toHaveBeenCalled();
    preview.dispose();
    expect(callbacks.size).toBe(0);
    expect(source.stop).toHaveBeenCalledOnce();
  });

  it("keeps the first mode available if the colour context is lost", () => {
    const { preview, status, canvas, colour, callbacks, tick } = setup();
    preview.setPlaying(true);
    preview.setMode("colour");
    canvas.dispatchEvent(new Event("webglcontextlost"));
    expect(callbacks.size).toBe(1);
    colour.dispatchEvent(new Event("webglcontextlost"));
    expect(status).toHaveBeenLastCalledWith(true);
    expect(callbacks.size).toBe(0);
    preview.setMode("ink");
    colour.dispatchEvent(new Event("webglcontextrestored"));
    expect(status).toHaveBeenLastCalledWith(false);
    expect(callbacks.size).toBe(1);
    tick();
    expect(renderer.render).toHaveBeenCalledOnce();
    preview.dispose();
  });

  it("keeps animating if the browser blocks audio", async () => {
    const { preview, ctx, callbacks, audioError } = setup();
    ctx.resume.mockRejectedValueOnce(new Error("Blocked"));
    preview.setPlaying(true);
    preview.setSound(true);
    await Promise.resolve();
    expect(audioError).toHaveBeenCalledOnce();
    expect(ctx.close).toHaveBeenCalledOnce();
    expect(callbacks.size).toBe(1);
    preview.dispose();
  });
});
