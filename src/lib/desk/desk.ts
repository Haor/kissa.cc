/**
 * Things on the table beside the folio: a cup of coffee on a linen coaster,
 * a thin brass pen, a few fallen petals, and a receipt tucked under the
 * right-hand pages. They lie between the table and the light, so the same
 * leaf shadows cross them.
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
  book: { left: number; right: number; slipRight: number | null };
};

export type DeskApi = {
  goToFace(face: string): void;
  /** Whether a face lies open and at rest, so that it can be drawn on. */
  live(face: string): boolean;
  /** Ask the folio for a frame: the light follows the cup. */
  requestFrame(): void;
  reduced(): boolean;
};

export type Desk = {
  layout(l: DeskLayout): void;
  /**
   * Where the book lies now (CSS px): its outer edges, which follow a leaf as
   * it turns; the edge the receipt is tucked under, or null with no pages on
   * the right; turning: a leaf is in the air.
   */
  book(left: number, right: number, slipRight: number | null, turning: boolean): void;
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
/** Table kept in the pen's canvas around it, wide enough for the standing pen's cast shadow. */
const PEN_ROOM = 90;
/** How a right-handed writer holds a pen: nib pointing up-left (~10:10), barrel extending down-right. */
const PEN_WRITE = -2.52;
/** Upright pitch (radians, ~55°) when held in the hand to write, and overhead camera height (units). */
const PEN_PITCH_MAX = 0.96;
const PEN_EYE = 1150;
/** How far the cover card stands out past the pages of the open book. */
const RIM = 2.5;
/** How far into the page the point of a pen carried in from the table goes before it writes, and the hand speed (units a second) under which it comes down. */
const NIB_INSET = 12;
const NIB_SPEED = 900;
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
  let L: DeskLayout = { vw: 0, vh: 0, u: 1, cx: 0, top: 0, W: 0, H: 0, show: false, book: { left: 0, right: 0, slipRight: null } };
  let disposed = false;
  let raf = 0;
  let steamTimer = 0;
  let last = 0;
  let clock = 0;

  function sprite(size: number, name: string): Sprite {
    const canvas = document.createElement("canvas");
    canvas.className = `desk-obj desk-obj--${name}`;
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

  const cupSprite = sprite(CUP_SPRITE, "cup");
  const cupStill = document.createElement("canvas");
  const note = document.createElement("p");
  note.className = "desk-note";
  host.appendChild(note);
  const cup = {
    x: 0,
    y: 0,
    tx: 0,
    ty: 0,
    placed: false,
    // Life size where the table has room for it, smaller beside a book that leaves less.
    k: 1,
    ripples: [] as Array<{ x: number; y: number; at: number }>,
    puffs: [] as Array<{ x: number; y: number; at: number; life: number; drift: number }>,
    nextPuff: 0,
    flavour: 0,
    noteTimer: 0,
    // The side of the coaster the note is on, 0 under it .. 1 above it, and the side it is going to.
    noteSide: 0,
    noteTo: 0,
    drawn: -1,
  };

  /** The cup's canvas, addressed in the cup's own units whatever its scale. */
  const cupArt = (canvas: HTMLCanvasElement): Sprite => ({
    canvas,
    ctx: canvas.getContext("2d")!,
    size: CUP_SPRITE,
    px: cupSprite.px * cup.k,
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

  function paintCupStill(): void {
    cupStill.width = cupSprite.canvas.width;
    cupStill.height = cupSprite.canvas.height;
    const still = cupArt(cupStill);
    const ctx = begin(still);
    const circle = (r: number, x = 0, y = 0) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
    };

    // Linen coaster: a low disc with a hemmed edge, and the weave of the cloth.
    castShadow(still, `rgba(${SHADOW}, 0.13)`, 11, SX * 5.5, SY * 5.5, () => {
      circle(COASTER_R);
      ctx.fill();
    });
    castShadow(still, `rgba(${SHADOW}, 0.34)`, 3.2, SX * 2.2, SY * 2.2, () => {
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

    // The cup stands tall: a long soft shadow down the light, a darker one at its foot.
    ctx.lineCap = "round";
    castShadow(still, `rgba(${SHADOW}, 0.19)`, 15, 0, 0, () => {
      ctx.lineWidth = CUP_R * 1.86;
      ctx.beginPath();
      ctx.moveTo(SX * 14, SY * 14);
      ctx.lineTo(SX * 66, SY * 66);
      ctx.stroke();
    });
    castShadow(still, `rgba(${SHADOW}, 0.3)`, 6.5, 0, 0, () => {
      ctx.lineWidth = CUP_R * 1.96;
      ctx.beginPath();
      ctx.moveTo(SX * 3.4, SY * 3.4);
      ctx.lineTo(SX * 21, SY * 21);
      ctx.stroke();
    });

    // Stoneware: cream glaze over a clay that shows through it in specks,
    // thinner and warmer where it breaks over an edge.
    const speckle = (seed: number, count: number, place: (i: number) => [number, number]) => {
      for (let i = 0; i < count; i++) {
        const [x, y] = place(i);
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
    castShadow(still, `rgba(${SHADOW}, 0.18)`, 7, SX * 7, SY * 7, () => {
      handle();
      ctx.fill();
    });
    castShadow(still, `rgba(${SHADOW}, 0.28)`, 2.6, SX * 2.6, SY * 2.6, () => {
      handle();
      ctx.fill();
    });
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
      castShadow(still, `rgba(255, 236, 208, ${alpha})`, 5.2, 0, 0, () => {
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

  function paintCup(t: number): void {
    const s = cupArt(cupSprite.canvas);
    const ctx = begin(s);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (cupStill.width > 1) ctx.drawImage(cupStill, 0, 0);
    ctx.setTransform(s.px, 0, 0, s.px, (s.size / 2) * s.px, (s.size / 2) * s.px);

    // Rings spreading over the coffee from where it was touched.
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
        const k = (t - r.at) / 1.7;
        for (let ring = 0; ring < 3; ring++) {
          const kk = k - ring * 0.13;
          if (kk <= 0 || kk >= 1) continue;
          const rad = 2.5 + 60 * Math.pow(kk, 0.8);
          const a = Math.pow(1 - kk, 1.6) * (1 - ring * 0.22) * Math.min(1, kk * 14);
          arc(r, rad + 2.4, 2.6, `rgba(12, 6, 3, ${0.13 * a})`);
          arc(r, rad, 3.2, `rgba(255, 226, 186, ${0.075 * a})`);
          arc(r, rad, 1, `rgba(255, 234, 202, ${0.15 * a})`);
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
    const x = clamp(cup.x, lo + half, Math.max(lo + half, hi - half));
    const reach = (COASTER_R * cup.k + 9) * L.u;
    const under = cup.y + reach;
    const over = cup.y - reach - tall;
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

  /** The small type by the pen: beside the barrel, on whichever side has table for it. */
  function placeHint(): void {
    const half = hint.offsetWidth / 2;
    const tall = hint.offsetHeight / 2;
    const lo = 6 + half;
    const hi = Math.max(lo, bookLeft() - 8 * L.u - half);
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
    cup.ripples.push({ x, y, at: clock });
    if (!api.reduced()) for (let i = 0; i < 3; i++) puff(clock + i * 0.12, true);
    sound.play("cup");
    const notes = site.desk.cup.notes;
    note.textContent = notes[cup.flavour++ % notes.length];
    placeNote();
    note.dataset.on = "1";
    clearTimeout(cup.noteTimer);
    cup.noteTimer = window.setTimeout(() => delete note.dataset.on, 2400);
    wake();
  }

  /* ------------------------------------------------------------------ pen */

  const penSprite = sprite(PEN_LEN + PEN_ROOM * 2, "pen");
  const hint = document.createElement("button");
  hint.type = "button";
  hint.className = "desk-hint";
  hint.tabIndex = -1;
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
    placed: false,
    drawn: NaN,
    drawnLift: 0,
    drawnPitch: 0,
    hintTimer: 0,
    // 0 nib touching oak/paper .. 1 nib hovering above the page ready to write.
    lift: 0,
    // 0 lying flat on the oak .. 1 pitched upright (~55°) in the writer's hand.
    pitch: 0,
    // Carried over the book: it no longer slides on the table, its point follows the hand.
    carried: false,
    // Picked up with a tap while the notes page lies open: it stays in the
    // hand with no button held, and writes only while the hand presses.
    poised: false,
    // Where it was picked up from, to be put back there.
    home: null as Pose | null,
    // The hand that has it (CSS px), where that hand was a frame ago, and its speed (px a second).
    hand: { x: 0, y: 0, x0: 0, y0: 0, v: 0 },
    // The drawing its point is writing on, while it is.
    pad: null as HTMLCanvasElement | null,
    // Being put back down on the table.
    glide: null as null | { from: Pose; to: Pose; lift: number; pitch: number; t: number; dur: number },
  };

  type Stops = Array<[number, string]>;
  /** Shading across a cylinder lying on the table at angle a, as gradient stops from one side to the other. */
  function cylinder(a: number, dark: number[], base: number[], bright: number[], gloss: number): Stops {
    // Across the pen, n = (−sin a, cos a); how far the light leans to that side.
    const lean = LIGHT.x * -Math.sin(a) + LIGHT.y * Math.cos(a);
    const hx = lean;
    const hz = LIGHT.z + 1;
    const hl = Math.hypot(hx, hz);
    const stops: Stops = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const y = t * 2 - 1;
      const z = Math.sqrt(Math.max(0, 1 - y * y));
      const diffuse = clamp(y * lean + z * LIGHT.z, 0, 1);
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
   */
  const PEN_GRIP = 44;
  const PEN_CONE = 26;
  const PEN_POINT = 10;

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
    // Nib height above paper: 0 when touching paper (drawing or resting), ~11u when poised hovering.
    const zNib = up * 11;

    // Half-width of the pen at a point along its true 3D length (-half cap .. +half nib).
    const radius = (x: number) =>
      x <= cone0 ? PEN_R : x <= half - PEN_POINT ? mix(PEN_R, 1.7, (x - cone0) / PEN_CONE) : mix(1.7, 0.45, (x - (half - PEN_POINT)) / PEN_POINT);
    // Overhead pinhole projection anchored at the nib (+half stays pinned at +half for any pitch).
    const zAt = (x: number) => zNib + (half - x) * sinT;
    const perspAt = (x: number) => PEN_EYE / (PEN_EYE - zAt(x));
    const pxAt = (x: number) => half - (half - x) * cosT * perspAt(x);
    const rAt = (x: number) => radius(x) * perspAt(x);

    const brass = cylinder(a, [124, 106, 78], [186, 166, 132], [224, 211, 184], 0.36);
    const walnut = cylinder(a, [48, 40, 32], [66, 56, 46], [98, 86, 74], 0.1);
    const steel = cylinder(a, [104, 98, 90], [170, 164, 155], [232, 228, 220], 0.5);
    const grad = (stops: Stops, r: number) => {
      const g = ctx.createLinearGradient(0, -r, 0, r);
      for (const [t, c] of stops) g.addColorStop(t, c);
      return g;
    };

    const outline = () => {
      const pts: Array<[number, number]> = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const x = mix(-half, cone0, i / steps);
        pts.push([pxAt(x), rAt(x)]);
      }
      pts.push([pxAt(half - PEN_POINT), rAt(half - PEN_POINT)]);
      pts.push([half, rAt(half)]);
      const xCap = pxAt(-half);
      const rCap = rAt(-half);
      const capRx = Math.max(2.6 * (1 - pitch), rCap * sinT * 0.92);
      ctx.beginPath();
      ctx.moveTo(xCap + capRx * (1 - pitch), -rCap);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], -pts[i][1]);
      for (let i = pts.length - 1; i >= 1; i--) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.lineTo(xCap + capRx * (1 - pitch), rCap);
      if (pitch > 0.04) {
        ctx.ellipse(xCap, 0, capRx, rCap, 0, Math.PI * 0.5, Math.PI * 1.5);
      } else {
        ctx.quadraticCurveTo(xCap, rCap, xCap, rCap - 2.6);
        ctx.lineTo(xCap, -rCap + 2.6);
        ctx.quadraticCurveTo(xCap, -rCap, xCap + 2.6, -rCap);
      }
      ctx.closePath();
    };

    // 1. Cast shadow on the oak / paper:
    // Flat on the table -> warm 3-layer barrel shadow.
    // Pitched upright in the hand -> true V-shaped tapered shadow anchored right at the
    // steel nib (razor-tight contact when drawing) and fanning/softening under the raised cap.
    if (pitch < 0.02) {
      ctx.save();
      ctx.rotate(a);
      for (const [alpha, blur, reach] of [
        [0.2 - 0.06 * up, 5.6 + 6 * up, 5 + 10.5 * up],
        [0.27 - 0.14 * up, 2.2 + 4.2 * up, 2.3 + 9 * up],
        [0.32 * (1 - up), 0.85 + 1.5 * up, 0.65 + 6 * up],
      ]) {
        castShadow(s, `rgba(${SHADOW}, ${alpha})`, blur, SX * reach, SY * reach, () => {
          outline();
          ctx.fill();
        });
      }
      ctx.restore();
    } else {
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
          r: radius(x0) * (1 + 0.011 * z),
        };
      };
      const slices = 14;
      for (let i = slices - 1; i >= 0; i--) {
        const d0 = (i / slices) * PEN_LEN;
        const d1 = ((i + 1) / slices) * PEN_LEN;
        const p0 = shadowPt(d0);
        const p1 = shadowPt(d1);
        const zm = (p0.z + p1.z) * 0.5;
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const blur = 0.85 + 0.072 * zm;
        const alpha = (0.31 / (1 + 0.018 * zm)) * (0.85 + 0.15 * pitch);
        castShadow(s, `rgba(${SHADOW}, ${alpha.toFixed(3)})`, blur, 0, 0, () => {
          ctx.beginPath();
          ctx.moveTo(p0.x + nx * p0.r, p0.y + ny * p0.r);
          ctx.lineTo(p1.x + nx * p1.r, p1.y + ny * p1.r);
          ctx.lineTo(p1.x - nx * p1.r, p1.y - ny * p1.r);
          ctx.lineTo(p0.x - nx * p0.r, p0.y - ny * p0.r);
          ctx.closePath();
          ctx.fill();
        });
      }
      // Crisp contact shade right where the steel nib kisses the paper while writing.
      if (zNib < 5) {
        const tip = shadowPt(0);
        const contact = 1 - zNib / 5;
        castShadow(s, `rgba(${SHADOW}, ${(0.36 * contact).toFixed(3)})`, 1.1 + zNib * 0.4, 0, 0, () => {
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, 1.35 + zNib * 0.15, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }

    ctx.rotate(a);
    ctx.save();
    outline();
    ctx.clip();

    // 2. Barrel, walnut grip, brass cone and steel point drawn in perspective slices.
    for (let x = -half; x < half; x += 1) {
      const xm = x + 0.5;
      const x0 = pxAt(x);
      const x1 = pxAt(Math.min(half, x + 1.15));
      const r = rAt(xm);
      const stops = xm < grip0 ? brass : xm < cone0 ? walnut : xm < half - PEN_POINT ? brass : steel;
      ctx.fillStyle = grad(stops, r);
      ctx.fillRect(x0, -r, Math.max(0.6, x1 - x0), r * 2);
    }

    // Brushed along its length: many fine short lines, lighter and darker than the metal.
    for (let i = 0; i < 64; i++) {
      const xStart = -half + 3 + hash(i + 90) * (grip0 + half - 30);
      const xEnd = Math.min(grip0 - 1, xStart + 14 + 60 * hash(i + 160));
      const xm = (xStart + xEnd) * 0.5;
      const p0 = pxAt(xStart);
      const p1 = pxAt(xEnd);
      const y = (hash(i + 20) * 2 - 1) * rAt(xm) * 0.9;
      ctx.fillStyle = hash(i) > 0.5 ? `rgba(255, 246, 226, ${0.05 + 0.07 * hash(i + 230)})` : `rgba(84, 64, 34, ${0.04 + 0.06 * hash(i + 300)})`;
      ctx.fillRect(p0, y, Math.max(0.5, p1 - p0), 0.26 * perspAt(xm));
    }

    // Patina: where a hand has held it the brass has gone a shade deeper, in soft patches.
    for (let i = 0; i < 12; i++) {
      const x = -half + 8 + hash(i + 400) * (grip0 + half - 16);
      const px = pxAt(x);
      const sc = perspAt(x);
      const y = (hash(i + 410) * 2 - 1) * rAt(x) * 0.6;
      const reach = (9 + 16 * hash(i + 420)) * Math.max(0.5, cosT) * sc;
      ctx.save();
      ctx.translate(px, y);
      ctx.scale(1, 0.34 / Math.max(0.55, cosT));
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
      const deep = hash(i + 430) > 0.4;
      g.addColorStop(0, deep ? "rgba(104, 82, 50, 0.1)" : "rgba(255, 244, 222, 0.07)");
      g.addColorStop(1, deep ? "rgba(104, 82, 50, 0)" : "rgba(255, 244, 222, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(-reach, -reach, reach * 2, reach * 2);
      ctx.restore();
    }

    // Fine knurling on the walnut: close rings, each with a hair of light on its near side.
    for (let x = grip0 + 2.4; x < cone0 - 2; x += 1.3) {
      const px = pxAt(x);
      const r = rAt(x);
      const k = Math.max(0.55, cosT * perspAt(x));
      ctx.fillStyle = "rgba(20, 14, 9, 0.2)";
      ctx.fillRect(px, -r, 0.36 * k, r * 2);
      ctx.fillStyle = "rgba(190, 168, 142, 0.07)";
      ctx.fillRect(px + 0.42 * k, -r, 0.3 * k, r * 2);
    }

    // Seams: the end of the cap, where the cap meets the barrel, and the brass rings that hold the grip.
    const seam = (x: number, strength: number) => {
      const px = pxAt(x);
      const r = rAt(x);
      const k = Math.max(0.6, cosT * perspAt(x));
      ctx.fillStyle = `rgba(70, 52, 26, ${0.42 * strength})`;
      ctx.fillRect(px, -r, 0.44 * k, r * 2);
      ctx.fillStyle = `rgba(255, 245, 222, ${0.3 * strength})`;
      ctx.fillRect(px + 0.48 * k, -r, 0.36 * k, r * 2);
    };
    seam(-half + 5.6, 0.8);
    seam(-half + 104, 1);
    seam(-half + 106.4, 0.55);
    for (const x of [grip0 - 2.6, cone0]) {
      const p0 = pxAt(x);
      const p1 = pxAt(x + 2.6);
      const r = rAt(x + 1.3);
      ctx.fillStyle = grad(brass, r);
      ctx.fillRect(p0, -r, Math.max(0.8, p1 - p0), r * 2);
      seam(x - 0.2, 0.9);
      seam(x + 2.4, 0.6);
    }
    seam(half - PEN_POINT - 0.3, 0.7);
    ctx.restore();

    // 3. The clip: a slim bar of the same brass, sprung from the end of the cap, foreshortened with the barrel.
    const clip0 = pxAt(-half + 7.2);
    const clip1 = pxAt(-half + 77.2);
    const clipScale = perspAt(-half + 42);
    const clipH = 2.9 * clipScale;
    const clip = () => {
      ctx.beginPath();
      ctx.roundRect(clip0, -clipH / 2, Math.max(2, clip1 - clip0), clipH, clipH / 2);
    };
    castShadow(s, `rgba(${SHADOW}, 0.3)`, 1.1, SX * 1.3, SY * 1.3, () => {
      clip();
      ctx.fill();
    });
    clip();
    ctx.fillStyle = grad(cylinder(a, [132, 113, 84], [196, 177, 143], [232, 221, 196], 0.42), clipH / 2);
    ctx.fill();
    ctx.fillStyle = "rgba(84, 64, 34, 0.3)";
    ctx.fillRect(pxAt(-half + 12.4), -clipH / 2, 0.4, clipH);
    ctx.beginPath();
    const bossR = 1.9 * perspAt(-half + 74.4);
    ctx.arc(pxAt(-half + 74.4), 0, bossR, 0, Math.PI * 2);
    ctx.fillStyle = grad(cylinder(a, [132, 113, 84], [196, 177, 143], [232, 221, 196], 0.42), bossR);
    ctx.fill();

    // 4. Raised circular brass cap end-face: invisible when lying flat, turning toward the camera as the pen stands up.
    if (sinT > 0.04) {
      const xCap = pxAt(-half);
      const rCap = rAt(-half);
      const capRx = rCap * sinT * 0.92;
      const capFace = ctx.createRadialGradient(xCap - capRx * 0.32, -rCap * 0.32, rCap * 0.1, xCap, 0, rCap * 1.15);
      capFace.addColorStop(0, "#ede2cb");
      capFace.addColorStop(0.55, "#cbb892");
      capFace.addColorStop(1, "#907b58");
      ctx.beginPath();
      ctx.ellipse(xCap, 0, capRx, rCap, 0, 0, Math.PI * 2);
      ctx.fillStyle = capFace;
      ctx.fill();
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = "rgba(74, 56, 30, 0.34)";
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(xCap, 0, Math.max(0.5, capRx - 0.8), Math.max(0.5, rCap - 0.8), 0, Math.PI * 0.85, Math.PI * 1.8);
      ctx.lineWidth = 0.55;
      ctx.strokeStyle = "rgba(255, 249, 236, 0.55)";
      ctx.stroke();
    }

    pen.drawn = a;
    pen.drawnLift = up;
    pen.drawnPitch = pitch;
  }

  type Body = Pose & { vx: number; vy: number; va: number };

  /**
   * Keep both ends of the pen on its table: left of the book, inside the
   * window. Let go, it meets each edge with a soft bounce and one muted
   * knock. In the hand it has no wall at the book (it is carried over it),
   * stops dead at the edges of the window, and makes no sound.
   */
  function penWalls(body: Body, held: boolean): void {
    const b = { x0: 8, x1: held ? L.vw - 8 : Math.max(16, bookLeft() - PEN_GAP * L.u), y0: 8, y1: L.vh - 8 };
    const inertia = Math.pow(PEN_LEN * L.u, 2) / 12;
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
          if (!held && vn < -150) sound.play("pen");
        }
      }
    }
  }

  /** The pose nearest to a given one (the pen's own, if none is given) in which all of the pen lies on its table. */
  function penRest(from: Pose = pen): Pose {
    const body: Body = { x: from.x, y: from.y, a: from.a, vx: 0, vy: 0, va: 0 };
    for (let i = 0; i < 6; i++) penWalls(body, false);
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
  function sketchPad(): HTMLCanvasElement | null {
    if (!api.live(site.desk.pen.face)) return null;
    if (!padCanvas?.isConnected) padCanvas = root.querySelector<HTMLCanvasElement>(`[data-face="${site.desk.pen.face}"] canvas[data-hold]`);
    return padCanvas;
  }

  /** Lift the point off the paper, if it was writing. */
  function penUp(): void {
    if (!pen.pad) return;
    const p = penPoint();
    nib(pen.pad, { kind: "up", x: p.x, y: p.y, t: performance.now() });
    pen.pad = null;
  }

  function toSketch(): void {
    api.goToFace(site.desk.pen.face);
  }

  /** Into the hand, to stay there: its point goes where the pointer does. */
  function pickUp(home: Pose, x: number, y: number): void {
    pen.poised = true;
    pen.home = home;
    pen.glide = null;
    pen.vx = pen.vy = pen.va = 0;
    Object.assign(pen.hand, { x, y, x0: x, y0: y, v: 0 });
    delete hint.dataset.on;
    root.dataset.deskCursor = "write";
  }

  /** Out of the hand: carried back to where it was picked up, and set down there. */
  function putBack(): void {
    if (!pen.poised) return;
    pen.poised = false;
    penUp();
    if (grab?.kind === "ink") grab = null;
    delete root.dataset.deskCursor;
    setDown(pen.home ?? penRest(), 0.5);
    pen.home = null;
    wake();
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
  };
  // Eight fallen cherry petals scattered across the sunlit oak beside the book.
  const petals: Petal[] = [
    { fx: 0.24, fy: 0.11, a: 0.7, tone: 0, scale: 1.06 },
    { fx: 0.6, fy: 0.2, a: 2.55, tone: 0.9, scale: 0.92 },
    { fx: 0.34, fy: 0.34, a: -1.15, tone: 0.4, scale: 0.85 },
    { fx: 0.2, fy: 0.6, a: 1.75, tone: 1, scale: 0.98 },
    { fx: 0.72, fy: 0.87, a: -2.4, tone: 0.3, scale: 0.88 },
    { fx: -0.24, fy: 0.35, a: 1.2, tone: 0.75, scale: 0.9 },
    { fx: -0.62, fy: 0.73, a: -0.58, tone: 0.2, scale: 1.05 },
    { fx: -0.3, fy: 0.91, a: -1.9, tone: 0.5, scale: 0.95 },
  ].map((p, i) => ({ ...p, sprite: sprite(72, `petal${i}`), x: 0, y: 0, vx: 0, vy: 0, va: 0, drawn: NaN }));
  // Petals lie flat on the wood, under the tall ceramic cup and the pen.
  for (const p of petals) host.insertBefore(p.sprite.canvas, cupSprite.canvas);
  let petalsPlaced = false;

  function paintPetal(p: Petal): void {
    const s = p.sprite;
    const ctx = begin(s);
    const len = PETAL_LEN * p.scale;
    const wide = 9.4 * p.scale;
    const shape = () => {
      ctx.beginPath();
      ctx.moveTo(0, len / 2);
      ctx.bezierCurveTo(wide * 0.95, len * 0.28, wide * 1.05, -len * 0.28, wide * 0.3, -len / 2);
      ctx.quadraticCurveTo(0, -len * 0.38, -wide * 0.3, -len / 2);
      ctx.bezierCurveTo(-wide * 1.05, -len * 0.28, -wide * 0.95, len * 0.28, 0, len / 2);
      ctx.closePath();
    };
    ctx.rotate(p.a);
    // A petal curls a little off the table, so its shadow stands clear of it.
    castShadow(s, `rgba(${SHADOW}, 0.34)`, 2.4, SX * 2, SY * 2, () => {
      shape();
      ctx.fill();
    });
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
   * farther on the air the page pushes ahead of it. Returns whether it did.
   */
  function petalWalls(p: Petal): boolean {
    const m = PETAL_GAP * L.u;
    if (p.x < m) (p.x = m), (p.vx = Math.abs(p.vx) * 0.3);
    if (p.x > L.vw - m) (p.x = L.vw - m), (p.vx = -Math.abs(p.vx) * 0.3);
    if (p.y < m) (p.y = m), (p.vy = Math.abs(p.vy) * 0.3);
    if (p.y > L.vh - m) (p.y = L.vh - m), (p.vy = -Math.abs(p.vy) * 0.3);
    const x0 = bookLeft() - m;
    const x1 = bookRight() + m;
    if (p.x <= x0 || p.x >= x1) return false;
    const toLeft = p.x - x0 < x1 - p.x;
    p.x = toLeft ? x0 : x1;
    p.vx = (toLeft ? -1 : 1) * Math.max(Math.abs(p.vx) * 0.3, 34 * L.u);
    if (Math.abs(p.va) < 0.3) p.va += (hash(p.fx * 31 + clock) - 0.5) * 1.6;
    return true;
  }

  /* ----------------------------------------------------------------- slip */

  const port = document.createElement("div");
  port.className = "slip-port";
  const slip = document.createElement("button");
  slip.type = "button";
  slip.className = "slip";
  slip.tabIndex = -1;
  const paper = document.createElement("span");
  paper.className = "slip-paper";
  {
    // Torn from the roll: a fine sawtooth along the head and the foot.
    const teeth = 26;
    const pts: string[] = [];
    for (let i = 0; i <= teeth; i++) pts.push(`${((i / teeth) * 100).toFixed(2)}% ${i % 2 ? "0" : "1.1%"}`);
    for (let i = teeth; i >= 0; i--) pts.push(`${((i / teeth) * 100).toFixed(2)}% ${i % 2 ? "100%" : "98.9%"}`);
    paper.style.clipPath = `polygon(${pts.join(", ")})`;
    const d = site.desk.slip;
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const line = (cls: string, text: string) => {
      const el = document.createElement("span");
      el.className = cls;
      el.textContent = text;
      paper.appendChild(el);
      return el;
    };
    line("slip-title", d.title);
    line("slip-rule", "");
    line("slip-row", `${d.arrived}  ${hhmm}`);
    line("slip-rule", "");
    for (const item of d.items) line("slip-row", item);
    line("slip-rule", "");
    line("slip-quote", d.lines[Math.floor(Math.random() * d.lines.length)]);
    line("slip-total", d.total);
    line("slip-tab", d.tab);
  }
  slip.appendChild(paper);
  // The shade of the pages that lie on it: not on the slip but in the port,
  // at the edge of the book, where it stays while the slip slides under it.
  const shade = document.createElement("span");
  shade.className = "slip-shade";
  port.append(slip, shade);
  // Under everything else on the table: the cup may stand on it.
  host.prepend(port);
  const slipState = {
    out: false,
    right: null as number | null,
    shownRight: NaN,
    tucked: true,
    scale: 1,
    drag: null as null | { id: number; x0: number; moved: boolean },
  };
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
    slipState.out = out;
    slip.dataset.out = out ? "1" : "0";
    sound.play("slip");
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
    | { kind: "pen"; id: number; s: number; x0: number; y0: number; moved: boolean; px: number; py: number; home: Pose }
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
  const onCup = (x: number, y: number) => Math.hypot(x - cup.x, y - cup.y) <= COASTER_R * cup.k * L.u;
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
    hint.dataset.on = "1";
    clearTimeout(pen.hintTimer);
    pen.hintTimer = window.setTimeout(() => delete hint.dataset.on, 1600);
  }

  function onDown(e: PointerEvent): void {
    if (!L.show || e.button !== 0 || grab) return;
    const x = e.clientX;
    const y = e.clientY;
    if (pen.poised) {
      const pad = sketchPad();
      if (pad && e.target === pad && inBox(pad.getBoundingClientRect(), x, y)) {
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
      const home = pen.glide ? pen.glide.to : { x: pen.x, y: pen.y, a: pen.a };
      pen.glide = null;
      Object.assign(pen.hand, { x, y, x0: x, y0: y, v: 0 });
      grab = { kind: "pen", id: e.pointerId, s, x0: x, y0: y, moved: false, px: x, py: y, home };
    } else if (onCup(x, y)) {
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
      e.stopPropagation();
      if (grab.kind !== "ink" && !grab.moved && Math.hypot(x - grab.x0, y - grab.y0) > 4) grab.moved = true;
      if (grab.kind === "cup") {
        const b = cupBounds();
        cup.tx = clamp(x + grab.dx, b.x0, b.x1);
        cup.ty = clamp(y + grab.dy, b.y0, b.y1);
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
    const want = overPen || onCup(x, y) ? "grab" : "";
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
    if (g.kind === "pen" && g.moved) {
      penUp();
      if (pen.carried) {
        // Let go over the book: the book opens at the page to draw on, if
        // it was not open there, and the pen goes back where it was taken from.
        pen.carried = false;
        const overBook = e.clientX <= bookRight() && e.clientY >= L.top && e.clientY <= L.top + L.H;
        if (overBook && !api.live(site.desk.pen.face)) toSketch();
        setDown(g.home, 0.56);
      } else {
        // Let go with an end of it still over the book: it is laid beside the book.
        const rest = penRest();
        if (Math.hypot(rest.x - pen.x, rest.y - pen.y) > 0.5 || Math.abs(rest.a - pen.a) > 0.002) setDown(rest, 0.3);
      }
    }
    if (!g.moved) {
      const now = performance.now();
      const twice = lastTap.pen && now - lastTap.at < 340 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24;
      lastTap = { at: now, x: e.clientX, y: e.clientY, pen: g.kind === "pen" };
      if (g.kind === "cup") {
        tapCup(e.clientX, e.clientY);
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

  function onKey(e: KeyboardEvent): void {
    if (e.key === "Escape") putBack();
  }

  window.addEventListener("keydown", onKey);
  root.addEventListener("folio:breeze", onBreeze);
  root.addEventListener("pointerdown", onDown, true);
  root.addEventListener("pointermove", onMove, true);
  root.addEventListener("pointerup", onUp, true);
  root.addEventListener("pointercancel", onUp, true);

  /* ----------------------------------------------------------------- book */

  /**
   * Bring the edges of the book to where the folio has them, at SWEEP at
   * most, and move what they reach out of their way: the cup, the pen where
   * it lies, the petals. The folio calls this (through book()) in the frame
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
    cup.tx = clamp(cup.tx, cb.x0, cb.x1);
    if (cup.x < cb.x0) {
      cup.x = cb.x0;
      place(cupSprite, cup.x, cup.y);
      if (note.dataset.on) placeNote();
      api.requestFrame();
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
    if (!raf && !disposed && L.show) raf = requestAnimationFrame(tick);
  }

  function tick(now: number): void {
    raf = 0;
    if (disposed || !L.show) return;
    const dt = last ? Math.min(0.04, (now - last) / 1000) : 1 / 20;
    last = now;
    clock += dt;
    let moving = false;
    const calm = api.reduced();

    // An edge of the book still on its way (see sweepBook) goes on.
    const swept = sweepBook(now);

    // Cup: follows the hand with the drag of the cloth on the wood, and
    // gives way to the book: its edge is a wall, and the cup is never under it.
    const k = 1 - Math.exp(-dt * 13);
    const cx0 = cup.x;
    const cy0 = cup.y;
    const cb = cupBounds();
    cup.tx = clamp(cup.tx, cb.x0, cb.x1);
    cup.ty = clamp(cup.ty, cb.y0, cb.y1);
    cup.x += (cup.tx - cup.x) * k;
    cup.y += (cup.ty - cup.y) * k;
    if (Math.hypot(cup.tx - cup.x, cup.ty - cup.y) < 0.05) {
      cup.x = cup.tx;
      cup.y = cup.ty;
    } else {
      moving = true;
    }
    cup.x = Math.max(cup.x, cb.x0);
    if (cup.noteSide !== cup.noteTo) {
      const step = dt * 5;
      cup.noteSide = Math.abs(cup.noteTo - cup.noteSide) <= step ? cup.noteTo : cup.noteSide + Math.sign(cup.noteTo - cup.noteSide) * step;
    }
    const noteMoving = cup.noteSide !== cup.noteTo;
    if (cup.x !== cx0 || cup.y !== cy0) {
      place(cupSprite, cup.x, cup.y);
      placeNote();
      api.requestFrame();
    } else if (noteMoving || (swept && note.dataset.on)) {
      placeNote();
    }
    cup.ripples = cup.ripples.filter((r) => clock - r.at < 2.2);
    cup.puffs = cup.puffs.filter((p) => clock - p.at < p.life);
    if (!calm && clock >= cup.nextPuff) {
      puff(clock, false);
      cup.nextPuff = clock + 0.55 + Math.random() * 0.5;
    }
    // Steam is slow: about twenty frames a second are plenty for it.
    const cupBusy = cup.ripples.length > 0 || cup.puffs.length > 0;
    if (cupBusy && (cup.ripples.length > 0 || clock - cup.drawn > 0.045)) {
      paintCup(clock);
      cup.drawn = clock;
    } else if (!cupBusy && cup.drawn !== 0) {
      paintCup(clock);
      cup.drawn = 0;
    }
    if (cupBusy) moving = true;
    let onlySteam = !moving || (cup.ripples.length === 0 && cup.x === cup.tx && cup.y === cup.ty);
    if (swept || noteMoving) {
      moving = true;
      onlySteam = false;
    }

    // Pen: a rigid body pulled by a spring at the point it was taken; over
    // the book, or picked up to write, it is in the hand, and its point goes
    // where the hand does.
    const held = grab?.kind === "pen" ? grab : null;
    if (held) {
      const edge = bookLeft();
      if (!pen.carried && held.px > edge + 2 * L.u) {
        pen.carried = true;
        delete hint.dataset.on;
      } else if (pen.carried && held.px < edge - 6 * L.u) {
        // Back over its own table: it is held by the grip now, and lies down again.
        pen.carried = false;
        penUp();
        held.s = PEN_LEN / 2 - PEN_POINT - PEN_CONE - PEN_GRIP / 2;
      }
    }
    const inHand = pen.poised || (!!held && pen.carried);
    const cursor = inHand ? "write" : held ? "grabbing" : null;
    if (cursor && root.dataset.deskCursor !== cursor) root.dataset.deskCursor = cursor;
    const hand = pen.hand;
    hand.v = mix(hand.v, Math.hypot(hand.x - hand.x0, hand.y - hand.y0) / dt, 0.5);
    hand.x0 = hand.x;
    hand.y0 = hand.y;
    const px0 = pen.x;
    const py0 = pen.y;
    let liftTo = 0;
    let pitchTo = 0;
    let settled = true;
    const gliding = !!pen.glide;
    if (pen.glide) {
      const g = pen.glide;
      // The book may have opened over the place it is going to: it is put down beside the book.
      g.to = penRest(g.to);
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
      const rect = pad?.getBoundingClientRect();
      const ready = Math.hypot(p.x - hand.x, p.y - hand.y) < 5 * L.u && turned < 0.12;
      let touch = false;
      if (pad && rect && inBox(rect, p.x, p.y)) {
        if (pen.poised) {
          // Picked up, it writes while the hand presses it to the paper.
          touch = grab?.kind === "ink" && (pen.pad === pad || ready);
        } else {
          // Carried in from the table it comes down by itself, but not in
          // passing: once it is well onto the page, and the hand has slowed
          // to write. So the way in leaves no line from the edge of the page.
          touch = pen.pad === pad || (ready && inBox(rect, p.x, p.y, NIB_INSET * L.u) && hand.v < NIB_SPEED * L.u);
        }
      }
      if (pad && touch) {
        nib(pad, { kind: pen.pad === pad ? "move" : "down", x: p.x, y: p.y, t: now, soft: !pen.poised });
        pen.pad = pad;
      } else {
        penUp();
      }
      // Touching paper drops the steel nib cleanly to z = 0; poised hovers slightly above.
      liftTo = pen.pad ? 0 : 1;
    } else {
      const inertia = Math.pow(PEN_LEN * L.u, 2) / 12;
      const steps = 2;
      for (let i = 0; i < steps; i++) {
        const h = dt / steps;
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
        pen.x += pen.vx * h;
        pen.y += pen.vy * h;
        pen.a += pen.va * h;
        // The edge of the book, as it opens, moves the pen out of its way.
        penWalls(pen, !!held);
      }
    }
    if (!pen.glide) {
      pen.lift += (liftTo - pen.lift) * (1 - Math.exp(-dt * (pen.pad ? 22 : 13)));
      if (Math.abs(liftTo - pen.lift) < 0.01) pen.lift = liftTo;
      pen.pitch += (pitchTo - pen.pitch) * (1 - Math.exp(-dt * 12));
      if (Math.abs(pitchTo - pen.pitch) < 0.008) pen.pitch = pitchTo;
    }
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
      placeHint();
    }
    const liftOff = Math.abs(pen.lift - pen.drawnLift);
    const pitchOff = Math.abs(pen.pitch - pen.drawnPitch);
    if (
      !(Math.abs(pen.a - pen.drawn) < 0.004) ||
      liftOff > 0.012 ||
      pitchOff > 0.01 ||
      (liftOff > 0 && pen.lift === liftTo) ||
      (pitchOff > 0 && pen.pitch === pitchTo)
    ) {
      paintPen();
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

    if (moving && !onlySteam) {
      raf = requestAnimationFrame(tick);
    } else if (moving) {
      // Nothing but steam is moving: a slow clock is enough.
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
      if (!l.show) {
        cancelAnimationFrame(raf);
        clearTimeout(steamTimer);
        steamTimer = 0;
        raf = 0;
        last = 0;
        placeSlip();
        return;
      }
      const margin = l.vw - (l.cx + l.W);
      // The cup at life size needs its coaster's width of table; with less, it is a smaller cup.
      cup.k = clamp((margin / l.u - RIM - CUP_GAP + CUP_BLEED) / (2 * COASTER_R), 0.6, 1);
      cupSprite.size = CUP_SPRITE * cup.k;
      for (const s of [cupSprite, penSprite, ...petals.map((p) => p.sprite)]) fit(s);

      const cb = cupBounds();
      if (!cup.placed) {
        // Beside where the open spread ends, so that opening the book leaves it where it stands.
        cup.tx = l.cx + l.W + Math.max(margin * 0.54, (RIM + CUP_GAP + COASTER_R * cup.k) * l.u);
        cup.ty = l.top + 62 * l.u;
        cup.placed = true;
      }
      cup.tx = clamp(cup.tx, cb.x0, cb.x1);
      cup.ty = clamp(cup.ty, cb.y0, cb.y1);
      cup.x = cup.tx;
      cup.y = cup.ty;
      place(cupSprite, cup.x, cup.y);
      placeNote();
      paintCupStill();
      paintCup(clock);

      if (!pen.placed) {
        // Left where it was put down: leaning a little off the upright, low on the table left of the book.
        pen.x = (l.cx - l.W) * 0.5;
        pen.y = l.top + l.H - 150 * l.u;
        pen.a = -1.24;
        pen.placed = true;
      }
      pen.vx = pen.vy = pen.va = 0;
      if (pen.glide) Object.assign(pen, pen.glide.to, { glide: null, lift: 0, pitch: 0 });
      if (pen.home) pen.home = penRest(pen.home);
      // A pen in the hand is where the hand has it; one on the table stays on the table.
      if (grab?.kind !== "pen") Object.assign(pen, penRest());
      place(penSprite, pen.x, pen.y);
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
    book(left, right, slipRight, turning) {
      if (turning && slipState.out) setSlip(false);
      // Picked up to write on a page that is no longer open: the pen goes back to the table.
      if (pen.poised && !sketchPad()) putBack();
      if (slipRight !== slipState.right) {
        slipState.right = slipRight;
        placeSlip();
      }
      if (left === book.to.left && right === book.to.right) return;
      book.to.left = left;
      book.to.right = right;
      sweepBook(performance.now());
      wake();
    },
    cup: () => ({ x: cup.x, y: cup.y, amount: L.show ? 1 : 0, radius: COASTER_R * cup.k }),
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      clearTimeout(steamTimer);
      clearTimeout(cup.noteTimer);
      clearTimeout(pen.hintTimer);
      window.removeEventListener("keydown", onKey);
      root.removeEventListener("folio:breeze", onBreeze);
      root.removeEventListener("pointerdown", onDown, true);
      root.removeEventListener("pointermove", onMove, true);
      root.removeEventListener("pointerup", onUp, true);
      root.removeEventListener("pointercancel", onUp, true);
      delete root.dataset.deskCursor;
      host.replaceChildren();
    },
  };
}
