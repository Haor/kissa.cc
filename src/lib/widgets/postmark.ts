/**
 * Page 10 — a perforated postage stamp stuck on the letter page: a cup of
 * coffee in fine line, cream paper, espresso ink. The canvas is wider than
 * the stamp, so a postmark can run off its edge onto the page.
 *
 * Under the pointer the free lower corner of the stamp curls up. A touch
 * postmarks it by hand: a ring with today's date and four wavy lines, in
 * terracotta, never twice at the same angle. The last postmark is kept in
 * localStorage with its date.
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { arced, castShadow, cut, mirror, pathOf, sheet, spring, tapper, tracked, turnOver, wear, type Fold } from "./paper";
import { ink, rng, smooth, typeFont, type Maker, type Point } from "./runtime";

const { head, foot, hint, ring, ringFoot } = site.contact.postmark;
const STORE = "kissa:postmark";

/** The stamp, logical units, and where it sits on the canvas. */
const SW = 104;
const SH = 124;
const AT = { x: 34, y: 11 };
const ASKEW = 0.02;
/** Perforation: radius of a hole, and how many along the short and the long side. */
const HOLE = 1.55;
const ACROSS = 20;
const DOWN = 24;
/** The postmark ring: centre on the canvas, radius. */
const RING = { x: 141, y: 45, r: 25 };
const WAVES = 4;

const ESPRESSO = "72, 50, 36";
const TERRACOTTA = "152, 70, 44";
/** How far the corner travels to its crease when it curls, and the lean of the crease. */
const CURL = 15;
const LEAN = 0.74;
const PRESS = 0.4;

type Kept = { date: string; seed: number; foot?: string };

function period(d = new Date()): string {
  const h = d.getHours();
  if (h >= 5 && h < 12) return ringFoot.morning;
  if (h >= 12 && h < 18) return ringFoot.afternoon;
  if (h >= 18 && h < 22) return ringFoot.evening;
  return ringFoot.night;
}

function load(): Kept | null {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORE) ?? "null") as Partial<Kept> | null;
    if (raw && typeof raw.date === "string" && /^\d{4}\.\d{2}\.\d{2}$/.test(raw.date) && Number.isFinite(raw.seed)) {
      const foot = typeof raw.foot === "string" && raw.foot.length > 0 && raw.foot.length <= 10 ? raw.foot : undefined;
      return foot ? { date: raw.date, seed: Number(raw.seed), foot } : { date: raw.date, seed: Number(raw.seed) };
    }
  } catch {
    /* no storage, or not ours */
  }
  return null;
}

