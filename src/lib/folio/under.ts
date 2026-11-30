/**
 * Opaque canvas below the DOM: the oak table, resting paper with its grain,
 * the cloth spine of the cover, drop shadows, the gutter and the rim of the
 * cover card beside an open page, all in full sun (the light itself is laid
 * over everything by `over`). The DOM faces above it have transparent
 * backgrounds, so text stays native.
 *
 * The grain of the table is drawn once for a size of window and kept in a
 * texture (see OAK_FS); and the canvas is drawn again only when what it shows
 * has changed, so a book at rest costs nothing here.
 */

import type { Fold } from "./curl";
import { FIBER_SIZE } from "./fiber";
import { createProgram, fiberTexture, fullscreenTriangle, setCommon, type Frame, type Program } from "./gl";
import { FULLSCREEN_VS, OAK_FS, underFs } from "./shaders";

/** layers: leaves in the stack on this side; fractional while a leaf arrives or leaves. */
export type SideInfo = { present: boolean; paper: number; seed: number; layers: number };

export type UnderScene = {
  spine: number;
  top: number;
  Wl: number;
  Hl: number;
  right: SideInfo;
  left: SideInfo;
  curl: null | { side: 1 | -1; fold: Fold; paper: number; seed: number };
  open: number;
  closed: number;
  drop: [number, number];
  /** How far the resting paper reaches from the spine on the left and right, logical units. */
  extent: [number, number];
};

export type Under = {
  resize(cssW: number, cssH: number, dpr: number): void;
  /** Draw the scene if it differs from what the canvas shows. Returns whether it drew. */
  draw(frame: Frame, scene: UnderScene): boolean;
  lost(): boolean;
  dispose(): void;
};

const UNIFORMS = ["uOak", "uGeo", "uRight", "uLeft", "uFold", "uCurl", "uCurlR", "uOpen", "uClosed", "uDrop", "uExtent"] as const;
type UnderProgram = Program<(typeof UNIFORMS)[number]>;

/** Everything the picture depends on, as numbers: the target, the frame, the scene. */
const KEY_SIZE = 32;

