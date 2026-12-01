/**
 * Coffee spills on cotton paper: airborne droplets flung from a sloshing mug,
 * organic capillary soak blooms, broken stoneware coffee-ring imprints, and
 * subtle horizontally mirrored bleed-through ghosts on the reverse face of
 * each physical leaf.
 *
 * Every pigment strictly obeys R > G > B (warm espresso / roast / amber /
 * honey tones, zero green) and uses layered translucent washes and radial
 * gradients with zero shadowBlur. Canvases are created lazily only on faces
 * that actually get stained, and redraw nothing once a bloom settles.
 */

import { touch } from "../folio/bus";
import { FACE_IDS, LEAVES, type FaceId } from "../folio/model";

/** Canonical desktop face grid in logical units, matching controller.ts and globals.css. */
const FACE_W = 420;
const FACE_H = 588;
/** Backing pixels per logical unit on .face-stain canvases (840 x 1176, crisp on 2x displays). */
const STAIN_SCALE = 2;
const MAX_MARKS = 24;
const BLOOM_MS = 360;

/** Direction shadows fall on the table (matches desk.ts). */
const SX = 0.6142;
const SY = 0.7891;

// Warm roast palette: strictly R > G > B everywhere.
const ESPRESSO = "88, 48, 20";
const ROAST_DARK = "104, 60, 26";
const ROAST_MID = "136, 86, 42";
const AMBER = "162, 112, 62";
const HONEY = "182, 134, 84";
const GLINT = "252, 232, 204";
const DROP_SHADE = "58, 36, 12";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Fast deterministic PRNG so each stain keeps its exact organic shape throughout its bloom. */
function makeRng(seed: number): () => number {
  let s = (seed | 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return ((s >>> 0) % 1048576) / 1048576;
  };
}

/** Physical reverse face of each leaf in model.ts, with paper-weight bleed-through factor. */
const REVERSE = new Map<FaceId, { face: FaceId; alpha: number }>();
for (const leaf of LEAVES) {
  // Thin inner cotton sheets soak more visibly than the heavy latte cover card.
  const alpha = leaf.bleed > 0 ? 0.18 : 0.11;
  REVERSE.set(leaf.front, { face: leaf.back, alpha });
  REVERSE.set(leaf.back, { face: leaf.front, alpha });
}

export type FilmStencil = {
  /** Film strip rect in face logical units (0..420, 0..588). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Open sprocket hole grid in face logical units captured at the exact moment this stain landed. */
  holeX0: number;
  holePitch: number;
  holeW: number;
  holeH: number;
  holeR: number;
  topHoleY: number;
  botHoleY: number;
};

export type StainMark = {
  kind: "drop" | "ring";
  /** Logical face coordinates (0..420, 0..588). */
  x: number;
  y: number;
  /** Logical radius. */
  r: number;
  /** Primary directional bias (impact direction for drop, wettest side for ring). */
  angle: number;
  /** Elongation ratio for splash droplets (1.0 .. 1.38). */
  stretch: number;
  /** Restrained pigment opacity (0.14 .. 0.27). */
  alpha: number;
  /** Deterministic shape seed. */
  seed: number;
  /** True when rendered horizontally mirrored as a reverse-leaf bleed-through ghost. */
  ghost: boolean;
  /** Timestamp (performance.now ms) when the stain landed. */
  bornAt: number;
  /** Capillary soak bloom duration in ms (0 for reduced motion). */
  dur: number;
  /** True once the final settled frame has been painted and synced to WebGL. */
  settled: boolean;
  /** Snapshot of Page 03's film strip & open sprocket holes at the instant this stain landed. */
  stencil?: FilmStencil;
};

type FaceLayer = {
  id: FaceId;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  marks: StainMark[];
  dirty: boolean;
};

type AirborneDrop = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  zMax: number;
  rLogical: number;
  angle: number;
  stretch: number;
  t: number;
  dur: number;
  seed: number;
};

export type SpillOverlay = {
  layout(vw: number, vh: number, u: number): void;
  splash(originX: number, originY: number, dirX: number, dirY: number, energy: number, cupScale: number, reduced: boolean): void;
  drip(originX: number, originY: number, dirX: number, dirY: number, reduced: boolean): boolean;
  stampRing(clientX: number, clientY: number, radiusLogical: number, sloshAngle: number, reduced: boolean): boolean;
  hitsLiveFace(clientX: number, clientY: number, padPx: number): boolean;
  tick(now: number, dt: number): boolean;
  busy(): boolean;
  clearAirborne(): void;
  dispose(): void;
};

/** Trace a smooth closed organic polygon using quadratic curves between midpoints. */
function traceOrganicLoop(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<readonly [number, number]>): void {
  const n = pts.length;
  if (n < 3) return;
  const last = pts[n - 1];
  const first = pts[0];
  ctx.beginPath();
  ctx.moveTo((last[0] + first[0]) * 0.5, (last[1] + first[1]) * 0.5);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const next = pts[(i + 1) % n];
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + next[0]) * 0.5, (p[1] + next[1]) * 0.5);
  }
  ctx.closePath();
}

