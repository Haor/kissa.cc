/**
 * What the paper pieces on pages 07, 08 and 10 share: a sheet folded back
 * over a crease, the shadow a lifted sheet throws on the page, a spring for
 * what the hand lets go of, tracked lettering, and the wear of stamp ink.
 */

import { rng, type Point } from "./runtime";

/** A crease: a point on it, and the unit normal towards the part that is folded over. */
export type Fold = { at: Point; n: Point };

const side = (p: Point, f: Fold) => (p.x - f.at.x) * f.n.x + (p.y - f.at.y) * f.n.y;

/** The part of a convex outline on one side of a crease: 1 the part that is folded over, -1 the part that stays down. */
export function cut(poly: Point[], f: Fold, keep: 1 | -1): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = side(a, f) * keep;
    const db = side(b, f) * keep;
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const k = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
    }
  }
  return out;
}

/** Where a point of the sheet comes to lie once it is folded over. */
export function mirror(p: Point, f: Fold): Point {
  const d = 2 * side(p, f);
  return { x: p.x - d * f.n.x, y: p.y - d * f.n.y };
}

/** Turn the canvas over the crease: what is drawn next lands where the folded part lies, seen from behind. */
export function turnOver(ctx: CanvasRenderingContext2D, f: Fold): void {
  const { x, y } = f.n;
  const d = 2 * (f.at.x * x + f.at.y * y);
  ctx.transform(1 - 2 * x * x, -2 * x * y, -2 * x * y, 1 - 2 * y * y, d * x, d * y);
}

export function trace(ctx: CanvasRenderingContext2D, poly: Point[]): void {
  ctx.beginPath();
  poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

/**
 * The shadow of the current path on the paper around it, and nothing under
 * the path itself: a half-clear sheet must not darken with its own shadow.
 * Blur and offsets are in device pixels, as canvas shadows are.
 */
export function castShadow(ctx: CanvasRenderingContext2D, path: Path2D, color: string, blur: number, dx: number, dy: number): void {
  ctx.save();
  const outside = new Path2D();
  outside.rect(-4096, -4096, 8192, 8192);
  outside.addPath(path);
  ctx.clip(outside, "evenodd");
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = dx;
  ctx.shadowOffsetY = dy;
  ctx.fillStyle = "#1f1b17";
  ctx.fill(path);
  ctx.restore();
}

export const pathOf = (poly: Point[]): Path2D => {
  const p = new Path2D();
  poly.forEach((q, i) => (i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y)));
  p.closePath();
  return p;
};

export type Spring = { x: number; v: number };

/** One step of a damped spring towards `to`. Returns true while it is still moving. */
export function spring(s: Spring, to: number, dt: number, stiff: number, damp: number): boolean {
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    s.v += ((to - s.x) * stiff - s.v * damp) * h;
    s.x += s.v * h;
  }
  if (Math.abs(to - s.x) < 0.0008 && Math.abs(s.v) < 0.004) {
    s.x = to;
    s.v = 0;
    return false;
  }
  return true;
}

/** A line of type with space let in between its letters, set about x. */
export function tracked(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, gap: number, align: "left" | "center" = "center"): void {
  const chars = Array.from(text);
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
  let at = align === "center" ? x - total / 2 : x;
  ctx.textAlign = "left";
  chars.forEach((c, i) => {
    ctx.fillText(c, at, y);
    at += widths[i] + gap;
  });
}

/** A line of type set along a circle about the origin, read from the left. Along the foot it stands the other way up. */
export function arced(ctx: CanvasRenderingContext2D, text: string, radius: number, gap: number, foot = false): void {
  const chars = Array.from(text);
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
  let at = -total / 2;
  ctx.textAlign = "center";
  chars.forEach((c, i) => {
    const turn = (at + widths[i] / 2) / radius;
    ctx.save();
    ctx.rotate(foot ? -turn : turn);
    ctx.fillText(c, 0, foot ? radius : -radius);
    ctx.restore();
    at += widths[i] + gap;
  });
}

/** A transparent sheet of w × h logical units to draw on apart from the page. */
export function sheet(w: number, h: number, px: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * px));
  c.height = Math.max(1, Math.round(h * px));
  const ctx = c.getContext("2d")!;
  ctx.setTransform(px, 0, 0, px, 0, 0);
  return [c, ctx];
}

/**
 * Stamp ink as a hand leaves it: specks where the rubber did not touch, a
 * thin patch or two, and one side pressed lighter than the other. Takes ink
 * away from what is already on the sheet; `much` 0 … 1.
 */
export function wear(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number, much: number): void {
  const r = rng(seed);
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  const lean = r() * Math.PI * 2;
  const reach = Math.hypot(w, h) / 2;
  const light = ctx.createLinearGradient(
    w / 2 - Math.cos(lean) * reach,
    h / 2 - Math.sin(lean) * reach,
    w / 2 + Math.cos(lean) * reach,
    h / 2 + Math.sin(lean) * reach,
  );
  light.addColorStop(0, "rgba(0, 0, 0, 0)");
  light.addColorStop(0.55, "rgba(0, 0, 0, 0)");
  light.addColorStop(1, `rgba(0, 0, 0, ${0.42 * much})`);
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 3; i++) {
    const x = r() * w;
    const y = r() * h;
    const size = (0.1 + r() * 0.12) * Math.min(w, h);
    const patch = ctx.createRadialGradient(x, y, 0, x, y, size);
    patch.addColorStop(0, `rgba(0, 0, 0, ${0.5 * much})`);
    patch.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = patch;
    ctx.fillRect(x - size, y - size, size * 2, size * 2);
  }
  const specks = Math.round(w * h * 0.16 * much);
  for (let i = 0; i < specks; i++) {
    ctx.fillStyle = `rgba(0, 0, 0, ${0.35 + r() * 0.65})`;
    ctx.beginPath();
    ctx.arc(r() * w, r() * h, 0.12 + r() * r() * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** A press let go where it was made is a touch; a swipe across the page is not. */
export function tapper(onTap: (p: Point) => void): (kind: string, p: Point) => void {
  let down: Point | null = null;
  return (kind, p) => {
    if (kind === "down") down = p;
    else if (kind === "leave") down = null;
    else if (kind === "up" && down) {
      const near = Math.hypot(p.x - down.x, p.y - down.y) < 8;
      down = null;
      if (near) onTap(p);
    }
  };
}
