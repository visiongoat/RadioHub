import { createInkEnvelope, ease, limit, type InkFrame } from "./motion";
import type { createPavelFluid } from "./pavel-renderer";

type Engine = Pick<ReturnType<typeof createPavelFluid>, "step" | "paint" | "splat">;
type Pulse = { power: number; low: number; high: number; bend: number };
type Stroke = Omit<Pulse, "bend"> & {
  x: number;
  y: number;
  at: number;
  hue: number;
  tip: number;
  opposite: number;
};

// Keep the Mega note pink. A golden-angle step separates neighbouring tiles.
export function figureHue(id: number) {
  return id === 65 ? 0.815 : (0.5 + (id - 1) * 0.38196601125) % 1;
}

function pigment(hue: number, strength: number) {
  const h = (((hue % 1) + 1) % 1) * 6;
  return [0, 4, 2].map((channel) => {
    const k = (h + channel) % 6;
    return strength * (1 - 0.994 * Math.max(0, Math.min(k, 4 - k, 1)));
  });
}

const threshold = 0.025;
const settleSeconds = 1.8;

export function createPavelMotion(engine: Engine, selected: number) {
  const envelope = createInkEnvelope();
  let lastPulse = -Infinity,
    meanEdge = 0,
    lastEdge = 0;
  let pending: Pulse | undefined;

  // Audio and rendering have separate clocks. Keep an impact until the next
  // frame, including when two 32 ms measurements arrive between paints.
  function excite(now: number, bands: readonly number[]) {
    const sample = envelope(now, bands);
    if (!sample.continuous) {
      meanEdge = 0;
      lastPulse = -Infinity;
      pending = undefined;
      return;
    }
    const [bass, mid, treble, level] = bands;
    const { lowRise, midRise, highRise, levelDelta, interval, floor, melody } = sample;
    const edge = Math.hypot(lowRise, midRise, highRise, Math.max(0, levelDelta));
    meanEdge += (Math.min(edge, 0.65) - meanEdge) * (1 - Math.exp(-interval * 3));
    const tonal = sample.measured || (mid > treble && mid > bass && meanEdge < 0.01);
    const change = tonal && edge < 0.035 && levelDelta >= -0.012 && melody > 0.24 + 0.22 * ease(0.04, 0.12, floor);
    const recovered = now - lastPulse >= 92 || (now - lastPulse >= 60 && edge > Math.max(0.11, lastEdge * 1.6));
    if (level <= threshold || !recovered || (edge <= Math.max(0.017, meanEdge * 2.1) && !change)) return;

    lastPulse = now;
    lastEdge = edge;
    const relative = sample.rise / (0.052 + floor);
    const snap = 8 * Math.sqrt(lowRise * highRise) * ease(0.45, 0.75, sample.colour);
    pending = {
      power: limit(0.095 + Math.max(edge * 1.3, lowRise * 2, snap, change ? 0.5 * melody : 0, 0.59 * relative), 0, 1),
      low: ease(0.03, 0.38, sample.bassHit + sample.levelHit * 0.23),
      high: Math.max(ease(0.021, 0.34, sample.highHit + 0.21 * sample.midHit), melody),
      bend: sample.contour,
    };
  }

  const hero = figureHue(selected);
  let phase = 0.66,
    hue = hero - 0.32,
    angle = 0.62,
    direction = 1;
  let tail = settleSeconds,
    rest = 0,
    seeded = false;
  let stroke: Stroke | null = null;
  let beatGap = 2,
    interval = 0.5,
    pace = 0,
    tone = 0,
    quiet = 0;
  let first = true,
    opening = 0.62,
    age = 0,
    releaseAt = 5.25;
  const form: InkFrame["form"] = {
    kind: selected,
    amount: 0,
    reach: 0,
    tear: 0,
    phase: 0,
    beat: 0,
    echo: 0,
    bright: 0,
    strike: 0,
    flow: 0,
    x: 0,
    y: 0,
    angle: 0,
    facing: 1,
    variation: 0,
    tips: new Float32Array(48),
    tipCount: 0,
  };

  // Use the last painted tips, so a beat can unwind a wing or a fin
  // into the current. Keep the original arc where there is no nearby tip.
  function nearestTip(x: number, y: number) {
    let best = 0.16,
      index = -1;
    for (let i = 0; i < form.tipCount; i += 2) {
      const along = x * (form.tips[i] - form.x) + y * (form.tips[i + 1] - form.y);
      if (along > best) {
        best = along;
        index = i;
      }
    }
    return index;
  }

  function step(dt: number, bands: readonly number[]) {
    const [bass, mid, treble, level] = bands;
    if (!seeded) {
      engine.splat(0.31, 0.54, 600, 325, pigment(hue - 0.05, 0.85), 0.0038);
      engine.splat(0.7, 0.44, -620, -370, pigment(hue + 0.29, 0.89), 0.0045);
      engine.splat(0.58, 0.69, -400, 280, pigment(hue + 0.11, 0.57), 0.0025);
      seeded = true;
    }

    const audible = level > threshold;
    const attack = audible ? pending : undefined;
    const power = attack?.power ?? 0;
    pending = undefined;
    beatGap += dt;
    form.strike = Math.max(power, form.strike * Math.exp(-dt * 7.8));
    form.beat += (form.strike - form.beat) * (1 - Math.exp(-dt * 29));
    form.echo += (form.beat - form.echo) * (1 - Math.exp(-dt * 5));
    if (audible) {
      quiet = 0;
      rest += dt;
      phase += dt * (0.29 + 0.83 * mid + 0.44 * level);
      hue += direction * dt * (0.029 + 0.042 * mid + 0.028 * treble);
      tone += ((mid - bass + 0.5 * treble) / (0.06 + bass + mid + treble) - tone) * (1 - Math.exp(-dt * 3));
      tail = settleSeconds;
      if (attack) {
        const { low, high, bend } = attack;
        if (beatGap > 0.18 && beatGap < 1.35) {
          const matched = Math.abs(beatGap - interval) < interval * 0.21;
          pace += ((matched ? 1 : 0) - pace) * 0.32;
          interval = matched ? interval * 0.78 + beatGap * 0.22 : beatGap;
        } else if (beatGap >= 1.35) pace = 0;
        beatGap = rest = 0;
        if (Math.abs(bend) > 0.27) direction = Math.sign(bend);
        hue += direction * (0.012 + 0.037 * high);
        angle += direction * (1.24 + low * 0.91 + high * 0.54 + 0.47 * tone);
        const x = Math.cos(angle),
          y = Math.sin(angle);
        stroke = {
          x,
          y,
          at: 0,
          power,
          hue,
          low,
          high,
          tip: form.kind ? nearestTip(x, y) : -1,
          opposite: form.kind ? nearestTip(-x, -y) : -1,
        };
      }
    } else {
      tail = Math.max(0, tail - dt);
      quiet += dt;
      rest = 0;
      stroke = null;
    }

    // The gallery opens directly on the selected brush. Let it dissolve
    // between phrases, then bring back the same silhouette on the next beat.
    if (!form.kind && audible) {
      age += dt;
      if (age >= 0.48 && (attack || age >= 0.85)) {
        form.kind = selected;
        form.reach = form.amount = form.tear = form.tipCount = age = 0;
        opening = 0.12 + power * 0.08;
        releaseAt = 4.9 + (1 - pace) * 0.75;
      }
    }
    if (form.kind) {
      age += dt;
      // The leading strokes grow outwards, never winding back between beats.
      opening = Math.min(1, opening + dt * (first ? 1.72 : 0.75) + power * 0.19);
      form.reach = first ? opening : Math.min(opening, age * 0.93 + 0.14);
      form.amount = Math.min(1, form.reach * 1.24);
      form.phase += dt * (1.5 + 0.81 * mid + 3.9 * form.beat + (pace * 1.12) / interval);
      form.bright = Math.min(1, 0.32 + 0.55 * treble + 0.38 * mid);
      form.angle = Math.sin(phase * 0.86) * 0.16 + 0.16 * (form.beat - form.echo);
      form.x = Math.sin(phase * 0.93) * 0.053;
      form.y = Math.cos(phase * 1.15) * 0.041;
      if (form.tear || (age > 1.6 && quiet > 0.24) || age > releaseAt + 0.96 || (age > releaseAt && attack)) {
        form.tear = Math.min(1, form.tear + dt / 0.36);
        if (form.tear === 1) {
          form.kind = 0;
          first = false;
          age = 0;
        }
      }
    }
    const focus = form.kind ? form.amount * (1 - form.tear) : 0;
    if (stroke) {
      // Bass moves a wide front. Bright attacks peel fine strands off
      // opposite sides. During a drawing, move the jets to its perimeter.
      const { x, y, at, power, hue, low, high } = stroke;
      const travel = 0.32 + focus * 0.025 - at * (1.63 + power) * (1 - focus * 0.8);
      // Rotate the same impulse outwards while a figure opens. Normalise
      // the direction so the hit does not go soft halfway through a turn.
      const radial = focus * 1.55 - 1;
      const tangent = direction * (0.46 + 0.25 * high);
      const speed = ((140 + 910 * power + 135 * low) * (1 - focus * 0.12) * (1 - at * 9)) / Math.hypot(radial, tangent);
      const weight = (0.43 + 0.82 * power) * (1 - at * 5) * (1 - focus * 0.57) * Math.min(1.46, dt * 32);
      const radius = (0.00145 + low * 0.0028 + power * 0.00092) * (1 - 0.44 * focus);
      const along = speed * radial;
      const across = speed * tangent;
      const sides = at === 0 || low > 0.55 ? 2 : 1;
      for (let i = 0; i < sides; i++) {
        const side = i ? -1 : 1;
        const tip = i ? stroke.opposite : stroke.tip;
        const tether = tip >= 0 && tip < form.tipCount ? focus * (0.84 - at * 4) : 0;
        let px = side * (x * travel - y * 0.065),
          py = side * (y * travel + x * 0.065);
        if (tether) {
          px += (form.tips[tip] - px) * tether;
          py += (form.tips[tip + 1] - py) * tether;
        }
        const ink = hue + (i ? 0.18 + 0.09 * high : at * direction);
        engine.splat(
          0.5 + px,
          0.5 + py,
          (x * along - y * across) * (i ? -0.82 : 1),
          (y * along + x * across) * (i ? -0.82 : 1) - (i ? 0 : 45),
          pigment(ink, weight * (i ? 0.92 : 1)),
          radius * (i ? 0.78 : 1) * (1 - 0.25 * tether),
        );
      }
      stroke.at += dt;
      if (stroke.at >= 0.092) stroke = null;
    } else if (audible && rest > 0.19 && beatGap > 0.24) {
      // Sustained sound paints a continuous arc rather than a second kick.
      const x = Math.cos(phase * 2.3),
        y = Math.sin(phase * 2.3);
      const radius = 0.28 + focus * 0.085;
      const speed = 84 + 150 * mid + 110 * treble;
      engine.splat(
        0.5 + x * radius,
        0.5 + y * radius,
        -y * speed,
        x * speed - 40,
        pigment(hue + tone * 0.13, (0.4 + level * 0.56) * (1 - focus * 0.6)),
        0.002 + bass * 0.0014,
      );
      rest = 0;
    }
    if (tail > 0) {
      // Ease the last current to a stop before the dye fades into black.
      engine.step(dt * (tail / settleSeconds) ** 2, 28 + mid * 15 + treble * 13, focus);
      if (form.kind) engine.paint(form, hero + 0.046 * Math.sin(phase), dt);
    }
  }

  return { excite, step };
}
