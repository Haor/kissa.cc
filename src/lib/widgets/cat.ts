/**
 * The sketch that is already on page 09 when it is opened: a café cat asleep
 * sitting up, its tail round its feet, a cup beside it. It is not a picture
 * laid on the page: it is a list of pen strokes, given to the same nib that
 * draws the reader's lines, so it has the pools, swells and hair-ends of ink.
 *
 * Each stroke is a path in a design space about 106 wide and 124 high, and
 * the width of the line at even steps along it. The cat sits in the lower
 * right of the page and is sized to it.
 */

import { rng } from "./runtime";
import type { Dab } from "./sketchpad";

/** The design space the strokes are written in, and its middle. */
const WIDE = 106;
const HIGH = 124;
const MID = { x: 53, y: 62 };
/** The head is carried a little to one side, about the nape. */
const NAPE = { x: 56, y: 63 };
const TILT = -0.055;

type Pen = {
  /** "M x y C x1 y1 x2 y2 x y …", design units. */
  d: string;
  /** Line width at even steps along the stroke. */
  w: number[];
  /** Part of the head: turned with it. */
  head?: boolean;
  /** The pen leaves the paper slowly: the end thins to a hair over this share of the stroke (default 0.16). */
  tail?: number;
};

const PENS: Pen[] = [
  // Head: left ear, brow, right ear, then a cheek down each side to the chin.
  { d: "M34.6 33.6 C31.8 25 30.4 15.6 31 8.4 C36.2 11.6 42.6 17 47.6 22.8", w: [1.4, 2, 1.1, 1.8, 1.2], head: true, tail: 0.1 },
  { d: "M46.9 23.2 C52 20.9 59.6 20.7 64.8 22.6", w: [1.3, 1.6, 1.2], head: true },
  { d: "M64.3 22.9 C69.4 17.2 75.8 11.8 81.4 9 C81.9 15.6 80.3 24.6 77.3 33.2", w: [1.3, 1.9, 1.1, 2, 1.3], head: true, tail: 0.1 },
  { d: "M34.3 33.2 C27.2 39.4 25.8 50.2 31.8 56.8 C35.6 60.9 41.4 62.9 47.4 63.5", w: [1.3, 1.9, 2.3, 1.9, 1.2], head: true },
  { d: "M77.6 32.8 C84.9 39 86.2 50 80.2 56.8 C76.4 61 70.4 63 64.6 63.6", w: [1.3, 1.9, 2.3, 1.8, 1.1], head: true },
  { d: "M47.9 63.7 C52.6 65 59.6 65 64.2 63.8", w: [0.9, 1.1, 0.8], head: true },
  // Inside of the ears, and three marks on the brow.
  { d: "M38 26 C36.2 21 35.2 17 35 13.8", w: [1, 0.8, 0.45], head: true, tail: 0.4 },
  { d: "M74.4 26.2 C76 21.4 77 17.4 77.3 14.3", w: [1, 0.8, 0.45], head: true, tail: 0.4 },
  { d: "M51.3 25.4 C51 27.2 50.9 29 51.1 30.7", w: [1.3, 1, 0.5], head: true, tail: 0.5 },
  { d: "M56 24.6 C56.1 27 56 29.4 56.2 31.8", w: [1.4, 1.1, 0.5], head: true, tail: 0.5 },
  { d: "M60.7 25.3 C61 27.1 61.2 28.9 61 30.6", w: [1.3, 1, 0.5], head: true, tail: 0.5 },
  // Eyes shut in sleep.
  { d: "M40.6 43.4 C42.6 47.9 48.9 48 51.2 43.9", w: [1.2, 1.8, 1.7, 1.1], head: true, tail: 0.22 },
  { d: "M60.8 43.9 C63 48 69.3 47.9 71.5 43.3", w: [1.2, 1.8, 1.7, 1.1], head: true, tail: 0.22 },
  // Nose, and the mouth in two small curls from under it.
  { d: "M54.2 50 C55.4 49.6 56.7 49.6 57.8 50 C57.3 51.2 56.7 52 56 52.4 C55.4 52 54.7 51.2 54.2 50", w: [1.3, 1.4, 1.3, 1.2], head: true, tail: 0 },
  { d: "M56 52.6 C56 53.4 56 54 55.9 54.6 C55.2 57.6 51.8 57.7 50.6 55.3", w: [1.1, 1.1, 1, 0.7], head: true, tail: 0.3 },
  { d: "M56.1 54.6 C56.8 57.6 60.2 57.7 61.5 55.2", w: [1, 1, 0.7], head: true, tail: 0.3 },
  // Whiskers: three a side, quick and light.
  { d: "M37.2 51 C31 49.6 25 48.2 19 47.2", w: [0.85, 0.65, 0.35], head: true, tail: 0.6 },
  { d: "M36.6 53.7 C30 53.6 24 54 17.4 54.9", w: [0.85, 0.65, 0.35], head: true, tail: 0.6 },
  { d: "M37.2 56.3 C31 57.6 25.6 59.6 20 62.4", w: [0.85, 0.65, 0.35], head: true, tail: 0.6 },
  { d: "M74.9 50.8 C81 49.5 87 48.3 93.2 47.4", w: [0.85, 0.65, 0.35], head: true, tail: 0.6 },
  { d: "M75.4 53.6 C82 53.4 88 53.9 94.6 54.7", w: [0.85, 0.65, 0.35], head: true, tail: 0.6 },
  { d: "M74.8 56.2 C81 57.4 86.6 59.5 92 62", w: [0.85, 0.65, 0.35], head: true, tail: 0.6 },
  // Body: a shoulder down each side, a ruff under the chin.
  { d: "M40.6 63.4 C32.6 70 27.2 83 27.6 96 C27.8 101.4 29.4 106 32.2 109.4", w: [1.3, 1.9, 2.3, 2.1, 1.5, 1] },
  { d: "M71.6 63.6 C79.6 70 85.2 82 85.6 93 C85.7 96 85.4 98.4 84.6 100.4", w: [1.3, 1.9, 2.2, 1.7, 1.1] },
  { d: "M50.4 67.8 C51.8 71.2 53.4 71.6 55 68.9 C56 71.9 58 72.1 59.6 69.3 C60.4 71.7 61.6 71.9 62.7 69.8", w: [1, 1.2, 0.9, 1.2, 0.9, 1.1, 0.6], tail: 0.1 },
  // Fore legs, their paws together, and the toes.
  { d: "M47 80 C45.6 89 44.6 98.4 45 104.4 C45.4 109.4 48 111.9 51.4 111.7 C54.4 111.5 55.8 109 55.7 105.4", w: [1, 1.5, 1.9, 2, 1.6, 1] },
  { d: "M56 85 C55.8 92 55.6 99 55.7 105", w: [0.8, 0.9, 0.6], tail: 0.3 },
  { d: "M65 80.4 C66.4 89.4 67.4 98.6 67 104.6 C66.6 109.5 64 111.9 60.6 111.7 C57.6 111.5 56.3 109 56.4 105.6", w: [1, 1.5, 1.9, 2, 1.6, 1] },
  { d: "M49.2 107.5 C49.3 108.5 49.4 109.5 49.4 110.4", w: [0.9, 0.5], tail: 0.5 },
  { d: "M52.3 107.8 C52.3 108.8 52.3 109.7 52.2 110.6", w: [0.9, 0.5], tail: 0.5 },
  { d: "M59.7 107.8 C59.7 108.8 59.8 109.7 59.8 110.6", w: [0.9, 0.5], tail: 0.5 },
  { d: "M62.8 107.5 C62.7 108.5 62.6 109.5 62.6 110.4", w: [0.9, 0.5], tail: 0.5 },
  // Tail: out from the haunch, round the feet to its tip, and back along its upper side.
  {
    d: "M84.4 99 C97 98 105.2 106 100.4 113 C95.8 119.6 81 122 66 121.3 C56 120.8 46.6 120 40 118.2 C35.2 116.8 33 113.2 34.9 110.3 C36.2 108.5 38.7 108.6 39.7 110.5 C40.6 112.3 44.4 113.7 50.4 114.5 C61 115.7 76 115.7 85 113.2 C89.8 111.8 90.9 107.9 86.4 105.4",
    w: [1.6, 2.2, 2.4, 2.2, 2, 1.8, 1.5, 1.2, 1.1, 1.2, 1.4, 1.4, 1.3, 1],
    tail: 0.06,
  },
  { d: "M101.4 107.8 C98 108.8 94.6 109.2 91.4 109", w: [1.3, 1, 0.6], tail: 0.4 },
  { d: "M82 121 C81 119.2 80.6 117.2 81 115.4", w: [1.3, 1, 0.6], tail: 0.4 },
  { d: "M67.4 121 C66.6 119.2 66.4 117.4 66.8 115.8", w: [1.2, 1, 0.6], tail: 0.4 },
  // The cup beside it: rim, bowl, handle, saucer, and its steam.
  { d: "M5.4 107 C5.4 104.7 20.6 104.7 20.6 107 C20.6 109.3 5.4 109.3 5.4 107", w: [1, 1.2, 1, 1.1, 0.9], tail: 0 },
  { d: "M5.5 107.6 C5.9 113.6 7.6 117.6 10.4 118.7 C12 119.2 14 119.2 15.6 118.7 C18.4 117.6 20.1 113.6 20.5 107.6", w: [1.1, 1.5, 1.6, 1.5, 1.1] },
  { d: "M5.7 109.6 C1.3 109.3 1.5 115 6.7 115.1", w: [0.9, 1.2, 0.9] },
  { d: "M2.6 120.4 C8 122.2 18 122.2 23.6 120.3", w: [0.8, 1.1, 0.7], tail: 0.3 },
  { d: "M11.2 102.4 C9.4 99.6 13 97.3 11.3 94", w: [0.9, 0.7, 0.4], tail: 0.6 },
  { d: "M15.6 101.8 C14.2 99.7 16.9 97.9 15.6 95.4", w: [0.8, 0.6, 0.35], tail: 0.6 },
];

