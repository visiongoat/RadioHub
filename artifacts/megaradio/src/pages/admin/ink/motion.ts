export const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const lerp = (a: number, b: number, amount: number) => a + (b - a) * amount;
const bandLevel = (bass: number, mid: number, treble: number) => bass * 0.49 + mid * 0.36 + treble * 0.15;
export const ease = (from: number, to: number, value: number) => {
  const x = limit((value - from) / (to - from), 0, 1);
  return x * x * (3 - 2 * x);
};

// Both renderers read the same spectrum, but each keeps its own history.
// Sampling here does not advance either the particle field or the colour solver.
export function createInkEnvelope() {
  const slow = [0, 0, 0],
    previous = [0, 0, 0];
  let lastSample = 0,
    average = 0,
    previousLevel = 0;
  let brightnessFast = 0,
    brightnessSlow = 0,
    movement = 0,
    contour = 0,
    articulation = 0;
  let lastMelody = 0;

  // Compare a short timbre envelope to the phrase behind it. This reacts to
  // changes within the mid band even if the broadcaster holds the level flat.
  function hearMelody(brightness: number, mid: number, treble: number, interval: number, audible: boolean) {
    if (!audible) {
      brightnessFast = brightnessSlow = movement = contour = articulation = lastMelody = 0;
      return 0;
    }
    if (!articulation) brightnessSlow = brightnessFast = brightness;
    articulation = Math.min(1, articulation + interval);
    brightnessFast = lerp(brightnessFast, brightness, 1 - Math.exp(-interval * 25));
    brightnessSlow = lerp(brightnessSlow, brightness, 1 - Math.exp(-interval * 4.8));
    const change = brightnessFast - brightnessSlow;
    contour = limit(change * 16, -1, 1);
    const tilt = Math.abs(change);
    // A gain-only pulse in speech is already handled by the syllable detector.
    const rise = Math.max(0, (mid - previous[1]) / (0.09 + slow[1]), ((treble - previous[2]) / (0.09 + slow[2])) * 0.63);
    const motion = tilt + Math.min(0.045, rise * 0.1) * ease(0.005, 0.022, tilt);
    const score = ease(Math.max(0.003, movement * 1.25), Math.max(0.014, movement * 2.4), motion);
    movement = lerp(movement, Math.min(motion, 0.12), 1 - Math.exp(-interval * 1.9));
    // Only the leading edge of each change can count as a note.
    const accent = score > lastMelody + 0.08 && articulation > 0.23 ? score : 0;
    lastMelody = score;
    return accent;
  }

  return (now: number, bands: readonly number[]) => {
    const [bass, mid, treble, level, brightness] = bands;
    const continuous = lastSample > 0 && now - lastSample <= 360;
    const interval = lastSample ? limit((now - lastSample) / 1000, 0.008, 0.15) : 0.032;
    const gap = lastSample > 0 && now - lastSample > 360;
    if (gap) {
      average = previousLevel = articulation = movement = lastMelody = 0;
      slow.fill(0);
      previous.fill(0);
    }
    lastSample = now;
    const energy = bandLevel(bass, mid, treble);
    const lowRise = Math.max(0, bass - previous[0]);
    const midRise = Math.max(0, mid - previous[1]);
    const highRise = Math.max(0, treble - previous[2]);
    const levelDelta = level - previousLevel;
    const rise = lowRise * 0.44 + midRise * 0.52 + highRise * 0.24;
    const bassHit = Math.max(bass - slow[0], lowRise * 1.14);
    const midHit = Math.max(midRise * 1.18, mid - slow[1]);
    const highHit = Math.max(treble - slow[2], highRise);
    const levelHit = Math.max(level - average, levelDelta, 0);
    // Measure quiet passages against their own recent level. Midrange changes
    // follow syllables even with only the three native frequency bands.
    const floor = bandLevel(slow[0], slow[1], slow[2]);
    const audible = ease(0.009, 0.032, Math.max(energy, mid * 0.6));
    // On a legacy three-band feed the ratio is only useful for a sustained
    // midrange lead. Don't mistake isolated high percussion for a melody.
    const measured = Number.isFinite(brightness);
    const colour = measured ? limit(brightness, 0, 1) : treble / (0.004 + mid + treble);
    const hasTone = measured || (mid > bass && mid + treble > 0.07);
    const tonal = hasTone && audible > 0.3 && level > 0.035;
    const melody = hearMelody(colour, mid, treble, interval, tonal);
    for (let i = 0; i < 3; i++) {
      slow[i] = lerp(slow[i], bands[i], 1 - Math.exp(-interval * 5.2));
      previous[i] = bands[i];
    }
    average = lerp(average, level, 1 - Math.exp(-interval * 1.85));
    previousLevel = level;
    return {
      continuous,
      gap,
      interval,
      energy,
      floor,
      audible,
      measured,
      colour,
      tonal,
      melody,
      contour,
      bassHit,
      midHit,
      highHit,
      levelHit,
      lowRise,
      midRise,
      highRise,
      levelDelta,
      rise,
    };
  };
}

