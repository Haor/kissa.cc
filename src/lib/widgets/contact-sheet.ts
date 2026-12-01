/**
 * Page 03 · Instagram — a strip of 35mm Tri-X contact prints laid on the page:
 * perforations, edge print, real photographs toned into warm silver-gelatin
 * ink, and Magnum-style four-stroke terracotta wax pencil marks on keepers.
 *
 * The strip winds on one frame every three seconds (pausing while the pointer
 * rests over it). Clicking the peeking left/right neighbours steps backward or
 * forward with the shutter; clicking the centred frame marks or wipes it with
 * the wax pencil, kept in localStorage.
 */

import site from "@/content/site.json";
import { paintStainMark, type StainMark } from "../desk/spill";
import { sound } from "../sound";
import { clamp, ink, rng, typeFont, type Draw, type Maker, type Point } from "./runtime";

const FRAMES = site.instagram.frames;
const N = FRAMES.length;
const STORE = "kissa:film:keep:v3";

/** 35mm film, scaled so the strip is FILM units tall: 1 mm = FILM / 35. */
const FILM = 150;
const MM = FILM / 35;
const FRAME_W = 36 * MM;
const FRAME_H = 24 * MM;
const PITCH = 38 * MM;
const PERF_W = 2.0 * MM;
const PERF_H = 2.8 * MM;
const PERF_PITCH = PITCH / 8;

const BASE = "#2a2420";
const EDGE_PRINT = "rgba(214, 198, 174, 0.78)";
/** Terracotta china marker, echoing Page 10's postmark while staying legible on dark film. */
const WAX_RGB = { r: 204, g: 78, b: 54 } as const;
/** Warm silver-gelatin paper ramp: deep espresso ink -> warm ivory fiber paper (R > G > B). */
const INK_LO = [34, 28, 23] as const;
const INK_HI = [236, 227, 211] as const;

const HOLD = 3;
/** The strip is drawn at 1 mm = MM units and enlarged to fill its place, up to this much. */
const MAX_SCALE = 1.24;
const DRAW_DUR = 0.28;
const WIPE_DUR = 0.18;

type StrokePt = readonly [x: number, y: number, t: number];

type WaxStrip = {
  canvas: HTMLCanvasElement;
  ox: number;
  oy: number;
  w: number;
  h: number;
  horiz: boolean;
};

type WaxBox = readonly [top: WaxStrip, right: WaxStrip, bottom: WaxStrip, left: WaxStrip];

type MarkAnim = {
  index: number;
  adding: boolean;
  at: number;
};

type StainSprite = {
  canvas: HTMLCanvasElement;
  half: number;
  size: number;
  px: number;
};

type FilmStain = {
  mark: StainMark;
  /** Position along the looping 35mm strip (0 .. N * PITCH, film units). */
  filmX: number;
  /** Position down the 35mm strip (0 .. FILM, film units). */
  filmY: number;
  /** Scale converting face logical units (420 x 588) to film units. */
  scale: number;
  /** Pre-baked sprite once the 360ms capillary bloom settles (zero per-frame procedural cost during winding). */
  sprite?: StainSprite;
};

const MAX_FILM_STAINS = 24;

/** Build a 256-entry RGB lookup table for warm silver-gelatin paper toning. */
const SEPIA_R = new Uint8Array(256);
const SEPIA_G = new Uint8Array(256);
const SEPIA_B = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  SEPIA_R[i] = Math.round(INK_LO[0] + (INK_HI[0] - INK_LO[0]) * v);
  SEPIA_G[i] = Math.round(INK_LO[1] + (INK_HI[1] - INK_LO[1]) * v);
  SEPIA_B[i] = Math.round(INK_LO[2] + (INK_HI[2] - INK_LO[2]) * v);
}

