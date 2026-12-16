import { describe, expect, it } from "vitest";
import { createPreviewTrack } from "../src/pages/admin/ink/preview-track";

describe("ink gallery preview track", () => {
  const { sampleRate, pcm, duration, bandsAt } = createPreviewTrack();

  it("keeps the original intro, percussion and final bar with a short silent tail", () => {
    expect(sampleRate).toBe(48_000);
    expect(pcm.length).toBe(duration * sampleRate);
    expect(pcm.every((value) => Math.abs(value) <= 1)).toBe(true);
    // Sample points from the original preview mix, including the seeded hi-hat.
    expect(pcm[0.23 * sampleRate]).toBeCloseTo(0.202119, 5);
    expect(pcm[3.25 * sampleRate]).toBeCloseTo(0.010256, 5);
    expect(pcm[11.02 * sampleRate]).toBeCloseTo(0.303609, 5);
    expect(pcm[12.95 * sampleRate]).toBeCloseTo(-0.000087, 5);
    expect(duration - 13).toBeGreaterThanOrEqual(0.6);
    expect(duration - 13).toBeLessThanOrEqual(1);
    expect(pcm.subarray(13 * sampleRate).every((value) => value === 0)).toBe(true);
    expect(bandsAt(duration - 0.01)).toEqual([0, 0, 0, 0, 0]);
  });

  it("returns bass, mid, treble, level and brightness in the gallery sampler's order", () => {
    const kick = bandsAt(3.01);
    const snare = bandsAt(10.5);
    expect(kick.map((value) => Number(value.toFixed(4)))).toEqual([0.848, 0.7266, 0.1401, 0.8976, 0.2034]);
    expect(snare.map((value) => Number(value.toFixed(4)))).toEqual([0.3501, 0.565, 0.561, 0.786, 0.8355]);
  });

  it("reuses each 32 ms window through seeks and loops, including exact boundaries", () => {
    const windowCount = Math.round(duration / 0.032);
    expect(duration).toBeCloseTo(windowCount * 0.032, 10);
    for (let i = 0; i < windowCount; i++) {
      const start = i * 0.032;
      const bands = bandsAt(start);
      expect(bands.every((value) => value >= 0 && value <= 1)).toBe(true);
      expect(bandsAt(start + 0.032 - 1 / sampleRate)).toBe(bands);
      expect(bandsAt(start + 0.032)).not.toBe(bands);
      expect(bandsAt(start + 3 * duration)).toBe(bands);
      expect(bandsAt(start - duration)).toBe(bands);
    }
    expect(bandsAt(duration)).toBe(bandsAt(0));
    expect(bandsAt(Number.NaN)).toBe(bandsAt(0));
  });
});
