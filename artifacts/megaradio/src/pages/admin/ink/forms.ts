import { ease, limit, type InkFrame } from "./motion";

// MegaRadio's mobile player brushes. Keep their IDs stable across
// the catalogue, contact sheet and live preview.
type Deposit = (
  x: number,
  y: number,
  ux: number,
  uy: number,
  length: number,
  width: number,
  taper: number,
  depth: number,
  shadow: number,
) => void;
export const inkStrokeCapacity = 224;
// Pull short filaments out of the free ends on softer passages. Sample
// the moving particles so the wisps stay attached as the body turns.
export function drawInkTails({ flow, phase, beat, angle, amount, bright }: InkFrame["form"], positions: Float32Array, deposit: Deposit) {
  const strength = ease(0.12, 0.75, flow) * (1 - ease(0.0, 0.06, amount));
  for (const side of [-1, 1]) {
    const tip = side < 0 ? 0 : 12 * 4;
    const inner = tip - side * 8;
    const x = positions[tip],
      y = positions[tip + 1];
    const wave = Math.sin(phase * 0.83 + side * 1.73);
    const size = strength * (0.34 + 0.31 * wave + beat * 0.66);
    if (size < 0.12) continue;
    const dx = (x - positions[inner]) * 0.65 + side * Math.cos(angle) * 0.095;
    const dy = (y - positions[inner + 1]) * 0.65 + side * Math.sin(angle) * 0.095;
    const turn = Math.sin(phase * 0.47 + side) + side * (0.29 + bright * 0.3);
    const length = 0.88 * size;
    for (let i = 0; i < 16; i++) {
      const t = (i + 0.5) / 16;
      const nx = dx - dy * turn * t * 2,
        ny = dy + dx * turn * t * 2;
      const speed = Math.hypot(nx, ny);
      if (speed < 0.001) continue;
      const radius = size * (0.018 * (1 - t) * (1 - t) + 0.003);
      deposit(
        x + length * t * (dx - dy * turn * t),
        y + length * t * (dy + dx * turn * t),
        nx / speed,
        ny / speed,
        0.102 * length * speed + radius,
        1.64 * radius,
        0,
        0.2,
        0.004,
      );
    }
    for (let i = 0; i < 3; i++) {
      const t = 1.09 + i * (0.129 + beat * 0.107);
      const radius = size * (0.018 - i * 0.006);
      deposit(x + length * t * (dx - dy * turn * t), y + length * t * (dy + dx * turn * t), 1, 0, radius, radius, 0, 0.35, 0);
    }
  }
}