/** Tone a decoded grayscale photograph into a warm silver-gelatin contact print with fine ISO 400 grain. */
function tonePrint(img: HTMLImageElement, seed: number): HTMLCanvasElement {
  const w = img.naturalWidth || 384;
  const h = img.naturalHeight || 256;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (!ctx) return out;
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  const r = rng(seed);
  for (let i = 0; i < px.length; i += 4) {
    const lum = px[i];
    // Triangular midtone-peaked silver grain: subtle, organic, zero color shift.
    const mid = 1 - Math.abs(lum / 127.5 - 1);
    const grain = (r() + r() - 1) * (5 + 9 * mid);
    const k = clamp(Math.round(lum + grain), 0, 255);
    px[i] = SEPIA_R[k];
    px[i + 1] = SEPIA_G[k];
    px[i + 2] = SEPIA_B[k];
    px[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return out;
}

/** Sample a cubic Bezier curve into evenly spaced points in frame-local film units. */
function sampleCubic(
  p0: readonly [number, number],
  p1: readonly [number, number],
  p2: readonly [number, number],
  p3: readonly [number, number],
  step = 1.15,
): StrokePt[] {
  const dist = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) + Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * 0.45;
  const n = Math.max(12, Math.ceil(dist / step));
  const pts: StrokePt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const mt = 1 - t;
    const x = mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0];
    const y = mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1];
    pts.push([x, y, t]);
  }
  return pts;
}

/** Paint one dry-grain china-marker stroke into its tight offscreen canvas. */
function bakeStroke(pts: readonly StrokePt[], width: number, seed: number, px: number, horiz: boolean): WaxStrip {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const pad = width + 2;
  const ox = minX - pad;
  const oy = minY - pad;
  const w = maxX - minX + pad * 2;
  const h = maxY - minY + pad * 2;

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(w * px));
  canvas.height = Math.max(1, Math.ceil(h * px));
  const ctx = canvas.getContext("2d");
  if (!ctx) return { canvas, ox, oy, w, h, horiz };

  ctx.setTransform(px, 0, 0, px, -ox * px, -oy * px);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const r = rng(seed);
  const { r: cr, g: cg, b: cb } = WAX_RGB;
  const bristles = 6;

  for (let b = 0; b < bristles; b++) {
    const lane = (b / (bristles - 1) - 0.5) * width * 0.78;
    const laneWeight = 1 - Math.abs(lane) / (width * 0.52);
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0, t0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const press = clamp(Math.min(t0 * 9 + 0.35, (1 - t0) * 7 + 0.22), 0.18, 1);
      const skipProb = 0.08 + (1 - laneWeight) * 0.34 + (1 - press) * 0.25;
      if (r() < skipProb) continue;

      const jitter = (r() - 0.5) * 0.52;
      const jx = nx * (lane * press + jitter);
      const jy = ny * (lane * press + jitter);
      const alpha = clamp((0.38 + laneWeight * 0.44) * press * (0.72 + r() * 0.4), 0.1, 0.88);
      const lw = width * (0.24 + laneWeight * 0.22) * (0.75 + r() * 0.45);

      ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x0 + jx, y0 + jy);
      ctx.lineTo(x1 + jx + (r() - 0.5) * 0.32, y1 + jy + (r() - 0.5) * 0.32);
      ctx.stroke();
    }
  }

  // Scattered wax flecks along the ridge of the stroke.
  for (let i = 0; i < pts.length; i += 2) {
    if (r() > 0.44) continue;
    const [x, y, t] = pts[i];
    const press = clamp(Math.min(t * 8 + 0.3, (1 - t) * 6 + 0.2), 0.2, 1);
    const spread = width * 0.64 * press;
    const fx = x + (r() - 0.5) * spread * 2;
    const fy = y + (r() - 0.5) * spread * 2;
    const fr = 0.34 + r() * 0.68;
    ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.28 + r() * 0.48).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
  }

  return { canvas, ox, oy, w, h, horiz };
}

/**
 * Pre-bake a Magnum-style four-stroke terracotta china-marker box in frame-local
 * coordinates ([0..FRAME_W, 0..FRAME_H]). Each frame gets its own organic tilts
 * and corner overshoots so two keepers never look stamped from the same die.
 */
