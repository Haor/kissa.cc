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
 *
 * The light needs no smoothing of edges and no depth, so the canvas has
 * neither. Only the leaf does: it is drawn into a multisampled target no
 * larger than the leaf, and laid over the light from there. The shadow of
 * the leaf is likewise drawn and blurred only where the leaf can throw it.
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
  PASTE_FS,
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
/** Eye height above the table, CSS px. */
const FOCAL = 2600;
/** Samples a pixel of the leaf's own target: what a canvas with `antialias` gets. */
const LEAF_SAMPLES = 4;
/** The leaf's target grows in steps of this many pixels, so a turn seldom has to make a new one. */
const LEAF_STEP = 256;
/** How far a shadow falls along the table for each unit of height: -LIGHT.xy / LIGHT.z. */
const SUN_X = 0.35;
const SUN_Y = 0.45;

// Texture units. The fiber map stays on 0 (see createProgram).
const UNIT_INK_A = 1;
const UNIT_INK_B = 2;
const UNIT_SHADE = 3;
const UNIT_CAST = 4;
const UNIT_BLUR = 5;
const UNIT_LEAF = 6;
/** For making and filling textures, so that no unit above loses what is bound to it. */
const UNIT_SCRATCH = 7;
/** 3-plane seamless botanical tree-canopy gobo (R near, G mid, B far) with mipmaps. */
const UNIT_CANOPY = 8;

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
  /**
   * Draw the light, and the lifted leaf if there is one. With no leaf in the
   * air the canvas is drawn again only when the light has moved on (due: the
   * time has come for its next step) or lies differently on the pages.
   * Returns whether it drew.
   */
  draw(frame: Frame, scene: OverScene | null, light: LightScene, due: boolean): boolean;
  lost(): boolean;
  dispose(): void;
};

type Target = { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };
/** The leaf's own target: multisampled colour and depth, and the texture they are resolved into. */
type LeafTarget = { fb: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer; resolve: Target };

const CURL_UNIFORMS = ["uGeo", "uFold", "uSpan", "uR", "uDir", "uFocal", "uShift"] as const;
type CurlProgram = Program<(typeof CURL_UNIFORMS)[number]>;

/**
 * Where a lifted leaf can show on the screen, and where it can throw its
 * shadow, as boxes in CSS px (x0, y0, x1, y1 each). Both are generous: the
 * paper is boxed in the frame of its fold, from the skirt to the crest of
 * the roll and on to the far end of the part turned over, and that box is
 * then boxed along the screen. vw, vh: the view, CSS px.
 */
