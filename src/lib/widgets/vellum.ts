/**
 * Page 07 — a slip of vellum tipped into the page: taped along its left edge,
 * free everywhere else. A pencil note lies on the paper under it and shows
 * through as a blur.
 *
 * Near its free corner the pointer lifts that corner a little. A touch turns
 * the slip back over a crease, so the note can be read; the next touch lays
 * it down again, and the turn after that finds the next note.
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { castShadow, cut, mirror, pathOf, spring, tapper, trace, tracked, turnOver, type Fold } from "./paper";
import { clamp, ink, lerp, rng, smooth, typeFont, type Maker, type Point } from "./runtime";

const { print, count, notes: NOTES } = site.works.vellum;

/** The slip, logical units; it lies a little askew. */
const SW = 196;
const SH = 54;
const ASKEW = -0.014;
/** How far the free corner travels to the crease when the slip is turned back, and the lean of the crease then. */
const REACH = 116;
const LEAN_SHUT = 0.66;
const LEAN_OPEN = 0.087;
/** How much of that a pointer near the corner asks for. */
const LIFT = 0.085;

const SLIP: Point[] = [
  { x: 0, y: 0 },
  { x: SW, y: 0 },
  { x: SW, y: SH },
  { x: 0, y: SH },
];
const PENCIL = "92, 78, 66";

