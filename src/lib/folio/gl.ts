/** Small WebGL2 helpers shared by the two renderers. */

export type Program = {
  program: WebGLProgram;
  u: (name: string) => WebGLUniformLocation | null;
};

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("folio: cannot create shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`folio: shader compile failed\n${log}`);
  }
  return shader;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vs: string,
  fs: string,
  attribs: Record<string, number>,
): Program {
  const program = gl.createProgram();
  if (!program) throw new Error("folio: cannot create program");
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  for (const [name, loc] of Object.entries(attribs)) gl.bindAttribLocation(program, loc, name);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`folio: program link failed\n${gl.getProgramInfoLog(program)}`);
  }
  gl.deleteShader(v);
  gl.deleteShader(f);
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    u: (name) => {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
      return cache.get(name) ?? null;
    },
  };
}

/** One oversized triangle covering the viewport, attribute location 0. */
export function fullscreenTriangle(gl: WebGL2RenderingContext): WebGLVertexArrayObject {
  const vao = gl.createVertexArray();
  const buf = gl.createBuffer();
  if (!vao || !buf) throw new Error("folio: cannot create buffers");
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return vao;
}

export function fiberTexture(gl: WebGL2RenderingContext, data: Uint8Array, size: number): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error("folio: cannot create texture");
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return tex;
}

/** Shared scene parameters, set once per frame on every program that uses COMMON. */
export type Frame = {
  view: [number, number];
  dpr: number;
  time: number;
  drift: number;
  unit: number;
};

export function setCommon(gl: WebGL2RenderingContext, p: Program, f: Frame, fiberUnit: number): void {
  gl.uniform2f(p.u("uView"), f.view[0], f.view[1]);
  gl.uniform1f(p.u("uDpr"), f.dpr);
  gl.uniform1f(p.u("uTime"), f.time);
  gl.uniform1f(p.u("uDrift"), f.drift);
  gl.uniform1f(p.u("uUnit"), f.unit);
  gl.uniform1i(p.u("uFiber"), fiberUnit);
}
