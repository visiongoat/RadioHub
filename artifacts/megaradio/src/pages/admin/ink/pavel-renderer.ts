import { drawInkForm, inkStrokeCapacity } from "./forms";
import type { InkFrame } from "./motion";
import { playerPavelFluidShaders as pavelShaders } from "./pavel-shaders";

type Uniform = WebGLUniformLocation | null;
type Pass = { program: WebGLProgram; uniforms: Record<string, Uniform> };
type Target = {
  texture: WebGLTexture;
  fbo: WebGLFramebuffer;
  resolution: number;
  texel: number;
};

// GPU pass order, pressure projection and lighting adapted from Pavel Dobryakov's demo.
// Preserve the last frame on the gallery's dedicated canvas while playback is paused.
export function createPavelFluid(canvas: HTMLCanvasElement) {
  const options: WebGLContextAttributes = {
    alpha: false,
    depth: false,
    stencil: false,
    antialias: false,
    preserveDrawingBuffer: true,
  };
  const webgl2 = canvas.getContext("webgl2", options);
  const context = webgl2 ?? canvas.getContext("webgl", options);
  if (!context) throw Error("WebGL is unavailable");
  const gl = context;
  webgl2?.getExtension("EXT_color_buffer_float");
  const halfFloat = webgl2?.HALF_FLOAT ?? gl.getExtension("OES_texture_half_float")?.HALF_FLOAT_OES;
  if (!halfFloat) throw Error("Half-float textures are unavailable");
  const floatType = halfFloat;
  const linear = !!gl.getExtension(webgl2 ? "OES_texture_float_linear" : "OES_texture_half_float_linear");
  const resources: (() => void)[] = [];
  function register<T extends object>(resource: T | null, release: (resource: T) => void): T {
    if (!resource) throw Error("WebGL resource allocation failed");
    resources.push(() => release.call(gl, resource));
    return resource;
  }
  function releaseSince(start: number) {
    while (resources.length > start) resources.pop()?.();
  }
  function dispose() {
    if (!resources.length) return;
    gl.useProgram(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disableVertexAttribArray(0);
    releaseSince(0);
  }
  gl.clearColor(0, 0, 0, 1);

  function compile(type: number, source: string) {
    const shader = register(gl.createShader(type), gl.deleteShader);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader) ?? "Pavel shader compilation failed");
    return shader;
  }
  function createProgram(vertex: WebGLShader, name: keyof typeof pavelShaders, keywords = ""): Pass {
    const program = register(gl.createProgram(), gl.deleteProgram);
    gl.attachShader(program, vertex);
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, keywords + pavelShaders[name]));
    gl.bindAttribLocation(program, 0, "aPosition");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program) ?? "Pavel program link failed");
    const uniforms: Pass["uniforms"] = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const active = gl.getActiveUniform(program, i);
      if (active) uniforms[active.name] = gl.getUniformLocation(program, active.name);
    }
    return { program, uniforms };
  }
  function createTarget(resolution: number, internalFormat: number, format: number, filter: number): Target | null {
    const start = resources.length;
    const texture = register(gl.createTexture(), gl.deleteTexture);
    const fbo = register(gl.createFramebuffer(), gl.deleteFramebuffer);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, resolution, resolution, 0, format, floatType, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      releaseSince(start);
      return null;
    }
    gl.viewport(0, 0, resolution, resolution);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, fbo, resolution, texel: 1 / resolution };
  }
  function target(resolution: number, channels: 1 | 2 | 4, filter: number = gl.NEAREST) {
    let buffer: Target | null = null;
    if (webgl2 && channels === 1) buffer = createTarget(resolution, webgl2.R16F, webgl2.RED, filter);
    if (webgl2 && !buffer && channels <= 2) buffer = createTarget(resolution, webgl2.RG16F, webgl2.RG, filter);
    buffer ||= createTarget(resolution, webgl2?.RGBA16F ?? gl.RGBA, gl.RGBA, filter);
    if (!buffer) throw Error("Renderable half-float textures are unavailable");
    return buffer;
  }
  function pair(resolution: number, channels: 1 | 2 | 4, filter?: number) {
    return {
      read: target(resolution, channels, filter),
      write: target(resolution, channels, filter),
      swap() {
        const previous = this.read;
        this.read = this.write;
        this.write = previous;
      },
    };
  }
  function sample(uniform: Uniform, source: Target, unit: number) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.uniform1i(uniform, unit);
  }
  function blit(destination: Target | null) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, destination?.fbo || null);
    gl.viewport(0, 0, destination?.resolution || canvas.width, destination?.resolution || canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function bind(pass: Pass) {
    gl.useProgram(pass.program);
    return pass.uniforms;
  }
  function texels(uniform: Uniform, field: Target) {
    gl.uniform2f(uniform, field.texel, field.texel);
  }

  try {
    const buffer = register(gl.createBuffer(), gl.deleteBuffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const vertex = compile(gl.VERTEX_SHADER, pavelShaders.baseVertex);
    const passes = {
      clear: createProgram(vertex, "clear"),
      splat: createProgram(vertex, "splat"),
      advection: createProgram(vertex, "advection", linear ? "" : "#define MANUAL_FILTERING\n"),
      divergence: createProgram(vertex, "divergence"),
      curl: createProgram(vertex, "curl"),
      vorticity: createProgram(vertex, "vorticity"),
      pressure: createProgram(vertex, "pressure"),
      gradientSubtract: createProgram(vertex, "gradientSubtract"),
      display: createProgram(vertex, "display", linear ? "#define SHADING\n#define BLOOM\n#define SUNRAYS\n" : ""),
    };
    const filter = linear ? gl.LINEAR : gl.NEAREST;
    const resolution = linear ? 96 : 72;
    const velocity = pair(resolution, 2, filter);
    const pressure = pair(resolution, 1);
    const curl = target(resolution, 1);
    const divergence = target(resolution, 1);
    const dye = pair(linear ? 320 : 192, 4, filter);
    // Both sides of the simulation persist across frames. The remaining
    // passes overwrite their scratch targets on the next step or render.
    function reset() {
      if (!resources.length) return;
      for (const field of [dye, velocity, pressure]) {
        for (const target of [field.read, field.write]) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    const effects = linear
      ? {
          bloomPrefilter: createProgram(vertex, "bloomPrefilter"),
          bloomBlur: createProgram(vertex, "bloomBlur"),
          bloomFinal: createProgram(vertex, "bloomFinal"),
          sunraysMask: createProgram(vertex, "sunraysMask"),
          sunrays: createProgram(vertex, "sunrays"),
          blur: createProgram(compile(gl.VERTEX_SHADER, pavelShaders.blurVertex), "blur"),
          bloom: target(96, 4, filter),
          bloomLayers: [48, 24, 12, 6, 3].map((size) => target(size, 4, filter)),
          rayMask: target(96, 4, filter),
          rays: target(96, 1, filter),
          raysTemp: target(96, 1, filter),
        }
      : null;
    type Effects = NonNullable<typeof effects>;

    // One batch for the whole brush. Never run a full velocity/dye splat
    // per dab. Allocate this field only when music has formed a drawing.
    function createBrush() {
      const field = target(dye.read.resolution, 2, filter);
      const mark = createProgram(compile(gl.VERTEX_SHADER, pavelShaders.brushVertex), "brush");
      const colour = createProgram(vertex, "paint");
      const strokes = register(gl.createBuffer(), gl.deleteBuffer);
      const elements = register(gl.createBuffer(), gl.deleteBuffer);
      const vertices = new Float32Array(inkStrokeCapacity * 16);
      const indices = new Uint16Array(inkStrokeCapacity * 6);
      for (let i = 0; i < inkStrokeCapacity; i++) {
        const j = i * 4;
        indices.set([j, j + 1, j + 2, j + 2, j + 1, j + 3], i * 6);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      let cursor = 0;
      function deposit(x: number, y: number, ux: number, uy: number, length: number, width: number) {
        width = Math.max(width, 1.18 * field.texel);
        for (let corner = 0; corner < 4; corner++) {
          const s = corner & 1 ? 1.52 : -1.52;
          const t = corner & 2 ? 1.52 : -1.52;
          vertices[cursor++] = x + ux * length * s - uy * width * t;
          vertices[cursor++] = y + uy * length * s + ux * width * t;
          vertices[cursor++] = s;
          vertices[cursor++] = t;
        }
      }
      return (form: InkFrame["form"], hue: number, dt: number) => {
        cursor = 0;
        drawInkForm(form, deposit);
        if (!cursor) return;
        bind(mark);
        gl.bindFramebuffer(gl.FRAMEBUFFER, field.fbo);
        gl.viewport(0, 0, field.resolution, field.resolution);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindBuffer(gl.ARRAY_BUFFER, strokes);
        gl.bufferData(gl.ARRAY_BUFFER, vertices.subarray(0, cursor), gl.DYNAMIC_DRAW);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.enable(gl.BLEND);
        gl.drawElements(gl.TRIANGLES, (cursor / 16) * 6, gl.UNSIGNED_SHORT, 0);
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
    let brush: ReturnType<typeof createBrush> | undefined;
    function paint(form: InkFrame["form"], hue: number, dt: number) {
      if (!resources.length) return;
      if (!brush) {
        try {
          brush = createBrush();
        } catch (error) {
          dispose();
          throw error;
        }
      }
      brush(form, hue, dt);
    }

    function splat(x: number, y: number, dx: number, dy: number, color: readonly number[], radius: number) {
      if (!resources.length) return;
      const uniforms = bind(passes.splat);
      gl.uniform1f(uniforms.aspectRatio, canvas.width / canvas.height);
      gl.uniform2f(uniforms.point, x, y);
      gl.uniform1f(uniforms.radius, radius);
      if (dx || dy) {
        sample(uniforms.uTarget, velocity.read, 0);
        gl.uniform3f(uniforms.color, dx, dy, 0);
        blit(velocity.write);
        velocity.swap();
      }
      sample(uniforms.uTarget, dye.read, 0);
      gl.uniform3f(uniforms.color, color[0], color[1], color[2]);
      blit(dye.write);
      dye.swap();
    }
    function step(dt: number, rotation: number, focus = 0) {
      if (!resources.length) return;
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
      gl.uniform1f(uniforms.value, 0.8);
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
        gl.uniform1f(uniforms.dissipation, field === velocity ? 0.32 + focus * 2.1 : 1.02 + focus * 1.38);
        blit(field.write);
        field.swap();
      }
    }
    function applyBloom(fx: Effects) {
      const { bloom, bloomLayers } = fx;
      const threshold = 0.67;
      const knee = 0.7 * threshold + 0.0001;
      let uniforms = bind(fx.bloomPrefilter);
      gl.uniform3f(uniforms.curve, threshold - knee, knee * 2, 0.25 / knee);
      gl.uniform1f(uniforms.threshold, threshold);
      sample(uniforms.uTexture, dye.read, 0);
      blit(bloom);

      uniforms = bind(fx.bloomBlur);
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
      uniforms = bind(fx.bloomFinal);
      texels(uniforms.texelSize, previous);
      sample(uniforms.uTexture, previous, 0);
      gl.uniform1f(uniforms.intensity, 0.68);
      blit(bloom);
    }
    function applySunrays(fx: Effects) {
      const { rays, raysTemp, rayMask } = fx;
      let uniforms = bind(fx.sunraysMask);
      sample(uniforms.uTexture, dye.read, 0);
      blit(rayMask);
      uniforms = bind(fx.sunrays);
      gl.uniform1f(uniforms.weight, 0.62);
      sample(uniforms.uTexture, rayMask, 0);
      blit(rays);
      uniforms = bind(fx.blur);
      gl.uniform2f(uniforms.texelSize, rays.texel, 0);
      sample(uniforms.uTexture, rays, 0);
      blit(raysTemp);
      gl.uniform2f(uniforms.texelSize, 0, rays.texel);
      sample(uniforms.uTexture, raysTemp, 0);
      blit(rays);
    }
    function render() {
      if (!resources.length) return;
      if (effects) {
        applyBloom(effects);
        applySunrays(effects);
      }
      const uniforms = bind(passes.display);
      sample(uniforms.uTexture, dye.read, 0);
      if (effects) {
        gl.uniform2f(uniforms.texelSize, 1 / canvas.width, 1 / canvas.height);
        sample(uniforms.uBloom, effects.bloom, 1);
        sample(uniforms.uSunrays, effects.rays, 2);
      }
      blit(null);
    }
    return { splat, step, paint, render, reset, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