export const vellum: Maker = (host) => {
  let open = false;
  let note = 0;
  /** It has been turned back before: the next turn finds the next note. */
  let read = false;
  let lift = 0;
  /** 0 flat on the page … 1 turned back. */
  const turn = { x: 0, v: 0 };
  let origin: Point = { x: 0, y: 0 };

  const goal = () => (open ? 1 : lift * LIFT);

  function toggle(): void {
    if (!open && read) note = (note + 1) % NOTES.length;
    read = true;
    open = !open;
    if (host.reduced()) {
      turn.x = goal();
      turn.v = 0;
    }
    sound.play(open ? "vellumOpen" : "vellumClose");
    host.wake();
  }
  const tap = tapper(toggle);

  /** Front of the specimen proof card: crop marks, millimeter ruler ticks, 6-step ink density strip, and micro print. */
  function printed(ctx: CanvasRenderingContext2D, alpha: number): void {
    ctx.fillStyle = ink(0.32 * alpha);
    const inset = 5;
    const leg = 4;
    for (const [x, y, sx, sy] of [
      [inset, inset, 1, 1],
      [SW - inset, inset, -1, 1],
      [SW - inset, SH - inset, -1, -1],
      [inset, SH - inset, 1, -1],
    ]) {
      ctx.fillRect(Math.min(x, x + sx * leg), y - 0.2, leg, 0.4);
      ctx.fillRect(x - 0.2, Math.min(y, y + sy * leg), 0.4, leg);
    }

    // Subtle hairline top rule and fine printmaker's millimeter ticks along the upper edge.
    ctx.fillStyle = ink(0.14 * alpha);
    ctx.fillRect(17, 17.5, SW - 30, 0.4);
    for (let x = 20; x <= SW - 16; x += 6) {
      const tall = (x - 20) % 24 === 0 ? 3.2 : 1.7;
      ctx.fillStyle = ink((tall > 2 ? 0.24 : 0.14) * alpha);
      ctx.fillRect(x, 17.5 - tall, 0.35, tall);
    }

    // Top-right micro registration crosshair.
    ctx.strokeStyle = ink(0.26 * alpha);
    ctx.lineWidth = 0.4;
    const rx = SW - 20;
    const ry = 10.5;
    ctx.beginPath();
    ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
    ctx.moveTo(rx - 3.8, ry);
    ctx.lineTo(rx + 3.8, ry);
    ctx.moveTo(rx, ry - 3.8);
    ctx.lineTo(rx, ry + 3.8);
    ctx.stroke();

    // Six-step monochrome ink tonal proof bar (oat -> espresso), right of centre.
    const swX = 114;
    const swY = 26;
    const swS = 7.2;
    const swGap = 3.2;
    const tones = [0.08, 0.18, 0.32, 0.48, 0.66, 0.84];
    for (let i = 0; i < tones.length; i++) {
      const bx = swX + i * (swS + swGap);
      ctx.fillStyle = ink(tones[i] * alpha);
      ctx.fillRect(bx, swY, swS, swS);
      ctx.strokeStyle = ink(0.18 * alpha);
      ctx.lineWidth = 0.35;
      ctx.strokeRect(bx + 0.15, swY + 0.15, swS - 0.3, swS - 0.3);
    }

    // Left specimen label + subtle baseline divider + folio code.
    ctx.font = typeFont(6.2, "bold");
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = ink(0.58 * alpha);
    tracked(ctx, print.toUpperCase(), 17, 31.8, 0.9, "left");

    ctx.font = typeFont(4.8);
    ctx.fillStyle = ink(0.38 * alpha);
    tracked(ctx, "kissa press · proof", 17, SH - 10, 0.55, "left");

    // Tiny dotted peel hint near the lower-right corner.
    ctx.save();
    ctx.strokeStyle = ink(0.2 * alpha);
    ctx.lineWidth = 0.45;
    ctx.setLineDash([1.6, 1.8]);
    ctx.beginPath();
    ctx.moveTo(SW - 16, SH - 5.5);
    ctx.lineTo(SW - 5.5, SH - 16);
    ctx.stroke();
    ctx.restore();
  }

  /** What is written on the page under the slip. */
  function written(ctx: CanvasRenderingContext2D): void {
    const text = NOTES[note];
    const r = rng(4107 + note * 131);
    // Two small registration crosses, as on a proof.
    ctx.strokeStyle = `rgba(${PENCIL}, 0.5)`;
    ctx.lineWidth = 0.4;
    for (const [x, y] of [
      [96, 11.5],
      [SW - 10.5, SH - 11.5],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, 2.3, 0, Math.PI * 2);
      ctx.moveTo(x - 3.9, y);
      ctx.lineTo(x + 3.9, y);
      ctx.moveTo(x, y - 3.9);
      ctx.lineTo(x, y + 3.9);
      ctx.stroke();
    }
    // The note, set letter by letter with a hand's small unevenness.
    const left = 93;
    const room = SW - 9 - left;
    let size = 6.6;
    ctx.font = typeFont(size);
    const wide = ctx.measureText(text).width;
    if (wide > room) {
      size *= room / wide;
      ctx.font = typeFont(size);
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    let x = left;
    for (const ch of text) {
      const adv = ctx.measureText(ch).width;
      ctx.save();
      ctx.translate(x, 29.5 + (r() - 0.5) * 0.5);
      ctx.rotate((r() - 0.5) * 0.045);
      ctx.fillStyle = `rgba(${PENCIL}, ${0.7 + r() * 0.16})`;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
      x += adv;
    }
    // A pencil line under it, pressed harder at the start.
    const rule = ctx.createLinearGradient(left, 0, left + 42, 0);
    rule.addColorStop(0, `rgba(${PENCIL}, 0.5)`);
    rule.addColorStop(1, `rgba(${PENCIL}, 0.12)`);
    ctx.strokeStyle = rule;
    ctx.lineWidth = 0.45;
    ctx.beginPath();
    ctx.moveTo(left, 34.6);
    ctx.quadraticCurveTo(left + 20, 35.3, left + 42, 34.4);
    ctx.stroke();
    ctx.font = typeFont(4.6);
    ctx.fillStyle = `rgba(${PENCIL}, 0.52)`;
    tracked(ctx, count.replace("{n}", String(note + 1)).replace("{of}", String(NOTES.length)), left, 43.4, 0.35, "left");
  }

  function tape(ctx: CanvasRenderingContext2D, px: number): void {
    const tw = 11.5;
    const th = 37;
    ctx.save();
    ctx.translate(0.4, SH / 2 - 0.5);
    ctx.rotate(0.03);
    const p = new Path2D();
    p.moveTo(-tw / 2, -th / 2);
    for (let i = 1; i <= 5; i++) p.lineTo(-tw / 2 + (tw * i) / 5, -th / 2 - (i % 2 ? 1.3 : 0));
    p.lineTo(tw / 2, th / 2);
    for (let i = 1; i <= 5; i++) p.lineTo(tw / 2 - (tw * i) / 5, th / 2 + (i % 2 ? 1.3 : 0));
    p.closePath();
    castShadow(ctx, p, "rgba(60, 38, 14, 0.2)", 2.4 * px, 0.4 * px, 0.8 * px);
    ctx.fillStyle = "rgba(224, 204, 178, 0.8)";
    ctx.fill(p);
    ctx.fillStyle = "rgba(255, 247, 234, 0.3)";
    for (let y = -th / 2 + 2.6; y < th / 2 - 2; y += 4.6) ctx.fillRect(-tw / 2, y, tw, 1.5);
    ctx.restore();
  }

  return {
    resize({ w, h }) {
      // The slip with its tape stands in the middle of the band it was given.
      origin = { x: (w - SW) / 2 + 3, y: (h - SH) / 2 + 2 };
    },
    frame({ ctx, px }, _t, dt) {
      let moving = false;
      if (host.reduced()) {
        turn.x = goal();
        turn.v = 0;
      } else {
        moving = spring(turn, goal(), dt, 74, 13.5);
      }
      const k = clamp(turn.x, 0, 1.08);
      const lean = lerp(LEAN_SHUT, LEAN_OPEN, smooth(0.04, 0.5, k));
      const n = { x: Math.cos(lean), y: Math.sin(lean) };
      const reach = REACH * k;
      const fold: Fold = { at: { x: SW - n.x * reach, y: SH - n.y * reach }, n };
      const down = cut(SLIP, fold, -1);
      const over = cut(SLIP, fold, 1);

      ctx.save();
      ctx.translate(origin.x, origin.y);
      ctx.rotate(ASKEW);

      written(ctx);

      if (down.length > 2) {
        const body = pathOf(down);
        castShadow(ctx, body, "rgba(60, 38, 14, 0.22)", 4.5 * px, 0.8 * px, 1.4 * px);
        // Opaque warm cotton specimen paper so the note underneath stays hidden until peeled back.
        ctx.fillStyle = "rgb(248, 243, 234)";
        ctx.fill(body);
        ctx.strokeStyle = ink(0.13);
        ctx.lineWidth = 0.5;
        ctx.stroke(body);
        ctx.save();
        ctx.clip(body);
        printed(ctx, 1);
        ctx.restore();
      }

      tape(ctx, px);

      if (reach > 0.25 && over.length > 2) {
        // The part turned back lies face down on the rest, lifted along the crease.
        const back = over.map((p) => mirror(p, fold));
        const flap = pathOf(back);
        const high = smooth(0, 0.3, k);
        castShadow(ctx, flap, "rgba(84, 50, 18, 0.34)", (3 + 6 * high) * px, (1.2 + 2.4 * high) * px, (1.8 + 3.2 * high) * px);
        ctx.fillStyle = "rgb(249, 245, 237)";
        ctx.fill(flap);
        ctx.save();
        ctx.clip(flap);
        // A faint ghost of the slip's own front print shows on the reverse side.
        ctx.save();
        turnOver(ctx, fold);
        printed(ctx, 0.22);
        ctx.restore();
        // The sheet rolls over the crease: lit along it, shaded just behind.
        const far = { x: fold.at.x - n.x * 15, y: fold.at.y - n.y * 15 };
        const roll = ctx.createLinearGradient(fold.at.x, fold.at.y, far.x, far.y);
        roll.addColorStop(0, "rgba(255, 253, 248, 0.85)");
        roll.addColorStop(0.16, "rgba(132, 100, 70, 0.17)");
        roll.addColorStop(1, "rgba(132, 100, 70, 0)");
        ctx.fillStyle = roll;
        ctx.fillRect(-SW, -SH * 2, SW * 3, SH * 5);
        ctx.restore();
        trace(ctx, back);
        ctx.strokeStyle = ink(0.13);
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
      ctx.restore();
      return moving ? 0 : null;
    },
    pointer(kind, p) {
      tap(kind, p);
      // Near the free end, most of all at its lower corner, the slip stirs.
      let want = 0;
      if (kind !== "leave" && !open && !host.reduced()) {
        const x = p.x - origin.x;
        const y = p.y - origin.y;
        const dx = Math.max(0, SW - 4 - x, x - SW - 14);
        const dy = Math.max(0, -6 - y, y - SH - 12);
        want = (1 - smooth(4, 58, Math.hypot(dx, dy))) * lerp(0.55, 1, smooth(-4, SH, y));
      }
      if (want !== lift) {
        lift = want;
        host.wake();
      }
    },
    rest() {
      const at = open ? 1 : 0;
      if (turn.x === at && turn.v === 0 && lift === 0) return false;
      lift = 0;
      turn.x = at;
      turn.v = 0;
      return true;
    },
  };
};
