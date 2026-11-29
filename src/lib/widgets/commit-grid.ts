/**
 * Page 04 · GitHub — fifty-two weeks by seven days, as rubber-stamp marks in
 * four densities of one brown ink. The year is set in two rows of twenty-six
 * weeks so that a stamp is large enough to look like one. Hovering reads a
 * day out below; a click stamps a fresh mark on it, and the marks are kept.
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { ink, rng, typeFont, type Draw, type Maker } from "./runtime";

const WEEKS = 52;
const DAYS = 7;
const HALF = WEEKS / 2;
const STORE = "kissa.stamps";
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** Ink strength of the four densities. */
const DENSITY = [0, 0.2, 0.4, 0.64, 0.9];

type Day = { commits: number; level: number; hour: string; turn: number; dx: number; dy: number; gaps: number[] };

function buildYear(): Day[] {
  const r = rng(20260303);
  const days: Day[] = [];
  let mood = 0.2;
  for (let w = 0; w < WEEKS; w++) {
    // Weeks drift between long quiet stretches and short busy ones.
    mood = Math.min(1, Math.max(0, mood + (r() - 0.56) * 0.5));
    const busy = r() < 0.16 ? 0.75 : mood * 0.42;
    for (let d = 0; d < DAYS; d++) {
      const weekend = d === 0 || d === 6 ? 0.6 : 1;
      const commits = r() < busy * weekend ? 1 + Math.floor(Math.pow(r(), 2.1) * 11) : 0;
      const level = commits === 0 ? 0 : commits <= 2 ? 1 : commits <= 4 ? 2 : commits <= 7 ? 3 : 4;
      const h = [23, 1, 2, 3, 0, 22, 16, 4][Math.floor(r() * 8)];
      const hour = h === 0 ? "midnight" : h < 12 ? `${h}am` : `${h - 12}pm`;
      days.push({
        commits,
        level,
        hour,
        turn: (r() - 0.5) * 0.09,
        dx: (r() - 0.5) * 0.5,
        dy: (r() - 0.5) * 0.5,
        gaps: [r(), r(), r(), r()],
      });
    }
  }
  return days;
}

function loadStamps(): Set<number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORE) ?? "[]") as unknown;
    if (Array.isArray(raw)) return new Set(raw.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < WEEKS * DAYS));
  } catch {
    /* no storage, or not ours */
  }
  return new Set();
}

