/**
 * Things on the table beside the folio: a cup of coffee on a linen coaster,
 * a thin brass pen, the sound switch (an AirPods Pro case), a few fallen petals, and a receipt tucked under the right-hand
 * pages. They lie between the table and the light, so the same leaf shadows
 * cross them.
 *
 * Each object is its own small canvas, moved by a CSS transform and redrawn
 * only when its own look changes. The objects sit in a layer that takes no
 * pointer events; the folio root is asked first (capture) whether a press
 * landed on one of them, so the table never gets in the way of the pages.
 *
 * Lengths named in "units" are logical page units (the folio's --u), so the
 * still life keeps its proportions to the book at every window size: the
 * page is an A5 sheet 420 units wide, which makes a 9 cm cup some 106 units
 * across and a desk pen about 270 units long.
 */

import site from "@/content/site.json";
import { nib } from "../folio/bus";
import { sound } from "../sound";
import { createSpill } from "./spill";

export type DeskLayout = {
  vw: number;
  vh: number;
  /** CSS px per logical unit. */
  u: number;
  cx: number;
  top: number;
  W: number;
  H: number;
  /** False on a table too narrow to hold anything beside the open spread. */
  show: boolean;
  /** Where the book lies in this window: see Desk.book. */
  book: { left: number; right: number; slipRight: number | null; slipLift: number };
};

export type DeskApi = {
  goToFace(face: string): void;
  /** Whether a face lies open and at rest, so that it can be drawn on. */
  live(face: string): boolean;
  /** Ask the folio for a frame: the light follows the cup. */
  requestFrame(): void;
  reduced(): boolean;
  /** Whether the folio keeps a slow steady beat of frames while the book rests, and calls Desk.beat on each. */
  beats(): boolean;
};

export type Desk = {
  layout(l: DeskLayout): void;
  /**
   * Where the book lies now (CSS px): its outer edges, which follow a leaf as
   * it turns; the edge the receipt is tucked under, or null with no pages on
   * the right; turning: a leaf is in the air.
   */
  book(left: number, right: number, slipRight: number | null, turning: boolean, slipLift: number): void;
  /**
   * A frame of the folio (now: its time stamp). While nothing on the table
   * moves but the steam of the cup, the table keeps no clock of its own: the
   * steam goes on at each of these, in the frame that draws the light.
   */
  beat(now: number): void;
  /** Where the cup stands and the radius of its coaster (units), for the light it gathers. */
  cup(): { x: number; y: number; amount: number; radius: number };
  dispose(): void;
};

/** Direction shadows fall on the table: away from the window at the upper left. */
const SX = 0.6142;
const SY = 0.7891;
/** The same light as LIGHT in shaders.ts. */
const LIGHT = { x: -0.30406, y: -0.39093, z: 0.86876 };
const SHADOW = "58, 36, 12";

const COASTER_R = 78;
const CUP_R = 53;
const COFFEE_R = 44;
/** Canvas of the cup, wide enough for its shadow and its steam. */
const CUP_SPRITE = 400;
/** Canvas of the resting linen coaster when the ceramic mug is lifted off it. */
const COASTER_SPRITE = 240;
/** Radius of the unglazed stoneware foot ring that imprints onto paper (logical units). */
const CUP_FOOT_R = 41;
/** Past the coaster's book-side stop (units), continuing left lifts the mug off its coaster onto the book. */
const CUP_DETACH_PULL = 22;
/** ASCII-only status notes when hot coffee splashes or leaves a ring on the cotton pages. */
const SPILL_NOTES = ["careful, hot hand-drip", "a drop on the page", "easy with the pour"] as const;
const RING_NOTES = ["a little coffee on the page", "warm ring on the cotton", "left a mark on the sheet"] as const;
const STIR_NOTES = ["stirring with a brass pen", "crema waking up", "brass against stoneware", "one quiet swirl"] as const;
const SWIRL_FAST_NOTES = ["a small espresso whirlpool", "ink meets roasted beans", "crema spinning fast"] as const;
const CLINK_NOTES = ["brass against stoneware", "mind the coffee", "a warm clink"] as const;
/** Oak kept clear between the book and the coaster, and how far the coaster may run off the table's edge. */
const CUP_GAP = 16;
const CUP_BLEED = 20;
/** Oak kept clear between the book and a pen or a petal lying beside it. */
const PEN_GAP = 12;
const PETAL_GAP = 16;
/**
 * The fastest an edge of the book moves what lies in its way, units a second.
 * A leaf riffled over is under that, so the edge keeps up with it; a book
 * that changes all at once (no curl to show) still arrives as a push.
 */
const SWEEP = 1800;
const PEN_LEN = 270;
const PEN_R = 5.2;
/** Table kept in the pen's canvas around it, wide enough for the standing pen's cast shadow at any angle. */
const PEN_ROOM = 90;
/**
 * How a right-handed writer holds a pen: its point to the upper left (about
 * ten o'clock), the barrel running down to the right at some 24°. The light
 * falls at 52°, so the shadow of the raised barrel leaves it at a clear angle.
 */
const PEN_WRITE = -2.73;
/**
 * In the hand the pen stands at this pitch off the paper (radians, about
 * 45°: an ordinary writing hold), and is seen from this height above its
 * point (units). From there the raised cap is drawn about 1.3 times as wide
 * as the point end, the rings round the barrel bend a little, and the end of
 * the cap, seen well from the side, is a narrow ellipse about half as deep
 * as it is wide. A steeper pitch turns that end to the eye as a near circle,
 * which a barrel this slender does not bear out.
 */
const PEN_PITCH_MAX = 0.79;
const PEN_EYE = 800;
/** How far above the paper the point waits while the pen is in the hand and not writing. */
const PEN_HOVER = 10;
/** The bevel round the end of the cap: how far along the pen it runs, and how far in from the barrel. */
const PEN_BEVEL = { along: 1.4, inward: 0.9 };
/** How far the cover card stands out past the pages of the open book. */
const RIM = 2.5;
/** How far into the page the point of a pen carried in from the table goes before it writes, and the hand speed (units a second) under which it comes down. */
const NIB_INSET = 12;
const NIB_SPEED = 900;
/** The AirPods Pro sound switch (units): footprint on the table and resting angle. */
const AUDIO_BOX = { w: 82, h: 60, turn: 0.08 } as const;
/** Canvas of the switch, wide enough for its shadow. */
const AUDIO_SPRITE = 200;
/** Oak kept clear between the book and the switch. */
const AUDIO_GAP = 12;
/**
 * The case of earbuds. seam: where the lid meets the case, from the middle
 * (the lid is under a third of its height). depth: the case from front to
 * back, which is how deep the hollow of the lid is seen when it lies open.
 * rise: how much farther up the table the open lid reaches than the shut case.
 */
const AIRPODS = { seam: -11, depth: 29.4, rise: 11 };
const PETAL_LEN = 21;
const SLIP_W = 156;
const SLIP_H = 224;
const SLIP_PEEK = 18;
/** Oak between the book and the receipt drawn out, and the table kept in its port above and below it, for its shadow. */
const SLIP_CLEAR = 12;
const SLIP_PAD = 28;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** The same angle, written within half a turn of zero. */
const wrap = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

type Sprite = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; size: number; px: number };

/**
 * Only the shadow of a shape: the shape itself is drawn far off the canvas.
 * dx, dy: where the shadow falls, in units along the table (not along the shape).
 *
 * A canvas offsets a shadow in device pixels, whatever the transform; so the
 * shape is moved off the canvas in device pixels too. Moved in its own frame,
 * a turned shape would leave its shadow somewhere else.
 */
function castShadow(s: Sprite, color: string, blur: number, dx: number, dy: number, shape: () => void): void {
  const { ctx } = s;
  const m = ctx.getTransform();
  const far = s.canvas.width * 3;
  ctx.save();
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e - far, m.f);
  ctx.shadowColor = color;
  ctx.shadowBlur = blur * s.px;
  ctx.shadowOffsetX = far + dx * s.px;
  ctx.shadowOffsetY = dy * s.px;
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  shape();
  ctx.restore();
}

