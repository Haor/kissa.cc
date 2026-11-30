/**
 * Page 08 — a two-sided kraft equipment tag on a cotton string, taped to the
 * upper corner of the page. Kraft, brass, cream and espresso ink only.
 *
 * It hangs still. A pointer that brushes across it sets it swinging about
 * the knot, and its shadow on the page swings with it. A touch spins the
 * card around its string to show its reverse care label ("KISSA · HANDLE WITH
 * CARE · KEEP DRY"), and the side left facing up is kept in localStorage.
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { castShadow, spring, tapper, tracked } from "./paper";
import { clamp, rng, typeFont, type Maker, type Point } from "./runtime";

const { head, line, code, backHead, backLine, backFoot } = site.gear.tag;
const STORE = "kissa:gear-tag";

/** The card, logical units, measured from the centre of its eyelet. */
const HALF = 29;
const TOP = -7.5;
const FOOT = 62;
const SHOULDER = 10;
/** From the knot under the tape down to the eyelet. */
const CORD = 16.5;
/** The front label frame. */
const BOX = { x: -18, y: 36.6, w: 36, h: 19 };

const PRINT = "58, 42, 30";
/** Swing: pull of gravity, loss, and how far and how fast the card may go (radians). */
const PULL = 44;
const LOSS = 2;
const WIDE = 0.17;
const FAST = 1.15;

type Kept = { back: boolean };

function load(): Kept {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORE) ?? "null") as Partial<Kept> | null;
    if (raw && typeof raw.back === "boolean") return { back: raw.back };
  } catch {
    /* no storage, or not ours */
  }
  return { back: false };
}

function cardPath(): Path2D {
  const p = new Path2D();
  const r = 2.6;
  p.moveTo(-HALF + SHOULDER, TOP);
  p.lineTo(HALF - SHOULDER, TOP);
  p.lineTo(HALF, TOP + SHOULDER);
  p.lineTo(HALF, FOOT - r);
  p.quadraticCurveTo(HALF, FOOT, HALF - r, FOOT);
  p.lineTo(-HALF + r, FOOT);
  p.quadraticCurveTo(-HALF, FOOT, -HALF, FOOT - r);
  p.lineTo(-HALF, TOP + SHOULDER);
  p.closePath();
  return p;
}

/** Tiny monochrome equipment-care symbols drawn on the reverse of the tag (umbrella + aperture ring). */
function careIcons(ctx: CanvasRenderingContext2D, y: number): void {
  ctx.save();
  ctx.strokeStyle = `rgba(${PRINT}, 0.62)`;
  ctx.fillStyle = `rgba(${PRINT}, 0.62)`;
  ctx.lineWidth = 0.65;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Left: small keep-dry umbrella icon.
  ctx.save();
  ctx.translate(-9.5, y);
  ctx.beginPath();
  ctx.arc(0, 0.5, 4.6, Math.PI, 0);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -4.4);
  ctx.lineTo(0, 4.5);
  ctx.arc(-1.1, 4.5, 1.1, 0, Math.PI);
  ctx.stroke();
  ctx.restore();

  // Right: small precision optical/gear aperture ring icon.
  ctx.save();
  ctx.translate(9.5, y);
  ctx.beginPath();
  ctx.arc(0, 0.5, 4.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0.5, 1.8, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + 0.3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 1.9, 0.5 + Math.sin(a) * 1.9);
    ctx.lineTo(Math.cos(a + 0.45) * 4.3, 0.5 + Math.sin(a + 0.45) * 4.3);
    ctx.stroke();
  }
  ctx.restore();

  ctx.restore();
}