/** Build perturbed organic contour points for a coffee droplet soaked into cotton fiber. */
function dropContour(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number,
  seed: number,
  count = 32,
): Array<[number, number]> {
  const rand = makeRng(seed);
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const p4 = rand() * Math.PI * 2;
  const p5 = rand() * Math.PI * 2;
  const p7 = rand() * Math.PI * 2;
  const a2 = 0.05 + rand() * 0.06;
  const a3 = 0.04 + rand() * 0.055;
  const a4 = 0.025 + rand() * 0.035;
  const a5 = 0.02 + rand() * 0.03;
  const a7 = 0.012 + rand() * 0.018;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) {
    const th = (i / count) * Math.PI * 2;
    const wobble =
      1 +
      a2 * Math.sin(2 * th + p2) +
      a3 * Math.sin(3 * th + p3) +
      a4 * Math.sin(4 * th + p4) +
      a5 * Math.sin(5 * th + p5) +
      a7 * Math.sin(7 * th + p7);
    // Subtle cotton-fiber anisotropy along page grain.
    const lx = Math.cos(th) * rx * wobble;
    const ly = Math.sin(th) * ry * wobble;
    pts.push([cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA]);
  }
  return pts;
}

/** Paint a single organic coffee droplet stain at bloom progress p in (0..1]. */
function paintDropMark(ctx: CanvasRenderingContext2D, m: StainMark, p: number, fade: number): void {
  const rand = makeRng(m.seed + 17);
  const grow = 0.24 + 0.76 * (1 - Math.pow(1 - p, 2.5));
  const rimMat = smooth(0.18, 1, p);
  const rx = m.r * m.stretch * grow;
  const ry = (m.r / Math.sqrt(m.stretch)) * grow;
  const a = m.alpha * fade;
  if (a <= 0.002 || rx <= 0.2) return;

  if (m.ghost) {
    // Reverse-page bleed-through: soft diffuse amber soak, slightly wider, no sharp dried rim.
    const pts = dropContour(m.x, m.y, rx * 1.09, ry * 1.09, m.angle, m.seed, 24);
    const maxR = Math.max(rx, ry) * 1.2;
    const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, maxR);
    g.addColorStop(0, `rgba(${ROAST_MID}, ${(a * 0.92).toFixed(3)})`);
    g.addColorStop(0.62, `rgba(${AMBER}, ${(a * 0.62).toFixed(3)})`);
    g.addColorStop(1, `rgba(${HONEY}, 0)`);
    traceOrganicLoop(ctx, pts);
    ctx.fillStyle = g;
    ctx.fill();
    return;
  }

  // 1. Soft outer capillary wick halo (replaces shadowBlur cleanly).
  const haloPts = dropContour(m.x, m.y, rx * 1.09, ry * 1.09, m.angle, m.seed, 28);
  const haloR = Math.max(rx, ry) * 1.18;
  const haloGrad = ctx.createRadialGradient(m.x, m.y, haloR * 0.52, m.x, m.y, haloR);
  haloGrad.addColorStop(0, `rgba(${AMBER}, ${(a * 0.26).toFixed(3)})`);
  haloGrad.addColorStop(1, `rgba(${HONEY}, 0)`);
  traceOrganicLoop(ctx, haloPts);
  ctx.fillStyle = haloGrad;
  ctx.fill();

  // 2. Main translucent coffee wash: lighter honey interior concentrating toward the perimeter.
  const pts = dropContour(m.x, m.y, rx, ry, m.angle, m.seed, 32);
  const ox = Math.cos(m.angle) * rx * 0.14;
  const oy = Math.sin(m.angle) * ry * 0.14;
  const bodyR = Math.max(rx, ry) * 1.08;
  const wash = ctx.createRadialGradient(m.x - ox, m.y - oy, bodyR * 0.08, m.x, m.y, bodyR);
  wash.addColorStop(0, `rgba(${HONEY}, ${(a * 0.42).toFixed(3)})`);
  wash.addColorStop(0.58, `rgba(${AMBER}, ${(a * 0.56).toFixed(3)})`);
  wash.addColorStop(0.86, `rgba(${ROAST_MID}, ${(a * 0.82).toFixed(3)})`);
  wash.addColorStop(1, `rgba(${ROAST_DARK}, ${(a * 0.95).toFixed(3)})`);
  traceOrganicLoop(ctx, pts);
  ctx.fillStyle = wash;
  ctx.fill();

  // 3. Secondary off-center watercolor pool inside the blotch for organic unevenness.
  const subPts = dropContour(m.x + ox * 0.85, m.y + oy * 0.85, rx * 0.68, ry * 0.66, m.angle + 0.4, m.seed + 91, 22);
  traceOrganicLoop(ctx, subPts);
  ctx.fillStyle = `rgba(${ROAST_MID}, ${(a * 0.24).toFixed(3)})`;
  ctx.fill();

  // 4. Coffee-ring capillary drying ridge: segmented uneven dark arcs along the perimeter.
  if (rimMat > 0.02) {
    const n = pts.length;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    // Soft inner collar
    traceOrganicLoop(ctx, pts);
    ctx.lineWidth = Math.max(0.6, Math.min(1.5, m.r * 0.14));
    ctx.strokeStyle = `rgba(${ROAST_DARK}, ${(a * rimMat * 0.36).toFixed(3)})`;
    ctx.stroke();

    // 5 uneven pooled espresso rim arcs (pigment collects thicker along random sides)
    const segs = 5;
    for (let s = 0; s < segs; s++) {
      const startIdx = Math.floor(rand() * n);
      const span = 4 + Math.floor(rand() * 7);
      const weight = 0.55 + rand() * 0.85;
      const strength = 0.34 + rand() * 0.44;
      ctx.beginPath();
      for (let k = 0; k <= span; k++) {
        const pt = pts[(startIdx + k) % n];
        if (k === 0) ctx.moveTo(pt[0], pt[1]);
        else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.lineWidth = Math.max(0.45, Math.min(1.5, m.r * 0.11 * weight));
      ctx.strokeStyle = `rgba(${ESPRESSO}, ${(a * rimMat * strength).toFixed(3)})`;
      ctx.stroke();
    }
  }

  // 5. Micro-spatter satellites ahead of larger splash drops.
  if (m.r >= 5.2) {
    const satMat = smooth(0.14, 0.82, p);
    if (satMat > 0.02) {
      const satCount = m.r >= 8.5 ? 3 : 2;
      for (let i = 0; i < satCount; i++) {
        const dir = m.angle + (rand() - 0.5) * 1.15;
        const dist = (1.28 + rand() * 0.95) * m.r * m.stretch;
        const sr = (0.75 + rand() * 1.45) * satMat;
        const sx = m.x + Math.cos(dir) * dist;
        const sy = m.y + Math.sin(dir) * dist;
        const spts = dropContour(sx, sy, sr * 1.15, sr * 0.92, dir, m.seed + 300 + i * 29, 12);
        traceOrganicLoop(ctx, spts);
        ctx.fillStyle = `rgba(${ROAST_DARK}, ${(a * 0.78 * satMat).toFixed(3)})`;
        ctx.fill();
      }
    }
  }
}

