/**
 * Page 02 · X — a strip of telegraph tape. Short thoughts are typed onto it
 * one at a time while the paper feeds slowly upward past a time rule.
 * Hovering holds the paper still; a click types the next thought at once.
 *
 * Each visible line is rasterised once onto a pixel-aligned offscreen row
 * sprite and composited with subpixel bilinear filtering (`drawImage`) as the
 * tape glides upward, eliminating the glyph hinting shimmer / baseline jitter
 * that browsers exhibit when calling `fillText` at slow fractional Y positions.
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { clamp, ink, smooth, typeFont, type Maker } from "./runtime";

const FEED = site.x.feed;
const LINE = 24; // feed per thought, logical units
const EVERY = 3.4; // seconds between two thoughts
const CPS = 30; // typed characters per second
const RULE_X = 47;
const TEXT_X = 60;
const SPLIT_X = TEXT_X - 4; // logical X dividing timestamp+dot (left) from ink text (right)
const ROW_ABOVE = 14; // logical units above alphabetic baseline inside each row sprite
const ROW_BELOW = 6; // logical units below alphabetic baseline inside each row sprite
const ROW_H = ROW_ABOVE + ROW_BELOW;

type RowSprite = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  shown: number;
  wPx: number;
  hPx: number;
  px: number;
  textW: number;
};

export const telegraph: Maker = (host) => {
  // The feed position, in lines: thought i sits on the typing line when feed = i.
  let feed = 4.72;
  let boost = 0;
  let hovered = false;
  /** When each thought reached the typing line (clock seconds). */
  const born = new Map<number, number>();
  /** Per-line pre-rasterised sprites so glyphs never re-hint while scrolling. */
  const rows = new Map<number, RowSprite>();
  let lastTyped = -1;
  let seeded = false;
  let disposed = false;

  if (typeof document !== "undefined" && document.fonts) {
    void document.fonts.ready.then(() => {
      if (disposed) return;
      rows.clear();
      host.wake();
    });
  }

  const thought = (i: number) => FEED[((i % FEED.length) + FEED.length) % FEED.length];

  function next(): void {
    if (host.reduced()) {
      feed = Math.floor(feed + 1e-6) + 1;
    } else {
      boost = Math.floor(feed) + 1 - feed;
    }
    host.wake();
  }

  /** Feed the paper on by dt. */
  function advance(dt: number): void {
    if (host.reduced()) return;
    if (boost > 0) {
      const step = Math.min(boost, dt * 7);
      feed += step;
      boost -= step;
    } else if (!hovered) {
      feed += dt / EVERY;
    }
  }

  /** Obtain or update the fixed-grid bitmap sprite for thought index `i`. */
  function getRow(i: number, shown: number, w: number, px: number): RowSprite | null {
    const wPx = Math.max(2, Math.ceil(w * px));
    const hPx = Math.max(2, Math.ceil(ROW_H * px));
    let row = rows.get(i);
    if (row && row.shown === shown && row.wPx === wPx && row.hPx === hPx && Math.abs(row.px - px) < 1e-3) {
      return row;
    }
    if (!row) {
      const canvas = document.createElement("canvas");
      const rctx = canvas.getContext("2d");
      if (!rctx) return null;
      row = { canvas, ctx: rctx, shown: -1, wPx: 0, hPx: 0, px: 0, textW: 0 };
      rows.set(i, row);
    }
    if (row.canvas.width !== wPx || row.canvas.height !== hPx) {
      row.canvas.width = wPx;
      row.canvas.height = hPx;
    }
    const rctx = row.ctx;
    rctx.setTransform(1, 0, 0, 1, 0, 0);
    rctx.clearRect(0, 0, wPx, hPx);
    // Snap baseline to an exact device pixel inside the sprite so glyph hinting is crisp and immutable.
    const baseY = Math.round(ROW_ABOVE * px) / px;
    rctx.setTransform(px, 0, 0, px, 0, 0);
    rctx.textBaseline = "alphabetic";

    const item = thought(i);
    // Left region [0, SPLIT_X): timestamp & dot (composited with `fade`).
    rctx.textAlign = "right";
    rctx.font = typeFont(9);
    rctx.fillStyle = ink(0.5);
    rctx.fillText(item.time, RULE_X - 9, baseY);
    rctx.beginPath();
    rctx.arc(RULE_X + 0.25, baseY - 3, 1.5, 0, Math.PI * 2);
    rctx.fillStyle = ink(0.62);
    rctx.fill();

    // Right region [SPLIT_X, w): thought text at full ink (composited with `tone`).
    rctx.textAlign = "left";
    rctx.font = typeFont(12);
    rctx.fillStyle = ink(1);
    const text = item.text.slice(0, shown);
    rctx.fillText(text, TEXT_X, baseY);

    row.shown = shown;
    row.wPx = wPx;
    row.hPx = hPx;
    row.px = px;
    row.textW = rctx.measureText(text).width;
    return row;
  }

  let shows = "";
  let fed = false;
  function showing(t: number): string {
    const newest = Math.floor(feed + 1e-6);
    const head = born.get(newest);
    const typing = head !== undefined && (t - head) * CPS < thought(newest).text.length;
    const blink = typing || Math.floor(t * 1.9) % 2 === 0;
    return `${blink ? 1 : 0} ${hovered ? 1 : 0}`;
  }

  return {
    resize() {
      rows.clear();
    },
    still(_d, t, dt) {
      advance(dt);
      fed = true;
      // Only skip frames when the tape is truly stationary (hovered & not boosting/typing).
      if (host.reduced() || !hovered || boost > 0) return false;
      const newest = Math.floor(feed + 1e-6);
      const head = born.get(newest);
      if (head === undefined || (t - head) * CPS < thought(newest).text.length) return false;
      return showing(t) === shows;
    },
    frame({ ctx, w, h, px }, t, dt) {
      const still = host.reduced();
      if (!fed) advance(dt);
      fed = false;
      const newest = Math.floor(feed + 1e-6);
      const typingY = h - 20;

      // Head of the strip.
      ctx.textBaseline = "alphabetic";
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "left";
      ctx.fillText(site.x.wire, 0, 10);
      ctx.textAlign = "right";
      ctx.fillText(hovered && !still ? site.x.held : site.x.clock, w, 10);
      ctx.fillStyle = ink(0.16);
      ctx.fillRect(0, 17, w, 0.5);
      ctx.fillRect(0, h - 1, w, 0.5);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 18, w, h - 19);
      ctx.clip();

      // The time rule: a hairline with a tick for every half line of feed,
      // travelling UPWARD in lockstep with the timestamp dots & text.
      ctx.fillStyle = ink(0.2);
      ctx.fillRect(RULE_X, 18, 0.5, h);
      const half = LINE / 2;
      const offset = ((feed * LINE) % half + half) % half;
      for (let y = typingY - 3 + half - offset; y > 14; y -= half) {
        ctx.fillStyle = ink(0.2 * smooth(18, 70, y));
        ctx.fillRect(RULE_X - 3, y, 3, 0.5);
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      const splitPx = Math.round(SPLIT_X * px);
      const splitX = splitPx / px;
      const baseOff = Math.round(ROW_ABOVE * px) / px;

      for (let i = newest; i > newest - 14; i--) {
        const y = typingY - (feed - i) * LINE;
        if (y < 10) break;
        // What is on the strip at first sight is already typed.
        if (!born.has(i)) born.set(i, seeded && i === newest && !still ? t : -1e3);
        const item = thought(i);
        const shown = still ? item.text.length : clamp(Math.floor((t - (born.get(i) ?? 0)) * CPS), 0, item.text.length);
        // Fresh ink is dark; it dries as the paper carries it away.
        const age = feed - i;
        const fade = smooth(18, 78, y);
        const tone = (0.92 - 0.3 * smooth(0.6, 5, age)) * fade;

        const row = getRow(i, shown, w, px);
        if (row) {
          const drawY = y - baseOff;
          const rowW = row.wPx / px;
          const rowH = row.hPx / px;
          ctx.globalAlpha = fade;
          ctx.drawImage(row.canvas, 0, 0, splitPx, row.hPx, 0, drawY, splitX, rowH);
          ctx.globalAlpha = tone;
          ctx.drawImage(row.canvas, splitPx, 0, row.wPx - splitPx, row.hPx, splitX, drawY, rowW - splitX, rowH);
          ctx.globalAlpha = 1;
        }

        if (i === newest) {
          if (shown > lastTyped && shown < item.text.length && shown > 0) sound.play("key");
          lastTyped = shown;
          // The type head waits after the last letter.
          if (still || shown < item.text.length || Math.floor(t * 1.9) % 2 === 0) {
            const textW = row ? row.textW : 0;
            ctx.fillStyle = ink(0.78);
            ctx.fillRect(TEXT_X + textW + 1.5, y - 9, 5.4, 10.5);
          }
        }
      }
      ctx.restore();
      seeded = true;
      for (const key of born.keys()) if (key < newest - 20) born.delete(key);
      for (const key of rows.keys()) if (key < newest - 18) rows.delete(key);
      shows = showing(t);
      if (still) return null;
      // Typing and feeding want smooth native frames; a held strip only blinks.
      return hovered && boost <= 0 && t - (born.get(newest) ?? 0) > 2 ? 260 : 0;
    },
    pointer(kind) {
      if (kind === "enter") hovered = true;
      else if (kind === "leave") hovered = false;
      else if (kind === "down") {
        lastTyped = -1;
        next();
      }
      host.wake();
    },
    dispose() {
      disposed = true;
      rows.clear();
    },
  };
};