export const tag: Maker = (host) => {
  const kept = load();
  const card = cardPath();
  /** Angle of the cord from straight down, and its speed. */
  let swing = 0;
  let speed = 0;
  /** 0 front face (GEAR / DAILY KIT) .. 1 back face (KISSA / HANDLE WITH CARE). */
  const flip = { x: kept.back ? 1 : 0, v: 0 };
  let knot: Point = { x: 68, y: 15.5 };
  let last: { p: Point; t: number } | null = null;
  let overCard = false;

  const moving = () => Math.abs(swing) > 0.003 || Math.abs(speed) > 0.02;
  const flipping = () => Math.abs(flip.x - (kept.back ? 1 : 0)) > 0.002 || Math.abs(flip.v) > 0.01;

  function keep(): void {
    try {
      window.localStorage.setItem(STORE, JSON.stringify(kept));
    } catch {
      /* private mode */
    }
  }

  /** Where a point of the canvas lies on the card as it hangs now. */
  function onCard(p: Point): Point {
    const x = p.x - knot.x;
    const y = p.y - knot.y;
    const c = Math.cos(-swing);
    const s = Math.sin(-swing);
    return { x: x * c - y * s, y: x * s + y * c - CORD };
  }
  const hit = (q: Point) => Math.abs(q.x) <= HALF + 2 && q.y >= TOP - 2 && q.y <= FOOT + 2;

  function press(p: Point): void {
    const q = onCard(p);
    if (!hit(q)) return;
    kept.back = !kept.back;
    keep();
    if (host.reduced()) {
      flip.x = kept.back ? 1 : 0;
      flip.v = 0;
    } else {
      // A finger spinning the tag gives it a gentle nudge on the cord too.
      speed = clamp(speed + (q.x >= 0 ? -1 : 1) * 0.42, -FAST, FAST);
    }
    sound.play("petal");
    host.wake();
  }
  const tap = tapper(press);

  return {
    resize({ w }) {
      knot = { x: w / 2, y: 15.5 };
    },
    frame({ ctx, px }, _t, dt) {
      let flipBusy = false;
      if (host.reduced()) {
        swing = 0;
        speed = 0;
        flip.x = kept.back ? 1 : 0;
        flip.v = 0;
      } else {
        if (dt > 0 && moving()) {
          const steps = Math.max(1, Math.ceil(dt / 0.008));
          const h = dt / steps;
          for (let i = 0; i < steps; i++) {
            const over = Math.max(0, Math.abs(swing) - WIDE) * Math.sign(swing);
            speed += (-PULL * Math.sin(swing) - LOSS * speed - 900 * over) * h;
            swing += speed * h;
          }
          if (!moving()) {
            swing = 0;
            speed = 0;
          }
        }
        flipBusy = spring(flip, kept.back ? 1 : 0, dt, 96, 15.5);
      }

      const flex = clamp(swing * 0.3 - speed * 0.035, -0.12, 0.12);
      const phi = clamp(flip.x, -0.05, 1.05) * Math.PI;
      const cosPhi = Math.cos(phi);
      const scaleX = Math.max(0.04, Math.abs(cosPhi));
      const showBack = cosPhi < 0;
      const turning = Math.sin(clamp(flip.x, 0, 1) * Math.PI);

      ctx.save();
      ctx.translate(knot.x, knot.y);
      ctx.rotate(swing);

      ctx.save();
      ctx.translate(0, CORD);
      ctx.rotate(flex);
      ctx.scale(scaleX, 1);

      // Its shadow on the page: softens and pulls slightly off the paper while swinging or turning.
      const lean = swing + flex;
      const high = Math.min(1, Math.abs(lean) * 4 + Math.abs(speed) * 0.25 + turning * 0.55);
      castShadow(
        ctx,
        card,
        "rgba(84, 50, 18, 0.3)",
        (3.2 + 5 * high) * px,
        (1.1 - lean * 16 + turning * 2.2) * px,
        (2.2 + 3.2 * high) * px,
      );

      // Kraft card front; slightly lighter unbleached cream-kraft reverse so both sides read distinctly.
      const kraft = ctx.createLinearGradient(0, TOP, 0, FOOT);
      if (showBack) {
        kraft.addColorStop(0, "rgb(230, 215, 190)");
        kraft.addColorStop(1, "rgb(220, 202, 174)");
      } else {
        kraft.addColorStop(0, "rgb(216, 191, 154)");
        kraft.addColorStop(1, "rgb(205, 178, 140)");
      }
      ctx.fillStyle = kraft;
      ctx.fill(card);
      ctx.save();
      ctx.clip(card);
      const r = rng(showBack ? 8099 : 8081);
      for (let i = 0; i < 70; i++) {
        const x = (r() - 0.5) * HALF * 2;
        const y = TOP + r() * (FOOT - TOP);
        const a = r() * Math.PI;
        const len = 0.8 + r() * 2.4;
        ctx.strokeStyle = r() > 0.45 ? `rgba(128, 96, 62, ${0.09 + r() * 0.13})` : `rgba(246, 232, 208, ${0.18 + r() * 0.2})`;
        ctx.lineWidth = 0.22 + r() * 0.2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        ctx.stroke();
      }
      // Subtle edge-turn shading as the card faces away from the window mid-spin.
      if (turning > 0.02) {
        ctx.fillStyle = `rgba(92, 64, 34, ${(0.14 * turning).toFixed(3)})`;
        ctx.fillRect(-HALF, TOP, HALF * 2, FOOT - TOP);
      }
      ctx.restore();
      ctx.strokeStyle = "rgba(122, 90, 54, 0.5)";
      ctx.lineWidth = 0.5;
      ctx.stroke(card);

      // Printed lettering for either face.
      ctx.textBaseline = "alphabetic";
      if (!showBack) {
        ctx.fillStyle = `rgba(${PRINT}, 0.88)`;
        ctx.font = typeFont(9.6, "bold");
        tracked(ctx, head, 0, 19.2, 1.9);
        ctx.fillStyle = `rgba(${PRINT}, 0.42)`;
        ctx.fillRect(-19, 22.9, 38, 0.45);
        ctx.fillStyle = `rgba(${PRINT}, 0.72)`;
        ctx.font = typeFont(4.9);
        tracked(ctx, line, 0, 30.6, 0.95);
        ctx.strokeStyle = `rgba(${PRINT}, 0.48)`;
        ctx.lineWidth = 0.45;
        ctx.strokeRect(BOX.x, BOX.y, BOX.w, BOX.h);
        ctx.fillStyle = `rgba(${PRINT}, 0.82)`;
        ctx.font = typeFont(7.2);
        tracked(ctx, code, 0, BOX.y + 12.2, 0.85);
      } else {
        ctx.fillStyle = `rgba(${PRINT}, 0.84)`;
        ctx.font = typeFont(8.4, "bold");
        tracked(ctx, backHead, 0, 18.6, 1.8);
        ctx.fillStyle = `rgba(${PRINT}, 0.36)`;
        ctx.fillRect(-19, 22.2, 38, 0.45);
        careIcons(ctx, 32.5);
        ctx.fillStyle = `rgba(${PRINT}, 0.68)`;
        ctx.font = typeFont(3.95);
        tracked(ctx, backLine, 0, 46.8, 0.42);
        ctx.fillStyle = `rgba(${PRINT}, 0.52)`;
        ctx.font = typeFont(3.95);
        tracked(ctx, backFoot, 0, 54.4, 0.55);
      }

      // The eyelet: a paper ring to strengthen the hole, and a brass one pressed into it.
      ctx.beginPath();
      ctx.arc(0, 0, 6.1, 0, Math.PI * 2);
      ctx.fillStyle = "rgb(234, 218, 190)";
      ctx.fill();
      ctx.strokeStyle = "rgba(122, 90, 54, 0.38)";
      ctx.lineWidth = 0.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 1.75, 0, Math.PI * 2);
      ctx.fillStyle = "rgb(120, 96, 72)";
      ctx.fill();
      const brass = ctx.createLinearGradient(-3, -3, 3, 3);
      brass.addColorStop(0, "rgb(232, 204, 148)");
      brass.addColorStop(0.5, "rgb(188, 148, 86)");
      brass.addColorStop(1, "rgb(142, 104, 56)");
      ctx.beginPath();
      ctx.arc(0, 0, 2.7, 0, Math.PI * 2);
      ctx.strokeStyle = brass;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(96, 66, 30, 0.5)";
      ctx.lineWidth = 0.3;
      ctx.stroke();
      ctx.restore();

      // The string: a loop through the eyelet, twisted into one cord above its knot.
      const strand = (width: number, style: string) => {
        ctx.lineWidth = width;
        ctx.strokeStyle = style;
        ctx.beginPath();
        ctx.moveTo(-1.2, CORD + 0.5);
        ctx.bezierCurveTo(-2.6, CORD - 4, -1.6, CORD - 8, 0, CORD - 10.4);
        ctx.bezierCurveTo(1.6, CORD - 8, 2.6, CORD - 4, 1.2, CORD + 0.5);
        ctx.moveTo(0, CORD - 10.4);
        ctx.lineTo(0, -3.5);
        ctx.stroke();
      };
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      strand(1.9, "rgba(126, 98, 68, 0.72)");
      strand(1.25, "rgb(238, 226, 204)");
      ctx.strokeStyle = "rgba(150, 120, 88, 0.62)";
      ctx.lineWidth = 0.3;
      for (let y = -3; y < CORD - 11.4; y += 1.3) {
        ctx.beginPath();
        ctx.moveTo(-0.6, y + 0.55);
        ctx.lineTo(0.6, y - 0.35);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, CORD - 10.4, 1.45, 0, Math.PI * 2);
      ctx.fillStyle = "rgb(230, 216, 192)";
      ctx.fill();
      ctx.strokeStyle = "rgba(126, 98, 68, 0.78)";
      ctx.lineWidth = 0.35;
      ctx.stroke();
      ctx.restore();

      // A tab of paper tape holds the end of the string to the page.
      ctx.save();
      ctx.translate(knot.x + 0.6, knot.y - 2.4);
      ctx.rotate(-0.14);
      const tab = new Path2D();
      const tw = 17;
      const th = 6.6;
      tab.moveTo(-tw / 2, -th / 2);
      tab.lineTo(tw / 2, -th / 2);
      for (let i = 1; i <= 4; i++) tab.lineTo(tw / 2 + (i % 2 ? 1.1 : 0), -th / 2 + (th * i) / 4);
      tab.lineTo(-tw / 2, th / 2);
      for (let i = 1; i <= 4; i++) tab.lineTo(-tw / 2 - (i % 2 ? 1.1 : 0), th / 2 - (th * i) / 4);
      tab.closePath();
      castShadow(ctx, tab, "rgba(60, 38, 14, 0.2)", 2.2 * px, 0.4 * px, 0.7 * px);
      ctx.fillStyle = "rgba(224, 204, 178, 0.82)";
      ctx.fill(tab);
      ctx.fillStyle = "rgba(255, 247, 234, 0.3)";
      for (let x = -tw / 2 + 2; x < tw / 2 - 1.5; x += 4.4) ctx.fillRect(x, -th / 2, 1.4, th);
      ctx.restore();

      return moving() || flipBusy || flipping() ? 0 : null;
    },
    pointer(kind, p, e) {
      tap(kind, p);
      const onNow = kind !== "leave" && hit(onCard(p));
      if (onNow !== overCard) {
        overCard = onNow;
        host.canvas.style.cursor = overCard ? "pointer" : "";
      }
      if (kind === "leave" || kind === "enter") {
        last = kind === "enter" ? { p, t: e.timeStamp } : null;
        return;
      }
      if (kind !== "move") return;
      const before = last;
      last = { p, t: e.timeStamp };
      if (!before || host.reduced()) return;
      let q: Point | null = null;
      for (let i = 4; i >= 0 && !q; i--) {
        const k = i / 4;
        const on = onCard({ x: before.p.x + (p.x - before.p.x) * k, y: before.p.y + (p.y - before.p.y) * k });
        if (hit(on)) q = on;
      }
      if (!q) return;
      const ms = Math.max(4, e.timeStamp - before.t);
      const push = clamp((p.x - before.p.x) / ms, -1.4, 1.4) * 0.5 * clamp((q.y + 14) / 70, 0.25, 1);
      if (Math.abs(push) < 0.012) return;
      speed = clamp(speed - push, -FAST, FAST);
      if (Math.abs(push) > 0.16) sound.play("petal");
      host.wake();
    },
    rest() {
      if (overCard) {
        overCard = false;
        host.canvas.style.cursor = "";
      }
      const target = kept.back ? 1 : 0;
      if (!moving() && flip.x === target && flip.v === 0) return false;
      swing = 0;
      speed = 0;
      flip.x = target;
      flip.v = 0;
      return true;
    },
  };
};
