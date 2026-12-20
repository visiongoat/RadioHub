// Feed the same stream meter into two kinds of marks: travelling ribbons
// and short-lived figures. Both deposit pigment in the same velocity field.
export const playerPavelAudio = String.raw`
const pavelAudioThreshold = .025;
function createPavelAudio(engine, random = Math.random) {
  const settleSeconds = 1.8, glideSeconds = 2.85;
  let glide = 0;
  function response(value) {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  }
  let phase = .66, hue = .56, angle = .62, direction = 1;
  let lastNote = null, tail = 0, rest = 0, seeded = false, stroke = null;
  let heard = 0, next = 1.65 + random() * 1.3, age = 0, releaseAt = 0;
  let beatGap = 2, interval = .5, pace = 0, tone = 0, quiet = 0;
  let figureHue = 0, opening = 0;
  const recent = [];
  const form = {
    kind:0, amount:0, reach:0, tear:0, phase:0, beat:0, echo:0, bright:0, strike:0,
    x:0, y:0, angle:0, facing:1, variation:0, tips:new Float32Array(48), tipCount:0,
  };

  function pigment(hue, strength) {
    const h = (hue % 1 + 1) % 1 * 6;
    return [0, 4, 2].map(channel => {
      const k = (h + channel) % 6;
      return strength * (1 - .994 * Math.max(0, Math.min(k, 4 - k, 1)));
    });
  }
  function seed(reduced) {
    const drift = reduced ? .55 : 1;
    engine.splat(.31, .54, 600 * drift, 325 * drift, pigment(.51, .85), .0038);
    engine.splat(.70, .44, -620 * drift, -370 * drift, pigment(.85, .89), .0045);
    engine.splat(.58, .69, -400 * drift, 280 * drift, pigment(.67, .57), .0025);
    tail = settleSeconds;
    seeded = true;
  }
  function resetBeat() {
    glide = 0;
    lastNote = stroke = null;
    form.kind = form.amount = form.strike = form.beat = form.echo = 0;
    rest = quiet = heard = pace = tone = 0;
    beatGap = 2;
    next = 1.65 + random() * 1.3;
  }
  function startFigure(power, low, high) {
    // Separate from the listening history, signature clock and particles
    // of the monochrome mode. Timbre and pulse steer the shared brush set.
    const colour = Math.max(-1, Math.min(1, tone + .45 * high - .58 * low));
    form.kind = pickInkBrush(random, recent, colour, 2 * pace - 1);
    recent.push(form.kind);
    if (recent.length > recentLimit) recent.shift();
    form.facing = random() < .5 ? -1 : 1;
    form.variation = random() * 2 - 1;
    form.reach = form.amount = form.tear = form.tipCount = age = 0;
    opening = .12 + power * .08;
    releaseAt = 3.4 + random() * 1.35 + (1 - pace) * .75;
    next = heard + releaseAt + 5.3 + random() * 6.7;
    figureHue = hue + .32;
  }
  // Use the last painted tips, so a beat can unwind a wing or a fin
  // into the current. Keep the original arc where there is no nearby tip.
  function nearestTip(x, y) {
    let best = .16, index = -1;
    for (let i = 0; i < form.tipCount; i += 2) {
      const along = x * (form.tips[i] - form.x) + y * (form.tips[i+1] - form.y);
      if (along > best) { best = along; index = i; }
    }
    return index;
  }
  let driftTime = 0, driftStroke = 0;
  function update(dt, input, beat, reduced, coasting = false) {
    const [tiltX, tiltY, bass, mid, treble, level] = input;
    if (!seeded) {
      seed(reduced);
      if (reduced) for (let i = 0; i < 10; i++) engine.step(1 / 36, 30);
    }
    if (reduced) {
      resetBeat();
      tail = 0;
      return false;
    }

    const audible = level > pavelAudioThreshold;
    const pulse = beat.pulse;
    const note = pulse ? pulse.id : beat.note;
    const attack = audible && lastNote !== null && note !== lastNote;
    const power = attack ? (pulse ? pulse.power : beat.noteStrength) : 0;
    const low = pulse ? pulse.low : bass;
    const high = pulse ? pulse.high : treble;
    lastNote = note;
    beatGap += dt;
    form.strike = Math.max(power, form.strike * Math.exp(-dt * 7.8));
    form.beat += (form.strike - form.beat) * (1 - Math.exp(-dt * 29));
    form.echo += (form.beat - form.echo) * (1 - Math.exp(-dt * 5));
    if (audible) {
      quiet = 0;
      heard += dt;
      rest += dt;
      phase += dt * (.29 + .83 * mid + .44 * level);
      hue += direction * dt * (.029 + .042 * mid + .028 * treble);
      tone += ((mid - bass + .5 * treble) / (.06 + bass + mid + treble) - tone) * (1 - Math.exp(-dt * 3));
      tail = settleSeconds;
      if (attack) {
        if (beatGap > .18 && beatGap < 1.35) {
          const matched = Math.abs(beatGap - interval) < interval * .21;
          pace += ((matched ? 1 : 0) - pace) * .32;
          interval = matched ? interval * .78 + beatGap * .22 : beatGap;
        } else if (beatGap >= 1.35) pace = 0;
        beatGap = rest = 0;
        if (pulse && Math.abs(pulse.bend) > .27) direction = Math.sign(pulse.bend);
        hue += direction * (.012 + .037 * high);
        angle += direction * (1.24 + low * .91 + high * .54 + .47 * tone);
        if (!form.kind && heard >= next && engine.paint) startFigure(power, low, high);
        const x = Math.cos(angle), y = Math.sin(angle);
        stroke = { x, y, at:0, power, hue, low, high,
          tip:form.kind ? nearestTip(x, y) : -1,
          opposite:form.kind ? nearestTip(-x, -y) : -1 };
      }
    } else {
      tail = Math.max(0, tail - dt);
      quiet += dt;
      rest = 0;
      stroke = null;
    }

    if (form.kind) {
      age += dt;
      // The leading strokes grow outwards, never winding back between beats.
      opening = Math.min(1, opening + dt * .44 + power * .19);
      form.reach = Math.min(opening, age * .93 + .14);
      form.amount = Math.min(1, form.reach * 1.24);
      form.phase += dt * (1.5 + .81 * mid + 3.9 * form.beat + pace * 1.12 / interval);
      form.bright = Math.min(1, .32 + .55 * treble + .38 * mid);
      form.angle = Math.sin(phase * .86) * .16 + .14 * tiltX + .16 * (form.beat - form.echo);
      form.x = Math.sin(phase * .93) * .053 + tiltX * .048;
      form.y = Math.cos(phase * 1.15) * .041 + (tiltY + 1) * .031;
      if (form.tear || quiet > .24 || age > releaseAt + .96 || (age > releaseAt && attack)) {
        form.tear = Math.min(1, form.tear + dt / .36);
        if (form.tear === 1) form.kind = 0;
      }
    }
    const focus = form.kind ? form.amount * (1 - form.tear) : 0;
    if (stroke) {
      // Bass moves a wide front. Bright attacks peel fine strands off
      // opposite sides. During a drawing, move the jets to its perimeter.
      const { x, y, at, power, hue, low, high } = stroke;
      const travel = .32 + focus * .025 - at * (1.63 + power) * (1 - focus * .8);
      // Rotate the same impulse outwards while a figure opens. Normalise
      // the direction so the hit does not go soft halfway through a turn.
      const radial = focus * 1.55 - 1;
      const tangent = direction * (.46 + .25 * high);
      const speed = (140 + 910 * power + 135 * low) * (1 - focus * .12) * (1 - at * 9)
        / Math.hypot(radial, tangent);
      const weight = (.43 + .82 * power) * (1 - at * 5) * (1 - focus * .57) * Math.min(1.46, dt * 32);
      const radius = (.00145 + low * .0028 + power * .00092) * (1 - .44 * focus);
      const along = speed * radial;
      const across = speed * tangent;
      const sides = at === 0 || low > .55 ? 2 : 1;
      for (let i = 0; i < sides; i++) {
        const side = i ? -1 : 1;
        const tip = i ? stroke.opposite : stroke.tip;
        const tether = tip >= 0 && tip < form.tipCount ? focus * (.84 - at * 4) : 0;
        let px = side * (x * travel - y * .065), py = side * (y * travel + x * .065);
        if (tether) {
          px += (form.tips[tip] - px) * tether;
          py += (form.tips[tip+1] - py) * tether;
        }
        const ink = hue + (i ? .18 + .09 * high : at * direction);
        engine.splat(.5 + px, .5 + py,
          (x * along - y * across) * (i ? -.82 : 1) + (i ? 0 : tiltX * 100),
          (y * along + x * across) * (i ? -.82 : 1) + (i ? 0 : tiltY * 45),
          pigment(ink, weight * (i ? .92 : 1)), radius * (i ? .78 : 1) * (1 - .25 * tether));
      }
      stroke.at += dt;
      if (stroke.at >= .092) stroke = null;
    } else if (audible && rest > .19 && beatGap > .24) {
      // Sustained sound paints a continuous arc rather than a second kick.
      const x = Math.cos(phase * 2.3), y = Math.sin(phase * 2.3);
      const radius = .28 + focus * .085;
      const speed = 84 + 150 * mid + 110 * treble;
      engine.splat(.5 + x * radius, .5 + y * radius, -y * speed + tiltX * 65, x * speed + tiltY * 40,
        pigment(hue + tone * .13, (.40 + level * .56) * (1 - focus * .6)), .002 + bass * .0014);
      rest = 0;
    }
    if (coasting && !audible) {
      // Keep dye moving across a gap in the stream analyser. This does
      // not advance heard time, fire a beat, or claim a microphone signal.
      driftTime += dt;
      driftStroke -= dt;
      tail = Math.max(tail, .96);
      if (driftStroke <= 0) {
        const a = driftTime * .95;
        engine.splat(.5 + .21 * Math.cos(a), .5 + .17 * Math.sin(a),
          -125 * Math.sin(a), 122 * Math.cos(a), pigment(hue + .08 * a, .32), .0021);
        driftStroke = .34;
      }
    }
    // Give a flick time to travel, even when paused. Only the fluid moves:
    // this clock never creates a beat or advances the audio figures.
    glide = Math.max(0, glide - dt);
    if (tail > 0 || glide > 0) {
      const flow = response(glide / (glideSeconds - .62));
      const rate = Math.max((tail / settleSeconds) ** 2, flow * 1.12);
      engine.step(Math.min(.05, dt * rate), 28 + mid * 15 + treble * 13 + flow * 6, focus);
      if (form.kind) engine.paint(form, figureHue + .046 * Math.sin(phase), dt);
    }
    return tail > 0 || glide > 0;
  }
  function release(power,origin) {
    for(let i=0;i<7;i++){
      const a = angle + i * Math.PI*2/7;
      const x = Math.cos(a), y = Math.sin(a);
      const force = 590 + 300 * power;
      engine.splat(origin[0]+x*.32*origin[2], origin[1]+y*.32*origin[3],
        (x-y*.34)*force, (y+x*.34)*force, pigment(hue+.11*x,.88), .0018);
    }
    tail = settleSeconds;
    return hue;
  }
  let fingerHue=.61;
  function touch(x,y,dx,dy,tap) {
    const distance=Math.hypot(dx,dy);
    const speed=response((distance-.004)/.091);
    fingerHue=(fingerHue+(tap?.29:.003+distance*.41))%1;
    const angle=fingerHue*2*Math.PI;
    // Keep fine strokes responsive and preserve the direction of quick
    // swipes that arrive between frames. Limit total injected velocity.
    const kick=tap?460*(1-speed):0;
    const force=9850-1350*speed;
    const vx=dx*force+Math.cos(angle)*kick,vy=dy*force+Math.sin(angle)*kick;
    const scale=Math.min(1,1320/Math.max(1,Math.hypot(vx,vy)));
    engine.splat(x,y,vx*scale,vy*scale,
      pigment(fingerHue,tap?.86:.30+speed*.19),tap?.0036:.00185+speed*.0009);
    glide=glideSeconds;
    tail=settleSeconds;
  }
  return { update, resetBeat, release, touch };
}
`;