/** Paint an authentic broken, asymmetric stoneware coffee-ring stain at bloom progress p in (0..1]. */
function paintRingMark(ctx: CanvasRenderingContext2D, m: StainMark, p: number, fade: number): void {
  const rand = makeRng(m.seed + 43);
  const grow = 0.91 + 0.09 * (1 - Math.pow(1 - p, 2.2));
  const rimMat = smooth(0.15, 1, p);
  const baseR = m.r * grow;
  const a = m.alpha * fade;
  if (a <= 0.002 || baseR <= 2) return;

  // Deterministic harmonic perturbations for radius and wetness around the stoneware foot.
  const rp2 = rand() * Math.PI * 2;
  const rp3 = rand() * Math.PI * 2;
  const rp5 = rand() * Math.PI * 2;
  const wp2 = rand() * Math.PI * 2;
  const wp3 = rand() * Math.PI * 2;
  const wp4 = rand() * Math.PI * 2;
  const wp6 = rand() * Math.PI * 2;
  // Secondary wet pool opposite or offset from the main pooled side.
  const secAng = m.angle + (rand() > 0.5 ? 1 : -1) * (1.45 + rand() * 1.1);
  // Subtle dry-gap angular center on the dry side so the ring is genuinely broken, never geometric.
  const dryAng = m.angle + Math.PI + (rand() - 0.5) * 0.85;
  const dryWidth = 0.42 + rand() * 0.34;
  // Second smaller break elsewhere on the rim.
  const dryAng2 = m.angle + (rand() > 0.5 ? 1 : -1) * (1.9 + rand() * 0.65);
  const dryWidth2 = 0.16 + rand() * 0.16;

  const SAMPLES = 84;
  const ringR = new Float32Array(SAMPLES);
  const wet = new Float32Array(SAMPLES);
  const halfW = new Float32Array(SAMPLES);

  const angDist = (a1: number, a2: number) => {
    const d = Math.atan2(Math.sin(a1 - a2), Math.cos(a1 - a2));
    return Math.abs(d);
  };

  for (let i = 0; i < SAMPLES; i++) {
    const th = (i / SAMPLES) * Math.PI * 2;
    const radJitter =
      1 + 0.017 * Math.sin(2 * th + rp2) + 0.013 * Math.sin(3 * th + rp3) + 0.008 * Math.sin(5 * th + rp5);
    ringR[i] = baseR * radJitter;

    let w =
      0.44 +
      0.46 * Math.cos(th - m.angle) +
      0.24 * Math.cos(th - secAng) +
      0.16 * Math.sin(2 * th + wp2) +
      0.14 * Math.sin(3 * th + wp3) +
      0.1 * Math.cos(4 * th + wp4) +
      0.07 * Math.sin(6 * th + wp6);

    // Carve natural dry breaks where the mug base barely touched or stayed dry.
    const d1 = angDist(th, dryAng);
    if (d1 < dryWidth) w *= smooth(0.35 * dryWidth, dryWidth, d1);
    const d2 = angDist(th, dryAng2);
    if (d2 < dryWidth2) w *= smooth(0.3 * dryWidth2, dryWidth2, d2);

    w = clamp(w, 0, 1);
    wet[i] = w < 0.08 ? 0 : w;
    // Band half-width: hairline 0.7u on light contact up to lush 3.2u pooled meniscus on wet side.
    halfW[i] = (0.65 + 2.55 * Math.pow(w, 1.25)) * (m.ghost ? 1.28 : 1);
  }

  // Extract contiguous wet arcs so each arc closes cleanly with tapered organic tips.
  const arcs: Array<number[]> = [];
  let run: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    if (wet[i] > 0) {
      run.push(i);
    } else if (run.length > 0) {
      arcs.push(run);
      run = [];
    }
  }
  if (run.length > 0) {
    if (arcs.length > 0 && wet[0] > 0) {
      arcs[0] = run.concat(arcs[0]);
    } else {
      arcs.push(run);
    }
  }

  // Helper to build a tapered closed ribbon polygon along a wet arc.
  const drawRibbon = (indices: number[], widthScale: number, fillStyle: string): void => {
    if (indices.length < 2) return;
    const outer: Array<[number, number]> = [];
    const inner: Array<[number, number]> = [];
    const len = indices.length;
    for (let k = 0; k < len; k++) {
      const idx = indices[k];
      const th = (idx / SAMPLES) * Math.PI * 2;
      const tip = len < SAMPLES ? Math.min(1, Math.min(k, len - 1 - k) / 2.2) : 1;
      const hw = halfW[idx] * widthScale * (0.18 + 0.82 * tip);
      const rO = ringR[idx] + hw;
      const rI = Math.max(2, ringR[idx] - hw);
      const c = Math.cos(th);
      const s = Math.sin(th);
      outer.push([m.x + c * rO, m.y + s * rO]);
      inner.push([m.x + c * rI, m.y + s * rI]);
    }
    ctx.beginPath();
    ctx.moveTo(outer[0][0], outer[0][1]);
    for (let k = 1; k < len; k++) ctx.lineTo(outer[k][0], outer[k][1]);
    for (let k = len - 1; k >= 0; k--) ctx.lineTo(inner[k][0], inner[k][1]);
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
  };

  // 1. Subtle inward amber smudge/pool under the wet side of the mug foot.
  const poolCx = m.x + Math.cos(m.angle) * baseR * 0.34;
  const poolCy = m.y + Math.sin(m.angle) * baseR * 0.34;
  const poolR = baseR * 0.82;
  const poolPts = dropContour(poolCx, poolCy, poolR * 0.82, poolR * 0.72, m.angle, m.seed + 211, 24);
  const poolGrad = ctx.createRadialGradient(
    m.x + Math.cos(m.angle) * baseR * 0.76,
    m.y + Math.sin(m.angle) * baseR * 0.76,
    baseR * 0.05,
    poolCx,
    poolCy,
    poolR,
  );
  poolGrad.addColorStop(0, `rgba(${AMBER}, ${(a * (m.ghost ? 0.34 : 0.2)).toFixed(3)})`);
  poolGrad.addColorStop(0.55, `rgba(${HONEY}, ${(a * (m.ghost ? 0.16 : 0.08)).toFixed(3)})`);
  poolGrad.addColorStop(1, `rgba(${HONEY}, 0)`);
  ctx.save();
  // Keep inner smudge comfortably inside the mug footprint.
  ctx.beginPath();
  ctx.arc(m.x, m.y, baseR + 1.2, 0, Math.PI * 2);
  ctx.clip();
  traceOrganicLoop(ctx, poolPts);
  ctx.fillStyle = poolGrad;
  ctx.fill();
  ctx.restore();

  // 2. Layered organic ribbons for every contiguous wet arc.
  for (const arc of arcs) {
    if (m.ghost) {
      drawRibbon(arc, 1.38, `rgba(${AMBER}, ${(a * 0.56).toFixed(3)})`);
      drawRibbon(arc, 0.88, `rgba(${ROAST_MID}, ${(a * 0.58).toFixed(3)})`);
      continue;
    }
    // Soft outer feather wick
    drawRibbon(arc, 1.4, `rgba(${HONEY}, ${(a * 0.32).toFixed(3)})`);
    // Rich warm roast coffee band
    drawRibbon(arc, 1.0, `rgba(${ROAST_MID}, ${(a * 0.56).toFixed(3)})`);
    // Inner deeper core where liquid pooled thickest
    drawRibbon(arc, 0.52, `rgba(${ROAST_DARK}, ${(a * 0.28).toFixed(3)})`);

    // 3. Twin capillary drying edges (both outer and inner rim of the trapped coffee ring!).
    if (rimMat > 0.02 && arc.length >= 3) {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const side of [1, -1] as const) {
        for (let k = 0; k < arc.length - 1; k++) {
          const i0 = arc[k];
          const i1 = arc[k + 1];
          const wAvg = (wet[i0] + wet[i1]) * 0.5;
          if (wAvg < 0.12) continue;
          const th0 = (i0 / SAMPLES) * Math.PI * 2;
          const th1 = (i1 / SAMPLES) * Math.PI * 2;
          const r0 = ringR[i0] + side * halfW[i0] * (side > 0 ? 0.94 : 0.88);
          const r1 = ringR[i1] + side * halfW[i1] * (side > 0 ? 0.94 : 0.88);
          ctx.beginPath();
          ctx.moveTo(m.x + Math.cos(th0) * r0, m.y + Math.sin(th0) * r0);
          ctx.lineTo(m.x + Math.cos(th1) * r1, m.y + Math.sin(th1) * r1);
          ctx.lineWidth = (side > 0 ? 0.65 : 0.52) + wAvg * 0.58;
          ctx.strokeStyle = `rgba(${ESPRESSO}, ${(a * rimMat * (side > 0 ? 0.68 : 0.52) * (0.45 + 0.55 * wAvg)).toFixed(3)})`;
          ctx.stroke();
        }
      }
    }
  }

  // 4. 1 to 2 tiny micro satellite drip droplets just outside the wettest rim.
  const dropCount = rand() > 0.42 ? 2 : 1;
  for (let i = 0; i < dropCount; i++) {
    const dir = m.angle + (rand() - 0.5) * 1.25;
    const dist = baseR + 4.5 + rand() * 8.5;
    const sr = 2.0 + rand() * 2.5;
    paintDropMark(
      ctx,
      {
        kind: "drop",
        x: m.x + Math.cos(dir) * dist,
        y: m.y + Math.sin(dir) * dist,
        r: sr,
        angle: dir,
        stretch: 1.05 + rand() * 0.22,
        alpha: m.alpha * (0.85 + rand() * 0.2),
        seed: m.seed + 509 + i * 73,
        ghost: m.ghost,
        bornAt: m.bornAt,
        dur: m.dur,
        settled: m.settled,
      },
      p,
      fade,
    );
  }
}

