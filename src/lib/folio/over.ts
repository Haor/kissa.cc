/**
 * Transparent canvas above the DOM.
 *
 * While a leaf is lifted it draws the soft shadow the leaf casts (projected
 * along the light, blurred at quarter resolution) and the curled part of the
 * leaf itself, printed with the face textures painted from the DOM. The flat
 * part of the leaf stays native DOM.
 *
 * Always, it lays the afternoon light over the whole view: room shade and
 * the shadows of leaves outside the window (drawn small, enlarged), plus the
 * gold of the light gathered by the cup that stands on the table. The lifted
 * leaf is drawn over that light and takes its own share of the shade.
 */

import type { Fold } from "./curl";
import { FIBER_SIZE } from "./fiber";
import { createProgram, fiberTexture, fullscreenTriangle, setCommon, type Frame, type Program } from "./gl";
import {
  BLUR_FS,
  COMPOSITE_FS,
  CURL_STRIPS,
  FULLSCREEN_VS,
  LEAF_FS,
  LEAF_VS,
  LIGHT_FS,
  SHADE_FS,
  SHADOW_FS,
  SHADOW_VS,
} from "./shaders";

// The leaf is meshed in the frame of its fold (see CURL_VS_BODY): one line of
// vertices for the skirt, CURL_STRIPS + 1 across the cylinder, one for the far
// end of the part turned over; and along the fold, enough spans that the
// print stays true where the paper rises towards the eye.
const LINES = CURL_STRIPS + 3;
const SPANS = 16;
const SHADOW_DIV = 4;
const SHADE_DIV = 4;

/** spare: the share of the room's shade this paper is spared (see LIGHT_FS). */
export type OverFace = { paper: number; seed: number; ink: string | null; spare: number };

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
  /** Turn progress 0 .. 1, for easing in the destination gutter crease only as the leaf lands. */
  progress: number;
  /** Leaves resting left and right of the spine, as a share of the block: the height of each arch. */
  stacks: [number, number];
  shadow: number;
  skirt: number;
  bleed: number;
};

export type LightScene = {
  spine: number;
  top: number;
  Wl: number;
  Hl: number;
  /** Share of the shade the resting paper on the left and on the right is spared, 0 .. 1. */
  ease: [number, number];
  /** Flat part of a turning leaf: its side, its fold, and the share its upper face is spared. */
  curl: null | { side: 1 | -1; fold: Fold; spare: number };
  /** The cup on the table: its centre (CSS px), how much of its light shows, the radius of its coaster (logical). */
  cup: { x: number; y: number; amount: number; radius: number };
};

