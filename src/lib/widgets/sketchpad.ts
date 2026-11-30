/**
 * Page 09 · notes — a dot-grid page to draw on. The line is a fountain pen's:
 * broad when the hand is slow, fine when it is quick. Strokes are kept for
 * the visit (leave the page and they are still there on return), and "Undo"
 * and "Clear" under the page take them back.
 *
 * The page is not found empty: a cat is already sketched in its lower right
 * corner, by the same nib (see cat.ts). The reader's lines are kept apart
 * from it. "Undo" takes back the reader's last line; with none left, it takes
 * the cat away whole. "Clear" leaves a blank sheet.
 *
 * The page is drawn on with the pointer, or with the brass pen from the
 * table: its point writes here too (folio:nib). Pressed to the paper, the
 * pen begins as the pointer does, with a little pool of ink; carried in from
 * the table and coming down in passing, it begins as a hair and swells.
 */

import type { Nib } from "../folio/bus";
import { sound } from "../sound";
import { catStrokes } from "./cat";
import { clamp, ink, lerp, smooth, type Draw, type Maker, type Point } from "./runtime";

const GRID = 11; // dot pitch, logical units
const DOT = "rgba(31, 27, 23, 0.085)";
const PEN = "rgba(38, 30, 24, 0.9)";
const BROAD = 2.5;
const FINE = 0.75;
/** How far a line that began in passing runs before it has its full width, logical units. */
const ONSET = 16;

/** One touch of the nib: where, and how wide the line is there. */
export type Dab = { x: number; y: number; w: number };
type Stroke = Dab[];