function today(d = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`;
}

/** The outline of the stamp: a rectangle with a half-round hole bitten out between every two teeth, and a quarter out of each corner. */
function perforated(): Path2D {
  const p = new Path2D();
  const px = SW / ACROSS;
  const py = SH / DOWN;
  const half = Math.PI / 2;
  p.moveTo(HOLE, 0);
  for (let i = 1; i < ACROSS; i++) p.arc(i * px, 0, HOLE, Math.PI, 0, true);
  p.arc(SW, 0, HOLE, Math.PI, half, true);
  for (let i = 1; i < DOWN; i++) p.arc(SW, i * py, HOLE, -half, half, true);
  p.arc(SW, SH, HOLE, -half, Math.PI, true);
  for (let i = 1; i < ACROSS; i++) p.arc(SW - i * px, SH, HOLE, 0, Math.PI, true);
  p.arc(0, SH, HOLE, 0, -half, true);
  for (let i = 1; i < DOWN; i++) p.arc(0, SH - i * py, HOLE, half, -half, true);
  p.arc(0, 0, HOLE, half, 0, true);
  p.closePath();
  return p;
}

const box = (m: number): Point[] => [
  { x: -m, y: -m },
  { x: SW + m, y: -m },
  { x: SW + m, y: SH + m },
  { x: -m, y: SH + m },
];
const SHEET = box(0);
/** The same with room for the line drawn along its edge. */
const ROOM = box(2);

/** The picture on the stamp: a cup on its saucer, steam above it. */
function cup(ctx: CanvasRenderingContext2D): void {
  const line = (alpha: number, width: number) => {
    ctx.strokeStyle = `rgba(${ESPRESSO}, ${alpha})`;
    ctx.lineWidth = width;
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Saucer.
  line(0.86, 0.7);
  ctx.beginPath();
  ctx.ellipse(52, 88.6, 27.5, 4.7, 0, 0, Math.PI * 2);
  ctx.stroke();
  line(0.5, 0.4);
  ctx.beginPath();
  ctx.ellipse(52, 88.2, 19, 2.7, 0, Math.PI * 0.08, Math.PI * 0.92);
  ctx.stroke();
  // Its shade on the stamp.
  line(0.3, 0.35);
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(33 + i * 2.2, 94.6 + i * 0.25);
    ctx.lineTo(60 + i * 3.2, 95.2 + i * 0.25);
    ctx.stroke();
  }

  // Cup: paper white, so the saucer does not show through it.
  const body = new Path2D();
  body.moveTo(35.6, 62.4);
  body.bezierCurveTo(36, 74.5, 39.4, 82.2, 45, 85.4);
  body.bezierCurveTo(49, 86.9, 55, 86.9, 59, 85.4);
  body.bezierCurveTo(64.6, 82.2, 68, 74.5, 68.4, 62.4);
  ctx.fillStyle = "rgb(252, 247, 237)";
  ctx.fill(body);
  line(0.88, 0.75);
  ctx.stroke(body);
  // Handle.
  ctx.beginPath();
  ctx.moveTo(67.9, 66.4);
  ctx.bezierCurveTo(76.6, 64.8, 78, 76.4, 65.7, 78.3);
  ctx.moveTo(67.4, 69.3);
  ctx.bezierCurveTo(72.8, 68.6, 73.4, 74.6, 66.7, 75.6);
  ctx.stroke();
  // Rim, and the coffee in it.
  ctx.beginPath();
  ctx.ellipse(52, 62.4, 16.4, 3.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgb(252, 247, 237)";
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(52, 62.9, 13.7, 2.35, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(${ESPRESSO}, 0.62)`;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(48.4, 62.5, 4.2, 0.6, -0.05, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(252, 247, 237, 0.55)";
  ctx.fill();
  // The round of the cup, in three hatches down its shaded side.
  line(0.42, 0.38);
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(63.6 - i * 2.4, 68.5 + i * 0.6);
    ctx.quadraticCurveTo(62.8 - i * 2.3, 76, 59.4 - i * 2.1, 81.6 - i * 0.2);
    ctx.stroke();
  }

  // Steam: three threads, thinning as they rise.
  const threads: [number, number, number][] = [
    [45.4, 55.6, 13],
    [52.2, 54.2, 18.5],
    [58.8, 55.8, 12],
  ];
  for (const [x, y, rise] of threads) {
    const steps = 22;
    for (let i = 0; i < steps; i++) {
      const a = i / steps;
      const b = (i + 1) / steps;
      const at = (k: number): [number, number] => [x + Math.sin(k * Math.PI * 2.1 + x) * 2.3 * (0.4 + k), y - rise * k];
      line(0.7 * (1 - a) * (1 - a) + 0.06, 0.62 - 0.3 * a);
      ctx.beginPath();
      ctx.moveTo(...at(a));
      ctx.lineTo(...at(b));
      ctx.stroke();
    }
  }
}