/** Render a single organic coffee ring or droplet mark in face logical units (0..420, 0..588). */
export function paintStainMark(ctx: CanvasRenderingContext2D, m: StainMark, p: number, fade = 1): void {
  if (m.kind === "ring") paintRingMark(ctx, m, p, fade);
  else paintDropMark(ctx, m, p, fade);
}

export function createSpill(
  root: HTMLElement,
  host: HTMLElement,
  live: (face: string) => boolean,
  onLand?: (kind: "drop" | "ring", face: FaceId) => void,
): SpillOverlay {
  const layers = new Map<FaceId, FaceLayer>();
  const airborne: AirborneDrop[] = [];
  let vw = 0;
  let vh = 0;
  let unit = 1;
  let dpr = 1;
  let airVisible = false;
  let nextSeed = 1337;

  // Lightweight overlay canvas for airborne droplets only: hidden & idle whenever no drops fly.
  const airCanvas = document.createElement("canvas");
  airCanvas.className = "desk-obj desk-obj--spill";
  airCanvas.style.inset = "0";
  airCanvas.style.width = "100%";
  airCanvas.style.height = "100%";
  airCanvas.style.zIndex = "3";
  airCanvas.style.display = "none";
  host.appendChild(airCanvas);
  const airCtx = airCanvas.getContext("2d")!;

  function fitAirCanvas(): void {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(vw * dpr));
    const h = Math.max(1, Math.round(vh * dpr));
    if (airCanvas.width !== w || airCanvas.height !== h) {
      airCanvas.width = w;
      airCanvas.height = h;
    }
  }

  function setAirVisible(on: boolean): void {
    if (airVisible === on) return;
    airVisible = on;
    airCanvas.style.display = on ? "" : "none";
    if (on) fitAirCanvas();
    else airCtx.clearRect(0, 0, airCanvas.width, airCanvas.height);
  }

  const faceEls = new Map<FaceId, HTMLElement>();
  const faceViz = new Map<FaceId, HTMLCanvasElement | null>();
  function getFaceEl(id: FaceId): HTMLElement | null {
    let el = faceEls.get(id);
    if (el?.isConnected) return el;
    el = root.querySelector<HTMLElement>(`[data-face="${id}"]`) ?? undefined;
    if (el) faceEls.set(id, el);
    return el ?? null;
  }
  function getFaceViz(id: FaceId): HTMLCanvasElement | null {
    const cached = faceViz.get(id);
    if (cached && cached.isConnected) return cached;
    if (cached === null) return null;
    const viz = getFaceEl(id)?.querySelector<HTMLCanvasElement>("canvas.viz") ?? null;
    faceViz.set(id, viz);
    return viz;
  }

  function ensureLayer(id: FaceId): FaceLayer | null {
    let layer = layers.get(id);
    if (layer) return layer;
    const el = getFaceEl(id);
    if (!el) return null;
    const canvas = document.createElement("canvas");
    canvas.className = "face-stain";
    canvas.setAttribute("aria-hidden", "true");
    canvas.width = FACE_W * STAIN_SCALE;
    canvas.height = FACE_H * STAIN_SCALE;
    el.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      canvas.remove();
      return null;
    }
    layer = { id, canvas, ctx, marks: [], dirty: false };
    layers.set(id, layer);
    return layer;
  }

  function findLiveFaces(clientX: number, clientY: number, padPx: number): Array<{ id: FaceId; u: number; v: number }> {
    const hits: Array<{ id: FaceId; u: number; v: number }> = [];
    for (const id of FACE_IDS) {
      if (!live(id)) continue;
      const el = getFaceEl(id);
      if (!el || el.inert) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (clientX >= r.left - padPx && clientX <= r.right + padPx && clientY >= r.top - padPx && clientY <= r.bottom + padPx) {
        hits.push({
          id,
          u: (clientX - r.left) / r.width,
          v: (clientY - r.top) / r.height,
        });
      }
    }
    return hits;
  }

  function markStainDirty(id: FaceId): void {
    touch(id);
    root.dispatchEvent(new CustomEvent("folio:ink", { detail: { face: id } }));
  }

  function pushMark(id: FaceId, mark: StainMark): void {
    const layer = ensureLayer(id);
    if (!layer) return;
    layer.marks.push(mark);
    if (layer.marks.length > MAX_MARKS) {
      layer.marks.splice(0, layer.marks.length - MAX_MARKS);
    }
    layer.dirty = true;
    markStainDirty(id);
    // Notify moving physical overlays on the face (e.g. Page 03's winding 35mm film strip)
    // so stains landing on the strip adhere to that frame and wind with it.
    if (!mark.ghost) {
      getFaceViz(id)?.dispatchEvent(new CustomEvent<StainMark>("folio:stain", { detail: mark }));
    }
  }

  /**
   * Snapshot Page 03's opaque 35mm film strip AND its currently open sprocket holes
   * in face logical units (0..420, 0..588). Solid film shields the cotton paper beneath
   * while open sprocket holes act as a true physical stencil, letting coffee drop
   * through ONLY the exact perforations that were open when the spill landed.
   */
  function snapshotFilmStencil(): FilmStencil | undefined {
    const face = getFaceEl("p3");
    const viz = getFaceViz("p3");
    if (!face || !viz || !viz.dataset.filmBand) return undefined;
    const p = viz.dataset.filmBand.split(",").map(Number);
    if (p.length !== 9 || p.some((v) => !Number.isFinite(v))) return undefined;
    const fb = face.getBoundingClientRect();
    const vb = viz.getBoundingClientRect();
    if (fb.width < 1 || fb.height < 1 || vb.width < 1 || vb.height < 1) return undefined;
    const vx = ((vb.left - fb.left) / fb.width) * FACE_W;
    const vw = (vb.width / fb.width) * FACE_W;
    const vy = ((vb.top - fb.top) / fb.height) * FACE_H;
    const vh = (vb.height / fb.height) * FACE_H;
    return {
      x: vx,
      y: vy + p[0] * vh,
      w: vw,
      h: (p[1] - p[0]) * vh,
      holeX0: vx + p[2] * vw,
      holePitch: p[3] * vw,
      holeW: p[4] * vw,
      holeH: p[5] * vh,
      holeR: p[6] * vw,
      topHoleY: vy + p[7] * vh,
      botHoleY: vy + p[8] * vh,
    };
  }

  function addStainWithBleed(
    id: FaceId,
    base: Omit<StainMark, "ghost" | "settled">,
  ): void {
    const stencil = id === "p3" ? snapshotFilmStencil() : undefined;
    const primary: StainMark = { ...base, ghost: false, settled: base.dur <= 0, stencil };
    pushMark(id, primary);

    // Reverse face of the same physical leaf receives a subtle horizontally mirrored bleed-through ghost.
    const rev = REVERSE.get(id);
    if (rev) {
      const ghost: StainMark = {
        ...base,
        alpha: base.alpha * rev.alpha,
        ghost: true,
        settled: base.dur <= 0,
        stencil,
      };
      pushMark(rev.face, ghost);
    }
  }

  function renderLayer(layer: FaceLayer, now: number): boolean {
    const { ctx, canvas, marks } = layer;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(STAIN_SCALE, 0, 0, STAIN_SCALE, 0, 0);

    let stillBlooming = false;
    let newlySettled = false;
    const total = marks.length;

    for (let i = 0; i < total; i++) {
      const m = marks[i];
      const p = m.dur <= 0 ? 1 : clamp((now - m.bornAt) / m.dur, 0, 1);
      if (p < 1) {
        stillBlooming = true;
      } else if (!m.settled) {
        m.settled = true;
        newlySettled = true;
      }
      // Gently attenuate oldest marks when density approaches cap so typography stays effortless to read.
      const ageFromTop = total - 1 - i;
      const fade = total > 14 ? clamp(1 - Math.max(0, ageFromTop - 10) * 0.035, 0.58, 1) : 1;

      const st = m.stencil;
      const clipShield = !!st && ((layer.id === "p3" && !m.ghost) || (layer.id === "p4" && m.ghost));
      if (clipShield && st) {
        const mirror = layer.id === "p4";
        ctx.save();
        ctx.beginPath();
        // 1. Full cotton sheet (winding 1 = odd -> paint)
        ctx.rect(0, 0, FACE_W, FACE_H);
        // 2. Subtract solid 35mm film strip (winding 2 = even -> shielded by plastic film)
        const sx = mirror ? FACE_W - st.x - st.w : st.x;
        ctx.rect(sx, st.y, st.w, st.h);
        // 3. Re-open ONLY the exact sprocket holes open at landing (winding 3 = odd -> true stencil drop-through!)
        if (st.holePitch > 0.5 && st.holeW > 0.2 && st.holeH > 0.2) {
          for (let hx = st.holeX0; hx < st.x + st.w; hx += st.holePitch) {
            const c0 = Math.max(st.x, hx);
            const c1 = Math.min(st.x + st.w, hx + st.holeW);
            const cw = c1 - c0;
            if (cw < 0.2) continue;
            const rx = mirror ? FACE_W - c1 : c0;
            const r = Math.min(st.holeR, cw * 0.45, st.holeH * 0.45);
            ctx.roundRect(rx, st.topHoleY, cw, st.holeH, r);
            ctx.roundRect(rx, st.botHoleY, cw, st.holeH, r);
          }
        }
        ctx.clip("evenodd");
      }

      if (m.ghost) {
        ctx.save();
        ctx.translate(FACE_W, 0);
        ctx.scale(-1, 1);
        if (m.kind === "ring") paintRingMark(ctx, m, p, fade);
        else paintDropMark(ctx, m, p, fade);
        ctx.restore();
      } else if (m.kind === "ring") {
        paintRingMark(ctx, m, p, fade);
      } else {
        paintDropMark(ctx, m, p, fade);
      }

      if (clipShield) ctx.restore();
    }

    layer.dirty = stillBlooming;
    if (newlySettled) markStainDirty(layer.id);
    return stillBlooming;
  }

  function drawAirborne(): void {
    if (airborne.length === 0) {
      setAirVisible(false);
      return;
    }
    setAirVisible(true);
    airCtx.setTransform(1, 0, 0, 1, 0, 0);
    airCtx.clearRect(0, 0, airCanvas.width, airCanvas.height);
    airCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    for (const d of airborne) {
      const p = clamp(d.t / Math.max(0.001, d.dur), 0, 1);
      const x = mix(d.x0, d.x1, p);
      const y = mix(d.y0, d.y1, p);
      const z = 4 * d.zMax * p * (1 - p);
      const r = Math.max(1.8, d.rLogical * 0.44 * unit * (1 + 0.012 * z));

      // Ground drop shadow cast away from the upper-left window.
      const shX = x + SX * z * 0.55;
      const shY = y + SY * z * 0.55;
      const shR = r * (1.05 + 0.03 * z);
      const shG = airCtx.createRadialGradient(shX, shY, 0, shX, shY, shR * 1.45);
      shG.addColorStop(0, `rgba(${DROP_SHADE}, ${(0.22 / (1 + 0.04 * z)).toFixed(3)})`);
      shG.addColorStop(1, `rgba(${DROP_SHADE}, 0)`);
      airCtx.fillStyle = shG;
      airCtx.beginPath();
      airCtx.arc(shX, shY, shR * 1.45, 0, Math.PI * 2);
      airCtx.fill();

      // Airborne espresso droplet, stretched slightly along flight vector.
      const dx = d.x1 - d.x0;
      const dy = d.y1 - d.y0;
      const ang = Math.atan2(dy, dx);
      const px = x - SX * z * 0.14;
      const py = y - SY * z * 0.14;
      airCtx.save();
      airCtx.translate(px, py);
      airCtx.rotate(ang);
      const stretch = 1.12 + 0.25 * (1 - Math.abs(2 * p - 1));
      const bodyG = airCtx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r * stretch);
      bodyG.addColorStop(0, `rgba(${ROAST_MID}, 0.92)`);
      bodyG.addColorStop(0.55, `rgba(${ESPRESSO}, 0.94)`);
      bodyG.addColorStop(1, `rgba(${ROAST_DARK}, 0.78)`);
      airCtx.fillStyle = bodyG;
      airCtx.beginPath();
      airCtx.ellipse(0, 0, r * stretch, r * 0.84, 0, 0, Math.PI * 2);
      airCtx.fill();

      // Tiny warm window glint on top of the liquid bead.
      airCtx.fillStyle = `rgba(${GLINT}, 0.55)`;
      airCtx.beginPath();
      airCtx.arc(-r * 0.28, -r * 0.24, Math.max(0.55, r * 0.22), 0, Math.PI * 2);
      airCtx.fill();
      airCtx.restore();
    }
  }

  function landDrop(d: AirborneDrop, now: number, reduced: boolean): void {
    const hits = findLiveFaces(d.x1, d.y1, 0);
    if (hits.length === 0) return;
    const hit = hits[0];
    const rand = makeRng(d.seed + 101);
    const alpha = 0.17 + rand() * 0.095;
    addStainWithBleed(hit.id, {
      kind: "drop",
      x: hit.u * FACE_W,
      y: hit.v * FACE_H,
      r: d.rLogical,
      angle: d.angle,
      stretch: d.stretch,
      alpha,
      seed: d.seed,
      bornAt: now,
      dur: reduced ? 0 : BLOOM_MS,
    });
    onLand?.("drop", hit.id);
  }

  return {
    layout(w, h, u) {
      vw = w;
      vh = h;
      unit = u;
      if (airVisible) fitAirCanvas();
    },

    splash(originX, originY, dirX, dirY, energy, cupScale, reduced) {
      const e = clamp(energy, 0.1, 1);
      const count = clamp(Math.round(2 + e * 2.6 + Math.random() * 0.8), 2, 5);
      const baseAngle = Math.atan2(dirY, dirX);
      const now = performance.now();

      for (let i = 0; i < count; i++) {
        const seed = (nextSeed = (nextSeed + 7919) | 0);
        const spread = (Math.random() - 0.5) * (0.85 + 0.25 * e);
        const ang = baseAngle + spread;
        // First droplet stays closer to the rim so splashes near margins still land on the page.
        const distUnits =
          i === 0
            ? (18 + Math.random() * (28 + 24 * e)) * cupScale
            : (28 + Math.random() * (56 + 44 * e)) * cupScale;
        const distPx = distUnits * unit;
        const x1 = originX + Math.cos(ang) * distPx;
        const y1 = originY + Math.sin(ang) * distPx;
        const rLogical = (i === 0 ? 7.2 + Math.random() * 5.2 : 4.2 + Math.random() * 6.8) * cupScale;
        const stretch = 1.06 + Math.random() * 0.28;
        const drop: AirborneDrop = {
          x0: originX,
          y0: originY,
          x1,
          y1,
          zMax: (12 + Math.random() * 18) * unit,
          rLogical,
          angle: ang,
          stretch,
          t: 0,
          dur: reduced ? 0 : 0.14 + Math.random() * 0.1,
          seed,
        };
        if (reduced) {
          landDrop(drop, now, true);
        } else {
          airborne.push(drop);
        }
      }
      if (reduced) {
        for (const layer of layers.values()) {
          if (layer.dirty) renderLayer(layer, now);
        }
      }
    },

    drip(originX, originY, dirX, dirY, reduced) {
      const len = Math.hypot(dirX, dirY);
      const ang = len > 0.001 ? Math.atan2(dirY, dirX) : Math.random() * Math.PI * 2;
      const distPx = (10 + Math.random() * 16) * unit;
      const x1 = originX + Math.cos(ang) * distPx;
      const y1 = originY + Math.sin(ang) * distPx;
      if (findLiveFaces(x1, y1, 8 * unit).length === 0) return false;
      const now = performance.now();
      const seed = (nextSeed = (nextSeed + 7919) | 0);
      const drop: AirborneDrop = {
        x0: originX,
        y0: originY,
        x1,
        y1,
        zMax: (8 + Math.random() * 10) * unit,
        rLogical: 2.6 + Math.random() * 1.6,
        angle: ang,
        stretch: 1.08 + Math.random() * 0.22,
        t: 0,
        dur: reduced ? 0 : 0.13 + Math.random() * 0.06,
        seed,
      };
      if (reduced) {
        landDrop(drop, now, true);
        for (const layer of layers.values()) {
          if (layer.dirty) renderLayer(layer, now);
        }
      } else {
        airborne.push(drop);
      }
      return true;
    },

    stampRing(clientX, clientY, radiusLogical, sloshAngle, reduced) {
      const padPx = radiusLogical * 1.12 * unit;
      const hits = findLiveFaces(clientX, clientY, padPx);
      if (hits.length === 0) return false;
      const now = performance.now();
      const seed = (nextSeed = (nextSeed + 104729) | 0);
      const alpha = 0.21 + ((seed >>> 0) % 100) * 0.0005;

      for (const hit of hits) {
        addStainWithBleed(hit.id, {
          kind: "ring",
          x: hit.u * FACE_W,
          y: hit.v * FACE_H,
          r: radiusLogical,
          angle: sloshAngle,
          stretch: 1,
          alpha,
          seed,
          bornAt: now,
          dur: reduced ? 0 : BLOOM_MS,
        });
      }
      if (reduced) {
        for (const layer of layers.values()) {
          if (layer.dirty) renderLayer(layer, now);
        }
      }
      onLand?.("ring", hits[0].id);
      return true;
    },

    hitsLiveFace(clientX, clientY, padPx) {
      return findLiveFaces(clientX, clientY, padPx).length > 0;
    },

    tick(now, dt) {
      let active = false;
      if (airborne.length > 0) {
        for (let i = airborne.length - 1; i >= 0; i--) {
          const d = airborne[i];
          d.t += dt;
          if (d.t >= d.dur) {
            airborne.splice(i, 1);
            landDrop(d, now, false);
          }
        }
        drawAirborne();
        if (airborne.length > 0) active = true;
      }

      for (const layer of layers.values()) {
        if (layer.dirty) {
          if (renderLayer(layer, now)) active = true;
        }
      }
      return active;
    },

    busy() {
      if (airborne.length > 0) return true;
      for (const layer of layers.values()) {
        if (layer.dirty) return true;
      }
      return false;
    },

    clearAirborne() {
      airborne.length = 0;
      setAirVisible(false);
    },

    dispose() {
      airborne.length = 0;
      airCanvas.remove();
      for (const layer of layers.values()) {
        layer.canvas.remove();
      }
      layers.clear();
    },
  };
}
