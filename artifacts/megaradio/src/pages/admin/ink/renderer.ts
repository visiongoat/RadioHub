import { drawInkForm, drawInkTails, inkStrokeCapacity } from "./forms";
import { ease, type InkFrame } from "./motion";
import { dropFragment, dropVertex, playerFluidShader } from "./shaders";

export function createInkRenderer(gl: WebGLRenderingContext, capacity: number) {
  function shader(type: number, source: string) {
    const compiled = gl.createShader(type);
    if (!compiled) throw Error("Ink shader unavailable");
    gl.shaderSource(compiled, source);
    gl.compileShader(compiled);
    if (!gl.getShaderParameter(compiled, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(compiled) ?? "Ink compilation failed");
    return compiled;
  }

  function program(vertex: string, fragment: string) {
    const result = gl.createProgram();
    if (!result) throw Error("Ink program unavailable");
    for (const compiled of [shader(gl.VERTEX_SHADER, vertex), shader(gl.FRAGMENT_SHADER, fragment)]) {
      gl.attachShader(result, compiled);
      gl.deleteShader(compiled);
    }
    gl.bindAttribLocation(result, 0, "point");
    gl.linkProgram(result);
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(result) ?? "Ink link failed");
    return result;
  }

  const fieldProgram = program(dropVertex, dropFragment);
  const material = gl.getAttribLocation(fieldProgram, "material");
  const lightProgram = program("attribute vec2 point; void main(){gl_Position=vec4(point,0.,1.);}", playerFluidShader);
  const size = gl.getUniformLocation(lightProgram, "size");
  const tilt = gl.getUniformLocation(lightProgram, "tilt");
  const screen = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, screen);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);

  const buffer = gl.createBuffer();
  const stride = 7;
  const slots = capacity + inkStrokeCapacity;
  const vertices = new Float32Array(slots * 4 * stride);
  const indices = new Uint16Array(slots * 6);
  for (let i = 0; i < slots; i++) {
    const first = i * 4;
    indices.set([first, first + 1, first + 2, first + 2, first + 1, first + 3], i * 6);
  }
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const field = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, field);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.clearColor(0, 0, 0, 0);
  gl.blendFunc(gl.ONE, gl.ONE);
  let fieldSize = 0;

  let cursor = 0;
  function deposit(
    x: number,
    y: number,
    ux: number,
    uy: number,
    length: number,
    width: number,
    taper: number,
    depth: number,
    shadow: number,
  ) {
    for (let corner = 0; corner < 4; corner++) {
      const s = corner & 1 ? 1.8 : -1.8;
      const t = corner & 2 ? 1.8 : -1.8;
      vertices[cursor++] = x + ux * length * s - uy * width * t;
      vertices[cursor++] = y + uy * length * s + ux * width * t;
      vertices[cursor++] = s;
      vertices[cursor++] = t;
      vertices[cursor++] = taper;
      vertices[cursor++] = 0.24 + depth * 0.17;
      vertices[cursor++] = shadow;
    }
  }
  // Stretch along velocity in flight and along the wall at impact. Narrowing
  // the other axis keeps each drop's projected area approximately constant.
  function writeDrops({ positions, stretch, active, form }: InkFrame, gx: number, gy: number) {
    cursor = 0;
    for (let i = 0; i < active * 4; i += 4) {
      const depth = positions[i + 3];
      const radius = positions[i + 2] * (1 + depth * 0.1);
      if (radius < 0.0017) continue;
      const x = positions[i] + gx * depth * 0.014;
      const y = positions[i + 1] + gy * depth * 0.014;
      const speed = Math.hypot(stretch[i], stretch[i + 1]);
      const ux = speed > 0 ? stretch[i] / speed : 1;
      const uy = speed > 0 ? stretch[i + 1] / speed : 0;
      const scale = stretch[i + 2];
      const length = radius * 1.64 * scale;
      const width = (radius * 1.64) / Math.pow(scale, 0.78);
      const shadow = 0.046 * ease(0.008, 0.066, radius);
      deposit(x, y, ux, uy, length, width, stretch[i + 3], depth, shadow);
    }
    if (form.amount > 0.06) drawInkForm(form, deposit);
    if (form.flow > 0.16) drawInkTails(form, positions, deposit);
    return cursor / (4 * stride);
  }

  function render(frame: InkFrame) {
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
    const gx = 0,
      gy = -1;
    const resolution = Math.max(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, field);
    if (fieldSize !== resolution) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, resolution, resolution, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error("Ink field unavailable");
      fieldSize = resolution;
    }
    gl.viewport(0, 0, resolution, resolution);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.useProgram(fieldProgram);
    const count = writeDrops(frame, gx, gy);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices.subarray(0, cursor), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride * 4, 0);
    gl.enableVertexAttribArray(material);
    gl.vertexAttribPointer(material, 3, gl.FLOAT, false, stride * 4, 16);
    gl.drawElements(gl.TRIANGLES, count * 6, gl.UNSIGNED_SHORT, 0);
    gl.disableVertexAttribArray(material);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(lightProgram);
    gl.viewport(0, 0, width, height);
    gl.bindBuffer(gl.ARRAY_BUFFER, screen);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(size, width, height);
    gl.uniform2f(tilt, gx, gy);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function dispose() {
    gl.useProgram(null);
    gl.deleteBuffer(indexBuffer);
    gl.deleteBuffer(buffer);
    gl.deleteBuffer(screen);
    gl.deleteFramebuffer(field);
    gl.deleteTexture(texture);
    gl.deleteProgram(fieldProgram);
    gl.deleteProgram(lightProgram);
  }
  return { render, dispose };
}