export const commitGrid: Maker = (host) => {
  const year = buildYear();
  const total = year.reduce((sum, d) => sum + d.commits, 0);
  const stamps = loadStamps();
  /** Stamp index → clock second it came down, while it is still settling. */
  const fresh = new Map<number, number>();
  let hover = -1;
  let layer: HTMLCanvasElement | null = null;
  let pitch = 13;
  let top = 22;
  let gap = 24;

  const origin = (i: number) => {
    const week = Math.floor(i / DAYS);
    const row = week < HALF ? 0 : 1;
    return {
      x: (week % HALF) * pitch + pitch / 2,
      y: top + row * (DAYS * pitch + gap) + (i % DAYS) * pitch + pitch / 2,
    };
  };

  function hit(x: number, y: number): number {
    const col = Math.floor(x / pitch);
    if (col < 0 || col >= HALF) return -1;
    for (let row = 0; row < 2; row++) {
      const y0 = top + row * (DAYS * pitch + gap);
      const day = Math.floor((y - y0) / pitch);
      if (day >= 0 && day < DAYS) return (row * HALF + col) * DAYS + day;
    }
    return -1;
  }

  function mark(ctx: CanvasRenderingContext2D, i: number, strength: number, grow: number): void {
    const d = year[i];
    const { x, y } = origin(i);
    const size = (pitch - 2.7) * grow;
    ctx.save();
    ctx.translate(x + d.dx, y + d.dy);
    ctx.rotate(d.turn * (grow > 1 ? 2.2 : 1));
    ctx.fillStyle = ink(strength);
    ctx.beginPath();
    ctx.roundRect(-size / 2, -size / 2, size, size, 1.7);
    ctx.fill();
    // A stamp never takes ink evenly: a darker rim, and a speck or two of bare paper.
    ctx.lineWidth = 0.55;
    ctx.strokeStyle = ink(strength * 0.45);
    ctx.stroke();
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    for (let k = 0; k < 2; k++) {
      if (d.gaps[k] > 0.62) continue;
      ctx.beginPath();
      ctx.arc((d.gaps[k + 1] - 0.5) * size * 0.8, (d.gaps[(k + 2) % 4] - 0.5) * size * 0.8, 0.35 + d.gaps[k] * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function render({ w, px }: Draw, h: number): void {
    layer ??= document.createElement("canvas");
    layer.width = Math.round(w * px);
    layer.height = Math.round(h * px);
    const ctx = layer.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(px, 0, 0, px, 0, 0);
    for (let i = 0; i < year.length; i++) {
      if (stamps.has(i) && !fresh.has(i)) {
        mark(ctx, i, 0.94, 1.06);
      } else if (year[i].level > 0) {
        mark(ctx, i, DENSITY[year[i].level], 1);
      } else {
        const { x, y } = origin(i);
        ctx.fillStyle = ink(0.17);
        ctx.beginPath();
        ctx.arc(x, y, 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Week numbers under each row.
    ctx.font = typeFont(7.5);
    ctx.fillStyle = ink(0.46);
    ctx.textBaseline = "alphabetic";
    for (let row = 0; row < 2; row++) {
      const y = top + row * (DAYS * pitch + gap) + DAYS * pitch + 9;
      for (const [col, align] of [[0, "left"], [12, "center"], [25, "right"]] as const) {
        ctx.textAlign = align;
        const x = align === "left" ? 1 : align === "right" ? HALF * pitch - 1 : col * pitch + pitch / 2;
        ctx.fillText(String(row * HALF + col + 1).padStart(2, "0"), x, y);
      }
    }
  }

  function readout(i: number): string {
    if (i < 0) return site.github.total.replace("{n}", String(total + stamps.size));
    const week = `week ${String(Math.floor(i / DAYS) + 1).padStart(2, "0")} · ${DAY_NAMES[i % DAYS]}`;
    if (stamps.has(i)) return `${week} · ${site.github.stamped}`;
    const d = year[i];
    if (d.commits === 0) return `${week} · ${site.github.quiet}`;
    return `${week} · ${d.commits} commit${d.commits > 1 ? "s" : ""} at ${d.hour}`;
  }

  let drawn: Draw | null = null;
  return {
    resize(d) {
      pitch = d.w / HALF;
      top = 22;
      gap = Math.max(20, Math.min(30, d.h - 62 - 2 * DAYS * pitch - top));
      drawn = d;
      render(d, d.h);
    },
    frame(d, t) {
      const { ctx, w, h } = d;
      ctx.font = typeFont(8.5);
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "left";
      ctx.fillText(site.github.head, 0, 10);
      ctx.textAlign = "right";
      ctx.fillText(site.github.hint, w, 10);
      if (layer) ctx.drawImage(layer, 0, 0, w, h);

      // A stamp comes down a little large and settles.
      let settling = false;
      for (const [i, at] of fresh) {
        const k = Math.min(1, (t - at) / 0.2);
        if (k >= 1 || host.reduced()) {
          fresh.delete(i);
          if (drawn) render(drawn, h);
          mark(ctx, i, 0.94, 1.06);
          continue;
        }
        settling = true;
        const ease = 1 - Math.pow(1 - k, 3);
        mark(ctx, i, 0.94 * ease, 1.5 - 0.44 * ease);
        const { x, y } = origin(i);
        ctx.strokeStyle = ink(0.3 * (1 - k));
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.arc(x, y, pitch * (0.55 + 0.5 * k), 0, Math.PI * 2);
        ctx.stroke();
      }

      if (hover >= 0) {
        const { x, y } = origin(hover);
        const s = pitch - 0.6;
        ctx.strokeStyle = ink(0.55);
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.roundRect(x - s / 2, y - s / 2, s, s, 2.2);
        ctx.stroke();
      }

      // Read-out, and the four densities of the ink.
      const base = top + 2 * DAYS * pitch + gap + 34;
      ctx.fillStyle = ink(0.16);
      ctx.fillRect(0, base - 17, w, 0.5);
      ctx.font = typeFont(10.5);
      ctx.fillStyle = ink(0.72);
      ctx.textAlign = "left";
      ctx.fillText(readout(hover), 0, base);
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "right";
      ctx.fillText(site.github.legend[1], w, base);
      let x = w - ctx.measureText(site.github.legend[1]).width - 7;
      for (let level = 4; level >= 1; level--) {
        x -= 8;
        ctx.fillStyle = ink(DENSITY[level]);
        ctx.beginPath();
        ctx.roundRect(x, base - 6.6, 6.4, 6.4, 1.1);
        ctx.fill();
        x -= 2;
      }
      ctx.fillStyle = ink(0.5);
      ctx.fillText(site.github.legend[0], x - 4, base);
      return settling ? 0 : null;
    },
    pointer(kind, p) {
      if (kind === "leave") hover = -1;
      else hover = hit(p.x, p.y);
      if (kind === "down" && hover >= 0) {
        stamps.add(hover);
        fresh.set(hover, host.now());
        sound.play("stamp");
        try {
          window.localStorage.setItem(STORE, JSON.stringify([...stamps]));
        } catch {
          /* private mode: the marks last until the page is closed */
        }
      }
      host.wake();
    },
  };
};
