import { playerPavelFluidLicense, playerPavelFluidShaders } from './PlayerPavelFluidShaders';

// GPU pass order, pressure projection and lighting adapted from Pavel Dobryakov's demo.
// This source is embedded in the same document on web and native.
export const playerPavelFluid = playerPavelFluidLicense + '\nconst pavelShaders=' + JSON.stringify(playerPavelFluidShaders) + ';\n' + String.raw`
function createPavelFluid(canvas) {
  const options = { alpha: true, premultipliedAlpha: false, depth: false, stencil: false, antialias: false };
  const webgl2 = canvas.getContext('webgl2', options);
  const gl = webgl2 || canvas.getContext('webgl', options);
  if (!gl) throw Error('WebGL is unavailable');
  if (webgl2) gl.getExtension('EXT_color_buffer_float');
  const floatType = webgl2 ? gl.HALF_FLOAT : gl.getExtension('OES_texture_half_float')?.HALF_FLOAT_OES;
  if (!floatType) throw Error('Half-float textures are unavailable');
  // The simulation only uses half floats. WebGL2 can filter these even
  // on devices without the optional 32-bit float filtering extension.
  const linear = !!webgl2 || !!gl.getExtension('OES_texture_half_float_linear');
  // Query before queuing any shaders. WebKit waits for previously queued
  // GPU work when getExtension is called, even for the parallel extension.
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const resources = [];
  const register = (value, dispose) => { resources.push(() => dispose.call(gl, value)); return value; };
  const dispose = () => { for (const release of resources.reverse()) release(); resources.length = 0; };
  gl.clearColor(0, 0, 0, 1);

  function compile(type, source) {
    const shader = register(gl.createShader(type), gl.deleteShader);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  }
  function createProgram(vertex, name, keywords = '') {
    const program = register(gl.createProgram(), gl.deleteProgram);
    gl.attachShader(program, vertex);
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, keywords + pavelShaders[name]));
    gl.bindAttribLocation(program, 0, 'aPosition');
    gl.linkProgram(program);
    return { program, uniforms: {} };
  }
  // Queue every link before querying status. A read after each individual
  // compile used to serialize the GPU process on the first colour frame.
  function resolveProgram({program, uniforms}) {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const { name } = gl.getActiveUniform(program, i);
      uniforms[name] = gl.getUniformLocation(program, name);
    }
  }
  function createTarget(resolution, internalFormat, format, filter) {
    const texture = gl.createTexture();
    const fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, resolution, resolution, 0, format, floatType, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(fbo);
      return null;
    }
    register(texture, gl.deleteTexture);
    register(fbo, gl.deleteFramebuffer);
    gl.viewport(0, 0, resolution, resolution);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return {
      texture, fbo, resolution, height: resolution, texel: 1 / resolution, texelY: 1 / resolution,
      resize(w,h){
        if(this.resolution===w && this.height===h)return;
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texImage2D(gl.TEXTURE_2D,0,internalFormat,w,h,0,format,floatType,null);
        gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Colour field unavailable');
        this.resolution=w; this.height=h; this.texel=1/w; this.texelY=1/h;
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    };
  }
  function target(resolution, channels, filter = gl.NEAREST) {
    let buffer;
    if (webgl2 && channels === 1) buffer = createTarget(resolution, gl.R16F, gl.RED, filter);
    if (webgl2 && !buffer && channels <= 2) buffer = createTarget(resolution, gl.RG16F, gl.RG, filter);
    buffer ||= createTarget(resolution, webgl2 ? gl.RGBA16F : gl.RGBA, gl.RGBA, filter);
    if (!buffer) throw Error('Renderable half-float textures are unavailable');
    return buffer;
  }
  function pair(resolution, channels, filter) {
    return {
      read: target(resolution, channels, filter),
      write: target(resolution, channels, filter),
      swap() { const previous = this.read; this.read = this.write; this.write = previous; },
    };
  }
  function sample(uniform, source, unit) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.uniform1i(uniform, unit);
  }
  function blit(destination) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, destination?.fbo || null);
    gl.viewport(0, 0, destination?.resolution || canvas.width, destination?.height || canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function bind(pass) { gl.useProgram(pass.program); return pass.uniforms; }
  function texels(uniform, field) { gl.uniform2f(uniform, field.texel, field.texelY); }

  try {
    const buffer = register(gl.createBuffer(), gl.deleteBuffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const vertex = compile(gl.VERTEX_SHADER, pavelShaders.baseVertex);
    const blurVertex = linear && compile(gl.VERTEX_SHADER, pavelShaders.blurVertex);
    const passes = {};
    for (const name of ['transfer', 'clear', 'splat', 'advection', 'divergence', 'curl', 'vorticity', 'pressure', 'gradientSubtract', 'display']) {
      const keywords = name === 'advection' && !linear ? '#define MANUAL_FILTERING\n'
        : name === 'display' && linear ? '#define SHADING\n#define BLOOM\n#define SUNRAYS\n' : '';
      passes[name] = createProgram(vertex, name, keywords);
    }
    if (linear) {
      for (const name of ['bloomPrefilter', 'bloomBlur', 'bloomFinal', 'sunraysMask', 'sunrays', 'blur']) {
        passes[name] = createProgram(name === 'blur' ? blurVertex : vertex, name);
      }
    }
    passes.brush = createProgram(compile(gl.VERTEX_SHADER, pavelShaders.brushVertex), 'brush');
    passes.paint = createProgram(vertex, 'paint');
    const programs = Object.values(passes);
    let linked = 0;
    function ready() {
      if (!parallel) return true;
      while (linked < programs.length) {
        if (!gl.getProgramParameter(programs[linked].program, parallel.COMPLETION_STATUS_KHR)) return false;
        linked++;
      }
      return true;
    }
    gl.flush();
    return { ready, finish, dispose };

    function finish() {
      for (const pass of programs) resolveProgram(pass);
      const filter = linear ? gl.LINEAR : gl.NEAREST;
      const resolution = linear ? 96 : 72;
      const velocity = pair(resolution, 2, filter);
      const pressure = pair(resolution, 1);
      const curl = target(resolution, 1);
      const divergence = target(resolution, 1);
      const baseDye = linear ? 320 : 192;
      const dye = pair(baseDye, 4, filter);
      const bloom = linear && target(96, 4, filter);
      const bloomLayers = linear && [48, 24, 12, 6, 3].map(size => target(size, 4, filter));
      const rayMask = linear && target(96, 4, filter);
      const rays = linear && target(96, 1, filter);
      const raysTemp = linear && target(96, 1, filter);

      const square=[.5,.5,1,1];
      let portrait=false, brushField, velocityScale=1;
      // Transfer the existing wet field on the GPU. Reuse the two texture
      // names so repeated presentation never accumulates old framebuffers.
      function transfer(pair,w,h,rect,multiplier){
        pair.write.resize(w,h);
        const u=bind(passes.transfer);
        sample(u.uTexture,pair.read,0);
        gl.uniform4fv(u.rect,rect);
        gl.uniform1f(u.multiplier,multiplier);
        blit(pair.write);
        pair.read.resize(w,h);
        pair.swap();
      }
      function resize(stage){
        const wide=!!stage?.wide;
        const aspect=wide?canvas.height/canvas.width:1;
        const height=w=>Math.max(1,Math.round(w*aspect));
        const dyeWidth=wide ? Math.min(canvas.width,linear?864:480,Math.floor(Math.sqrt(1440000/aspect))) : baseDye;
        const grid=wide ? (linear?168:112) : resolution;
        const screen=wide && !portrait ? stage.origin : square;
        const old=velocity.read.resolution;
        const gain=grid/old;
        transfer(velocity,grid,height(grid),screen,gain*screen[2]);
        transfer(dye,dyeWidth,height(dyeWidth),screen,1);
        for(const field of [pressure.read,pressure.write,curl,divergence])field.resize(grid,height(grid));
        brushField?.resize(dyeWidth,height(dyeWidth));
        if(linear){
          const light=wide?192:96;
          for(const field of [bloom,rayMask,rays,raysTemp])field.resize(light,height(light));
          bloomLayers.forEach((field,i)=>{
            const w=light>>(i+1);
            field.resize(w,height(w));
          });
        }
        velocityScale=grid/resolution;
        portrait=wide;
      }

      // One batch for the whole brush. Never run a full velocity/dye splat
      // per dab. Allocate this field only when music has formed a drawing.
      function createBrush() {
        const field = brushField = target(dye.read.resolution, 2, filter);
        field.resize(dye.read.resolution,dye.read.height);
        const mark = passes.brush, colour = passes.paint;
        const strokes = register(gl.createBuffer(), gl.deleteBuffer);
        const elements = register(gl.createBuffer(), gl.deleteBuffer);
        const vertices = new Float32Array(inkStrokeCapacity * 16);
        const indices = new Uint16Array(inkStrokeCapacity * 6);
        for (let i = 0; i < inkStrokeCapacity; i++) {
          const j = i * 4;
          indices.set([j, j+1, j+2, j+2, j+1, j+3], i * 6);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
        let cursor = 0, aspect = 1;
        function deposit(x, y, ux, uy, length, width) {
          width = Math.max(width, 1.18 * field.texel);
          for (let corner = 0; corner < 4; corner++) {
            const s = (corner & 1) ? 1.52 : -1.52;
            const t = (corner & 2) ? 1.52 : -1.52;
            vertices[cursor++] = x + ux*length*s - uy*width*t;
            vertices[cursor++] = y + (uy*length*s + ux*width*t)*aspect;
            vertices[cursor++] = s;
            vertices[cursor++] = t;
          }
        }
        return (form, hue, dt) => {
          cursor = 0;
          aspect = canvas.width / canvas.height;
          form.portrait=Math.max(0,1-aspect);
          drawInkForm(form, deposit);
          if (!cursor) return;
          bind(mark);
          gl.bindFramebuffer(gl.FRAMEBUFFER, field.fbo);
          gl.viewport(0, 0, field.resolution, field.height);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.bindBuffer(gl.ARRAY_BUFFER, strokes);
          gl.bufferData(gl.ARRAY_BUFFER, vertices.subarray(0, cursor), gl.DYNAMIC_DRAW);
          gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.enable(gl.BLEND);
          gl.drawElements(gl.TRIANGLES, cursor / 16 * 6, gl.UNSIGNED_SHORT, 0);
          gl.disable(gl.BLEND);
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

          const uniforms = bind(colour);
          sample(uniforms.uBrush, field, 0);
          sample(uniforms.uDye, dye.read, 1);
          sample(uniforms.uVelocity, velocity.read, 2);
          const wetness = (1 - Math.exp(-dt * 44)) * Math.min(1, form.amount * 2) * (1 - form.tear);
          gl.uniform4f(uniforms.phrase, hue, form.phase, form.beat, wetness);
          gl.uniform2f(uniforms.center, form.x, form.y);
          blit(dye.write);
          dye.swap();
        };
      }
      let brush;
      function paint(form, hue, dt) {
        brush ||= createBrush();
        brush(form, hue, dt);
      }

      function splat(x, y, dx, dy, color, radius) {
        const uniforms = bind(passes.splat);
        gl.uniform1f(uniforms.aspectRatio, canvas.width / canvas.height);
        gl.uniform2f(uniforms.point, x, y);
        gl.uniform1f(uniforms.radius, radius * canvas.width / canvas.height);
        if (dx || dy) {
          sample(uniforms.uTarget, velocity.read, 0);
          gl.uniform3f(uniforms.color, dx * velocityScale, dy * velocityScale, 0);
          blit(velocity.write);
          velocity.swap();
        }
        sample(uniforms.uTarget, dye.read, 0);
        gl.uniform3f(uniforms.color, color[0], color[1], color[2]);
        blit(dye.write);
        dye.swap();
      }
      function step(dt, rotation, focus = 0) {
        let uniforms = bind(passes.curl);
        texels(uniforms.texelSize, velocity.read);
        sample(uniforms.uVelocity, velocity.read, 0);
        blit(curl);

        uniforms = bind(passes.vorticity);
        texels(uniforms.texelSize, velocity.read);
        sample(uniforms.uVelocity, velocity.read, 0);
        sample(uniforms.uCurl, curl, 1);
        gl.uniform1f(uniforms.curl, rotation);
        gl.uniform1f(uniforms.dt, dt);
        blit(velocity.write);
        velocity.swap();

        uniforms = bind(passes.divergence);
        texels(uniforms.texelSize, velocity.read);
        sample(uniforms.uVelocity, velocity.read, 0);
        blit(divergence);

        uniforms = bind(passes.clear);
        sample(uniforms.uTexture, pressure.read, 0);
        gl.uniform1f(uniforms.value, .8);
        blit(pressure.write);
        pressure.swap();

        uniforms = bind(passes.pressure);
        texels(uniforms.texelSize, pressure.read);
        sample(uniforms.uDivergence, divergence, 0);
        for (let iteration = 0; iteration < 16; iteration++) {
          sample(uniforms.uPressure, pressure.read, 1);
          blit(pressure.write);
          pressure.swap();
        }

        uniforms = bind(passes.gradientSubtract);
        texels(uniforms.texelSize, velocity.read);
        sample(uniforms.uPressure, pressure.read, 0);
        sample(uniforms.uVelocity, velocity.read, 1);
        blit(velocity.write);
        velocity.swap();

        uniforms = bind(passes.advection);
        texels(uniforms.texelSize, velocity.read);
        gl.uniform1f(uniforms.dt, dt);
        for (const field of [velocity, dye]) {
          if (!linear) texels(uniforms.dyeTexelSize, field.read);
          sample(uniforms.uVelocity, velocity.read, 0);
          sample(uniforms.uSource, field.read, 1);
          gl.uniform1f(uniforms.dissipation, field === velocity ? .32 + focus * 2.1 : 1.02 + focus * 1.38);
          blit(field.write);
          field.swap();
        }
      }
      function applyBloom() {
        const threshold = .67;
        const knee = .7 * threshold + .0001;
        let uniforms = bind(passes.bloomPrefilter);
        gl.uniform3f(uniforms.curve, threshold - knee, knee * 2, .25 / knee);
        gl.uniform1f(uniforms.threshold, threshold);
        sample(uniforms.uTexture, dye.read, 0);
        blit(bloom);

        uniforms = bind(passes.bloomBlur);
        let previous = bloom;
        for (const layer of bloomLayers) {
          texels(uniforms.texelSize, previous);
          sample(uniforms.uTexture, previous, 0);
          blit(layer);
          previous = layer;
        }
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.enable(gl.BLEND);
        for (let i = bloomLayers.length - 2; i >= 0; i--) {
          texels(uniforms.texelSize, previous);
          sample(uniforms.uTexture, previous, 0);
          blit(bloomLayers[i]);
          previous = bloomLayers[i];
        }
        gl.disable(gl.BLEND);
        uniforms = bind(passes.bloomFinal);
        texels(uniforms.texelSize, previous);
        sample(uniforms.uTexture, previous, 0);
        gl.uniform1f(uniforms.intensity, .68);
        blit(bloom);
      }
      function applySunrays() {
        let uniforms = bind(passes.sunraysMask);
        sample(uniforms.uTexture, dye.read, 0);
        blit(rayMask);
        uniforms = bind(passes.sunrays);
        gl.uniform1f(uniforms.weight, .62);
        sample(uniforms.uTexture, rayMask, 0);
        blit(rays);
        uniforms = bind(passes.blur);
        gl.uniform2f(uniforms.texelSize, rays.texel, 0);
        sample(uniforms.uTexture, rays, 0);
        blit(raysTemp);
        gl.uniform2f(uniforms.texelSize, 0, rays.texelY);
        sample(uniforms.uTexture, raysTemp, 0);
        blit(rays);
      }
      function render(stage) {
        if (linear) { applyBloom(); applySunrays(); }
        const uniforms = bind(passes.display);
        gl.uniform4fv(uniforms.origin,stage?.origin||square);
        gl.uniform1f(uniforms.reveal,stage?.reveal??1);
        gl.uniform1f(uniforms.closing,stage?.closing?1:0);
        gl.uniform2f(uniforms.texelSize, 1 / canvas.width, 1 / canvas.height);
        sample(uniforms.uTexture, dye.read, 0);
        if (linear) {
          sample(uniforms.uBloom, bloom, 1);
          sample(uniforms.uSunrays, rays, 2);
        }
        blit(null);
      }
      return { splat, step, paint, render, resize, dispose };
    }
  } catch (error) {
    dispose();
    throw error;
  }
}
`;
