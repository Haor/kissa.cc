/**
 * Transparent canvas above the DOM. Draws only while a leaf is lifted:
 * the soft shadow it casts (projected along the light, blurred at quarter
 * resolution) and the curled part of the leaf itself, printed with the face
 * textures painted from the DOM. The flat part of the leaf stays native DOM.
 */

import type { Fold } from "./curl";
import { FIBER_SIZE } from "./fiber";
import { createProgram, fiberTexture, fullscreenTriangle, setCommon, type Frame, type Program } from "./gl";
import { BLUR_FS, COMPOSITE_FS, FULLSCREEN_VS, LEAF_FS, LEAF_VS, SHADOW_FS, SHADOW_VS } from "./shaders";

const COLS = 48;
const ROWS = 64;
const SHADOW_DIV = 4;

export type OverFace = { paper: number; seed: number; ink: string | null };

export type OverScene = {
  spine: number;
  top: number;
  Wl: number;
  Hl: number;
  fold: Fold;
  dir: 1 | -1;
  /** Face that looks up while the leaf rests on the side it lifts from. */
  a: OverFace;
  b: OverFace;
  open: number;
  alpha: number;
  shadow: number;
  skirt: number;
};

export type Over = {
  resize(cssW: number, cssH: number, dpr: number): void;
  setInk(id: string, source: HTMLCanvasElement): void;
  hasInk(id: string): boolean;
  draw(frame: Frame, scene: OverScene | null): void;
  lost(): boolean;
  dispose(): void;
};

type Target = { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };

export function createOver(canvas: HTMLCanvasElement, fiber: Uint8Array): Over {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: true,
    depth: true,
    stencil: false,
    preserveDrawingBuffer: false,
  });
  if (!gl) throw new Error("folio: WebGL2 unavailable");

  const leaf = createProgram(gl, LEAF_VS, LEAF_FS, { aUV: 0 });
  const shadow = createProgram(gl, SHADOW_VS, SHADOW_FS, { aUV: 0 });
  const blur = createProgram(gl, FULLSCREEN_VS, BLUR_FS, { aPos: 0 });
  const composite = createProgram(gl, FULLSCREEN_VS, COMPOSITE_FS, { aPos: 0 });
  const tri = fullscreenTriangle(gl);
  const fiberTex = fiberTexture(gl, fiber, FIBER_SIZE);
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");

  // Leaf grid, attribute 0 = (u, v) in [0, 1]².
  const mesh = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ibo = gl.createBuffer();
  if (!mesh || !vbo || !ibo) throw new Error("folio: cannot create mesh");
  const verts = new Float32Array((COLS + 1) * (ROWS + 1) * 2);
  for (let j = 0, k = 0; j <= ROWS; j++) {
    for (let i = 0; i <= COLS; i++) {
      verts[k++] = i / COLS;
      verts[k++] = j / ROWS;
    }
  }
  const idx = new Uint16Array(COLS * ROWS * 6);
  for (let j = 0, k = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * (COLS + 1) + i;
      const b = a + 1;
      const c = a + COLS + 1;
      const d = c + 1;
      idx.set([a, c, b, b, c, d], k);
      k += 6;
    }
  }
  gl.bindVertexArray(mesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  const blank = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, blank);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

  const inks = new Map<string, WebGLTexture>();
  let targets: [Target, Target] | null = null;
  let clear = true;

  function makeTarget(w: number, h: number): Target {
    const tex = gl!.createTexture();
    const fb = gl!.createFramebuffer();
    if (!tex || !fb) throw new Error("folio: cannot create shadow target");
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.R8, w, h, 0, gl!.RED, gl!.UNSIGNED_BYTE, null);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, tex, 0);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    return { fb, tex, w, h };
  }

  function curlUniforms(p: Program, s: OverScene) {
    gl!.uniform4f(p.u("uGeo"), s.spine, s.top, s.Wl, s.Hl);
    gl!.uniform4f(p.u("uFold"), s.fold.fx, s.fold.fy, s.fold.nx, s.fold.ny);
    gl!.uniform1f(p.u("uR"), s.fold.r);
    gl!.uniform1f(p.u("uDir"), s.dir);
    gl!.uniform1f(p.u("uFocal"), 2600);
  }

  return {
    resize(cssW, cssH, dpr) {
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        clear = true;
      }
      const tw = Math.max(1, Math.ceil(w / SHADOW_DIV));
      const th = Math.max(1, Math.ceil(h / SHADOW_DIV));
      if (!targets || targets[0].w !== tw || targets[0].h !== th) {
        if (targets) {
          for (const t of targets) {
            gl.deleteTexture(t.tex);
            gl.deleteFramebuffer(t.fb);
          }
        }
        targets = [makeTarget(tw, th), makeTarget(tw, th)];
      }
    },

    setInk(id, source) {
      let tex = inks.get(id);
      if (!tex) {
        tex = gl.createTexture() ?? undefined;
        if (!tex) return;
        inks.set(id, tex);
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (aniso) {
        const max = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
        gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
      }
    },

    hasInk: (id) => inks.has(id),

    draw(frame, s) {
      if (!s || !targets) {
        if (!clear) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          clear = true;
        }
        return;
      }
      clear = false;
      const [ta, tb] = targets;

      // 1. Shadow coverage, projected along the light, quarter resolution.
      gl.bindFramebuffer(gl.FRAMEBUFFER, ta.fb);
      gl.viewport(0, 0, ta.w, ta.h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(shadow.program);
      setCommon(gl, shadow, frame, 0);
      curlUniforms(shadow, s);
      gl.bindVertexArray(mesh);
      // Cast shadow along the light, then a weaker ambient one straight down.
      gl.uniform1f(shadow.u("uShift"), 1);
      gl.uniform1f(shadow.u("uGain"), 1);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      gl.uniform1f(shadow.u("uShift"), 0);
      gl.uniform1f(shadow.u("uGain"), 0.6);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);

      // 2. Separable blur; the penumbra widens with the curl radius.
      gl.disable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      const sigma = ((2.5 + 0.11 * s.fold.r) * frame.unit * frame.dpr) / SHADOW_DIV;
      gl.useProgram(blur.program);
      gl.uniform1i(blur.u("uSrc"), 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(tri);
      gl.bindFramebuffer(gl.FRAMEBUFFER, tb.fb);
      gl.bindTexture(gl.TEXTURE_2D, ta.tex);
      gl.uniform2f(blur.u("uStep"), sigma / 3 / ta.w, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, ta.fb);
      gl.bindTexture(gl.TEXTURE_2D, tb.tex);
      gl.uniform2f(blur.u("uStep"), 0, sigma / 3 / ta.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 3. Shadow over everything below (table, DOM pages, flat part of the leaf).
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(composite.program);
      gl.bindTexture(gl.TEXTURE_2D, ta.tex);
      gl.uniform1i(composite.u("uSrc"), 0);
      gl.uniform1f(composite.u("uStrength"), s.shadow);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 4. The lifted part of the leaf.
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.useProgram(leaf.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fiberTex);
      setCommon(gl, leaf, frame, 0);
      curlUniforms(leaf, s);
      const inkA = s.a.ink ? inks.get(s.a.ink) : undefined;
      const inkB = s.b.ink ? inks.get(s.b.ink) : undefined;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, inkA ?? blank);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, inkB ?? blank);
      gl.uniform1i(leaf.u("uInkA"), 1);
      gl.uniform1i(leaf.u("uInkB"), 2);
      gl.uniform4f(leaf.u("uFaceA"), s.a.paper, s.a.seed, inkA ? 1 : 0, 0);
      gl.uniform4f(leaf.u("uFaceB"), s.b.paper, s.b.seed, inkB ? 1 : 0, 0);
      gl.uniform1f(leaf.u("uSkirt"), s.skirt);
      gl.uniform1f(leaf.u("uOpen"), s.open);
      gl.uniform1f(leaf.u("uAlpha"), s.alpha);
      gl.bindVertexArray(mesh);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0);
    },

    lost: () => gl.isContextLost(),
    dispose() {
      // Keep the context alive: a remount (React strict mode, fast refresh)
      // asks the same canvas for its context again.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
  };
}