export function drawInkForm(form: InkFrame["form"], deposit: Deposit) {
  const { kind, amount, phase, beat, echo, bright, facing, variation, strike } = form;
  const span = ease(0.025, 0.98, form.reach);
  const airborne =
    kind === 1 ||
    kind === 4 ||
    kind === 7 ||
    kind === 12 ||
    kind === 27 ||
    kind === 31 ||
    kind === 34 ||
    kind === 41 ||
    kind === 42 ||
    kind === 43 ||
    kind === 44 ||
    kind === 52 ||
    kind === 56 ||
    kind === 61;
  const pulse = beat - echo;
  const opening = ease(0.12, 0.87, span);
  const scale = (0.72 + 0.28 * span) * (1 + beat * 0.057 + variation * 0.037 + 0.44 * form.tear);
  const angle =
    kind === 65
      ? form.angle * 0.15 + pulse * 0.065
      : form.angle * 0.71 + Math.sin(phase * 0.37) * 0.087 + variation * 0.13 + facing * pulse * (airborne ? 0.23 : 0.09);
  const lift = airborne ? 0.088 * pulse + 0.035 * Math.sin(phase * 0.96) : 0;
  const centerX = limit(form.x + facing * (airborne ? 0.047 * echo : 0), -0.135, 0.135);
  const centerY = limit(form.y + lift * span, -0.16, 0.145);
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const weight = ease(0, 0.98, amount) * (0.97 + bright * 0.08);
  const progress = limit(form.reach * 1.035, 0, 1);
  let written = 0;
  form.tipCount = 0;
  function dab(x: number, y: number, tx: number, ty: number, length: number, width: number, depth: number) {
    if (width < 0.00135 || written >= inkStrokeCapacity) return;
    written++;
    x *= facing;
    tx *= facing;
    deposit(
      centerX + (cos * x - sin * y) * scale,
      centerY + (sin * x + cos * y) * scale,
      tx * cos - ty * sin,
      ty * cos + tx * sin,
      length * 1.64,
      width * 1.64,
      0,
      depth,
      0.016 * ease(0.005, 0.045, width),
    );
  }
  function bead(x: number, y: number, r: number) {
    const radius = r * weight * ease(0.53, 0.85, progress);
    dab(x * progress, y * progress, 1, 0, radius, radius, 0.3);
  }
  // Quadratic spine, varying pressure. Elongate each sample along the
  // tangent to keep the fine ends continuous at phone resolution.
  function stroke(
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
    start: number,
    belly: number,
    end: number,
    steps: number,
    lag = 0,
  ) {
    // Branches draw out from their roots after the spine has reached them.
    const delay = Math.min(0.59, Math.hypot(x0, y0) * 1.38 + lag);
    const reach = ease(delay, 0.78 + 0.36 * delay, progress);
    if (reach < 0.01) return;
    if (reach > 0.93 && form.tipCount < form.tips.length && x1 * x1 + y1 * y1 > 0.026) {
      form.tips[form.tipCount++] = centerX + (cos * x1 * facing - sin * y1) * scale;
      form.tips[form.tipCount++] = centerY + (sin * x1 * facing + cos * y1) * scale;
    }
    for (let i = 0; i < steps; i++) {
      const t = ((i + 0.5) * reach) / steps,
        u = 1 - t;
      const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
      const y = u * u * y0 + 2 * u * t * cy + t * t * y1;
      const vx = 2 * (u * (cx - x0) + t * (x1 - cx));
      const vy = 2 * (u * (cy - y0) + t * (y1 - cy));
      const speed = Math.max(0.0001, Math.hypot(vx, vy));
      // When the field breaks, narrow the necks between drops before
      // the thicker sections let go. Keep the same curve as it stretches.
      const neck = 1 - form.tear * (0.86 + 0.92 * Math.sin(t * 19 + phase + cx * 31 + cy * 17));
      const width = (start * u + end * t + belly * 4 * u * t) * weight * ease(0, 0.27, reach) * Math.max(0, neck);
      const length = (speed * scale * reach * 0.87) / steps + width * 0.62;
      dab(x, y, vx / speed, vy / speed, length, width, 0.45 - t * 0.81);
    }
  }

  // Fine tips shed secondary beads with the fast attack, then drift
  // behind the slower movement of the wing, leaf or tail.
  function flick(x: number, y: number, dx: number, dy: number) {
    const travel = echo * 0.79 + strike * 0.25;
    for (let i = 1; i <= 3; i++) {
      const distance = travel * i * 0.13;
      bead(x + dx * distance, y + dy * distance - distance * distance, (0.015 - 0.003 * i) * ease(0.025, 0.25, travel));
    }
  }

  if (kind === 1) {
    // Both wings hinge on the wet spine. The two sides trail the beat
    // slightly differently and the trailing edges lag the leading tips.
    for (const side of [-1, 1]) {
      const flutter = Math.sin(phase * 1.68 + side * 0.24);
      const trail = Math.sin(phase * 1.68 + side * 0.24 - 0.82);
      const reach = side * (0.86 + 0.168 * flutter + 0.27 * pulse + 0.084 * strike) * (0.51 + 0.49 * opening);
      const up = 0.246 - trail * 0.039 + pulse * 0.114 + variation * 0.029;
      const tip = 0.302 * reach;
      stroke(0, 0.013, 0.092 * reach, up * 1.04, tip, up, 0.005, 0.035, 0.0005, 16);
      stroke(0.008 * side, 0.009, 0.256 * reach, -0.027, tip * 0.98, up * 0.97, 0.006, 0.029, 0.001, 16, 0.12);
      stroke(0.022 * side, 0.014, 0.15 * reach, 0.058, tip * 0.88, up * 0.84, 0.005, 0.012, 0, 12, 0.25);
      stroke(0.031 * side, 0.032, 0.159 * reach, 0.166, tip * 0.81, up * 0.89, 0.003, 0.004, 0, 10, 0.37);
      const tail = 0.157 * reach + side * (0.019 * trail + 0.064 * echo);
      const low = -0.165 + flutter * 0.017 - echo * 0.067;
      stroke(0, -0.01, 0.22 * reach, -0.006, tail, low, 0.009, 0.041, 0.001, 12, 0.21);
      stroke(0.008 * side, -0.016, 0.03 * reach, -0.165, tail * 0.99, low, 0.004, 0.022, 0.001, 11, 0.27);
      stroke(tail, low, tail * 0.91, low - 0.088, tail * 0.43, low - 0.106, 0.009, 0.002, 0.001, 8, 0.35);
      stroke(0.002 * side, 0.021, side * 0.017, 0.174, side * 0.07, 0.208 + flutter * 0.012, 0.004, 0.0005, 0.002, 11);
      bead(side * 0.077, 0.213 + flutter * 0.012, 0.006);
      bead(tip * (1.005 + 0.25 * echo), up * 0.52, 0.012 + 0.004 * trail);
      bead(tip * (1.058 + 0.31 * echo), up * 0.63, 0.004 + 0.006 * beat);
      bead(tail * 0.31, low - 0.108, 0.007);
      bead(tail * 0.08, low - 0.094, 0.005);
      flick(tip, up, side * 0.54, 0.64);
    }
  } else if (kind === 2) {
    // Two interleaved, curling waves. The open ends shed a narrow wake.
    for (const side of [-1, 1]) {
      const turn = phase * 0.34 + (side < 0 ? Math.PI : 0);
      const spread = 0.275 + beat * 0.085 - echo * 0.064 + 0.018 * Math.sin(phase + side * 0.7);
      const sweep = 4.75 + bright * 0.64 + 0.28 * Math.sin(phase * 0.75);
      for (let i = 0; i < 60; i++) {
        const t = (i * progress) / 60;
        const a = turn + t * sweep;
        const r = 0.009 + spread * t;
        const x = Math.cos(a),
          y = Math.sin(a);
        const taper = Math.sin(Math.PI * t);
        const width = weight * (0.0028 + 0.043 * taper * taper * (0.52 + t));
        const speed = Math.hypot(spread, r * sweep);
        dab(
          x * r,
          y * r,
          (x * spread - y * r * sweep) / speed,
          (y * spread + x * r * sweep) / speed,
          speed * scale * progress * 0.016 + width * 0.62,
          width,
          0.35 - t * 0.55,
        );
        if (i > 10 && i < 56) {
          const w = weight * (0.002 + 0.003 * taper + 0.003 * beat);
          const wake = r + 0.061 + 0.015 * Math.sin(phase + 6 * t);
          const dr = spread + 0.09 * Math.cos(phase + 6 * t);
          const arc = Math.hypot(dr, wake * sweep);
          dab(x * wake, y * wake, (x * dr - y * wake * sweep) / arc, (y * dr + x * wake * sweep) / arc, 0.018 * arc * scale, w, 0.18);
        }
      }
      const end = turn + sweep;
      for (let j = 1; j <= 4; j++) {
        const a = end + j * 0.127,
          r = spread + j * 0.009;
        bead(Math.cos(a) * r, Math.sin(a) * r, 0.014 - j * 0.0028);
      }
    }
  } else if (kind === 3) {
    // Fine, twisting petals unfurl from a common reservoir.
    for (let i = 0; i < 7; i++) {
      const a = (i * Math.PI * 2) / 7 + phase * 0.18;
      const x = Math.cos(a),
        y = Math.sin(a);
      const sway = Math.sin(phase + i * 1.79);
      const reach = 0.234 + 0.041 * sway + 0.074 * beat + variation * 0.021;
      const curl = 0.094 + 0.029 * Math.cos(phase * 0.85 + i) + 0.05 * bright + 0.065 * echo;
      stroke(0, 0, x * 0.14 - y * curl, y * 0.14 + x * curl, x * reach, y * reach, 0.016, 0.026, 0, 13);
      stroke(x * 0.022, y * 0.022, x * 0.1 + y * 0.046, y * 0.1 - x * 0.046, x * reach, y * reach, 0.009, 0.006, 0, 10);
      bead(x * (reach + 0.024), y * (reach + 0.024), 0.007 + 0.003 * sway);
      bead(x * (reach + 0.047) - y * 0.009, y * (reach + 0.047) + x * 0.009, 0.004);
    }
  } else if (kind === 4) {
    // Swallow banking into an upstroke. Secondary feathers follow the wrist.
    const sweep = Math.sin(phase * 1.65) * 0.095 + pulse * 0.224;
    stroke(0, -0.126, 0.006, 0.034, 0.02, 0.168, 0.006, 0.037, 0.006, 16);
    stroke(0.009, 0.11, 0.026, 0.178, 0.045, 0.198, 0.017, 0.012, 0.0005, 8);
    for (const s of [-1, 1]) {
      const wing = s * (0.342 + 0.037 * Math.cos(phase * 1.65 + s * 0.3) + pulse * 0.075);
      const y = 0.087 + sweep + s * variation * 0.05;
      stroke(0, 0.048, wing * 0.42, 0.183 + sweep * 0.4, wing, y, 0.027, 0.028, 0, 17);
      stroke(0.006 * s, -0.035, wing * 0.64, 0.075 + sweep * 0.54, wing * 0.99, y, 0.016, 0.025, 0, 15);
      for (let j = 0; j < 4; j++) {
        const u = 0.86 - j * 0.118;
        stroke(
          0.016 * s,
          0.016 - j * 0.014,
          wing * u * 0.58,
          0.039 - j * 0.017 + sweep * 0.33,
          wing * u,
          y * (u - 0.235) - j * 0.032,
          0.017,
          0.008,
          0.0006,
          9,
          0.035 * j,
        );
      }
      const fork = s * (0.124 + 0.039 * Math.sin(phase - 0.9) + beat * 0.071);
      stroke(0, -0.053, fork * 0.19, -0.204, fork, -0.272 + echo * 0.038, 0.018, 0.012, 0, 12);
      flick(wing, y, s * 0.74, 0.5);
    }
  } else if (kind === 5) {
    // A koi swims nose first. Phase lag travels down the tail and fins.
    const sway = Math.sin(phase * 1.17);
    const fin = Math.sin(phase * 1.17 - 1.1);
    const hip = -0.083 * sway;
    const tail = 0.13 * fin + pulse * 0.105;
    stroke(0.25, 0.018, 0.103, 0.057 + hip * 0.35, -0.087, hip, 0.011, 0.078, 0.022, 21);
    stroke(-0.032, hip * 0.53, -0.115, hip * 1.47, -0.172, tail, 0.042, 0.005, 0.009, 14);
    for (const s of [-1, 1]) {
      const tip = tail * 0.65 + s * (0.128 + beat * 0.058) + 0.03 * sway;
      stroke(-0.156, tail * 0.87, -0.235, tail * 0.49 + s * 0.045, -0.315, tip, 0.008, 0.03, 0.0004, 14);
      stroke(-0.17, tail, -0.247, tail * 0.56 + s * 0.017, -0.329, tip * 0.67, 0.004, 0.006, 0, 12);
      stroke(0.119, 0.021 + s * 0.029, 0.024, s * (0.184 + 0.027 * fin), -0.117, hip + s * (0.117 + 0.052 * beat), 0.007, 0.032, 0.001, 15);
      stroke(0.09, 0.029 + s * 0.035, 0.017, s * 0.129, -0.091, hip + s * 0.104, 0.004, 0.005, 0, 11);
      flick(-0.307, tip, -0.69, s * 0.54);
    }
    bead(0.285, 0.037, 0.014);
    bead(0.315, 0.065 + 0.035 * beat, 0.007);
  } else if (kind === 6) {
    // Curved fern with alternating pairs of leaves.
    const sway = 0.077 * Math.sin(phase * 0.68) + 0.072 * pulse;
    stroke(-0.134, -0.276, 0.091 + sway, -0.094, 0.071 + sway, 0.262, 0.011, 0.003, 0.0015, 24);
    for (let i = 0; i < 12; i++) {
      const t = 0.14 + 0.061 * i,
        u = 1 - t,
        s = i % 2 === 0 ? -1 : 1;
      const x = -0.134 * u * u + 2 * u * t * (0.091 + sway) + t * t * (0.071 + sway);
      const y = -0.276 * u * u - 2 * u * t * 0.094 + t * t * 0.262;
      const span = (0.096 + 0.125 * Math.sin(Math.PI * t) + 0.042 * beat) * (1.17 - 0.61 * t);
      const reach = x + s * span;
      const up = y + span * (0.55 + 0.25 * Math.sin(phase + i * 0.87));
      stroke(x, y, reach - s * span * 0.41, y + 0.015, reach, up, 0.003, 0.021 + 0.009 * u, 0, 11, 0.16 * t);
      if (i % 3 === 0) flick(reach, up, s * 0.64, 0.44);
    }
    stroke(0.068 + sway, 0.171, 0.037 + sway, 0.257, 0.134 + sway, 0.326, 0.003, 0.016, 0.0005, 14);
  } else if (kind === 7) {
    // Hummingbird with a needle bill and two banks of trailing feathers.
    const flap = Math.sin(phase * 2.7) * 0.069 + pulse * 0.129;
    stroke(-0.147, -0.151, 0.04, -0.037, 0.117, 0.086, 0.009, 0.057, 0.024, 18);
    bead(0.118, 0.089, 0.045);
    stroke(0.135, 0.096, 0.21, 0.128, 0.344, 0.084, 0.013, 0.001, 0.0005, 13);
    for (let i = 0; i < 5; i++) {
      const x = -0.21 - 0.026 * i + 0.068 * flap;
      const y = 0.322 - 0.055 * i + flap * (1 - i * 0.11);
      stroke(0.036 - i * 0.014, -0.006, -0.079 - i * 0.035, 0.015 + y * 0.39, x, y, 0.011, 0.023 - i * 0.002, 0, 16, i * 0.062);
      if (i === 0) flick(x, y, -0.55, 0.59);
    }
    stroke(0.046, 0.018, 0.097, 0.159, 0.058, 0.247 - flap * 0.47, 0.009, 0.026, 0, 14);
    stroke(0.015, -0.029, 0.13, -0.084, 0.177, -0.156, 0.009, 0.011, 0, 13);
    for (let i = 0; i < 3; i++) {
      const y = -0.156 - 0.056 * i + 0.061 * echo;
      stroke(-0.064, -0.074, -0.187, -0.149, -0.3 + i * 0.04, y, 0.011, 0.013, 0, 12);
    }
  } else if (kind === 8) {
    // Bell compression and the delayed pulse down the tentacles.
    const lift = 0.034 * Math.sin(phase) + pulse * 0.114;
    for (const s of [-1, 1]) {
      const rim = s * (0.202 - lift * 0.58);
      stroke(0, 0.222 + lift, rim, 0.234 + lift, rim, 0.03, 0.046, 0.026, 0.004, 16);
      stroke(0, 0.196 + lift, rim * 0.44, 0.184 + lift, rim * 0.64, 0.041, 0.039, 0.03, 0.004, 13);
      stroke(0, 0.032, rim * 0.57, 0.079, rim, 0.03, 0.016, 0.008, 0, 12);
    }
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.042;
      const drift = Math.sin(phase * 1.22 + i * 0.68);
      const y = -0.316 + 0.039 * Math.abs(i) + lift;
      const end = x * 1.33 - 0.061 * drift;
      stroke(x, 0.051, x + 0.08 * drift, -0.128, end, y, 0.013, 0.001, 0.001, 17);
      bead(end, y - 0.016, 0.005 + 0.004 * echo);
    }
  } else if (kind === 9) {
    // Lotus opening in layers, from the inner bud to the outer petals.
    for (let i = -3; i <= 3; i++) {
      const a = i * (0.47 + 0.042 * Math.sin(phase) + pulse * 0.094) * (0.48 + 0.52 * opening);
      const x = 0.307 * Math.sin(a),
        y = 0.334 * Math.cos(a) - 0.104;
      const bow = 0.107 * Math.cos(a),
        lift = 0.118 * Math.sin(a);
      stroke(0, -0.117, x * 0.55 - bow, y * 0.5 + lift - 0.061, x, y, 0.008, 0.024, 0, 13, Math.abs(i) * 0.08);
      stroke(0, -0.117, x * 0.55 + bow, y * 0.5 - lift - 0.061, x, y, 0.011, 0.013, 0, 13, Math.abs(i) * 0.09);
      bead(x * 1.1, y + 0.021, 0.009);
    }
    for (const s of [-1, 1]) {
      stroke(0, -0.143, 0.172 * s, -0.255, 0.295 * s, -0.159, 0.006, 0.012, 0, 12);
      flick(0.28 * s, -0.16, s * 0.68, 0.47);
    }
  } else if (kind === 10) {
    // Breaching dolphin. A crest travels from the forehead down the
    // back to the flukes, which finish the kick after the snout rises.
    const arc = 0.03 * Math.sin(phase) + 0.066 * pulse;
    const nose = 0.045 + arc;
    const kick = 0.069 * Math.sin(phase - 1.42) + 0.106 * echo;
    const tail = -0.164 + kick;
    stroke(-0.012, 0.077, 0.151, 0.126 + arc, 0.221, nose, 0.061, 0.022, 0.042, 22);
    stroke(0.179, nose + 0.01, 0.236, nose - 0.042, 0.314, nose - 0.049, 0.026, 0.004, 0.009, 14);
    stroke(-0.012, 0.077, -0.183, 0.056 - arc, -0.254, tail, 0.063, 0.009, 0.014, 26);
    stroke(0.022, 0.115, -0.018, 0.211, -0.13, 0.205 + arc * 0.43, 0.032, 0.009, 0, 13);
    stroke(0.002, 0.117, -0.061, 0.12, -0.129, 0.204 + arc * 0.43, 0.032, 0, 0, 12);
    stroke(0.097, 0.05, 0.077, -0.053, -0.037, -0.102 - 0.055 * echo, 0.021, 0.009, 0, 15);
    stroke(-0.252, tail, -0.316, tail + 0.046, -0.359, tail - 0.025 + arc, 0.012, 0.014, 0, 12);
    stroke(-0.252, tail, -0.19, tail - 0.011, -0.17, tail - 0.111 + arc, 0.012, 0.018, 0, 12);
    flick(-0.322, tail + 0.01, -0.21, 0.84);
    flick(-0.21, tail - 0.034, 0.59, 0.56);
  } else if (kind === 11) {
    // Manta. A pressure wave bows the broad leading edge, then runs
    // through the scalloped trailing edge and the thread-like tail.
    const swoop = 0.078 * Math.sin(phase * 0.94) + pulse * 0.11;
    stroke(0, 0.154, 0, 0.045, 0, -0.131, 0.04, 0.05, 0.013, 16);
    for (const s of [-1, 1]) {
      const tip = 0.339 - 0.064 * Math.abs(swoop) - 0.047 * (1 - opening);
      const y = 0.06 + swoop + s * variation * 0.036;
      stroke(s * 0.024, 0.089, s * 0.148, 0.151, s * tip, y, 0.051, 0.022, 0, 22);
      stroke(s * 0.031, -0.052, s * 0.14, 0.087, s * tip, y, 0.035, 0.025, 0, 22);
      stroke(s * 0.018, -0.095, s * 0.093, -0.012, s * 0.158, 0.08, 0.019, 0.019, 0.009, 14);
      stroke(s * 0.043, 0.115, s * 0.096, 0.162, s * 0.058, 0.223 + bright * 0.039, 0.023, 0.004, 0, 13);
      flick(s * tip, y, s * 0.45, 0.68);
    }
    const wake = 0.079 * Math.sin(phase - 1.2) + pulse * 0.064;
    stroke(0, -0.097, wake, -0.201, -wake * 0.35, -0.264, 0.015, 0, 0.005, 15);
    stroke(-wake * 0.35, -0.264, -wake, -0.332, 0.087 - wake, -0.356, 0.005, 0, 0.001, 14);
  } else if (kind === 12) {
    // Dragonfly. The two pairs of wings have different attack and
    // recovery times. Keep a sliver of negative space inside each.
    stroke(0, 0.107, 0, 0.034, 0, -0.071, 0.015, 0.017, 0.012, 13);
    for (const s of [-1, 1]) {
      bead(0.014 * s, 0.12, 0.021);
      for (let i = 0; i < 2; i++) {
        const swing = Math.sin(phase * 1.93 - i * 0.91 + s * 0.08);
        const y = 0.064 - 0.052 * i;
        const tipY = y + 0.123 - 0.223 * i + swing * 0.031 + 0.075 * (i ? echo : beat);
        const tipX = s * (0.332 - 0.034 * i + 0.021 * bright) * (0.63 + 0.37 * opening);
        const mid = (y + tipY) * 0.5;
        stroke(0, y, tipX * 0.65, mid + 0.076, tipX, tipY, 0.006, 0.009, 0, 18, i * 0.06);
        stroke(0, y, tipX * 0.56, mid - 0.065, tipX, tipY, 0.005, 0.006, 0.002, 18, i * 0.06);
        flick(tipX, tipY, s * 0.38, 0.59 - i * 0.88);
      }
    }
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      bead(0.063 * t * t * Math.sin(phase - t * 2), -0.074 - 0.253 * t, 0.017 - 0.008 * t + 0.005 * echo);
    }
  } else if (kind === 13) {
    // Seahorse. The snout nods on the attack. The curl tightens one
    // beat behind, with a ripple passing down the dorsal spines.
    const nod = 0.048 * pulse + 0.021 * Math.sin(phase);
    stroke(-0.039, 0.061, -0.113, 0.26, 0.061, 0.21 + nod, 0.035, 0.031, 0.038, 21);
    stroke(0.016, 0.217 + nod, 0.067, 0.232 + nod, 0.106, 0.157 + nod, 0.039, 0.011, 0.022, 12);
    stroke(0.083, 0.175 + nod, 0.16, 0.106 + nod, 0.218, 0.122 + 2 * nod, 0.025, 0, 0.016, 13);
    bead(0.217, 0.122 + 2 * nod, 0.019);
    stroke(-0.052, 0.101, 0.084, 0.013, -0.009, -0.123, 0.042, 0.032, 0.018, 19);
    for (let i = 0; i < 6; i++) {
      const x = -0.048 + i * 0.017,
        y = 0.207 + 0.031 * i - 0.011 * i * i;
      stroke(x, y, x - 0.041, y + 0.045, x - 0.056 + 0.029 * i, y + 0.099 + 0.043 * bright, 0.012, 0.003, 0, 8);
    }
    for (let i = 0; i < 4; i++) {
      const y = 0.064 - i * 0.031;
      stroke(-0.036, y, -0.105, y + 0.024, -0.148 + 0.033 * Math.sin(phase + i * 0.63), y - 0.036, 0.012, 0.007, 0, 9);
    }
    const curl = 0.053 * echo;
    stroke(-0.009, -0.119, -0.128, -0.303, 0.079, -0.293 + curl, 0.019, 0, 0.012, 24);
    stroke(0.079, -0.293 + curl, 0.21, -0.256 + curl, 0.122, -0.169 + curl, 0.012, 0, 0.008, 18);
    stroke(0.122, -0.169 + curl, 0.05, -0.135 + curl, 0.057, -0.221 + curl, 0.008, 0, 0.005, 13);
    bead(0.061, -0.218 + curl, 0.011);
    flick(0.218, 0.122 + 2 * nod, 0.45, 0.82);
  } else if (kind === 14) {
    // Peacock. Open the fan from the centre out, with a separate
    // travelling shimmer across the eyes of the train.
    for (let i = -5; i <= 5; i++) {
      const t = i / 5,
        wave = Math.sin(phase * 1.32 - i * 0.71);
      const a = t * (1.63 + 0.08 * pulse) * (0.5 + 0.5 * opening);
      const r = 0.429 + 0.019 * wave + 0.038 * beat - 0.087 * t * t;
      const dx = Math.sin(a),
        dy = Math.cos(a);
      const x = dx * r,
        y = dy * r - 0.153;
      stroke(0, -0.15, x * 0.56 + 0.04 * dy, y * 0.52 - 0.065 - 0.04 * dx, x, y, 0.008, 0.003, 0.012, 11, 0.2 * Math.abs(t));
      stroke(x - dx * 0.107, y - dy * 0.107, x - dx * 0.039 + 0.016 * dy, y - dy * 0.039 - 0.016 * dx, x, y, 0.003, 0.017, 0.007, 4);
      bead(x + 0.024 * dx, y + 0.024 * dy, 0.008 + 0.005 * bright);
    }
    stroke(0, -0.214, 0, -0.147, 0.007, -0.086, 0.014, 0.028, 0.018, 12);
    stroke(0.007, -0.09, -0.027, -0.004, 0.036, 0.041 + pulse * 0.044, 0.021, 0, 0.018, 11);
    bead(0.036, 0.041 + pulse * 0.044, 0.026);
    stroke(0.039, 0.042 + pulse * 0.044, 0.073, 0.04, 0.097, 0.022, 0.016, 0, 0, 7);
    for (const s of [-1, 1]) stroke(s * 0.014, -0.189, s * 0.019, -0.243, s * 0.047, -0.278, 0.009, 0, 0.002, 8);
  } else if (kind === 15) {
    // Sea turtle, seen from above. Stagger the strokes of the four
    // flippers around the shell rather than scaling the whole animal.
    const glide = 0.042 * Math.sin(phase * 0.95) + 0.065 * pulse;
    stroke(0, 0.107, 0, -0.01, 0, -0.173, 0.043, 0.066, 0.013, 22);
    stroke(0, 0.107, 0, 0.192, 0, 0.22 + glide * 0.36, 0.031, 0, 0.038, 12);
    bead(0, 0.22 + glide * 0.36, 0.043);
    for (const s of [-1, 1]) {
      const y = 0.146 + glide + 0.029 * s * Math.cos(phase);
      const x = s * (0.309 - 0.043 * echo);
      stroke(s * 0.053, 0.081, s * 0.183, 0.297 + glide, x, y, 0.02, 0.023, 0, 24);
      stroke(s * 0.064, 0.077, s * 0.199, 0.206 + glide, x, y, 0.019, 0.011, 0, 19);
      stroke(s * 0.052, -0.093, s * 0.16, -0.133, s * (0.168 + 0.061 * echo), -0.236 + glide * 0.74, 0.021, 0.018, 0, 17);
      stroke(s * 0.029, 0.122, s * 0.18, -0.004, s * 0.019, -0.14, 0.026, 0.009, 0.018, 17);
      flick(x, y, s * 0.41, -0.56);
    }
  } else if (kind === 16) {
    // Octopus. Pass an impulse down eight independent arms. Offset the
    // curls so that the tips never all fold in or release together.
    stroke(0, 0.038, 0, 0.135, 0, 0.204 + 0.03 * pulse, 0.053, 0.05, 0.052, 19);
    for (let i = 0; i < 8; i++) {
      const s = i < 4 ? -1 : 1;
      const u = Math.min(i, 7 - i) / 3;
      const wave = Math.sin(phase * 1.08 + i * 1.79);
      const bend = Math.sin(phase * 1.08 + i * 1.79 - 1.36);
      const x = s * (0.295 - u * 0.232 + 0.016 * wave);
      const y = 0.084 - 0.36 * u + 0.028 * bend + 0.053 * pulse;
      const curl = s * (0.032 * wave + 0.028 * echo);
      stroke(s * 0.034, 0.04, s * (0.178 - 0.14 * u), y - 0.151 + 0.19 * u, x, y, 0.023, 0.002, 0.009, 14, 0.08 * u);
      stroke(x, y, x + curl, y + 0.109 - 0.204 * u, x + s * (0.043 - 0.095 * u) + curl, y + 0.035 - 0.081 * u, 0.009, 0, 0.001, 10);
      if (i === 0 || i === 7) flick(x, y, 0.51 * s, 0.59);
    }
  } else if (kind === 17) {
    // Cat, seated in profile. The tip curls back after the tail swings.
    const nod = 0.018 * Math.sin(phase) + 0.028 * pulse;
    const tail = 0.055 * Math.sin(0.82 * phase) + 0.065 * echo;
    stroke(0.053, 0.102, 0.069, -0.041, -0.055, -0.166, 0.036, 0.061, 0.071, 23);
    stroke(-0.067, -0.152, -0.071, -0.214, 0.063, -0.198, 0.066, 0.013, 0.017, 13);
    stroke(0.059, 0.021, 0.103, -0.063, 0.093, -0.195, 0.033, 0.003, 0.014, 14);
    stroke(0.09, -0.195, 0.12, -0.212, 0.163, -0.205, 0.019, 0.005, 0, 9);
    bead(0.072, 0.124 + nod, 0.07);
    stroke(0.062, 0.132 + nod, 0.101, 0.079 + nod, 0.164, 0.119 + nod, 0.045, 0.009, 0.006, 11);
    for (let s = -1; s <= 1; s += 2) {
      const x = 0.071 + s * 0.048;
      stroke(x, 0.147 + nod, x, 0.205 + nod, x + s * (0.021 + 0.025 * bright), 0.24 + nod, 0.033, 0.003, 0, 9);
      stroke(0.133, 0.118 + nod, 0.181, 0.121 + nod, 0.219, 0.104 + nod + s * 0.019, 0.004, 0, 0.001, 8);
    }
    stroke(-0.096, -0.171, -0.263, -0.257, -0.253, 0.023 + tail, 0.029, 0.001, 0.017, 21);
    stroke(-0.253, 0.023 + tail, -0.245, 0.176 + tail, -0.158, 0.111 + tail, 0.017, 0, 0.011, 14);
    stroke(-0.158, 0.111 + tail, -0.126, 0.077 + tail, -0.173, 0.043 + tail, 0.011, 0, 0, 8);
    flick(-0.173, 0.043 + tail, -0.19, 0.25);
  } else if (kind === 18) {
    // Horned owl. Open eye discs frame the beak as the head cocks.
    const tilt = 0.019 * Math.sin(0.72 * phase) + 0.027 * pulse;
    stroke(0, 0.026, 0, -0.116, 0, -0.214, 0.075, 0.05, 0.024, 19);
    stroke(0, 0.034, 0, 0.082, tilt, 0.171, 0.025, 0, 0.009, 10);
    for (let s = -1; s <= 1; s += 2) {
      const y = 0.111 + s * tilt;
      const x = 0.152 * s;
      stroke(0, 0.149, 0.081 * s, 0.219 + s * tilt, x, y, 0.021, 0.011, 0.014, 12);
      stroke(x, y, x, 0.002 + s * tilt, 0, 0.049, 0.015, 0.013, 0.018, 12);
      stroke(s * 0.084, y + 0.059, s * 0.14, y + 0.068, s * 0.18, y + 0.134 + 0.017 * bright, 0.029, 0.003, 0, 10);
      bead(0.08 * s + tilt * 0.3, y, 0.024 + 0.007 * beat);
      stroke(0.096 * s, 0.036, s * (0.211 + 0.053 * echo), -0.097, s * 0.087, -0.227, 0.034, 0.023, 0, 16);
      stroke(0.09 * s, 0.021, 0.125 * s, -0.127, 0.029 * s, -0.203, 0.031, 0.013, 0.006, 11);
      stroke(0.042 * s, -0.166, 0.041 * s, -0.226, 0.074 * s, -0.252, 0.011, 0.001, 0.002, 8);
      flick(x, y, s * 0.29, 0.38);
    }
    stroke(0, 0.069, 0, 0.04, 0, 0.001, 0.022, 0, 0, 8);
  } else if (kind === 19) {
    // Breaching whale with a split fluke and a two-part spout.
    const arc = 0.03 * Math.sin(phase * 0.75) + 0.047 * pulse;
    const fin = 0.046 * Math.sin(phase * 0.75 - 1.6) + 0.036 * echo;
    stroke(0.18, 0.044 + arc, 0.031, -0.155, -0.181, -0.067, 0.096, 0.043, 0.018, 26);
    stroke(0.202, 0.068 + arc, 0.069, 0.135 + arc, -0.091, -0.068, 0.068, 0.017, 0.024, 19);
    stroke(-0.157, -0.073, -0.23, -0.032, -0.22, 0.078 + fin, 0.024, 0.002, 0.013, 14);
    for (let s = -1; s <= 1; s += 2) {
      const y = 0.14 + fin + s * arc;
      stroke(-0.22, 0.061 + fin, -0.21 + 0.068 * s, 0.073 + fin, -0.211 + 0.092 * s, y, 0.014, 0.017, 0, 13);
      const h = 0.256 + 0.033 * beat - 0.014 * s;
      stroke(0.138, 0.11 + arc, 0.138, 0.31, 0.14 + s * 0.079, h, 0.006, 0.003, 0.001, 14);
      bead(0.144 + s * 0.097, h - 0.016, 0.008);
      flick(0.14 + s * 0.081, h, s * 0.15, 0.22);
    }
    stroke(0.068, -0.04, 0.052, -0.177, -0.081, -0.213 + fin, 0.029, 0.02, 0, 16);
    stroke(-0.064, -0.048, -0.139, 0.004, -0.126, 0.056, 0.031, 0, 0, 11);
  } else if (kind === 20) {
    // Flamingo. The S neck rocks over one planted leg.
    const rock = 0.023 * Math.sin(phase) + 0.033 * pulse;
    const heel = -0.1 + 0.055 * echo;
    stroke(-0.242, 0.014, -0.066, -0.097, 0.088, -0.003, 0.002, 0.057, 0.024, 23);
    stroke(-0.207, 0.004, -0.072, 0.081, 0.082, -0.008, 0.003, 0.035, 0.034, 17);
    stroke(0.074, -0.005, 0.168, 0.026, 0.067, 0.137 + rock * 0.55, 0.026, 0, 0.015, 15);
    stroke(0.067, 0.137 + rock * 0.55, -0.007, 0.242 + rock, 0.14, 0.245 + rock, 0.015, 0.001, 0.022, 17);
    bead(0.141, 0.236 + rock, 0.035);
    stroke(0.153, 0.236 + rock, 0.216, 0.247 + rock, 0.207, 0.167 + rock, 0.018, 0.005, 0.002, 10);
    stroke(-0.045, -0.065, -0.056, -0.172, -0.058, -0.286, 0.008, 0, 0.004, 16);
    stroke(-0.058, -0.286, -0.025, -0.295, 0.006, -0.288, 0.005, 0.002, 0, 7);
    stroke(0.018, -0.057, 0.069, -0.117, 0.128, heel - 0.04, 0.008, 0, 0.005, 11);
    stroke(0.128, heel - 0.04, 0.047, heel - 0.062, -0.095, heel - 0.091, 0.006, 0, 0.002, 13);
    for (let j = 0; j < 3; j++) stroke(-0.034, 0.009, -0.15, 0.058, -0.265 + j * 0.013, 0.056 - 0.022 * j + rock, 0.012, 0.007, 0, 12);
    flick(-0.262, 0.055 + rock, -0.12, 0.51);
  } else if (kind === 21) {
    // Hare at full stretch. Rear feet fold underneath on the rebound.
    const leap = 0.029 * Math.sin(phase * 1.25) + 0.042 * pulse;
    stroke(-0.144, -0.055, -0.067, 0.083 + leap, 0.094, 0.018 + leap, 0.062, 0.044, 0.035, 22);
    stroke(0.081, 0.012 + leap, 0.132, 0.124 + leap, 0.239, 0.045 + leap, 0.036, 0.038, 0.007, 16);
    bead(-0.208, -0.033, 0.033);
    for (let s = -1; s <= 1; s += 2) {
      const ear = 0.218 + 0.045 * s + 0.038 * echo;
      const paw = 0.255 + s * 0.048;
      stroke(0.135, 0.09 + leap, 0.053, 0.131 + leap, -0.038 + 0.091 * s, ear, 0.012, 0.021, 0, 17);
      stroke(0.088, 0.001 + leap, 0.121, -0.117 + leap, paw, -0.084 + 0.047 * s + leap, 0.023, 0.003, 0.003, 16);
      stroke(-0.134, -0.029, -0.021, -0.11, -0.115, -0.14 + s * 0.023, 0.048, 0.009, 0.017, 14);
      stroke(-0.115, -0.14 + s * 0.023, -0.209, -0.146, -paw, -0.18 + 0.051 * s + 0.067 * echo, 0.018, 0.003, 0.001, 15);
      flick(-paw, -0.18 + 0.051 * s + 0.067 * echo, -0.25, 0.25);
    }
  } else if (kind === 22) {
    // Stag. Each tine grows out of the curving main beam.
    const nod = 0.021 * pulse + 0.013 * Math.sin(phase);
    stroke(0, 0.01, 0, -0.102, 0, -0.236, 0.047, 0.035, 0.023, 18);
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.247 + 0.032 * echo);
      const y = 0.249 + nod + s * 0.012 * variation;
      stroke(0.026 * s, -0.03, x * 0.89, 0.032, x, y, 0.019, 0, 0.001, 21);
      for (let j = 1; j <= 3; j++) {
        const t = 0.195 * j,
          u = 1 - t;
        const a = 0.026 * s * u * u + x * (1.78 * u * t + t * t),
          b = -0.03 * u * u + 0.064 * u * t + y * t * t;
        stroke(a, b, a - s * 0.024, b + 0.065, a - s * (0.025 + 0.021 * bright), b + 0.092 + 0.017 * j + nod, 0.009, 0, 0, 10, 0.05 * j);
      }
      stroke(x * 0.885, y * 0.46, x * 1.14, y * 0.69, x * 1.093, y + 0.014, 0.008, 0, 0, 9);
      stroke(s * 0.04, -0.067, s * 0.123, -0.033, s * 0.196, -0.064 + nod, 0.016, 0.02, 0, 11);
      stroke(s * 0.053, -0.067, s * 0.114, -0.142, s * 0.026, -0.197, 0.02, 0.004, 0, 10);
      flick(x, y, s * 0.26, 0.24);
    }
  } else if (kind === 23) {
    // Running fox. The hind legs and the tip of the brush follow the
    // shoulders with a delay, opening a gap under the arched back.
    const spring = 0.026 * Math.sin(phase * 1.35) + 0.021 * pulse;
    const tail = 0.059 * Math.sin(phase * 1.35 - 1.6) + 0.047 * echo;
    stroke(-0.116, -0.032, -0.01, 0.024 + spring, 0.133, 0.026, 0.034, 0.024, 0.044, 23);
    stroke(-0.091, -0.045, 0.051, 0.041 + spring, 0.167, 0.105 + spring, 0.037, 0.018, 0.037, 17);
    stroke(0.123, 0.092 + spring, 0.183, 0.111 + spring, 0.286, 0.041 + spring, 0.05, 0.01, 0.004, 16);
    stroke(0.131, 0.099 + spring, 0.113, 0.135 + spring, 0.106, 0.219 + spring, 0.031, 0.004, 0, 12);
    stroke(0.179, 0.101 + spring, 0.163, 0.148 + spring, 0.181, 0.194 + spring, 0.026, 0.004, 0, 11);
    stroke(-0.109, -0.029, -0.241, -0.028 + tail, -0.293, 0.155 + tail, 0.022, 0.042, 0.001, 23);
    stroke(-0.122, -0.032, -0.21, 0.004 + tail, -0.229, 0.136 + tail, 0.012, 0.019, 0, 14);
    for (let s = -1; s <= 1; s += 2) {
      const step = s * (0.036 + 0.022 * beat);
      stroke(0.08, 0.013, 0.121, -0.091 + step, 0.205 + step, -0.128 + spring, 0.023, 0.002, 0.006, 15);
      stroke(-0.086, -0.013, -0.106, -0.113 + step, -0.213 + step, -0.176 - spring, 0.036, 0, 0.005, 15);
    }
    flick(-0.293, 0.155 + tail, -0.09, 0.28);
  } else if (kind === 24) {
    // Crab. The two pincers snap out of phase.
    stroke(-0.153, 0, 0, 0.023, 0.153, 0, 0.018, 0.069, 0.018, 15);
    for (let s = -1; s <= 1; s += 2) {
      const open = 0.031 + 0.037 * (s < 0 ? beat : echo) + 0.014 * Math.sin(phase + s);
      const x = 0.227 * s;
      stroke(0.092 * s, 0.018, x, 0.05, x, 0.137, 0.015, 0.005, 0.027, 10);
      for (let k = -1; k <= 1; k += 2) stroke(x, 0.127, x + s * k * 0.082, 0.198, x + s * k * open, 0.239, 0.034, 0.007, 0, 9);
      stroke(0.048 * s, 0.056, 0.05 * s, 0.08, 0.063 * s, 0.096, 0.007, 0.002, 0.007, 6);
      bead(0.063 * s, 0.099, 0.015);
      for (let j = 0; j < 4; j++) {
        const a = s * (0.228 - j * 0.034),
          b = 0.004 - 0.037 * j;
        const sway = 0.013 * Math.sin(phase * 1.43 + j + s) + 0.021 * pulse;
        stroke(0.087 * s, -0.017 - j * 0.009, a * 0.8, b - 0.008, a, b, 0.012, 0.003, 0.006, 5);
        stroke(a, b, a + s * 0.027, b - 0.009, a + s * (0.043 - 0.013 * j + sway), b - 0.104 + sway, 0.008, 0.003, 0.001, 6);
      }
      flick(x, 0.23, s * 0.28, 0.29);
    }
  } else if (kind === 25) {
    // Swan. The folded flight feathers lift in sequence.
    const nod = 0.024 * Math.sin(phase * 0.86) + 0.027 * pulse;
    stroke(-0.266, -0.051, -0.002, -0.241, 0.137, -0.074, 0.003, 0.064, 0.037, 23);
    stroke(-0.12, -0.121, 0.097, -0.186, 0.151, -0.049, 0.03, 0.026, 0.017, 17);
    stroke(0.115, -0.1, 0.207, -0.047, 0.098, 0.103, 0.042, 0, 0.016, 17);
    stroke(0.098, 0.103, 0.023, 0.274 + nod, 0.177, 0.221 + nod, 0.016, 0.005, 0.015, 16);
    bead(0.175, 0.217 + nod, 0.031);
    stroke(0.175, 0.217 + nod, 0.214, 0.197 + nod, 0.255, 0.159 + nod, 0.017, 0.002, 0.001, 8);
    for (let i = 0; i < 5; i++) {
      const y = 0.133 - 0.056 * i + 0.019 * Math.sin(phase + i * 0.69) + 0.063 * echo;
      const x = -0.138 - 0.033 * i;
      stroke(0.051, -0.109, -0.081, -0.129 + i * 0.02, x, y, 0.025, 0.023 - 0.003 * i, 0, 16, 0.061 * i);
      if (i === 0) flick(x, y, -0.37, 0.26);
    }
    stroke(-0.227, -0.212, -0.018, -0.192, 0.254, -0.203, 0.002, 0.004, 0, 21);
  } else if (kind === 26) {
    // Scallop. Fluted ridges separate towards the waving lip.
    for (let i = -4; i <= 4; i++) {
      const a = i * (0.273 + 0.028 * pulse),
        wave = 0.015 * Math.sin(phase - i * 0.67);
      const r = 0.439 - 0.009 * i * i + wave + 0.017 * echo;
      const x = r * Math.sin(a),
        y = r * Math.cos(a) - 0.19;
      stroke(0, -0.196, x * 0.53, y * 0.46 - 0.105, x, y, 0.014, 0.018, 0.021, 17, 0.03 * Math.abs(i));
      bead(x * 1.025, y + 0.027, 0.006 + 0.005 * bright);
      if (i === -3 || i === 3) flick(x, y, x, 0.39);
    }
    for (let s = -1; s <= 1; s += 2) stroke(0, -0.18, 0.054 * s, -0.165, 0.129 * s, -0.217, 0.025, 0.014, 0.002, 11);
  } else if (kind === 27) {
    // Bat. The membrane stretches across three articulated fingers.
    const lift = 0.055 * Math.sin(phase * 1.68) + 0.062 * pulse;
    stroke(0, 0.081, 0, 0.012, 0, -0.173, 0.029, 0.022, 0, 11);
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.159 + 0.027 * echo),
        y = 0.142 + lift + s * 0.017 * variation;
      const tip = 0.032 + lift * 1.42 + 0.026 * echo;
      stroke(0, 0.061, 0.041 * s, 0.116, 0.044 * s, 0.152, 0.014, 0.002, 0, 6);
      stroke(0.019 * s, 0.011, x * 0.7, 0.079, x, y, 0.026, 0.011, 0.017, 10);
      stroke(x, y, x * 1.46, y + 0.036, 0.304 * s, tip, 0.018, 0.012, 0.001, 10);
      for (let j = 0; j < 3; j++) {
        const a = s * (0.304 - j * 0.093),
          b = tip - j * (0.076 + lift * 0.44);
        stroke(x, y, a * 0.83, b + 0.07, a, b, 0.021, 0.036, 0.001, 10);
        stroke(a, b, a - s * 0.072, b + 0.042, a - s * 0.093, b - 0.076 - lift * 0.44, 0.005, 0.016, 0.001, 6);
      }
      stroke(0.029 * s, -0.067, x * 0.55, -0.01, x, y, 0.028, 0.037, 0.011, 10);
      flick(s * 0.304, tip, s * 0.17, 0.46);
    }
  } else if (kind === 28) {
    // Elephant. A travelling bend runs to the tip of the trunk.
    const curl = 0.051 * Math.sin(0.94 * phase) + 0.066 * echo;
    stroke(-0.18, 0.023, -0.081, 0.122, 0.102, 0.017, 0.053, 0.056, 0.064, 23);
    stroke(0.069, 0.079, 0.153, 0.128, 0.203, 0.004, 0.046, 0.053, 0.028, 15);
    stroke(0.183, 0.037, 0.254, -0.177, 0.28, -0.04 + curl, 0.034, 0.001, 0.012, 18);
    stroke(0.28, -0.04 + curl, 0.304, 0.016 + curl, 0.254, 0.026 + curl, 0.013, 0, 0.005, 9);
    stroke(0.144, 0.014, 0.184, -0.093, 0.261, -0.077, 0.015, 0, 0, 10);
    stroke(0.091, 0.085, 0.014, 0.127 - 0.044 * beat, 0.014, -0.055, 0.046, 0.021, 0.005, 14);
    for (let j = 0; j < 4; j++) {
      const x = -0.176 + j * 0.09;
      const step = 0.029 * Math.sin(phase + j * 2.7) + 0.035 * pulse;
      stroke(x, -0.004, x - 0.023, -0.088, x + step, -0.194 + Math.abs(step), 0.035, 0.004, 0.021, 13);
      stroke(
        x + step,
        -0.194 + Math.abs(step),
        x + step + 0.02,
        -0.2 + Math.abs(step),
        x + step + 0.036,
        -0.2 + Math.abs(step),
        0.016,
        0,
        0,
        6,
      );
    }
    stroke(-0.167, 0.067, -0.254, 0.064, -0.259 - 0.029 * beat, -0.114, 0.011, 0, 0.003, 14);
    flick(0.259, 0.024 + curl, -0.16, 0.47);
  } else if (kind === 29) {
    // Starfish. A ripple rolls around the five independently curled rays.
    for (let i = 0; i < 5; i++) {
      const a = i * 1.256637 + 0.19 * Math.sin(phase * 0.41);
      const x = Math.sin(a),
        y = Math.cos(a);
      const bend = 0.052 * Math.sin(phase + i * 1.25) + 0.045 * pulse;
      const r = 0.249 + 0.018 * Math.sin(phase * 0.84 + i * 2.51) + 0.022 * echo;
      stroke(0, 0, x * 0.123 - y * bend, y * 0.123 + x * bend, x * r + y * bend, y * r - x * bend, 0.049, 0.008, 0.003, 19);
      stroke(
        0.011 * x,
        0.011 * y,
        x * 0.109 + y * 0.044,
        y * 0.109 - x * 0.044,
        x * 0.186 + y * bend * 0.27,
        y * 0.186 - x * bend * 0.27,
        0.035,
        0.01,
        0,
        13,
      );
      bead(x * r + y * bend, y * r - x * bend, 0.007 + 0.004 * bright);
      if (i % 2 === 0) flick(x * r + y * bend, y * r - x * bend, x * 0.32, y * 0.32);
    }
  } else if (kind === 30) {
    // Snail. A spiral shell rides a slow crawling wave.
    const feel = 0.027 * Math.cos(phase) + 0.034 * pulse;
    stroke(-0.307, -0.145, -0.079, -0.219, 0.189, -0.147, 0.001, 0.028, 0.025, 23);
    stroke(0.077, -0.16, 0.194, -0.181, 0.203, 0.019 + feel, 0.023, 0.024, 0.027, 16);
    bead(0.206, 0.017 + feel, 0.038);
    for (let s = -1; s <= 1; s += 2) {
      const x = 0.21 + s * (0.061 + 0.028 * echo);
      stroke(0.205, 0.027 + feel, 0.21 + s * 0.025, 0.083 + feel, x, 0.122 + feel, 0.009, 0, 0.003, 11);
      bead(x, 0.122 + feel, 0.013);
      flick(x, 0.122 + feel, 0.11 * s, 0.38);
    }
    const roll = 0.17 * Math.sin(phase * 0.75) + 0.17 * echo;
    let x = 0.019,
      y = -0.143;
    for (let j = 1; j <= 12; j++) {
      const a = j * 0.937 - 0.96 + roll,
        r = 0.184 - j * 0.0138;
      const u = -0.069 + r * Math.cos(a),
        v = 0.032 + r * Math.sin(a);
      const m = (r + 0.007) / 0.892;
      stroke(
        x,
        y,
        -0.069 + m * Math.cos(a - 0.468),
        0.032 + m * Math.sin(a - 0.468),
        u,
        v,
        0.031 - 0.0016 * j,
        0,
        0.029 - 0.0016 * j,
        9,
        0.017 * j,
      );
      x = u;
      y = v;
    }
  } else if (kind === 31) {
    // Bee. Stagger the wing pair above the striped abdomen.
    const buzz = 0.046 * Math.sin(phase * 3.1) + 0.042 * pulse;
    stroke(-0.092, -0.041, -0.023, 0.008, 0.089, 0.009, 0.024, 0.036, 0.034, 14);
    stroke(-0.207, -0.093, -0.126, -0.038, -0.079, -0.036, 0.004, 0.004, 0.009, 11);
    bead(0.132, 0.024, 0.047);
    for (let i = 0; i < 3; i++) {
      const x = -0.108 - 0.041 * i,
        y = -0.048 - 0.022 * i;
      stroke(x - 0.02, y + 0.053, x + 0.026, y, x + 0.011, y - 0.051 + 0.009 * i, 0.005, 0.013, 0, 11);
      stroke(0.053 - 0.051 * i, -0.023, 0.068 - i * 0.081, -0.11, 0.106 - 0.084 * i, -0.145 + 0.034 * echo, 0.008, 0.003, 0.001, 10);
    }
    stroke(-0.182, -0.088, -0.214, -0.11, -0.258, -0.121, 0.014, 0.003, 0, 9);
    for (let s = -1; s <= 1; s += 2) {
      const x = -0.055 + s * 0.133,
        y = 0.211 + s * buzz;
      stroke(0.01, 0.021, x - 0.088, y * 0.71, x, y, 0.008, 0.008, 0.012, 14);
      stroke(0.01, 0.021, x + 0.079, y * 1.19, x, y, 0.014, 0.012, 0.011, 14);
      stroke(0.149, 0.051, 0.207, 0.142, 0.239 + 0.024 * s, 0.09 + 0.025 * s, 0.005, 0, 0.002, 10);
      flick(x, y, s * 0.22, 0.28);
    }
  } else if (kind === 32) {
    // Sea lion. A balancing droplet hangs over the upturned nose.
    const nose = 0.129 + 0.022 * Math.sin(phase) + 0.034 * pulse;
    stroke(-0.18, -0.152, 0.061, -0.199, 0.087, 0.038, 0.019, 0.071, 0.036, 24);
    stroke(0.069, -0.064, 0.141, 0.02, 0.109, nose - 0.042, 0.04, 0.021, 0.031, 15);
    stroke(0.107, nose - 0.057, 0.134, nose - 0.016, 0.179, nose, 0.033, 0.005, 0.009, 10);
    bead(0.177, nose, 0.012);
    bead(0.186, nose + 0.064 + 0.054 * echo, 0.042);
    for (let s = -1; s <= 1; s += 2) {
      const x = -0.257 + s * 0.034,
        y = -0.121 + s * 0.058 + 0.049 * echo;
      stroke(-0.149, -0.151, -0.22, -0.13 + s * 0.044, x, y, 0.018, 0.011, 0.001, 13);
      stroke(0.03, -0.08, 0.102, -0.199, 0.182 + s * 0.066, -0.192 - s * 0.033 + 0.02 * pulse, 0.023, 0.01, 0, 15);
      stroke(0.148, nose - 0.022, 0.179, nose - 0.039, 0.236, nose - 0.041 + s * 0.017, 0.004, 0, 0, 8);
      flick(x, y, -0.16, 0.39);
    }
  } else if (kind === 33) {
    // Windswept bonsai. The roots stay put as the crown leans.
    const wind = 0.024 * Math.sin(phase * 0.72) + pulse * 0.021;
    stroke(0.013, -0.179, -0.109, -0.097, 0.013, 0.013, 0.044, 0.008, 0.024, 16);
    stroke(0.013, 0.013, 0.103, 0.119, 0.021 + wind, 0.219, 0.024, 0.002, 0.006, 13);
    for (let s = -1; s <= 1; s += 2) {
      stroke(0, -0.153, 0.038 * s, -0.228, 0.226 * s, -0.225, 0.03, 0.008, 0, 13);
      stroke(0.044 * s, -0.201, 0.077 * s, -0.203, 0.107 * s, -0.264, 0.01, 0, 0, 7);
    }
    for (let i = 0; i < 4; i++) {
      const s = i % 2 ? 1 : -1;
      const x = i === 3 ? 0.025 + wind : s * (0.174 - 0.023 * i) + wind;
      const y = 0.004 + i * 0.074 + 0.015 * Math.sin(phase * 0.82 - i) + 0.018 * echo;
      const w = i === 3 ? 0.105 : 0.088;
      const joint = i < 2 ? -0.041 + 0.028 * i : 0.046;
      stroke(joint, y - 0.098, x, y - 0.088, x, y, 0.015, 0.001, 0.006, 9);
      stroke(x - w, y - 0.013, x - 0.022, y + 0.059, x + w, y, 0.003, 0.033, 0.001, 12, 0.06);
      stroke(x - w * 0.77, y - 0.01, x, y - 0.027, x + w * 0.68, y - 0.006, 0.005, 0.012, 0, 8, 0.12);
      bead(x - w * 0.62, y + 0.035, 0.012 + 0.006 * bright);
    }
  } else if (kind === 34) {
    // Maple leaf. The five lobes fold on their veins.
    const fold = 0.84 + 0.16 * opening + 0.082 * pulse;
    stroke(0, -0.102, 0.021, -0.212, -0.077, -0.287, 0.014, 0.002, 0, 13);
    for (let i = -2; i <= 2; i++) {
      const u = Math.abs(i),
        a = i * 0.806;
      const dx = Math.sin(a) * fold,
        dy = Math.cos(a);
      const r = 0.385 - 0.065 * u + 0.014 * Math.sin(phase + i * 0.8) + 0.014 * beat;
      const x = dx * r,
        y = dy * r - 0.109;
      stroke(0, -0.109, x * 0.57, y * 0.47 - 0.059, x, y, 0.013, 0.032, 0, 16);
      for (let s = -1; s <= 1; s += 2) {
        const edge = 0.084 - 0.014 * u + 0.013 * echo;
        stroke(
          0.28 * x,
          0.28 * r * dy - 0.109,
          0.64 * x + s * dy * edge,
          0.57 * r * dy - 0.109 - s * dx * edge,
          0.73 * x + s * dy * edge,
          0.73 * r * dy - 0.109 - s * dx * edge,
          0.022,
          0.021,
          0,
          9,
          0.065,
        );
      }
    }
    flick(0, 0.248, 0.085, 0.38);
  } else if (kind === 35) {
    // Mountain range with ink washes on the shaded faces.
    const dawn = 0.017 * Math.sin(phase * 0.56) + 0.029 * echo;
    bead(0.167, 0.144 + dawn, 0.048 + 0.012 * beat);
    for (let i = -1; i <= 1; i++) {
      const x = 0.151 * i - 0.026;
      const y = (i ? 0.087 - 0.035 * i : 0.227) + 0.023 * Math.sin(phase * 0.67 + i) + 0.026 * pulse;
      const w = i ? 0.119 : 0.191;
      for (let s = -1; s <= 1; s += 2) {
        const side = x + s * w;
        if (i * s < 0) continue;
        stroke(x, y, x + s * w * 0.48, y * 0.34 - 0.062, side, -0.151, 0.006, s > 0 ? 0.031 : 0.007, 0, 15);
        stroke(x, y, x + s * w * 0.27, -0.071, side - s * 0.058, -0.125, 0.003, s > 0 ? 0.017 : 0.003, 0, 12);
      }
      if (i) {
        stroke(x, y, x - i * 0.027, y - 0.031, x - i * 0.073, y - 0.11, 0.004, 0.014, 0, 9);
      } else {
        stroke(x, y, x + 0.016, y - 0.078, x + 0.002, y - 0.108, 0.01, 0.004, 0, 9);
        stroke(x + 0.002, y - 0.108, x - 0.02, y - 0.078, x - 0.028, y - 0.062, 0.004, 0.002, 0, 5);
      }
    }
    stroke(-0.285, -0.168, -0.032, -0.139, 0.284, -0.159, 0.003, 0.014, 0, 16, 0.21);
    stroke(0.191, -0.213, -0.11, -0.184, -0.231, -0.227, 0.001, 0.005, 0, 12, 0.29);
  } else if (kind === 36) {
    // A rolling breaker. The lip plunges after the crest rises.
    const crest = 0.155 + 0.019 * Math.sin(phase * 0.89) + 0.035 * pulse;
    const lip = 0.182 + 0.026 * Math.sin(phase * 0.89 - 1) + 0.038 * echo;
    stroke(-0.302, -0.161, -0.147, -0.151, -0.087, 0.052, 0.002, 0.036, 0.054, 19);
    stroke(-0.087, 0.052, -0.014, crest + 0.091, lip, crest - 0.043, 0.054, 0.021, 0.015, 18);
    stroke(lip, crest - 0.043, lip + 0.048, 0.033, lip - 0.021, 0.019 - 0.047 * echo, 0.016, 0.009, 0, 11);
    stroke(0.066, crest - 0.027, -0.131, -0.011, 0.095, -0.128, 0.029, 0.018, 0.034, 20);
    stroke(-0.217, -0.159, 0.029, -0.124, 0.303, -0.155, 0.017, 0.041, 0, 20);
    stroke(-0.258, -0.227, 0.067, -0.178, 0.255, -0.233, 0.002, 0.007, 0, 16);
    for (let i = 0; i < 4; i++) {
      const x = 0.068 + 0.054 * i,
        y = crest + 0.048 - 0.026 * i + 0.018 * Math.sin(phase + i);
      stroke(-0.074 + 0.028 * i, crest - 0.09, 0.02 + 0.037 * i, y + 0.036, x, y - 0.039 * i, 0.012, 0.002, 0, 12, 0.09);
      bead(x + 0.013, y + 0.024, 0.012 - 0.001 * i);
    }
    flick(lip, 0.059, 0.139, 0.42);
  } else if (kind === 37) {
    // Mushroom. A flexing cap lifts the gills and releases spores.
    const tip = 0.228 + 0.026 * pulse + 0.017 * Math.sin(phase);
    const lean = 0.027 * Math.sin(phase * 0.74);
    stroke(-0.016, -0.228, 0.052 + lean, -0.161, 0, -0.021, 0.038, 0.023, 0.024, 16);
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.231 + 0.024 * echo),
        y = 0.011 + 0.017 * s * variation;
      stroke(lean, tip, x * 0.71, tip + 0.007, x, y, 0.033, 0.016, 0.009, 19);
      stroke(x, y, x * 0.55, -0.076, 0, -0.032, 0.009, 0.012, 0.008, 14);
      stroke(x, y, x * 0.42, 0.056, 0, 0.019, 0.008, 0.003, 0.008, 13);
      for (let i = 1; i <= 3; i++) stroke(0, 0.009, x * i * 0.19, 0.007, x * i * 0.23, -0.032, 0.006, 0.003, 0, 6);
      bead(lean + s * 0.068, 0.123 + 0.025 * s, 0.028);
      bead(lean + s * 0.134, 0.082, 0.014);
      flick(x, y, s * 0.112, 0.45);
      stroke(0, -0.228, 0.084 * s, -0.202, 0.184 * s, -0.255, 0.02, 0.004, 0, 12);
    }
    bead(lean, 0.074, 0.016 + 0.008 * bright);
  } else if (kind === 38) {
    // Pine cone. The overlapping scales fan out in rows.
    const fan = 0.89 + 0.11 * opening + 0.082 * beat;
    stroke(0.032, -0.271, -0.018, -0.255, 0, -0.161, 0.007, 0.01, 0.023, 10);
    stroke(0, -0.189, 0, 0.043, 0, 0.254, 0.028, 0.03, 0, 16);
    for (let i = 0; i < 6; i++) {
      const y = -0.181 + 0.069 * i;
      const w = (0.166 - 0.012 * (i - 2) * (i - 2)) * fan;
      const h = 0.085 + 0.02 * Math.sin(phase - i * 0.54) + 0.022 * echo;
      for (let s = -1; s <= 1; s += 2) {
        stroke(0, y, s * w * 0.88, y - 0.016, s * w, y + h, 0.012, 0.017, 0, 8, 0.04 * i);
        stroke(0, y + 0.024, s * w * 0.39, y + 0.029, s * w * 0.52, y + 0.095, 0.009, 0.009, 0, 5, 0.04 * i);
      }
    }
    bead(0.034, 0.256, 0.009);
    bead(0.058, 0.271, 0.005);
  } else if (kind === 39) {
    // Dandelion. A gust lifts seeds off one side of the crown.
    const bend = 0.024 * Math.sin(phase * 0.68) + 0.01 * pulse;
    stroke(-0.107, -0.289, 0.033 + bend, -0.172, bend, 0.065, 0.008, 0.004, 0.005, 18);
    bead(bend, 0.065, 0.033);
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI) / 7 + 0.081 * Math.sin(phase * 0.61);
      const dx = Math.cos(a),
        dy = Math.sin(a);
      const r = 0.162 + 0.014 * Math.sin(phase + i * 1.63) + 0.015 * beat;
      const gust = i < 3 ? 0.041 + 0.012 * echo : 0;
      const x = bend + dx * r + gust,
        y = 0.065 + dy * r + gust * 0.29;
      stroke(bend + 0.98 * gust, 0.065 + 0.62 * gust, x * 0.59 + bend * 0.41 - dy * 0.018, y * 0.55 + 0.03, x, y, 0.006, 0, 0.002, 6);
      for (let s = -1; s <= 1; s += 2) {
        stroke(x, y, x + dx * 0.02, y + dy * 0.02, x + dx * 0.023 + dy * 0.028 * s, y + dy * 0.023 - dx * 0.028 * s, 0.005, 0.003, 0, 3);
      }
    }
  } else if (kind === 40) {
    // Thundercloud. The bolt forks under a swelling bank of clouds.
    const rise = 0.025 * Math.sin(phase * 0.8) + 0.027 * beat;
    const fork = 0.039 * pulse;
    stroke(-0.094, 0.139, -0.047, 0.298 + rise, 0.068, 0.179, 0.038, 0.041, 0.045, 15);
    stroke(-0.088, 0.123, -0.259, 0.187, -0.231, 0.051, 0.041, 0.017, 0.024, 16);
    stroke(0.047, 0.16, 0.207, 0.19, 0.228, 0.076, 0.044, 0.026, 0.032, 17);
    stroke(-0.235, 0.046, -0.024, 0.023, 0.234, 0.063, 0.021, 0.015, 0.029, 22);
    stroke(-0.167, 0.081, 0, 0.139, 0.161, 0.071, 0.016, 0.028, 0.024, 13);
    stroke(0.026, 0.08, -0.03, 0.026, -0.074, -0.076, 0.05, 0.002, 0.006, 11);
    stroke(-0.074, -0.076, 0, -0.058, 0.061, -0.044, 0.006, 0.004, 0.021, 9);
    stroke(0.062, -0.044, -0.002, -0.167, -0.121 + fork, -0.297, 0.021, 0.006 + strike * 0.016, 0, 16);
    stroke(0.023, -0.113, 0.081, -0.125, 0.167 + fork, -0.211, 0.008, 0, 0, 12);
    for (let i = -2; i <= 2; i++) {
      if (!i) continue;
      const x = 0.091 * i,
        y = -0.054 - 0.06 * echo + 0.025 * Math.sin(phase + i);
      stroke(x + 0.021, -0.007, x, y * 0.68, x - 0.009, y, 0.001, 0.005, 0.004, 7);
      bead(x - 0.028, y - 0.052, 0.009);
    }
  } else if (kind === 41) {
    // Saturn. The far arc vanishes behind the planet.
    const slope = 0.31 + 0.12 * Math.sin(phase * 0.64) + 0.09 * pulse;
    const ring = 0.277 + 0.025 * echo;
    for (let s = -1; s <= 1; s += 2) {
      const x = s * ring,
        y = x * slope;
      stroke(0, 0.162, s * 0.149, 0.154, s * 0.162, 0, 0.027, 0.016, 0.018, 18);
      stroke(s * 0.162, 0, s * 0.153, -0.157, 0, -0.162, 0.018, 0.008, 0.019, 17);
      stroke(0, -0.084, x * 0.96, y - 0.092, x, y, 0.015, 0.006, 0.003, 21);
      stroke(x, y, x * 0.98, y + 0.064, s * 0.151, 0.073 + s * 0.151 * slope, 0.004, 0.008, 0.004, 12);
      stroke(0, -0.126, x * 0.92, y * 0.92 - 0.124, x, y - 0.029, 0.002, 0.003, 0, 14);
    }
    const a = phase * 0.48;
    bead(0.248 * Math.cos(a), 0.237 * Math.sin(a), 0.016 + 0.009 * bright);
    bead(-0.19, 0.202, 0.007);
  } else if (kind === 42) {
    // A waxing crescent with a pulsing four-point star.
    const horn = 0.117 + 0.042 * Math.sin(phase * 0.58) + 0.018 * pulse;
    for (let s = -1; s <= 1; s += 2) {
      const y = s * (0.241 + 0.014 * echo);
      stroke(-0.157, 0, -0.15, y * 1.19, horn, y, 0.069, 0.032, 0, 28);
      stroke(-0.1, 0, -0.108, y * 0.83, horn, y, 0.038, 0.003, 0, 22);
      stroke(-0.265, 0, -0.257, y * 0.71, -0.082, y * 1.08, 0.002, 0.005, 0, 15);
      const r = 0.082 + 0.031 * beat;
      stroke(0.133, 0.022, 0.133, 0.022 + s * r * 0.41, 0.133, 0.022 + s * r * 1.25, 0.026, 0, 0, 10);
      stroke(0.133, 0.022, 0.133 + s * r * 0.33, 0.022, 0.133 + s * r, 0.022, 0.022, 0, 0, 9);
      bead(0.227, s * 0.145, 0.008 + 0.005 * bright);
    }
  } else if (kind === 43) {
    // Comet. The ion tail bends more slowly than the dust stream.
    const drift = 0.031 * Math.sin(phase * 0.79) + 0.021 * pulse;
    const head = -0.136 - drift;
    bead(head, -0.112, 0.067 + 0.018 * beat);
    stroke(head - 0.093, -0.112, head - 0.095, -0.292, 0.012, -0.149, 0.009, 0.009, 0, 17);
    stroke(head - 0.093, -0.112, head - 0.105, -0.023, -0.106, -0.009, 0.009, 0.003, 0, 13);
    for (let i = 0; i < 6; i++) {
      const u = i * 0.2;
      const bend = 0.046 * Math.sin(phase * 0.94 - i * 0.53) + 0.036 * echo;
      const x = 0.074 + 0.211 * u + 0.021 * beat;
      const y = 0.254 - 0.194 * u + 0.024 * Math.cos(phase - i);
      stroke(head, -0.112, x * 0.26 - 0.11 + bend, -0.051 + 0.104 * (1 - u) + bend, x, y, 0.015, 0.025 - 0.003 * i, 0, 19, i * 0.041);
      bead(x - 0.027, y + 0.03, 0.011 - 0.001 * i);
    }
    flick(head - 0.054, -0.179, -0.131, 0.22);
  } else if (kind === 44) {
    // Six snow crystal arms, branching outward in two waves.
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + phase * 0.135;
      const x = Math.sin(a),
        y = Math.cos(a);
      const r = 0.252 + 0.017 * Math.sin(phase + i) + 0.022 * beat;
      stroke(0, 0, x * 0.114, y * 0.114, x * r, y * r, 0.017, 0.001, 0.005, 10);
      for (let j = 0; j < 2; j++) {
        const d = r * (0.28 + 0.28 * j),
          h = 0.042 + 0.015 * j + 0.015 * echo;
        for (let s = -1; s <= 1; s += 2) {
          stroke(
            x * d,
            y * d,
            x * (d + 0.034) - s * y * 0.021,
            y * (d + 0.034) + s * x * 0.021,
            x * (d + h) - s * y * h,
            y * (d + h) + s * x * h,
            0.012,
            0.002,
            0,
            5,
            0.08 * j,
          );
        }
      }
      bead(x * (r + 0.017), y * (r + 0.017), 0.009 + 0.004 * bright);
    }
  } else if (kind === 45) {
    // Flame. Two short tongues recoil around a long twisting tip.
    const lean = 0.055 * Math.sin(phase * 1.28) + 0.036 * pulse;
    const high = 0.249 + 0.038 * beat + 0.019 * Math.cos(phase);
    stroke(-0.071, -0.147, -0.163, -0.047, -0.019 + lean, 0.098, 0.032, 0.031, 0.029, 17);
    stroke(-0.019 + lean, 0.098, 0.063 + lean, 0.156, lean - 0.032, high, 0.029, 0.012, 0, 16);
    stroke(0.086, -0.093, 0.131, 0.056, lean - 0.032, high, 0.033, 0.026, 0, 22);
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.185 + 0.018 * Math.sin(phase * 1.7 + s) + 0.027 * echo);
      const y = 0.068 + 0.041 * s + 0.034 * beat;
      stroke(0, -0.239, x * 1.06, -0.195, x * 0.82, -0.071, 0.029, 0.03, 0.028, 17);
      stroke(x * 0.82, -0.071, x * 1.24, 0.014, x, y, 0.028, 0.007, 0, 12);
      stroke(0, -0.239, x * 0.72, -0.147, x * 0.43, -0.058, 0.026, 0.004, 0, 11);
      bead(x, y + 0.045, 0.012 + 0.004 * bright);
      flick(x, y, s * 0.143, 0.34);
    }
    stroke(0, -0.231, -0.059, -0.127, 0.027 - lean * 0.47, -0.021, 0.009, 0.025, 0, 15);
  } else if (kind === 46) {
    // Saguaro. Jointed arms bloom at different phases of the beat.
    const top = 0.211 + 0.019 * Math.sin(phase * 0.75) + 0.017 * beat;
    stroke(0, -0.233, 0, -0.062, 0, top, 0.033, 0.013, 0.046, 22);
    bead(0, top, 0.046);
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.166 + 0.014 * Math.sin(phase + s * 0.72) + 0.021 * echo);
      const y = -0.052 + 0.051 * s;
      const arm = y + 0.158 + 0.027 * beat;
      stroke(0, y, x * 0.94, y - 0.017, x, y + 0.056, 0.024, 0.002, 0.023, 15);
      stroke(x, y + 0.056, x, arm - 0.04, x, arm, 0.023, 0.005, 0.03, 10);
      bead(x, arm, 0.03);
      for (let j = -1; j <= 1; j++) {
        const bloom = 0.029 + 0.019 * bright + 0.014 * Math.sin(phase + j + s);
        stroke(x, arm + 0.016, x + 0.025 * j, arm + 0.038, x + bloom * j, arm + 0.071 - 0.021 * j * j, 0.006, 0.013, 0, 6);
      }
      for (let j = 0; j < 4; j++) {
        const h = 0.168 - 0.104 * j + 0.037 * s;
        stroke(0.021 * s, h, 0.051 * s, h + 0.004, 0.073 * s, h + 0.037, 0.009, 0, 0, 4);
      }
      stroke(0, -0.22, 0.123 * s, -0.202, 0.282 * s, -0.253, 0.021, 0.005, 0, 17);
    }
    bead(0.241, -0.214, 0.012);
    bead(0.263, -0.207, 0.006);
  } else if (kind === 47) {
    // Palm. Wind runs from the arched trunk into successive fronds.
    const wind = 0.031 * Math.sin(phase * 0.84) + 0.028 * pulse;
    const x = 0.04 + wind;
    stroke(-0.099, -0.225, -0.084, -0.006, x, 0.12, 0.028, 0, 0.012, 22);
    stroke(-0.252, -0.264, -0.117, -0.185, 0.186, -0.246, 0, 0.023, 0, 16);
    for (let s = -1; s <= 1; s += 2) {
      for (let i = 0; i < 4; i++) {
        const gust = 0.023 * Math.sin(phase * 1.16 + i * 0.84 - s) + 0.021 * echo;
        const tip = s * (0.269 - 0.047 * (i - 1) * (i - 1)) + 0.42 * wind;
        const y = 0.211 - 0.086 * i - 0.036 * (i === 0 ? 1 : 0) + gust;
        stroke(x, 0.12, tip * 0.71, 0.331 - 0.067 * i + gust, tip, y, 0.009, 0.021, 0, 13, 0.035 * i);
        stroke(x, 0.12, tip * 0.61, 0.267 - 0.056 * i + gust, tip * 0.92, y - 0.035, 0.008, 0.008, 0, 5, 0.05 * i);
      }
      bead(x + 0.026 * s, 0.088, 0.024);
    }
    flick(0.117, -0.237, 0.32, 0.294);
  } else if (kind === 48) {
    // A falling droplet. Concentric ripples widen with the delayed beat.
    const fall = 0.035 * Math.sin(phase) + 0.048 * pulse;
    const tip = 0.243 - 0.74 * fall;
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.092 + 0.021 * echo);
      stroke(0, -0.047 - fall, x, -0.051 - fall, x, 0.042 - fall, 0.027, 0.011, 0.029, 15);
      stroke(x, 0.042 - fall, x * 0.86, 0.102 - fall, 0, tip, 0.029, 0.006, 0, 16);
      stroke(0, 0.154 - fall, x * 0.49, 0.043 - fall, 0, -0.031 - fall, 0.006, 0.014, 0.017, 10);
      for (let i = 0; i < 2; i++) {
        const rim = s * (0.145 + i * 0.123 + 0.031 * echo);
        const h = 0.035 + 0.039 * i;
        stroke(0, -0.172 - h, rim, -0.172 - h, rim, -0.172, 0.011 - 0.004 * i, 0.003, 0.003, 12, 0.14 * i);
        stroke(0, -0.172 + h, rim, -0.172 + h, rim, -0.172, 0.004, 0.001, 0.003, 9, 0.14 * i);
      }
      const lift = 0.021 * Math.sin(phase + s) + 0.064 * beat;
      stroke(0.062 * s, -0.163, 0.126 * s, -0.11, 0.171 * s, -0.093 + lift, 0.009, 0.004, 0, 9);
      bead(0.19 * s, -0.061 + lift, 0.013);
      bead(0.207 * s, -0.032 + lift, 0.006);
    }
  } else if (kind === 49) {
    // Cutter. The jib fills just after the mainsail, the pennant last.
    const heel = 0.027 * Math.sin(phase * 0.83) + 0.025 * pulse;
    const mast = -0.027 + heel;
    stroke(-0.032, -0.141, -0.026, 0.092, mast, 0.262, 0.015, 0.003, 0.002, 19);
    stroke(-0.246, -0.107, -0.039, -0.175, 0.273, -0.089 + heel, 0.003, 0.011, 0, 19);
    stroke(-0.246, -0.107, -0.118, -0.292, 0.273, -0.089 + heel, 0.003, 0.029, 0, 21);
    for (let s = -1; s <= 1; s += 2) {
      const billow = 0.031 * Math.sin(phase + s * 0.64) + 0.045 * (s > 0 ? beat : echo);
      const x = -0.027 + s * (s > 0 ? 0.249 : 0.178) * (0.62 + 0.38 * opening);
      const y = -0.086 + s * heel;
      stroke(mast, 0.2 + s * 0.026, x + s * billow, 0.081, x, y, 0.005, 0.021, 0.001, 18);
      stroke(-0.03 + s * 0.03, -0.073, x * 0.65, -0.048, x, y, 0.023, 0.013, 0, 12);
      stroke(mast, 0.2 + s * 0.026, -0.036 + s * 0.061, 0.065, -0.03 + s * 0.03, -0.073, 0.003, 0.021, 0.018, 14);
    }
    stroke(mast, 0.247, -0.115, 0.212, -0.172, 0.25 + 0.032 * Math.sin(phase - 1), 0.018, 0.006, 0, 11);
    stroke(0.146, -0.206, -0.069, -0.261, -0.283, -0.19 - 0.018 * echo, 0.003, 0.007, 0, 17);
    flick(0.259, -0.082, 0.071, 0.58);
  } else if (kind === 50) {
    // Parasol. The scallops spread from the ferrule above a curled grip.
    const spread = (0.25 + 0.022 * pulse) * (0.63 + 0.37 * opening);
    const top = 0.203 + 0.013 * Math.sin(phase) + 0.013 * beat;
    stroke(0, -0.213, 0, 0.052, 0, top + 0.052, 0.012, 0.002, 0.003, 21);
    stroke(0, -0.21, 0, -0.276, 0.057, -0.271, 0.012, 0.004, 0.014, 9);
    stroke(0.057, -0.271, 0.122, -0.27, 0.101, -0.192, 0.014, 0.006, 0.003, 10);
    for (let s = -1; s <= 1; s += 2) {
      const x = s * spread,
        y = 0.016 + 0.017 * s * Math.sin(phase + 0.54) - 0.025 * echo;
      stroke(0, top, x * 0.85, top, x, y, 0.015, 0.025, 0.002, 19);
      stroke(0, top, x * 0.44, top - 0.036, x * 0.39, y, 0.014, 0.03, 0.004, 16);
      stroke(0, top - 0.012, x * 0.64, top - 0.026, x * 0.79, y + 0.039, 0.012, 0.021, 0, 13, 0.08);
      stroke(x * 0.39, y, x * 0.69, y + 0.067, x, y, 0.005, 0.007, 0.002, 11);
      stroke(0, 0.044, x * 0.23, 0.049, x * 0.39, y, 0.011, 0.002, 0.006, 9);
      bead(x, y - 0.025 - 0.024 * echo, 0.009);
      flick(x, y, s * 0.081, 0.063);
    }
  } else if (kind === 51) {
    // Demitasse. Three plumes unwind independently above the lip.
    stroke(-0.215, 0.024, -0.042, -0.067, 0.142, 0.024, 0.004, 0.014, 0.006, 17);
    stroke(-0.215, 0.024, -0.042, 0.089, 0.142, 0.024, 0.004, 0.005, 0.006, 17);
    stroke(-0.211, 0.022, -0.187, -0.203, -0.039, -0.163, 0.009, 0.031, 0.023, 17);
    stroke(0.14, 0.022, 0.111, -0.193, -0.039, -0.163, 0.008, 0.016, 0.023, 16);
    stroke(-0.19, -0.015, -0.128, -0.136, -0.009, -0.15, 0.011, 0.026, 0, 12);
    stroke(0.136, 0.008, 0.268, 0.062, 0.243, -0.025, 0.012, 0.008, 0.013, 11);
    stroke(0.243, -0.025, 0.214, -0.1, 0.092, -0.104, 0.013, 0.002, 0.008, 10);
    stroke(-0.278, -0.149, -0.079, -0.291, 0.241, -0.158, 0.001, 0.012, 0, 21);
    for (let i = -1; i <= 1; i++) {
      const drift = 0.036 * Math.sin(phase * 1.28 + i) + 0.022 * pulse;
      const x = -0.03 + 0.086 * i,
        h = 0.257 - 0.055 * i * i + 0.034 * beat;
      stroke(x, 0.07, x - 0.074 + drift, 0.112, x + drift, h * 0.66, 0.001, 0.012, 0.006, 11);
      stroke(x + drift, h * 0.66, x + 0.074 + drift, h * 0.86, x - drift, h, 0.006, 0.003, 0, 11);
      bead(x - drift, h + 0.017, 0.004 + 0.003 * bright);
    }
  } else if (kind === 52) {
    // Hot air balloon. The wicker basket lags the expanding ribs.
    const r = (0.183 + 0.026 * pulse) * (0.63 + 0.37 * opening);
    const swing = 0.045 * Math.sin(phase - 0.85) - 0.025 * echo;
    const h = 0.25 + 0.014 * beat;
    for (let s = -1; s <= 1; s += 2) {
      const x = s * r,
        foot = s * 0.057;
      stroke(0, h, x, h, x, 0.076, 0.022, 0.018, 0.014, 15);
      stroke(x, 0.076, x, -0.011, foot, -0.129, 0.014, 0.012, 0.005, 14);
      stroke(0, h, x, 0.149, foot * 0.59, -0.13, 0.011, 0.023, 0.006, 19);
      stroke(0, h, x * 0.23, 0.113, 0, -0.104, 0.014, 0.008, 0.003, 12);
      stroke(x, 0.076, x * 0.43, -0.024, 0, 0.07, 0.004, 0.005, 0.002, 10, 0.21);
      stroke(foot, -0.128, s * 0.036, -0.17, swing + s * 0.041, -0.217, 0.007, 0, 0.004, 9);
    }
    stroke(-0.064, -0.127, 0, -0.146, 0.064, -0.127, 0.004, 0.012, 0.004, 8);
    stroke(swing - 0.049, -0.211, swing, -0.302, swing + 0.049, -0.211, 0.008, 0.028, 0.008, 11);
    stroke(swing - 0.053, -0.214, swing, -0.211, swing + 0.053, -0.214, 0.007, 0.004, 0.007, 7);
  } else if (kind === 53) {
    // Acoustic guitar. Sweep the bouts around a diagonal neck.
    const bend = 0.018 * Math.sin(phase) + 0.022 * pulse;
    const head = 0.172 + bend;
    for (let s = -1; s <= 1; s += 2) {
      const waist = 0.065 + 0.009 * beat;
      const x = -0.078 - s * waist,
        y = -0.078 + s * waist;
      stroke(-0.187, -0.187, -0.192 - s * 0.167, -0.192 + s * 0.167, x, y, 0.024, 0.022, 0.009, 19);
      stroke(x, y, -0.021 - s * 0.137, -0.021 + s * 0.137, 0.034, 0.034, 0.009, 0.016, 0.018, 16);
      stroke(
        head + 0.028,
        0.225,
        head + 0.028 - s * 0.022,
        0.225 + s * 0.022,
        head + 0.028 - s * 0.044,
        0.225 + s * 0.044,
        0.009,
        0.001,
        0.003,
        6,
      );
      bead(head + 0.028 - s * 0.044, 0.225 + s * 0.044, 0.011);
      stroke(-0.023, -0.023, -0.05 - s * 0.046, -0.05 + s * 0.046, -0.077, -0.077, 0.004, 0.005, 0.004, 10);
      stroke(-0.139 - s * 0.025, -0.139 + s * 0.025, -0.022 + bend * 0.55 - s * 0.012, -0.011 + s * 0.012, head, 0.19, 0.003, 0, 0.003, 16);
    }
    stroke(0.022, 0.022, 0.09 + bend, 0.1, head, 0.19, 0.023, 0.001, 0.013, 15);
    stroke(head, 0.19, head + 0.05, 0.225, head + 0.066, 0.267, 0.013, 0.015, 0.004, 9);
    stroke(-0.18, -0.099, -0.145, -0.143, -0.099, -0.18, 0.005, 0.011, 0.005, 10);
    stroke(-0.228, -0.095, -0.17, -0.265, -0.068, -0.184, 0.006, 0.021, 0, 14);
  } else if (kind === 54) {
    // Bicycle. A rotating wet edge runs round each wheel.
    const bounce = 0.013 * Math.sin(phase * 1.7) + 0.018 * pulse;
    for (let s = -1; s <= 1; s += 2) {
      const hub = s * 0.161;
      bead(hub, -0.101, 0.013);
      for (let j = 0; j < 4; j++) {
        const a = phase * 0.67 + j * Math.PI * 0.5,
          x = 0.112 * Math.cos(a),
          y = 0.112 * Math.sin(a);
        stroke(hub + x, -0.101 + y, hub + x - y, -0.101 + y + x, hub - y, -0.101 + x, 0.007, j === 1 ? 0.009 : 0.003, 0.007, 9);
      }
    }
    const y = 0.096 + bounce;
    stroke(-0.161, -0.101, -0.103, -0.022, -0.074, y, 0.005, 0.005, 0.007, 12);
    stroke(-0.074, y, -0.049, -0.014, -0.017, -0.101, 0.007, 0.006, 0.005, 12);
    stroke(-0.017, -0.101, -0.103, -0.113, -0.161, -0.101, 0.005, 0.005, 0.005, 10);
    stroke(-0.08, y - 0.04, 0.012, y - 0.015, 0.098, 0.091, 0.005, 0.01, 0.004, 11);
    stroke(0.098, 0.091, 0.053, 0.006, -0.017, -0.101, 0.004, 0.006, 0.006, 12);
    stroke(0.161, -0.101, 0.112, -0.039, 0.078, 0.159 + bounce, 0.008, 0.005, 0.006, 15);
    stroke(0.078, 0.159 + bounce, 0.207, 0.19 + bounce, 0.156, 0.095, 0.006, 0.009, 0, 11);
    stroke(-0.148, y, -0.092, y - 0.006, -0.029, y + 0.009, 0.004, 0.013, 0, 8);
    bead(-0.017, -0.101, 0.023 + 0.008 * beat);
    stroke(-0.017, -0.101, -0.01, -0.13, 0.027, -0.156, 0.009, 0.002, 0.002, 7);
  } else if (kind === 55) {
    // Concert harp. Let the pluck travel from bass to treble.
    const crown = 0.215 + 0.019 * pulse;
    stroke(-0.215, 0.166, -0.182, -0.056, -0.174, -0.234, 0.015, 0.017, 0.007, 20);
    stroke(-0.174, -0.234, 0.063, -0.192, 0.213, crown, 0.023, 0.029, 0.003, 26);
    stroke(-0.22, 0.169, -0.157, 0.287, -0.022, 0.18, 0.011, 0.02, 0.012, 16);
    stroke(-0.022, 0.18, 0.119, 0.099, 0.213, crown, 0.012, 0.009, 0.008, 15);
    stroke(-0.253, -0.239, -0.171, -0.214, -0.031, -0.251, 0.002, 0.016, 0, 13);
    stroke(-0.216, 0.081, -0.306, 0.256, -0.167, 0.229, 0.003, 0.012, 0, 13);
    for (let j = 0; j < 7; j++) {
      const t = j / 7,
        x = -0.138 + t * 0.313;
      const y = 0.209 - 0.059 * Math.sin(t * 2.9);
      const low = -0.21 + t * (0.098 + t * 0.241);
      const pluck = (0.011 + 0.023 * strike) * Math.sin(phase * 2.5 - j * 0.99);
      stroke(x, low, x + pluck, (y + low) * 0.5, x, y, 0.003, 0.001, 0.002, 13 - j, 0.022 * j);
    }
    flick(0.213, crown, 0.208, 0.49);
  } else if (kind === 56) {
    // Paper plane. The centre fold holds as the far panel rocks.
    const wing = 0.022 * Math.sin(phase) + 0.026 * pulse;
    const x = 0.272,
      y = 0.177 + wing;
    stroke(-0.136, -0.042, 0.062, 0.032, x, y, 0.019, 0.008, 0.001, 20);
    stroke(-0.284, 0.034, -0.012, 0.107 + wing, x, y, 0.003, 0.009, 0.001, 24);
    stroke(-0.284, 0.034, -0.181, 0.009, -0.136, -0.042, 0.004, 0.021, 0.014, 12);
    stroke(-0.106, -0.072, 0.062, 0.064, x, y, 0.017, 0.003, 0.001, 19);
    stroke(-0.106, -0.072, -0.011, -0.14, 0.083, -0.208 - wing, 0.013, 0.02, 0.003, 15);
    stroke(0.083, -0.208 - wing, 0.197, 0.026, x, y, 0.005, 0.01, 0.001, 19);
    stroke(-0.136, -0.042, -0.136, -0.099, -0.113, -0.185, 0.018, 0.006, 0.002, 10);
    stroke(-0.113, -0.185, -0.088, -0.138, -0.043, -0.104, 0.002, 0.006, 0.003, 9);
    stroke(-0.144, -0.099, -0.221, -0.173, -0.29, -0.15 + 0.04 * echo, 0.003, 0.004, 0, 12, 0.19);
    stroke(-0.172, -0.083, -0.213, -0.11, -0.275, -0.096, 0.002, 0.003, 0, 9, 0.23);
    flick(-0.181, -0.123, -0.27, 0.14);
  } else if (kind === 57) {
    // Hourglass. Grains accelerate through the waist.
    const level = 0.123 + 0.035 * Math.sin(phase * 0.67) - 0.012 * echo;
    for (let s = -1; s <= 1; s += 2) {
      const y = s * 0.239;
      stroke(-0.195, y, 0, y * 1.03, 0.195, y, 0.003, 0.021, 0.003, 18);
      stroke(s * 0.154, 0.226, s * 0.147, 0.087, s * 0.018, 0, 0.009, 0.009, 0.004, 16);
      stroke(s * 0.018, 0, s * 0.164, -0.112, s * 0.154, -0.231, 0.004, 0.005, 0.01, 16);
      stroke(0, 0.019, 0.022 * s, level * 0.87, s * level * 0.79, level, 0.004, 0.021, 0.002, 11);
      stroke(0, -0.16, s * 0.046, -0.216, s * 0.14, -0.217, 0.019, 0.02, 0.004, 11);
    }
    stroke(-level * 0.78, level, 0, level - 0.02, level * 0.78, level, 0.004, 0.012, 0.004, 13);
    stroke(0, 0.022, 0, level * 0.7, 0, level - 0.013, 0.004, 0.013, 0.008, 10);
    stroke(0, 0.022, 0.005 * pulse, -0.026, 0, -0.059, 0.007, 0.002, 0, 9);
    for (let i = 0; i < 4; i++) {
      const t = (phase * 0.73 + i * 0.25) % 1;
      bead(0.005 * Math.sin(i + phase), -0.04 - 0.113 * t * t, 0.005 + 0.004 * beat);
    }
  } else if (kind === 58) {
    // Headphones. The cushions compress, then the lead swings free.
    const thump = 0.027 * pulse;
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.201 + thump);
      stroke(0, 0.239, x, 0.245, x, -0.036, 0.016, 0.017, 0.007, 23);
      stroke(0, 0.189, x * 0.76, 0.202, x * 0.82, 0.061, 0.003, 0.008, 0, 15);
      stroke(0.154 * s + thump * s, 0.01, x * 0.76, -0.069, x * 0.65, -0.159, 0.019, 0.022, 0.015, 15);
      stroke(x, 0.004, x * 1.35, -0.091, x * 0.79, -0.157, 0.01, 0.021, 0.007, 15);
      stroke(x, 0.024, x * 0.91, -0.069, x * 0.7, -0.157, 0.004, 0.002, 0.003, 10);
      bead(x, -0.067, 0.01 + 0.006 * beat);
    }
    const cord = 0.061 * Math.sin(phase - 0.9) + 0.033 * echo;
    stroke(0.147, -0.151, 0.127, -0.258, cord, -0.249, 0.011, 0.002, 0.006, 13);
    stroke(cord, -0.249, -0.137, -0.21, -0.19, -0.293, 0.006, 0.003, 0, 14);
  } else if (kind === 59) {
    // Crown. Side points fan out from the curved band.
    const h = 0.208 + 0.04 * beat;
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.235 + 0.024 * pulse) * (0.62 + 0.38 * opening);
      const y = 0.114 + 0.021 * Math.sin(phase + s);
      stroke(0, h, s * 0.08, -0.126, x, y, 0.005, 0.028, 0.002, 24);
      stroke(x, y, x * 0.83, -0.006, 0.17 * s, -0.136, 0.003, 0.026, 0.008, 17);
      stroke(0.17 * s, -0.136, 0.081 * s, -0.174, 0, -0.165, 0.008, 0.015, 0.01, 11);
      stroke(0.17 * s, -0.181, 0.097 * s, -0.213, 0, -0.211, 0.002, 0.006, 0.004, 10);
      stroke(0, h, 0.019 * s, 0.017, 0.118 * s, -0.117, 0.005, 0.023, 0, 18);
      bead(x, y + 0.019, 0.016 + 0.004 * bright);
      bead(0.081 * s, -0.104, 0.013);
      flick(x, y, s * 0.087, 0.53);
    }
    bead(0, h + 0.022, 0.019);
    stroke(0, 0.082, 0, 0.011, 0, -0.116, 0.01, 0.015, 0.003, 12);
  } else if (kind === 60) {
    // Gramophone. Open the flared horn above a spinning record.
    const h = 0.24 + 0.027 * pulse;
    stroke(-0.173, -0.122, -0.299, 0.021, -0.11, 0.062, 0.007, 0.02, 0.014, 17);
    stroke(-0.11, 0.062, 0.008, 0.088, 0.062, h, 0.014, 0.028, 0.008, 15);
    stroke(-0.11, 0.062, 0.018, -0.019, 0.253, 0.023, 0.014, 0.018, 0.006, 18);
    stroke(0.062, h, 0.272, h, 0.253, 0.023, 0.008, 0.017, 0.005, 16);
    stroke(0.062, h, 0.038, 0.044, 0.253, 0.023, 0.008, 0.024, 0.005, 17);
    stroke(0.071, h - 0.032, 0.156, 0.205, 0.168, 0.132, 0.002, 0.009, 0, 9);
    stroke(-0.2, -0.144, 0.017, -0.064, 0.213, -0.144, 0.007, 0.008, 0.006, 17);
    stroke(-0.2, -0.144, 0, -0.207, 0.213, -0.144, 0.007, 0.018, 0.006, 17);
    stroke(-0.209, -0.217, 0, -0.258, 0.219, -0.217, 0.003, 0.021, 0.003, 17);
    for (let s = -1; s <= 1; s += 2) stroke(0.182 * s, -0.147, 0.18 * s, -0.183, 0.173 * s, -0.219, 0.009, 0.009, 0.008, 8);
    stroke(-0.191, -0.089, -0.014, -0.023, 0.047, -0.134, 0.007, 0.004, 0.003, 13);
    bead(0.13 * Math.sin(phase * 1.61), -0.144 + 0.022 * Math.cos(phase * 1.61), 0.012);
    flick(0.251, 0.029, 0.099, 0.6);
  } else if (kind === 61) {
    // Diamond kite with a rippling string and two knotted bows.
    const sway = 0.044 * Math.sin(phase - 0.76) + 0.032 * pulse;
    const tail = -0.14 + sway;
    stroke(0, 0.269, 0.032, 0.097, 0, -0.117, 0.005, 0.01, 0.008, 19);
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.177 + 0.023 * beat),
        y = 0.132 + s * sway * 0.61;
      stroke(0, 0.269, x * 0.38, 0.213, x, y, 0.005, 0.013, 0.003, 14);
      stroke(x, y, x * 0.43, 0.037, 0, -0.117, 0.003, 0.017, 0.004, 15);
      stroke(0.014, 0.146, x * 0.64, 0.162, x, y, 0.009, 0.003, 0.003, 10);
      stroke(0.008, -0.099, x * 0.25, 0.052, x * 0.91, y, 0.002, s > 0 ? 0.022 : 0.004, 0, 13);
      stroke(0.066, -0.184, 0.101, -0.184 + s * 0.037, 0.124, -0.18 + s * 0.033, 0.003, 0.013, 0, 9);
      stroke(tail, -0.224, tail - 0.04, -0.211 + s * 0.024, tail - 0.057, -0.22 + s * 0.032, 0.002, 0.009, 0, 8);
    }
    stroke(0, -0.117, 0.114, -0.142, 0.066, -0.184, 0.008, 0.002, 0.005, 11);
    stroke(0.066, -0.184, 0.02, -0.231, tail, -0.224, 0.005, 0.002, 0.004, 12);
    stroke(tail, -0.224, tail - 0.036, -0.236, tail + 0.023, -0.297, 0.004, 0.002, 0, 9);
  } else if (kind === 62) {
    // Venetian mask with swept brows and a trailing ribbon.
    const tilt = 0.023 * Math.sin(phase) + 0.017 * pulse;
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.257 + 0.024 * pulse),
        y = 0.122 + s * tilt;
      stroke(0, 0.041, x * 0.46, 0.163, x, y, 0.022, 0.026, 0, 17);
      stroke(x, y, x * 0.85, -0.179, x * 0.37, -0.081, 0.002, 0.025, 0.014, 18);
      stroke(x * 0.37, -0.081, x * 0.27, -0.054, 0, -0.117, 0.014, 0.015, 0.004, 9);
      stroke(0.014 * s, 0.027, 0.128 * s, 0.109, x * 0.84, 0.054, 0.007, 0.017, 0.008, 12);
      stroke(0.014 * s, 0.027, 0.111 * s, -0.098, x * 0.84, 0.054, 0.007, 0.012, 0.008, 12);
      stroke(x * 0.53, 0.112, x * 0.88, 0.123, x * 0.82, y + 0.081, 0.009, 0.007, 0, 10);
      bead(0.109 * s, -0.123, 0.013 + 0.005 * bright);
      bead(0.109 * s, -0.159 - 0.016 * echo, 0.007);
    }
    stroke(0, 0.064, 0, -0.014, 0, -0.115, 0.023, 0.003, 0.006, 10);
    stroke(0.226, 0.011, 0.273, -0.183, 0.154 + tilt, -0.256, 0.005, 0.013, 0, 17);
  } else if (kind === 63) {
    // Drum. The sticks rebound at staggered intervals.
    const hit = 0.054 * beat;
    stroke(-0.217, 0.011, 0, 0.119, 0.217, 0.011, 0.007, 0.006, 0.007, 16);
    stroke(-0.217, 0.011, 0, -0.094, 0.217, 0.011, 0.007, 0.015, 0.007, 15);
    stroke(-0.217, -0.159, 0, -0.274, 0.217, -0.159, 0.006, 0.018, 0.006, 16);
    for (let s = -1; s <= 1; s += 2) {
      const y = 0.083 - (s < 0 ? hit : 0.054 * echo);
      stroke(s * 0.217, 0.011, s * 0.211, -0.074, s * 0.217, -0.159, 0.007, 0.011, 0.006, 11);
      stroke(0.069 * s, y, 0.159 * s, 0.172, 0.239 * s, 0.227 + 0.04 * pulse, 0.009, 0.005, 0.002, 14);
      bead(0.069 * s, y, 0.019);
      stroke(0.039 * s, y + 0.032, 0.045 * s, y + 0.076, 0.012 * s, y + 0.111 + 0.027 * strike, 0.004, 0.005, 0, 8);
      for (let j = 0; j < 2; j++) {
        const x = s * 0.103 * j,
          bottom = -0.211 + 0.022 * j;
        stroke(x, -0.047 + 0.01 * j, x + s * 0.026, -0.126, x + s * 0.052, bottom, 0.004, 0.002, 0.007, 9);
        stroke(x + s * 0.052, bottom, x + s * 0.076, -0.131, x + s * 0.103, -0.041 + 0.045 * j, 0.007, 0.002, 0.004, 9);
      }
    }
  } else if (kind === 64) {
    // Open book. Pages rise from the gutter in a travelling curl.
    stroke(0, -0.164, 0, -0.043, 0, 0.085, 0.014, 0.004, 0.003, 13);
    for (let s = -1; s <= 1; s += 2) {
      const x = s * 0.261;
      stroke(0, -0.167, x * 0.48, -0.101, x, -0.149, 0.014, 0.015, 0, 14);
      stroke(0, -0.131, x * 0.46, -0.054, x * 0.94, -0.106, 0.005, 0.005, 0.003, 12);
      stroke(x * 0.94, -0.106, x * 0.93, -0.016, x * 0.94, 0.109, 0.003, 0.006, 0.003, 13);
      stroke(0, 0.067, x * 0.34, 0.154, x * 0.94, 0.109, 0.006, 0.011, 0.003, 14);
      const wave = 0.037 * Math.sin(phase + s * 1.22) + 0.028 * pulse;
      const tip = s * (0.143 - wave),
        y = 0.207 + wave;
      stroke(0, 0.068, 0.071 * s, 0.183, tip, y, 0.009, 0.009, 0.003, 12);
      stroke(tip, y, tip * 0.94, 0.056, tip * 1.12, -0.055, 0.003, 0.017, 0.002, 13);
      stroke(0, -0.124, tip * 0.44, -0.051, tip * 1.12, -0.055, 0.005, 0.008, 0.002, 9);
    }
  } else if (kind === 65) {
    // MegaMarkIcon, Figma 1226:2980. Trace the centre of its variable
    // width stroke from the note head, through both crests to the fine tip.
    const nod = 0.009 * Math.sin(phase) + 0.013 * pulse;
    const crest = 0.235 + 0.014 * beat;
    const tail = 0.071 + 0.024 * echo + 0.013 * Math.sin(phase - 0.9);
    stroke(-0.235, -0.19 + nod, -0.188, -0.16 + nod, -0.125, -0.16 + nod, 0.052, 0.03, 0.046, 20);
    stroke(-0.227, -0.206 + nod, -0.145, -0.245 + nod, -0.085, -0.107, 0.031, 0.023, 0.027, 16);
    stroke(-0.088, -0.133 + nod, -0.072, 0.014, -0.046, 0.135, 0.031, 0, 0.027, 24);
    stroke(-0.046, 0.135, -0.012, 0.272, 0.024, crest, 0.027, 0.001, 0.031, 16, 0.06);
    stroke(0.024, crest, 0.059, 0.212, 0.057, 0.068, 0.031, 0, 0.027, 19, 0.08);
    stroke(0.057, 0.068, 0.059, -0.029, 0.13, 0.093, 0.027, 0.002, 0.023, 17, 0.24);
    stroke(0.13, 0.093, 0.184, 0.198, 0.197, 0.133, 0.023, 0.005, 0.021, 13, 0.22);
    stroke(0.197, 0.133, 0.204, 0.014, 0.28, tail, 0.021, 0.002, 0.0005, 16, 0.28);
    flick(0.28, tail, 0.37, 0.48);
  } else if (kind === 66) {
    // A listening shell. The rim opens on the first impulse, then its
    // shadow rolls back under it, leaving the ear in the negative space.
    const tide = Math.sin(phase * 0.69);
    const drift = Math.sin(phase * 0.69 - 1.42);
    const crest = 0.247 + 0.029 * tide + 0.033 * pulse;
    const lip = 0.189 + 0.052 * beat - 0.023 * drift;
    const fall = -0.138 - 0.062 * echo + 0.025 * drift;
    const turn = 0.029 * drift - 0.041 * echo;
    stroke(-0.229 - 0.047 * echo, 0.021 + 0.085 * drift, -0.103, crest + 0.051, 0.058, crest, 0.001, 0.012, 0.03, 32);
    stroke(0.058, crest, lip + 0.071, crest - 0.043, lip, 0.064 + 0.015 * tide, 0.03, 0.023, 0.024, 23);
    stroke(lip, 0.064 + 0.015 * tide, lip - 0.033, -0.027, turn, fall, 0.024, 0.002, 0.001, 21);
    // A thread detaches from the crest and drops off the outer curve.
    stroke(0.062, crest + 0.05, 0.293 + 0.019 * beat, crest - 0.011, lip + 0.056, 0.045 + 0.078 * tide, 0.001, 0.0035, 0.001, 22, 0.15);
    bead(lip + 0.052, 0.014 + 0.076 * tide, 0.008 + 0.005 * bright);
    bead(lip + 0.04, -0.017 + 0.071 * tide, 0.003 + 0.004 * beat);
    // A loose S-shaped wash coils in from the left on the echo.
    const coil = 0.023 + 0.031 * pulse;
    const catchY = 0.123 + 0.035 * drift;
    stroke(-0.298, -0.022 + 0.077 * tide, -0.206, -0.108 + 0.055 * drift, -0.105, 0.007, 0.001, 0.014, 0.013, 18, 0.03);
    stroke(-0.105, 0.007, -0.021, catchY + 0.043, coil, catchY, 0.013, 0.012, 0.021, 15);
    stroke(coil, catchY, 0.122 + 0.039 * echo, 0.061, -0.026, 0.007 - 0.025 * tide, 0.021, 0.006, 0.003, 16, 0.07);
    stroke(-0.026, 0.007 - 0.025 * tide, -0.079, -0.027, -0.058, -0.088 - 0.026 * drift, 0.003, 0.003, 0, 9, 0.17);
    // Only the echo hints at a lobe, trailing into a run of loose ink.
    const tail = -0.244 - 0.036 * echo;
    stroke(0.235 + 0.03 * tide, -0.008, 0.109 + 0.06 * drift, -0.099, 0.028, tail + 0.046, 0.001, 0.003, 0.02, 19, 0.17);
    stroke(0.028, tail + 0.046, -0.034, tail - 0.042, -0.137 - 0.035 * drift, tail + 0.033, 0.02, 0.017, 0.001, 16, 0.14);
    bead(-0.163 - 0.034 * drift, tail + 0.056, 0.008 + 0.004 * echo);
    bead(-0.208 - 0.04 * drift, tail + 0.103, 0.004);
    flick(-0.31, -0.02 + 0.077 * tide, -0.36, 0.26);
  } else if (kind === 67) {
    // Ribbon microphone. The capsule rocks inside a suspended yoke.
    const sway = 0.019 * Math.sin(phase * 0.75) + 0.038 * pulse;
    const top = 0.251 + 0.017 * beat;
    const low = -0.052 - 0.013 * echo;
    for (let s = -1; s <= 1; s += 2) {
      const x = 0.101 * s + sway;
      const hinge = 0.151 * s;
      stroke(0, top, x, top + 0.007, x, 0.156, 0.013, 0.012, 0.014, 14);
      stroke(x, 0.156, x - sway * 0.32, 0.064, x - sway * 0.84, 0.03, 0.014, 0.002, 0.013, 10);
      stroke(x - sway * 0.84, 0.03, x - sway, low, 0, low, 0.013, 0.011, 0.014, 12);
      for (let j = 0; j < 4; j++) {
        const y = 0.18 - j * 0.051;
        const ring = 0.012 * Math.sin(phase * 1.35 - j * 0.78) * (0.26 + beat);
        const shift = sway * (0.84 - j * 0.21);
        stroke(shift + s * 0.033, y + ring, shift + s * 0.066, y - 0.005, s * 0.098 + shift, y, 0.002, 0.006, 0.008, 7, 0.035 * j);
      }
      stroke(hinge, 0.075, hinge, -0.103, 0, -0.116, 0.007, 0.012, 0.015, 18, 0.1);
      bead(hinge, 0.073, 0.018 + 0.004 * strike);
      stroke(s * 0.141, -0.26, s * 0.076, -0.235, 0, -0.239, 0, 0.012, 0.023, 10, 0.21);
    }
    stroke(0, top - 0.009, sway, 0.099, 0, low, 0.012, 0.003, 0.012, 21);
    stroke(0, -0.109, 0, -0.184, 0, -0.237, 0.016, 0, 0.011, 14);
  } else if (kind === 68) {
    // Lattice transmission mast. The wave travels out to the wider arc.
    const sway = 0.014 * Math.sin(phase * 0.84) + 0.014 * pulse;
    const hub = 0.122 + 0.014 * beat;
    bead(sway, hub, 0.035 + 0.013 * strike);
    stroke(0, -0.023, sway * 0.7, 0.053, sway, hub, 0.016, 0, 0.009, 14);
    for (let s = -1; s <= 1; s += 2) {
      stroke(sway, hub - 0.039, s * 0.047, -0.125, s * 0.159, -0.262, 0.007, 0.01, 0.002, 21);
      stroke(s * 0.026, -0.003, s * 0.006, -0.074, -s * 0.074, -0.134, 0.003, 0.003, 0.007, 10);
      stroke(s * 0.061, -0.109, -s * 0.011, -0.18, -s * 0.13, -0.222, 0.006, 0.002, 0.004, 10);
      stroke(s * 0.03, -0.249, s * 0.122, -0.247, s * 0.219, -0.254, 0, 0.008, 0, 9);
      for (let j = 0; j < 2; j++) {
        const pulseWidth = j ? echo : beat;
        const r = 0.084 + 0.076 * j + 0.04 * pulseWidth;
        const h = r * (0.75 + 0.15 * bright);
        const edge = sway + s * r;
        stroke(
          edge,
          hub + h,
          edge + s * r * 0.82,
          hub + 0.017 * Math.sin(phase - j),
          edge,
          hub - h,
          0.001,
          0.012 + 0.006 * pulseWidth,
          0.001,
          18 + j * 6,
          0.16 * j,
        );
        bead(edge + s * 0.011, hub - h - 0.025, 0.006 + 0.005 * pulseWidth);
      }
    }
  } else if (kind === 69) {
    // A pocket radio. A flexible whip and a dancing tuning needle.
    const whip = 0.042 * Math.sin(phase * 0.73) + 0.041 * pulse;
    const roof = 0.109 + 0.012 * echo;
    stroke(-0.183, roof, -0.082, 0.222, 0.091 + whip, 0.29, 0.008, 0.001, 0.002, 19, 0.14);
    bead(0.091 + whip, 0.29, 0.012);
    for (let s = -1; s <= 1; s += 2) {
      stroke(s * 0.249, roof, s * 0.277, -0.032, s * 0.239, -0.195, 0.012, 0.005, 0.009, 18);
      stroke(s * 0.249, roof, s * 0.116, roof + 0.017, 0, roof + 0.014, 0.013, 0.002, 0.013, 16);
      stroke(s * 0.239, -0.195, s * 0.145, -0.223, 0, -0.207, 0.009, 0.009, 0.014, 16);
      const r = 0.089 + 0.017 * beat;
      stroke(-0.105, -0.051 + r, -0.105 + s * r, -0.051 + r, -0.105 + s * r, -0.051, 0.012, 0.005, 0.01, 11);
      stroke(-0.105 + s * r, -0.051, -0.105 + s * r, -0.051 - r, -0.105, -0.051 - r, 0.01, 0.005, 0.012, 11);
    }
    bead(-0.105, -0.051, 0.045 + 0.008 * strike);
    stroke(0.027, 0.04, 0.109, 0.051, 0.195, 0.04, 0.001, 0.007, 0.002, 14);
    const needle = 0.104 + 0.048 * Math.sin(phase * 0.92) + 0.03 * beat;
    stroke(needle, 0.068, needle, 0.039, needle - 0.007, 0.014, 0.002, 0.005, 0, 7);
    bead(0.072, -0.092, 0.029);
    bead(0.162, -0.092, 0.022 + 0.013 * echo);
  } else if (kind === 70) {
    // Studio monitor. The cone moves out before the cabinet takes up
    // the vibration. Its ringing sides shed a pair of fine filaments.
    const r = 0.104 + 0.028 * beat - 0.006 * echo;
    const y = -0.076 + 0.008 * pulse;
    const wall = 0.161 + 0.019 * echo;
    const tilt = 0.019 * Math.sin(0.82 * phase) + 0.013 * pulse;
    stroke(-wall + tilt, 0.236, tilt, 0.268, wall + tilt, 0.236, 0.009, 0.009, 0.009, 20);
    stroke(-wall, -0.226, 0, -0.243, wall, -0.226, 0.009, 0.012, 0.009, 20);
    for (let s = -1; s <= 1; s += 2) {
      stroke(s * wall + tilt, 0.236, s * wall * 1.14 + tilt * 0.52, 0, s * wall, -0.226, 0.009, 0.003, 0.009, 22);
      const bow = 0.233 + 0.057 * echo;
      stroke(s * 0.212, 0.122, s * (2 * bow - 0.18), -0.014, s * 0.21, -0.162, 0, 0.011 + 0.008 * strike, 0, 18, 0.2);
      bead(s * bow, -0.162 - 0.039 * beat, 0.005 + 0.004 * bright);
    }
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5 + 0.18 * Math.sin(phase * 0.61);
      const u = Math.cos(a),
        v = Math.sin(a);
      stroke(u * r, y + v * r, (u - v) * r, y + (u + v) * r, -v * r, y + u * r, 0.011, 0.007 + 0.006 * (i % 2), 0.011, 13);
      const t = 0.051 + 0.01 * bright;
      stroke(tilt + u * t, 0.124 + v * t, tilt + (u - v) * t, 0.124 + (u + v) * t, tilt - v * t, 0.124 + u * t, 0.006, 0.004, 0.006, 8);
    }
    bead(tilt, 0.124, 0.021 + 0.004 * bright);
    bead(0, y, 0.048 + 0.023 * beat);
  } else if (kind === 71) {
    // Fader bank. Opposing channels lead and follow the same phrase.
    for (let i = -2; i <= 2; i++) {
      const x = 0.112 * i;
      const high = 0.198 - 0.014 * i * i;
      const breath = Math.sin(phase * 0.93 + i * 2.35);
      const y = breath * (0.086 + 0.043 * bright) + 0.069 * (i % 2 ? beat : -echo);
      stroke(x, -0.219, x + 0.015 * breath, 0, x, high, 0.002, 0.004, 0.002, 26, 0.046 * (i + 2));
      stroke(x - 0.041, y - 0.004, x, y + 0.014, x + 0.041, y - 0.004, 0.01, 0.013, 0.01, 10, 0.09);
      stroke(x - 0.034, y - 0.035, x, y - 0.045, x + 0.034, y - 0.035, 0.001, 0.006, 0.001, 6, 0.12);
      bead(x, high + 0.036, 0.009 + 0.011 * (i % 2 ? echo : beat));
      bead(x, high + 0.075, 0.004 + 0.006 * strike);
    }
  } else if (kind === 72) {
    // Compact cassette. Ink winds between two independently turning hubs.
    const bow = 0.018 * Math.sin(phase * 0.71) + 0.038 * pulse;
    stroke(-0.235, 0.173, -0.043, 0.195 + bow, 0.236, 0.173, 0.014, 0.006, 0.014, 22);
    stroke(-0.241, -0.175, 0.028, -0.182 - bow, 0.243, -0.175, 0.014, 0.009, 0.014, 22);
    for (let s = -1; s <= 1; s += 2) {
      const x = s * (0.275 + 0.012 * pulse);
      stroke(s * 0.235, 0.173, x, 0.174, x, 0.121, 0.014, 0.005, 0.012, 6);
      stroke(x, 0.121, x + s * 0.016 * echo, -0.008, x, -0.121, 0.012, 0.007, 0.013, 12);
      stroke(x, -0.121, x, -0.175, s * 0.24, -0.175, 0.013, 0.004, 0.014, 6);
      const hub = s * 0.131,
        r = 0.059 + s * 0.012 * Math.sin(phase * 0.57);
      for (let j = 0; j < 4; j++) {
        const a = phase * (0.92 + s * 0.11) + j * Math.PI * 0.5;
        const u = r * Math.cos(a),
          v = r * Math.sin(a);
        stroke(hub + u, 0.025 + v, hub + u - v, 0.025 + v + u, hub - v, 0.025 + u, 0.009, j === 1 ? 0.013 : 0.002, 0.009, 7);
        bead(hub + u * 0.76, 0.025 + v * 0.76, 0.009);
      }
      stroke(0.133 * s, -0.104, 0.157 * s, -0.104, 0.179 * s, -0.17, 0.007, 0.003, 0.006, 8);
      bead(0.103 * s, -0.136, 0.008);
      bead(0.232 * s, 0.119, 0.008 + 0.005 * beat);
    }
    stroke(-0.135, -0.104, 0.004, -0.091, 0.135, -0.104, 0.008, 0.001, 0.008, 13);
    stroke(-0.132, 0.115, 0.013, 0.125 + bow, 0.191, 0.116, 0.001, 0.008, 0, 17);
    stroke(-0.066, 0.022, 0.033, 0.014 + 0.027 * echo, 0.066, 0.022, 0.007, 0.005, 0.006, 10);
  } else if (kind === 73) {
    // A platter with eccentric grooves. The stylus rides the lead-in,
    // then slides inwards as the kick relaxes.
    const cx = -0.052,
      r = 0.228 + 0.013 * pulse;
    bead(cx, 0, 0.014 + 0.009 * beat);
    for (let j = 0; j < 6; j++) {
      const a = phase * 0.79 + (j * Math.PI) / 3;
      const mid = a + Math.PI / 6;
      stroke(
        cx + r * Math.cos(a),
        r * Math.sin(a),
        cx + r * 1.155 * Math.cos(mid),
        r * 1.155 * Math.sin(mid),
        cx + r * Math.cos(a + Math.PI / 3),
        r * Math.sin(a + Math.PI / 3),
        0.012,
        j === 1 ? 0.021 : 0.005,
        0.012,
        13,
      );
    }
    for (let j = 0; j < 4; j++) {
      const a = phase * 0.79 + j * Math.PI * 0.5;
      const u = Math.cos(a),
        v = Math.sin(a);
      stroke(cx + 0.069 * u, 0.069 * v, cx + 0.069 * (u - v), 0.069 * (v + u), cx - 0.069 * v, 0.069 * u, 0.007, 0.006, 0.007, 8);
      const ring = 0.158 + 0.023 * Math.sin(j * 2.7) + 0.018 * echo;
      stroke(cx + ring * u, ring * v, cx + ring * (u - v), ring * (v + u), cx - ring * v, ring * u, 0.001, 0.005 + j * 0.002, 0, 13, 0.12);
    }
    const arm = 0.405 + 0.081 * echo - 0.072 * pulse + 0.04 * Math.sin(phase * 0.43);
    const x = 0.261 - 0.319 * Math.sin(arm),
      y = 0.175 - 0.319 * Math.cos(arm);
    bead(0.261, 0.175, 0.038 + 0.009 * beat);
    stroke(0.281, 0.235, 0.25, 0.19, 0.261, 0.175, 0.018, 0.002, 0.013, 6);
    stroke(0.261, 0.175, 0.243, -0.043, x, y, 0.011, 0.002, 0.009, 16);
    stroke(x, y, x - 0.041, y - 0.011, x - 0.073, y + 0.014, 0.011, 0.011, 0.005, 9);
    stroke(x - 0.061, y + 0.009, x - 0.082, y + 0.021, x - 0.093, y + 0.03, 0.021, 0.005, 0.008, 6);
    flick(cx - r * 0.62, -r * 0.78, 0.41, -0.09);
  } else if (kind === 74) {
    // Two three-spoke reels shed a springy length of tape over the heads.
    const pull = 0.012 * Math.sin(phase) + 0.024 * pulse;
    for (let s = -1; s <= 1; s += 2) {
      const x = 0.148 * s,
        y = 0.073 + s * pull * 0.38;
      const r = 0.117 + 0.011 * s * Math.sin(phase * 0.5);
      const turn = -phase * (0.74 + s * 0.087) + 0.42 * s;
      for (let j = 0; j < 4; j++) {
        const a = turn + j * Math.PI * 0.5,
          u = r * Math.cos(a),
          v = r * Math.sin(a);
        stroke(x + u, y + v, x + u - v, y + v + u, x - v, y + u, 0.009, 0.004, 0.009, 9);
      }
      for (let j = 0; j < 3; j++) {
        const a = turn + (j * 2 * Math.PI) / 3,
          u = Math.cos(a),
          v = Math.sin(a);
        stroke(x, y, x + 0.047 * u - 0.032 * v, y + 0.047 * v + 0.032 * u, x + r * u, y + r * v, 0.015, 0.017, 0.007, 8);
      }
      bead(x, y, 0.026);
      const roller = 0.164 * s;
      stroke(x + s * r, y, 0.248 * s, -0.037, roller, -0.103, 0.004, 0.003, 0.005, 12);
      bead(roller, -0.102, 0.021 + 0.006 * beat);
      stroke(roller, -0.115, 0.083 * s, -0.124 + pull, 0, -0.112, 0.005, 0.002, 0.005, 9);
      stroke(0.24 * s, -0.023, 0.244 * s, -0.209, 0.207 * s, -0.203, 0.001, 0.006, 0.009, 11);
    }
    stroke(-0.207, -0.203, -0.034, -0.213 + pull, 0.207, -0.203, 0.009, 0.005, 0.009, 17);
    for (let j = 0; j < 4; j++) bead(-0.161 + j * 0.046, -0.155, 0.011 + 0.003 * beat);
    stroke(0.051, -0.156, 0.116, -0.151, 0.179, -0.156, 0.002, 0.012, 0.002, 11);
  } else if (kind === 75) {
    // A wet VU dial. Fast attack swings the needle across the arc,
    // the suspended droplets on the hot end trail its return.
    const swing = -0.76 + 1.23 * beat + 0.56 * echo + 0.15 * Math.sin(phase * 1.17);
    const pivot = -0.142;
    for (let i = -6; i <= 6; i++) {
      const a = i * 0.179,
        u = Math.sin(a),
        v = Math.cos(a);
      const hot = ease(0.66, 1, 1 - Math.abs(a - swing));
      const end = 0.314 + (i % 3 === 0 ? 0.046 : 0.019) + hot * 0.033;
      stroke(
        0.288 * u,
        pivot + 0.288 * v,
        u * 0.316,
        pivot + 0.316 * v,
        u * end,
        pivot + v * end,
        0.003,
        i % 3 === 0 ? 0.009 : 0.004,
        0.002,
        6,
        0.02 * (i + 6),
      );
      if (i > 2) bead(u * (end + 0.026), pivot + v * (end + 0.026), 0.005 + 0.009 * hot);
    }
    stroke(-0.285, -0.011, -0.163, 0.169, 0, 0.141, 0.002, 0.006, 0.007, 18);
    stroke(0, 0.141, 0.158, 0.146, 0.271, -0.018, 0.007, 0.013, 0.001, 18);
    stroke(-0.285, -0.089, -0.118, -0.296, 0.159, -0.199, 0.001, 0.019, 0.011, 21);
    stroke(0.159, -0.199, 0.274, -0.163, 0.283, -0.072 + 0.019 * echo, 0.011, 0.008, 0, 11);
    const tip = 0.312 + 0.023 * pulse;
    stroke(
      0,
      pivot,
      0.114 * Math.sin(swing - 0.14 * pulse),
      pivot + 0.114 * Math.cos(swing),
      tip * Math.sin(swing),
      pivot + tip * Math.cos(swing),
      0.019,
      0.001,
      0.001,
      23,
    );
    bead(0, pivot, 0.036 + 0.009 * beat);
    stroke(-0.087, pivot, 0, pivot + 0.123, 0.087, pivot, 0.002, 0.011, 0.002, 14);
    flick(0.289, 0.052, 0.23, 0.55);
  } else if (kind === 76) {
    // A narrow wave of pigment travels through an uneven bank of reeds.
    const tide = Math.sin(phase * 0.55);
    for (let i = -6; i <= 6; i++) {
      const x = i * 0.047,
        wave = Math.sin(phase * 1.39 - i * 0.91);
      const bend = 0.018 * Math.cos(phase - i * 0.51) + 0.022 * pulse;
      const y = 0.039 * Math.sin(i * 0.59 + phase * 0.47);
      const amp = (1 - Math.abs(i) / 7) * (0.11 + 0.067 * wave + 0.098 * (i < 0 ? beat : echo));
      const top = y + amp + 0.015,
        low = y - amp * (0.76 + 0.15 * tide) - 0.012;
      const pressure = 0.009 + 0.006 * (1 - Math.abs(i) / 6);
      stroke(x, low, x - bend, y, x + bend * 0.42, top, 0.003, pressure, 0.002, 13, 0.035 * Math.abs(i));
      if (i % 2 === 0) {
        bead(x + bend * 0.58, top + 0.018 + 0.023 * strike, 0.006 + 0.006 * bright);
        bead(x - bend * 0.38, low - 0.021 - 0.022 * echo, 0.005 + 0.004 * echo);
      }
    }
    stroke(-0.282, 0.011, -0.328, 0.045 * tide, -0.355, -0.031, 0.007, 0.003, 0, 9);
    stroke(0.282, -0.011, 0.324, -0.047 * tide, 0.354, 0.032, 0.006, 0.002, 0, 9);
  } else if (kind === 77) {
    // The reflector rocks on its pivot. The far wave lingers behind the feed.
    const nod = 0.019 * Math.sin(0.82 * phase) + 0.029 * pulse;
    const lip = 0.187 + nod,
      rim = -0.108 - nod;
    const x = 0.051 + 0.033 * beat - nod,
      y = 0.155 + 0.028 * beat + nod;
    stroke(-0.269, lip, -0.215, -0.251, 0.163, rim, 0.001, 0.038, 0.003, 30);
    stroke(-0.269, lip, -0.142, -0.101, 0.163, rim, 0.001, 0.012, 0.003, 25);
    stroke(-0.269, lip, 0.041, 0.163, 0.163, rim, 0.002, 0.005, 0.001, 26);
    stroke(-0.235, 0.133, -0.191, -0.043, -0.102, -0.059, 0.001, 0.015, 0, 13, 0.09);
    stroke(-0.133, 0.001, -0.034, 0.063, x, y, 0.018, 0.002, 0.009, 14);
    stroke(0.081, -0.074, 0.095, 0.013, x, y, 0.006, 0.002, 0.004, 12, 0.12);
    bead(x, y, 0.026 + 0.007 * strike);
    stroke(-0.091, -0.097, -0.082, -0.228, -0.159, -0.24, 0.018, 0.012, 0.004, 14);
    stroke(-0.092, -0.094, -0.046, -0.25, 0.041, -0.242, 0.01, 0.004, 0.001, 14);
    stroke(-0.24, -0.257, -0.118, -0.217, 0.127, -0.256, 0.002, 0.015, 0, 17);
    for (let i = 0; i < 2; i++) {
      const r = 0.082 + i * 0.081 + 0.03 * (i ? echo : beat);
      stroke(x - r * 0.39, y + r * 0.82, x + r * 0.85, y + r * 0.97, x + r, y - r * 0.27, 0.001, 0.012 - i * 0.004, 0, 15, 0.07 + i * 0.15);
      bead(x + r, y - r * 0.47, 0.007 + 0.003 * bright);
    }
  } else if (kind === 78) {
    // The solar wings flex out of phase. Divisions in the ink catch the light.
    const tilt = 0.36 + 0.14 * Math.sin(0.79 * phase) + 0.1 * pulse;
    const dish = -0.089 - 0.018 * echo;
    for (let s = -1; s <= 1; s += 2) {
      const wing = s * (0.298 + 0.02 * (s > 0 ? beat : echo)) * (0.62 + 0.38 * opening);
      const root = s * 0.104,
        rise = wing * tilt + 0.046;
      stroke(s * 0.058, 0.043, s * 0.092, 0.045, root, root * tilt + 0.049, 0.014, 0.002, 0.01, 6);
      stroke(root - 0.026, root * tilt + 0.117, wing * 0.69, rise + 0.055, wing - 0.029, rise + 0.066, 0.009, 0.006, 0.001, 11);
      stroke(root + 0.026, root * tilt - 0.018, wing * 0.69, rise - 0.079, wing + 0.027, rise - 0.035, 0.01, 0.004, 0.002, 11);
      for (let j = 0; j < 4; j++) {
        const x = root + ((wing - root) * j) / 3;
        const y = x * tilt + 0.046;
        stroke(x - 0.026, y + 0.07, x - 0.002, y + 0.012, x + 0.026, y - 0.065, 0.003, j === 1 ? 0.018 : 0.007, 0.003, 7);
      }
      stroke(-0.027 + s * 0.06, 0.147 + s * 0.022, s * 0.076, 0.088, 0.027 + s * 0.056, -0.033 + s * 0.018, 0.006, 0.022, 0.015, 13);
    }
    stroke(-0.081, 0.127, -0.024, 0.173, 0.035, 0.169, 0.003, 0.022, 0.006, 10);
    stroke(-0.051, dish - 0.047, -0.018, 0.067, 0.144, dish + 0.023, 0.002, 0.034, 0.002, 17);
    stroke(-0.051, dish - 0.047, 0.031, dish - 0.013, 0.144, dish + 0.023, 0.001, 0.007, 0.002, 12);
    stroke(0.042, dish + 0.014, 0.068, dish - 0.033, 0.083, dish - 0.092, 0.012, 0.001, 0.005, 9);
    bead(0.083, dish - 0.092, 0.018);
    stroke(0.011, dish - 0.089, 0.076, dish - 0.205, 0.178, dish - 0.093, 0.001, 0.01, 0.001, 15, 0.19);
    flick(0.178, dish - 0.093, 0.116, 0.18);
  } else if (kind === 79) {
    // A round stage capsule. Energy travels down the slack cable to the tip.
    const lift = 0.021 * beat + 0.009 * Math.sin(phase);
    const x = 0.112 + lift,
      y = 0.145 + lift;
    const r = 0.101 + 0.009 * beat;
    for (let s = -1; s <= 1; s += 2) {
      stroke(x - s * r, y, x - s * r, y + r, x, y + r, 0.016, 0.018, 0.009, 13);
      stroke(x - s * r, y, x - s * r, y - r, x, y - r, 0.016, 0.009, 0.02, 13);
      stroke(
        -0.122 - s * 0.016,
        -0.11 + s * 0.016,
        -0.042 - s * 0.029,
        -0.006 + s * 0.029,
        x - 0.062 - s * 0.045,
        y - 0.068 + s * 0.045,
        0.009,
        0.009,
        0.015,
        17,
      );
    }
    stroke(x - r * 0.69, y + r * 0.71, x - 0.032, y - 0.043, x + r * 0.72, y - r * 0.7, 0.009, 0.004, 0.006, 16);
    stroke(x - 0.028, y + 0.044, x + 0.029, y + 0.096, x + 0.07, y + 0.018, 0.001, 0.02, 0.004, 11);
    stroke(x - 0.066, y - 0.005, x - 0.051, y - 0.051, x + 0.013, y - 0.064, 0.004, 0.014, 0.002, 10);
    stroke(-0.123, -0.108, -0.06, -0.038, x - 0.091, y - 0.049, 0.018, 0.014, 0.001, 15);
    stroke(-0.16, -0.122, -0.145, -0.143, -0.126, -0.152, 0.008, 0.01, 0.003, 7);
    const swing = 0.045 * Math.sin(phase * 1.14) - 0.03 * echo;
    const end = 0.063 * Math.sin(phase * 1.14 - 1.6) + 0.06 * echo;
    stroke(-0.14, -0.138, -0.299, -0.288, -0.094, -0.249 + swing, 0.01, 0.003, 0.009, 20);
    stroke(-0.094, -0.249 + swing, 0.107, -0.201 - swing, 0.172, -0.205 + end, 0.009, 0.003, 0.006, 18);
    stroke(0.172, -0.205 + end, 0.255, -0.196 + end, 0.265, -0.102 + end, 0.006, 0.007, 0, 12);
    flick(0.265, -0.102 + end, -0.051, 0.169);
  } else if (kind === 80) {
    // A flared horn. The voice bends through the mouth before fanning out.
    const lift = 0.024 * beat + 0.016 * Math.sin(0.93 * phase);
    const rim = 0.101 + 0.027 * beat;
    const mouth = 0.09 + lift;
    const flare = 0.168 + 0.024 * pulse;
    for (let s = -1; s <= 1; s += 2) {
      const end = rim - s * 0.048,
        high = mouth + s * flare;
      stroke(-0.168, 0.009 + s * 0.057, -0.027, 0.04 + s * 0.062, end, high, 0.014, s > 0 ? 0.017 : 0.01, 0.005, 21);
      stroke(rim - 0.069, mouth - 0.017, rim - 0.068 - s * 0.047, high - 0.014, end, high, 0.013, 0.004, 0.005, 12);
      stroke(rim + 0.068, mouth + 0.014, rim + 0.068 - s * 0.048, high + 0.014, end, high, 0.018, 0.005, 0.005, 12);
    }
    stroke(-0.174, -0.049, -0.202, 0.003, -0.179, 0.073, 0.014, 0.014, 0.006, 12);
    stroke(-0.187, 0.056, -0.309, 0.07, -0.256, -0.035, 0.013, 0.027, 0.014, 14);
    stroke(-0.256, -0.035, -0.222, -0.046, -0.168, -0.032, 0.014, 0.005, 0.007, 8);
    stroke(-0.168, -0.043, -0.166, -0.163, -0.098, -0.225, 0.027, 0.012, 0.018, 16);
    stroke(-0.107, -0.045, -0.108, -0.174, -0.066, -0.203, 0.01, 0.002, 0.004, 14);
    stroke(-0.111, -0.224, -0.083, -0.228, -0.059, -0.197, 0.013, 0.011, 0.002, 7);
    stroke(-0.125, 0.03, -0.05, 0.068, 0.015, 0.138 + lift, 0.001, 0.014, 0, 15);
    bead(rim - 0.015, mouth, 0.024 + 0.009 * beat);
    for (let j = -1; j <= 1; j++) {
      const x = 0.306 - 0.04 * j * j + 0.027 * echo;
      const y = mouth + j * (0.136 + 0.041 * echo) + 0.025;
      stroke(rim + 0.112, mouth + j * 0.062, x - 0.044, y - 0.026 * j, x, y, 0.008, 0.005, 0, 10, 0.12);
      bead(x + 0.018, y + 0.015 * j, 0.005 + 0.004 * bright);
    }
  } else if (kind === 81) {
    // A globe in a tilted, open orbit. The wet front of the orbit carries
    // the signal, leaving a string of smaller drops as the wave recedes.
    const r = 0.187 + 0.012 * beat;
    const twist = 0.047 * Math.sin(phase * 0.66) + 0.014 * pulse;
    for (let s = -1; s <= 1; s += 2) {
      const x = s * r;
      stroke(x, 0, x, r, 0, r, 0.014, 0.009, 0.009, 14);
      stroke(x, 0, x, -r, 0, -r, 0.014, 0.005, 0.009, 14);
      stroke(0, r, x * 0.58 + twist, r, x * 0.58 + twist, 0, 0.005, 0.005, 0.006, 10);
      stroke(x * 0.58 + twist, 0, x * 0.58 + twist, -r, 0, -r, 0.006, 0.003, 0.002, 10);
      stroke(x, 0, x * 0.88, -0.038, 0, -0.038, 0.004, 0.004, 0.006, 9);
      stroke(x * 0.86, 0.096, x * 0.69, 0.057, 0, 0.059, 0.002, 0.003, 0.005, 9);
    }
    const tilt = 0.138 + 0.043 * echo + 0.018 * Math.sin(0.86 * phase);
    stroke(-0.322, -tilt, -0.35, -tilt + 0.062, -0.203, -tilt * 0.46, 0.009, 0.004, 0.001, 11);
    stroke(-0.322, -tilt, -0.287, -tilt - 0.091, 0.048, -0.061, 0.009, 0.006, 0.011, 19);
    stroke(0.048, -0.061, 0.322, tilt - 0.065, 0.321, tilt, 0.011, 0.008, 0.004, 18);
    stroke(0.321, tilt, 0.316, tilt + 0.056, 0.21, tilt - 0.003, 0.004, 0.004, 0, 10);
    const t = 0.69 + 0.13 * Math.sin(phase * 1.5) + 0.055 * beat;
    const x = 0.048 + 0.548 * t - 0.275 * t * t;
    const y = -0.061 + (tilt - 0.004) * (2 - t) * t + 0.065 * t * t;
    bead(x, y, 0.028 + 0.009 * beat);
    for (let i = 1; i <= 4; i++) bead(x - 0.012 * i, y - 0.021 * i - 0.002 * i * i, 0.017 - 0.003 * i);
    const swell = 0.014 * echo;
    stroke(-0.225, 0.07, -0.2, 0.195, -0.078, 0.219, 0.001, 0.012, 0.002, 10, 0.09);
    stroke(-0.274 - swell, 0.103, -0.24, 0.234 + swell, -0.12, 0.263 + swell, 0, 0.008, 0, 11, 0.17);
  }
}