/** Shared afternoon window gust wave (matches SHADE_FS in shaders.ts): 0 calm .. 1 gentle breeze swell. */
function windowGust(tSec: number): number {
  return Math.pow(0.5 + 0.5 * Math.sin(tSec * 0.42 + 0.6 * Math.sin(tSec * 0.17)), 2.2);
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function mountDesk(host: HTMLElement, api: DeskApi): Desk {
  const root = host.closest<HTMLElement>(".folio") ?? host;
  let L: DeskLayout = { vw: 0, vh: 0, u: 1, cx: 0, top: 0, W: 0, H: 0, show: false, book: { left: 0, right: 0, slipRight: null, slipLift: 0 } };
  let disposed = false;
  let raf = 0;
  let steamTimer = 0;
  let last = 0;
  let clock = 0;
  // Nothing but steam is moving: the folio's beat (see Desk.beat) is the clock.
  let slow = false;

  function syncHostAccess(show: boolean): void {
    if (show) {
      host.inert = false;
      host.removeAttribute("aria-hidden");
    } else {
      const active = document.activeElement;
      if (active instanceof HTMLElement && host.contains(active)) active.blur();
      host.inert = true;
      host.setAttribute("aria-hidden", "true");
    }
  }
  syncHostAccess(false);

  function sprite(size: number, name: string): Sprite {
    const canvas = document.createElement("canvas");
    canvas.className = `desk-obj desk-obj--${name}`;
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);
    return { canvas, ctx: canvas.getContext("2d")!, size, px: 1 };
  }

  function fit(s: Sprite): void {
    const css = s.size * L.u;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const pxSize = Math.max(1, Math.round(css * scale));
    s.canvas.style.width = `${css}px`;
    s.canvas.style.height = `${css}px`;
    if (s.canvas.width !== pxSize) {
      s.canvas.width = pxSize;
      s.canvas.height = pxSize;
    }
    s.px = pxSize / s.size;
  }

  /** Clear, and put the origin at the middle of the sprite, in units. */
  function begin(s: Sprite): CanvasRenderingContext2D {
    s.ctx.setTransform(1, 0, 0, 1, 0, 0);
    s.ctx.clearRect(0, 0, s.canvas.width, s.canvas.height);
    s.ctx.setTransform(s.px, 0, 0, s.px, (s.size / 2) * s.px, (s.size / 2) * s.px);
    return s.ctx;
  }

  function place(s: Sprite, x: number, y: number): void {
    const half = (s.size * L.u) / 2;
    s.canvas.style.transform = `translate(${(x - half).toFixed(2)}px, ${(y - half).toFixed(2)}px)`;
  }

  /**
   * Outer edges of the book (CSS px): the table lies left of one and right of
   * the other. `to` is where the folio has them, closed or open or in between;
   * the table follows at SWEEP at most, so that an edge always arrives as a
   * push on what lies beside it.
   */
  const book = { left: 0, right: 0, to: { left: 0, right: 0 }, at: 0 };
  const bookLeft = () => book.left;
  const bookRight = () => book.right;

  /* ------------------------------------------------------------------ cup */

  const coasterSprite = sprite(COASTER_SPRITE, "coaster");
  coasterSprite.canvas.style.display = "none";
  const cupSprite = sprite(CUP_SPRITE, "cup");
  const cupStill = document.createElement("canvas");
  const coasterStill = document.createElement("canvas");
  const mugStill = document.createElement("canvas");
  const mugShadowRest = document.createElement("canvas");
  const mugShadowLift = document.createElement("canvas");
  let swirlStill: { canvas: HTMLCanvasElement; px: number } | null = null;
  const note = document.createElement("p");
  note.className = "desk-note";
  note.setAttribute("aria-hidden", "true");
  host.appendChild(note);
  const cup = {
    x: 0,
    y: 0,
    tx: 0,
    ty: 0,
    // Where the linen coaster rests on the oak table (tracks cup.x/y while docked).
    coasterX: 0,
    coasterY: 0,
    // True once the ceramic mug has lifted off its coaster to travel over the book.
    detached: false,
    // 0 resting flat (on coaster or page) .. 1 lifted in the hand.
    lift: 0,
    // Damped 2D coffee slosh inside the mug (logical units).
    sloshX: 0,
    sloshY: 0,
    sloshVx: 0,
    sloshVy: 0,
    // Previous frame mug velocity (cup-scaled logical units/sec) for inertial slosh impulse.
    vx: 0,
    vy: 0,
    // Tabletop bump impulse velocity when knocked by the brass pen on the right oak margin (CSS px/s).
    slideVx: 0,
    slideVy: 0,
    // Espresso vortex stirred by dipping the brass pen into the cup (rad/s & phase).
    swirl: 0,
    swirlPhase: 0,
    clinkAt: -10,
    clinkFlavour: 0,
    lastSloshRipple: -10,
    nextSplash: 0,
    spillNoteAt: -10,
    spillFlavour: 0,
    ringFlavour: 0,
    // Release lifecycle while detached from the coaster.
    action: null as
      | null
      | { kind: "landing"; t: number; dur: number; fromX: number; fromY: number; x: number; y: number; lift0: number; angle: number }
      | { kind: "pause"; t: number; dur: number; x: number; y: number }
      | { kind: "returning"; t: number; dur: number; fromX: number; fromY: number; lift0: number },
    placed: false,
    // Life size where the table has room for it, smaller beside a book that leaves less.
    k: 1,
    ripples: [] as Array<{ x: number; y: number; at: number; soft?: boolean }>,
    puffs: [] as Array<{ x: number; y: number; at: number; life: number; drift: number }>,
    nextPuff: 0,
    flavour: 0,
    noteTimer: 0,
    // The side of the coaster the note is on, 0 under it .. 1 above it, and the side it is going to.
    noteSide: 0,
    noteTo: 0,
    drawn: -1,
  };
  // What the folio is told of the cup (see Desk.cup): one object, filled in each time it asks.
  const cupLight = { x: 0, y: 0, amount: 0, radius: 1 };

  const spill = createSpill(root, host, api.live, (kind) => {
    if (kind === "drop") {
      sound.play("drip");
      if (clock - cup.spillNoteAt > 3.2) {
        cup.spillNoteAt = clock;
        showCupNote(SPILL_NOTES[cup.spillFlavour++ % SPILL_NOTES.length], 2400);
      }
    }
  });

  /** The cup's canvas, addressed in the cup's own units whatever its scale. */
  const cupArt = (canvas: HTMLCanvasElement): Sprite => ({
    canvas,
    ctx: canvas.getContext("2d")!,
    size: CUP_SPRITE,
    px: cupSprite.px * cup.k,
  });

  /** The resting coaster canvas, addressed in its own units whatever the cup scale. */
  const coasterArt = (canvas: HTMLCanvasElement): Sprite => ({
    canvas,
    ctx: canvas.getContext("2d")!,
    size: COASTER_SPRITE,
    px: coasterSprite.px * cup.k,
  });

  /**
   * The cup has the whole table right of the book, from the head of the
   * window to its foot: clear of the book by a strip of oak, and no farther
   * off the table's edge than a coaster may hang. It stands on the receipt
   * where the two meet.
   */
  function cupBounds(): { x0: number; x1: number; y0: number; y1: number } {
    const r = COASTER_R * cup.k * L.u;
    const x0 = bookRight() + CUP_GAP * L.u + r;
    const y0 = r + 10;
    return { x0, x1: Math.max(x0, L.vw + CUP_BLEED * L.u - r), y0, y1: Math.max(y0, L.vh - r - 10) };
  }

  function showCupNote(text: string, ms = 2400): void {
    note.textContent = text;
    placeNote();
    note.dataset.on = "1";
    clearTimeout(cup.noteTimer);
    cup.noteTimer = window.setTimeout(() => delete note.dataset.on, ms);
  }

  function syncCoasterVisual(): void {
    if (cup.detached || cup.lift > 0) ensureDetachedCupStill();
    coasterSprite.canvas.style.display = cup.detached ? "" : "none";
    cupSprite.canvas.style.zIndex = cup.detached || cup.lift > 0 ? "2" : "";
    if (cup.detached) place(coasterSprite, cup.coasterX, cup.coasterY);
  }

  function startCupReturn(): void {
    const dist = Math.hypot(cup.coasterX - cup.x, cup.coasterY - cup.y);
    const dur = api.reduced() ? 0.01 : clamp(0.38 + dist / (1400 * Math.max(0.5, L.u)), 0.4, 0.62);
    cup.action = { kind: "returning", t: 0, dur, fromX: cup.x, fromY: cup.y, lift0: cup.lift };
  }

  function drawCoasterInto(target: Sprite, withMugRing: boolean): void {
    const ctx = begin(target);
    const circle = (r: number, x = 0, y = 0) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
    };

    // Linen coaster: a low disc with a hemmed edge, and the weave of the cloth.
    castShadow(target, `rgba(${SHADOW}, 0.13)`, 11, SX * 5.5, SY * 5.5, () => {
      circle(COASTER_R);
      ctx.fill();
    });
    castShadow(target, `rgba(${SHADOW}, 0.34)`, 3.2, SX * 2.2, SY * 2.2, () => {
      circle(COASTER_R);
      ctx.fill();
    });
    const cloth = ctx.createRadialGradient(-17, -20, 10, 0, 0, COASTER_R);
    cloth.addColorStop(0, "#e9dfcd");
    cloth.addColorStop(1, "#d8cbb4");
    circle(COASTER_R);
    ctx.fillStyle = cloth;
    ctx.fill();
    ctx.save();
    circle(COASTER_R);
    ctx.clip();
    ctx.lineWidth = 0.55;
    const threads = Math.ceil(COASTER_R / 1.5);
    for (let i = -threads; i <= threads; i++) {
      const at = i * 1.5;
      const a = 0.05 + 0.1 * hash(i + 40);
      const b = 0.05 + 0.1 * hash(i + 140);
      ctx.strokeStyle = `rgba(112, 92, 66, ${a})`;
      ctx.beginPath();
      ctx.moveTo(-COASTER_R, at);
      ctx.lineTo(COASTER_R, at);
      ctx.stroke();
      ctx.strokeStyle = `rgba(112, 92, 66, ${b})`;
      ctx.beginPath();
      ctx.moveTo(at, -COASTER_R);
      ctx.lineTo(at, COASTER_R);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 250, 240, ${a * 1.5})`;
      ctx.beginPath();
      ctx.moveTo(-COASTER_R, at + 0.7);
      ctx.lineTo(COASTER_R, at + 0.7);
      ctx.stroke();
    }
    // Slubs: here and there a thread of the linen runs thicker for a short way.
    for (let i = 0; i < 46; i++) {
      const along = hash(i + 300) > 0.5;
      const x = (hash(i + 310) * 2 - 1) * COASTER_R;
      const y = (hash(i + 320) * 2 - 1) * COASTER_R;
      const len = 4 + 11 * hash(i + 330);
      ctx.lineWidth = 0.7 + 0.5 * hash(i + 340);
      ctx.strokeStyle = hash(i + 350) > 0.45 ? "rgba(255, 250, 240, 0.2)" : "rgba(112, 92, 66, 0.15)";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (along ? len : 0), y + (along ? 0 : len));
      ctx.stroke();
    }
    if (withMugRing) {
      // Subtle lived-in warm mug ring on the linen, revealed only when the mug is lifted away.
      ctx.lineCap = "round";
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = "rgba(132, 88, 46, 0.11)";
      ctx.beginPath();
      ctx.arc(0.8, 0.6, CUP_FOOT_R - 0.5, 0.15, Math.PI * 1.48);
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = "rgba(116, 74, 36, 0.12)";
      ctx.beginPath();
      ctx.arc(0.8, 0.6, CUP_FOOT_R + 0.3, 0.35, Math.PI * 1.25);
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "rgba(132, 88, 46, 0.08)";
      ctx.beginPath();
      ctx.arc(-0.5, 0.4, CUP_FOOT_R - 0.8, Math.PI * 1.68, Math.PI * 2.04);
      ctx.stroke();
    }
    // The cloth falls off a little towards its far edge.
    const fall = ctx.createLinearGradient(-SX * COASTER_R, -SY * COASTER_R, SX * COASTER_R, SY * COASTER_R);
    fall.addColorStop(0, "rgba(255, 250, 240, 0.1)");
    fall.addColorStop(0.5, "rgba(255, 250, 240, 0)");
    fall.addColorStop(1, "rgba(96, 74, 48, 0.1)");
    ctx.fillStyle = fall;
    ctx.fillRect(-COASTER_R, -COASTER_R, COASTER_R * 2, COASTER_R * 2);
    ctx.restore();
    ctx.setLineDash([2.6, 2]);
    ctx.lineWidth = 0.55;
    ctx.strokeStyle = "rgba(112, 92, 66, 0.4)";
    circle(COASTER_R - 5.2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = "rgba(104, 84, 60, 0.28)";
    circle(COASTER_R - 0.45);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255, 251, 242, 0.55)";
    ctx.beginPath();
    ctx.arc(0, 0, COASTER_R - 1.1, Math.PI * 0.95, Math.PI * 1.6);
    ctx.stroke();
  }

  function drawRestingMugShadow(target: Sprite, withHandle: boolean): void {
    const { ctx } = target;
    // The cup stands tall: a long soft shadow down the light, a darker one at its foot.
    ctx.lineCap = "round";
    castShadow(target, `rgba(${SHADOW}, 0.19)`, 15, 0, 0, () => {
      ctx.lineWidth = CUP_R * 1.86;
      ctx.beginPath();
      ctx.moveTo(SX * 14, SY * 14);
      ctx.lineTo(SX * 66, SY * 66);
      ctx.stroke();
    });
    castShadow(target, `rgba(${SHADOW}, 0.3)`, 6.5, 0, 0, () => {
      ctx.lineWidth = CUP_R * 1.96;
      ctx.beginPath();
      ctx.moveTo(SX * 3.4, SY * 3.4);
      ctx.lineTo(SX * 21, SY * 21);
      ctx.stroke();
    });
    if (withHandle) {
      const handle = () => {
        ctx.beginPath();
        ctx.roundRect(CUP_R - 7, -7.5, 34, 15, 7.2);
      };
      ctx.save();
      ctx.rotate(1.02);
      castShadow(target, `rgba(${SHADOW}, 0.18)`, 7, SX * 7, SY * 7, () => {
        handle();
        ctx.fill();
      });
      castShadow(target, `rgba(${SHADOW}, 0.28)`, 2.6, SX * 2.6, SY * 2.6, () => {
        handle();
        ctx.fill();
      });
      ctx.restore();
    }
  }

  function drawLiftedMugShadow(target: Sprite): void {
    const ctx = begin(target);
    const circle = (r: number) => {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
    };
    const handle = () => {
      ctx.beginPath();
      ctx.roundRect(CUP_R - 7, -7.5, 34, 15, 7.2);
    };
    // Pre-baked soft shadow for the mug held aloft above the pages (shifted down the light when drawn).
    castShadow(target, `rgba(${SHADOW}, 0.16)`, 20, SX * 12, SY * 12, () => {
      circle(CUP_R * 1.01);
      ctx.fill();
      ctx.save();
      ctx.rotate(1.02);
      handle();
      ctx.fill();
      ctx.restore();
    });
    castShadow(target, `rgba(${SHADOW}, 0.13)`, 11, SX * 4, SY * 4, () => {
      circle(CUP_R * 0.96);
      ctx.fill();
    });
  }

  function drawMugInto(target: Sprite, includeHandleShadow: boolean): void {
    const { ctx } = target;
    const circle = (r: number, x = 0, y = 0) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
    };

    // Stoneware: cream glaze over a clay that shows through it in specks,
    // thinner and warmer where it breaks over an edge.
    const speckle = (seed: number, count: number, placePt: (i: number) => [number, number]) => {
      for (let i = 0; i < count; i++) {
        const [x, y] = placePt(i);
        const pale = hash(i + seed + 0.5) > 0.82;
        const r = pale ? 0.3 + 0.5 * hash(i + seed + 1.5) : 0.16 + 0.42 * Math.pow(hash(i + seed + 2.5), 2.2);
        ctx.fillStyle = pale
          ? `rgba(255, 252, 244, ${0.2 + 0.25 * hash(i + seed + 3.5)})`
          : `rgba(122, 94, 64, ${0.12 + 0.3 * hash(i + seed + 4.5)})`;
        circle(r, x, y);
        ctx.fill();
      }
    };
    const mottle = (seed: number, count: number, reach: number) => {
      for (let i = 0; i < count; i++) {
        const ang = hash(i + seed) * Math.PI * 2;
        const dist = hash(i + seed + 0.3) * reach;
        const x = Math.cos(ang) * dist;
        const y = Math.sin(ang) * dist;
        const r = 5 + 11 * hash(i + seed + 0.6);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const warm = hash(i + seed + 0.9) > 0.5;
        g.addColorStop(0, warm ? "rgba(168, 138, 100, 0.07)" : "rgba(255, 253, 248, 0.09)");
        g.addColorStop(1, warm ? "rgba(168, 138, 100, 0)" : "rgba(255, 253, 248, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    };

    // Handle, seen from above: a short bar of the same stoneware.
    const handle = () => {
      ctx.beginPath();
      ctx.roundRect(CUP_R - 7, -7.5, 34, 15, 7.2);
    };
    ctx.save();
    // Turned down the table, away from the book, so it stays on the coaster and in the window.
    ctx.rotate(1.02);
    if (includeHandleShadow) {
      castShadow(target, `rgba(${SHADOW}, 0.18)`, 7, SX * 7, SY * 7, () => {
        handle();
        ctx.fill();
      });
      castShadow(target, `rgba(${SHADOW}, 0.28)`, 2.6, SX * 2.6, SY * 2.6, () => {
        handle();
        ctx.fill();
      });
    }
    const bar = ctx.createLinearGradient(0, -7.5, 0, 7.5);
    bar.addColorStop(0, "#f4eee3");
    bar.addColorStop(0.5, "#e3d9c9");
    bar.addColorStop(1, "#c2b39d");
    handle();
    ctx.fillStyle = bar;
    ctx.fill();
    ctx.save();
    handle();
    ctx.clip();
    speckle(700, 26, (i) => [CUP_R - 5 + 30 * hash(i + 710), (hash(i + 720) * 2 - 1) * 7]);
    ctx.restore();
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = "rgba(124, 98, 68, 0.26)";
    handle();
    ctx.stroke();
    ctx.restore();

    // Body and rim: matte cream stoneware, lit from the upper left.
    const body = ctx.createLinearGradient(-SX * CUP_R, -SY * CUP_R, SX * CUP_R, SY * CUP_R);
    body.addColorStop(0, "#f8f3ea");
    body.addColorStop(0.55, "#e7ddce");
    body.addColorStop(1, "#cbbda8");
    circle(CUP_R);
    ctx.fillStyle = body;
    ctx.fill();
    // The inside wall takes the light the other way round.
    const wallR = CUP_R - 6.4;
    const wall = ctx.createLinearGradient(-SX * wallR, -SY * wallR, SX * wallR, SY * wallR);
    wall.addColorStop(0, "#a69781");
    wall.addColorStop(0.5, "#d3c7b5");
    wall.addColorStop(1, "#f1eadd");
    circle(wallR);
    ctx.fillStyle = wall;
    ctx.fill();
    ctx.save();
    circle(CUP_R);
    ctx.clip();
    mottle(500, 30, CUP_R);
    speckle(600, 250, (i) => {
      const ang = hash(i + 610) * Math.PI * 2;
      const dist = COFFEE_R + (CUP_R - COFFEE_R) * Math.sqrt(hash(i + 620));
      return [Math.cos(ang) * dist, Math.sin(ang) * dist];
    });
    ctx.restore();
    // The glaze runs thin over the lip and the clay warms it; then the lit and the shaded arc of the rim.
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = "rgba(176, 142, 100, 0.22)";
    circle(CUP_R - 3.3);
    ctx.stroke();
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = "rgba(118, 94, 66, 0.3)";
    circle(CUP_R - 0.3);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(255, 253, 248, 0.78)";
    ctx.beginPath();
    ctx.arc(0, 0, CUP_R - 3.2, Math.PI * 0.85, Math.PI * 1.72);
    ctx.stroke();
    ctx.strokeStyle = "rgba(94, 76, 54, 0.2)";
    ctx.beginPath();
    ctx.arc(0, 0, CUP_R - 3.2, -Math.PI * 0.1, Math.PI * 0.62);
    ctx.stroke();

    // Coffee: a dark mirror, black at its depth and amber where it thins towards the wall.
    const coffee = ctx.createRadialGradient(4.3, 6, 3.4, 0, 0, COFFEE_R);
    coffee.addColorStop(0, "#170d07");
    coffee.addColorStop(0.62, "#24150c");
    coffee.addColorStop(0.9, "#3a2314");
    coffee.addColorStop(1, "#57351c");
    circle(COFFEE_R);
    ctx.fillStyle = coffee;
    ctx.fill();
    ctx.save();
    circle(COFFEE_R);
    ctx.clip();
    // The wall on the side of the window shades the coffee under it.
    const shade = ctx.createRadialGradient(SX * 12, SY * 12, COFFEE_R * 0.72, SX * 12, SY * 12, COFFEE_R * 1.3);
    shade.addColorStop(0, "rgba(14, 7, 3, 0)");
    shade.addColorStop(1, "rgba(14, 7, 3, 0.58)");
    ctx.fillStyle = shade;
    ctx.fillRect(-COFFEE_R, -COFFEE_R, COFFEE_R * 2, COFFEE_R * 2);
    // The window, mirrored: the sky in its two panes, out of focus, with no edge to them.
    ctx.rotate(-0.42);
    for (const [x, alpha] of [
      [-3.4, 0.12],
      [11.8, 0.085],
    ]) {
      castShadow(target, `rgba(255, 236, 208, ${alpha})`, 5.2, 0, 0, () => {
        ctx.beginPath();
        ctx.roundRect(x + 4.4, -1, 8.2, 20, 4);
        ctx.fill();
      });
    }
    ctx.restore();
    // The meniscus: a thin caramel line where the coffee climbs the glaze,
    // lit on the side that faces the window across the cup.
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = "rgba(170, 112, 56, 0.46)";
    circle(COFFEE_R - 0.55);
    ctx.stroke();
    ctx.lineCap = "round";
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = "rgba(255, 226, 184, 0.46)";
    ctx.beginPath();
    ctx.arc(0, 0, COFFEE_R - 1.8, Math.PI * 0.06, Math.PI * 0.52);
    ctx.stroke();
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = "rgba(232, 178, 116, 0.22)";
    ctx.beginPath();
    ctx.arc(0, 0, COFFEE_R - 1.6, Math.PI * 1.02, Math.PI * 1.5);
    ctx.stroke();
  }

  let cupDetachedBaked = false;

  /** Lazy-bake detached coaster, bare mug and lifted shadows only when the cup actually leaves its coaster. */
  function ensureDetachedCupStill(): void {
    if (cupDetachedBaked) return;
    const cw = cupSprite.canvas.width;
    const ch = cupSprite.canvas.height;
    if (cw < 2 || ch < 2) return;
    cupDetachedBaked = true;

    // Resting linen coaster alone (with subtle warm mug ring on the cloth).
    coasterStill.width = coasterSprite.canvas.width;
    coasterStill.height = coasterSprite.canvas.height;
    drawCoasterInto(coasterArt(coasterStill), true);
    coasterSprite.ctx.setTransform(1, 0, 0, 1, 0, 0);
    coasterSprite.ctx.clearRect(0, 0, coasterSprite.canvas.width, coasterSprite.canvas.height);
    if (coasterStill.width > 1) coasterSprite.ctx.drawImage(coasterStill, 0, 0);

    // Stoneware mug alone + pre-baked resting and lifted shadows (zero per-frame shadowBlur).
    mugStill.width = cw;
    mugStill.height = ch;
    const mugOnly = cupArt(mugStill);
    begin(mugOnly);
    drawMugInto(mugOnly, false);

    mugShadowRest.width = cw;
    mugShadowRest.height = ch;
    const restShade = cupArt(mugShadowRest);
    begin(restShade);
    drawRestingMugShadow(restShade, true);

    mugShadowLift.width = cw;
    mugShadowLift.height = ch;
    drawLiftedMugShadow(cupArt(mugShadowLift));
  }

  function paintCupStill(): void {
    const cw = cupSprite.canvas.width;
    const ch = cupSprite.canvas.height;
    // Combined resting cup + coaster (zero-overhead idle sprite); detached layers bake lazily on first lift.
    cupStill.width = cw;
    cupStill.height = ch;
    const still = cupArt(cupStill);
    drawCoasterInto(still, false);
    drawRestingMugShadow(still, false);
    drawMugInto(still, true);
    cupDetachedBaked = false;
    if (cup.detached || cup.lift > 0) ensureDetachedCupStill();
  }

  function paintCupSlosh(ctx: CanvasRenderingContext2D): void {
    const mag = Math.hypot(cup.sloshX, cup.sloshY);
    if (mag < 0.06) return;
    const k = clamp(mag / 7.5, 0, 1);
    const ang = Math.atan2(cup.sloshY, cup.sloshX);
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, COFFEE_R - 0.5, 0, Math.PI * 2);
    ctx.clip();

    // Tilting surface: warm amber climbs the rim toward the slosh vector, deep espresso in the trough.
    const tilt = ctx.createLinearGradient(
      -Math.cos(ang) * COFFEE_R,
      -Math.sin(ang) * COFFEE_R,
      Math.cos(ang) * COFFEE_R,
      Math.sin(ang) * COFFEE_R,
    );
    tilt.addColorStop(0, `rgba(14, 7, 3, ${(0.24 * k).toFixed(3)})`);
    tilt.addColorStop(0.45, "rgba(36, 20, 10, 0)");
    tilt.addColorStop(0.84, `rgba(128, 76, 36, ${(0.18 * k).toFixed(3)})`);
    tilt.addColorStop(1, `rgba(186, 124, 66, ${(0.34 * k).toFixed(3)})`);
    ctx.fillStyle = tilt;
    ctx.fillRect(-COFFEE_R, -COFFEE_R, COFFEE_R * 2, COFFEE_R * 2);

    // Shifted warm sky sheen moving across the dark coffee mirror.
    const gx = 5 + cup.sloshX * 1.15;
    const gy = 2 + cup.sloshY * 1.15;
    const sheenR = 18 + 6 * k;
    const sheen = ctx.createRadialGradient(gx, gy, 1, gx, gy, sheenR);
    sheen.addColorStop(0, `rgba(255, 236, 208, ${(0.12 * k).toFixed(3)})`);
    sheen.addColorStop(1, "rgba(255, 236, 208, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(gx - sheenR, gy - sheenR, sheenR * 2, sheenR * 2);

    // Climbing caramel meniscus crest against the stoneware glaze.
    ctx.lineCap = "round";
    ctx.lineWidth = 1.1 + 1.5 * k;
    ctx.strokeStyle = `rgba(196, 134, 72, ${(0.44 * k).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, COFFEE_R - 1.1, ang - 0.95, ang + 0.95);
    ctx.stroke();

    ctx.lineWidth = 0.65 + 0.55 * k;
    ctx.strokeStyle = `rgba(255, 228, 188, ${(0.36 * k).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, COFFEE_R - 2.1, ang - 0.55, ang + 0.55);
    ctx.stroke();
    ctx.restore();
  }

  function ensureSwirlStill(px: number): HTMLCanvasElement {
    const qpx = Math.max(0.5, Math.round(px * 4) / 4);
    if (swirlStill && swirlStill.px === qpx) return swirlStill.canvas;
    const canvas = swirlStill?.canvas ?? document.createElement("canvas");
    const side = Math.max(4, Math.ceil(COFFEE_R * 2 * qpx));
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(qpx, 0, 0, qpx, side / 2, side / 2);

    // Pre-bake central espresso vortex dimple + 3 warm golden-caramel crema spirals once per scale
    // so active swirling composites with 1 drawImage instead of 78 strokes/frame.
    const dimpleR = 18;
    const dimple = ctx.createRadialGradient(0, 0, 0, 0, 0, dimpleR);
    dimple.addColorStop(0, "rgba(14, 7, 3, 0.28)");
    dimple.addColorStop(0.55, "rgba(24, 12, 5, 0.1)");
    dimple.addColorStop(1, "rgba(24, 12, 5, 0)");
    ctx.fillStyle = dimple;
    ctx.fillRect(-dimpleR, -dimpleR, dimpleR * 2, dimpleR * 2);

    const arms = 3;
    const segs = 36;
    for (let arm = 0; arm < arms; arm++) {
      const baseAng = (arm * Math.PI * 2) / arms;
      const isHighlight = arm === 0;
      const col = isHighlight ? "244, 198, 142" : arm === 1 ? "214, 156, 92" : "188, 128, 68";
      const baseAlpha = isHighlight ? 0.36 : 0.29;
      const maxHalfW = (isHighlight ? 0.95 : 1.35);
      // Trace one continuous tapered silk crema ribbon per arm (zero segment-cap beading).
      const outer: [number, number][] = [];
      const inner: [number, number][] = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const r = 3.5 + u * (COFFEE_R - 7.5);
        const a = baseAng - u * 3.9;
        const hw = maxHalfW * Math.sin(Math.PI * u);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        outer.push([ca * (r + hw), sa * (r + hw)]);
        inner.push([ca * Math.max(0.5, r - hw), sa * Math.max(0.5, r - hw)]);
      }
      ctx.beginPath();
      ctx.moveTo(outer[0][0], outer[0][1]);
      for (let i = 1; i <= segs; i++) ctx.lineTo(outer[i][0], outer[i][1]);
      for (let i = segs; i >= 0; i--) ctx.lineTo(inner[i][0], inner[i][1]);
      ctx.closePath();
      const rg = ctx.createRadialGradient(0, 0, 3, 0, 0, COFFEE_R - 3.5);
      rg.addColorStop(0, `rgba(${col}, 0)`);
      rg.addColorStop(0.28, `rgba(${col}, ${(baseAlpha * 0.9).toFixed(3)})`);
      rg.addColorStop(0.65, `rgba(${col}, ${baseAlpha.toFixed(3)})`);
      rg.addColorStop(1, `rgba(${col}, 0)`);
      ctx.fillStyle = rg;
      ctx.fill();
    }
    swirlStill = { canvas, px: qpx };
    return canvas;
  }

  function paintCupSwirl(ctx: CanvasRenderingContext2D, px: number): void {
    const absSwirl = Math.abs(cup.swirl);
    if (absSwirl < 0.06) return;
    const sw = clamp(absSwirl / 5.5, 0, 1);
    const dir = cup.swirl >= 0 ? 1 : -1;
    const ph = cup.swirlPhase;
    const swirlCanvas = ensureSwirlStill(px);
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, COFFEE_R - 0.8, 0, Math.PI * 2);
    ctx.clip();

    ctx.save();
    ctx.globalAlpha = sw;
    ctx.rotate(ph);
    if (dir < 0) ctx.scale(1, -1);
    ctx.drawImage(swirlCanvas, -COFFEE_R, -COFFEE_R, COFFEE_R * 2, COFFEE_R * 2);
    ctx.restore();

    // Batch all 6 orbiting crema micro-bubbles into a single path fill.
    ctx.fillStyle = `rgba(248, 214, 168, ${(0.32 * sw).toFixed(3)})`;
    ctx.beginPath();
    for (let b = 0; b < 6; b++) {
      const frac = 0.24 + (b / 6) * 0.62;
      const rad = frac * (COFFEE_R - 6);
      const ang = ph * (1.15 - frac * 0.35) + b * 2.13;
      const bx = Math.cos(ang) * rad;
      const by = Math.sin(ang) * rad;
      const br = 0.85 + (b % 3) * 0.35;
      ctx.moveTo(bx + br, by);
      ctx.arc(bx, by, br, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  function paintCupSurface(ctx: CanvasRenderingContext2D, t: number, px: number): void {
    paintCupSlosh(ctx);
    paintCupSwirl(ctx, px);

    // Rings spreading over the coffee from where it was touched or sloshed.
    if (cup.ripples.length) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, COFFEE_R - 1, 0, Math.PI * 2);
      ctx.clip();
      // Each ring is a low swell of liquid: a soft light on its crest, a
      // fine brighter line within it, and the faint dark of the trough behind.
      const arc = (r: { x: number; y: number }, rad: number, width: number, style: string) => {
        ctx.lineWidth = width;
        ctx.strokeStyle = style;
        ctx.beginPath();
        ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
        ctx.stroke();
      };
      for (const r of cup.ripples) {
        const dur = r.soft ? 1.25 : 1.6;
        const k = (t - r.at) / dur;
        const rings = r.soft ? 1 : 2;
        const amp = r.soft ? 0.42 : 0.72;
        for (let ring = 0; ring < rings; ring++) {
          const kk = k - ring * 0.16;
          if (kk <= 0 || kk >= 1) continue;
          const rad = 3 + (r.soft ? 46 : 56) * Math.pow(kk, 0.8);
          const a = Math.pow(1 - kk, 1.8) * (1 - ring * 0.3) * Math.min(1, kk * 10) * amp;
          arc(r, rad + 2.1, 2.2, `rgba(12, 6, 3, ${0.11 * a})`);
          arc(r, rad, 2.6, `rgba(255, 226, 186, ${0.06 * a})`);
          arc(r, rad, 0.85, `rgba(255, 234, 202, ${0.12 * a})`);
        }
      }
      ctx.restore();
    }
    // Steam, seen from above: pale breath that widens, thins, and leans softly in the window breeze.
    const gust = api.reduced() ? 0 : windowGust(performance.now() / 1000);
    for (const p of cup.puffs) {
      const k = (t - p.at) / p.life;
      if (k <= 0 || k >= 1) continue;
      const x = p.x + (17 * k + 5 * Math.sin(k * 5 + p.drift)) * (1.2 + 0.45 * gust) + SX * 10 * gust * k;
      const y = p.y - 27 * k + 3.4 * Math.cos(k * 4 + p.drift) + SY * 8 * gust * k;
      const rad = 10 + 34 * k;
      const a = 0.17 * Math.sin(Math.PI * Math.pow(k, 0.7));
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `rgba(255, 252, 246, ${a})`);
      g.addColorStop(1, "rgba(255, 252, 246, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }

  function paintCup(t: number): void {
    const s = cupArt(cupSprite.canvas);
    const ctx = begin(s);
    if (!cup.detached && cup.lift === 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (cupStill.width > 1) ctx.drawImage(cupStill, 0, 0);
      ctx.setTransform(s.px, 0, 0, s.px, (s.size / 2) * s.px, (s.size / 2) * s.px);
      paintCupSurface(ctx, t, s.px);
      return;
    }

    // Detached mug: composite pre-baked resting/lifted shadow, then elevated ceramic mug.
    ensureDetachedCupStill();
    const lift = clamp(cup.lift, 0, 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (lift < 0.99 && mugShadowRest.width > 1) {
      ctx.save();
      ctx.globalAlpha = 1 - lift;
      ctx.drawImage(mugShadowRest, 0, 0);
      ctx.restore();
    }
    if (lift > 0.01 && mugShadowLift.width > 1) {
      ctx.save();
      ctx.globalAlpha = lift;
      ctx.drawImage(mugShadowLift, SX * 20 * lift * s.px, SY * 20 * lift * s.px);
      ctx.restore();
    }
    ctx.setTransform(s.px, 0, 0, s.px, (s.size / 2) * s.px, (s.size / 2) * s.px);
    ctx.save();
    const sc = 1 + 0.036 * lift;
    ctx.translate(-SX * 2.4 * lift, -SY * 2.4 * lift);
    ctx.scale(sc, sc);
    if (mugStill.width > 1) {
      ctx.drawImage(mugStill, -CUP_SPRITE / 2, -CUP_SPRITE / 2, CUP_SPRITE, CUP_SPRITE);
    }
    paintCupSurface(ctx, t, s.px);
    ctx.restore();
  }

  function puff(now: number, strong: boolean): void {
    const ang = Math.random() * Math.PI * 2;
    const dist = Math.random() * 20;
    cup.puffs.push({
      x: Math.cos(ang) * dist,
      y: Math.sin(ang) * dist,
      at: now,
      life: strong ? 2.2 : 3.4,
      drift: Math.random() * 6,
    });
  }

  /**
   * The note sits on the table under the coaster, clear of the book and
   * inside the window. Where the foot of the window or the receipt leaves it
   * no room there, it sits above the coaster instead; so the cup itself may
   * stand anywhere. With the cup in the middle of the receipt, the note steps
   * off the paper by the shorter way.
   */
  function placeNote(): void {
    const lo = bookRight() + 10 * L.u;
    const hi = L.vw - 8;
    note.style.maxWidth = `${Math.max(60, hi - lo).toFixed(0)}px`;
    const half = note.offsetWidth / 2;
    const tall = note.offsetHeight;
    const anchorX = cup.detached ? cup.coasterX : cup.x;
    const anchorY = cup.detached ? cup.coasterY : cup.y;
    const x = clamp(anchorX, lo + half, Math.max(lo + half, hi - half));
    const reach = (COASTER_R * cup.k + 9) * L.u;
    const under = anchorY + reach;
    const over = anchorY - reach - tall;
    const slip = slipBox();
    const onSlip = (y: number) => !!slip && x + half > slip.x0 && x - half < slip.x1 && y + tall > slip.y0 && y < slip.y1;
    const fits = (y: number) => y >= 4 && y + tall <= L.vh - 12;
    // Each side as it would be with the note moved off the receipt, and how far that takes it from the coaster.
    const low = slip && onSlip(under) ? slip.y1 + 3 * L.u : under;
    const high = slip && onSlip(over) ? slip.y0 - tall - 3 * L.u : over;
    const lowCost = fits(low) ? low - under : Infinity;
    const highCost = fits(high) ? over - high : Infinity;
    cup.noteTo = lowCost <= highCost && (lowCost < Infinity || !fits(over)) ? 0 : 1;
    // Out of sight it changes sides at once; in sight it is moved there (see tick).
    if (!note.dataset.on || api.reduced()) cup.noteSide = cup.noteTo;
    const y = mix(fits(low) ? low : under, fits(high) ? high : Math.max(4, over), smooth(0, 1, cup.noteSide));
    note.style.transform = `translate(${(x - half).toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  /** Cached dimensions of the pen hint button so tick() never forces synchronous layout reflow. */
  const hintSize = { w: 0, h: 0 };
  function measureHint(): void {
    hintSize.w = hint.offsetWidth;
    hintSize.h = hint.offsetHeight;
  }

  /** The small type by the pen: beside the barrel, on whichever side has table for it. */
  function placeHint(): void {
    if (!hintSize.w || !hintSize.h) measureHint();
    const half = hintSize.w / 2;
    const tall = hintSize.h / 2;
    const lo = pen.side === "right" ? Math.min(L.vw - 6 - half, bookRight() + 8 * L.u + half) : 6 + half;
    const hi = pen.side === "right" ? L.vw - 6 - half : Math.max(lo, bookLeft() - 8 * L.u - half);
    // Far enough from the barrel that the type clears it at any angle.
    const off = (PEN_R + 5) * L.u + Math.abs(Math.sin(pen.a)) * half + Math.abs(Math.cos(pen.a)) * tall;
    let side = Math.cos(pen.a) >= 0 ? 1 : -1;
    let x = pen.x - Math.sin(pen.a) * side * off;
    if (x < lo || x > hi) {
      side = -side;
      x = pen.x - Math.sin(pen.a) * side * off;
    }
    const y = pen.y + Math.cos(pen.a) * side * off;
    hint.style.transform = `translate(${(clamp(x, lo, hi) - half).toFixed(1)}px, ${(y - tall).toFixed(1)}px)`;
  }

  function tapCup(px: number, py: number): void {
    // The ring starts where the finger was, if that was over the coffee.
    let x = (px - cup.x) / (L.u * cup.k);
    let y = (py - cup.y) / (L.u * cup.k);
    const d = Math.hypot(x, y);
    if (d > COFFEE_R - 4) {
      x = (x / d) * (COFFEE_R - 6) * 0.4;
      y = (y / d) * (COFFEE_R - 6) * 0.4;
    }
    if (cup.ripples.length >= 2) cup.ripples.shift();
    cup.ripples.push({ x, y, at: clock });
    if (!api.reduced()) for (let i = 0; i < 3; i++) puff(clock + i * 0.12, true);
    sound.play("cup");
    const notes = site.desk.cup.notes;
    showCupNote(notes[cup.flavour++ % notes.length], 2400);
    wake();
  }

  /* ------------------------------------------------------------------ pen */

  const penSprite = sprite(PEN_LEN + PEN_ROOM * 2, "pen");
  const hint = document.createElement("button");
  hint.type = "button";
  hint.className = "desk-hint";
  hint.tabIndex = -1;
  hint.inert = true;
  hint.setAttribute("aria-hidden", "true");
  hint.textContent = site.desk.pen.hint;
  host.appendChild(hint);
  type Pose = { x: number; y: number; a: number };
  const pen = {
    x: 0,
    y: 0,
    a: -1.24,
    vx: 0,
    vy: 0,
    va: 0,
    /** Which oak margin the pen currently belongs to ("left" default, or "right" beside the coffee cup). */
    side: "left" as "left" | "right",
    placed: false,
    drawn: NaN,
    drawnLift: 0,
    drawnPitch: 0,
    drawnDip: 0,
    drawnCoffee: 0,
    hintTimer: 0,
    // 0 nib touching oak/paper .. 1 nib hovering above the page ready to write.
    lift: 0,
    // 0 lying flat on the oak .. 1 pitched upright (PEN_PITCH_MAX) in the writer's hand.
    pitch: 0,
    // 0 dry nib .. 1 dipped into the coffee cup to stir.
    dip: 0,
    // 0 clean nib .. 1 coated with fresh espresso from stirring (writes espresso-sepia ink on Page 09).
    coffeeInk: 0,
    stirring: false,
    stirPrevX: 0,
    stirPrevY: 0,
    stirAngleAcc: 0,
    stirClinkAt: -10,
    stirRippleAt: -10,
    stirNoteAt: -10,
    stirFlavour: 0,
    dripCooldown: 0,
    // Carried over the book: it no longer slides on the table, its point follows the hand.
    carried: false,
    // Picked up with a tap while the notes page lies open: it stays in the
    // hand with no button held, and writes only while the hand presses.
    poised: false,
    // Where it was picked up from, to be put back there.
    home: null as (Pose & { side?: "left" | "right" }) | null,
    // The hand that has it (CSS px), where that hand was a frame ago, and its speed (px a second).
    hand: { x: 0, y: 0, x0: 0, y0: 0, v: 0 },
    // The drawing its point is writing on, while it is.
    pad: null as HTMLCanvasElement | null,
    // Being put back down on the table.
    glide: null as null | { from: Pose; to: Pose; lift: number; pitch: number; t: number; dur: number },
  };

  type Stops = Array<[number, string]>;
  /**
   * Shading across the pen, as gradient stops from one side to the other.
   * a: its angle on the table. theta: how far it is pitched up off the table;
   * the side of the barrel turned to the eye then faces along the pen as well
   * as up, and takes the light from there.
   */
  function cylinder(a: number, theta: number, dark: number[], base: number[], bright: number[], gloss: number): Stops {
    // The light in the frame of the pen: along it towards the point, and across it, n = (−sin a, cos a).
    const along = LIGHT.x * Math.cos(a) + LIGHT.y * Math.sin(a);
    const lean = LIGHT.x * -Math.sin(a) + LIGHT.y * Math.cos(a);
    const top = along * Math.sin(theta) + LIGHT.z * Math.cos(theta);
    const hx = lean;
    const hz = top + Math.cos(theta);
    const hl = Math.hypot(hx, hz);
    const stops: Stops = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const y = t * 2 - 1;
      const z = Math.sqrt(Math.max(0, 1 - y * y));
      const diffuse = clamp(y * lean + z * top, 0, 1);
      const spec = Math.pow(clamp((y * hx + z * hz) / hl, 0, 1), 60) * gloss;
      const rim = 0.12 * Math.pow(1 - z, 2) * (y * lean < 0 ? 1 : 0.3);
      const c = [0, 1, 2].map((k) => {
        const lit = diffuse < 0.55 ? mix(dark[k], base[k], diffuse / 0.55) : mix(base[k], bright[k], (diffuse - 0.55) / 0.45);
        return Math.round(clamp(lit + (255 - lit) * (spec + rim * 0.5), 0, 255));
      });
      stops.push([t, `rgb(${c[0]}, ${c[1]}, ${c[2]})`]);
    }
    return stops;
  }

  /*
   * The pen, from its cap end at −half to its point at +half: a capped
   * barrel of aged champagne brass with a satin, brushed finish, a grip of
   * dark oiled walnut, a brass cone and a fine steel point, and a slim brass
   * clip along the cap.
   *
   * It is a turned piece: every line across it is a ring round its axis.
   * Lying on the table a ring is seen edge on, as a straight line. In the
   * hand the pen is pitched up from its point and seen from above the point:
   * each ring is then a circle in space, and every point of it is carried to
   * the page through that one eye. So the rings open into ellipses, wider
   * and a little flatter the nearer they are to the eye, the barrel shortens,
   * and the end of the cap shows as much of its face as that pitch allows,
   * all by the one rule. What stands between two rings is the band between
   * their near halves.
   */
  const PEN_GRIP = 44;
  const PEN_CONE = 26;
  const PEN_POINT = 10;

  /*
   * Lying flat on the table the pen has one outline, whichever way it points,
   * and so one shadow: the three soft layers under the barrel, and the shadow
   * of the clip on the cap. Each is blurred once for a size of sprite, as the
   * pen lies along its own length; a pen that spins or slides lays them down
   * turned with it, each as far down the light as it falls, and blurs
   * nothing. A pen lifted or pitched casts shadows that change from frame to
   * frame, and those are drawn as they come.
   */
  type PenShade = { canvas: HTMLCanvasElement; room: number };
  const penShades = {
    px: 0,
    lying: null as PenShade[] | null,
    clip: null as PenShade | null,
    /** Pre-baked angle-invariant surface details (brushed brass, patina, knurling, seams) for flat pen. */
    flatDetail: null as HTMLCanvasElement | null,
  };
  /** The layers under a pen that lies flat: strength, blur, and how far down the light (units). */
  const PEN_LYING: ReadonlyArray<readonly [number, number, number]> = [
    [0.2, 5.6, 5],
    [0.27, 2.2, 2.3],
    [0.32, 0.85, 0.65],
  ];

  /** The shadow of a shape drawn about the middle of the pen, with `room` units of table around the pen for it. */
  function penShade(px: number, alpha: number, blur: number, shape: (ctx: CanvasRenderingContext2D) => void): PenShade {
    const room = blur * 2 + 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil((PEN_LEN + 2 * room) * px);
    canvas.height = Math.ceil((2 * PEN_R + 2 * room) * px);
    const shade: Sprite = { canvas, ctx: canvas.getContext("2d")!, size: 0, px };
    shade.ctx.setTransform(px, 0, 0, px, (PEN_LEN / 2 + room) * px, (PEN_R + room) * px);
    castShadow(shade, `rgba(${SHADOW}, ${alpha.toFixed(3)})`, blur, 0, 0, () => {
      shape(shade.ctx);
      shade.ctx.fill();
    });
    return { canvas, room };
  }

  /** Lay a kept shadow down in the frame the pen is drawn in (its middle at the origin, along x). */
  function layPenShade(ctx: CanvasRenderingContext2D, shade: PenShade, px: number): void {
    ctx.drawImage(shade.canvas, -(PEN_LEN / 2 + shade.room), -(PEN_R + shade.room), shade.canvas.width / px, shade.canvas.height / px);
  }

  /** Bake flat-pose surface texture (brushed metal, patina, walnut knurling, seam hairlines) once per sprite scale. */
  function buildFlatDetail(px: number): HTMLCanvasElement {
    const pad = 2;
    const half = PEN_LEN / 2;
    const cone0 = half - PEN_POINT - PEN_CONE;
    const grip0 = cone0 - PEN_GRIP;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.ceil((PEN_LEN + pad * 2) * px));
    canvas.height = Math.max(2, Math.ceil((PEN_R * 2 + pad * 2) * px));
    const c = canvas.getContext("2d")!;
    c.setTransform(px, 0, 0, px, (half + pad) * px, (PEN_R + pad) * px);

    // Brushed lines along the brass barrel.
    for (let i = 0; i < 64; i++) {
      const xStart = -half + 3 + hash(i + 90) * (grip0 + half - 30);
      const xEnd = Math.min(grip0 - 1, xStart + 14 + 60 * hash(i + 160));
      const y = -PEN_R * Math.cos(Math.acos(-(hash(i + 20) * 2 - 1) * 0.9));
      c.fillStyle = hash(i) > 0.5 ? `rgba(255, 246, 226, ${0.05 + 0.07 * hash(i + 230)})` : `rgba(84, 64, 34, ${0.04 + 0.06 * hash(i + 300)})`;
      c.fillRect(xStart, y, Math.max(0.5, xEnd - xStart), 0.26);
    }

    // Soft patina patches along the brass barrel.
    for (let i = 0; i < 12; i++) {
      const x = -half + 8 + hash(i + 400) * (grip0 + half - 16);
      const y = -PEN_R * Math.cos(Math.acos(-(hash(i + 410) * 2 - 1) * 0.6));
      const reach = 9 + 16 * hash(i + 420);
      c.save();
      c.translate(x, y);
      c.scale(1, 0.34);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, reach);
      const deep = hash(i + 430) > 0.4;
      g.addColorStop(0, deep ? "rgba(104, 82, 50, 0.1)" : "rgba(255, 244, 222, 0.07)");
      g.addColorStop(1, deep ? "rgba(104, 82, 50, 0)" : "rgba(255, 244, 222, 0)");
      c.fillStyle = g;
      c.fillRect(-reach, -reach, reach * 2, reach * 2);
      c.restore();
    }

    // Walnut knurling rings.
    for (let x = grip0 + 2.4; x < cone0 - 2; x += 1.3) {
      c.fillStyle = "rgba(20, 14, 9, 0.2)";
      c.fillRect(x, -PEN_R, 0.36, PEN_R * 2);
      c.fillStyle = "rgba(190, 168, 142, 0.07)";
      c.fillRect(x + 0.42, -PEN_R, 0.3, PEN_R * 2);
    }

    // Fine machined seam hairlines.
    const seam = (x: number, strength: number) => {
      c.fillStyle = `rgba(70, 52, 26, ${0.42 * strength})`;
      c.fillRect(x, -PEN_R, 0.44, PEN_R * 2);
      c.fillStyle = `rgba(255, 245, 222, ${0.3 * strength})`;
      c.fillRect(x + 0.48, -PEN_R, 0.36, PEN_R * 2);
    };
    seam(-half + 5.6, 0.8);
    seam(-half + 104, 1);
    seam(-half + 106.4, 0.55);
    for (const x of [grip0 - 2.6, cone0]) {
      seam(x - 0.2, 0.9);
      seam(x + 2.4, 0.6);
    }
    seam(half - PEN_POINT - 0.3, 0.7);

    return canvas;
  }

  function paintPen(): void {
    const s = penSprite;
    const ctx = begin(s);
    const a = pen.a;
    const half = PEN_LEN / 2;
    const cone0 = half - PEN_POINT - PEN_CONE;
    const grip0 = cone0 - PEN_GRIP;
    const pitch = pen.pitch;
    const up = pen.lift;
    const theta = pitch * PEN_PITCH_MAX;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    // Height of the point above the paper: none while it writes or rests, PEN_HOVER while it waits.
    const zNib = up * PEN_HOVER;

    // Half-width of the pen at a point along its true length (−half cap .. +half point).
    const radius = (x: number) =>
      x <= cone0 ? PEN_R : x <= half - PEN_POINT ? mix(PEN_R, 1.7, (x - cone0) / PEN_CONE) : mix(1.7, 0.45, (x - (half - PEN_POINT)) / PEN_POINT);
    /**
     * Where a point of the pen is seen, and how much larger than life. x:
     * along its length. r: how far from its axis. phi: where round it, 0 at
     * one edge of the barrel as it is seen, π/2 on its ridge, π at the other
     * edge, and on round its far side.
     *
     * The eye is PEN_EYE above the point of the pen, which so stays at +half
     * at every pitch; what is higher than the point is nearer the eye, and
     * larger. Lying flat the pen is seen square on, like everything else on
     * the table: the round of the barrel counts as height only as the pen is
     * raised. Lifted off the paper, all of it is nearer by the same amount.
     */
    const nearer = PEN_EYE / (PEN_EYE - zNib);
    const see = (x: number, r: number, phi: number): [number, number, number] => {
      const d = half - x;
      const out = r * Math.sin(phi);
      const k = (PEN_EYE / (PEN_EYE - (d * sinT + out * cosT * pitch))) * nearer;
      return [half - (d * cosT - out * sinT) * k, -r * Math.cos(phi) * k, k];
    };
    // The axis and the edge of the barrel there.
    const perspAt = (x: number) => see(x, 0, 0)[2];
    const pxAt = (x: number) => see(x, 0, 0)[0];
    const rAt = (x: number) => radius(x) * perspAt(x);
    // How long an axis unit is on the canvas there, and by how much a fine line is widened to stay a line.
    const foreAt = (x: number) => cosT * perspAt(x);
    const thick = (x: number, least: number) => Math.max(1, least / foreAt(x));
    const ARC = 6;
    /** The near half of the ring round the pen at x, from one edge of the barrel over its ridge to the other. */
    const nearArc = (x: number, back: boolean, c: CanvasRenderingContext2D = ctx): void => {
      const r = radius(x);
      for (let i = 0; i <= ARC; i++) {
        const [px, py] = see(x, r, ((back ? ARC - i : i) / ARC) * Math.PI);
        c.lineTo(px, py);
      }
    };
    /** The surface between the rings at x0 and x1 (x1 nearer the point). */
    const band = (x0: number, x1: number): void => {
      ctx.beginPath();
      nearArc(x1, false);
      nearArc(x0, true);
      ctx.closePath();
    };

    const brass = cylinder(a, theta, [124, 106, 78], [186, 166, 132], [224, 211, 184], 0.36);
    const walnut = cylinder(a, theta, [48, 40, 32], [66, 56, 46], [98, 86, 74], 0.1);
    const steel = cylinder(a, theta, [104, 98, 90], [170, 164, 155], [232, 228, 220], 0.5);
    const clipBrass = cylinder(a, theta, [132, 113, 84], [196, 177, 143], [232, 221, 196], 0.42);
    // Quantize radius to 0.25u buckets so pitched bands reuse a handful of gradients instead of allocating 270 per frame.
    const grads = new Map<Stops, Map<number, CanvasGradient>>();
    const grad = (stops: Stops, r: number) => {
      const q = Math.max(1, Math.round(r * 4));
      const rq = q / 4;
      let byWidth = grads.get(stops);
      if (!byWidth) grads.set(stops, (byWidth = new Map()));
      let g = byWidth.get(q);
      if (!g) {
        g = ctx.createLinearGradient(0, -rq, 0, rq);
        for (const [t, c] of stops) g.addColorStop(t, c);
        byWidth.set(q, g);
      }
      return g;
    };

    // Lying flat, the end of the cap shows its rounded corners. Raised, the
    // corners are a bevel seen in the round: the barrel ends where the bevel
    // begins, and the bevel runs in to the flat end of the cap.
    const raised = smooth(0, 0.35, pitch);
    const corner = 2.6 * (1 - raised);
    const xEnd = -half + PEN_BEVEL.along * raised;
    const endR = PEN_R - PEN_BEVEL.inward * raised;
    const xCap = pxAt(xEnd);
    const rCap = rAt(xEnd);
    const outline = (c: CanvasRenderingContext2D = ctx) => {
      const steps = 28;
      const edge = (i: number, phi: number) => {
        const x = mix(xEnd, cone0, i / steps);
        const [px, py] = see(x, radius(x), phi);
        c.lineTo(px, py);
      };
      c.beginPath();
      c.moveTo(xCap + corner, -rCap);
      for (let i = 1; i <= steps; i++) edge(i, 0);
      const neck = half - PEN_POINT;
      c.lineTo(...(see(neck, radius(neck), 0).slice(0, 2) as [number, number]));
      nearArc(half, false, c);
      c.lineTo(...(see(neck, radius(neck), Math.PI).slice(0, 2) as [number, number]));
      for (let i = steps; i >= 1; i--) edge(i, Math.PI);
      c.lineTo(xCap + corner, rCap);
      // The far half of the ring where the barrel ends.
      const turns = 18;
      for (let i = 0; i <= turns; i++) {
        const [px, py] = see(xEnd, PEN_R, Math.PI * (1 + i / turns));
        const into = Math.abs(py) - (rCap - corner);
        const cut = into > 0 ? corner - Math.sqrt(Math.max(0, corner * corner - into * into)) : 0;
        c.lineTo(px + cut, py);
      }
      c.closePath();
    };

    // Flat on the table, the pen's shadows and surface details are pre-baked once per sprite scale.
    const flat = pitch === 0 && up === 0;
    if (penShades.px !== s.px) {
      penShades.px = s.px;
      penShades.lying = null;
      penShades.clip = null;
      penShades.flatDetail = null;
    }

    // 1. Its shadow — zero per-frame shadowBlur so lifting/writing stays locked at 60 fps.
    const lying = 1 - smooth(0, 0.3, pitch);
    const standing = smooth(0.02, 0.3, pitch);
    if (flat) {
      penShades.lying ??= PEN_LYING.map(([alpha, blur]) => penShade(s.px, alpha, blur, outline));
      PEN_LYING.forEach(([, , reach], i) => {
        ctx.save();
        ctx.translate(SX * reach, SY * reach);
        ctx.rotate(a);
        layPenShade(ctx, penShades.lying![i], s.px);
        ctx.restore();
      });
    } else if (lying > 0 && penShades.lying) {
      // Reuse pre-baked flat shadow sprites with smooth lift offset/spread/fade (zero shadowBlur).
      const liftReaches = [5 + 10.5 * up, 2.3 + 9 * up, 0.65 + 6 * up];
      const liftFades = [1 - 0.3 * up, 1 - 0.52 * up, 1 - up];
      const spreadY = 1 + up * 0.45;
      for (let i = 0; i < penShades.lying.length; i++) {
        const fade = lying * liftFades[i];
        if (fade <= 0.01) continue;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(SX * liftReaches[i], SY * liftReaches[i]);
        ctx.rotate(a);
        ctx.scale(1 + up * 0.04, spreadY);
        layPenShade(ctx, penShades.lying[i], s.px);
        ctx.restore();
      }
    }
    if (standing > 0) {
      // Soft perspective rod shadow using feathered perpendicular gradients (zero shadowBlur).
      const sunX = -LIGHT.x / LIGHT.z;
      const sunY = -LIGHT.y / LIGHT.z;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      const shadowPt = (dist: number) => {
        const x0 = half - dist;
        const z = radius(x0) * (1 - pitch * 0.85) + zNib + dist * sinT;
        const gx = half - dist * cosT;
        return {
          x: gx * cosA + sunX * z,
          y: gx * sinA + sunY * z,
          z,
          r: radius(x0) * (1 + 0.008 * z),
        };
      };
      const slices = 12;
      const capArc = (px: number, py: number, rad: number, tx: number, ty: number, alpha: number) => {
        if (rad <= 0.1 || alpha <= 0.002) return;
        // Semicircle strictly on the +t (outward) half-plane, matching the ribbon's perpendicular Gaussian profile.
        const angT = Math.atan2(ty, tx);
        const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, `rgba(${SHADOW}, ${alpha.toFixed(3)})`);
        g.addColorStop(0.32, `rgba(${SHADOW}, ${(alpha * 0.74).toFixed(3)})`);
        g.addColorStop(0.62, `rgba(${SHADOW}, ${(alpha * 0.34).toFixed(3)})`);
        g.addColorStop(0.84, `rgba(${SHADOW}, ${(alpha * 0.10).toFixed(3)})`);
        g.addColorStop(1, `rgba(${SHADOW}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, rad, angT - Math.PI / 2, angT + Math.PI / 2);
        ctx.closePath();
        ctx.fill();
      };
      for (let i = slices - 1; i >= 0; i--) {
        const p0 = shadowPt((i / slices) * PEN_LEN);
        const p1 = shadowPt(((i + 1) / slices) * PEN_LEN);
        const zm = (p0.z + p1.z) * 0.5;
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const tx = dx / len;
        const ty = dy / len;
        const nx = -ty;
        const ny = tx;
        const blur0 = 1.2 + 0.068 * p0.z;
        const blur1 = 1.2 + 0.068 * p1.z;
        const alpha = (0.31 / (1 + 0.012 * zm)) * standing;
        const mx = (p0.x + p1.x) * 0.5;
        const my = (p0.y + p1.y) * 0.5;
        const w0 = p0.r + blur0 * 1.65;
        const w1 = p1.r + blur1 * 1.65;
        const wm = (w0 + w1) * 0.5;
        if (i === slices - 1) capArc(p1.x, p1.y, w1, tx, ty, alpha);
        const g = ctx.createLinearGradient(mx - nx * wm, my - ny * wm, mx + nx * wm, my + ny * wm);
        g.addColorStop(0, `rgba(${SHADOW}, 0)`);
        g.addColorStop(0.08, `rgba(${SHADOW}, ${(alpha * 0.10).toFixed(3)})`);
        g.addColorStop(0.19, `rgba(${SHADOW}, ${(alpha * 0.34).toFixed(3)})`);
        g.addColorStop(0.34, `rgba(${SHADOW}, ${(alpha * 0.74).toFixed(3)})`);
        g.addColorStop(0.5, `rgba(${SHADOW}, ${alpha.toFixed(3)})`);
        g.addColorStop(0.66, `rgba(${SHADOW}, ${(alpha * 0.74).toFixed(3)})`);
        g.addColorStop(0.81, `rgba(${SHADOW}, ${(alpha * 0.34).toFixed(3)})`);
        g.addColorStop(0.92, `rgba(${SHADOW}, ${(alpha * 0.10).toFixed(3)})`);
        g.addColorStop(1, `rgba(${SHADOW}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(p0.x + nx * w0, p0.y + ny * w0);
        ctx.lineTo(p1.x + nx * w1, p1.y + ny * w1);
        ctx.lineTo(p1.x - nx * w1, p1.y - ny * w1);
        ctx.lineTo(p0.x - nx * w0, p0.y - ny * w0);
        ctx.closePath();
        ctx.fill();
        if (i === 0) capArc(p0.x, p0.y, w0, -tx, -ty, alpha);
      }
      // Where the steel point touches the paper, a soft radial contact speck under it (zero shadowBlur).
      if (zNib < 5) {
        const tip = shadowPt(0);
        const contact = (1 - zNib / 5) * standing;
        const rad = 2.6 + zNib * 0.85;
        const g = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, rad);
        g.addColorStop(0, `rgba(${SHADOW}, ${(0.4 * contact).toFixed(3)})`);
        g.addColorStop(0.45, `rgba(${SHADOW}, ${(0.18 * contact).toFixed(3)})`);
        g.addColorStop(1, `rgba(${SHADOW}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.rotate(a);
    ctx.save();
    outline();
    ctx.clip();

    // 2. Steel point, brass cone, walnut grip and brass barrel.
    if (flat) {
      // Flat pose: exact cylindrical shading in 4 fast rects + 1 cached detail blit (instead of 270 polygons).
      ctx.fillStyle = grad(brass, PEN_R);
      ctx.fillRect(-half - 1, -PEN_R - 1, grip0 + half + 1.5, PEN_R * 2 + 2);
      ctx.fillStyle = grad(walnut, PEN_R);
      ctx.fillRect(grip0, -PEN_R - 1, cone0 - grip0 + 0.5, PEN_R * 2 + 2);
      // Tapered cone & steel tip: 6 short bands so the highlight narrows cleanly toward the nib.
      for (const [segStart, segEnd, stops, steps] of [
        [cone0, half - PEN_POINT, brass, 5],
        [half - PEN_POINT, half, steel, 3],
      ] as const) {
        const step = (segEnd - segStart) / steps;
        for (let i = 0; i < steps; i++) {
          const x0 = segStart + i * step;
          const x1 = x0 + step;
          ctx.fillStyle = grad(stops, radius((x0 + x1) * 0.5));
          ctx.fillRect(x0 - 0.3, -PEN_R - 1, step + 0.6, PEN_R * 2 + 2);
        }
      }
      // Brass collar rings framing the walnut grip (lit with current angle).
      for (const x of [grip0 - 2.6, cone0]) {
        ctx.fillStyle = grad(brass, PEN_R);
        ctx.fillRect(x, -PEN_R - 1, 2.6, PEN_R * 2 + 2);
      }
      penShades.flatDetail ??= buildFlatDetail(s.px);
      const fd = penShades.flatDetail;
      ctx.drawImage(fd, -(half + 2), -(PEN_R + 2), fd.width / s.px, fd.height / s.px);
    } else {
      // Pitched/lifted pose: adaptive perspective bands (~38 instead of 270) with reused gradient buckets.
      const lap = mix(0.25, 1.1, pitch);
      const drawSeg = (xStart: number, xEndSeg: number, stops: Stops, step: number) => {
        for (let x = xEndSeg; x > xStart; x -= step) {
          const x0 = Math.max(xStart, x - step);
          ctx.fillStyle = grad(stops, rAt((x0 + x) * 0.5));
          band(Math.max(-half, x0 - lap), x);
          ctx.fill();
        }
      };
      drawSeg(half - PEN_POINT, half, steel, 3.5);
      drawSeg(cone0, half - PEN_POINT, brass, 5);
      drawSeg(grip0, cone0, walnut, 8);
      drawSeg(-half, grip0, brass, 10);

      // Brushed along its length (reduced count while pitched for crisp look at 60 fps).
      for (let i = 0; i < 28; i++) {
        const xStart = -half + 3 + hash(i + 90) * (grip0 + half - 30);
        const xEndBr = Math.min(grip0 - 1, xStart + 14 + 60 * hash(i + 160));
        const phi = Math.acos(-(hash(i + 20) * 2 - 1) * 0.9);
        const [p0, y0] = see(xStart, radius(xStart), phi);
        const [far, y1, k1] = see(xEndBr, radius(xEndBr), phi);
        const p1 = Math.max(p0 + 0.5, far);
        const wide = 0.26 * k1;
        ctx.fillStyle = hash(i) > 0.5 ? `rgba(255, 246, 226, ${0.05 + 0.07 * hash(i + 230)})` : `rgba(84, 64, 34, ${0.04 + 0.06 * hash(i + 300)})`;
        ctx.beginPath();
        ctx.moveTo(p0, y0);
        ctx.lineTo(p1, y1);
        ctx.lineTo(p1, y1 + wide);
        ctx.lineTo(p0, y0 + wide);
        ctx.closePath();
        ctx.fill();
      }

      // Fine knurling on the walnut: close rings, each with a hair of light on its near side.
      const every = Math.max(2, Math.round(1.1 / foreAt(grip0)));
      let groove = 0;
      for (let x = grip0 + 2.4; x < cone0 - 2; x += 1.3) {
        if (groove++ % every) continue;
        const k = thick(x, 0.55);
        ctx.fillStyle = `rgba(20, 14, 9, ${every > 1 ? 0.3 : 0.2})`;
        band(x, x + 0.36 * k);
        ctx.fill();
        ctx.fillStyle = `rgba(190, 168, 142, ${every > 1 ? 0.11 : 0.07})`;
        band(x + 0.42 * k, x + 0.72 * k);
        ctx.fill();
      }

      // Seams: the end of the cap, where the cap meets the barrel, and the brass rings that hold the grip.
      const seam = (x: number, strength: number) => {
        const k = thick(x, 0.6);
        ctx.fillStyle = `rgba(70, 52, 26, ${0.42 * strength})`;
        band(x, x + 0.44 * k);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 245, 222, ${0.3 * strength})`;
        band(x + 0.48 * k, x + 0.84 * k);
        ctx.fill();
      };
      seam(-half + 5.6, 0.8);
      seam(-half + 104, 1);
      seam(-half + 106.4, 0.55);
      for (const x of [grip0 - 2.6, cone0]) {
        ctx.fillStyle = grad(brass, rAt(x + 1.3));
        band(x, x + 2.6);
        ctx.fill();
        seam(x - 0.2, 0.9);
        seam(x + 2.4, 0.6);
      }
      seam(half - PEN_POINT - 0.3, 0.7);
    }

    // Coffee-stirring immersion: tint the submerged nib into dark espresso, or keep a wet espresso sheen on the tip.
    const dip = clamp(pen.dip, 0, 1);
    const coffee = clamp(pen.coffeeInk, 0, 1);
    if (dip > 0.01) {
      const dipLen = 22 * dip;
      const [sx0] = see(half - dipLen, 0, 0);
      const [sx1] = see(half, 0, 0);
      const sub = ctx.createLinearGradient(sx0, 0, sx1, 0);
      sub.addColorStop(0, "rgba(42, 24, 12, 0)");
      sub.addColorStop(0.28, `rgba(42, 24, 12, ${(0.68 * dip).toFixed(3)})`);
      sub.addColorStop(1, `rgba(28, 15, 7, ${(0.95 * dip).toFixed(3)})`);
      ctx.fillStyle = sub;
      ctx.fillRect(sx0 - 1, -PEN_R - 2, sx1 - sx0 + 4, PEN_R * 2 + 4);
    } else if (coffee > 0.04) {
      const [tx0] = see(half - 8.5, 0, 0);
      const [tx1] = see(half, 0, 0);
      const glaze = ctx.createLinearGradient(tx0, 0, tx1, 0);
      glaze.addColorStop(0, "rgba(104, 58, 24, 0)");
      glaze.addColorStop(0.45, `rgba(104, 58, 24, ${(0.58 * coffee).toFixed(3)})`);
      glaze.addColorStop(1, `rgba(74, 38, 14, ${(0.82 * coffee).toFixed(3)})`);
      ctx.fillStyle = glaze;
      ctx.fillRect(tx0 - 1, -PEN_R - 2, tx1 - tx0 + 3, PEN_R * 2 + 4);
    }

    // 3. The clip: a slim bar of the same brass, sprung from the end of the
    // cap. It stands a little off the barrel along its ridge, and is
    // foreshortened with it; its shadow lies on the cap under it.
    const onRidge = (x: number) => see(x, radius(x) + 1.1 * pitch, Math.PI / 2);
    const [ridge0, , k0] = onRidge(-half + 7.2);
    const [ridge1, , k1] = onRidge(-half + 77.2);
    const w0 = 1.45 * k0;
    const w1 = 1.45 * k1;
    const round = Math.max(0.35, cosT);
    const c0 = ridge0 + w0 * round;
    const c1 = Math.max(c0 + 1, ridge1 - w1 * round);
    const clip = (c: CanvasRenderingContext2D = ctx) => {
      c.beginPath();
      c.moveTo(c0, -w0);
      c.lineTo(c1, -w1);
      c.ellipse(c1, 0, w1 * round, w1, 0, -Math.PI / 2, Math.PI / 2);
      c.lineTo(c0, w0);
      c.ellipse(c0, 0, w0 * round, w0, 0, Math.PI / 2, Math.PI * 1.5);
      c.closePath();
    };
    if (flat) {
      penShades.clip ??= penShade(s.px, 0.3, 1.1, clip);
      // 1.3 units down the light, which lies across the pen as the pen is turned.
      const dx = SX * 1.3;
      const dy = SY * 1.3;
      ctx.save();
      ctx.translate(dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a));
      layPenShade(ctx, penShades.clip, s.px);
      ctx.restore();
    } else {
      // Soft offset clip shadow without per-frame shadowBlur.
      const dx = SX * (1.3 + 0.9 * pitch);
      const dy = SY * (1.3 + 0.9 * pitch);
      ctx.save();
      ctx.translate(dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a));
      clip();
      ctx.fillStyle = `rgba(${SHADOW}, ${(0.24 + 0.06 * pitch).toFixed(3)})`;
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    clip();
    ctx.fillStyle = grad(clipBrass, Math.max(w0, w1));
    ctx.fill();
    const [markX, , markK] = onRidge(-half + 12.4);
    ctx.fillStyle = "rgba(84, 64, 34, 0.3)";
    ctx.fillRect(markX, -1.45 * markK, 0.4, 2.9 * markK);
    const [bossX, , bossK] = onRidge(-half + 74.4);
    ctx.beginPath();
    ctx.arc(bossX, 0, 1.9 * bossK, 0, Math.PI * 2);
    ctx.fillStyle = grad(clipBrass, 1.9 * bossK);
    ctx.fill();

    // 4. The end of the cap: a bevel round a flat end, both turned from the
    // same brass. They are edge on while the pen lies flat, and come into
    // sight as it stands up. The bevel is a short cone from the end of the
    // barrel in to the flat end, drawn facet by facet, each lit as it faces
    // the window; the flat end, nearest the eye, is laid over it, so that
    // on its far side it runs out to the edge and hides the bevel there.
    // A flat face takes the light evenly, and this one is turned from the
    // window: it is a tone darker than the ridge of the barrel.
    if (sinT > 0.03) {
      const along = LIGHT.x * Math.cos(a) + LIGHT.y * Math.sin(a);
      const lean = LIGHT.x * -Math.sin(a) + LIGHT.y * Math.cos(a);
      const top = along * sinT + LIGHT.z * cosT;
      const facing = LIGHT.z * sinT - along * cosT;
      const lit = (diffuse: number, gloss = 0) => {
        const d = clamp(diffuse, 0, 1);
        return `rgb(${[
          [124, 186, 224],
          [106, 166, 211],
          [78, 132, 184],
        ]
          .map(([dark, base, bright]) => {
            const v = d < 0.55 ? mix(dark, base, d / 0.55) : mix(base, bright, (d - 0.55) / 0.45);
            return Math.round(clamp(v + (255 - v) * gloss, 0, 255));
          })
          .join(", ")})`;
      };
      ctx.save();
      ctx.globalAlpha = smooth(0.03, 0.16, sinT);
      ctx.lineJoin = "round";
      const slope = Math.hypot(PEN_BEVEL.along, PEN_BEVEL.inward);
      const facets = 18;
      for (let i = 0; i < facets; i++) {
        const p0 = (i / facets) * Math.PI * 2;
        const p1 = ((i + 1) / facets) * Math.PI * 2;
        const pm = (p0 + p1) / 2;
        // A facet faces out from the pen and, by the slope of the bevel, along it towards the end.
        const out = -Math.cos(pm) * lean + Math.sin(pm) * top;
        const diffuse = (out * PEN_BEVEL.along + facing * PEN_BEVEL.inward) / slope;
        const tone = lit(diffuse, 0.3 * Math.pow(clamp(diffuse, 0, 1), 8));
        ctx.beginPath();
        ctx.lineTo(...(see(xEnd, PEN_R, p0).slice(0, 2) as [number, number]));
        ctx.lineTo(...(see(xEnd, PEN_R, p1).slice(0, 2) as [number, number]));
        ctx.lineTo(...(see(-half, endR, p1).slice(0, 2) as [number, number]));
        ctx.lineTo(...(see(-half, endR, p0).slice(0, 2) as [number, number]));
        ctx.closePath();
        ctx.fillStyle = tone;
        ctx.fill();
        ctx.lineWidth = 0.12;
        ctx.strokeStyle = tone;
        ctx.stroke();
      }
      // The flat end: darkest towards its far edge, where it turns under.
      const turn = Math.atan2(top, -lean);
      const [nx, ny] = see(-half, endR, turn);
      const [fx, fy] = see(-half, endR, turn + Math.PI);
      const face = ctx.createLinearGradient(nx, ny, fx, fy);
      face.addColorStop(0, lit(facing + 0.05));
      face.addColorStop(1, lit(facing - 0.05));
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) ctx.lineTo(...(see(-half, endR, (i / 40) * Math.PI * 2).slice(0, 2) as [number, number]));
      ctx.closePath();
      ctx.fillStyle = face;
      ctx.fill();
      ctx.restore();
    }

    if (dip > 0.01) {
      // Bright warm-caramel meniscus hugging the steel cone where it pierces the coffee mirror.
      const dipX = half - 22 * dip;
      const [mx, , mk] = see(dipX, 0, 0);
      const mr = Math.max(0.9, radius(dipX) * mk);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(mx, 0, mr * 0.42, mr * 1.18, 0, -Math.PI * 0.62, Math.PI * 0.62);
      ctx.lineWidth = 1.35;
      ctx.strokeStyle = `rgba(218, 158, 92, ${(0.62 * dip).toFixed(3)})`;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(mx + 0.3, 0, mr * 0.35, mr * 1.05, 0, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = `rgba(255, 232, 198, ${(0.52 * dip).toFixed(3)})`;
      ctx.stroke();
      ctx.restore();
    } else if (coffee > 0.08) {
      // Tiny gleaming espresso drop clinging to the steel point right after stirring.
      const [nx, , nk] = see(half - 1.2, 0, 0);
      const br = (0.75 + 0.45 * coffee) * nk;
      ctx.beginPath();
      ctx.arc(nx, 0, br, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(88, 46, 18, ${(0.72 * coffee).toFixed(3)})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(nx - br * 0.25, -br * 0.25, br * 0.36, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 236, 206, ${(0.62 * coffee).toFixed(3)})`;
      ctx.fill();
    }

    pen.drawn = a;
    pen.drawnLift = up;
    pen.drawnPitch = pitch;
    pen.drawnDip = dip;
    pen.drawnCoffee = coffee;
  }

  type Body = Pose & { vx: number; vy: number; va: number };

  /** Exact closest parameters (sa, sb) in [-ha..ha] x [-hb..hb] between two 2D line segments. */
  function closestSegSeg(
    ax: number,
    ay: number,
    aux: number,
    auy: number,
    ha: number,
    bx: number,
    by: number,
    bux: number,
    buy: number,
    hb: number,
  ): { sa: number; sb: number; dx: number; dy: number; d: number } {
    const rx = ax - bx;
    const ry = ay - by;
    const e = aux * bux + auy * buy;
    const c = aux * rx + auy * ry;
    const f = bux * rx + buy * ry;
    const denom = 1 - e * e;
    let sa = 0;
    let sb = 0;
    if (denom > 1e-6) {
      sa = clamp((e * f - c) / denom, -ha, ha);
      sb = clamp(e * sa + f, -hb, hb);
      sa = clamp(e * sb - c, -ha, ha);
    } else {
      // Nearly parallel: project segment B endpoints onto A and take midpoint overlap.
      const proj = clamp(-c, -ha, ha);
      sa = proj;
      sb = clamp(e * sa + f, -hb, hb);
    }
    const dx = ax + aux * sa - (bx + bux * sb);
    const dy = ay + auy * sa - (by + buy * sb);
    return { sa, sb, dx, dy, d: Math.hypot(dx, dy) };
  }

  /**
   * Keep both ends of the pen on its oak margin (left or right of the book), inside
   * the window, and resolve true two-way rigid-body collisions against the AirPods
   * case (left) and the stoneware coffee mug (right). When `live` is false (static
   * layout probes via `penRest`), neighboring objects are treated as immovable.
   */
  function penWalls(
    body: Body,
    held: boolean,
    side: "left" | "right" = pen.side,
    audioHeld = false,
    cupHeld = false,
    live = false,
  ): void {
    const x0 = held ? 8 : side === "right" ? Math.min(L.vw - 16, bookRight() + PEN_GAP * L.u) : 8;
    const x1 = held ? L.vw - 8 : side === "right" ? L.vw - 8 : Math.max(16, bookLeft() - PEN_GAP * L.u);
    const b = { x0, x1, y0: 8, y1: L.vh - 8 };
    const inertia = Math.max(1, Math.pow(PEN_LEN * L.u, 2) / 12);
    // If a narrow oak margin pinches an almost-horizontal pen from both sides, nudge it
    // smoothly toward upright so zero-torque wall pushes never jam it horizontally.
    if (!held && b.x1 - b.x0 < PEN_LEN * L.u * 0.96 && Math.abs(Math.sin(body.a)) < 0.28) {
      const sign = Math.sin(body.a) >= 0 ? 1 : -1;
      body.a += sign * 0.08;
    }
    for (const s of [-PEN_LEN / 2, PEN_LEN / 2]) {
      const rx = Math.cos(body.a) * s * L.u;
      const ry = Math.sin(body.a) * s * L.u;
      const px = body.x + rx;
      const py = body.y + ry;
      const walls: Array<[number, number, number]> = [
        [1, 0, b.x0 - px],
        [-1, 0, px - b.x1],
        [0, 1, b.y0 - py],
        [0, -1, py - b.y1],
      ];
      for (const [nx, ny, depth] of walls) {
        if (depth <= 0) continue;
        const cross = rx * ny - ry * nx;
        const k = 1 / (1 + (cross * cross) / inertia);
        // Push the end back in (the pen turns about its middle as it gives way).
        body.x += nx * depth * k;
        body.y += ny * depth * k;
        body.a += (cross * depth * k) / inertia;
        const vn = (body.vx - body.va * ry) * nx + (body.vy + body.va * rx) * ny;
        if (vn < 0) {
          const j = -(held ? 1 : 1.35) * vn * k;
          body.vx += nx * j;
          body.vy += ny * j;
          body.va += (cross * j) / inertia;
          if (live && !held && vn < -150) sound.play("pen");
        }
      }
    }

    const halfPen = (PEN_LEN / 2) * L.u;

    // 1. Two-way capsule-vs-capsule collision with the AirPods Pro case (zero tunneling).
    if (audio.placed && (side === "left" || held)) {
      const { w, h, turn } = AUDIO_BOX;
      const scale = audio.k * L.u;
      const reach = (Math.min(w, h) / 2) * scale + (PEN_R + 1.5) * L.u;
      const spread = (Math.abs(w - h) / 2) * scale;
      const ax = w > h ? Math.cos(turn) : -Math.sin(turn);
      const ay = w > h ? Math.sin(turn) : Math.cos(turn);
      const ux = Math.cos(body.a);
      const uy = Math.sin(body.a);
      const hit = closestSegSeg(body.x, body.y, ux, uy, halfPen, audio.x, audio.y, ax, ay, spread);
      if (hit.d < reach) {
        let nx = hit.dx;
        let ny = hit.dy;
        if (hit.d > 1e-4) {
          nx /= hit.d;
          ny /= hit.d;
        } else {
          // Exact centerline coincidence fallback: push along the pen normal away from relative motion.
          const relVx = body.vx - audio.vx;
          const relVy = body.vy - audio.vy;
          const pnx = -uy;
          const pny = ux;
          const sign = relVx * pnx + relVy * pny >= 0 ? 1 : -1;
          nx = pnx * sign;
          ny = pny * sign;
        }
        const depth = reach - hit.d;
        const rx = ux * hit.sa;
        const ry = uy * hit.sa;
        const cross = rx * ny - ry * nx;
        const invPenLin = held ? 0.55 : 1.0;
        const invPen = invPenLin + (cross * cross) / inertia;
        const invAudio = !live ? 0 : audioHeld ? 0.08 : 0.54;
        const invSum = invPen + invAudio;
        const penShare = depth / invSum;
        body.x += nx * penShare * invPenLin;
        body.y += ny * penShare * invPenLin;
        body.a += ((cross * penShare) / inertia) * 0.92;
        if (invAudio > 0) {
          const ab = audioBounds();
          audio.x = clamp(audio.x - nx * penShare * invAudio, ab.x0, ab.x1);
          audio.y = clamp(audio.y - ny * penShare * invAudio, ab.y0, ab.y1);
          if (!audioHeld) {
            audio.tx = audio.x;
            audio.ty = audio.y;
          }
        }
        const vpX = body.vx - body.va * ry;
        const vpY = body.vy + body.va * rx;
        const rvx = vpX - (live ? audio.vx : 0);
        const rvy = vpY - (live ? audio.vy : 0);
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const e = held || audioHeld ? 0.16 : 0.48;
          const j = (-(1 + e) * vn) / invSum;
          body.vx += nx * j * invPenLin;
          body.vy += ny * j * invPenLin;
          body.va += (cross * j) / inertia;
          if (invAudio > 0) {
            audio.vx -= nx * j * invAudio;
            audio.vy -= ny * j * invAudio;
          }
          // Subtle tangential friction adds organic roll/spin on glancing knocks.
          const tx = -ny;
          const ty = nx;
          const vt = rvx * tx + rvy * ty;
          const jt = clamp(-vt * 0.12, -Math.abs(j) * 0.25, Math.abs(j) * 0.25) / invSum;
          body.va += ((rx * ty - ry * tx) * jt) / inertia;
          if (live && vn < -65 * L.u) {
            // Hinge lid shudders softly on impact (open lid dips & springs back; shut lid micro-chatters).
            const kick = clamp(-vn / (280 * L.u), 0.35, 2.4);
            audio.vel += audio.on ? -kick * 2.1 : kick * 1.1;
            if (clock - audio.hitAt > 0.14) {
              audio.hitAt = clock;
              sound.play(-vn > 210 * L.u ? "lid" : "pen");
            }
          }
        }
      }
    }

    // 2. Two-way capsule-vs-mug collision on the right oak table (pen clinks stoneware & ripples coffee).
    if (cup.placed && !cup.detached && !pen.stirring && (side === "right" || held)) {
      const reach = CUP_R * cup.k * L.u + (PEN_R + 1.5) * L.u;
      const ux = Math.cos(body.a);
      const uy = Math.sin(body.a);
      const at = clamp((cup.x - body.x) * ux + (cup.y - body.y) * uy, -halfPen, halfPen);
      const rx = ux * at;
      const ry = uy * at;
      let nx = body.x + rx - cup.x;
      let ny = body.y + ry - cup.y;
      const d = Math.hypot(nx, ny);
      if (d < reach) {
        if (d > 1e-4) {
          nx /= d;
          ny /= d;
        } else {
          nx = -uy;
          ny = ux;
        }
        const depth = reach - d;
        const cross = rx * ny - ry * nx;
        const invPenLin = held ? 0.55 : 1.0;
        const invPen = invPenLin + (cross * cross) / inertia;
        const invCup = !live ? 0 : cupHeld ? 0.04 : 0.16;
        const invSum = invPen + invCup;
        const share = depth / invSum;
        body.x += nx * share * invPenLin;
        body.y += ny * share * invPenLin;
        body.a += ((cross * share) / inertia) * 0.92;
        if (invCup > 0) {
          const cb = cupBounds();
          cup.x = clamp(cup.x - nx * share * invCup, cb.x0, cb.x1);
          cup.y = clamp(cup.y - ny * share * invCup, cb.y0, cb.y1);
          if (!cupHeld) {
            cup.tx = cup.x;
            cup.ty = cup.y;
          }
        }
        const cupVx = live ? (cupHeld ? cup.vx * L.u * cup.k : cup.slideVx) : 0;
        const cupVy = live ? (cupHeld ? cup.vy * L.u * cup.k : cup.slideVy) : 0;
        const vpX = body.vx - body.va * ry;
        const vpY = body.vy + body.va * rx;
        const vn = (vpX - cupVx) * nx + (vpY - cupVy) * ny;
        if (vn < 0) {
          const e = held || cupHeld ? 0.14 : 0.44;
          const j = (-(1 + e) * vn) / invSum;
          body.vx += nx * j * invPenLin;
          body.vy += ny * j * invPenLin;
          body.va += (cross * j) / inertia;
          if (invCup > 0 && !cupHeld) {
            cup.slideVx -= nx * j * invCup;
            cup.slideVy -= ny * j * invCup;
          }
          if (live && vn < -55 * L.u) {
            const impact = clamp(-vn / (280 * L.u), 0.2, 1.8);
            // Ceramic clink jiggles the dark coffee inside: visible slosh, rim ripple, and rising steam.
            cup.sloshVx += clamp(nx * impact * 42, -90, 90);
            cup.sloshVy += clamp(ny * impact * 42, -90, 90);
            if (clock - cup.clinkAt > 0.18) {
              cup.clinkAt = clock;
              if (cup.ripples.length >= 2) cup.ripples.shift();
              cup.ripples.push({ x: nx * (COFFEE_R - 7), y: ny * (COFFEE_R - 7), at: clock, soft: impact < 0.7 });
              if (!api.reduced()) puff(clock, impact > 0.7);
              sound.play(-vn > 110 * L.u ? "cup" : "pen");
              if (-vn > 340 * L.u && !note.dataset.on) {
                showCupNote(CLINK_NOTES[cup.clinkFlavour++ % CLINK_NOTES.length], 2200);
              }
            }
          }
        }
      }
    }
  }

  /** The pose nearest to a given one (the pen's own, if none is given) in which all of the pen lies on its table. */
  function penRest(from: Pose = pen, side: "left" | "right" = pen.side): Pose {
    const body: Body = { x: from.x, y: from.y, a: from.a, vx: 0, vy: 0, va: 0 };
    for (let i = 0; i < 12; i++) penWalls(body, false, side, false, false, false);
    return { x: body.x, y: body.y, a: body.a };
  }

  /** Where the point of the pen is (CSS px). */
  function penPoint(): { x: number; y: number } {
    const half = (PEN_LEN / 2) * L.u;
    return { x: pen.x + Math.cos(pen.a) * half, y: pen.y + Math.sin(pen.a) * half };
  }

  /** Put the pen down on the table at a pose: carried there in the hand, lowered at the end. */
  function setDown(to: Pose, dur: number): void {
    pen.vx = pen.vy = pen.va = 0;
    const target = { x: to.x, y: to.y, a: pen.a + wrap(to.a - pen.a) };
    if (api.reduced()) {
      Object.assign(pen, target, { lift: 0, pitch: 0, glide: null });
      return;
    }
    pen.glide = { from: { x: pen.x, y: pen.y, a: pen.a }, to: target, lift: pen.lift, pitch: pen.pitch, t: 0, dur };
  }

  /** The drawing of the notes page, while that page lies open. */
  let padCanvas: HTMLCanvasElement | null = null;
  // Where that drawing lies in the window. A page that lies open and at rest
  // does not move, so it is measured once each time the page comes to rest.
  let padRect: DOMRect | null = null;
  function sketchPad(): HTMLCanvasElement | null {
    if (!api.live(site.desk.pen.face)) {
      padRect = null;
      return null;
    }
    if (!padCanvas?.isConnected) {
      padCanvas = root.querySelector<HTMLCanvasElement>(`[data-face="${site.desk.pen.face}"] canvas[data-hold]`);
      padRect = null;
    }
    return padCanvas;
  }
  const padBox = (pad: HTMLCanvasElement) => (padRect ??= pad.getBoundingClientRect());

  /** Lift the point off the paper, if it was writing. */
  function penUp(): void {
    if (!pen.pad) return;
    const p = penPoint();
    nib(pen.pad, { kind: "up", x: p.x, y: p.y, t: performance.now() });
    pen.pad = null;
  }

  function hideHint(): void {
    if (document.activeElement === hint) hint.blur();
    delete hint.dataset.on;
    hint.inert = true;
    hint.setAttribute("aria-hidden", "true");
  }

  function toSketch(): void {
    clearTimeout(pen.hintTimer);
    hideHint();
    api.goToFace(site.desk.pen.face);
  }

  /** Into the hand, to stay there: its point goes where the pointer does. */
  function pickUp(home: Pose & { side?: "left" | "right" }, x: number, y: number): void {
    pen.poised = true;
    pen.home = home;
    pen.glide = null;
    pen.vx = pen.vy = pen.va = 0;
    Object.assign(pen.hand, { x, y, x0: x, y0: y, v: 0 });
    hideHint();
    root.dataset.deskCursor = "write";
  }

  /** Out of the hand: carried back to where it was picked up, and set down there. */
  function putBack(): void {
    if (!pen.poised) return;
    pen.poised = false;
    pen.stirring = false;
    penUp();
    if (grab?.kind === "ink") grab = null;
    delete root.dataset.deskCursor;
    if (pen.home?.side) pen.side = pen.home.side;
    setDown(pen.home ?? penRest(), 0.5);
    pen.home = null;
    wake();
  }

  /* ---------------------------------------------------------------- audio */

  /*
   * The sound switch: an AirPods Pro case on the table left of the book, above
   * the pen. A tap opens or shuts its lid and toggles sound; it is slid about
   * like the cup, and the book moves it out of its way.
   */
  const audioSprite = sprite(AUDIO_SPRITE, "audio");
  // On the table under the pen in the hand, over the petals.
  host.insertBefore(audioSprite.canvas, penSprite.canvas);
  const said = document.createElement("p");
  said.className = "desk-note";
  said.setAttribute("aria-hidden", "true");
  host.append(said);
  const audio = {
    x: 0,
    y: 0,
    tx: 0,
    ty: 0,
    // Tabletop sliding velocity (CSS px/s) from pen impacts or quick release flicks.
    vx: 0,
    vy: 0,
    hitAt: -10,
    placed: false,
    // Life size where the table has room for it, smaller beside a book that leaves less.
    k: 1,
    on: sound.on,
    // 0 off (lid shut) .. 1 on (lid open).
    open: sound.on ? 1 : 0,
    vel: 0,
    drawnOpen: NaN,
    saidTimer: 0,
  };
  const stopListening = sound.subscribe((on) => {
    audio.on = on;
    wake();
  });

  /** The canvas of the switch, addressed in its own units whatever its scale. */
  const audioArt = (canvas: HTMLCanvasElement): Sprite => ({
    canvas,
    ctx: canvas.getContext("2d")!,
    size: AUDIO_SPRITE,
    px: audioSprite.px * audio.k,
  });

  /** Half the width and the height of table the switch covers, as it lies turned (CSS px). */
  function audioHalf(): { hw: number; hh: number } {
    const { w, h, turn } = AUDIO_BOX;
    const c = Math.abs(Math.cos(turn));
    const s = Math.abs(Math.sin(turn));
    const k = (audio.k * L.u) / 2;
    return { hw: (w * c + h * s) * k, hh: (w * s + h * c) * k };
  }

  /** The table it may stand on: left of the book by a strip of oak, and inside the window. */
  function audioBounds(): { x0: number; x1: number; y0: number; y1: number } {
    const { hw, hh } = audioHalf();
    const x0 = 8 + hw;
    // The lid of the case needs table beyond its head to lie open on.
    const y0 = 8 + hh + AIRPODS.rise * audio.k * L.u;
    return { x0, x1: Math.max(x0, bookLeft() - AUDIO_GAP * L.u - hw), y0, y1: Math.max(y0, L.vh - 8 - hh) };
  }

  /** A point of the window in the frame of the switch (units, from its middle). */
  function audioLocal(x: number, y: number): { x: number; y: number } {
    const { turn } = AUDIO_BOX;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const dx = (x - audio.x) / (audio.k * L.u);
    const dy = (y - audio.y) / (audio.k * L.u);
    return { x: dx * c + dy * s, y: -dx * s + dy * c };
  }

  /** The light as it falls on the table, in the frame of a thing turned by `turn`: a unit vector towards the window. */
  const lightIn = (turn: number) => {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const x = LIGHT.x * c + LIGHT.y * s;
    const y = -LIGHT.x * s + LIGHT.y * c;
    const n = Math.hypot(x, y);
    return { x: x / n, y: y / n };
  };
  type Ramp = Array<[number, string]>;
  /** A gradient down the light, from `reach` units towards the window of (cx, cy) to as far beyond it. */
  const downLight = (ctx: CanvasRenderingContext2D, l: { x: number; y: number }, reach: number, ramp: Ramp, cx = 0, cy = 0) => {
    const g = ctx.createLinearGradient(cx + l.x * reach, cy + l.y * reach, cx - l.x * reach, cy - l.y * reach);
    for (const [t, c] of ramp) g.addColorStop(t, c);
    return g;
  };
  const blend = (a: number[], b: number[], t: number) => `rgb(${a.map((v, k) => Math.round(mix(v, b[k], clamp(t, 0, 1)))).join(", ")})`;

  /*
   * The AirPods Pro charging case: a pebble of matte warm-ivory lying on its
   * back, the seam of its lid across it and a pinhole lamp under the seam.
   * Turned on, the lid swings back on the hinge behind it, a little past a
   * right angle. Seen from above, its front first shortens as it tips away;
   * then its hollow comes round to the eye: an ivory lip, and within it the
   * two shallow beds the earbuds lie in. The earbuds themselves reach out of
   * the case over that hollow: two rounded heads, each with its dark vent,
   * and between them the two soft tips, end to end.
   */
  const CASE_ROUND = 20;
  /**
   * How the lid stands at a share of its swing: the exact 3D support function
   * of a capsule-domed AirPods lid (semicircular crown radius = depth/2 over a
   * short straight skirt = hh + seam - crownR) rotating around the rear hinge
   * (y = seam, z = 0) through 0..90°: sleek at mid-swing, never bulging like a
   * sharp-cornered box.
   */
  function lidAt(open: number): { cosT: number; sinT: number; mouth: number; lidTop: number; topR: number } {
    const { seam, depth } = AIRPODS;
    const t = clamp(open, 0, 1.05);
    const angle = Math.min(t, 1) * (Math.PI / 2) + Math.max(0, t - 1) * 0.25;
    const cosT = Math.max(0, Math.cos(angle));
    const sinT = Math.sin(Math.min(angle, Math.PI / 2));
    const mouth = depth * sinT;
    const crownR = depth * 0.5;
    const skirt = AUDIO_BOX.h / 2 + seam - crownR;
    const reach = skirt * cosT + crownR * (1 + sinT);
    return { cosT, sinT, mouth, lidTop: seam - Math.max(mouth, reach), topR: mix(CASE_ROUND, 14, sinT) };
  }

  /*
   * The shadow of the case on the table changes only with the reach of its
   * lid, and softly. So it is blurred once for each of a few steps of the
   * swing and kept, cut to the part of the sprite it can fall on; the lid
   * shut and the lid open are two of those steps, so at rest it is exactly
   * the shadow of the case as it stands. Kept shadows are for one size of
   * sprite: a new size starts again.
   */
  const LID_STEPS = 24;
  const caseShades = { px: 0, width: 0, x: 0, y: 0, w: 0, h: 0, at: new Map<number, HTMLCanvasElement>() };

  /** The shadow of the case with its lid at step q of its swing, and where it goes on the sprite (device px). */
  function caseShade(art: Sprite, q: number): HTMLCanvasElement {
    const { w, h, turn } = AUDIO_BOX;
    const hw = w / 2;
    const hh = h / 2;
    const c = caseShades;
    if (c.px !== art.px || c.width !== art.canvas.width) {
      c.at.clear();
      c.px = art.px;
      c.width = art.canvas.width;
      // All the table the shadow can fall on, whatever the lid does: the case
      // turned as it lies, its lid at its farthest, the reach of the wider
      // blur, and the way down the light.
      const top = AIRPODS.seam - AIRPODS.depth * 1.03;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const [x, y] of [
        [-hw, top],
        [hw, top],
        [hw, hh],
        [-hw, hh],
      ]) {
        x0 = Math.min(x0, x * cos - y * sin);
        x1 = Math.max(x1, x * cos - y * sin);
        y0 = Math.min(y0, x * sin + y * cos);
        y1 = Math.max(y1, x * sin + y * cos);
      }
      const soft = 12 * 2;
      const mid = (art.size / 2) * art.px;
      c.x = clamp(Math.floor(mid + (x0 - soft) * art.px), 0, art.canvas.width);
      c.y = clamp(Math.floor(mid + (y0 - soft) * art.px), 0, art.canvas.height);
      c.w = Math.max(1, clamp(Math.ceil(mid + (x1 + soft + SX * 8) * art.px), 0, art.canvas.width) - c.x);
      c.h = Math.max(1, clamp(Math.ceil(mid + (y1 + soft + SY * 8) * art.px), 0, art.canvas.height) - c.y);
    }
    let canvas = c.at.get(q);
    if (canvas) return canvas;
    canvas = document.createElement("canvas");
    canvas.width = c.w;
    canvas.height = c.h;
    const shade: Sprite = { canvas, ctx: canvas.getContext("2d")!, size: art.size, px: art.px };
    const ctx = shade.ctx;
    const mid = (art.size / 2) * art.px;
    ctx.setTransform(art.px, 0, 0, art.px, mid - c.x, mid - c.y);
    ctx.rotate(turn);
    const { lidTop, topR } = lidAt(q / LID_STEPS);
    /** The whole of it as it lies on the table: the case, and the lid as far as it reaches beyond. */
    const lying = () => {
      ctx.beginPath();
      ctx.roundRect(-hw, lidTop, w, hh - lidTop, [topR, topR, CASE_ROUND, CASE_ROUND]);
    };
    castShadow(shade, `rgba(${SHADOW}, 0.18)`, 12, SX * 8, SY * 8, () => {
      lying();
      ctx.fill();
    });
    castShadow(shade, `rgba(${SHADOW}, 0.38)`, 2.8, SX * 2.4, SY * 2.4, () => {
      lying();
      ctx.fill();
    });
    c.at.set(q, canvas);
    return canvas;
  }

  /*
   * The earbuds do not move: only the lid and its shade pass over them. They
   * are drawn once for a size of sprite, with the soft shadows they throw into
   * the hollow, and laid into the opening of the lid from there.
   */
  let budsLayer: HTMLCanvasElement | null = null;
  let budsPx = 0;

  function buds(art: Sprite): HTMLCanvasElement {
    if (budsLayer && budsPx === art.px && budsLayer.width === art.canvas.width) return budsLayer;
    const canvas = budsLayer ?? document.createElement("canvas");
    canvas.width = art.canvas.width;
    canvas.height = art.canvas.height;
    const layer: Sprite = { canvas, ctx: canvas.getContext("2d")!, size: art.size, px: art.px };
    const ctx = begin(layer);
    const { turn } = AUDIO_BOX;
    const { seam } = AIRPODS;
    const l = lightIn(turn);
    ctx.rotate(turn);
    for (const side of [-1, 1]) {
      const head = () => {
        ctx.beginPath();
        ctx.ellipse(side * 22.0, seam - 5.2, 12.6, 10.6, side * -0.16, 0, Math.PI * 2);
      };
      // The soft silicone tip wraps over the earbud's inner neck and swells
      // into a plump pillowy cushion facing its fellow, sitting cleanly below
      // the glossy head's top crest.
      const tipY = seam - 4.7;
      const tip = () => {
        ctx.beginPath();
        ctx.moveTo(side * 12.6, tipY - 4.8);
        ctx.bezierCurveTo(side * 9.8, tipY - 5.9, side * 5.2, tipY - 5.7, side * 3.1, tipY - 4.0);
        ctx.bezierCurveTo(side * 1.9, tipY - 2.4, side * 1.9, tipY + 2.4, side * 3.1, tipY + 4.0);
        ctx.bezierCurveTo(side * 5.2, tipY + 5.7, side * 9.8, tipY + 5.9, side * 12.6, tipY + 4.8);
        ctx.quadraticCurveTo(side * 14.0, tipY, side * 12.6, tipY - 4.8);
        ctx.closePath();
      };
      castShadow(layer, `rgba(${SHADOW}, 0.28)`, 3, SX * 2.4, SY * 2.4, () => {
        head();
        ctx.fill();
        tip();
        ctx.fill();
      });
      // 1. The earbud head first: gloss warm-white pebble rising above the tip.
      const gx = side * 22.0 + l.x * 5;
      const gy = seam - 6.4 + l.y * 5;
      const skin = ctx.createRadialGradient(gx, gy, 0.5, side * 22.0, seam - 4.4, 15.5);
      skin.addColorStop(0, "#ffffff");
      skin.addColorStop(0.45, "#f7f3eb");
      skin.addColorStop(1, "#cdc2b0");
      head();
      ctx.fillStyle = skin;
      ctx.fill();
      ctx.lineWidth = 0.35;
      ctx.strokeStyle = "rgba(124, 102, 76, 0.32)";
      ctx.stroke();
      // Its dark acoustic vent set aslant near the upper-outer crest.
      ctx.beginPath();
      ctx.ellipse(side * 23.6, seam - 10.6, 3.1, 1.55, side * -0.58, 0, Math.PI * 2);
      ctx.fillStyle = "#2a1f18";
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(side * 23.6 + l.x * 0.45, seam - 10.6 + l.y * 0.45, 1.4, 0.45, side * -0.58, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 244, 228, 0.16)";
      ctx.fill();
      // Soft collar shadow where the silicone cuff wraps onto the glossy neck.
      ctx.save();
      head();
      ctx.clip();
      castShadow(layer, `rgba(${SHADOW}, 0.22)`, 1.6, side * 0.9, 0.3, () => {
        tip();
        ctx.fill();
      });
      ctx.restore();
      // 2. The matte silicone ear tip drawn OVER the neck so its cuff hugs the head cleanly.
      const cushion = ctx.createRadialGradient(side * 8.2 + l.x * 2.2, tipY - 2.2 + l.y * 1.5, 0.6, side * 7.8, tipY + 0.4, 9.2);
      cushion.addColorStop(0, "#fdfaf3");
      cushion.addColorStop(0.42, "#f3ece0");
      cushion.addColorStop(0.8, "#e3d9c8");
      cushion.addColorStop(1, "#cbbda9");
      tip();
      ctx.fillStyle = cushion;
      ctx.fill();
      ctx.lineWidth = 0.32;
      ctx.strokeStyle = "rgba(124, 104, 80, 0.28)";
      ctx.stroke();
      // Soft recessed acoustic mouth dimple tucked inside the rolled inner silicone lip.
      const mouthX = side * 3.2;
      const dimple = ctx.createRadialGradient(mouthX - side * 0.35, tipY, 0.2, mouthX, tipY, 3.3);
      dimple.addColorStop(0, "rgba(138, 122, 102, 0.42)");
      dimple.addColorStop(0.6, "rgba(176, 160, 140, 0.22)");
      dimple.addColorStop(1, "rgba(235, 226, 212, 0)");
      ctx.beginPath();
      ctx.ellipse(mouthX, tipY, 1.05, 3.0, 0, 0, Math.PI * 2);
      ctx.fillStyle = dimple;
      ctx.fill();
    }
    budsLayer = canvas;
    budsPx = art.px;
    return canvas;
  }

  function paintAirpods(art: Sprite, open: number, on: number): void {
    const { ctx } = art;
    const { w, h, turn } = AUDIO_BOX;
    const hw = w / 2;
    const hh = h / 2;
    const { seam, depth } = AIRPODS;
    const round = CASE_ROUND;
    const l = lightIn(turn);
    const { cosT, sinT, mouth, lidTop, topR } = lidAt(open);
    const shell = () => {
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, w, h, round);
    };
    const line = (x0: number, y: number, x1: number) => {
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
    };
    // Its shadow on the table, as kept for the nearest step of the lid's swing; past the upright the lid reaches no farther.
    const shade = caseShade(art, Math.round(clamp(open, 0, 1) * LID_STEPS));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(shade, caseShades.x, caseShades.y);
    ctx.restore();
    ctx.rotate(turn);

    const pebble = () => {
      shell();
      ctx.fillStyle = downLight(ctx, l, 50, [
        [0, "#fefcf8"],
        [0.5, "#f6f1e7"],
        [1, "#e0d7c7"],
      ]);
      ctx.fill();
      ctx.save();
      shell();
      ctx.clip();
      // It rounds away at its edge: darker there, and most on the side away from the window.
      ctx.translate(l.x * 3, l.y * 3);
      ctx.strokeStyle = "rgba(112, 90, 62, 0.024)";
      for (let i = 1; i <= 7; i++) {
        ctx.lineWidth = i * 2.6;
        shell();
        ctx.stroke();
      }
      ctx.translate(-l.x * 3, -l.y * 3);
      // Matte: the window shows on it as a broad soft light, not as a glint.
      const bx = l.x * 20;
      const by = l.y * 14;
      const bloom = ctx.createRadialGradient(bx, by, 0, bx, by, 24);
      bloom.addColorStop(0, "rgba(255, 255, 252, 0.8)");
      bloom.addColorStop(1, "rgba(255, 255, 252, 0)");
      ctx.fillStyle = bloom;
      ctx.fillRect(-hw, -hh, w, h);
      ctx.restore();
      ctx.beginPath();
      ctx.roundRect(-hw + 0.7, -hh + 0.7, w - 1.4, h - 1.4, round - 0.7);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = downLight(ctx, l, 50, [
        [0, "rgba(255, 255, 253, 0.9)"],
        [0.4, "rgba(255, 255, 253, 0)"],
        [1, "rgba(255, 255, 253, 0)"],
      ]);
      ctx.stroke();
      shell();
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = "rgba(124, 102, 76, 0.36)";
      ctx.stroke();
    };

    // 1. The outer dome of the lid, behind its open mouth: drawn as one continuous
    // rounded shell from lidTop down to the seam so it smoothly merges into the
    // closed pebble at 0° and tucks flush behind the open rim at 90° with no
    // floating corners or double-lid gap.
    if (cosT > 0.005) {
      const botR = Math.min(14 * sinT, Math.max(0, (seam - lidTop) * 0.45));
      const dome = () => {
        ctx.beginPath();
        ctx.roundRect(-hw, lidTop, w, seam - lidTop + (sinT < 0.01 ? 1 : 0), [topR, topR, botR, botR]);
      };
      ctx.save();
      dome();
      ctx.clip();
      ctx.fillStyle = downLight(
        ctx,
        l,
        50,
        [
          [0, "#fefcf8"],
          [0.5, "#f6f1e7"],
          [1, "#e0d7c7"],
        ],
        0,
        (lidTop + seam) * 0.5,
      );
      ctx.fillRect(-hw, lidTop, w, seam - lidTop + 2);
      // Soft edge rounding like pebble(), scaled cleanly to the lid's present shape.
      ctx.translate(l.x * 3, l.y * 3);
      ctx.strokeStyle = "rgba(112, 90, 62, 0.024)";
      for (let i = 1; i <= 7; i++) {
        ctx.lineWidth = i * 2.6;
        dome();
        ctx.stroke();
      }
      ctx.translate(-l.x * 3, -l.y * 3);
      const bx = l.x * 20;
      const by = (lidTop + seam) * 0.5 + l.y * 10;
      const bloom = ctx.createRadialGradient(bx, by, 0, bx, by, 24);
      bloom.addColorStop(0, `rgba(255, 255, 252, ${0.8 * cosT})`);
      bloom.addColorStop(1, "rgba(255, 255, 252, 0)");
      ctx.fillStyle = bloom;
      ctx.fillRect(-hw, lidTop, w, seam - lidTop + 2);
      // Gently shades darker as the lid's outer face tips away from the window.
      if (sinT > 0.01) {
        ctx.fillStyle = `rgba(112, 90, 62, ${0.18 * sinT})`;
        ctx.fillRect(-hw, lidTop, w, seam - lidTop + 2);
      }
      ctx.restore();
      // Crisp inner highlight & outer contour along the rounded dome.
      ctx.beginPath();
      ctx.roundRect(-hw + 0.7, lidTop + 0.7, w - 1.4, Math.max(0.5, seam - lidTop - 0.7), [
        Math.max(0, topR - 0.7),
        Math.max(0, topR - 0.7),
        Math.max(0, botR - 0.7),
        Math.max(0, botR - 0.7),
      ]);
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = downLight(
        ctx,
        l,
        46,
        [
          [0, `rgba(255, 255, 253, ${0.85 * cosT})`],
          [0.45, "rgba(255, 255, 253, 0)"],
          [1, "rgba(255, 255, 253, 0)"],
        ],
        0,
        (lidTop + seam) * 0.5,
      );
      ctx.stroke();
      dome();
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = "rgba(124, 102, 76, 0.36)";
      ctx.stroke();
    }

    // 2. The hollow of the lid, from its front edge (above) back to the hinge at
    // the seam: drawn at its full depth, and seen as shallow as the angle makes it.
    if (mouth > 0.3) {
      ctx.save();
      ctx.translate(0, seam - mouth);
      ctx.scale(1, mouth / depth);
      const lip = () => {
        ctx.beginPath();
        ctx.roundRect(-hw, 0, w, depth, 14);
      };
      lip();
      ctx.fillStyle = downLight(
        ctx,
        l,
        46,
        [
          [0, "#fdfbf6"],
          [0.5, "#f3ede2"],
          [1, "#dcd2c1"],
        ],
        0,
        depth / 2,
      );
      ctx.fill();
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = "rgba(124, 102, 76, 0.34)";
      ctx.stroke();
      // Within the lip the lid is hollow: its wall on the side of the window is in its own shade, the far wall lit.
      const well = () => {
        ctx.beginPath();
        ctx.roundRect(-hw + 2.9, 2.7, w - 5.8, depth - 5.4, 11.4);
      };
      well();
      ctx.fillStyle = downLight(
        ctx,
        l,
        42,
        [
          [0, "#d9cfbf"],
          [0.3, "#ece5d9"],
          [1, "#f8f4ec"],
        ],
        0,
        depth / 2,
      );
      ctx.fill();
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = downLight(
        ctx,
        l,
        42,
        [
          [0, "rgba(120, 98, 72, 0.4)"],
          [0.5, "rgba(120, 98, 72, 0.08)"],
          [1, "rgba(255, 255, 252, 0.9)"],
        ],
        0,
        depth / 2,
      );
      ctx.stroke();
      // The two beds: shallow ovals pressed into the floor of the lid.
      for (const side of [-1, 1]) {
        const cx = side * 19.4;
        const cy = depth / 2 + 0.3;
        const bed = () => {
          ctx.beginPath();
          ctx.ellipse(cx, cy, 15, 9.3, 0, 0, Math.PI * 2);
        };
        bed();
        ctx.fillStyle = downLight(
          ctx,
          l,
          15,
          [
            [0, "#cfc4b3"],
            [0.4, "#e6ded1"],
            [1, "#f9f6ef"],
          ],
          cx,
          cy,
        );
        ctx.fill();
        ctx.lineWidth = 0.4;
        ctx.strokeStyle = downLight(
          ctx,
          l,
          15,
          [
            [0, "rgba(120, 98, 72, 0.3)"],
            [1, "rgba(255, 255, 252, 0.7)"],
          ],
          cx,
          cy,
        );
        ctx.stroke();
      }
      ctx.restore();

      // 3. The earbuds, emerging cleanly inside the rounded opening of the lid
      // hollow so the closing rim smoothly tucks over them with a soft lip shade.
      ctx.save();
      ctx.beginPath();
      const clipTop = seam - mouth + 2.2 * sinT;
      const clipH = Math.max(0.1, seam + 0.4 - clipTop);
      const clipR = Math.min(11.4, clipH * 0.5);
      ctx.roundRect(-hw + 2.6, clipTop, w - 5.2, clipH, [clipR, clipR, 0, 0]);
      ctx.clip();
      // The earbuds as buds() drew them, pixel for pixel: the opening of the lid shows what it lets through.
      const layer = buds(art);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
      // Soft shadow cast by the closing lid rim down onto the earbuds as it closes over them.
      if (cosT > 0.05) {
        const lidShade = ctx.createLinearGradient(0, clipTop, 0, clipTop + 5.5);
        lidShade.addColorStop(0, `rgba(74, 56, 36, ${0.34 * cosT})`);
        lidShade.addColorStop(1, "rgba(74, 56, 36, 0)");
        ctx.fillStyle = lidShade;
        ctx.fillRect(-hw, clipTop, w, 5.5);
      }
      // Where they go down into the case, its edge shades them.
      const sunk = ctx.createLinearGradient(0, seam - 3.2, 0, seam);
      sunk.addColorStop(0, "rgba(96, 76, 52, 0)");
      sunk.addColorStop(1, "rgba(96, 76, 52, 0.3)");
      ctx.fillStyle = sunk;
      ctx.fillRect(-hw, seam - 3.2, w, 3.6);
      ctx.restore();
    }

    // 4. The case below the seam (and at fully shut, the whole seamless pebble).
    ctx.save();
    ctx.beginPath();
    ctx.rect(-hw - 2, seam, w + 4, hh - seam + 2);
    ctx.clip();
    pebble();
    ctx.restore();

    const ends = (rgb: string, alpha: number) => {
      const g = ctx.createLinearGradient(-hw, 0, hw, 0);
      g.addColorStop(0, `rgba(${rgb}, 0)`);
      g.addColorStop(0.07, `rgba(${rgb}, ${alpha})`);
      g.addColorStop(0.93, `rgba(${rgb}, ${alpha})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      return g;
    };
    // Shut, the seam is a hairline with a hair of light under it. Open, the
    // case ends there in a clean edge that catches the light.
    const shut = clamp(1 - mouth / 1.2, 0, 1);
    ctx.lineWidth = 0.45;
    ctx.strokeStyle = shut > 0 ? ends("128, 106, 82", 0.58) : "rgba(124, 102, 76, 0.42)";
    line(-hw + (shut > 0 ? 0 : 0.3), seam, hw - (shut > 0 ? 0 : 0.3));
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = ends("255, 255, 252", 0.85);
    line(-hw, seam + 0.55, hw);

    // The pinhole lamp on the front of the case: a small warm amber while the sound is on.
    const lit = clamp(on, 0, 1);
    const lampY = seam + 12;
    if (lit > 0) {
      const halo = ctx.createRadialGradient(0, lampY, 0.5, 0, lampY, 6);
      halo.addColorStop(0, `rgba(255, 160, 76, ${0.48 * lit})`);
      halo.addColorStop(1, "rgba(255, 144, 64, 0)");
      ctx.fillStyle = halo;
      ctx.fillRect(-6, lampY - 6, 12, 12);
    }
    const lens = ctx.createRadialGradient(-0.2, lampY - 0.2, 0.1, 0, lampY, 1);
    lens.addColorStop(0, blend([176, 160, 140], [255, 242, 216], lit));
    lens.addColorStop(1, blend([150, 132, 110], [240, 138, 60], lit));
    ctx.beginPath();
    ctx.arc(0, lampY, 1, 0, Math.PI * 2);
    ctx.fillStyle = lens;
    ctx.fill();
    ctx.lineWidth = 0.25;
    ctx.strokeStyle = "rgba(110, 90, 66, 0.4)";
    ctx.stroke();
  }

  function paintAudio(): void {
    const s = audioArt(audioSprite.canvas);
    begin(s);
    paintAirpods(s, audio.open, audio.open);
    audio.drawnOpen = audio.open;
  }

  /** The brief sound: on / off note beside the case (below it, or above near the bottom edge). */
  function placeAudioType(): void {
    const { hh } = audioHalf();
    const lo = 6;
    const hi = Math.max(lo, bookLeft() - 6 * L.u);
    const half = said.offsetWidth / 2;
    const left = clamp(audio.x, lo + half, Math.max(lo + half, hi - half)) - half;
    const head = hh + AIRPODS.rise * audio.k * L.u;
    const under = audio.y + hh + 2 * L.u;
    const saidY = under + said.offsetHeight <= L.vh - 4 ? under : audio.y - head - 2 * L.u - said.offsetHeight;
    said.style.transform = `translate(${left.toFixed(1)}px, ${saidY.toFixed(1)}px)`;
  }

  /** A tap on the case: the sound goes on or off, and a note says which. */
  function tapAudio(): void {
    sound.toggle();
    said.textContent = sound.on ? site.profile.sound.on : site.profile.sound.off;
    placeAudioType();
    said.dataset.on = "1";
    clearTimeout(audio.saidTimer);
    audio.saidTimer = window.setTimeout(() => delete said.dataset.on, 2400);
    wake();
  }

  /** Size the case to the table, keep it on the table, and draw it. */
  function layAudio(): void {
    const { w, h, turn } = AUDIO_BOX;
    const wide = w * Math.abs(Math.cos(turn)) + h * Math.abs(Math.sin(turn));
    const room = (L.cx - L.W) / L.u - RIM - AUDIO_GAP - 8 / L.u;
    audio.k = clamp(room / wide, 0.62, 1);
    audioSprite.size = AUDIO_SPRITE * audio.k;
    fit(audioSprite);
    const b = audioBounds();
    audio.tx = clamp(audio.tx, b.x0, b.x1);
    audio.ty = clamp(audio.ty, b.y0, b.y1);
    audio.x = audio.tx;
    audio.y = audio.ty;
    audio.vx = 0;
    audio.vy = 0;
    place(audioSprite, audio.x, audio.y);
    paintAudio();
    placeAudioType();
  }

  /**
   * A petal does not lie under the switch: it is moved off by the nearest
   * side that leaves it on the table. Returns whether it was moved.
   */
  function petalOff(p: Petal): boolean {
    if (!audio.placed) return false;
    const { w, h, turn } = AUDIO_BOX;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const at = audioLocal(p.x, p.y);
    const hw = w / 2 + 11 / audio.k;
    const hh = h / 2 + 11 / audio.k;
    if (Math.abs(at.x) >= hw || Math.abs(at.y) >= hh) return false;
    const m = PETAL_GAP * L.u;
    const ways: Array<[number, number, number]> = [
      [-1, 0, hw + at.x],
      [1, 0, hw - at.x],
      [0, -1, hh + at.y],
      [0, 1, hh - at.y],
    ];
    ways.sort((a, b) => a[2] - b[2]);
    for (const [ux, uy, far] of ways) {
      const wx = ux * c - uy * s;
      const wy = ux * s + uy * c;
      const x = p.x + wx * far * audio.k * L.u;
      const y = p.y + wy * far * audio.k * L.u;
      if (x < m || x > L.vw - m || y < m || y > L.vh - m || (x > bookLeft() - m && x < bookRight() + m)) continue;
      // It is left lying against that side, with no more than a nudge away from it.
      p.x = x;
      p.y = y;
      p.vx = wx * 6 * L.u;
      p.vy = wy * 6 * L.u;
      return true;
    }
    return false;
  }

  /* --------------------------------------------------------------- petals */

  type Petal = {
    sprite: Sprite;
    x: number;
    y: number;
    a: number;
    vx: number;
    vy: number;
    va: number;
    tone: number;
    scale: number;
    drawn: number;
    fx: number;
    fy: number;
    /** Its shadow as it lies unturned (see petalShade), for the sprite as it is sized now. */
    shade: HTMLCanvasElement | null;
  };
  // Eight fallen cherry petals scattered across the sunlit oak beside the book, clear of the sound switch and its small type.
  const petals: Petal[] = [
    { fx: 0.13, fy: 0.08, a: 0.7, tone: 0, scale: 1.06 },
    { fx: 0.78, fy: 0.4, a: 2.55, tone: 0.9, scale: 0.92 },
    { fx: 0.34, fy: 0.34, a: -1.15, tone: 0.4, scale: 0.85 },
    { fx: 0.2, fy: 0.6, a: 1.75, tone: 1, scale: 0.98 },
    { fx: 0.72, fy: 0.87, a: -2.4, tone: 0.3, scale: 0.88 },
    { fx: -0.24, fy: 0.35, a: 1.2, tone: 0.75, scale: 0.9 },
    { fx: -0.62, fy: 0.73, a: -0.58, tone: 0.2, scale: 1.05 },
    { fx: -0.3, fy: 0.91, a: -1.9, tone: 0.5, scale: 0.95 },
  ].map((p, i) => ({
    ...p,
    sprite: sprite(72, `petal${i}`),
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    va: 0,
    drawn: NaN,
    shade: null as HTMLCanvasElement | null,
  }));
  // Petals lie flat on the wood, under the coaster, the tall ceramic cup and the pen.
  for (const p of petals) host.insertBefore(p.sprite.canvas, coasterSprite.canvas);
  let petalsPlaced = false;

  const petalShape = (ctx: CanvasRenderingContext2D, len: number, wide: number) => {
    ctx.beginPath();
    ctx.moveTo(0, len / 2);
    ctx.bezierCurveTo(wide * 0.95, len * 0.28, wide * 1.05, -len * 0.28, wide * 0.3, -len / 2);
    ctx.quadraticCurveTo(0, -len * 0.38, -wide * 0.3, -len / 2);
    ctx.bezierCurveTo(-wide * 1.05, -len * 0.28, -wide * 0.95, len * 0.28, 0, len / 2);
    ctx.closePath();
  };

  /**
   * The soft shadow of a petal, as it lies unturned: blurred once for a size
   * of sprite. A blurred shape turned is the turned shape blurred, so a petal
   * that turns in the air of the room lays this down turned with it, down
   * the light, and nothing is blurred again while it moves.
   */
  function petalShade(p: Petal): HTMLCanvasElement {
    const s = p.sprite;
    if (p.shade && p.shade.width === s.canvas.width) return p.shade;
    const canvas = p.shade ?? document.createElement("canvas");
    canvas.width = s.canvas.width;
    canvas.height = s.canvas.height;
    const shade: Sprite = { canvas, ctx: canvas.getContext("2d")!, size: s.size, px: s.px };
    const ctx = begin(shade);
    castShadow(shade, `rgba(${SHADOW}, 0.34)`, 2.4, 0, 0, () => {
      petalShape(ctx, PETAL_LEN * p.scale, 9.4 * p.scale);
      ctx.fill();
    });
    p.shade = canvas;
    return canvas;
  }

  function paintPetal(p: Petal): void {
    const s = p.sprite;
    const shade = petalShade(p);
    const ctx = begin(s);
    const len = PETAL_LEN * p.scale;
    const wide = 9.4 * p.scale;
    const shape = () => petalShape(ctx, len, wide);
    // A petal curls a little off the table, so its shadow stands clear of it.
    ctx.save();
    ctx.translate(SX * 2, SY * 2);
    ctx.rotate(p.a);
    ctx.drawImage(shade, -s.size / 2, -s.size / 2, s.size, s.size);
    ctx.restore();
    ctx.rotate(p.a);
    const wash = ctx.createLinearGradient(0, len / 2, 0, -len / 2);
    const warm = (a: number[], b: number[]) => a.map((v, k) => Math.round(mix(v, b[k], p.tone)));
    const foot = warm([231, 212, 198], [226, 204, 190]);
    const tip = warm([239, 228, 214], [243, 234, 222]);
    wash.addColorStop(0, `rgba(${foot[0]}, ${foot[1]}, ${foot[2]}, 0.97)`);
    wash.addColorStop(0.5, `rgba(${Math.round((foot[0] + tip[0]) / 2)}, ${Math.round((foot[1] + tip[1]) / 2)}, ${Math.round((foot[2] + tip[2]) / 2)}, 0.95)`);
    wash.addColorStop(1, `rgba(${tip[0]}, ${tip[1]}, ${tip[2]}, 0.96)`);
    shape();
    ctx.fillStyle = wash;
    ctx.fill();
    ctx.save();
    shape();
    ctx.clip();
    // Veins from the foot of the petal, and the lift of its lit edge.
    ctx.lineWidth = 0.3;
    ctx.strokeStyle = "rgba(170, 134, 112, 0.32)";
    for (let k = -3; k <= 3; k++) {
      ctx.beginPath();
      ctx.moveTo(0, len / 2 - 1);
      ctx.quadraticCurveTo(k * wide * 0.2, 0, k * wide * 0.3, -len * (0.44 - Math.abs(k) * 0.03));
      ctx.stroke();
    }
    // The side turned to the window is brighter; the other falls into its own shade.
    const lean = LIGHT.x * Math.cos(p.a) + LIGHT.y * Math.sin(p.a);
    const tilt = ctx.createLinearGradient(-wide, 0, wide, 0);
    tilt.addColorStop(0, lean < 0 ? `rgba(255, 252, 246, ${-lean * 0.5})` : `rgba(120, 84, 60, ${lean * 0.3})`);
    tilt.addColorStop(0.5, "rgba(255, 252, 246, 0)");
    tilt.addColorStop(1, lean < 0 ? `rgba(120, 84, 60, ${-lean * 0.3})` : `rgba(255, 252, 246, ${lean * 0.5})`);
    ctx.fillStyle = tilt;
    ctx.fillRect(-wide * 1.2, -len / 2, wide * 2.4, len);
    ctx.restore();
    ctx.lineWidth = 0.35;
    ctx.strokeStyle = "rgba(168, 132, 110, 0.45)";
    shape();
    ctx.stroke();
    p.drawn = p.a;
  }

  /**
   * Keep a petal on the table: inside the window, outside the book. One
   * that the book reaches is moved on by its edge, and drifts a little
   * farther on the air the page pushes ahead of it. Nor does it lie under the
   * sound switch. Returns whether it was moved.
   */
  function petalWalls(p: Petal): boolean {
    const off = petalOff(p);
    const m = PETAL_GAP * L.u;
    if (p.x < m) (p.x = m), (p.vx = Math.abs(p.vx) * 0.3);
    if (p.x > L.vw - m) (p.x = L.vw - m), (p.vx = -Math.abs(p.vx) * 0.3);
    if (p.y < m) (p.y = m), (p.vy = Math.abs(p.vy) * 0.3);
    if (p.y > L.vh - m) (p.y = L.vh - m), (p.vy = -Math.abs(p.vy) * 0.3);
    const x0 = bookLeft() - m;
    const x1 = bookRight() + m;
    if (p.x <= x0 || p.x >= x1) return off;
    const toLeft = p.x - x0 < x1 - p.x;
    p.x = toLeft ? x0 : x1;
    p.vx = (toLeft ? -1 : 1) * Math.max(Math.abs(p.vx) * 0.3, 34 * L.u);
    if (Math.abs(p.va) < 0.3) p.va += (hash(p.fx * 31 + clock) - 0.5) * 1.6;
    return true;
  }

  /* ----------------------------------------------------------------- slip */

  const port = document.createElement("div");
  port.className = "slip-port";
  port.dataset.tucked = "1";
  port.inert = true;
  port.setAttribute("aria-hidden", "true");
  const slip = document.createElement("button");
  slip.type = "button";
  slip.className = "slip";
  slip.tabIndex = -1;
  slip.setAttribute("aria-expanded", "false");
  const paper = document.createElement("span");
  paper.className = "slip-paper";
  let slipQuoteEl!: HTMLSpanElement;
  let slipLineIdx = Math.floor(Math.random() * site.desk.slip.lines.length);
  let slipOpened = false;
  {
    // Torn from the roll: a fine sawtooth along the head and the foot.
    const teeth = 26;
    const pts: string[] = [];
    for (let i = 0; i <= teeth; i++) pts.push(`${((i / teeth) * 100).toFixed(2)}% ${i % 2 ? "0" : "1.1%"}`);
    for (let i = teeth; i >= 0; i--) pts.push(`${((i / teeth) * 100).toFixed(2)}% ${i % 2 ? "100%" : "98.9%"}`);
    paper.style.clipPath = `polygon(${pts.join(", ")})`;
    const d = site.desk.slip;
    const now = new Date();
    const h = now.getHours();
    const title = h >= 5 && h < 12 ? d.title.morning : h >= 12 && h < 18 ? d.title.afternoon : h >= 18 && h < 22 ? d.title.evening : d.title.night;
    const hhmm = `${String(h).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const line = (cls: string, text: string) => {
      const el = document.createElement("span");
      el.className = cls;
      el.textContent = text;
      paper.appendChild(el);
      return el;
    };
    line("slip-title", title);
    line("slip-rule", "");
    line("slip-row", `${d.arrived}  ${hhmm}`);
    line("slip-rule", "");
    for (const item of d.items) line("slip-row", item);
    line("slip-rule", "");
    slipQuoteEl = line("slip-quote", d.lines[slipLineIdx]);
    line("slip-total", d.total);
    line("slip-tab", d.tab);
  }
  // The book's cast shadow on the receipt lives inside .slip-paper (clipped by its
  // exact sawtooth polygon and moving left edge) and counter-translates with the same
  // easing as .slip so it stays locked to the book's right fore-edge on every frame.
  const shade = document.createElement("span");
  shade.className = "slip-shade";
  shade.setAttribute("aria-hidden", "true");
  paper.appendChild(shade);
  slip.appendChild(paper);
  port.append(slip);
  // Under everything else on the table: the cup may stand on it.
  host.prepend(port);
  const slipState = {
    out: false,
    right: null as number | null,
    shownRight: NaN,
    lift: NaN,
    tucked: true,
    scale: 1,
    drag: null as null | { id: number; x0: number; moved: boolean },
  };
  /**
   * Build a CSS multiply gradient matching shaders.ts's dropShadow(dx, lift) at the
   * book's right fore-edge so the seam blends continuously with the WebGL oak shadow.
   */
  function updateSlipShade(rawLift: number): void {
    const lift = Math.round(clamp(rawLift, 0, 1) * 20) / 20;
    if (lift === slipState.lift) return;
    slipState.lift = lift;
    const erf = (x: number): number => {
      const s = x < 0 ? -1 : 1;
      const a = Math.abs(x);
      let t = 1 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
      t *= t;
      return s - s / (t * t);
    };
    const box1d = (dx: number, sigma: number) => 0.5 * (1 - erf(dx / (sigma * Math.SQRT2)));
    const toSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
    const far = 0.6 + 0.6 * lift;
    const near = 0.5 + 0.9 * lift;
    const bleed = 3; // matches .slip-shade's -3u left margin
    const total = 42; // matches .slip-shade's 42u width
    const colorAt = (dx: number): string => {
      const a = (0.13 + 0.07 * lift) * box1d(dx - 10 * far, 14 + 10 * lift);
      const b = (0.14 + 0.06 * lift) * box1d(dx - 3 * near, 3.2 + 3 * lift);
      const c = 0.34 * box1d(dx - 0.9, 1.0);
      const d = 0.27 * lift * box1d(dx - 0.35 * (4 + 21 * lift), 1.2 + 2 * lift);
      // Slight 0.94 diffuse-bounce factor because thermal receipt paper sits just above oak.
      const sh = Math.min(a + b + c + d, 0.8) * 0.94;
      const r = Math.round(toSrgb(Math.max(0, 1 - sh * 0.9)) * 255);
      const g = Math.round(toSrgb(Math.max(0, 1 - sh * 1.0)) * 255);
      const bl = Math.round(toSrgb(Math.max(0, 1 - sh * 1.12)) * 255);
      return `rgb(${r} ${g} ${bl})`;
    };
    const stops: string[] = [`${colorAt(0)} 0%`];
    for (const dx of [0, 1, 2, 4, 7, 10, 14, 20, 28]) {
      const pct = (((dx + bleed) / total) * 100).toFixed(2);
      stops.push(`${colorAt(dx)} ${pct}%`);
    }
    stops.push("rgb(255 255 255) 100%");
    shade.style.backgroundImage = `linear-gradient(to right, ${stops.join(", ")})`;
  }
  /** Top of the receipt (CSS px): a third of the way down the page, a smaller one centred on the same line. */
  const slipTop = () => L.top + L.H * 0.33 + (SLIP_H * L.u * (1 - slipState.scale)) / 2;
  /** The part of the receipt that shows on the table (CSS px), if any does. */
  function slipBox(): { x0: number; x1: number; y0: number; y1: number } | null {
    const r = slipState.right;
    if (r === null || !L.show) return null;
    const k = slipState.scale;
    const y0 = slipTop();
    return { x0: r, x1: r + (slipState.out ? SLIP_CLEAR + SLIP_W * k : SLIP_PEEK) * L.u, y0, y1: y0 + SLIP_H * k * L.u };
  }

  function setSlip(out: boolean): void {
    if (slipState.out === out) return;
    if (out) {
      if (slipOpened && site.desk.slip.lines.length > 1) {
        slipLineIdx = (slipLineIdx + 1) % site.desk.slip.lines.length;
        slipQuoteEl.textContent = site.desk.slip.lines[slipLineIdx];
      }
      slipOpened = true;
    }
    slipState.out = out;
    slip.dataset.out = out ? "1" : "0";
    slip.setAttribute("aria-expanded", out ? "true" : "false");
    sound.play(out ? "slipOut" : "slipIn");
    placeNote();
  }

  function onSlipDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    slipState.drag = { id: e.pointerId, x0: e.clientX, moved: false };
    try {
      slip.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already released */
    }
  }
  function onSlipMove(e: PointerEvent): void {
    const d = slipState.drag;
    if (!d || e.pointerId !== d.id) return;
    // A light pull to the right draws it out; a push back tucks it in.
    if (!d.moved && Math.abs(e.clientX - d.x0) > 14) {
      d.moved = true;
      setSlip(e.clientX > d.x0);
    }
  }
  function onSlipUp(e: PointerEvent): void {
    const d = slipState.drag;
    if (!d || e.pointerId !== d.id) return;
    slipState.drag = null;
    if (!d.moved) setSlip(!slipState.out);
  }
  slip.addEventListener("pointerdown", onSlipDown);
  slip.addEventListener("pointermove", onSlipMove);
  slip.addEventListener("pointerup", onSlipUp);
  slip.addEventListener("pointercancel", onSlipUp);
  hint.addEventListener("click", toSketch);
  hint.addEventListener("pointerdown", (e) => e.stopPropagation());

  /* --------------------------------------------------------------- pointer */

  type Grab =
    | { kind: "cup"; id: number; dx: number; dy: number; x0: number; y0: number; moved: boolean }
    | { kind: "audio"; id: number; dx: number; dy: number; x0: number; y0: number; moved: boolean }
    | {
        kind: "pen";
        id: number;
        s: number;
        x0: number;
        y0: number;
        moved: boolean;
        px: number;
        py: number;
        home: Pose & { side: "left" | "right" };
      }
    // The pen that was picked up is pressed to the paper.
    | { kind: "ink"; id: number };
  let grab: Grab | null = null;
  let lastTap = { at: -1e9, x: 0, y: 0, pen: false };
  let wind = { x: 0, y: 0, at: 0, vx: 0, vy: 0 };

  /** Along-pen position of a point, if it lies on the pen. */
  function onPen(x: number, y: number): number | null {
    const dx = x - pen.x;
    const dy = y - pen.y;
    const along = (dx * Math.cos(pen.a) + dy * Math.sin(pen.a)) / L.u;
    const across = (-dx * Math.sin(pen.a) + dy * Math.cos(pen.a)) / L.u;
    return Math.abs(along) <= PEN_LEN / 2 + 4 && Math.abs(across) <= 10 ? along : null;
  }
  const onCup = (x: number, y: number) =>
    Math.hypot(x - cup.x, y - cup.y) <= (cup.detached ? CUP_R + 10 : COASTER_R) * cup.k * L.u;
  const onAudio = (x: number, y: number) => {
    const at = audioLocal(x, y);
    const { w, h } = AUDIO_BOX;
    return Math.abs(at.x) <= w / 2 && Math.abs(at.y) <= h / 2;
  };
  const onBook = (x: number, y: number) => x >= bookLeft() && x <= bookRight() && y >= L.top && y <= L.top + L.H;
  const inBox = (r: DOMRect, x: number, y: number, inset = 0) => x >= r.left + inset && x <= r.right - inset && y >= r.top + inset && y <= r.bottom - inset;

  /** The table has this press: the page under the pointer must not start to turn. */
  function take(e: PointerEvent): void {
    e.stopPropagation();
    e.preventDefault();
    try {
      root.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already released */
    }
  }

  function showHint(): void {
    hint.inert = false;
    hint.removeAttribute("aria-hidden");
    hint.dataset.on = "1";
    placeHint();
    clearTimeout(pen.hintTimer);
    pen.hintTimer = window.setTimeout(hideHint, 1600);
  }

  /** Compute a neat resting pose beside the coffee cup on the right oak table after stirring. */
  function poseBesideCup(): Pose {
    const x0 = bookRight() + PEN_GAP * L.u;
    const x1 = L.vw - 8;
    const marginW = Math.max(40, x1 - x0);
    const wide = marginW > PEN_LEN * L.u * 1.05;
    const gap = (COASTER_R * cup.k + (wide ? 68 : 115)) * L.u;
    const below = cup.y + gap;
    const y = below < L.vh - 95 * L.u ? below : Math.max(95 * L.u, cup.y - gap);
    const x = x0 + marginW * 0.5;
    // Match the natural resting lean of the desk: gentle horizontal slant on wide cover margin, upright beside open spreads.
    const a = wide ? -2.62 : -1.9;
    return penRest({ x, y, a }, "right");
  }

  /** Safely unwind any active drag (used on lostpointercapture, window blur, hidden tab, or missed mouseup). */
  function releaseGrab(clientX?: number, clientY?: number): void {
    const g = grab;
    if (!g) return;
    grab = null;
    if (g.kind === "ink") {
      penUp();
      wake();
      return;
    }
    delete root.dataset.deskCursor;
    if (g.kind === "audio") {
      const cap = 900 * L.u;
      const sp = Math.hypot(audio.vx, audio.vy);
      if (sp > cap) {
        audio.vx *= cap / sp;
        audio.vy *= cap / sp;
      }
      audio.tx = audio.x;
      audio.ty = audio.y;
      wake();
      return;
    }
    if (g.kind === "cup" && cup.detached) {
      startCupReturn();
      wake();
      return;
    }
    if (g.kind === "pen") {
      penUp();
      if (pen.stirring) {
        pen.stirring = false;
        pen.carried = false;
        pen.side = "right";
        setDown(poseBesideCup(), 0.46);
      } else if (pen.carried) {
        pen.carried = false;
        const x = clientX ?? pen.hand.x;
        const y = clientY ?? pen.hand.y;
        if (x > bookRight() + 6 * L.u) {
          pen.side = "right";
          setDown(penRest({ x, y, a: pen.a }, "right"), 0.38);
        } else {
          const overBook = x <= bookRight() && y >= L.top && y <= L.top + L.H;
          if (g.moved && overBook && !api.live(site.desk.pen.face)) toSketch();
          pen.side = g.home.side;
          setDown(g.home, 0.56);
        }
      } else {
        const rest = penRest();
        const movingFast = Math.hypot(pen.vx, pen.vy) > 45 * L.u;
        if (!movingFast && (Math.hypot(rest.x - pen.x, rest.y - pen.y) > 0.5 || Math.abs(rest.a - pen.a) > 0.002)) {
          setDown(rest, 0.3);
        }
      }
      wake();
    }
  }

  function onDown(e: PointerEvent): void {
    if (!L.show || e.button !== 0) return;
    // Recover automatically if a prior mouse/same-pointer capture was dropped outside the window.
    if (grab) {
      if (e.pointerType === "mouse" || grab.id === e.pointerId) releaseGrab(e.clientX, e.clientY);
      else return;
    }
    const x = e.clientX;
    const y = e.clientY;
    if (pen.poised) {
      const pad = sketchPad();
      if (pad && e.target === pad && inBox(padBox(pad), x, y)) {
        // On the drawing: the point comes down, and the press is the pen's.
        const p = penPoint();
        // A finger gives no word of where it is until it lands: the pen is there with it.
        if (Math.hypot(p.x - x, p.y - y) > 40 * L.u) (pen.x += x - p.x), (pen.y += y - p.y);
        Object.assign(pen.hand, { x, y, x0: x, y0: y, v: 0 });
        grab = { kind: "ink", id: e.pointerId };
        take(e);
        wake();
      } else if (!onBook(x, y)) {
        // On the table: the pen is put down, and the press does nothing else.
        e.stopPropagation();
        e.preventDefault();
        putBack();
      }
      // Anywhere else on the book the press is the page's: a link, a corner to turn.
      return;
    }
    let s = onPen(x, y);
    // The first tap may have rolled the pen from under the finger: a second
    // one in the same place still belongs to it.
    const again = lastTap.pen && performance.now() - lastTap.at < 340 && Math.hypot(x - lastTap.x, y - lastTap.y) < 24;
    if (s === null && again) s = 0;
    if (s !== null) {
      // Taken while it was being put down, it still belongs where it was going.
      const base = pen.glide ? pen.glide.to : { x: pen.x, y: pen.y, a: pen.a };
      const home = { ...base, side: pen.side };
      pen.glide = null;
      Object.assign(pen.hand, { x, y, x0: x, y0: y, v: 0 });
      grab = { kind: "pen", id: e.pointerId, s, x0: x, y0: y, moved: false, px: x, py: y, home };
    } else if (onAudio(x, y)) {
      audio.vx = 0;
      audio.vy = 0;
      grab = { kind: "audio", id: e.pointerId, dx: audio.x - x, dy: audio.y - y, x0: x, y0: y, moved: false };
    } else if (onCup(x, y)) {
      cup.action = null;
      cup.slideVx = 0;
      cup.slideVy = 0;
      grab = { kind: "cup", id: e.pointerId, dx: cup.x - x, dy: cup.y - y, x0: x, y0: y, moved: false };
    } else {
      return;
    }
    take(e);
    root.dataset.deskCursor = "grabbing";
    wake();
  }

  function onMove(e: PointerEvent): void {
    if (!L.show) return;
    const x = e.clientX;
    const y = e.clientY;
    // A hand passing over the table stirs the air above it.
    const now = performance.now();
    const dt = Math.max(1, now - wind.at);
    if (dt < 120) {
      wind.vx = mix(wind.vx, ((x - wind.x) / dt) * 1000, 0.5);
      wind.vy = mix(wind.vy, ((y - wind.y) / dt) * 1000, 0.5);
    } else {
      wind.vx = 0;
      wind.vy = 0;
    }
    wind.x = x;
    wind.y = y;
    wind.at = now;
    const speed = Math.hypot(wind.vx, wind.vy);
    if (speed > 60 && !grab) {
      const reach = 78 * L.u;
      for (const p of petals) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d > reach) continue;
        const k = Math.pow(1 - d / reach, 1.5) * 0.085;
        p.vx += wind.vx * k;
        p.vy += wind.vy * k;
        // Off-centre air turns a petal as it pushes it.
        const cross = (p.x - x) * wind.vy - (p.y - y) * wind.vx;
        p.va += clamp(cross * 0.00012, -1.2, 1.2) + (hash(p.fx * 9) - 0.5) * 0.4;
        const v = Math.hypot(p.vx, p.vy);
        // A petal slides a hand's width at most, however fast the hand.
        const cap = 250 * L.u;
        if (v > cap) (p.vx *= cap / v), (p.vy *= cap / v);
        wake();
      }
    }

    if (grab && e.pointerId === grab.id) {
      // If the primary mouse button was released outside the browser window (e.g. during
      // a context menu, alt-tab, or drag off-screen), unwind immediately instead of locking up.
      if (e.pointerType === "mouse" && (e.buttons & 1) === 0) {
        onUp(e);
        return;
      }
      e.stopPropagation();
      if (grab.kind !== "ink" && !grab.moved && Math.hypot(x - grab.x0, y - grab.y0) > 4) grab.moved = true;
      if (grab.kind === "cup") {
        const wantX = x + grab.dx;
        const wantY = y + grab.dy;
        const b = cupBounds();
        if (!cup.detached && wantX < b.x0 - CUP_DETACH_PULL * L.u) {
          // Leave the linen coaster resting on the oak edge and lift the mug onto the folio.
          cup.coasterX = clamp(cup.x, b.x0, b.x1);
          cup.coasterY = clamp(cup.y, b.y0, b.y1);
          cup.detached = true;
          syncCoasterVisual();
        }
        if (cup.detached) {
          const pad = (CUP_R * cup.k + 8) * L.u;
          cup.tx = clamp(wantX, pad, Math.max(pad, L.vw - pad));
          cup.ty = clamp(wantY, pad, Math.max(pad, L.vh - pad));
        } else {
          cup.tx = clamp(wantX, b.x0, b.x1);
          cup.ty = clamp(wantY, b.y0, b.y1);
        }
      } else if (grab.kind === "audio") {
        const b = audioBounds();
        audio.tx = clamp(x + grab.dx, b.x0, b.x1);
        audio.ty = clamp(y + grab.dy, b.y0, b.y1);
      } else if (grab.kind === "pen") {
        grab.px = x;
        grab.py = y;
        pen.hand.x = x;
        pen.hand.y = y;
      } else {
        pen.hand.x = x;
        pen.hand.y = y;
      }
      wake();
      return;
    }
    if (pen.poised) {
      pen.hand.x = x;
      pen.hand.y = y;
      if (root.dataset.deskCursor !== "write") root.dataset.deskCursor = "write";
      wake();
      return;
    }
    const overPen = onPen(x, y) !== null;
    const overAudio = !overPen && onAudio(x, y);
    const want = overPen || overAudio || onCup(x, y) ? "grab" : "";
    if ((root.dataset.deskCursor ?? "") !== want) {
      if (want) root.dataset.deskCursor = want;
      else delete root.dataset.deskCursor;
    }
    if (overPen) showHint();
  }

  function onUp(e: PointerEvent): void {
    if (!grab || e.pointerId !== grab.id) return;
    const g = grab;
    grab = null;
    e.stopPropagation();
    if (g.kind === "ink") {
      // The point leaves the paper; the pen stays in the hand.
      penUp();
      wake();
      return;
    }
    delete root.dataset.deskCursor;
    if (g.kind === "cup" && cup.detached) {
      const footPx = CUP_FOOT_R * cup.k * L.u;
      const landX = cup.tx;
      const landY = cup.ty;
      if (g.moved && spill.hitsLiveFace(landX, landY, footPx)) {
        const angle = Math.hypot(cup.sloshX, cup.sloshY) > 0.6 ? Math.atan2(cup.sloshY, cup.sloshX) : Math.random() * Math.PI * 2;
        if (api.reduced()) {
          cup.x = cup.tx = landX;
          cup.y = cup.ty = landY;
          cup.lift = 0;
          const stamped = spill.stampRing(landX, landY, CUP_FOOT_R * cup.k, angle, true);
          sound.play("cup");
          if (stamped) showCupNote(RING_NOTES[cup.ringFlavour++ % RING_NOTES.length], 2800);
          cup.action = { kind: "pause", t: 0, dur: 0.35, x: landX, y: landY };
        } else {
          cup.action = { kind: "landing", t: 0, dur: 0.14, fromX: cup.x, fromY: cup.y, x: landX, y: landY, lift0: cup.lift, angle };
        }
      } else {
        startCupReturn();
      }
      wake();
      return;
    }
    if (g.kind === "audio" && g.moved) {
      // Carry release momentum smoothly across the oak table (clamped to crisp glide speed).
      const cap = 900 * L.u;
      const sp = Math.hypot(audio.vx, audio.vy);
      if (sp > cap) {
        audio.vx *= cap / sp;
        audio.vy *= cap / sp;
      }
      audio.tx = audio.x;
      audio.ty = audio.y;
    }
    if (g.kind === "pen" && g.moved) {
      penUp();
      if (pen.stirring) {
        // Set down cleanly beside the coffee cup on the right oak table after stirring.
        pen.stirring = false;
        pen.carried = false;
        pen.side = "right";
        setDown(poseBesideCup(), 0.46);
      } else if (pen.carried) {
        pen.carried = false;
        if (e.clientX > bookRight() + 6 * L.u) {
          // Released over the right oak table: it stays right here beside the coffee cup.
          pen.side = "right";
          setDown(penRest({ x: e.clientX, y: e.clientY, a: pen.a }, "right"), 0.38);
        } else {
          // Let go over the book: the book opens at the page to draw on, if
          // it was not open there, and the pen goes back where it was taken from.
          const overBook = e.clientX <= bookRight() && e.clientY >= L.top && e.clientY <= L.top + L.H;
          if (overBook && !api.live(site.desk.pen.face)) toSketch();
          pen.side = g.home.side;
          setDown(g.home, 0.56);
        }
      } else {
        // Only gently lay beside the book if released slowly overlapping the book edge;
        // brisk flicks preserve full throw velocity for tabletop collisions.
        const rest = penRest();
        const movingFast = Math.hypot(pen.vx, pen.vy) > 45 * L.u;
        if (!movingFast && (Math.hypot(rest.x - pen.x, rest.y - pen.y) > 0.5 || Math.abs(rest.a - pen.a) > 0.002)) {
          setDown(rest, 0.3);
        }
      }
    }
    if (!g.moved) {
      const now = performance.now();
      const twice = lastTap.pen && now - lastTap.at < 340 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24;
      lastTap = { at: now, x: e.clientX, y: e.clientY, pen: g.kind === "pen" };
      if (g.kind === "cup") {
        tapCup(e.clientX, e.clientY);
      } else if (g.kind === "audio") {
        tapAudio();
      } else if (twice) {
        toSketch();
      } else if (sketchPad()) {
        // The notes page lies open: a tap takes the pen up to write on it.
        pickUp(g.home, e.clientX, e.clientY);
      } else {
        // A tap near an end spins the pen about its middle; one on the barrel rolls it aside.
        const end = Math.abs(g.s) / (PEN_LEN / 2);
        if (end > 0.35) {
          pen.va += (g.s > 0 ? 1 : -1) * (1.6 + 1.8 * end) * (hash(clock) > 0.5 ? 1 : -1);
        } else {
          const side = hash(clock + 1) > 0.5 ? 1 : -1;
          pen.vx += -Math.sin(pen.a) * side * 110 * L.u;
          pen.vy += Math.cos(pen.a) * side * 110 * L.u;
        }
        sound.play("pen");
      }
    }
    wake();
  }

  /**
   * The pressed blossom on page 01 was stirred: the same breath of air
   * reaches the petals that lie on the table, and moves each a little, down
   * the room from the window.
   */
  function onBreeze(): void {
    if (!L.show || api.reduced()) return;
    petals.forEach((p, i) => {
      const gust = (52 + 44 * hash(clock + i * 3.1)) * L.u;
      const veer = (hash(clock * 1.7 + i * 5.3) - 0.5) * 1.5;
      p.vx += (SX * Math.cos(veer) - SY * Math.sin(veer)) * gust;
      p.vy += (SX * Math.sin(veer) + SY * Math.cos(veer)) * gust * 0.7;
      p.va += (hash(clock * 2.3 + i * 7.9) - 0.5) * 2.6;
    });
    wake();
  }

  function onLostCapture(e: PointerEvent): void {
    if (grab && e.pointerId === grab.id) releaseGrab(e.clientX, e.clientY);
  }

  function onBlur(): void {
    if (grab) releaseGrab();
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      releaseGrab();
      putBack();
    }
  }

  window.addEventListener("keydown", onKey);
  window.addEventListener("blur", onBlur);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onUp, true);
  document.addEventListener("visibilitychange", onVisibility);
  root.addEventListener("folio:breeze", onBreeze);
  root.addEventListener("pointerdown", onDown, true);
  root.addEventListener("pointermove", onMove, true);
  root.addEventListener("lostpointercapture", onLostCapture);

  /* ----------------------------------------------------------------- book */

  /**
   * Bring the edges of the book to where the folio has them, at SWEEP at
   * most, and move what they reach out of their way: the cup, the sound
   * switch, the pen where it lies, the petals. The folio calls this (through book()) in the frame
   * in which it draws the pages there, so nothing is a frame behind them.
   * Returns whether an edge moved.
   */
  function sweepBook(now: number): boolean {
    const dt = clamp((now - book.at) / 1000, 0, 1 / 50);
    book.at = now;
    const reach = api.reduced() ? Infinity : SWEEP * L.u * dt;
    let swept = false;
    for (const side of ["left", "right"] as const) {
      const gap = book.to[side] - book[side];
      if (gap === 0) continue;
      book[side] += clamp(gap, -reach, reach);
      swept = true;
    }
    if (!swept || !L.show) return swept;
    const cb = cupBounds();
    if (cup.detached) {
      const prevCx = cup.coasterX;
      cup.coasterX = clamp(cup.coasterX, cb.x0, cb.x1);
      cup.coasterY = clamp(cup.coasterY, cb.y0, cb.y1);
      if (cup.coasterX !== prevCx) {
        place(coasterSprite, cup.coasterX, cup.coasterY);
        if (note.dataset.on) placeNote();
      }
    } else {
      cup.tx = clamp(cup.tx, cb.x0, cb.x1);
      if (cup.x < cb.x0) {
        cup.x = cb.x0;
        if (cup.slideVx < 0) cup.slideVx = 0;
        cup.coasterX = cup.x;
        cup.coasterY = cup.y;
        place(cupSprite, cup.x, cup.y);
        if (note.dataset.on) placeNote();
        api.requestFrame();
      }
    }
    const ab = audioBounds();
    audio.tx = clamp(audio.tx, ab.x0, ab.x1);
    if (audio.x > ab.x1) {
      audio.x = ab.x1;
      if (audio.vx > 0) audio.vx = 0;
      place(audioSprite, audio.x, audio.y);
      placeAudioType();
    }
    // In the hand, or on its way down, the pen is not on the table (a glide ends beside the book: see tick).
    if (grab?.kind !== "pen" && !pen.poised && !pen.glide) {
      const rest = penRest();
      if (rest.x !== pen.x || rest.y !== pen.y || rest.a !== pen.a) {
        Object.assign(pen, rest);
        place(penSprite, pen.x, pen.y);
        placeHint();
      }
    }
    for (const p of petals) if (petalWalls(p)) place(p.sprite, p.x, p.y);
    return swept;
  }

  /* ---------------------------------------------------------------- frame */

  function wake(): void {
    if (steamTimer) {
      clearTimeout(steamTimer);
      steamTimer = 0;
    }
    if (!raf && !disposed && L.show && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function frame(now: number): void {
    raf = 0;
    tick(now, false);
  }

  /** A tab out of sight draws nothing and keeps no timer; back in sight, the table starts from a still clock. */
  function onVisibility(): void {
    if (document.hidden) {
      if (grab) releaseGrab();
      cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(steamTimer);
      steamTimer = 0;
    } else {
      last = 0;
      wake();
    }
  }

  /**
   * beat: a frame of the folio's slow beat, with nothing but steam moving.
   * Steam is slow: on that beat the clock of the table runs at a quarter of
   * the time that passes, as it always has while only the steam was moving.
   */
  function tick(now: number, beat: boolean): void {
    if (disposed || !L.show) return;
    const dt = beat ? clamp((now - last) / 1000, 0, 0.1) * 0.25 : last ? clamp((now - last) / 1000, 0, 0.04) : 1 / 60;
    last = now;
    clock += dt;
    let moving = false;
    const calm = api.reduced();

    // An edge of the book still on its way (see sweepBook) goes on.
    const swept = sweepBook(now);

    // Cup, AirPods case, and brass pen share a unified anti-tunneling tabletop physics pass.
    const cx0 = cup.x;
    const cy0 = cup.y;
    const lift0 = cup.lift;
    const ax0 = audio.x;
    const ay0 = audio.y;
    const px0 = pen.x;
    const py0 = pen.y;
    const cb = cupBounds();
    const ab = audioBounds();
    let cupPosMoving = false;
    if (cup.detached) {
      cup.coasterX = clamp(cup.coasterX, cb.x0, cb.x1);
      cup.coasterY = clamp(cup.coasterY, cb.y0, cb.y1);
      if (cup.action) {
        const a = cup.action;
        cupPosMoving = true;
        if (a.kind === "landing") {
          a.t = Math.min(1, a.t + dt / a.dur);
          const e = smooth(0, 1, a.t);
          cup.x = cup.tx = mix(a.fromX, a.x, e);
          cup.y = cup.ty = mix(a.fromY, a.y, e);
          cup.lift = mix(a.lift0, 0, e);
          if (a.t >= 1) {
            cup.lift = 0;
            const stamped = spill.stampRing(a.x, a.y, CUP_FOOT_R * cup.k, a.angle, calm);
            sound.play("cup");
            if (cup.ripples.length >= 2) cup.ripples.shift();
            cup.ripples.push({ x: 0, y: 0, at: clock, soft: true });
            if (!calm) {
              puff(clock, true);
              puff(clock + 0.14, true);
            }
            if (stamped) showCupNote(RING_NOTES[cup.ringFlavour++ % RING_NOTES.length], 2800);
            cup.action = { kind: "pause", t: 0, dur: 0.36, x: a.x, y: a.y };
          }
        } else if (a.kind === "pause") {
          a.t += dt;
          if (a.t >= a.dur) startCupReturn();
        } else {
          a.t = Math.min(1, a.t + dt / a.dur);
          const e = a.t < 0.5 ? 4 * a.t * a.t * a.t : 1 - Math.pow(-2 * a.t + 2, 3) / 2;
          cup.x = cup.tx = mix(a.fromX, cup.coasterX, e);
          cup.y = cup.ty = mix(a.fromY, cup.coasterY, e);
          cup.lift = calm ? 0 : mix(a.lift0, 0.85, smooth(0, 0.25, a.t)) * (1 - smooth(0.68, 1, a.t));
          if (a.t >= 1) {
            cup.x = cup.tx = cup.coasterX;
            cup.y = cup.ty = cup.coasterY;
            cup.lift = 0;
            cup.detached = false;
            cup.action = null;
            cup.drawn = -1;
            syncCoasterVisual();
            sound.play("cup");
            if (cup.ripples.length >= 2) cup.ripples.shift();
            cup.ripples.push({ x: 0, y: 0, at: clock, soft: true });
          }
        }
      } else {
        const kLift = 1 - Math.exp(-dt * 20);
        cup.x += (cup.tx - cup.x) * kLift;
        cup.y += (cup.ty - cup.y) * kLift;
        if (Math.hypot(cup.tx - cup.x, cup.ty - cup.y) < 0.05) {
          cup.x = cup.tx;
          cup.y = cup.ty;
        } else {
          cupPosMoving = true;
        }
        const liftTarget = 1;
        cup.lift += (liftTarget - cup.lift) * (1 - Math.exp(-dt * 16));
        if (Math.abs(liftTarget - cup.lift) < 0.005) cup.lift = liftTarget;
        else cupPosMoving = true;
      }
    }

    // Pen zone & coffee-stirring transitions (works across left oak, book, right oak, and inside the mug).
    const held = grab?.kind === "pen" ? grab : null;
    const audioHeld = grab?.kind === "audio";
    const cupHeld = grab?.kind === "cup" && !cup.detached;
    const activeHandX = held ? held.px : pen.poised ? pen.hand.x : NaN;
    const activeHandY = held ? held.py : pen.poised ? pen.hand.y : NaN;
    const distCup = Number.isFinite(activeHandX) && !cup.detached ? Math.hypot(activeHandX - cup.x, activeHandY - cup.y) : Infinity;
    const enterStirR = (CUP_R + 4) * cup.k * L.u;
    const exitStirR = (CUP_R + 24) * cup.k * L.u;
    if (held || pen.poised) {
      if (!pen.stirring && distCup < enterStirR) {
        pen.stirring = true;
        pen.carried = true;
        pen.side = "right";
        penUp();
        hideHint();
        const rx = clamp((activeHandX - cup.x) / Math.max(0.01, cup.k * L.u), -COFFEE_R + 5, COFFEE_R - 5);
        const ry = clamp((activeHandY - cup.y) / Math.max(0.01, cup.k * L.u), -COFFEE_R + 5, COFFEE_R - 5);
        pen.stirPrevX = rx;
        pen.stirPrevY = ry;
        pen.stirAngleAcc = 0;
        pen.coffeeInk = 1;
        if (cup.ripples.length >= 2) cup.ripples.shift();
        cup.ripples.push({ x: rx, y: ry, at: clock, soft: true });
        if (!calm) puff(clock, true);
        sound.play("drip");
      } else if (pen.stirring && (cup.detached || distCup > exitStirR)) {
        pen.stirring = false;
        pen.dripCooldown = clock + 0.14;
        if (!cup.detached) {
          if (cup.ripples.length >= 2) cup.ripples.shift();
          cup.ripples.push({ x: pen.stirPrevX, y: pen.stirPrevY, at: clock, soft: true });
          if (!calm) puff(clock, false);
          sound.play("drip");
        }
      }
    } else if (pen.stirring) {
      pen.stirring = false;
    }

    if (held && !pen.stirring) {
      const leftEdge = bookLeft();
      const rightEdge = bookRight();
      if (held.px < leftEdge - 6 * L.u) {
        pen.side = "left";
        if (pen.carried) {
          pen.carried = false;
          penUp();
          held.s = PEN_LEN / 2 - PEN_POINT - PEN_CONE - PEN_GRIP / 2;
        }
      } else if (held.px > rightEdge + 6 * L.u) {
        pen.side = "right";
        // If carried over from the book straight toward the mug, stay lifted so it glides smoothly into the coffee.
        const headingToMug = pen.carried && distCup < (COASTER_R + 20) * cup.k * L.u;
        if (pen.carried && !headingToMug) {
          pen.carried = false;
          penUp();
          held.s = PEN_LEN / 2 - PEN_POINT - PEN_CONE - PEN_GRIP / 2;
        }
      } else if (!pen.carried && held.px > leftEdge + 2 * L.u && held.px < rightEdge - 2 * L.u) {
        pen.carried = true;
        hideHint();
      }
    }

    const inHand = pen.poised || (!!held && pen.carried) || pen.stirring;
    const cursor = inHand ? "write" : held ? "grabbing" : null;
    if (cursor && root.dataset.deskCursor !== cursor) root.dataset.deskCursor = cursor;
    const hand = pen.hand;
    const safeDt = Math.max(dt, 1 / 240);
    const rawHandV = Math.hypot(hand.x - hand.x0, hand.y - hand.y0) / safeDt;
    hand.v = Number.isFinite(hand.v) ? mix(hand.v, rawHandV, 0.5) : rawHandV;
    const handDx = hand.x - hand.x0;
    const handDy = hand.y - hand.y0;
    hand.x0 = hand.x;
    hand.y0 = hand.y;

    // Unified anti-tunneling sub-step loop: advance AirPods, docked cup, and flat pen together
    // so fast drags across the middle of the pen can never pass through it, and throws transfer momentum.
    const flatPenActive = !pen.glide && !inHand;
    const penDisp = flatPenActive
      ? Math.hypot(pen.vx, pen.vy) * dt + Math.abs(pen.va) * (PEN_LEN * 0.5 * L.u) * dt
      : 0;
    const audioDisp = audioHeld
      ? Math.hypot(clamp(audio.tx, ab.x0, ab.x1) - audio.x, clamp(audio.ty, ab.y0, ab.y1) - audio.y)
      : Math.hypot(audio.vx, audio.vy) * dt;
    const cupDisp = !cup.detached
      ? cupHeld
        ? Math.hypot(clamp(cup.tx, cb.x0, cb.x1) - cup.x, clamp(cup.ty, cb.y0, cb.y1) - cup.y)
        : Math.hypot(cup.slideVx, cup.slideVy) * dt
      : 0;
    const maxDisp = Math.max(penDisp, audioDisp, cupDisp);
    const stepCap = Math.max(2.6, PEN_R * L.u * 0.65);
    const physicsActive =
      !!held ||
      audioHeld ||
      cupHeld ||
      swept ||
      maxDisp > 0 ||
      Math.abs(audio.tx - audio.x) > 0.05 ||
      Math.abs(audio.ty - audio.y) > 0.05 ||
      (!cup.detached && (Math.abs(cup.tx - cup.x) > 0.05 || Math.abs(cup.ty - cup.y) > 0.05));
    const subSteps = physicsActive ? clamp(Math.ceil(maxDisp / stepCap), held || audioHeld || cupHeld ? 4 : 2, 16) : 0;
    const inertia = Math.max(1, Math.pow(PEN_LEN * L.u, 2) / 12);
    const maxLin = 2400 * Math.max(0.5, L.u);
    const maxAng = 28;
    const maxAudioLin = 1400 * Math.max(0.5, L.u);

    for (let i = 0; i < subSteps; i++) {
      const h = dt / subSteps;

      // 1. AirPods Pro case: dragged incrementally or sliding freely with oak friction + soft wall bounce.
      if (audioHeld) {
        audio.tx = clamp(audio.tx, ab.x0, ab.x1);
        audio.ty = clamp(audio.ty, ab.y0, ab.y1);
        const kSub = 1 - Math.exp(-h * 18);
        const prevX = audio.x;
        const prevY = audio.y;
        audio.x += (audio.tx - audio.x) * kSub;
        audio.y += (audio.ty - audio.y) * kSub;
        audio.vx = (audio.x - prevX) / h;
        audio.vy = (audio.y - prevY) / h;
      } else {
        const av = Math.hypot(audio.vx, audio.vy);
        if (av > 0) {
          const slow = Math.max(0, av - (210 * L.u + av * 3.8) * h) / av;
          audio.vx *= slow;
          audio.vy *= slow;
          audio.vx = clamp(audio.vx, -maxAudioLin, maxAudioLin);
          audio.vy = clamp(audio.vy, -maxAudioLin, maxAudioLin);
          audio.x += audio.vx * h;
          audio.y += audio.vy * h;
          if (audio.x < ab.x0) {
            audio.x = ab.x0;
            if (audio.vx < -140 * L.u && clock - audio.hitAt > 0.14) {
              audio.hitAt = clock;
              sound.play("pen");
            }
            audio.vx = Math.abs(audio.vx) * 0.34;
          } else if (audio.x > ab.x1) {
            audio.x = ab.x1;
            if (audio.vx > 140 * L.u && clock - audio.hitAt > 0.14) {
              audio.hitAt = clock;
              sound.play("pen");
            }
            audio.vx = -Math.abs(audio.vx) * 0.34;
          }
          if (audio.y < ab.y0) {
            audio.y = ab.y0;
            audio.vy = Math.abs(audio.vy) * 0.34;
          } else if (audio.y > ab.y1) {
            audio.y = ab.y1;
            audio.vy = -Math.abs(audio.vy) * 0.34;
          }
          audio.tx = audio.x;
          audio.ty = audio.y;
        } else {
          audio.tx = clamp(audio.tx, ab.x0, ab.x1);
          audio.ty = clamp(audio.ty, ab.y0, ab.y1);
          const kSub = 1 - Math.exp(-h * 13);
          audio.x += (audio.tx - audio.x) * kSub;
          audio.y += (audio.ty - audio.y) * kSub;
        }
      }

      // 2. Docked coffee cup on linen coaster: dragged incrementally or nudged heavily by a fast pen bump.
      if (!cup.detached) {
        if (cupHeld) {
          cup.tx = clamp(cup.tx, cb.x0, cb.x1);
          cup.ty = clamp(cup.ty, cb.y0, cb.y1);
          const kSub = 1 - Math.exp(-h * 13);
          cup.x += (cup.tx - cup.x) * kSub;
          cup.y += (cup.ty - cup.y) * kSub;
        } else {
          const cv = Math.hypot(cup.slideVx, cup.slideVy);
          if (cv > 0) {
            const slow = Math.max(0, cv - (320 * L.u + cv * 9.5) * h) / cv;
            cup.slideVx *= slow;
            cup.slideVy *= slow;
            cup.x = clamp(cup.x + cup.slideVx * h, cb.x0, cb.x1);
            cup.y = clamp(cup.y + cup.slideVy * h, cb.y0, cb.y1);
            cup.tx = cup.x;
            cup.ty = cup.y;
          } else {
            cup.tx = clamp(cup.tx, cb.x0, cb.x1);
            cup.ty = clamp(cup.ty, cb.y0, cb.y1);
            const kSub = 1 - Math.exp(-h * 13);
            cup.x += (cup.tx - cup.x) * kSub;
            cup.y += (cup.ty - cup.y) * kSub;
          }
        }
        cup.x = Math.max(cup.x, cb.x0);
        cup.coasterX = cup.x;
        cup.coasterY = cup.y;
      }

      // 3. Flat brass pen: spring-pulled when held, oak friction, and two-way collisions with AirPods & cup.
      if (flatPenActive) {
        if (held) {
          const rx = Math.cos(pen.a) * held.s * L.u;
          const ry = Math.sin(pen.a) * held.s * L.u;
          const vgx = pen.vx - pen.va * ry;
          const vgy = pen.vy + pen.va * rx;
          const fx = 260 * (held.px - (pen.x + rx)) - 26 * vgx;
          const fy = 260 * (held.py - (pen.y + ry)) - 26 * vgy;
          pen.vx += fx * h;
          pen.vy += fy * h;
          pen.va += ((rx * fy - ry * fx) / inertia) * h;
        }
        // Oak holds a sliding pen back: steady friction, and a little more with speed.
        const v = Math.hypot(pen.vx, pen.vy);
        if (v > 0) {
          const slow = Math.max(0, v - (60 * L.u + v * 2.6) * h) / v;
          pen.vx *= slow;
          pen.vy *= slow;
        }
        const w = Math.abs(pen.va);
        if (w > 0) pen.va *= Math.max(0, w - (0.9 + w * 2.2) * h) / w;
        pen.vx = clamp(pen.vx, -maxLin, maxLin);
        pen.vy = clamp(pen.vy, -maxLin, maxLin);
        pen.va = clamp(pen.va, -maxAng, maxAng);
        pen.x += pen.vx * h;
        pen.y += pen.vy * h;
        pen.a += pen.va * h;
        penWalls(pen, !!held, pen.side, audioHeld, cupHeld, true);
      }
    }

    if (!audioHeld && Math.hypot(audio.vx, audio.vy) < 1.2) {
      audio.vx = 0;
      audio.vy = 0;
      if (Math.hypot(audio.tx - audio.x, audio.ty - audio.y) < 0.05) {
        audio.x = audio.tx;
        audio.y = audio.ty;
      }
    }
    audio.x = clamp(audio.x, ab.x0, ab.x1);
    audio.y = clamp(audio.y, ab.y0, ab.y1);
    if (!cup.detached) {
      if (Math.hypot(cup.slideVx, cup.slideVy) < 1.2) {
        cup.slideVx = 0;
        cup.slideVy = 0;
      }
      if (Math.hypot(cup.tx - cup.x, cup.ty - cup.y) < 0.05 && cup.slideVx === 0 && cup.slideVy === 0) {
        cup.x = cup.tx;
        cup.y = cup.ty;
      } else {
        cupPosMoving = true;
      }
      cup.coasterX = cup.x;
      cup.coasterY = cup.y;
    }

    // Pen lifted, gliding, writing, or stirring the espresso cup.
    let liftTo = 0;
    let pitchTo = 0;
    let dipTo = 0;
    let settled = true;
    const gliding = !!pen.glide;
    if (pen.glide) {
      const g = pen.glide;
      // The book may have opened over the place it is going to: it is put down beside the book.
      g.to = penRest(g.to, pen.side);
      g.t = Math.min(1, g.t + dt / g.dur);
      const e = g.t < 0.5 ? 4 * g.t * g.t * g.t : 1 - Math.pow(-2 * g.t + 2, 3) / 2;
      pen.x = mix(g.from.x, g.to.x, e);
      pen.y = mix(g.from.y, g.to.y, e);
      pen.a = mix(g.from.a, g.to.a, e);
      pen.lift = mix(g.lift, 0.7, smooth(0, 0.3, g.t)) * (1 - smooth(0.62, 1, g.t));
      pen.pitch = g.pitch * (1 - smooth(0.18, 0.88, g.t));
      liftTo = pen.lift;
      pitchTo = pen.pitch;
      if (g.t >= 1) {
        pen.glide = null;
        pen.lift = liftTo = 0;
        pen.pitch = pitchTo = 0;
        sound.play("pen");
      }
    } else if (pen.stirring) {
      // Brass pen dipped into the steaming coffee: tracks inside the stoneware rim and spins up a crema vortex.
      pitchTo = 1;
      liftTo = 0.22;
      dipTo = 1;
      pen.vx = pen.vy = pen.va = 0;
      pen.a += wrap(PEN_WRITE - pen.a) * (1 - Math.exp(-dt * 12));
      const maxR = (COFFEE_R - 4.5) * cup.k * L.u;
      let dx = hand.x - cup.x;
      let dy = hand.y - cup.y;
      const dist = Math.hypot(dx, dy);
      const hittingRim = dist > maxR;
      if (hittingRim && dist > 1e-3) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      const targetTipX = cup.x + dx;
      const targetTipY = cup.y + dy;
      const half = (PEN_LEN / 2) * L.u;
      const follow = 1 - Math.exp(-dt * 24);
      const tx = targetTipX - Math.cos(pen.a) * half;
      const ty = targetTipY - Math.sin(pen.a) * half;
      pen.x += (tx - pen.x) * follow;
      pen.y += (ty - pen.y) * follow;
      settled = false;
      const tip = penPoint();
      const rx = clamp((tip.x - cup.x) / Math.max(0.01, cup.k * L.u), -COFFEE_R + 4.5, COFFEE_R - 4.5);
      const ry = clamp((tip.y - cup.y) / Math.max(0.01, cup.k * L.u), -COFFEE_R + 4.5, COFFEE_R - 4.5);
      const drx = rx - pen.stirPrevX;
      const dry = ry - pen.stirPrevY;
      const moveDist = Math.hypot(drx, dry);
      pen.stirPrevX = rx;
      pen.stirPrevY = ry;
      pen.coffeeInk = 1;
      if (moveDist > 0.25) {
        const rSq = Math.max(42, rx * rx + ry * ry);
        const dTheta = (rx * dry - ry * drx) / rSq;
        cup.swirl = clamp(cup.swirl + dTheta * 3.9, -11, 11);
        cup.sloshVx += clamp(drx * 4.5, -18, 18);
        cup.sloshVy += clamp(dry * 4.5, -18, 18);
        pen.stirAngleAcc += Math.abs(dTheta);
        if (moveDist > 1.7 && clock - pen.stirRippleAt > 0.24) {
          pen.stirRippleAt = clock;
          if (cup.ripples.length >= 2) cup.ripples.shift();
          cup.ripples.push({ x: rx, y: ry, at: clock, soft: true });
          if (!calm) puff(clock, false);
        }
        if (hittingRim && moveDist > 1.2 && clock - pen.stirClinkAt > 0.36) {
          pen.stirClinkAt = clock;
          if (cup.ripples.length >= 2) cup.ripples.shift();
          cup.ripples.push({ x: rx, y: ry, at: clock, soft: false });
          if (!calm) puff(clock, true);
          sound.play("cup");
        }
        if (pen.stirAngleAcc > 1.75 && clock - pen.stirNoteAt > 3.6) {
          pen.stirNoteAt = clock;
          pen.stirAngleAcc = 0;
          const pool = Math.abs(cup.swirl) > 6.2 ? SWIRL_FAST_NOTES : STIR_NOTES;
          showCupNote(pool[pen.stirFlavour++ % pool.length], 2600);
        }
      }
    } else if (inHand) {
      pitchTo = 1;
      pen.vx = pen.vy = pen.va = 0;
      pen.a += wrap(PEN_WRITE - pen.a) * (1 - Math.exp(-dt * 12));
      const half = (PEN_LEN / 2) * L.u;
      const follow = 1 - Math.exp(-dt * 26);
      const tx = hand.x - Math.cos(pen.a) * half;
      const ty = hand.y - Math.sin(pen.a) * half;
      pen.x += (tx - pen.x) * follow;
      pen.y += (ty - pen.y) * follow;
      const turned = Math.abs(wrap(PEN_WRITE - pen.a));
      if (Math.hypot(tx - pen.x, ty - pen.y) < 0.05 && turned < 0.002) {
        pen.x = tx;
        pen.y = ty;
        pen.a += wrap(PEN_WRITE - pen.a);
      } else {
        settled = false;
      }
      // On the notes page the point comes down and writes; elsewhere it stays above the paper.
      const pad = sketchPad();
      const p = penPoint();
      const rect = pad ? padBox(pad) : null;
      const ready = Math.hypot(p.x - hand.x, p.y - hand.y) < 5 * L.u && turned < 0.12;
      let touch = false;
      if (pad && rect && inBox(rect, p.x, p.y)) {
        if (pen.poised) {
          // Picked up, it writes immediately whenever the nib is pressed to the paper.
          touch = grab?.kind === "ink";
        } else {
          // Carried in from the table it comes down by itself, but not in
          // passing: once it is well onto the page, and the hand has slowed
          // to write. So the way in leaves no line from the edge of the page.
          touch = pen.pad === pad || (ready && inBox(rect, p.x, p.y, NIB_INSET * L.u) && hand.v < NIB_SPEED * L.u);
        }
      }
      if (pad && touch) {
        nib(pad, { kind: pen.pad === pad ? "move" : "down", x: p.x, y: p.y, t: now, soft: !pen.poised, coffee: pen.coffeeInk });
        if (pen.coffeeInk > 0) {
          const strokeStep = Math.hypot(handDx, handDy) / Math.max(0.5, L.u);
          pen.coffeeInk = Math.max(0, pen.coffeeInk - strokeStep * 0.0011);
          if (pen.coffeeInk < 0.01) pen.coffeeInk = 0;
        }
        pen.pad = pad;
      } else {
        penUp();
        // A brisk flick right after dipping in coffee can drop one tiny espresso speck onto an open page
        // without draining the nib before the reader reaches Page 09.
        if (pen.coffeeInk > 0.55 && clock >= pen.dripCooldown && hand.v > 480 * L.u && spill.hitsLiveFace(p.x, p.y, 12 * L.u)) {
          if (spill.drip(p.x, p.y, handDx, handDy, calm)) {
            pen.coffeeInk = Math.max(0.72, pen.coffeeInk - 0.14);
            pen.dripCooldown = clock + 1.8;
          }
        }
      }
      // Touching paper drops the steel nib cleanly to z = 0; poised hovers slightly above.
      liftTo = pen.pad ? 0 : 1;
    }

    // Damped 2D liquid slosh & crema vortex update for the coffee cup.
    const unitScale = Math.max(0.001, L.u * cup.k * Math.max(dt, 1 / 240));
    const rawVx = (cup.x - cx0) / unitScale;
    const rawVy = (cup.y - cy0) / unitScale;
    const dvx = rawVx - cup.vx;
    const dvy = rawVy - cup.vy;
    cup.vx = rawVx;
    cup.vy = rawVy;
    if (Math.abs(dvx) > 0.5 || Math.abs(dvy) > 0.5) {
      const gain = cup.detached ? 0.19 : 0.09;
      cup.sloshVx += clamp(-dvx * gain, -240, 240);
      cup.sloshVy += clamp(-dvy * gain, -240, 240);
    }
    let swirlActive = Math.abs(cup.swirl) >= 0.06;
    if (swirlActive) {
      if (calm) {
        cup.swirl = 0;
        swirlActive = false;
      } else {
        cup.swirlPhase += cup.swirl * dt;
        cup.swirl *= Math.exp(-dt * 0.78);
        if (Math.abs(cup.swirl) < 0.06) {
          cup.swirl = 0;
          swirlActive = false;
          cup.drawn = -1;
        }
      }
    }
    let sloshActive =
      Math.abs(cup.sloshX) > 0.015 ||
      Math.abs(cup.sloshY) > 0.015 ||
      Math.abs(cup.sloshVx) > 0.2 ||
      Math.abs(cup.sloshVy) > 0.2;
    if (sloshActive) {
      if (calm) {
        // Reduced motion: damp rapidly while still reading impulse magnitude for splashes.
        const mag = Math.hypot(cup.sloshVx, cup.sloshVy) / 18;
        if (cup.detached && !cup.action && mag >= 4.6 && clock >= cup.nextSplash && spill.hitsLiveFace(cup.x, cup.y, 90 * L.u)) {
          const vlen = Math.max(1, Math.hypot(cup.sloshVx, cup.sloshVy));
          const dx = cup.sloshVx / vlen;
          const dy = cup.sloshVy / vlen;
          spill.splash(
            cup.x + dx * COFFEE_R * cup.k * L.u,
            cup.y + dy * COFFEE_R * cup.k * L.u,
            dx,
            dy,
            clamp((mag - 4.6) / 6, 0.15, 1),
            cup.k,
            true,
          );
          cup.nextSplash = clock + 0.22;
        }
        cup.sloshX = cup.sloshY = cup.sloshVx = cup.sloshVy = 0;
        sloshActive = false;
      } else {
        const steps = 2;
        const h = dt / steps;
        for (let i = 0; i < steps; i++) {
          cup.sloshVx += (-300 * cup.sloshX - 6.4 * cup.sloshVx) * h;
          cup.sloshVy += (-300 * cup.sloshY - 6.4 * cup.sloshVy) * h;
          cup.sloshX += cup.sloshVx * h;
          cup.sloshY += cup.sloshVy * h;
        }
        const mag = Math.hypot(cup.sloshX, cup.sloshY);
        if (mag > 11.5) {
          cup.sloshX *= 11.5 / mag;
          cup.sloshY *= 11.5 / mag;
          cup.sloshVx *= 0.72;
          cup.sloshVy *= 0.72;
        }
        if (mag > 3.8 && clock - cup.lastSloshRipple > 0.65 && cup.ripples.length < 2) {
          cup.ripples.push({
            x: clamp(cup.sloshX * 2.0, -COFFEE_R + 8, COFFEE_R - 8),
            y: clamp(cup.sloshY * 2.0, -COFFEE_R + 8, COFFEE_R - 8),
            at: clock,
            soft: true,
          });
          cup.lastSloshRipple = clock;
        }
        // Momentum splash while carried over the notebook.
        if (cup.detached && !cup.action && mag >= 4.6 && clock >= cup.nextSplash && spill.hitsLiveFace(cup.x, cup.y, 90 * L.u)) {
          const dx = cup.sloshX / mag;
          const dy = cup.sloshY / mag;
          const ox = cup.x + dx * COFFEE_R * cup.k * L.u;
          const oy = cup.y + dy * COFFEE_R * cup.k * L.u;
          const energy = clamp((mag - 4.6) / 6, 0.15, 1);
          spill.splash(ox, oy, dx, dy, energy, cup.k, false);
          cup.sloshVx *= 0.74;
          cup.sloshVy *= 0.74;
          cup.nextSplash = clock + 0.19 + Math.random() * 0.08;
          puff(clock, true);
        }
        if (mag < 0.015 && Math.hypot(cup.sloshVx, cup.sloshVy) < 0.2) {
          cup.sloshX = cup.sloshY = cup.sloshVx = cup.sloshVy = 0;
          sloshActive = false;
          cup.drawn = -1;
        }
      }
    }

    if (cupPosMoving) moving = true;
    if (cup.noteSide !== cup.noteTo) {
      const step = dt * 5;
      cup.noteSide = Math.abs(cup.noteTo - cup.noteSide) <= step ? cup.noteTo : cup.noteSide + Math.sign(cup.noteTo - cup.noteSide) * step;
    }
    const noteMoving = cup.noteSide !== cup.noteTo;
    if (cup.x !== cx0 || cup.y !== cy0 || cup.lift !== lift0) {
      place(cupSprite, cup.x, cup.y);
      if (cup.detached) place(coasterSprite, cup.coasterX, cup.coasterY);
      placeNote();
      api.requestFrame();
    } else if (noteMoving || (swept && note.dataset.on)) {
      placeNote();
    }
    cup.ripples = cup.ripples.filter((r) => clock - r.at < (r.soft ? 1.4 : 1.9));
    cup.puffs = cup.puffs.filter((p) => clock - p.at < p.life);
    if (!calm && clock >= cup.nextPuff) {
      puff(clock, false);
      cup.nextPuff = clock + 0.55 + Math.random() * 0.5;
    }
    // Steam is slow: about twenty frames a second are plenty for it.
    const cupDynamic = cup.ripples.length > 0 || cup.detached || cup.lift > 0 || sloshActive || swirlActive;
    const cupBusy = cupDynamic || cup.puffs.length > 0;
    if (cupBusy && (cupDynamic || cup.drawn < 0 || clock - cup.drawn > 0.045)) {
      paintCup(clock);
      cup.drawn = clock;
    } else if (!cupBusy && cup.drawn !== 0) {
      paintCup(clock);
      cup.drawn = 0;
    }
    const spillBusy = spill.tick(now, dt);
    if (cupBusy || spillBusy) moving = true;
    let onlySteam = !moving || (!cupDynamic && !cupPosMoving && !spillBusy && cup.x === cup.tx && cup.y === cup.ty);
    if (swept || noteMoving || spillBusy || cup.detached || cup.action || sloshActive || swirlActive) {
      moving = true;
      onlySteam = false;
    }

    // AirPods placement & spring hinge lid animation.
    if (audio.x !== ax0 || audio.y !== ay0) {
      place(audioSprite, audio.x, audio.y);
      placeAudioType();
    } else if (swept && said.dataset.on) {
      placeAudioType();
    }
    const openTo = audio.on ? 1 : 0;
    if (calm) {
      audio.open = openTo;
      audio.vel = 0;
    } else if (audio.open !== openTo || audio.vel !== 0) {
      // First frame out of idle steam sleep must not teleport the lid with a 40ms step;
      // sub-step the spring cleanly so open and close both run smoothly frame-by-frame.
      const span = audio.vel === 0 ? Math.min(dt, 1 / 60) : dt;
      const steps = Math.max(1, Math.ceil(span * 120));
      const h = span / steps;
      const damp = openTo === 0 ? 26 : 19;
      for (let i = 0; i < steps; i++) {
        audio.vel += (210 * (openTo - audio.open) - damp * audio.vel) * h;
        audio.open += audio.vel * h;
        if (openTo === 0 && audio.open <= 0.002 && audio.vel <= 0) {
          audio.open = 0;
          audio.vel = 0;
          break;
        }
      }
      if (Math.abs(openTo - audio.open) < 0.002 && Math.abs(audio.vel) < 0.02) {
        audio.open = openTo;
        audio.vel = 0;
      }
    }
    if (audio.open !== audio.drawnOpen) paintAudio();
    if (
      audio.x !== audio.tx ||
      audio.y !== audio.ty ||
      audio.vx !== 0 ||
      audio.vy !== 0 ||
      audio.open !== openTo ||
      audio.vel !== 0
    ) {
      moving = true;
      onlySteam = false;
    }

    // Hard numerical guard: never let non-finite coordinates wedge or spin-loop the pen.
    if (!Number.isFinite(pen.x) || !Number.isFinite(pen.y) || !Number.isFinite(pen.a)) {
      pen.side = "left";
      pen.x = (L.cx - L.W) * 0.5;
      pen.y = L.top + L.H - 150 * L.u;
      pen.a = -1.24;
      pen.vx = pen.vy = pen.va = 0;
      pen.glide = null;
      pen.carried = false;
      pen.poised = false;
      pen.stirring = false;
      pen.dip = 0;
      Object.assign(pen, penRest());
    }
    if (!pen.glide) {
      pen.lift += (liftTo - pen.lift) * (1 - Math.exp(-dt * (pen.pad ? 22 : 13)));
      if (Math.abs(liftTo - pen.lift) < 0.01) pen.lift = liftTo;
      pen.pitch += (pitchTo - pen.pitch) * (1 - Math.exp(-dt * 12));
      if (Math.abs(pitchTo - pen.pitch) < 0.008) pen.pitch = pitchTo;
    }
    pen.dip += (dipTo - pen.dip) * (1 - Math.exp(-dt * 15));
    if (Math.abs(dipTo - pen.dip) < 0.008) pen.dip = dipTo;
    const raised = pen.lift > 0 || pen.pitch > 0 || inHand;
    if (raised !== (penSprite.canvas.dataset.lifted === "1")) {
      if (raised) penSprite.canvas.dataset.lifted = "1";
      else delete penSprite.canvas.dataset.lifted;
    }
    const penMoving =
      Math.hypot(pen.vx, pen.vy) > 0.5 ||
      Math.abs(pen.va) > 0.004 ||
      !!held ||
      gliding ||
      pen.lift !== liftTo ||
      pen.pitch !== pitchTo ||
      pen.dip !== dipTo ||
      !settled ||
      grab?.kind === "ink";
    if (penMoving) {
      moving = true;
      onlySteam = false;
    } else {
      pen.vx = pen.vy = pen.va = 0;
    }
    if (penMoving || pen.x !== px0 || pen.y !== py0) {
      place(penSprite, pen.x, pen.y);
      if (hint.dataset.on) placeHint();
    }
    const liftOff = Math.abs(pen.lift - pen.drawnLift);
    const pitchOff = Math.abs(pen.pitch - pen.drawnPitch);
    const dipOff = Math.abs(pen.dip - pen.drawnDip);
    const coffeeOff = Math.abs(pen.coffeeInk - pen.drawnCoffee);
    if (
      !(Math.abs(pen.a - pen.drawn) < 0.004) ||
      liftOff > 0.012 ||
      pitchOff > 0.01 ||
      dipOff > 0.012 ||
      coffeeOff > 0.08 ||
      (liftOff > 0 && pen.lift === liftTo) ||
      (pitchOff > 0 && pen.pitch === pitchTo) ||
      (dipOff > 0 && pen.dip === dipTo) ||
      (coffeeOff > 0 && pen.coffeeInk === 0)
    ) {
      paintPen();
    }

    // Moving tabletop objects (flat pen, sliding AirPods, moving coaster) gently sweep nearby fallen petals.
    if (!calm) {
      const penSpeed = !inHand && !gliding ? Math.hypot(pen.x - px0, pen.y - py0) / safeDt : 0;
      const audioSpeed = Math.hypot(audio.x - ax0, audio.y - ay0) / safeDt;
      const cupSpeed = !cup.detached ? Math.hypot(cup.x - cx0, cup.y - cy0) / safeDt : 0;
      const penUx = Math.cos(pen.a);
      const penUy = Math.sin(pen.a);
      const penHalf = (PEN_LEN / 2) * L.u;
      for (let i = 0; i < petals.length; i++) {
        const p = petals[i];
        if (penSpeed > 24 * L.u) {
          const at = clamp((p.x - pen.x) * penUx + (p.y - pen.y) * penUy, -penHalf, penHalf);
          const dx = p.x - (pen.x + penUx * at);
          const dy = p.y - (pen.y + penUy * at);
          const d = Math.hypot(dx, dy);
          const reach = (PEN_R + 14) * L.u;
          if (d < reach && d > 0.1) {
            const push = (1 - d / reach) * Math.min(penSpeed, 420 * L.u) * 0.45;
            p.vx += (dx / d) * push;
            p.vy += (dy / d) * push;
            p.va += (at >= 0 ? 1 : -1) * (1 - d / reach) * 2.2;
          }
        }
        if (audioSpeed > 24 * L.u) {
          const dx = p.x - audio.x;
          const dy = p.y - audio.y;
          const d = Math.hypot(dx, dy);
          const reach = 52 * audio.k * L.u;
          if (d < reach && d > 0.1) {
            const push = (1 - d / reach) * Math.min(audioSpeed, 420 * L.u) * 0.48;
            p.vx += (dx / d) * push;
            p.vy += (dy / d) * push;
            p.va += (dx * (audio.y - ay0) - dy * (audio.x - ax0) >= 0 ? 1 : -1) * 1.8;
          }
        }
        if (cupSpeed > 24 * L.u) {
          const dx = p.x - cup.x;
          const dy = p.y - cup.y;
          const d = Math.hypot(dx, dy);
          const reach = (COASTER_R * cup.k + 12) * L.u;
          if (d < reach && d > 0.1) {
            const push = (1 - d / reach) * Math.min(cupSpeed, 360 * L.u) * 0.42;
            p.vx += (dx / d) * push;
            p.vy += (dy / d) * push;
            p.va += (dx * (cup.y - cy0) - dy * (cup.x - cx0) >= 0 ? 1 : -1) * 1.5;
          }
        }
      }
    }

    // Petals: almost weightless, stirred both by the pointer and by the same afternoon
    // window breeze that sways the dappled tree shadows across the oak.
    const tSec = now / 1000;
    const gust = api.reduced() ? 0 : windowGust(tSec);
    for (let i = 0; i < petals.length; i++) {
      const p = petals[i];
      if (gust > 0.44) {
        const wave = (gust - 0.44) / 0.56;
        // Staggered phase per petal so they stir organically rather than in lockstep.
        const phase = Math.sin(tSec * 1.15 + i * 1.93);
        if (phase > 0.15) {
          const push = wave * phase * (16 + 10 * (1.1 - p.scale)) * L.u * dt;
          // Gentle eddy pulls edge-trapped petals slightly back into open oak over time.
          const nearRight = p.x > L.vw - 38 * L.u;
          const nearBot = p.y > L.vh - 38 * L.u;
          const dirX = nearRight ? -0.35 : SX;
          const dirY = nearBot ? -0.35 : SY;
          p.vx += (dirX + 0.25 * Math.cos(tSec * 0.9 + i * 2.7)) * push;
          p.vy += (dirY + 0.22 * Math.sin(tSec * 0.8 + i * 2.1)) * push;
          p.va += Math.sin(tSec * 1.6 + i * 3.1) * wave * 0.55 * dt;
        }
      }
      const v = Math.hypot(p.vx, p.vy);
      if (v < 1.2 && Math.abs(p.va) < 0.02 && !petalWalls(p)) {
        p.vx = p.vy = p.va = 0;
        if (!(Math.abs(p.a - p.drawn) < 0.01)) paintPetal(p);
        continue;
      }
      moving = true;
      onlySteam = false;
      const slow = Math.exp(-dt * 2.3);
      p.vx *= slow;
      p.vy *= slow;
      p.va *= Math.exp(-dt * 1.9);
      // A sliding petal sways across its own path.
      p.x += (p.vx - p.vy * 0.12 * Math.sin(clock * 5 + p.fx * 20)) * dt;
      p.y += (p.vy + p.vx * 0.12 * Math.sin(clock * 5 + p.fx * 20)) * dt;
      p.a += p.va * dt;
      petalWalls(p);
      place(p.sprite, p.x, p.y);
      if (!(Math.abs(p.a - p.drawn) < 0.02)) paintPetal(p);
    }

    slow = false;
    if (moving && !onlySteam) {
      if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
    } else if (moving && api.beats()) {
      // Nothing but steam is moving: it goes on with the folio's own slow beat.
      slow = true;
    } else if (moving) {
      // The folio keeps no beat (it draws no light of its own): a slow clock here is enough.
      last = 0;
      steamTimer = window.setTimeout(() => {
        steamTimer = 0;
        wake();
      }, 50);
    } else {
      last = 0;
    }
  }

  function placeSlip(): void {
    const r = slipState.right;
    const tucked = r === null || !L.show;
    if (tucked !== slipState.tucked) {
      slipState.tucked = tucked;
      port.dataset.tucked = tucked ? "1" : "0";
      if (tucked) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && port.contains(active)) active.blur();
        port.inert = true;
        port.setAttribute("aria-hidden", "true");
      } else {
        port.inert = false;
        port.removeAttribute("aria-hidden");
      }
    }
    if (r !== null && r !== slipState.shownRight) {
      slipState.shownRight = r;
      // On a whole device pixel, and half of one under the edge of the book:
      // no hairline of table shows between the two.
      const dpr = window.devicePixelRatio || 1;
      const x = Math.round(r * dpr) / dpr - 0.5 / dpr;
      const y = Math.round((slipTop() - SLIP_PAD * L.u) * dpr) / dpr;
      port.style.transform = `translate(${x.toFixed(3)}px, ${y.toFixed(3)}px)`;
    }
  }

  return {
    layout(l) {
      const first = !L.show && l.show;
      // A pen picked up does not stay in the hand while the table is laid again.
      putBack();
      L = l;
      syncHostAccess(l.show);
      host.style.setProperty("--u", `${l.u}px`);
      // The receipt is as wide as the table lets it be.
      const room = l.vw - (l.cx + l.W) - 26 * l.u;
      slipState.scale = clamp(room / (SLIP_W * l.u), 0.6, 1);
      host.style.setProperty("--slip-scale", String(slipState.scale));
      host.style.setProperty("--slip-w", `${SLIP_W * l.u}px`);
      host.style.setProperty("--slip-h", `${SLIP_H * l.u}px`);
      host.style.setProperty("--slip-peek", `${SLIP_PEEK * l.u}px`);
      host.style.setProperty("--slip-clear", `${SLIP_CLEAR * l.u}px`);
      host.style.setProperty("--slip-pad", `${SLIP_PAD * l.u}px`);
      // A new table: the book is where the folio has it, with nothing to push.
      book.left = book.to.left = l.book.left;
      book.right = book.to.right = l.book.right;
      slipState.right = l.book.slipRight;
      updateSlipShade(l.book.slipLift);
      padRect = null;
      spill.layout(l.vw, l.vh, l.u);
      if (!l.show) {
        clearTimeout(pen.hintTimer);
        hideHint();
        spill.clearAirborne();
        if (cup.detached || cup.action) {
          cup.detached = false;
          cup.lift = 0;
          cup.action = null;
          cup.sloshX = cup.sloshY = cup.sloshVx = cup.sloshVy = cup.vx = cup.vy = 0;
          syncCoasterVisual();
        }
        cancelAnimationFrame(raf);
        clearTimeout(steamTimer);
        steamTimer = 0;
        raf = 0;
        last = 0;
        slow = false;
        placeSlip();
        return;
      }
      const margin = l.vw - (l.cx + l.W);
      // The cup at life size needs its coaster's width of table; with less, it is a smaller cup.
      cup.k = clamp((margin / l.u - RIM - CUP_GAP + CUP_BLEED) / (2 * COASTER_R), 0.6, 1);
      cupSprite.size = CUP_SPRITE * cup.k;
      coasterSprite.size = COASTER_SPRITE * cup.k;
      for (const s of [coasterSprite, cupSprite, penSprite, ...petals.map((p) => p.sprite)]) fit(s);

      if (!audio.placed) {
        // Above the pen, in the middle of the table left of the open spread: across the book from the cup.
        audio.tx = (l.cx - l.W) * 0.5;
        audio.ty = l.top + 86 * l.u;
        audio.placed = true;
      }
      layAudio();

      const cb = cupBounds();
      if (!cup.placed) {
        // Beside where the open spread ends, so that opening the book leaves it where it stands.
        cup.tx = l.cx + l.W + Math.max(margin * 0.54, (RIM + CUP_GAP + COASTER_R * cup.k) * l.u);
        cup.ty = l.top + 62 * l.u;
        cup.placed = true;
      }
      if (cup.detached || cup.action) {
        cup.tx = cup.coasterX;
        cup.ty = cup.coasterY;
        cup.detached = false;
        cup.lift = 0;
        cup.action = null;
        cup.sloshX = cup.sloshY = cup.sloshVx = cup.sloshVy = cup.vx = cup.vy = 0;
      }
      cup.tx = clamp(cup.tx, cb.x0, cb.x1);
      cup.ty = clamp(cup.ty, cb.y0, cb.y1);
      cup.x = cup.coasterX = cup.tx;
      cup.y = cup.coasterY = cup.ty;
      cup.slideVx = 0;
      cup.slideVy = 0;
      syncCoasterVisual();
      place(cupSprite, cup.x, cup.y);
      place(coasterSprite, cup.coasterX, cup.coasterY);
      placeNote();
      paintCupStill();
      paintCup(clock);

      if (!pen.placed) {
        // Left where it was put down: leaning a little off the upright, low on the table left of the book.
        pen.side = "left";
        pen.x = (l.cx - l.W) * 0.5;
        pen.y = l.top + l.H - 150 * l.u;
        pen.a = -1.24;
        pen.placed = true;
      }
      pen.vx = pen.vy = pen.va = 0;
      pen.stirring = false;
      pen.dip = 0;
      if (pen.glide) Object.assign(pen, pen.glide.to, { glide: null, lift: 0, pitch: 0 });
      if (pen.home) pen.home = { ...penRest(pen.home, pen.home.side ?? pen.side), side: pen.home.side };
      // A pen in the hand is where the hand has it; one on the table stays on the table.
      if (grab?.kind !== "pen") Object.assign(pen, penRest());
      place(penSprite, pen.x, pen.y);
      measureHint();
      placeHint();
      paintPen();

      for (const p of petals) {
        if (!petalsPlaced || first) {
          // Positive fractions measure the table left of the book, negative ones the table right of it.
          p.x = p.fx >= 0 ? (l.cx - l.W) * p.fx : l.cx + l.W + margin * (1 + p.fx);
          p.y = l.vh * p.fy;
        }
        petalWalls(p);
        p.vx = p.vy = p.va = 0;
        place(p.sprite, p.x, p.y);
        paintPetal(p);
      }
      petalsPlaced = true;
      slipState.shownRight = NaN;
      placeSlip();
      wake();
    },
    book(left, right, slipRight, turning, slipLift) {
      if (turning && slipState.out) setSlip(false);
      if (turning && cup.action && cup.action.kind !== "returning") {
        if (cup.action.kind === "landing") {
          spill.stampRing(cup.action.x, cup.action.y, CUP_FOOT_R * cup.k, cup.action.angle, api.reduced());
        }
        startCupReturn();
        wake();
      }
      // Picked up to write on a page that is no longer open: the pen goes back to the table.
      if (pen.poised && !sketchPad()) putBack();
      updateSlipShade(slipLift);
      if (slipRight !== slipState.right) {
        slipState.right = slipRight;
        placeSlip();
      }
      if (left === book.to.left && right === book.to.right) return;
      // The book is on the move, and the page to write on with it.
      padRect = null;
      book.to.left = left;
      book.to.right = right;
      sweepBook(performance.now());
      wake();
    },
    beat(now) {
      if (slow && !raf) tick(now, true);
    },
    cup() {
      const lift = clamp(cup.lift, 0, 1);
      const scalePx = cup.k * L.u;
      cupLight.x = cup.x - SX * 2.4 * lift * scalePx;
      cupLight.y = cup.y - SY * 2.4 * lift * scalePx;
      cupLight.amount = L.show ? mix(1, 0.35, lift) : 0;
      cupLight.radius = COASTER_R * cup.k * (1 + 0.036 * lift);
      return cupLight;
    },
    dispose() {
      disposed = true;
      spill.dispose();
      document.removeEventListener("visibilitychange", onVisibility);
      cancelAnimationFrame(raf);
      clearTimeout(steamTimer);
      clearTimeout(cup.noteTimer);
      clearTimeout(pen.hintTimer);
      clearTimeout(audio.saidTimer);
      stopListening();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      root.removeEventListener("folio:breeze", onBreeze);
      root.removeEventListener("pointerdown", onDown, true);
      root.removeEventListener("pointermove", onMove, true);
      root.removeEventListener("lostpointercapture", onLostCapture);
      delete root.dataset.deskCursor;
      syncHostAccess(false);
      host.replaceChildren();
    },
  };
}