export const sketchpad: Maker = (host) => {
  /** The reader's lines. */
  const strokes: Stroke[] = [];
  /** The cat is still on the page; its strokes at the present size. */
  let sitting = true;
  let cat: Stroke[] = [];
  let current: Stroke | null = null;
  let grid: HTMLCanvasElement | null = null;
  let page: HTMLCanvasElement | null = null;
  let size: Draw | null = null;
  let lastAt = 0;
  let width = BROAD;
  // The stroke being drawn began in passing; how far it has run since.
  let soft = false;
  let run = 0;

  function layer(d: Draw, into: HTMLCanvasElement | null): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = into ?? document.createElement("canvas");
    c.width = Math.round(d.w * d.px);
    c.height = Math.round(d.h * d.px);
    const ctx = c.getContext("2d")!;
    ctx.setTransform(d.px, 0, 0, d.px, 0, 0);
    return [c, ctx];
  }

  function rule(d: Draw): void {
    const [c, ctx] = layer(d, grid);
    grid = c;
    // Dots are centred on the page, so the margins match on both sides.
    const x0 = ((d.w % GRID) + GRID) / 2;
    const y0 = ((d.h % GRID) + GRID) / 2;
    ctx.fillStyle = DOT;
    ctx.beginPath();
    for (let y = y0; y < d.h; y += GRID) {
      for (let x = x0; x < d.w; x += GRID) {
        ctx.moveTo(x + 0.8, y);
        ctx.arc(x, y, 0.8, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  /** One span of a stroke, between the midpoints on either side of dab i. */
  function span(ctx: CanvasRenderingContext2D, s: Stroke, i: number): void {
    const b = s[i];
    if (i === 0) {
      // Where the nib first touches, a little ink pools.
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.w * 0.55, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const a = s[i - 1];
    const from = i === 1 ? a : { x: (s[i - 2].x + a.x) / 2, y: (s[i - 2].y + a.y) / 2 };
    const to = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    ctx.lineWidth = (a.w + b.w) / 2;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    if (i === 1) ctx.lineTo(to.x, to.y);
    else ctx.quadraticCurveTo(a.x, a.y, to.x, to.y);
    ctx.stroke();
  }

  function finish(ctx: CanvasRenderingContext2D, s: Stroke): void {
    if (s.length < 2) return;
    const a = s[s.length - 2];
    const b = s[s.length - 1];
    ctx.lineWidth = b.w;
    ctx.beginPath();
    ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  function penOn(d: Draw): CanvasRenderingContext2D {
    const ctx = page!.getContext("2d")!;
    ctx.setTransform(d.px, 0, 0, d.px, 0, 0);
    ctx.strokeStyle = PEN;
    ctx.fillStyle = PEN;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    return ctx;
  }

  function replay(d: Draw): void {
    const [c] = layer(d, page);
    page = c;
    const ctx = penOn(d);
    for (const s of [...cat, ...strokes]) {
      for (let i = 0; i < s.length; i++) span(ctx, s, i);
      finish(ctx, s);
    }
  }

  /** One more point of the stroke being drawn. now: ms; pressure: of a stylus that reports it, or 0. */
  function add(p: Point, now: number, pressure: number): void {
    if (!current || !size) return;
    const prev = current[current.length - 1];
    if (prev) {
      const dist = Math.hypot(p.x - prev.x, p.y - prev.y);
      if (dist < 0.6) return;
      // A real pen reports its pressure; otherwise the speed of the hand stands in for it.
      const speed = dist / Math.max(1, now - lastAt);
      const want = pressure > 0 ? lerp(FINE, BROAD * 1.15, pressure) : lerp(BROAD, FINE, clamp(speed / 1.1, 0, 1));
      width = lerp(width, want, 0.32);
      run += dist;
      sound.stroke(speed);
    } else {
      width = soft ? FINE : BROAD * 0.86;
      run = 0;
    }
    lastAt = now;
    current.push({ x: p.x, y: p.y, w: soft ? lerp(FINE * 0.45, width, smooth(0, ONSET, run)) : width });
    const ctx = penOn(size);
    span(ctx, current, current.length - 1);
  }

  function begin(p: Point, now: number, pressure: number, passing = false): void {
    soft = passing;
    current = [];
    strokes.push(current);
    add(p, now, pressure);
    host.wake();
  }

  function end(): void {
    if (!current) return;
    if (size) finish(penOn(size), current);
    current = null;
    sound.strokeEnd();
    host.wake();
  }

  const pressureOf = (e: PointerEvent) => (e.pointerType === "pen" ? e.pressure : 0);

  /** The brass pen from the table, writing here with its point. */
  function onNib(e: Event): void {
    const n = (e as CustomEvent<Nib>).detail;
    if (!size || !n) return;
    if (n.kind === "up") {
      end();
      return;
    }
    const rect = host.canvas.getBoundingClientRect();
    const k = size.w / Math.max(1, rect.width);
    const p = { x: (n.x - rect.left) * k, y: (n.y - rect.top) * k };
    if (n.kind === "down" || !current) {
      begin(p, n.t, 0, !!n.soft);
    } else {
      add(p, n.t, 0);
      host.wake();
    }
  }
  host.canvas.addEventListener("folio:nib", onNib);

  return {
    resize(d) {
      // Strokes keep their place on the page when the page changes size.
      if (size && Math.abs(size.w - d.w) > 0.01) {
        const k = d.w / size.w;
        for (const s of strokes) for (const dab of s) Object.assign(dab, { x: dab.x * k, y: dab.y * k, w: dab.w * Math.sqrt(k) });
      }
      size = d;
      // The cat is drawn afresh for the page as it is now.
      cat = sitting ? catStrokes(d.w, d.h) : [];
      rule(d);
      replay(d);
    },
    frame({ ctx, w, h }) {
      if (grid) ctx.drawImage(grid, 0, 0, w, h);
      if (page) ctx.drawImage(page, 0, 0, w, h);
      // A hairline frame, so the page reads as a place to draw.
      ctx.strokeStyle = ink(0.1);
      ctx.lineWidth = 0.5;
      ctx.strokeRect(0.25, 0.25, w - 0.5, h - 0.5);
      return null;
    },
    pointer(kind, p, e) {
      if (kind === "down") {
        begin(p, e.timeStamp, pressureOf(e));
      } else if (kind === "move" && current) {
        if (e.pointerType === "mouse" && !(e.buttons & 1)) {
          // The button came up somewhere this page did not see.
          end();
          return;
        }
        const batch = e.getCoalescedEvents?.() ?? [];
        if (batch.length > 1 && size) {
          const rect = host.canvas.getBoundingClientRect();
          const k = size.w / Math.max(1, rect.width);
          for (const c of batch) add({ x: (c.clientX - rect.left) * k, y: (c.clientY - rect.top) * k }, c.timeStamp, pressureOf(c));
        } else {
          add(p, e.timeStamp, pressureOf(e));
        }
        host.wake();
      } else if (kind === "up") {
        end();
      }
    },
    act(name) {
      if (!size) return;
      if (name === "undo") {
        // The reader's own lines go first, one at a time; then the cat, whole.
        if (strokes.length) strokes.pop();
        else sitting = false;
      } else if (name === "clear") {
        strokes.length = 0;
        sitting = false;
      } else {
        return;
      }
      if (!sitting) cat = [];
      current = null;
      sound.strokeEnd();
      replay(size);
      host.wake();
    },
    dispose() {
      host.canvas.removeEventListener("folio:nib", onNib);
      sound.strokeEnd();
    },
  };
};
