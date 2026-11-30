/**
 * Page 06 · Steam — a small shooting game printed on the page in one ink.
 * Left alone it plays itself; when the pointer comes over the frame (or a
 * finger touches it) the reader has the nib at the foot of the page, which
 * follows the pointer and flicks drops of ink at the creatures above.
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { clamp, ink, rng, typeFont, type Maker } from "./runtime";

const PX = 1.7; // one printed pixel, logical units
const COLS = 8;
const ROWS = 4;
const GAP_X = 30;
const GAP_Y = 21;

/** Three creatures of the house, two poses each, 9 × 7. */
const CREATURES: string[][][] = [
  [
    ["..#####..", ".#######.", "##.###.##", "#########", ".##.#.##.", ".#.....#.", "#.......#"],
    ["..#####..", ".#######.", "##.###.##", "#########", ".##.#.##.", "..#...#..", ".#.....#."],
  ],
  [
    ["#..###..#", ".#######.", "###.#.###", "#########", ".#.###.#.", "#..#.#..#", ".#.....#."],
    ["...###...", "#########", "###.#.###", "#########", ".#.###.#.", ".#.#.#.#.", "#.......#"],
  ],
  [
    ["...###...", "..#####..", ".##.#.##.", ".#######.", ".#######.", ".#.#.#.#.", "#.#.#.#.#"],
    ["...###...", "..#####..", ".##.#.##.", ".#######.", ".#######.", "#.#.#.#.#", ".#.#.#.#."],
  ],
];
const NIB = ["....#....", "....#....", "...###...", "..#####..", ".###.###.", "###...###"];
const SPRITE_W = 9 * PX;

type Shot = { x: number; y: number };
type Blot = { x: number; y: number; at: number; seed: number };