export const postmark: Maker = (host) => {
  let kept = load();
  const outline = perforated();
  /** 0 flat … 1 the corner curled. */
  const curl = { x: 0, v: 0 };
  let over = false;
  let at = -1e9;
  let mark: HTMLCanvasElement | null = null;
  let markFor = "";
  let size = { w: 256, h: 146 };

  const pressing = () => host.now() - at < PRESS;

  function strike(): void {
    const now = new Date();
    kept = { date: today(now), foot: period(now), seed: (Math.floor(Math.random() * 1e6) + 1) | 0 };
    try {
      window.localStorage.setItem(STORE, JSON.stringify(kept));
    } catch {
      /* private mode: the postmark lasts until the page is closed */
    }
    at = host.reduced() ? -1e9 : host.now();
    sound.play("stamp");
    host.wake();
  }
  const tap = tapper(strike);

  /** The printed side of the stamp. */
  function front(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = "rgb(252, 247, 237)";
    ctx.fill(outline);
    // A wash of latte inside the frame, and the frame: two hairlines.
    ctx.fillStyle = "rgba(226, 208, 184, 0.34)";
    ctx.fillRect(7.5, 7.5, SW - 15, SH - 15);
    ctx.strokeStyle = `rgba(${ESPRESSO}, 0.82)`;
    ctx.lineWidth = 0.7;
    ctx.strokeRect(7.5, 7.5, SW - 15, SH - 15);
    ctx.strokeStyle = `rgba(${ESPRESSO}, 0.55)`;
    ctx.lineWidth = 0.3;
    ctx.strokeRect(9.6, 9.6, SW - 19.2, SH - 19.2);

    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = `rgba(${ESPRESSO}, 0.9)`;
    ctx.font = typeFont(6, "bold");
    tracked(ctx, head, SW / 2, 22.6, 1.25);
    ctx.fillStyle = `rgba(${ESPRESSO}, 0.5)`;
    ctx.fillRect(16, 27.2, SW - 32, 0.35);
    ctx.fillRect(16, SH - 23.4, SW - 32, 0.35);
    ctx.fillStyle = `rgba(${ESPRESSO}, 0.8)`;
    ctx.font = typeFont(4.9);
    tracked(ctx, foot, SW / 2, SH - 14.4, 0.7);
    cup(ctx);
    ctx.strokeStyle = "rgba(122, 90, 54, 0.3)";
    ctx.lineWidth = 0.35;
    ctx.stroke(outline);
  }

  /** The postmark as this hand left it, worn, on a sheet of its own. */
  function struck(k: Kept, w: number, h: number, px: number): HTMLCanvasElement {
    const footLabel = k.foot ?? period();
    const key = `${k.date}/${footLabel}/${k.seed}/${w}/${px}`;
    if (mark && markFor === key) return mark;
    const r = rng(k.seed);
    const [c, ctx] = sheet(w, h, px);
    ctx.translate(RING.x + (r() - 0.5) * 5, RING.y + (r() - 0.5) * 4);
    ctx.rotate(-0.13 + (r() - 0.5) * 0.24);
    ctx.strokeStyle = `rgba(${TERRACOTTA}, 0.92)`;
    ctx.fillStyle = `rgba(${TERRACOTTA}, 0.94)`;
    ctx.lineCap = "round";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0, 0, RING.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 0.45;
    ctx.beginPath();
    ctx.arc(0, 0, RING.r - 2.7, 0, Math.PI * 2);
    ctx.stroke();
    // The date stands on a bridge across the ring.
    ctx.lineWidth = 0.5;
    for (const y of [-5.2, 5.2]) {
      const half = Math.sqrt((RING.r - 2.7) ** 2 - y * y);
      ctx.beginPath();
      ctx.moveTo(-half, y);
      ctx.lineTo(half, y);
      ctx.stroke();
    }
    ctx.textBaseline = "alphabetic";
    ctx.font = typeFont(6.1, "bold");
    tracked(ctx, k.date, 0, 2.2, 0.2);
    ctx.font = typeFont(5.8, "bold");
    arced(ctx, ring, 13.4, 1.1);
    ctx.font = typeFont(4.5, "bold");
    const footGap = footLabel.length <= 5 ? 1.15 : footLabel.length <= 7 ? 0.9 : 0.75;
    arced(ctx, footLabel, 17.4, footGap, true);
    // Four wavy lines run out of the ring, off the stamp and over the page.
    ctx.lineWidth = 1.2;
    const from = RING.r + 2.6;
    const to = w - RING.x - 7;
    const phase = r() * Math.PI * 2;
    for (let i = 0; i < WAVES; i++) {
      const y = (i - (WAVES - 1) / 2) * 6.5;
      ctx.beginPath();
      for (let x = from; x <= to; x += 1) {
        const yy = y + Math.sin((x - from) / 2.55 + phase) * 1.75;
        if (x === from) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.setTransform(px, 0, 0, px, 0, 0);
    wear(ctx, w, h, k.seed * 5 + 11, 0.62);
    mark = c;
    markFor = key;
    return c;
  }

  return {
    resize({ w, h }) {
      size = { w, h };
      mark = null;
    },
    frame({ ctx, w, h, px }, t, dt) {
      const want = over && !host.reduced() ? 1 : 0;
      let moving = false;
      if (host.reduced()) {
        curl.x = 0;
        curl.v = 0;
      } else {
        moving = spring(curl, want, dt, 120, 15);
      }
      const k = Math.max(0, curl.x);
      const since = t - at;
      // The hand bears down: the whole of it sinks a hair, the stamp shadow closes.
      const dip = since < PRESS ? 1 - smooth(0, 0.2, since) : 0;

      ctx.save();
      ctx.translate(0, 0.55 * dip);

      const n = { x: Math.cos(LEAN), y: Math.sin(LEAN) };
      const reach = CURL * k;
      const fold: Fold = { at: { x: SW - n.x * reach, y: SH - n.y * reach }, n };

      ctx.save();
      ctx.translate(AT.x + SW / 2, AT.y + SH / 2);
      ctx.rotate(ASKEW);
      ctx.translate(-SW / 2, -SH / 2);
      castShadow(ctx, outline, "rgba(84, 50, 18, 0.3)", (3 - 1.4 * dip) * px, 0.5 * px, (1.2 - 0.5 * dip) * px);
      // Only what is not curled lies on the page.
      ctx.save();
      ctx.clip(pathOf(cut(ROOM, fold, -1)));
      front(ctx);
      ctx.restore();
      if (reach > 0.2) {
        // The curled corner shows the gummed back of the stamp.
        const turned = cut(SHEET, fold, 1).map((p) => mirror(p, fold));
        castShadow(ctx, pathOf(turned), "rgba(84, 50, 18, 0.36)", (2 + 3.5 * k) * px, (0.8 + 1.4 * k) * px, (1 + 2 * k) * px);
        ctx.save();
        turnOver(ctx, fold);
        ctx.clip(pathOf(cut(ROOM, fold, 1)));
        ctx.fillStyle = "rgb(242, 233, 216)";
        ctx.fill(outline);
        ctx.strokeStyle = "rgba(122, 90, 54, 0.34)";
        ctx.lineWidth = 0.35;
        ctx.stroke(outline);
        // It rolls over its crease: lit along it, shaded just behind.
        const roll = ctx.createLinearGradient(fold.at.x, fold.at.y, fold.at.x + n.x * 9, fold.at.y + n.y * 9);
        roll.addColorStop(0, "rgba(255, 252, 244, 0.9)");
        roll.addColorStop(0.22, "rgba(132, 100, 70, 0.2)");
        roll.addColorStop(1, "rgba(132, 100, 70, 0)");
        ctx.fillStyle = roll;
        ctx.fillRect(0, 0, SW, SH);
        ctx.restore();
      }
      ctx.restore();

      if (kept) {
        const img = struck(kept, w, h, px);
        const grow = 1 + 0.05 * (1 - smooth(0, 0.08, since));
        ctx.save();
        ctx.translate(RING.x, RING.y);
        ctx.scale(grow, grow);
        ctx.globalAlpha = smooth(0, 0.045, since);
        ctx.drawImage(img, -RING.x, -RING.y, w, h);
        ctx.restore();
      } else {
        // Until then, a faint word beside it.
        ctx.font = typeFont(5.4);
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = ink(0.26 + 0.24 * smooth(0, 1, k));
        tracked(ctx, hint, AT.x + SW + 13, AT.y + SH - 8.5, 0.5, "left");
      }
      ctx.restore();
      return moving || pressing() ? 0 : null;
    },
    pointer(kind, p) {
      tap(kind, p);
      const on = kind !== "leave" && p.x > AT.x - 10 && p.x < AT.x + SW + 10 && p.y > AT.y - 10 && p.y < size.h;
      if (on !== over) {
        over = on;
        host.wake();
      }
    },
    rest() {
      if (!pressing() && curl.x === 0 && curl.v === 0 && !over) return false;
      over = false;
      curl.x = 0;
      curl.v = 0;
      at = -1e9;
      return true;
    },
  };
};