export type Over = {
  resize(cssW: number, cssH: number, dpr: number): void;
  setInk(id: string, source: HTMLCanvasElement): void;
  patchInk(id: string, source: HTMLCanvasElement, x: number, y: number): boolean;
  hasInk(id: string): boolean;
  draw(frame: Frame, scene: OverScene | null, light: LightScene): void;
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

  const leaf = createProgram(gl, LEAF_VS, LEAF_FS, { aGrid: 0 });
  const shadow = createProgram(gl, SHADOW_VS, SHADOW_FS, { aGrid: 0 });
  const blur = createProgram(gl, FULLSCREEN_VS, BLUR_FS, { aPos: 0 });
  const composite = createProgram(gl, FULLSCREEN_VS, COMPOSITE_FS, { aPos: 0 });
  const shade = createProgram(gl, FULLSCREEN_VS, SHADE_FS, { aPos: 0 });
  const lightProg = createProgram(gl, FULLSCREEN_VS, LIGHT_FS, { aPos: 0 });
  const tri = fullscreenTriangle(gl);
  const fiberTex = fiberTexture(gl, fiber, FIBER_SIZE);
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");

  // Leaf grid, attribute 0 = (line across the fold, 0 .. 1 along it).
  const mesh = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ibo = gl.createBuffer();
  if (!mesh || !vbo || !ibo) throw new Error("folio: cannot create mesh");
  const verts = new Float32Array(LINES * (SPANS + 1) * 2);
  for (let j = 0, k = 0; j <= SPANS; j++) {
    for (let i = 0; i < LINES; i++) {
      verts[k++] = i;
      verts[k++] = j / SPANS;
    }
  }
  // Across the fold then along it turns the same way as across the page then
  // down it, so the winding (and with it the face that shows) is that of the page.
  const idx = new Uint16Array((LINES - 1) * SPANS * 6);
  for (let j = 0, k = 0; j < SPANS; j++) {
    for (let i = 0; i < LINES - 1; i++) {
      const a = j * LINES + i;
      const b = a + 1;
      const c = a + LINES;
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
  const inkSizes = new Map<string, readonly [number, number]>();
  let targets: [Target, Target] | null = null;
  let shadeTarget: Target | null = null;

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
    // How far the four corners of the page reach along the fold and past it.
    const { fx, fy, nx, ny, r } = s.fold;
    let from = Infinity;
    let to = -Infinity;
    let far = 0;
    for (const [x, y] of [
      [0, 0],
      [s.Wl, 0],
      [0, s.Hl],
      [s.Wl, s.Hl],
    ]) {
      const along = (x - fx) * -ny + (y - fy) * nx;
      from = Math.min(from, along);
      to = Math.max(to, along);
      far = Math.max(far, (x - fx) * nx + (y - fy) * ny);
    }
    gl!.uniform4f(p.u("uSpan"), from - 2, to + 2, Math.max(far + 2, Math.PI * r + 1), s.skirt);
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
      const sw = Math.max(1, Math.ceil(w / SHADE_DIV));
      const sh = Math.max(1, Math.ceil(h / SHADE_DIV));
      if (!shadeTarget || shadeTarget.w !== sw || shadeTarget.h !== sh) {
        if (shadeTarget) {
          gl.deleteTexture(shadeTarget.tex);
          gl.deleteFramebuffer(shadeTarget.fb);
        }
        shadeTarget = makeTarget(sw, sh);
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
      inkSizes.set(id, [source.width, source.height]);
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

    patchInk(id, source, x, y) {
      const tex = inks.get(id);
      const sz = inkSizes.get(id);
      if (!tex || !sz) return false;
      const [tw, th] = sz;
      if (x < 0 || y < 0 || x + source.width > tw || y + source.height > th) return false;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      return true;
    },

    hasInk: (id) => inks.has(id),

    draw(frame, s, light) {
      if (!targets || !shadeTarget) return;
      const [ta, tb] = targets;
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0);

      // 1. Shade of the room and of the tree outside, at a fraction of the view.
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadeTarget.fb);
      gl.viewport(0, 0, shadeTarget.w, shadeTarget.h);
      gl.useProgram(shade.program);
      setCommon(
        gl,
        shade,
        { ...frame, view: [shadeTarget.w, shadeTarget.h], dpr: (shadeTarget.w / frame.view[0]) * frame.dpr },
        0,
      );
      gl.bindVertexArray(tri);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (s) {
        // 2. Shadow coverage of the leaf, projected along the light, quarter resolution.
        gl.bindFramebuffer(gl.FRAMEBUFFER, ta.fb);
        gl.viewport(0, 0, ta.w, ta.h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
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

        // 3. Separable blur; the penumbra widens with the curl radius.
        gl.disable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        const sigma = ((2.5 + 0.11 * s.fold.r) * frame.unit * frame.dpr) / SHADOW_DIV;
        gl.useProgram(blur.program);
        gl.uniform1i(blur.u("uSrc"), 0);
        gl.bindVertexArray(tri);
        gl.bindFramebuffer(gl.FRAMEBUFFER, tb.fb);
        gl.bindTexture(gl.TEXTURE_2D, ta.tex);
        gl.uniform2f(blur.u("uStep"), sigma / 3 / ta.w, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, ta.fb);
        gl.bindTexture(gl.TEXTURE_2D, tb.tex);
        gl.uniform2f(blur.u("uStep"), 0, sigma / 3 / ta.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      if (s) {
        // 4. Leaf shadow over everything below (table, DOM pages, flat part of the leaf).
        gl.useProgram(composite.program);
        gl.bindVertexArray(tri);
        gl.bindTexture(gl.TEXTURE_2D, ta.tex);
        gl.uniform1i(composite.u("uSrc"), 0);
        gl.uniform1f(composite.u("uStrength"), s.shadow);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // 5. The light, over the table, the pages and the shadow of the leaf.
      gl.useProgram(lightProg.program);
      setCommon(gl, lightProg, frame, 0);
      gl.bindTexture(gl.TEXTURE_2D, shadeTarget.tex);
      gl.uniform1i(lightProg.u("uShade"), 0);
      gl.uniform4f(lightProg.u("uGeo"), light.spine, light.top, light.Wl, light.Hl);
      gl.uniform2f(lightProg.u("uEase"), light.ease[0], light.ease[1]);
      if (light.curl) {
        const f = light.curl.fold;
        gl.uniform4f(lightProg.u("uFold"), f.fx, f.fy, f.nx, f.ny);
        gl.uniform3f(lightProg.u("uCurl"), 1, light.curl.side, light.curl.spare);
      } else {
        gl.uniform3f(lightProg.u("uCurl"), 0, 1, 0);
      }
      gl.uniform4f(lightProg.u("uCup"), light.cup.x, light.cup.y, light.cup.amount, light.cup.radius);
      gl.bindVertexArray(tri);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (s) {
        // 6. The lifted part of the leaf, over all of it. It shades itself
        // (LEAF_FS), so where it covers a pixel it replaces the light below;
        // along its cut edges and its seam, where it covers part of one, the
        // lit page below shows through for the rest.
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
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
        gl.uniform1f(leaf.u("uProgress"), s.progress);
        gl.uniform2f(leaf.u("uStacks"), s.stacks[0], s.stacks[1]);
        gl.uniform1f(leaf.u("uBleed"), s.bleed);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, shadeTarget.tex);
        gl.uniform1i(leaf.u("uShade"), 3);
        gl.uniform2f(leaf.u("uSpare"), s.a.spare, s.b.spare);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, ta.tex);
        gl.uniform1i(leaf.u("uCast"), 4);
        gl.uniform1f(leaf.u("uCastGain"), s.shadow);
        gl.bindVertexArray(mesh);
        // Two passes, the lower side first. The winding makes the front of
        // every triangle face A, whichever stack the leaf lifts from, so the
        // fragment shader reads the face straight from gl_FrontFacing. Face A
        // is the paper that rises from the fold to the crest; face B, the
        // part turned over, lies above it and is drawn over it.
        gl.enable(gl.CULL_FACE);
        gl.frontFace(s.dir > 0 ? gl.CCW : gl.CW);
        gl.cullFace(gl.BACK);
        gl.depthMask(false);
        gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
        gl.depthMask(true);
        gl.cullFace(gl.FRONT);
        gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
        gl.disable(gl.CULL_FACE);
        gl.frontFace(gl.CCW);
        gl.activeTexture(gl.TEXTURE0);
        gl.disable(gl.DEPTH_TEST);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    },

    lost: () => gl.isContextLost(),
    dispose() {
      // Keep the context alive: a remount (React strict mode, fast refresh)
      // asks the same canvas for its context again.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
  };
}
