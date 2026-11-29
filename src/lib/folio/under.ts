/**
 * Opaque canvas below the DOM: tabletop, window light, resting paper with its
 * grain, drop shadows, gutter crease, stitches and the stacked sheet edges.
 * The DOM faces above it have transparent backgrounds, so text stays native.
 */

import type { Fold } from "./curl";
import { FIBER_SIZE } from "./fiber";
import { createProgram, fiberTexture, fullscreenTriangle, setCommon, type Frame } from "./gl";
import { FULLSCREEN_VS, UNDER_FS } from "./shaders";

export type SideInfo = { present: boolean; paper: number; seed: number; below: number };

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
  alpha: number;
};

export type Under = {
  resize(cssW: number, cssH: number, dpr: number): void;
  draw(frame: Frame, scene: UnderScene): void;
  lost(): boolean;
  dispose(): void;
};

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
  const prog = createProgram(gl, FULLSCREEN_VS, UNDER_FS, { aPos: 0 });
  const tri = fullscreenTriangle(gl);
  const fiberTex = fiberTexture(gl, fiber, FIBER_SIZE);

  return {
    resize(cssW, cssH, dpr) {
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    },
    draw(frame, s) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fiberTex);
      setCommon(gl, prog, frame, 0);
      gl.uniform4f(prog.u("uGeo"), s.spine, s.top, s.Wl, s.Hl);
      const side = (i: SideInfo) => [i.present ? 1 : 0, i.paper, i.seed, i.below] as const;
      gl.uniform4f(prog.u("uRight"), ...side(s.right));
      gl.uniform4f(prog.u("uLeft"), ...side(s.left));
      if (s.curl) {
        const f = s.curl.fold;
        gl.uniform4f(prog.u("uFold"), f.fx, f.fy, f.nx, f.ny);
        gl.uniform4f(prog.u("uCurl"), 1, s.curl.side, s.curl.paper, s.curl.seed);
      } else {
        gl.uniform4f(prog.u("uCurl"), 0, 1, 0, 0);
      }
      gl.uniform1f(prog.u("uOpen"), s.open);
      gl.uniform1f(prog.u("uClosed"), s.closed);
      gl.uniform2f(prog.u("uDrop"), s.drop[0], s.drop[1]);
      gl.uniform1f(prog.u("uAlpha"), s.alpha);
      gl.bindVertexArray(tri);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    },
    lost: () => gl.isContextLost(),
    dispose() {
      // Keep the context alive: a remount (React strict mode, fast refresh)
      // asks the same canvas for its context again.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
  };
}
