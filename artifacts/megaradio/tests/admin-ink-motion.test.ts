import { describe, expect, it } from "vitest";
import { figures } from "../src/pages/admin/ink/catalog";
import { drawInkForm, inkStrokeCapacity } from "../src/pages/admin/ink/forms";
import { createInkMotion } from "../src/pages/admin/ink/motion";
import { createPavelMotion } from "../src/pages/admin/ink/pavel-motion";
import { createPreviewTrack } from "../src/pages/admin/ink/preview-track";

describe("ink gallery motion", () => {
  const { bandsAt, duration } = createPreviewTrack();
  const selections = figures.map((figure) => figure.id);

  it.each(selections)("draws selection %i on the preview track", (selected) => {
    const motion = createInkMotion(selected);
    const visible = new Set<number>();
    let peak = 0;
    let finite = true;
    for (let ms = 0; ms < duration * 1000; ms += 32) {
      const bands = bandsAt(ms / 1000);
      motion.excite(ms, bands);
      const { form, positions } = motion.step(0.032, bands);
      finite &&= positions.every(Number.isFinite);
      if (form.amount <= 0.06) continue;

      let count = 0;
      drawInkForm(form, (...sample) => {
        count++;
        finite &&= sample.every(Number.isFinite);
      });
      if (form.amount >= 0.95 && count > 0) visible.add(form.kind);
      peak = Math.max(peak, count);
    }
    expect(visible).toEqual(new Set([selected]));
    expect(finite).toBe(true);
    expect(peak).toBeLessThan(inkStrokeCapacity);
  });

  it.each(selections)("re-forms colour selection %i after releasing it to the beat", (selected) => {
    const visible = new Set<number>();
    let released = false;
    let returned = false;
    let peak = 0;
    let finite = true;
    const motion = createPavelMotion(
      {
        step() {},
        splat(x, y, dx, dy, colour, radius) {
          finite &&= [x, y, dx, dy, ...colour, radius].every(Number.isFinite);
        },
        paint(form, hue) {
          let count = 0;
          finite &&= Number.isFinite(hue);
          drawInkForm(form, (...sample) => {
            count++;
            finite &&= sample.every(Number.isFinite);
          });
          peak = Math.max(peak, count);
          if (form.tear > 0) released = true;
          if (form.reach >= 0.95 && !form.tear && count > 0) {
            visible.add(form.kind);
            if (released) returned = true;
          }
        },
      },
      selected,
    );
    for (let ms = 0; ms < duration * 1000; ms += 32) {
      const bands = bandsAt(ms / 1000);
      motion.excite(1000 + ms, bands);
      motion.step(0.032, bands);
    }
    expect(visible).toEqual(new Set([selected]));
    expect(returned).toBe(true);
    expect(finite).toBe(true);
    expect(peak).toBeLessThan(inkStrokeCapacity);
  });
});