// This is the mobile player’s ferrofluid simulation. In the admin preview
// one selected brush reappears every phrase instead of drawing from the deck.
export function createInkMotion(selected: number) {
  const count = 36,
    seed = 71;
  // Secondary droplets share the same density field. Overlapping drops rejoin
  // the liquid visually, even when they came from different collisions.
  const sprayCapacity = 80;
  const positions = new Float32Array((count + sprayCapacity) * 4);
  const stretch = new Float32Array(positions.length);
  const coreCount = Math.min(13, count);
  let randomState = seed;
  function random() {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 4294967296;
  }

  const particles = Array.from({ length: count }, (_, i) => {
    const main = i < coreCount;
    const angle = i * 2.39996323 + random() * 0.3;
    const span = 0.04 + Math.sqrt((i + 0.5) / (main ? coreCount : count)) * 0.115;
    const size = main ? 0.055 + random() * 0.044 : 0.011 + random() * 0.018;
    return {
      main,
      angle,
      size,
      seed: random(),
      z: random() * 1.7 - 0.85,
      x: Math.cos(angle) * span,
      y: -0.367 + Math.sin(angle) * span * 0.34,
      r: main ? size : 0,
      vx: 0,
      vy: 0,
      dx: Math.cos(angle) * span,
      dy: Math.sin(angle) * span,
      lift: 0,
      flight: 0,
      hang: 0,
      contact: 0,
      wallX: 0,
      wallY: 0,
      trail: 0,
    };
  });
  const mist = Array.from({ length: sprayCapacity }, () => ({ life: 0, x: 0, y: 0, vx: 0, vy: 0, radius: 0 }));
  let nextMist = 0;
  function scatter(x: number, y: number, vx: number, vy: number, radius: number, life: number) {
    const speck = mist[nextMist];
    nextMist = (nextMist + 1) % sprayCapacity;
    speck.x = x;
    speck.y = y;
    speck.vx = vx;
    speck.vy = vy;
    speck.radius = radius;
    speck.life = life;
  }
  // The wall normal points back into the glass. Only fast impacts split,
  // and a flattened drop must pull away before it can splash again.
  function hitWall(drop: (typeof particles)[number], nx: number, ny: number, canSplash: boolean) {
    const speed = -(nx * drop.vx + ny * drop.vy);
    if (speed <= 0) return;
    const impact = ease(0.12, 1.75, speed);
    const tangent = ny * drop.vx - nx * drop.vy;
    if (canSplash && impact > 0.23 && drop.contact < 0.12 && drop.r > 0.011 && random() < 0.22 + impact * 0.71) {
      const fragments = 2 + Math.floor(impact * 7);
      for (let j = 0; j < fragments; j++) {
        const sideways = tangent * 0.54 + (random() - 0.5) * (1.3 + impact * 1.45);
        const inward = (0.15 + random() * 0.83) * (0.52 + impact * 0.89);
        scatter(
          drop.x - nx * drop.r * 0.64,
          drop.y - ny * drop.r * 0.64,
          nx * inward + ny * sideways,
          ny * inward - nx * sideways,
          drop.r * (0.1 + random() * 0.31),
          0.34 + random() * 0.56,
        );
      }
      drop.lift *= 0.78;
      drop.r *= 0.84;
    }
    if (impact > drop.contact) {
      drop.wallX = nx;
      drop.wallY = ny;
      drop.contact = impact;
    }
    const rebound = speed * (1.09 + 0.25 * impact);
    drop.vx += rebound * nx;
    drop.vy += rebound * ny;
  }
  const envelope = createInkEnvelope();
  let signalAge = 0,
    contrast = 0;
  let detailAge = 0,
    phrase = 0,
    presence = 0,
    breath = 0,
    timbre = 0;
  let contour = 0,
    melodicCharge = 0;
  let flex = 0,
    twist = 0,
    impulse = 0,
    time = 0,
    energyTime = 0,
    extension = 0,
    bend = 0;
  let lastBreak = -5,
    nextShape = 0.42,
    shape = 0,
    shapeStart = -20,
    shapeWeight = 0;
  let shapeEnd = 0,
    gathering = 0,
    seenNote = 0,
    lastSound = -2;
  let note = 0,
    noteStrength = 0,
    lastNote = -1;
  let inkAge = 1,
    inkPower = 0,
    inkDirection = 1,
    inkBass = 0,
    inkTreble = 0;
  let centerX = 0,
    centerY = -0.372,
    velocityX = 0,
    velocityY = 0;
  let direction = 1;
  let jetAngle = 0,
    jetCount = 3,
    plume = 0,
    shear = 0;
  let crownStart = -5,
    crownAngle = 0,
    crownPower = 0;
  const form = {
    amount: 0,
    kind: 0,
    x: 0,
    y: 0,
    angle: 0,
    phase: 0,
    beat: 0,
    echo: 0,
    bright: 0,
    flow: 0,
    facing: 1,
    variation: 0,
    strike: 0,
    reach: 0,
    tear: 0,
    tips: new Float32Array(2 * 24),
    tipCount: 0,
  };

  let period = 0,
    regularity = 0,
    previousAttack = -2,
    singing = 0,
    rhythm = 0;

  // Learn the spacing of actual attacks. Allow a skipped beat or a single
  // subdivision, but drop the estimate on a change of phrase or a long gap.
  function hearAttack(now: number, melody: number, attack: number) {
    const gap = now - previousAttack;
    if (gap < 0.19) return;
    previousAttack = now;
    singing = lerp(singing, melody / (melody + attack * 4 + 0.035), 0.33);
    if (gap > 1.45) {
      period = regularity = 0;
      return;
    }
    if (!period) {
      period = gap;
      return;
    }
    const relative = gap / period;
    const candidate = relative > 1.8 && relative < 2.2 ? gap * 0.5 : relative > 0.44 && relative < 0.56 ? gap * 2 : gap;
    const close = Math.abs(candidate - period) < period * 0.18;
    regularity = lerp(regularity, close ? 1 : 0, close ? 0.28 : 0.49);
    period = close ? lerp(period, candidate, 0.26) : gap;
  }

  function updateForm(dt: number) {
    const onset = note !== seenNote;
    seenNote = note;
    const audible = presence > 0.26 && (signalAge > 0.5 || detailAge > 0.4);
    if (audible) {
      energyTime += dt;
      if (time - previousAttack > 1.45) singing *= Math.exp(-dt * 1.6);
      const groove = time - previousAttack < 1.45 ? regularity * (1 - ease(0.42, 1.2, period) * 0.52) : 0;
      rhythm = lerp(rhythm, groove, 1 - Math.exp(-dt * 2));
      lastSound = time;
    }
    // Start on a musical accent. A sustained note still gets a slower,
    // continuous opening when there are no distinct attacks to wait for.
    if (audible && energyTime >= nextShape && (onset || energyTime - nextShape > 1.55)) {
      shape = selected;
      shapeStart = time;
      shapeEnd = time + 4.4 + random() * 2.1 + singing * 0.85;
      nextShape = energyTime + 6.42;
      gathering = 0.1;
      form.tear = 0;
    }
    if (!shape || !shapeEnd) return;
    const age = time - shapeStart;
    const strike = onset ? inkPower : 0;
    if (form.tear > 0 || (age > 3.1 && time - lastBreak < 0.08 && (strike > 0.68 || time >= shapeEnd))) {
      // Thin the existing strokes outward into the jets on a final accent.
      // Hold their reach so the outline cannot rewind as pressure subsides.
      form.tear = Math.min(1, form.tear + dt / 0.18);
      shapeWeight = form.reach * (1 - ease(0.04, 1, form.tear));
      if (form.tear === 1) shapeEnd = 0;
      return;
    }
    // A phrase ending retires the silhouette even if playback restarts
    // during the settling tail. Short gaps between syllables stay connected.
    if (time - lastSound > 0.43) shapeEnd = Math.min(shapeEnd, time - 1.05);
    // Each attack opens another part of the drawing. Retain the progress
    // between notes instead of restarting a scale animation on every kick.
    gathering = Math.min(1, gathering + dt * 0.29 + (onset ? 0.1 + 0.13 * strike : 0));
    const opening = Math.min(gathering, 0.22 + age * 0.83);
    const closing = ease(0, 1.05, time - shapeEnd);
    const outline = opening * (1 - closing) * (1 - ease(0.17, 0.58, time - lastSound));
    shapeWeight = lerp(shapeWeight, outline, 1 - Math.exp(-dt * (outline > shapeWeight ? 11 : 6)));
    if (closing === 1 && shapeWeight < 0.001) shapeWeight = shapeEnd = 0;
  }

  function launchDrops(release: number, bassHit: number, midHit: number, highHit: number, rested: boolean, melodic = false) {
    // Low kicks pull opposing lobes apart. Brighter attacks fan out in
    // narrower jets. Retain the trajectory of any still-airborne droplets.
    jetAngle += 2.399963 + random() * 0.66 + midHit;
    shear = limit((bassHit - midHit) * 2.5 + 0.34, 0, 1);
    plume = limit((highHit + midHit * 0.6 - bassHit * 0.48) * 2.1 + random() * 0.44, 0, 1);
    jetCount = shear > 0.68 ? 2 : 3 + Math.floor(random() * 4);
    const spread = ease(0.36, 0.92, release);
    const fraction = (0.32 + 0.68 * spread) * (rested ? 1 : 0.27 + random() * 0.46);
    const sweep = melodic ? 0 : rested ? 1 : random();
    const fan = sweep < 0.34;
    if (fan) jetCount = 1;
    // Let a rising or falling phrase peel a spray from the corresponding tip.
    if (melodic) {
      jetAngle = (inkDirection > 0 ? 0 : Math.PI) + inkDirection * (contour * 0.8 + (random() - 0.5) * 0.54);
      plume = 0.23;
    }
    // When the next strike catches the liquid on its return, pull the
    // core into uneven radial tips. Leave time to recombine between crowns.
    if (!rested && time - crownStart > 2.45 && release > 0.57 && (shear < 0.72 || plume > 0.36 || (sweep > 0.4 && sweep < 0.64))) {
      crownStart = time;
      crownAngle = jetAngle;
      crownPower = release;
      jetCount = 6;
    }
    for (let i = coreCount; i < count; i++) {
      const drop = particles[i];
      const index = i - coreCount;
      const leading = release > 0.8 && sweep > 0.73 && index < 4;
      if (!leading && (drop.flight > 0.08 || random() > fraction)) continue;
      const jet = (index % jetCount) / jetCount;
      const angle = jetAngle + jet * Math.PI * 2 + (random() - 0.5) * (0.52 + plume * 0.59 + (fan ? 0.62 : 0));
      const speed = (0.48 + release * 2.7) * (0.52 + random() * 0.7);
      let vx = Math.cos(angle) * speed;
      let vy = (Math.sin(angle) * (1 - plume * 0.6) + plume * 0.71) * speed;
      if (leading) {
        const axis = index * Math.PI * 0.5 + (random() - 0.5) * 0.92;
        const push = (2.84 + random() * 0.72) * release;
        vx = Math.cos(axis) * push;
        vy = Math.sin(axis) * push;
      }
      if (drop.lift < 0.18) {
        const origin = particles[i % coreCount];
        drop.x = lerp(origin.x, centerX, 0.23);
        drop.y = lerp(origin.y, centerY, 0.23);
        // Use the exposed edge of the last visible stroke facing this jet.
        // Keep some of the ink coming from the centre of the splash.
        if (form.amount > 0.55 && index % 3 !== 0) {
          let reach = 0;
          for (let j = 0; j < form.tipCount; j += 2) {
            const x = form.tips[j],
              y = form.tips[j + 1];
            const distance = (x - form.x) * vx + (y - form.y) * vy;
            if (distance <= reach) continue;
            reach = distance;
            drop.x = x;
            drop.y = y;
          }
        }
      }
      drop.lift = Math.max(drop.lift, release * (0.79 + random() * 0.31));
      drop.flight = 0.13 + release * 0.31 + random() * 0.1;
      drop.hang = Math.max(drop.hang, 0.34 + release * 0.54 + drop.seed * 0.59);
      drop.trail = 0.035 + random() * 0.06;
      drop.vx = vx + velocityX * 0.3;
      drop.vy = vy + velocityY * 0.3 + release * 0.2;
    }
  }

  function excite(now: number, bands: readonly number[]) {
    const [bass, mid, treble, level] = bands;
    const sample = envelope(now, bands);
    const { continuous, interval, energy, floor, audible, melody, bassHit, midHit, highHit, levelHit, rise } = sample;
    if (sample.gap) {
      signalAge = contrast = detailAge = phrase = melodicCharge = 0;
      period = regularity = rhythm = singing = 0;
      previousAttack = -2;
    }
    contour = sample.contour;
    melodicCharge = sample.tonal ? melodicCharge * Math.exp(-interval * 0.45) : 0;
    signalAge = energy > 0.028 ? Math.min(3, signalAge + interval) : Math.max(0, signalAge - interval * 4.4);
    const attack = Math.max(bassHit * 0.72 + midHit * 0.22 + highHit * 0.1, bassHit * 0.81, levelHit * 0.75);
    detailAge = limit(detailAge + interval * (audible > 0.08 ? 1 : -1.6), 0, 1.3);
    phrase = lerp(phrase, energy, 1 - Math.exp(-interval * 1.6));
    const soft = 1 - ease(0.1, 0.255, phrase);
    // A soft onset after silence can bend the ink immediately. A station
    // opening at full volume still needs to warm up before it can scatter.
    const firstNote = continuous && floor < 0.009 && energy < 0.225 ? 1 : 0;
    const detail = soft * audible * Math.max(firstNote, ease(0.08, 0.38, detailAge));
    const flux = (bassHit * 0.44 + midHit * 0.52 + highHit * 0.24) / (0.042 + floor);
    const ripple = detail * ease(0.04, 0.57, flux);
    breath = Math.max(breath, ripple);
    flex = Math.max(flex, limit(attack * 1.95, 0, 0.78));
    twist = lerp(twist, limit((midHit - bassHit) * 2.1 + (treble - mid) * 0.47, -1, 1), 0.26);
    const pressure = ease(0.44, 0.86, level);
    const threshold = Math.max(0.105, contrast * 2.3 + 0.038);
    const accent = attack > threshold || (pressure > 0.72 && attack > Math.max(0.094, contrast * 1.9 + 0.031));
    // A crisp high note can ripple the surface without triggering a burst.
    // The slow envelope may stay raised through a note's decay. Require
    // a fresh increase before that envelope can trigger a second fold.
    const onset = ripple * ease(0.015, 0.09, rise / (0.042 + floor));
    const notePulse = Math.max(attack, highHit * 0.18, onset * 0.2, melody * 0.23);
    const clearNote = signalAge > 0.26 && notePulse > Math.max(0.048, contrast * 1.53 + 0.022);
    const newNote = time - lastNote > 0.115 && (clearNote || onset > 0.32 || melody > 0.46);
    if (newNote) {
      note++;
      lastNote = time;
      noteStrength = limit(notePulse * 2.65 + 0.14, 0, 1);
    }
    // Impulses must not accumulate on the suspended particle field.
    if (newNote) {
      if (rise > 0.003 || melody > 0.46) hearAttack(time, melody, attack);
      inkAge = 0;
      inkPower = noteStrength;
      inkDirection = melody > 0.46 && Math.abs(contour) > 0.1 ? Math.sign(contour) : note % 2 === 0 ? -1 : 1;
      inkBass = ease(0.04, 0.4, bassHit + levelHit * 0.3);
      inkTreble = Math.max(ease(0.02, 0.3, highHit + midHit * 0.3), ripple * 0.78, melody);
      if (melody > 0.35) melodicCharge = Math.min(3, melodicCharge + melody);
      for (let i = 0; i < coreCount; i++) {
        const drop = particles[i];
        const along = coreCount === 1 ? 0 : (i / (coreCount - 1)) * 2 - 1;
        drop.vx += along * inkPower * (0.49 + inkBass * 0.59);
        drop.vy += (1 - Math.abs(along) * 0.68) * inkPower * (0.48 + inkTreble * 0.44) * inkDirection;
      }
    }
    const percussive = signalAge > 0.7 && accent && Math.max(energy, level) > 0.18 && time - lastBreak > lerp(1.19, 0.79, pressure);
    const melodic = newNote && melody > 0.46 && melodicCharge > 1.25 && detailAge > 0.7 && time - lastBreak > 1.55;
    if (percussive || melodic) {
      const release = percussive
        ? limit(0.24 + ease(0.075, 0.37, attack) * 0.54 + pressure * 0.22 + levelHit * 0.33, 0, 1)
        : 0.31 + melody * 0.22 + Math.abs(contour) * 0.13 + pressure * 0.07;
      impulse = Math.max(impulse, release);
      direction = random() > 0.5 ? 1 : -1;
      launchDrops(release, bassHit, midHit, highHit, time - lastBreak > 1.65, !percussive);
      melodicCharge = 0;
      lastBreak = time;
    }
    contrast = lerp(contrast, Math.min(attack, 0.26), 1 - Math.exp(-interval * 2.3));
  }

  function step(dt: number, inputs: readonly number[]) {
    time += dt;
    inkAge += dt;
    noteStrength *= Math.exp(-dt * 5.7);
    const [bass, mid, treble, level] = inputs;
    const inkAccent = inkPower * Math.exp(-inkAge * 5.4);
    const energy = bandLevel(bass, mid, treble);
    // Hold the fluid up across word gaps, then let gravity reclaim it.
    const activity = Math.max(energy, mid * 0.6);
    const lift = ease(0.008, 0.045, activity) * (0.58 + 0.42 * ease(0.025, 0.16, activity));
    presence = lerp(presence, lift, 1 - Math.exp(-dt * (lift > presence ? 21 : 6.5)));
    breath = breath * Math.exp(-dt * 5.6);
    const quiet = 1 - ease(0.11, 0.26, phrase);
    const support = presence * quiet;
    const buoyancy = Math.min(0.9, Math.max(ease(0.017, 0.3, energy) * 0.9, presence * 0.83 + breath * 0.24));
    const tone = energy > 0.018 ? limit((mid - bass * 0.64 + treble * 0.3) / (energy + 0.15), -0.8, 1) : 0;
    timbre = lerp(timbre, (mid - bass + treble * 0.36) / (0.055 + bass + mid + treble), 1 - Math.exp(-dt * 9));
    flex *= Math.exp(-dt * 3.0);
    twist *= Math.exp(-dt * 1.85);
    impulse *= Math.exp(-dt * 2.8);
    updateForm(dt);
    const burst = impulse;
    const currentStrength = Math.max(ease(0.035, 0.23, energy), Math.min(1, presence * 1.23 + breath * 0.3));
    const stretchTarget =
      currentStrength *
      limit(0.47 + 0.25 * Math.sin(time * 0.83 + tone * 1.6) + 0.19 * Math.cos(time * 0.37 + 1.8) + flex * 0.6 + burst * 0.21, 0.19, 1);
    extension = lerp(extension, stretchTarget, 1 - Math.exp(-dt * (stretchTarget > extension ? 5.8 : 2.9)));
    const bendTarget =
      currentStrength *
      (Math.sin(time * 0.51 + tone * 1.2) * 0.92 +
        Math.cos(time * 1.34) * 0.33 +
        twist * 0.9 +
        contour * 0.83 +
        support * (timbre * 0.63 + breath * inkDirection * 0.84));
    bend = lerp(bend, bendTarget, 1 - Math.exp(-dt * 4.1));

    // Gravity pulls the resting pool to the first wall in its direction.
    const gx = 0;
    const gy = -1;
    const gravityScale = Math.max(Math.abs(gx), Math.abs(gy), 0.38);
    const poolX = (0.365 * gx) / gravityScale,
      poolY = (0.393 * gy) / gravityScale;
    const flowX = (Math.sin(time * 0.49) + Math.sin(time * 0.181 + tone) * 0.58) * 0.05 * buoyancy;
    const flowY = Math.sin(time * 0.611 + 1.4) * 0.06 * buoyancy;
    const pressure = ease(0.55, 0.89, level);
    const afloat = Math.max(buoyancy, shapeWeight * ease(0.09, 0.39, presence) * 0.96);
    const targetX = lerp(poolX, flowX * (1 + pressure * 0.72) + gx * 0.1 + direction * burst * 0.073 + support * timbre * 0.067, afloat);
    const targetY = lerp(poolY, 0.012 + flowY * (1 + pressure * 0.47) + gy * 0.042 + burst * 0.14 + breath * 0.085, afloat);
    const gain = 55 + support * 96,
      viscosity = Math.exp(-dt * (11 + support * 6));
    velocityX = (velocityX + (targetX - centerX) * dt * gain) * viscosity;
    velocityY = (velocityY + (targetY - centerY) * dt * gain) * viscosity;
    centerX += velocityX * dt;
    centerY += velocityY * dt;
    const sideGravity = Math.abs(gx) > Math.abs(gy);
    const flow = presence * (1 - ease(0.16, 0.315, phrase)) * (1 - ease(0.02, 0.28, burst)) * ease(0.04, 0.4, detailAge);
    const sway = (Math.sin(time * 0.71) + 0.47 * Math.sin(time * 1.47 + tone)) * buoyancy;
    const spin = sway * (0.36 + extension * 0.27) + twist * 0.52 + flow * (0.46 * Math.sin(time * 1.07) + timbre * 0.48);
    const cos = Math.cos(spin),
      sin = Math.sin(spin);
    const breakSpread = ease(0.33, 0.86, burst);
    const jetRotation = jetAngle + direction * (1 - burst) * 1.3;
    const crownAge = time - crownStart;
    const crown = crownPower * currentStrength * (1 - ease(0.27, 0.79, crownAge)) * (1 - shapeWeight * 0.85);
    // Pressure thins the contour but never rewinds the drawing on a beat.
    const held = shapeWeight * (1 - ease(0.15, 0.83, burst) * 0.17) * (1 - crown * 0.25);
    form.tipCount = 0;
    form.kind = shape;
    form.amount = held;
    if (!form.tear) form.reach = shapeWeight;
    form.flow = flow * (1 - held);
    // A phrase can climb or fall without getting louder. Let the leading
    // edge tip into that change even while the silhouette is fully open.
    form.angle = spin * 0.48 + gx * 0.25 + contour * singing * 0.19;
    form.strike = inkAccent;
    form.beat = lerp(form.beat, Math.max(inkAccent, breath * 0.77), 1 - Math.exp(-dt * 23));
    form.echo = lerp(form.echo, form.beat, 1 - Math.exp(-dt * 4));
    form.bright = lerp(form.bright, limit(0.28 + timbre * 0.7 + treble * 0.51, 0, 1), 1 - Math.exp(-dt * 7));
    // Let the return stroke follow half a cycle per pulse when the meter
    // is reliable. Never synthesize a strike between incoming audio samples.
    const freePace = 1.55 + mid * 0.9 + form.beat * 4 + form.bright;
    form.phase += dt * lerp(freePace, Math.PI / Math.max(0.38, period), rhythm * 0.62);
    form.x = form.y = 0;

    for (let i = 0; i < count; i++) {
      const drop = particles[i];
      drop.flight = Math.max(0, drop.flight - dt);
      drop.hang = Math.max(0, drop.hang - dt);
      const freeFlight = drop.main ? 0 : ease(0, 0.15, drop.flight);
      const suspension = drop.main ? 0 : ease(0, 0.31, drop.hang);
      let aimX,
        aimY,
        r,
        tip = 0,
        axis = 0;
      if (drop.main) {
        const edge = Math.sin(drop.angle * 2 + time * 0.91) + 0.46 * Math.cos(drop.angle * 3 - time * 1.49);
        const wave = buoyancy * (0.011 + 0.028 * flex + 0.006 * treble);
        const along = coreCount === 1 ? 0 : (i / (coreCount - 1)) * 2 - 1;
        const tail = Math.sin(time * 0.57 + tone) * along;
        const waveTime = (inkAge - 0.045 - (along * inkDirection + 1) * 0.056) / 0.105;
        const fold = inkPower * Math.exp(-waveTime * waveTime);
        const curl = flow * (0.5 + 0.5 * Math.sin(time * 1.85 + 1.25 * timbre));
        const ribbonX =
          along * (0.115 + extension * 0.169 + inkAccent * (0.091 + inkBass * 0.115) + flow * 0.044) +
          tail * 0.027 * extension -
          curl * along * along * along * 0.121;
        const ribbonY =
          (along * along - 0.42) * bend * (0.08 + extension * 0.108) +
          along * twist * 0.09 +
          Math.sin(along * 4.2 - time * 1.55) * (0.02 + 0.038 * flex) +
          fold * inkDirection * (0.074 + inkTreble * 0.084) * (1 - Math.pow(Math.abs(along), 3) * 0.65) +
          flow * (0.046 + 0.061 * breath) * Math.sin(along * 4.1 - time * 1.67 + timbre * 1.36) +
          curl * (along * along - 0.42) * (0.2 + 0.076 * breath);
        const ribbon = ease(0.09, 0.82, extension + inkAccent * 0.79 + flow * 0.47);
        let dx = lerp(drop.dx * (1.22 + flex * 0.45) + wave * edge, ribbonX, ribbon);
        let dy = lerp(drop.dy * (0.79 + mid * 0.4 + tone * 0.48) + wave * Math.cos(drop.angle + time * 1.58), ribbonY, ribbon);
        const lobe = jetRotation + (Math.floor((i * jetCount) / coreCount) * 2 * Math.PI) / jetCount;
        const reach = burst * (0.082 + breakSpread * 0.17) * (0.41 + 0.76 * drop.seed);
        dx += reach * Math.cos(lobe) * (1 + shear * 0.4);
        dy += reach * (Math.sin(lobe) + plume * (along * 1.6 - 0.32));
        // Draw the free lobes in towards a tapered spine while their ink
        // feeds the finer strands. The springs still carry each note through it.
        dx = lerp(dx, drop.dx * 0.085 + fold * along * 0.017, held);
        dy = lerp(dy, shape === 1 ? along * 0.088 : drop.dy * 0.14, held);
        if (crown > 0.001) {
          const outer = i > 0 && i % 2 === 0;
          const branch = Math.floor((i - 1) / 2);
          const pulse = inkAccent * (0.61 + inkTreble * 0.39);
          axis = crownAngle + (branch * Math.PI) / 3 + crownAge * direction * 0.69 + (drop.seed - 0.5) * 0.32;
          const length = i === 0 ? 0 : outer ? 0.162 + 0.061 * drop.seed + pulse * 0.11 : 0.083 + pulse * 0.04;
          dx = lerp(dx, Math.cos(axis) * length, crown);
          dy = lerp(dy, Math.sin(axis) * length, crown);
          tip = outer ? crown * ease(0.08, 0.26, crownAge) : 0;
          axis += spin;
        }
        const stretchedX = lerp(dx * (sideGravity ? 0.46 : 1.75), dx, buoyancy);
        const stretchedY = lerp(dy * (sideGravity ? 1.75 : 0.45), dy, buoyancy);
        aimX = centerX + stretchedX * cos - stretchedY * sin;
        aimY = centerY + stretchedX * sin + stretchedY * cos;
        // A stretched neck loses thickness as the fluid gathers at the tips.
        const neck = 0.66 + Math.abs(along) * 0.25 + tail * 0.073;
        const drawnTip = ease(0.34, 0.95, Math.abs(along));
        const thickness = lerp(1, neck, ribbon * (1 - shapeWeight)) * (1 - fold * (0.13 + drawnTip * (0.2 + inkTreble * 0.1)));
        const bodyRadius = drop.size * (0.94 - burst * 0.14 - breakSpread * (0.07 + 0.2 * drop.seed)) * thickness;
        const spine = shape === 1 ? 0.018 - 0.009 * Math.abs(along) : shape === 5 || shape === 6 || shape === 8 || shape >= 10 ? 0 : 0.018;
        const nib = 1 - flow * ribbon * (0.16 + 0.7 * ease(0.46, 1, Math.abs(along)) + 0.11 * Math.sin(time * 1.63 + along * 6));
        r = lerp(bodyRadius * nib, spine, held);
        r = lerp(r, drop.size * (1.06 - tip * 0.28), crown);
      } else {
        drop.lift *= Math.exp(-dt * lerp(1.69 + drop.seed * 0.37, 0.26, suspension));
        // Follow a curved path back to a moving lobe.
        const lobe = particles[i % coreCount];
        const curl = drop.lift * (0.08 + drop.seed * 0.1) * direction;
        aimX = lobe.x - (drop.y - centerY) * curl;
        aimY = lobe.y + (drop.x - centerX) * curl;
        const drips = buoyancy * ease(0.24, 0.62, treble) * 0.12;
        r = drop.size * (Math.pow(drop.lift, 0.82) * 1.78 + drips);
      }
      drop.contact *= Math.exp(-dt * 10);
      drop.r = lerp(drop.r, r, 1 - Math.exp(-dt * 12.5));
      const wall = 0.499 - drop.r;
      aimX = limit(aimX, -wall, wall);
      aimY = limit(aimY, -wall, wall);
      const force = drop.main ? 72 + drop.seed * 34 : lerp(27 + drop.seed * 29, 3.8, suspension) * (1 - freeFlight);
      const drag = Math.exp(-dt * (drop.main ? 9.8 : lerp(lerp(5.7, 3.6, suspension), 1.44, freeFlight)));
      drop.vx = (drop.vx + (aimX - drop.x) * dt * force) * drag;
      drop.vy = (drop.vy + (aimY - drop.y) * dt * force) * drag;
      const gravity = freeFlight * 0.56 + suspension * 0.26;
      drop.vx += gx * dt * gravity;
      drop.vy += gy * dt * gravity;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      if (Math.abs(drop.x) > wall) {
        drop.x = Math.sign(drop.x) * wall;
        hitWall(drop, -Math.sign(drop.x), 0, buoyancy > 0.1);
      }
      if (Math.abs(drop.y) > wall) {
        drop.y = Math.sign(drop.y) * wall;
        hitWall(drop, 0, -Math.sign(drop.y), buoyancy > 0.1);
      }
      const speed = Math.hypot(drop.vx, drop.vy);
      if (freeFlight > 0.5 && speed > 1.25) {
        drop.trail -= dt;
        if (drop.trail <= 0) {
          const drift = 0.27 + random() * 0.34;
          scatter(drop.x, drop.y, drop.vx * drift, drop.vy * drift, drop.r * (0.14 + 0.26 * random()), 0.27 + random() * 0.3);
          drop.trail = 0.038 + random() * 0.052;
        }
      }
      const offset = i * 4;
      // The wet edge clings to the wall briefly while the body recoils.
      // Ease back to round before stretching along the new flight direction.
      const cling = ease(0.1, 0.51, drop.contact);
      const rim = 0.5 - drop.r * 0.24;
      positions[offset] = drop.wallX ? lerp(drop.x, -drop.wallX * rim, cling) : drop.x;
      positions[offset + 1] = drop.wallY ? lerp(drop.y, -drop.wallY * rim, cling) : drop.y;
      positions[offset + 2] = drop.r;
      positions[offset + 3] = (drop.z + buoyancy * 0.16 * Math.sin(time * 0.87 + drop.angle)) * (1 - drop.contact);
      if (drop.main) {
        form.x += drop.x / coreCount;
        form.y += drop.y / coreCount;
      }
      const squash = drop.contact > 0.1;
      const strain = ease(0.11, drop.main ? 1.32 : 2.28, speed) * (1 - ease(0, 0.1, drop.contact));
      stretch[offset] = squash ? drop.wallY : drop.vx;
      stretch[offset + 1] = squash ? -drop.wallX : drop.vy;
      stretch[offset + 2] = squash ? 1 + cling * drop.contact * 1.45 : 1 + strain * (drop.main ? 0.77 : 1.04);
      stretch[offset + 3] = squash ? 0 : strain * 0.63;
      if (tip > 0 && !squash) {
        const weight = tip * (1 - strain * 0.79);
        stretch[offset] = lerp(drop.vx, Math.cos(axis), weight);
        stretch[offset + 1] = lerp(drop.vy, Math.sin(axis), weight);
        stretch[offset + 2] += weight * 0.86;
        stretch[offset + 3] = lerp(stretch[offset + 3], -0.91, weight);
      }
    }
    let active = count;
    // Tangential stretch turns the slow stream into a continuous stroke,
    // while leaving each tip free to follow the motion of the liquid.
    if (form.flow > 0.08 && coreCount > 2) {
      for (let i = 0; i < coreCount; i++) {
        if (particles[i].contact > 0.1) continue;
        const a = Math.max(0, i - 1) * 4,
          b = Math.min(i + 1, coreCount - 1) * 4;
        const offset = i * 4;
        const along = (2 * i) / (coreCount - 1) - 1;
        const tip = ease(0.29, 1, Math.abs(along));
        const dx = positions[b] - positions[a],
          dy = positions[b + 1] - positions[a + 1];
        const influence = form.flow * ease(0.01, 0.06, Math.hypot(dx, dy));
        if (influence > 0.2) {
          stretch[offset] = dx;
          stretch[offset + 1] = dy;
          stretch[offset + 2] += influence * (0.22 + 0.95 * tip);
          stretch[offset + 3] = -along * influence * 0.84;
        }
      }
    }
    for (const speck of mist) {
      if (speck.life <= 0) continue;
      speck.life -= dt;
      if (speck.life <= 0) continue;
      const drag = Math.exp(-dt * 2.9);
      speck.vx = (speck.vx + gx * dt * 1.07) * drag;
      speck.vy = (speck.vy + gy * dt * 1.07) * drag;
      speck.x += speck.vx * dt;
      speck.y += speck.vy * dt;
      const radius = speck.radius * ease(0, 0.29, speck.life);
      const wall = 0.497 - radius;
      if (Math.abs(speck.x) > wall) {
        speck.x = Math.sign(speck.x) * wall;
        speck.vx *= -0.23;
      }
      if (Math.abs(speck.y) > wall) {
        speck.y = Math.sign(speck.y) * wall;
        speck.vy *= -0.23;
      }
      const offset = active++ * 4;
      positions[offset] = speck.x;
      positions[offset + 1] = speck.y;
      positions[offset + 2] = radius;
      stretch[offset] = speck.vx;
      stretch[offset + 1] = speck.vy;
      stretch[offset + 2] = 1 + Math.min(0.85, Math.hypot(speck.vx, speck.vy) * 0.55);
      stretch[offset + 3] = 0.27;
    }
    positions.fill(0, active * 4);
    return { positions, stretch, active, form };
  }
  return { excite, step, capacity: count + sprayCapacity };
}

export type InkFrame = ReturnType<ReturnType<typeof createInkMotion>["step"]>;