function bakeWaxBox(index: number, px: number): WaxBox {
  const r = rng(1307 + index * 97);
  const j = (span: number) => (r() - 0.5) * span;
  const ov = () => 6.2 + r() * 4.4;

  const l = -3.2;
  const ri = FRAME_W + 3.2;
  const t = -2.3;
  const b = FRAME_H + 2.3;

  const topPts = sampleCubic(
    [l - ov(), t + j(2.4)],
    [FRAME_W * 0.32, t - 1.1 + j(1.8)],
    [FRAME_W * 0.7, t - 0.7 + j(1.8)],
    [ri + ov(), t + j(2.2)],
  );
  const rightPts = sampleCubic(
    [ri + j(2.4), t - ov()],
    [ri + 1.6 + j(1.8), FRAME_H * 0.34],
    [ri + j(1.8), FRAME_H * 0.68],
    [ri - 0.8 + j(2.4), b + ov()],
  );
  const bottomPts = sampleCubic(
    [l - ov(), b + j(2.2)],
    [FRAME_W * 0.34, b + 1.2 + j(1.8)],
    [FRAME_W * 0.68, b + 0.9 + j(1.8)],
    [ri + ov(), b + j(2.2)],
  );
  const leftPts = sampleCubic(
    [l + j(2.4), t - ov()],
    [l - 1.5 + j(1.8), FRAME_H * 0.36],
    [l + j(1.8), FRAME_H * 0.68],
    [l + 0.8 + j(2.4), b + ov()],
  );

  return [
    bakeStroke(topPts, 2.95, 101 + index * 41, px, true),
    bakeStroke(rightPts, 2.85, 211 + index * 41, px, false),
    bakeStroke(bottomPts, 3.05, 317 + index * 41, px, true),
    bakeStroke(leftPts, 2.85, 421 + index * 41, px, false),
  ];
}

/** Draw a pre-baked four-stroke wax box, optionally revealing or wiping progressively. */
function drawWaxBox(ctx: CanvasRenderingContext2D, box: WaxBox, x: number, y: number, progress: number, alpha = 1): void {
  if (progress <= 0 || alpha <= 0) return;
  const windows: readonly [number, number][] = [
    [0.0, 0.29],
    [0.24, 0.53],
    [0.48, 0.77],
    [0.72, 1.0],
  ];
  ctx.save();
  if (alpha < 1) ctx.globalAlpha *= alpha;
  for (let i = 0; i < 4; i++) {
    const [a, b] = windows[i];
    const f = progress >= 1 ? 1 : clamp((progress - a) / (b - a), 0, 1);
    if (f <= 0) continue;
    const s = box[i];
    if (f >= 0.999) {
      ctx.drawImage(s.canvas, x + s.ox, y + s.oy, s.w, s.h);
    } else if (s.horiz) {
      const sw = Math.max(1, Math.round(s.canvas.width * f));
      ctx.drawImage(s.canvas, 0, 0, sw, s.canvas.height, x + s.ox, y + s.oy, s.w * f, s.h);
    } else {
      const sh = Math.max(1, Math.round(s.canvas.height * f));
      ctx.drawImage(s.canvas, 0, 0, s.canvas.width, sh, x + s.ox, y + s.oy, s.w, s.h * f);
    }
  }
  ctx.restore();
}

function loadKept(): boolean[] {
  const defaults = FRAMES.map((f) => f.keep);
  try {
    const raw = window.localStorage.getItem(STORE);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults;
    const set = new Set(parsed.filter((v): v is string => typeof v === "string"));
    return FRAMES.map((f) => set.has(f.no));
  } catch {
    return defaults;
  }
}

function saveKept(kept: readonly boolean[]): void {
  try {
    const list = FRAMES.filter((_, i) => kept[i]).map((f) => f.no);
    window.localStorage.setItem(STORE, JSON.stringify(list));
  } catch {
    /* private mode or storage full */
  }
}