export const invaders: Maker = (host) => {
  const r = rng(404);
  let field = { w: 352, h: 286 };
  let alive: boolean[] = [];
  let ox = 0;
  let oy = 0;
  let dir = 1;
  let nib = 176;
  let aim = 176;
  let shots: Shot[] = [];
  let drops: Shot[] = [];
  let blots: Blot[] = [];
  let score = 0;
  let wave = 1;
  let playing = false;
  let inside = false;
  let lastTouch = -100;
  let trigger = false;
  let cooled = 0;
  let stunned = -100;
  let cleared = -1;

  const left = () => (field.w - ((COLS - 1) * GAP_X + SPRITE_W)) / 2;
  const cell = (i: number) => ({
    x: left() + ox + (i % COLS) * GAP_X,
    y: 34 + oy + Math.floor(i / COLS) * GAP_Y,
  });
  const floor = () => field.h - 14;
  const nibY = () => floor() - 6 * PX - 3;

  function muster(): void {
    alive = new Array<boolean>(COLS * ROWS).fill(true);
    ox = 0;
    oy = 0;
    dir = 1;
    drops = [];
    cleared = -1;
  }
  muster();

  function sprite(ctx: CanvasRenderingContext2D, rows: string[], x: number, y: number): void {
    for (let j = 0; j < rows.length; j++) {
      for (let i = 0; i < rows[j].length; i++) {
        if (rows[j][i] === "#") ctx.rect(x + i * PX, y + j * PX, PX - 0.18, PX - 0.18);
      }
    }
  }

  function step(t: number, dt: number, silent = false): void {
    const left0 = alive.filter(Boolean).length;
    if (left0 === 0) {
      if (cleared < 0) cleared = t;
      if (t - cleared > 1.1) {
        wave++;
        muster();
      }
    } else {
      // Fewer creatures march faster.
      const speed = (15 + (COLS * ROWS - left0) * 0.9 + wave * 1.5) * dir;
      ox += speed * dt;
      let lo = COLS;
      let hi = -1;
      let low = 0;
      alive.forEach((a, i) => {
        if (!a) return;
        lo = Math.min(lo, i % COLS);
        hi = Math.max(hi, i % COLS);
        low = Math.max(low, Math.floor(i / COLS));
      });
      const minX = left() + ox + lo * GAP_X;
      const maxX = left() + ox + hi * GAP_X + SPRITE_W;
      if ((dir > 0 && maxX > field.w - 4) || (dir < 0 && minX < 4)) {
        dir = -dir;
        oy += 7;
      }
      if (34 + oy + low * GAP_Y + 7 * PX > nibY() - 6) muster();
      if (r() < dt * (0.35 + wave * 0.05)) {
        const pool = alive.map((a, i) => (a ? i : -1)).filter((i) => i >= 0);
        const c = cell(pool[Math.floor(r() * pool.length)]);
        drops.push({ x: c.x + SPRITE_W / 2, y: c.y + 7 * PX });
      }
    }

    // The nib: under the reader's pointer, or under its own judgement.
    if (!playing) {
      let best = -1;
      let bestScore = 1e9;
      alive.forEach((a, i) => {
        if (!a) return;
        const c = cell(i);
        const cost = Math.abs(c.x + SPRITE_W / 2 - nib) - Math.floor(i / COLS) * 14;
        if (cost < bestScore) {
          bestScore = cost;
          best = i;
        }
      });
      if (best >= 0) aim = cell(best).x + SPRITE_W / 2 + dir * 9;
      // It steps out from under a falling drop.
      for (const d of drops) if (Math.abs(d.x - nib) < 10 && d.y > nibY() - 70) aim = nib + (d.x > nib ? -26 : 26);
      nib += clamp(aim - nib, -120 * dt, 120 * dt);
      trigger = best >= 0 && Math.abs(aim - nib) < 5;
    } else {
      nib += (aim - nib) * Math.min(1, dt * 18);
    }
    nib = clamp(nib, SPRITE_W / 2 + 2, field.w - SPRITE_W / 2 - 2);

    cooled -= dt;
    const wants = playing ? true : trigger;
    if (wants && cooled <= 0 && shots.length < 3 && t - stunned > 0.5 && left0 > 0) {
      shots.push({ x: nib, y: nibY() - 2 });
      cooled = playing ? 0.34 : 0.52;
    }
    trigger = false;

    for (const s of shots) s.y -= 250 * dt;
    for (const d of drops) d.y += (62 + wave * 4) * dt;
    shots = shots.filter((s) => {
      if (s.y < 22) return false;
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i]) continue;
        const c = cell(i);
        if (s.x > c.x - 1 && s.x < c.x + SPRITE_W + 1 && s.y > c.y && s.y < c.y + 7 * PX) {
          alive[i] = false;
          blots.push({ x: c.x + SPRITE_W / 2, y: c.y + 3.5 * PX, at: t, seed: i * 13 + wave });
          score += (ROWS - Math.floor(i / COLS)) * 10;
          if (!silent && host.audible()) sound.play("pop");
          return false;
        }
      }
      return true;
    });
    drops = drops.filter((d) => {
      if (d.y > floor()) return false;
      if (Math.abs(d.x - nib) < SPRITE_W / 2 && d.y > nibY() && t - stunned > 1) {
        stunned = t;
        blots.push({ x: nib, y: nibY() + 4, at: t, seed: 7 });
        return false;
      }
      return true;
    });
    blots = blots.filter((b) => t - b.at < 0.45);
  }

  let prewarmed = false;
  let warmOffset = 0;

  return {
    resize(d) {
      field = { w: d.w, h: d.h };
      nib = clamp(nib, 10, d.w - 10);
      // Pre-step ~2.2 s silently once so even a direct jump from the index never
      // reveals a frozen initial grid before motion catches up.
      if (!prewarmed && !host.reduced()) {
        prewarmed = true;
        const stepDt = 1 / 30;
        for (let i = 0; i < 66; i++) {
          warmOffset += stepDt;
          step(warmOffset, stepDt, true);
        }
      }
    },
    frame({ ctx, w, h }, t0, dt) {
      const t = t0 + warmOffset;
      const still = host.reduced();
      // The reader keeps the nib while the mouse is over the frame, and for a
      // moment after a finger has left it.
      playing = inside || t - lastTouch < 2.4;
      const runs = !still || playing;
      if (runs && dt > 0) step(t, dt);

      ctx.textBaseline = "alphabetic";
      ctx.font = typeFont(8.5, "bold");
      ctx.fillStyle = ink(0.62);
      ctx.textAlign = "left";
      ctx.fillText(`${site.steam.score} ${String(score % 10000).padStart(4, "0")}`, 0, 10);
      ctx.textAlign = "center";
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.46);
      ctx.fillText(`${site.steam.wave} ${String(wave).padStart(2, "0")}`, w / 2, 10);
      ctx.textAlign = "right";
      ctx.font = typeFont(8.5, "bold");
      ctx.fillStyle = ink(playing ? 0.82 : 0.5);
      ctx.fillText(playing ? site.steam.playing : site.steam.auto, w, 10);
      ctx.fillStyle = ink(0.16);
      ctx.fillRect(0, 17, w, 0.5);
      // The foot of the field, a dotted rule.
      ctx.fillStyle = ink(0.3);
      for (let x = 0; x < w; x += 4) ctx.fillRect(x, floor(), 1.4, 0.6);

      const pose = Math.floor(t * 1.8) % 2;
      for (let row = 0; row < ROWS; row++) {
        ctx.beginPath();
        for (let col = 0; col < COLS; col++) {
          const i = row * COLS + col;
          if (!alive[i]) continue;
          const c = cell(i);
          sprite(ctx, CREATURES[row === 0 ? 2 : row < 3 ? 1 : 0][(pose + col) % 2], c.x, c.y);
        }
        ctx.fillStyle = ink(0.88 - row * 0.1);
        ctx.fill();
      }

      const dazed = t - stunned < 0.9;
      if (!dazed || Math.floor(t * 14) % 2 === 0) {
        ctx.beginPath();
        sprite(ctx, NIB, nib - SPRITE_W / 2, nibY());
        ctx.fillStyle = ink(0.92);
        ctx.fill();
      }

      ctx.fillStyle = ink(0.92);
      ctx.beginPath();
      for (const s of shots) {
        ctx.moveTo(s.x + 1.5, s.y);
        ctx.arc(s.x, s.y, 1.5, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.fillStyle = ink(0.6);
      ctx.beginPath();
      for (const d of drops) {
        ctx.moveTo(d.x, d.y - 3.4);
        ctx.quadraticCurveTo(d.x + 2, d.y + 0.6, d.x, d.y + 1.6);
        ctx.quadraticCurveTo(d.x - 2, d.y + 0.6, d.x, d.y - 3.4);
      }
      ctx.fill();

      // A hit leaves a splash of ink that the paper drinks.
      for (const b of blots) {
        const k = (t - b.at) / 0.45;
        const br = rng(b.seed);
        ctx.fillStyle = ink(0.7 * (1 - k));
        ctx.beginPath();
        for (let n = 0; n < 9; n++) {
          const ang = br() * Math.PI * 2;
          const dist = (3 + br() * 10) * (0.3 + 0.7 * k);
          const rad = (0.5 + br() * 1.5) * (1 - 0.5 * k);
          const x = b.x + Math.cos(ang) * dist;
          const y = b.y + Math.sin(ang) * dist;
          ctx.moveTo(x + rad, y);
          ctx.arc(x, y, rad, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      if (alive.every((a) => !a)) {
        ctx.font = typeFont(9.5);
        ctx.fillStyle = ink(0.6);
        ctx.textAlign = "center";
        ctx.fillText(site.steam.cleared, w / 2, h * 0.36);
      }
      return runs ? 0 : null;
    },
    pointer(kind, p, e) {
      if (kind === "leave") {
        inside = false;
        host.wake();
        return;
      }
      if (e.pointerType === "mouse") inside = true;
      else lastTouch = host.now() + warmOffset;
      playing = true;
      aim = p.x;
      if (kind === "down") cooled = Math.min(cooled, 0.05);
      host.wake();
    },
  };
};