type Pt = { x: number; y: number };

function cubic(a: Pt, b: Pt, c: Pt, d: Pt, t: number): Pt {
  const u = 1 - t;
  const k0 = u * u * u;
  const k1 = 3 * u * u * t;
  const k2 = 3 * u * t * t;
  const k3 = t * t * t;
  return { x: a.x * k0 + b.x * k1 + c.x * k2 + d.x * k3, y: a.y * k0 + b.y * k1 + c.y * k2 + d.y * k3 };
}

/** The path as a fine chain of points, with the distance run at each. */
function chain(d: string): { pts: Pt[]; run: number[] } {
  const n = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  const pts: Pt[] = [{ x: n[0], y: n[1] }];
  for (let i = 2; i + 5 < n.length; i += 6) {
    const a = pts[pts.length - 1];
    const b = { x: n[i], y: n[i + 1] };
    const c = { x: n[i + 2], y: n[i + 3] };
    const e = { x: n[i + 4], y: n[i + 5] };
    for (let k = 1; k <= 28; k++) pts.push(cubic(a, b, c, e, k / 28));
  }
  const run = [0];
  for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { pts, run };
}

/** Width at a share of the way along: the steps are joined with an easy curve. */
function widthAt(w: number[], k: number): number {
  const at = k * (w.length - 1);
  const i = Math.min(w.length - 2, Math.floor(at));
  const f = at - i;
  const s = f * f * (3 - 2 * f);
  return w[i] + (w[i + 1] - w[i]) * s;
}