export const contactSheet: Maker = (host) => {
  const prints: Array<HTMLCanvasElement | null> = Array(N).fill(null);
  const started: boolean[] = Array(N).fill(false);
  let waxBoxes: Array<WaxBox | null> = Array(N).fill(null);
  let waxPx = 0;
  let disposed = false;
  const deferTimers: number[] = [];

  const kept = loadKept();
  /** Frame at the centre of the strip; steps forward (+1) or backward (-1). */
  let pos = 0;
  let goal = 0;
  let wound = 0;
  let hover = false;
  let hoverStrip = false;
  // The frame the shutter was released for, and when.
  let shot = { frame: 0, at: -1 };
  // In-flight draw-on / wipe-off animation for a reader-toggled wax mark.
  let markAnim: MarkAnim | null = null;
  // Coffee marks that landed on the 35mm film strip: pinned in strip coordinates so they wind with the frames.
  const filmStains: FilmStain[] = [];
  // Last rendered strip geometry (logical units) for accurate hit-testing and stain projection.
  let geom = { stripTop: 28, stripBottom: 178, centerLeft: 90, centerRight: 250, k: 1, x0: 0, vizW: 340, vizH: 260 };
  let lastBandAttr = "";
  let downPt: Point | null = null;

  function onStain(e: Event): void {
    const mark = (e as CustomEvent<StainMark>).detail;
    if (!mark || mark.ghost) return;
    const face = host.canvas.closest<HTMLElement>("[data-face]");
    if (!face) return;
    const fb = face.getBoundingClientRect();
    const vb = host.canvas.getBoundingClientRect();
    if (fb.width < 1 || fb.height < 1 || vb.width < 1 || vb.height < 1) return;
    const clientX = fb.left + (mark.x / 420) * fb.width;
    const clientY = fb.top + (mark.y / 588) * fb.height;
    const lx = ((clientX - vb.left) / vb.width) * geom.vizW;
    const ly = ((clientY - vb.top) / vb.height) * geom.vizH;
    const faceToViz = (fb.width / 420) * (geom.vizW / vb.width);
    const scale = faceToViz / Math.max(0.1, geom.k);
    const filmY = (ly - geom.stripTop) / Math.max(0.1, geom.k);
    const reach = mark.r * scale + 18;
    if (filmY + reach < -2 || filmY - reach > FILM + 2) return;
    const loopLen = N * PITCH;
    const rawX = lx / Math.max(0.1, geom.k) - geom.x0;
    const filmX = ((rawX % loopLen) + loopLen) % loopLen;
    filmStains.push({ mark, filmX, filmY, scale });
    if (filmStains.length > MAX_FILM_STAINS) {
      filmStains.splice(0, filmStains.length - MAX_FILM_STAINS);
    }
    host.wake();
  }
  host.canvas.addEventListener("folio:stain", onStain);

  function loadPrint(i: number): void {
    if (disposed || started[i]) return;
    started[i] = true;
    const f = FRAMES[i];
    const img = new Image();
    img.decoding = "async";
    const finish = () => {
      if (disposed || !img.naturalWidth) return;
      prints[i] = tonePrint(img, 9001 + i * 131);
      host.wake();
    };
    img.onload = finish;
    img.src = f.src;
    if (img.complete && img.naturalWidth) finish();
  }

  // Load the three initially visible frames (centre + peeking neighbours) immediately;
  // stagger the remaining frames cleanly after startup so Cover load stays long-task-free.
  const immediate = [0, 1, N - 1];
  for (const idx of immediate) if (idx >= 0 && idx < N) loadPrint(idx);
  const rest = FRAMES.map((_, i) => i).filter((i) => !immediate.includes(i));
  rest.forEach((idx, order) => {
    const id = window.setTimeout(() => loadPrint(idx), 550 + order * 140);
    deferTimers.push(id);
  });

  function build({ px }: Draw): void {
    const nextPx = Math.max(1, px * MAX_SCALE);
    if (Math.abs(nextPx - waxPx) < 0.05) return;
    waxPx = nextPx;
    waxBoxes = Array(N).fill(null);
  }

  function ensureWax(index: number): WaxBox | null {
    if (waxPx <= 0) return null;
    return (waxBoxes[index] ??= bakeWaxBox(index, waxPx));
  }

  function step(delta: number, byHand: boolean): void {
    goal = Math.round(goal) + delta;
    wound = host.now();
    if (host.reduced()) pos = goal;
    if (byHand) {
      shot = { frame: goal, at: host.now() };
      if (host.audible()) sound.play("shutter");
    }
    host.wake();
  }

  function toggleKeep(index: number): void {
    const adding = !kept[index];
    kept[index] = adding;
    saveKept(kept);
    wound = host.now();
    markAnim = host.reduced() ? null : { index, adding, at: host.now() };
    if (host.audible()) sound.play("petal");
    host.wake();
  }

  function inStrip(p: Point): boolean {
    return p.y >= geom.stripTop - 4 && p.y <= geom.stripBottom + 4;
  }

  return {
    resize: build,
    frame({ ctx, w: width, h, px }, t, dt) {
      let w = width;
      const still = host.reduced();
      if (hover) {
        // Hold the current frame while the reader inspects it; resume cleanly after leaving.
        wound = t;
      } else if (!still && t - wound > HOLD && Math.abs(goal - pos) < 0.001) {
        step(1, false);
      }

      if (pos !== goal) {
        pos += (goal - pos) * Math.min(1, dt * 9);
        if (Math.abs(goal - pos) < 0.0015) pos = goal;
      }

      if (markAnim) {
        const dur = markAnim.adding ? DRAW_DUR : WIPE_DUR;
        if (still || t - markAnim.at >= dur) markAnim = null;
      }

      const k = clamp((h - 96) / FILM, 0.8, MAX_SCALE);
      const stripTop = 20 + Math.max(8, (h - 62 - FILM * k) / 2);
      const centre = ((Math.round(pos) % N) + N) % N;
      const stripW = width / k;
      const x0 = stripW / 2 - FRAME_W / 2 - pos * PITCH;
      const p0 = x0 - Math.ceil(x0 / PERF_PITCH + 2) * PERF_PITCH + (PERF_PITCH - PERF_W) / 2;

      geom = {
        stripTop,
        stripBottom: stripTop + FILM * k,
        centerLeft: width / 2 - (FRAME_W * k) / 2,
        centerRight: width / 2 + (FRAME_W * k) / 2,
        k,
        x0,
        vizW: width,
        vizH: h,
      };
      if (h > 1 && width > 1) {
        // Expose live normalized film strip & sprocket-hole stencil geometry so coffee spilled
        // onto p3 drops strictly through the open perforations onto the cotton paper beneath.
        const sx = k / width;
        const sy = k / h;
        const band = [
          stripTop / h,
          (stripTop + FILM * k) / h,
          p0 * sx,
          PERF_PITCH * sx,
          PERF_W * sx,
          PERF_H * sy,
          1.6 * sx,
          (stripTop + 2.05 * MM * k) / h,
          (stripTop + (FILM - 2.05 * MM - PERF_H) * k) / h,
        ]
          .map((v) => v.toFixed(5))
          .join(",");
        if (band !== lastBandAttr) {
          lastBandAttr = band;
          host.canvas.dataset.filmBand = band;
        }
      }

      ctx.textBaseline = "alphabetic";
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "left";
      ctx.fillText(site.instagram.head, 0, 10);
      ctx.textAlign = "right";
      ctx.fillText(site.instagram.stock, w, 10);

      // Soft static drop shadow beneath the film strip (zero shadowBlur during winding).
      const shH = 8 * k;
      const drop = ctx.createLinearGradient(0, stripTop + FILM * k, 0, stripTop + FILM * k + shH);
      drop.addColorStop(0, "rgba(40, 26, 12, 0.22)");
      drop.addColorStop(0.45, "rgba(40, 26, 12, 0.08)");
      drop.addColorStop(1, "rgba(40, 26, 12, 0)");
      ctx.fillStyle = drop;
      ctx.fillRect(0, stripTop + FILM * k, w, shH);

      // Subtle top contact hairline so the strip rests firmly on cotton paper.
      const topLine = ctx.createLinearGradient(0, stripTop - 2.5 * k, 0, stripTop);
      topLine.addColorStop(0, "rgba(40, 26, 12, 0)");
      topLine.addColorStop(1, "rgba(40, 26, 12, 0.08)");
      ctx.fillStyle = topLine;
      ctx.fillRect(0, stripTop - 2.5 * k, w, 2.5 * k);

      // From here on, draw in film units (top of the strip is y = 0).
      const full = w;
      ctx.save();
      ctx.translate(0, stripTop);
      ctx.scale(k, k);
      w = full / k;
      const top = 0;

      ctx.fillStyle = BASE;
      ctx.fillRect(0, top, w, FILM);

      const sheen = ctx.createLinearGradient(0, top, 0, top + FILM);
      sheen.addColorStop(0, "rgba(255, 240, 220, 0.075)");
      sheen.addColorStop(0.48, "rgba(255, 240, 220, 0)");
      sheen.addColorStop(1, "rgba(0, 0, 0, 0.13)");
      ctx.fillStyle = sheen;
      ctx.fillRect(0, top, w, FILM);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, w, FILM);
      ctx.clip();

      const first = Math.floor((-x0 - FRAME_W) / PITCH);
      const last = first + Math.ceil(w / PITCH) + 1;
      const fy = top + (FILM - FRAME_H) / 2;

      // A frame just advanced settles from a whisper of shutter light.
      const settle = shot.at < 0 || still ? 1 : (t - shot.at) / 0.34;

      for (let i = first; i <= last; i++) {
        const n = ((i % N) + N) % N;
        const x = x0 + i * PITCH;
        if (!started[n]) loadPrint(n);
        const print = prints[n];
        if (print) {
          ctx.drawImage(print, x, fy, FRAME_W, FRAME_H);
        } else {
          ctx.fillStyle = "#241e19";
          ctx.fillRect(x, fy, FRAME_W, FRAME_H);
        }
        // Subtle exposed film-gate hairline separates dark corners cleanly from film base.
        ctx.strokeStyle = "rgba(255, 244, 228, 0.07)";
        ctx.lineWidth = 0.6;
        ctx.strokeRect(x + 0.3, fy + 0.3, FRAME_W - 0.6, FRAME_H - 0.6);

        if (i === shot.frame && settle < 1) {
          ctx.fillStyle = `rgba(255, 246, 232, ${0.1 * (1 - settle) * (1 - settle)})`;
          ctx.fillRect(x, fy, FRAME_W, FRAME_H);
        }

        // Edge print: frame number above, film stock and number below.
        ctx.font = typeFont(6.2, "bold");
        ctx.fillStyle = EDGE_PRINT;
        ctx.textAlign = "left";
        ctx.fillText(FRAMES[n].no, x + 13, top + 7.6);
        ctx.beginPath();
        ctx.moveTo(x + 4, top + 3);
        ctx.lineTo(x + 9, top + 5.3);
        ctx.lineTo(x + 4, top + 7.6);
        ctx.closePath();
        ctx.fill();
        ctx.fillText(site.instagram.edge, x + 4, top + FILM - 2.6);
        ctx.textAlign = "right";
        ctx.fillText(FRAMES[n].no.replace(/\D/g, ""), x + FRAME_W - 4, top + FILM - 2.6);
      }

      // Perforations: paper shows through before wax pencil marks sit on top.
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      ctx.beginPath();
      for (let x = p0; x < w + PERF_PITCH; x += PERF_PITCH) {
        ctx.roundRect(x, top + 2.05 * MM, PERF_W, PERF_H, 1.6);
        ctx.roundRect(x, top + FILM - 2.05 * MM - PERF_H, PERF_W, PERF_H, 1.6);
      }
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";

      // Four-stroke terracotta wax pencil boxes sit on top of the contact print surface.
      for (let i = first; i <= last; i++) {
        const n = ((i % N) + N) % N;
        const need = kept[n] || (markAnim && markAnim.index === n);
        if (!need) continue;
        const box = ensureWax(n);
        if (!box) continue;
        const x = x0 + i * PITCH;
        if (markAnim && markAnim.index === n) {
          const elapsed = Math.max(0, t - markAnim.at);
          if (markAnim.adding) {
            drawWaxBox(ctx, box, x, fy, clamp(elapsed / DRAW_DUR, 0, 1), 1);
          } else {
            const fade = 1 - clamp(elapsed / WIPE_DUR, 0, 1);
            drawWaxBox(ctx, box, x, fy, 1, fade * fade);
          }
        } else if (kept[n]) {
          drawWaxBox(ctx, box, x, fy, 1, 1);
        }
      }

      // Coffee stains that landed on the 35mm film ride along in strip coordinates,
      // clipped away from empty sprocket holes so paper stains beneath peek through cleanly.
      // Once a stain finishes blooming (360ms), it is baked once into a tight offscreen sprite
      // so 60fps winding composites with 1 drawImage instead of hundreds of procedural strokes/gradients.
      let stainsBlooming = false;
      if (filmStains.length > 0) {
        const nowMs = performance.now();
        const loopLen = N * PITCH;
        const filmPx = Math.max(0.5, Math.round(k * px * 4) / 4);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, top, w, FILM);
        for (let x = p0; x < w + PERF_PITCH; x += PERF_PITCH) {
          ctx.roundRect(x, top + 2.05 * MM, PERF_W, PERF_H, 1.6);
          ctx.roundRect(x, top + FILM - 2.05 * MM - PERF_H, PERF_W, PERF_H, 1.6);
        }
        ctx.clip("evenodd");
        ctx.globalCompositeOperation = "multiply";
        for (let i = 0; i < filmStains.length; i++) {
          const fs = filmStains[i];
          const m = fs.mark;
          const p = m.dur <= 0 ? 1 : clamp((nowMs - m.bornAt) / m.dur, 0, 1);
          if (p < 1) stainsBlooming = true;
          const ageFromTop = filmStains.length - 1 - i;
          const fade = filmStains.length > 14 ? clamp(1 - Math.max(0, ageFromTop - 10) * 0.035, 0.58, 1) : 1;
          const halfSpan = (m.kind === "ring" ? m.r + 28 : Math.max(m.r * m.stretch * 2.4 + 6, m.r * 1.3 + 8)) * fs.scale;
          const baseX = x0 + fs.filmX;
          const rep0 = Math.floor((-halfSpan - baseX) / loopLen);
          const rep1 = Math.ceil((w + halfSpan - baseX) / loopLen);
          if (p >= 1) {
            let sp = fs.sprite;
            if (!sp || sp.px !== filmPx) {
              const canvas = sp?.canvas ?? document.createElement("canvas");
              const sidePx = Math.max(4, Math.ceil(halfSpan * 2 * filmPx));
              canvas.width = sidePx;
              canvas.height = sidePx;
              const sctx = canvas.getContext("2d");
              if (sctx) {
                sctx.setTransform(filmPx, 0, 0, filmPx, sidePx / 2, sidePx / 2);
                sctx.scale(fs.scale, fs.scale);
                sctx.translate(-m.x, -m.y);
                paintStainMark(sctx, m, 1, 1);
              }
              const size = sidePx / filmPx;
              sp = { canvas, half: size / 2, size, px: filmPx };
              fs.sprite = sp;
            }
            if (fade < 0.999) ctx.globalAlpha = fade;
            for (let rep = rep0; rep <= rep1; rep++) {
              const sx = baseX + rep * loopLen;
              ctx.drawImage(sp.canvas, sx - sp.half, fs.filmY - sp.half, sp.size, sp.size);
            }
            if (fade < 0.999) ctx.globalAlpha = 1;
          } else {
            for (let rep = rep0; rep <= rep1; rep++) {
              const sx = baseX + rep * loopLen;
              ctx.save();
              ctx.translate(sx, fs.filmY);
              ctx.scale(fs.scale, fs.scale);
              ctx.translate(-m.x, -m.y);
              paintStainMark(ctx, m, p, fade);
              ctx.restore();
            }
          }
        }
        ctx.restore();
      }

      ctx.restore();
      ctx.restore();
      w = full;

      // Caption of the frame in the gate.
      const base = stripTop + FILM * k + 24;
      ctx.font = typeFont(10.5);
      ctx.fillStyle = ink(0.72);
      ctx.textAlign = "left";
      ctx.fillText(`${FRAMES[centre].no} · ${FRAMES[centre].caption}`, 0, base);
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "right";
      ctx.fillText(`${centre + 1} / ${N}`, w, base);

      if (pos !== goal || settle < 1 || markAnim || stainsBlooming) return 0;
      if (still || hover) return null;
      return Math.max(30, (HOLD - (t - wound)) * 1000);
    },
    pointer(kind, p, e) {
      if (kind === "enter" || kind === "move") {
        const over = inStrip(p);
        if (over !== hoverStrip) {
          hoverStrip = over;
          host.canvas.style.cursor = over ? "pointer" : "";
        }
        if (e.pointerType !== "touch") {
          const was = hover;
          hover = over;
          if (was && !hover) {
            wound = host.now();
            host.wake();
          }
        }
        return;
      }
      if (kind === "leave") {
        hoverStrip = false;
        host.canvas.style.cursor = "";
        if (hover) {
          hover = false;
          wound = host.now();
          host.wake();
        }
        downPt = null;
        return;
      }
      if (kind === "down") {
        downPt = inStrip(p) ? { x: p.x, y: p.y } : null;
        return;
      }
      if (kind === "up" && downPt) {
        const moved = Math.hypot(p.x - downPt.x, p.y - downPt.y);
        downPt = null;
        if (moved > 10 || !inStrip(p)) return;
        if (p.x < geom.centerLeft) {
          step(-1, true);
        } else if (p.x > geom.centerRight) {
          step(1, true);
        } else {
          const centre = ((Math.round(goal) % N) + N) % N;
          toggleKeep(centre);
        }
      }
    },
    act(name) {
      if (name === "shutter") step(1, true);
    },
    rest() {
      let changed = false;
      if (pos !== goal) {
        pos = goal;
        changed = true;
      }
      if (markAnim) {
        markAnim = null;
        changed = true;
      }
      hover = false;
      hoverStrip = false;
      downPt = null;
      host.canvas.style.cursor = "";
      return changed;
    },
    dispose() {
      disposed = true;
      host.canvas.removeEventListener("folio:stain", onStain);
      delete host.canvas.dataset.filmBand;
      for (const id of deferTimers) clearTimeout(id);
      deferTimers.length = 0;
      host.canvas.style.cursor = "";
    },
  };
};