function reach(s: OverScene, unit: number, vw: number, vh: number, leaf: Float64Array, cast: Float64Array): void {
  const { fx, fy, nx, ny, r } = s.fold;
  const W = s.Wl;
  const H = s.Hl;
  // The page past the line of the skirt, in the frame of the fold: how far
  // it runs along the fold (t), and how far past it (d).
  let t0 = Infinity;
  let t1 = -Infinity;
  let dMax = -Infinity;
  let pd = 0;
  let pt = 0;
  for (let i = 0; i <= 4; i++) {
    const x = i === 1 || i === 2 ? W : 0;
    const y = i === 2 || i === 3 ? H : 0;
    const d = (x - fx) * nx + (y - fy) * ny;
    const t = (x - fx) * -ny + (y - fy) * nx;
    if (i < 4 && d >= -s.skirt) {
      if (t < t0) t0 = t;
      if (t > t1) t1 = t;
      if (d > dMax) dMax = d;
    }
    // Where an edge of the page crosses the line of the skirt.
    if (i > 0 && d >= -s.skirt !== pd >= -s.skirt) {
      const cross = pt + ((t - pt) * (-s.skirt - pd)) / (d - pd);
      if (cross < t0) t0 = cross;
      if (cross > t1) t1 = cross;
    }
    pd = d;
    pt = t;
  }
  if (!(dMax > -Infinity)) {
    leaf[0] = leaf[1] = leaf[2] = leaf[3] = 0;
    cast[0] = cast[1] = cast[2] = cast[3] = 0;
    return;
  }
  // Across the fold a point at d shows at h: itself while it lies flat, the
  // sine of the roll while it climbs, and back over the fold once turned.
  const turned = Math.PI * r;
  const h1 = dMax <= 0 ? dMax : dMax >= turned / 2 ? r : r * Math.sin(dMax / Math.max(r, 1e-6));
  const h0 = Math.min(-s.skirt, turned - dMax);
  const zMax = dMax <= 0 ? 0 : dMax >= turned ? 2 * r : r * (1 - Math.cos(dMax / Math.max(r, 1e-6)));
  // What stands above the table is seen larger, from the middle of the view.
  const k = FOCAL / Math.max(FOCAL - zMax * unit, 1);
  const cx = vw / 2;
  const cy = vh / 2;
  let lx0 = Infinity;
  let ly0 = Infinity;
  let lx1 = -Infinity;
  let ly1 = -Infinity;
  let sx0 = Infinity;
  let sy0 = Infinity;
  let sx1 = -Infinity;
  let sy1 = -Infinity;
  for (let i = 0; i < 4; i++) {
    const h = i & 1 ? h1 : h0;
    const t = i & 2 ? t1 : t0;
    const x = s.spine + (fx + nx * h - ny * t) * s.dir * unit;
    const y = s.top + (fy + ny * h + nx * t) * unit;
    const xk = cx + (x - cx) * k;
    const yk = cy + (y - cy) * k;
    lx0 = Math.min(lx0, x, xk);
    ly0 = Math.min(ly0, y, yk);
    lx1 = Math.max(lx1, x, xk);
    ly1 = Math.max(ly1, y, yk);
    sx0 = Math.min(sx0, x);
    sy0 = Math.min(sy0, y);
    sx1 = Math.max(sx1, x);
    sy1 = Math.max(sy1, y);
  }
  leaf[0] = lx0 - 2;
  leaf[1] = ly0 - 2;
  leaf[2] = lx1 + 2;
  leaf[3] = ly1 + 2;
  // The shadow falls where the paper is, and from there down the light (including
  // the minimum contact shadow height when a steep diagonal curl pinches r -> 0).
  const zShadow = Math.max(zMax, 5.6);
  cast[0] = sx0 - 2;
  cast[1] = sy0 - 2;
  cast[2] = sx1 + SUN_X * zShadow * unit + 2;
  cast[3] = sy1 + SUN_Y * zShadow * unit + 2;
}

