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

import site from "@/content/site.json";
import type { Nib } from "../folio/bus";
import { sound } from "../sound";
import { catStrokes } from "./cat";
import { clamp, ink, lerp, rng, smooth, typeFont, type Draw, type Maker, type Point } from "./runtime";

const GRID = 11; // dot pitch, logical units
const DOT = "rgba(31, 27, 23, 0.085)";
const PEN = "rgba(38, 30, 24, 0.9)";
const BROAD = 2.5;
const FINE = 0.75;
/** How far a line that began in passing runs before it has its full width, logical units. */
const ONSET = 16;

/** One touch of the nib: where, how wide the line is, and optional coffee-dipped tint (0..1). */
export type Dab = { x: number; y: number; w: number; c?: number };
type Stroke = Dab[];

function dabColor(coffee?: number): string {
  if (!coffee || coffee <= 0.01) return PEN;
  // Warm roasted caramel-coffee ink at high opacity (matching PEN's 0.90) so consecutive
  // quadratic spans stay silky-smooth with zero joint beading, while unmistakably contrasting
  // against dark charcoal PEN and darkening back smoothly as coffee writes off the nib.
  const k = Math.pow(clamp(coffee, 0, 1), 0.76);
  const r = Math.round(lerp(38, 166, k));
  const g = Math.round(lerp(30, 102, k));
  const b = Math.round(lerp(24, 46, k));
  const a = lerp(0.9, 0.92, k);
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

function dabBleed(coffee?: number): string | null {
  if (!coffee || coffee <= 0.14) return null;
  const k = clamp((coffee - 0.14) / 0.86, 0, 1);
  return `rgba(184, 122, 60, ${(0.14 * k).toFixed(3)})`;
}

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
  let saveTimer = 0;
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
    const col = dabColor(b.c);
    const bleed = dabBleed(b.c);
    const swell = b.c && b.c > 0.01 ? 1 + 0.24 * clamp(b.c, 0, 1) : 1;
    if (i === 0) {
      // Where the nib first touches, a little ink (or warm coffee wash) pools.
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.w * swell * 0.55, 0, Math.PI * 2);
      ctx.fill();
      if (bleed) {
        ctx.save();
        ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = bleed;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.w * swell * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      return;
    }
    const a = s[i - 1];
    const from = i === 1 ? a : { x: (s[i - 2].x + a.x) / 2, y: (s[i - 2].y + a.y) / 2 };
    const to = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const lw = ((a.w + b.w) / 2) * swell;
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      if (i === 1) ctx.lineTo(to.x, to.y);
      else ctx.quadraticCurveTo(a.x, a.y, to.x, to.y);
    };
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    trace();
    ctx.stroke();
    if (bleed) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-over";
      ctx.lineCap = "butt";
      ctx.strokeStyle = bleed;
      ctx.lineWidth = lw * 1.9;
      trace();
      ctx.stroke();
      ctx.restore();
    }
  }

  function finish(ctx: CanvasRenderingContext2D, s: Stroke): void {
    if (s.length < 2) return;
    const a = s[s.length - 2];
    const b = s[s.length - 1];
    const col = dabColor(b.c);
    const bleed = dabBleed(b.c);
    const swell = b.c && b.c > 0.01 ? 1 + 0.24 * clamp(b.c, 0, 1) : 1;
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
      ctx.lineTo(b.x, b.y);
    };
    ctx.strokeStyle = col;
    ctx.lineWidth = b.w * swell;
    trace();
    ctx.stroke();
    if (bleed) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-over";
      ctx.lineCap = "butt";
      ctx.strokeStyle = bleed;
      ctx.lineWidth = b.w * swell * 1.9;
      trace();
      ctx.stroke();
      ctx.restore();
    }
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
  function add(p: Point, now: number, pressure: number, coffee = 0): void {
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
    const w = soft ? lerp(FINE * 0.45, width, smooth(0, ONSET, run)) : width;
    current.push(coffee > 0.01 ? { x: p.x, y: p.y, w, c: coffee } : { x: p.x, y: p.y, w });
    const ctx = penOn(size);
    span(ctx, current, current.length - 1);
  }

  function begin(p: Point, now: number, pressure: number, passing = false, coffee = 0): void {
    soft = passing;
    current = [];
    strokes.push(current);
    add(p, now, pressure, coffee);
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
  // Cached canvas box during an active stroke so 60fps folio:nib / coalesced pointer moves
  // never trigger forced synchronous layout after desk sprite transform writes.
  let strokeRect: DOMRect | null = null;
  const getStrokeRect = () => (strokeRect ??= host.canvas.getBoundingClientRect());

  /** The brass pen from the table, writing here with its point. */
  function onNib(e: Event): void {
    const n = (e as CustomEvent<Nib>).detail;
    if (!size || !n) return;
    if (n.kind === "up") {
      strokeRect = null;
      end();
      return;
    }
    if (n.kind === "down" || !strokeRect) strokeRect = host.canvas.getBoundingClientRect();
    const rect = strokeRect;
    const k = size.w / Math.max(1, rect.width);
    const p = { x: (n.x - rect.left) * k, y: (n.y - rect.top) * k };
    if (n.kind === "down" || !current) {
      begin(p, n.t, 0, !!n.soft, n.coffee ?? 0);
    } else {
      add(p, n.t, 0, n.coffee ?? 0);
      host.wake();
    }
  }
  host.canvas.addEventListener("folio:nib", onNib);

  function todayStamp(): { label: string; slug: string } {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return { label: `${y}.${m}.${day}`, slug: `${y}${m}${day}` };
  }

  function triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  /** Export a high-DPI 3x warm-ivory cotton postcard PNG with dot grid, ink and subtle footer. */
  function exportPng(d: Draw): void {
    const { label, slug } = todayStamp();
    const padX = 28;
    const padTop = 28;
    const padBot = 40;
    const cw = d.w + padX * 2;
    const ch = d.h + padTop + padBot;
    const scale = 3;
    const out = document.createElement("canvas");
    out.width = Math.round(cw * scale);
    out.height = Math.round(ch * scale);
    const ctx = out.getContext("2d")!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    // Warm ivory cotton paper (#FAF6EE) with gentle warm sunlight wash & subtle tactile paper grain.
    const bg = ctx.createLinearGradient(0, 0, cw, ch);
    bg.addColorStop(0, "#fcf9f2");
    bg.addColorStop(0.55, "#faf6ee");
    bg.addColorStop(1, "#f5efe3");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const rand = rng(9041);
    for (let i = 0; i < 650; i++) {
      const gx = rand() * cw;
      const gy = rand() * ch;
      const warm = rand() > 0.5;
      ctx.fillStyle = warm ? "rgba(128, 106, 82, 0.028)" : "rgba(255, 253, 248, 0.045)";
      ctx.fillRect(gx, gy, 1.2, 1.2);
    }

    ctx.save();
    ctx.translate(padX, padTop);
    // Midori dot grid.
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

    // Hairline border matching Page 09.
    ctx.strokeStyle = ink(0.11);
    ctx.lineWidth = 0.5;
    ctx.strokeRect(0.25, 0.25, d.w - 0.5, d.h - 0.5);

    // Replay every fountain-pen stroke cleanly at 3x scale.
    ctx.strokeStyle = PEN;
    ctx.fillStyle = PEN;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of [...cat, ...strokes]) {
      for (let i = 0; i < s.length; i++) span(ctx, s, i);
      finish(ctx, s);
    }
    ctx.restore();

    // Quiet colophon mark along the foot of the postcard.
    ctx.fillStyle = ink(0.4);
    ctx.font = typeFont(8.5);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillText("kissa.cc · 09", padX, ch - 15);
    ctx.textAlign = "right";
    ctx.fillText(label, cw - padX, ch - 15);

    out.toBlob((blob) => {
      if (blob) triggerDownload(blob, `kissa-note-${slug}.png`);
    }, "image/png");
  }

  /** Shift-click easter egg: export clean vector SVG of the dot-grid sketch. */
  function exportSvg(d: Draw): void {
    const { label, slug } = todayStamp();
    const padX = 28;
    const padTop = 28;
    const padBot = 40;
    const cw = Math.round(d.w + padX * 2);
    const ch = Math.round(d.h + padTop + padBot);
    const fmt = (n: number) => n.toFixed(2);
    const parts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cw} ${ch}" width="${cw * 2}" height="${ch * 2}">`,
      `<rect width="${cw}" height="${ch}" fill="#faf6ee"/>`,
      `<g transform="translate(${padX},${padTop})">`,
    ];
    const x0 = ((d.w % GRID) + GRID) / 2;
    const y0 = ((d.h % GRID) + GRID) / 2;
    const dots: string[] = [];
    for (let y = y0; y < d.h; y += GRID) {
      for (let x = x0; x < d.w; x += GRID) dots.push(`<circle cx="${fmt(x)}" cy="${fmt(y)}" r="0.8"/>`);
    }
    parts.push(`<g fill="rgba(31,27,23,0.085)">${dots.join("")}</g>`);
    parts.push(`<rect x="0.25" y="0.25" width="${fmt(d.w - 0.5)}" height="${fmt(d.h - 0.5)}" fill="none" stroke="rgba(31,27,23,0.11)" stroke-width="0.5"/>`);
    parts.push(`<g fill="none" stroke="#261e18" stroke-opacity="0.9" stroke-linecap="round" stroke-linejoin="round">`);
    for (const s of [...cat, ...strokes]) {
      if (!s.length) continue;
      if (s.length === 1) {
        const col = dabColor(s[0].c);
        parts.push(`<circle cx="${fmt(s[0].x)}" cy="${fmt(s[0].y)}" r="${fmt(s[0].w * 0.55)}" fill="${col}" stroke="none"/>`);
        continue;
      }
      for (let i = 1; i < s.length; i++) {
        const a = s[i - 1];
        const b = s[i];
        const from = i === 1 ? a : { x: (s[i - 2].x + a.x) / 2, y: (s[i - 2].y + a.y) / 2 };
        const to = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const w = fmt((a.w + b.w) / 2);
        const seg =
          i === 1
            ? `M${fmt(from.x)} ${fmt(from.y)}L${fmt(to.x)} ${fmt(to.y)}`
            : `M${fmt(from.x)} ${fmt(from.y)}Q${fmt(a.x)} ${fmt(a.y)} ${fmt(to.x)} ${fmt(to.y)}`;
        const strokeAttr = b.c && b.c > 0.01 ? ` stroke="${dabColor(b.c)}" stroke-opacity="1"` : "";
        parts.push(`<path d="${seg}" stroke-width="${w}"${strokeAttr}/>`);
      }
      const a = s[s.length - 2];
      const b = s[s.length - 1];
      const strokeAttr = b.c && b.c > 0.01 ? ` stroke="${dabColor(b.c)}" stroke-opacity="1"` : "";
      parts.push(`<path d="M${fmt((a.x + b.x) / 2)} ${fmt((a.y + b.y) / 2)}L${fmt(b.x)} ${fmt(b.y)}" stroke-width="${fmt(b.w)}"${strokeAttr}/>`);
    }
    parts.push(`</g></g>`);
    parts.push(`<text x="${padX}" y="${ch - 15}" font-family="ui-monospace,monospace" font-size="8.5" fill="rgba(31,27,23,0.4)">kissa.cc · 09</text>`);
    parts.push(`<text x="${cw - padX}" y="${ch - 15}" text-anchor="end" font-family="ui-monospace,monospace" font-size="8.5" fill="rgba(31,27,23,0.4)">${label}</text>`);
    parts.push(`</svg>`);
    triggerDownload(new Blob([parts.join("")], { type: "image/svg+xml;charset=utf-8" }), `kissa-note-${slug}.svg`);
  }

  return {
    resize(d) {
      strokeRect = null;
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
        strokeRect = host.canvas.getBoundingClientRect();
        begin(p, e.timeStamp, pressureOf(e));
      } else if (kind === "move" && current) {
        if (e.pointerType === "mouse" && !(e.buttons & 1)) {
          // The button came up somewhere this page did not see.
          strokeRect = null;
          end();
          return;
        }
        const batch = e.getCoalescedEvents?.() ?? [];
        if (batch.length > 1 && size) {
          const rect = getStrokeRect();
          const k = size.w / Math.max(1, rect.width);
          for (const c of batch) add({ x: (c.clientX - rect.left) * k, y: (c.clientY - rect.top) * k }, c.timeStamp, pressureOf(c));
        } else {
          add(p, e.timeStamp, pressureOf(e));
        }
        host.wake();
      } else if (kind === "up") {
        strokeRect = null;
        end();
      }
    },
    act(name, e, el) {
      if (!size) return;
      if (name === "save") {
        if (e?.shiftKey) exportSvg(size);
        else exportPng(size);
        sound.play("shutter");
        if (el) {
          el.textContent = site.notes.saved;
          clearTimeout(saveTimer);
          saveTimer = window.setTimeout(() => {
            el.textContent = site.notes.save;
          }, 1600);
        }
        return;
      }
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
      clearTimeout(saveTimer);
      host.canvas.removeEventListener("folio:nib", onNib);
      sound.strokeEnd();
    },
  };
};