export function createUnder(canvas: HTMLCanvasElement, fiber: Uint8Array): Under {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  });
  if (!gl) throw new Error("folio: WebGL2 unavailable");
  const tri = fullscreenTriangle(gl);
  const fiberTex = fiberTexture(gl, fiber, FIBER_SIZE);

  const program = (baked: boolean): UnderProgram => {
    const p = createProgram(gl, FULLSCREEN_VS, underFs(baked), { aPos: 0 }, UNIFORMS);
    gl.uniform1i(p.loc.uOak, 1);
    return p;
  };
  let prog = program(true);
  const bakeProg = createProgram(gl, FULLSCREEN_VS, OAK_FS, { aPos: 0 });
  // The grain of the table, and what it was drawn for.
  let oak: { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number; dpr: number; unit: number } | null = null;
  let canBake = true;

  /** Draw the grain for this size of view, if the texture does not hold it yet. */
  function bake(w: number, h: number, frame: Frame): void {
    if (oak && oak.w === w && oak.h === h && oak.dpr === frame.dpr && oak.unit === frame.unit) return;
    if (!oak || oak.w !== w || oak.h !== h) {
      if (oak) {
        gl!.deleteTexture(oak.tex);
        gl!.deleteFramebuffer(oak.fb);
        oak = null;
      }
      const tex = gl!.createTexture();
      const fb = gl!.createFramebuffer();
      if (!tex || !fb) throw new Error("folio: cannot create oak target");
      gl!.activeTexture(gl!.TEXTURE1);
      gl!.bindTexture(gl!.TEXTURE_2D, tex);
      gl!.texStorage2D(gl!.TEXTURE_2D, 1, gl!.RG16UI, w, h);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.NEAREST);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.NEAREST);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb);
      gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, tex, 0);
      const complete = gl!.checkFramebufferStatus(gl!.FRAMEBUFFER) === gl!.FRAMEBUFFER_COMPLETE;
      gl!.activeTexture(gl!.TEXTURE0);
      if (!complete && !gl!.isContextLost()) {
        // No texture to keep the grain in: work it out at every pixel instead.
        gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
        gl!.deleteTexture(tex);
        gl!.deleteFramebuffer(fb);
        canBake = false;
        prog = program(false);
        return;
      }
      oak = { tex, fb, w, h, dpr: NaN, unit: NaN };
    }
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, oak.fb);
    gl!.viewport(0, 0, w, h);
    gl!.useProgram(bakeProg.program);
    setCommon(gl!, bakeProg, w, h, frame.dpr, frame);
    gl!.bindVertexArray(tri);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    oak.dpr = frame.dpr;
    oak.unit = frame.unit;
  }

  const key = new Float64Array(KEY_SIZE);
  const shown = new Float64Array(KEY_SIZE).fill(NaN);

  return {
    resize(cssW, cssH, dpr) {
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        // A canvas given a new size is blank.
        shown[0] = NaN;
      }
    },
    draw(frame, s) {
      const w = canvas.width;
      const h = canvas.height;
      const f = s.curl?.fold;
      let k = 0;
      key[k++] = w;
      key[k++] = h;
      key[k++] = frame.dpr;
      key[k++] = frame.unit;
      key[k++] = s.spine;
      key[k++] = s.top;
      key[k++] = s.Wl;
      key[k++] = s.Hl;
      key[k++] = s.right.present ? 1 : 0;
      key[k++] = s.right.paper;
      key[k++] = s.right.seed;
      key[k++] = s.right.layers;
      key[k++] = s.left.present ? 1 : 0;
      key[k++] = s.left.paper;
      key[k++] = s.left.seed;
      key[k++] = s.left.layers;
      // With no leaf lifted the fold is read on both sides of the spine all the same; park it far off the page.
      key[k++] = f ? f.fx : 1e6;
      key[k++] = f ? f.fy : 0;
      key[k++] = f ? f.nx : 1;
      key[k++] = f ? f.ny : 0;
      key[k++] = f ? f.r : 0;
      key[k++] = s.curl ? 1 : 0;
      key[k++] = s.curl ? s.curl.side : 1;
      key[k++] = s.curl ? s.curl.paper : 0;
      key[k++] = s.curl ? s.curl.seed : 0;
      key[k++] = s.open;
      key[k++] = s.closed;
      key[k++] = s.drop[0];
      key[k++] = s.drop[1];
      key[k++] = s.extent[0];
      key[k++] = s.extent[1];
      let same = true;
      for (let i = 0; i < k; i++) {
        if (key[i] !== shown[i]) {
          same = false;
          break;
        }
      }
      if (same) return false;
      shown.set(key);

      if (canBake) bake(w, h, frame);
      gl.viewport(0, 0, w, h);
      gl.useProgram(prog.program);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, oak ? oak.tex : null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fiberTex);
      setCommon(gl, prog, w, h, frame.dpr, frame);
      const u = prog.loc;
      gl.uniform4f(u.uGeo, key[4], key[5], key[6], key[7]);
      gl.uniform4f(u.uRight, key[8], key[9], key[10], key[11]);
      gl.uniform4f(u.uLeft, key[12], key[13], key[14], key[15]);
      gl.uniform4f(u.uFold, key[16], key[17], key[18], key[19]);
      gl.uniform1f(u.uCurlR, key[20]);
      gl.uniform4f(u.uCurl, key[21], key[22], key[23], key[24]);
      gl.uniform1f(u.uOpen, key[25]);
      gl.uniform1f(u.uClosed, key[26]);
      gl.uniform2f(u.uDrop, key[27], key[28]);
      gl.uniform2f(u.uExtent, key[29], key[30]);
      gl.bindVertexArray(tri);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      return true;
    },
    lost: () => gl.isContextLost(),
    dispose() {
      // Keep the context alive: a remount (React strict mode, fast refresh)
      // asks the same canvas for its context again.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
  };
}