/**
 * The strokes of the cat for a page of w × h logical units: it takes the
 * lower right of the page, about a third of it each way.
 */
export function catStrokes(w: number, h: number): Dab[][] {
  const scale = Math.min((w * 0.36) / WIDE, (h * 0.32) / HIGH);
  const at = { x: w * 0.7, y: h * 0.72 };
  const cos = Math.cos(TILT);
  const sin = Math.sin(TILT);
  const r = rng(907);
  return PENS.map((pen) => {
    const { pts, run } = chain(pen.d);
    const length = run[run.length - 1];
    const count = Math.max(5, Math.round(length / 1.3));
    const lift = pen.tail ?? 0.16;
    // A hand is never quite steady: the line wanders a quarter of a unit, slowly.
    const p1 = r() * 6.28;
    const p2 = r() * 6.28;
    const dabs: Dab[] = [];
    let j = 0;
    for (let i = 0; i <= count; i++) {
      const k = i / count;
      const want = k * length;
      while (j < run.length - 2 && run[j + 1] < want) j++;
      const f = run[j + 1] > run[j] ? (want - run[j]) / (run[j + 1] - run[j]) : 0;
      const a = pts[j];
      const b = pts[j + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const sway = (Math.sin(p1 + want * 0.13) + 0.6 * Math.sin(p2 + want * 0.31)) * 0.17 * Math.min(1, length / 14);
      let x = a.x + (b.x - a.x) * f - ((b.y - a.y) / len) * sway;
      let y = a.y + (b.y - a.y) * f + ((b.x - a.x) / len) * sway;
      if (pen.head) {
        const dx = x - NAPE.x;
        const dy = y - NAPE.y;
        x = NAPE.x + dx * cos - dy * sin;
        y = NAPE.y + dx * sin + dy * cos;
      }
      const end = lift > 0 ? Math.min(1, (1 - k) / lift) : 1;
      const width = widthAt(pen.w, k) * (0.34 + 0.66 * end * (2 - end));
      dabs.push({ x: at.x + (x - MID.x) * scale, y: at.y + (y - MID.y) * scale, w: width * (0.4 + 0.6 * scale) });
    }
    return dabs;
  });
}