export function createOver(canvas: HTMLCanvasElement, fiber: Uint8Array, onCanopy?: () => void): Over {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
  });
  if (!gl) throw new Error("folio: WebGL2 unavailable");

  const leaf = createProgram(gl, LEAF_VS, LEAF_FS, { aGrid: 0 }, [
    ...CURL_UNIFORMS,
    "uInkA",
    "uInkB",
    "uFaceA",
    "uFaceB",
    "uSkirt",
    "uOpen",
    "uProgress",
    "uStacks",
    "uBleed",
    "uShade",
    "uSpare",
    "uCast",
    "uCastGain",
    "uOrigin",
  ]);
  gl.uniform1i(leaf.loc.uInkA, UNIT_INK_A);
  gl.uniform1i(leaf.loc.uInkB, UNIT_INK_B);
  gl.uniform1i(leaf.loc.uShade, UNIT_SHADE);
  gl.uniform1i(leaf.loc.uCast, UNIT_CAST);
  gl.uniform1f(leaf.loc.uFocal, FOCAL);
  const shadow = createProgram(gl, SHADOW_VS, SHADOW_FS, { aGrid: 0 }, [...CURL_UNIFORMS, "uGain", "uProgress"]);
  gl.uniform1f(shadow.loc.uFocal, FOCAL);
  const blur = createProgram(gl, FULLSCREEN_VS, BLUR_FS, { aPos: 0 }, ["uSrc", "uStep"]);
  const composite = createProgram(gl, FULLSCREEN_VS, COMPOSITE_FS, { aPos: 0 }, ["uSrc", "uStrength"]);
  gl.uniform1i(composite.loc.uSrc, UNIT_CAST);
  const paste = createProgram(gl, FULLSCREEN_VS, PASTE_FS, { aPos: 0 }, ["uSrc", "uOrigin"]);
  gl.uniform1i(paste.loc.uSrc, UNIT_LEAF);
  const shade = createProgram(gl, FULLSCREEN_VS, SHADE_FS, { aPos: 0 }, ["uCanopy"]);
  gl.uniform1i(shade.loc.uCanopy, UNIT_CANOPY);
  const lightProg = createProgram(gl, FULLSCREEN_VS, LIGHT_FS, { aPos: 0 }, ["uShade", "uGeo", "uEase", "uFold", "uCurl", "uCup"]);
  gl.uniform1i(lightProg.loc.uShade, UNIT_SHADE);
  const tri = fullscreenTriangle(gl);
  const fiberTex = fiberTexture(gl, fiber, FIBER_SIZE);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, fiberTex);

  const canopyTex = gl.createTexture();
  if (!canopyTex) throw new Error("folio: cannot create canopy gobo");
  gl.activeTexture(gl.TEXTURE0 + UNIT_CANOPY);
  gl.bindTexture(gl.TEXTURE_2D, canopyTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let canopyDirty = false;
  let disposed = false;
  if (typeof Image !== "undefined") {
    const canopyImg = new Image();
    canopyImg.decoding = "async";
    canopyImg.onload = () => {
      if (disposed || gl.isContextLost()) return;
      gl.activeTexture(gl.TEXTURE0 + UNIT_CANOPY);
      gl.bindTexture(gl.TEXTURE_2D, canopyTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canopyImg);
      gl.generateMipmap(gl.TEXTURE_2D);
      canopyDirty = true;
      onCanopy?.();
    };
    canopyImg.src = "/textures/canopy.png?v=2";
  }
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const maxAniso = aniso ? Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number) : 0;
  const samples = Math.min(LEAF_SAMPLES, gl.getParameter(gl.MAX_SAMPLES) as number);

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
  gl.activeTexture(gl.TEXTURE0 + UNIT_SCRATCH);
  gl.bindTexture(gl.TEXTURE_2D, blank);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

  const inks = new Map<string, WebGLTexture>();
  const inkSizes = new Map<string, readonly [number, number]>();
  let targets: [Target, Target] | null = null;
  let shadeTarget: Target | null = null;
  let leafTarget: LeafTarget | null = null;
  // A context that cannot make the leaf's target draws the leaf straight onto the canvas, its edges unsmoothed.
  let leafDirect = false;

  /** A texture to draw into, bound to its unit. format: the sized format of the texture. */
  function makeTarget(w: number, h: number, format: number, unit: number): Target {
    const tex = gl!.createTexture();
    const fb = gl!.createFramebuffer();
    if (!tex || !fb) throw new Error("folio: cannot create target");
    gl!.activeTexture(gl!.TEXTURE0 + unit);
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    gl!.texStorage2D(gl!.TEXTURE_2D, 1, format, w, h);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, tex, 0);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    return { fb, tex, w, h };
  }

  function dropTarget(t: Target): void {
    gl!.deleteTexture(t.tex);
    gl!.deleteFramebuffer(t.fb);
  }

  function dropLeafTarget(): void {
    if (!leafTarget) return;
    gl!.deleteRenderbuffer(leafTarget.color);
    gl!.deleteRenderbuffer(leafTarget.depth);
    gl!.deleteFramebuffer(leafTarget.fb);
    dropTarget(leafTarget.resolve);
    leafTarget = null;
  }

  /**
   * The leaf's target, at least w × h device pixels. It only grows, and only
   * as far as the canvas. page: the width of a page, device px.
   */
  function leafTargetFor(w: number, h: number, page: number): LeafTarget | null {
    if (leafDirect) return null;
    if (leafTarget && leafTarget.resolve.w >= w && leafTarget.resolve.h >= h) return leafTarget;
    const step = (v: number, max: number) => Math.min(max, Math.ceil(v / LEAF_STEP) * LEAF_STEP);
    // A leaf in mid-turn is as tall as the view and, leaning, half as wide
    // again as a page: start there, so that an ordinary turn never has to grow it.
    const tw = step(Math.max(w, leafTarget ? leafTarget.resolve.w : page * 1.5), canvas.width);
    const th = step(Math.max(h, leafTarget ? leafTarget.resolve.h : canvas.height), canvas.height);
    dropLeafTarget();
    const fb = gl!.createFramebuffer();
    const color = gl!.createRenderbuffer();
    const depth = gl!.createRenderbuffer();
    if (!fb || !color || !depth) throw new Error("folio: cannot create leaf target");
    gl!.bindRenderbuffer(gl!.RENDERBUFFER, color);
    gl!.renderbufferStorageMultisample(gl!.RENDERBUFFER, samples, gl!.RGBA8, tw, th);
    gl!.bindRenderbuffer(gl!.RENDERBUFFER, depth);
    // Depth only sorts the part turned over against itself: sixteen bits are ample.
    gl!.renderbufferStorageMultisample(gl!.RENDERBUFFER, samples, gl!.DEPTH_COMPONENT16, tw, th);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb);
    gl!.framebufferRenderbuffer(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.RENDERBUFFER, color);
    gl!.framebufferRenderbuffer(gl!.FRAMEBUFFER, gl!.DEPTH_ATTACHMENT, gl!.RENDERBUFFER, depth);
    const complete = gl!.checkFramebufferStatus(gl!.FRAMEBUFFER) === gl!.FRAMEBUFFER_COMPLETE;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    if (!complete && !gl!.isContextLost()) {
      gl!.deleteRenderbuffer(color);
      gl!.deleteRenderbuffer(depth);
      gl!.deleteFramebuffer(fb);
      leafDirect = true;
      return null;
    }
    const resolve = makeTarget(tw, th, gl!.RGBA8, UNIT_LEAF);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.NEAREST);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.NEAREST);
    leafTarget = { fb, color, depth, resolve };
    return leafTarget;
  }

  function curlUniforms(p: CurlProgram, s: OverScene) {
    const u = p.loc;
    const { fx, fy, nx, ny, r } = s.fold;
    gl!.uniform4f(u.uGeo, s.spine, s.top, s.Wl, s.Hl);
    gl!.uniform4f(u.uFold, fx, fy, nx, ny);
    // How far the four corners of the page reach along the fold and past it.
    let from = Infinity;
    let to = -Infinity;
    let far = 0;
    for (let i = 0; i < 4; i++) {
      const x = i & 1 ? s.Wl : 0;
      const y = i & 2 ? s.Hl : 0;
      const along = (x - fx) * -ny + (y - fy) * nx;
      from = Math.min(from, along);
      to = Math.max(to, along);
      far = Math.max(far, (x - fx) * nx + (y - fy) * ny);
    }
    gl!.uniform4f(u.uSpan, from - 2, to + 2, Math.max(far + 2, Math.PI * r + 1), s.skirt);
    gl!.uniform1f(u.uR, r);
    gl!.uniform1f(u.uDir, s.dir);
  }

  // Boxes of the leaf and of its shadow on the screen (CSS px), from reach().
  const leafBox = new Float64Array(4);
  const castBox = new Float64Array(4);
  // How the light lies, as numbers: what the canvas shows, and what is asked for.
  const key = new Float64Array(24);
  const shown = new Float64Array(24).fill(NaN);
  let hadLeaf = false;

  return {
    resize(cssW, cssH, dpr) {
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        // A canvas given a new size is blank.
        shown[0] = NaN;
        // Made again for the new view, when a leaf next lifts.
        dropLeafTarget();
      }
      const tw = Math.max(1, Math.ceil(w / SHADOW_DIV));
      const th = Math.max(1, Math.ceil(h / SHADOW_DIV));
      if (!targets || targets[0].w !== tw || targets[0].h !== th) {
        if (targets) for (const t of targets) dropTarget(t);
        targets = [makeTarget(tw, th, gl.R8, UNIT_CAST), makeTarget(tw, th, gl.R8, UNIT_BLUR)];
      }
      const sw = Math.max(1, Math.ceil(w / SHADE_DIV));
      const sh = Math.max(1, Math.ceil(h / SHADE_DIV));
      if (!shadeTarget || shadeTarget.w !== sw || shadeTarget.h !== sh) {
        if (shadeTarget) dropTarget(shadeTarget);
        shadeTarget = makeTarget(sw, sh, gl.RG8, UNIT_SHADE);
      }
    },

    setInk(id, source) {
      let tex = inks.get(id);
      if (!tex) {
        tex = gl.createTexture() ?? undefined;
        if (!tex) return;
        inks.set(id, tex);
      }
      gl.activeTexture(gl.TEXTURE0 + UNIT_SCRATCH);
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
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
    },

    patchInk(id, source, x, y) {
      const tex = inks.get(id);
      const sz = inkSizes.get(id);
      if (!tex || !sz) return false;
      const [tw, th] = sz;
      if (x < 0 || y < 0 || x + source.width > tw || y + source.height > th) return false;
      gl.activeTexture(gl.TEXTURE0 + UNIT_SCRATCH);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      return true;
    },

    hasInk: (id) => inks.has(id),

    draw(frame, s, light, due) {
      if (!targets || !shadeTarget) return false;
      const [ta, tb] = targets;
      const W = canvas.width;
      const H = canvas.height;
      const dpr = frame.dpr;
      const lf = light.curl?.fold;
      let n = 0;
      key[n++] = W;
      key[n++] = H;
      key[n++] = dpr;
      key[n++] = frame.unit;
      key[n++] = frame.drift;
      key[n++] = light.spine;
      key[n++] = light.top;
      key[n++] = light.Wl;
      key[n++] = light.Hl;
      key[n++] = light.ease[0];
      key[n++] = light.ease[1];
      key[n++] = light.curl ? 1 : 0;
      key[n++] = light.curl ? light.curl.side : 1;
      key[n++] = light.curl ? light.curl.spare : 0;
      key[n++] = lf ? lf.fx : 0;
      key[n++] = lf ? lf.fy : 0;
      key[n++] = lf ? lf.nx : 0;
      key[n++] = lf ? lf.ny : 0;
      key[n++] = light.cup.x;
      key[n++] = light.cup.y;
      key[n++] = light.cup.amount;
      key[n++] = light.cup.radius;
      let same = !s && !hadLeaf && !due && !canopyDirty;
      for (let i = 0; same && i < n; i++) same = key[i] === shown[i];
      if (same) return false;
      canopyDirty = false;
      shown.set(key);
      hadLeaf = !!s;
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);

      // 1. Shade of the room and of the tree outside, at a fraction of the view.
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadeTarget.fb);
      gl.viewport(0, 0, shadeTarget.w, shadeTarget.h);
      gl.useProgram(shade.program);
      setCommon(gl, shade, shadeTarget.w, shadeTarget.h, (shadeTarget.w / W) * dpr, frame);
      gl.bindVertexArray(tri);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // The leaf on the canvas, device px from its lower left (x, y, w, h);
      // and its shadow in the quarter-size targets, texels (x0, y0, x1, y1).
      let lx = 0;
      let ly = 0;
      let lw = 0;
      let lh = 0;
      let cx0 = 0;
      let cy0 = 0;
      let cx1 = 0;
      let cy1 = 0;
      // How far the blur carries a texel, in texels.
      let spread = 0;
      if (s) {
        reach(s, frame.unit, W / dpr, H / dpr, leafBox, castBox);
        const x0 = Math.max(0, Math.floor(leafBox[0] * dpr));
        const x1 = Math.min(W, Math.ceil(leafBox[2] * dpr));
        const y0 = Math.max(0, H - Math.ceil(leafBox[3] * dpr));
        const y1 = Math.min(H, H - Math.floor(leafBox[1] * dpr));
        lx = x0;
        ly = y0;
        lw = Math.max(0, x1 - x0);
        lh = Math.max(0, y1 - y0);
        // The leaf reads its own shadow where it lies under its curl (LEAF_FS), so the shadow is kept under all of it.
        const k = dpr / SHADOW_DIV;
        cx0 = Math.floor(Math.min(castBox[0], leafBox[0]) * k);
        cx1 = Math.ceil(Math.max(castBox[2], leafBox[2]) * k);
        cy0 = Math.floor((H / dpr - Math.max(castBox[3], leafBox[3])) * k);
        cy1 = Math.ceil((H / dpr - Math.min(castBox[1], leafBox[1])) * k);

        // 2. Shadow coverage of the leaf, projected along the light, quarter
        // resolution. The blur reaches two sigma: each pass is kept to the
        // texels the next one reads, and no farther.
        const sigma = ((3.4 + 0.105 * s.fold.r) * frame.unit * dpr) / SHADOW_DIV;
        spread = Math.ceil(2 * sigma) + 2;
        const clip = (grow: number, growY = grow) => {
          const ax = Math.max(0, cx0 - grow);
          const ay = Math.max(0, cy0 - growY);
          gl.scissor(ax, ay, Math.max(0, Math.min(ta.w, cx1 + grow) - ax), Math.max(0, Math.min(ta.h, cy1 + growY) - ay));
        };
        gl.enable(gl.SCISSOR_TEST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, ta.fb);
        gl.viewport(0, 0, ta.w, ta.h);
        clip(2 * spread);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.MAX);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(shadow.program);
        setCommon(gl, shadow, W, H, dpr, frame);
        curlUniforms(shadow, s);
        gl.uniform1f(shadow.loc.uProgress, s.progress);
        gl.bindVertexArray(mesh);
        // Cast shadow along the light, then a soft ambient contact shadow straight down
        // so backlit cut edges and pinched fold creases stay clearly grounded on the page beneath.
        gl.uniform1f(shadow.loc.uShift, 1);
        gl.uniform1f(shadow.loc.uGain, 1);
        gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
        gl.uniform1f(shadow.loc.uShift, 0);
        gl.uniform1f(shadow.loc.uGain, 0.82);
        gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);

        // 3. Separable blur; the penumbra widens with the curl radius.
        gl.disable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.useProgram(blur.program);
        gl.bindVertexArray(tri);
        gl.bindFramebuffer(gl.FRAMEBUFFER, tb.fb);
        clip(spread, 2 * spread);
        gl.uniform1i(blur.loc.uSrc, UNIT_CAST);
        gl.uniform2f(blur.loc.uStep, sigma / 3 / ta.w, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, ta.fb);
        clip(spread);
        gl.uniform1i(blur.loc.uSrc, UNIT_BLUR);
        gl.uniform2f(blur.loc.uStep, 0, sigma / 3 / ta.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      // 4. The afternoon light & komorebi shade over the table and resting pages.
      gl.useProgram(lightProg.program);
      setCommon(gl, lightProg, W, H, dpr, frame);
      const lu = lightProg.loc;
      gl.uniform4f(lu.uGeo, key[5], key[6], key[7], key[8]);
      gl.uniform2f(lu.uEase, key[9], key[10]);
      if (lf) gl.uniform4f(lu.uFold, key[14], key[15], key[16], key[17]);
      gl.uniform3f(lu.uCurl, key[11], key[12], key[13]);
      gl.uniform4f(lu.uCup, key[18], key[19], key[20], key[21]);
      gl.bindVertexArray(tri);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (s) {
        // 5. Leaf shadow composited OVER the light layer (matching LEAF_FS's exact
        // shadow-after-light order so vD = -uSkirt has zero brightness discontinuity
        // even across sunlit komorebi patches).
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.enable(gl.SCISSOR_TEST);
        const ax = Math.max(0, (cx0 - spread) * SHADOW_DIV);
        const ay = Math.max(0, (cy0 - spread) * SHADOW_DIV);
        gl.scissor(ax, ay, Math.max(0, Math.min(W, (cx1 + spread) * SHADOW_DIV) - ax), Math.max(0, Math.min(H, (cy1 + spread) * SHADOW_DIV) - ay));
        gl.useProgram(composite.program);
        gl.bindVertexArray(tri);
        gl.uniform1f(composite.loc.uStrength, s.shadow);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
      }

      if (s && lw > 0 && lh > 0) {
        // 6. The lifted part of the leaf, over all of it. It shades itself
        // (LEAF_FS), so where it covers a pixel it replaces the light below;
        // along its cut edges, its seam and the outline of its curl, where it
        // covers part of one, the lit page below shows through for the rest.
        // It is drawn into its own multisampled target, placed so that the
        // box of the leaf starts at the corner of that target, resolved, and
        // laid over the canvas: the same samples a multisampled canvas would
        // have taken, for the pixels of the leaf alone.
        const target = leafTargetFor(lw, lh, s.Wl * frame.unit * dpr);
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        if (target) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
          gl.viewport(-lx, -ly, W, H);
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(0, 0, lw, lh);
          gl.clearColor(0, 0, 0, 0);
          gl.clearDepth(1);
          gl.depthMask(true);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          gl.enable(gl.DEPTH_TEST);
          gl.depthFunc(gl.LEQUAL);
        }
        gl.useProgram(leaf.program);
        setCommon(gl, leaf, W, H, dpr, frame);
        curlUniforms(leaf, s);
        const u = leaf.loc;
        const inkA = s.a.ink ? inks.get(s.a.ink) : undefined;
        const inkB = s.b.ink ? inks.get(s.b.ink) : undefined;
        gl.activeTexture(gl.TEXTURE0 + UNIT_INK_A);
        gl.bindTexture(gl.TEXTURE_2D, inkA ?? blank);
        gl.activeTexture(gl.TEXTURE0 + UNIT_INK_B);
        gl.bindTexture(gl.TEXTURE_2D, inkB ?? blank);
        gl.uniform4f(u.uFaceA, s.a.paper, s.a.seed, inkA ? 1 : 0, 0);
        gl.uniform4f(u.uFaceB, s.b.paper, s.b.seed, inkB ? 1 : 0, 0);
        gl.uniform1f(u.uSkirt, s.skirt);
        gl.uniform1f(u.uOpen, s.open);
        gl.uniform1f(u.uProgress, s.progress);
        gl.uniform2f(u.uStacks, s.stacks[0], s.stacks[1]);
        gl.uniform1f(u.uBleed, s.bleed);
        gl.uniform2f(u.uSpare, s.a.spare, s.b.spare);
        gl.uniform1f(u.uCastGain, s.shadow);
        gl.uniform2f(u.uOrigin, target ? lx : 0, target ? ly : 0);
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
        gl.disable(gl.DEPTH_TEST);
        if (target) {
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fb);
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.resolve.fb);
          gl.blitFramebuffer(0, 0, lw, lh, 0, 0, lw, lh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
          // The samples have done their work: nothing of them needs keeping.
          gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, W, H);
          gl.scissor(lx, ly, lw, lh);
          gl.useProgram(paste.program);
          gl.uniform2f(paste.loc.uOrigin, lx, ly);
          gl.bindVertexArray(tri);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.disable(gl.SCISSOR_TEST);
        }
      }
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      return true;
    },

    lost: () => gl.isContextLost(),
    dispose() {
      disposed = true;
      // Keep the context alive: a remount (React strict mode, fast refresh)
      // asks the same canvas for its context again.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
  };
}
