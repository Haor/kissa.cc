/**
 * Page 02 · X — a strip of telegraph tape. Short thoughts are typed onto it
 * one at a time while the paper feeds slowly upward past a time rule.
 * Hovering holds the paper still; a click types the next thought at once.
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

export const telegraph: Maker = (host) => {
  // The feed position, in lines: thought i sits on the typing line when feed = i.
  let feed = 4.72;
  let boost = 0;
  let hovered = false;
  /** When each thought reached the typing line (clock seconds). */
  const born = new Map<number, number>();
  let lastTyped = -1;
  let seeded = false;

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

  /*
   * The paper creeps: about a third of a device pixel between two refreshes
   * of a 60 Hz screen, a sixth at 120 Hz. The strip is drawn again when the
   * paper has moved a quarter of a device pixel, a letter was typed, the
   * type head blinked or the pointer came or went; `shows` names that state,
   * and a refresh that finds it unchanged draws nothing (see Widget.still).
   * What is on the screen is so never more than a quarter of a device pixel
   * behind the paper.
   */
  let shows = "";
  let fed = false;
  function showing(px: number, t: number): string {
    const newest = Math.floor(feed + 1e-6);
    let typed = 0;
    for (let i = newest; i > newest - 14; i--) {
      const at = born.get(i);
      const length = thought(i).text.length;
      // A thought not yet on the strip is new: it must be drawn.
      typed += at === undefined ? -1e6 : clamp(Math.floor((t - at) * CPS), 0, length);
    }
    const head = born.get(newest);
    const typing = head !== undefined && (t - head) * CPS < thought(newest).text.length;
    const blink = typing || Math.floor(t * 1.9) % 2 === 0;
    return `${Math.floor(feed * LINE * px * 4)} ${typed} ${blink ? 1 : 0} ${hovered ? 1 : 0}`;
  }

  return {
    still({ px }, t, dt) {
      advance(dt);
      fed = true;
      return !host.reduced() && showing(px, t) === shows;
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

      // The time rule: a hairline with a tick for every half line of feed.
      ctx.fillStyle = ink(0.2);
      ctx.fillRect(RULE_X, 18, 0.5, h);
      const half = LINE / 2;
      const offset = (feed * LINE) % half;
      for (let y = typingY - 4 + offset; y > 14; y -= half) {
        ctx.fillStyle = ink(0.2 * smooth(18, 70, y));
        ctx.fillRect(RULE_X - 3, y, 3, 0.5);
      }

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
        ctx.textAlign = "right";
        ctx.font = typeFont(9);
        ctx.fillStyle = ink(0.5 * fade);
        ctx.fillText(item.time, RULE_X - 9, y);
        ctx.beginPath();
        ctx.arc(RULE_X + 0.25, y - 3, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = ink(0.62 * fade);
        ctx.fill();
        ctx.textAlign = "left";
        ctx.font = typeFont(12);
        ctx.fillStyle = ink(tone);
        const text = item.text.slice(0, shown);
        ctx.fillText(text, TEXT_X, y);
        if (i === newest) {
          if (shown > lastTyped && shown < item.text.length && shown > 0) sound.play("key");
          lastTyped = shown;
          // The type head waits after the last letter.
          if (still || shown < item.text.length || Math.floor(t * 1.9) % 2 === 0) {
            ctx.fillStyle = ink(0.78);
            ctx.fillRect(TEXT_X + ctx.measureText(text).width + 1.5, y - 9, 5.4, 10.5);
          }
        }
      }
      ctx.restore();
      seeded = true;
      for (const key of born.keys()) if (key < newest - 20) born.delete(key);
      shows = showing(px, t);
      if (still) return null;
      // Typing and feeding want every frame; a held strip only blinks.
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
  };
};
