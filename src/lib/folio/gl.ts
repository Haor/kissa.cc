/** Small WebGL2 helpers shared by the two renderers. */

/** The uniforms of COMMON (shaders.ts), which most programs share. */
const COMMON_UNIFORMS = ["uView", "uDpr", "uTime", "uDrift", "uUnit", "uFiber"] as const;
type CommonUniform = (typeof COMMON_UNIFORMS)[number];

export type Program<U extends string = never> = {
  program: WebGLProgram;
  /** Uniform locations, looked up once when the program is linked. */
  loc: Readonly<Record<U | CommonUniform, WebGLUniformLocation | null>>;
  /** What setCommon last gave this program: view w, h, dpr, unit, drift, time. */
  common: Float64Array;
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

/**
 * uniforms: the names this program is given values for, besides those of
 * COMMON. The fiber map, where a program reads it, is always on unit 0.
 */
export function createProgram<U extends string = never>(
  gl: WebGL2RenderingContext,
  vs: string,
  fs: string,
  attribs: Record<string, number>,
  uniforms: readonly U[] = [],
): Program<U> {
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
  const loc = {} as Record<U | CommonUniform, WebGLUniformLocation | null>;
  for (const name of [...COMMON_UNIFORMS, ...uniforms]) loc[name] = gl.getUniformLocation(program, name);
  gl.useProgram(program);
  gl.uniform1i(loc.uFiber, 0);
  return { program, loc, common: new Float64Array(6).fill(NaN) };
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

/** Shared scene parameters of a frame; each renderer adds the size of its own target. */
export type Frame = {
  /** Device px per CSS px. */
  dpr: number;
  /** Seconds. */
  time: number;
  /** 0 holds the light still. */
  drift: number;
  /** CSS px per logical unit. */
  unit: number;
};

/**
 * Give the program in use the uniforms of COMMON for a target of w × h device
 * pixels. A program keeps its uniforms, so only those that changed are sent.
 */
export function setCommon<U extends string>(gl: WebGL2RenderingContext, p: Program<U>, w: number, h: number, dpr: number, f: Frame): void {
  const c = p.common;
  if (c[0] !== w || c[1] !== h) {
    gl.uniform2f(p.loc.uView, w, h);
    c[0] = w;
    c[1] = h;
  }
  if (c[2] !== dpr) {
    gl.uniform1f(p.loc.uDpr, dpr);
    c[2] = dpr;
  }
  if (c[3] !== f.unit) {
    gl.uniform1f(p.loc.uUnit, f.unit);
    c[3] = f.unit;
  }
  if (c[4] !== f.drift) {
    gl.uniform1f(p.loc.uDrift, f.drift);
    c[4] = f.drift;
  }
  if (c[5] !== f.time) {
    gl.uniform1f(p.loc.uTime, f.time);
    c[5] = f.time;
  }
}
