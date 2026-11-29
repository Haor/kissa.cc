/**
 * Physical model of the folio.
 *
 * Desktop: a small hand-bound booklet of six leaves turning around the spine.
 * The first and the last leaf are the cover card, the four between them are
 * the inner sheets. State s = number of leaves turned to the left:
 *   0 front cover · 1 spread I (01 | 02) · 2 spread II (03 | 04) ·
 *   3 spread III (05 | 06) · 4 spread IV (07 | 08) · 5 spread V (09 | 10) ·
 *   6 back cover
 *
 * Mobile: a single-leaf pad. Every face is its own leaf with a blank back,
 * so each step is one page turn: cover → 01 → … → 10 → back.
 *
 * The cover card is latte outside and oat inside, so a leaf has a paper per
 * face, not one for the whole sheet.
 */

export const FACE_IDS = ["cover", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10", "back"] as const;
export type FaceId = (typeof FACE_IDS)[number];

/**
 * Paper stock of a face.
 *   0 = latte cotton card (#D9CCB9): front and back cover
 *   1 = oat cotton sheet (#F4EDE2): pages 01 and 10, inside the cover card
 *   2 = ivory cotton sheet (#FAF6EE): pages 02 to 09
 */
export type Paper = 0 | 1 | 2;

export const PAPER: Record<FaceId, Paper> = {
  cover: 0,
  p1: 1,
  p2: 2,
  p3: 2,
  p4: 2,
  p5: 2,
  p6: 2,
  p7: 2,
  p8: 2,
  p9: 2,
  p10: 1,
  back: 0,
};

/** Fiber seed per face, so every face has its own grain. */
export const SEED = Object.fromEntries(FACE_IDS.map((id, i) => [id, i])) as Record<FaceId, number>;

export type Leaf = {
  front: FaceId;
  back: FaceId | null;
  /** Paper of the back when it carries no face (single-leaf layout). */
  blank: Paper;
  /** How much the print on the far side shows through once the leaf is lifted. */
  bleed: number;
};

export type Book = {
  kind: "spread" | "pad";
  leaves: Leaf[];
  /** Highest state. Spread: all leaves turned. Pad: the last leaf is never turned. */
  maxState: number;
};

// The cover card is opaque; only the thin inner sheets let a trace of print through.
export const SPREAD_BOOK: Book = {
  kind: "spread",
  leaves: [
    { front: "cover", back: "p1", blank: 1, bleed: 0 },
    { front: "p2", back: "p3", blank: 2, bleed: 0.02 },
    { front: "p4", back: "p5", blank: 2, bleed: 0.02 },
    { front: "p6", back: "p7", blank: 2, bleed: 0.02 },
    { front: "p8", back: "p9", blank: 2, bleed: 0.02 },
    { front: "p10", back: "back", blank: 1, bleed: 0 },
  ],
  maxState: 6,
};

// Blank backs are clean, opaque paper: nothing shows through.
export const PAD_BOOK: Book = {
  kind: "pad",
  leaves: FACE_IDS.map((f) => ({ front: f, back: null, blank: PAPER[f] === 0 ? 1 : PAPER[f], bleed: 0 })),
  maxState: FACE_IDS.length - 1,
};

/**
 * Width of the fore-edge of a stack of leaves, in logical units: each sheet
 * stands SHEET past the one above it, and the cover card CARD past them all.
 * UNDER_FS (shaders.ts) draws the same staircase from the same two numbers.
 */
export function stackWidth(layers: number): number {
  return 1.45 * Math.min(5, Math.max(0, layers - 1)) + 1.0 * Math.min(1, Math.max(0, layers));
}

/** Horizontal offset of the spine from the viewport centre, in page widths. */
export function spreadShift(book: Book, s: number): number {
  if (book.kind !== "spread") return 0;
  if (s <= 0) return -0.5;
  if (s >= book.maxState) return 0.5;
  return 0;
}

/** How far the folio is open (drives the gutter shading), 0 closed .. 1 spread. */
export function openness(book: Book, s: number): number {
  if (book.kind !== "spread") return 0;
  return s > 0 && s < book.maxState ? 1 : 0;
}

/** Map a state between the two book models when the layout changes. */
export function mapState(from: Book, to: Book, s: number): number {
  if (from.kind === to.kind) return Math.min(s, to.maxState);
  // Spread s shows faces 2s − 1 | 2s; the pad opens on the left one.
  if (to.kind === "pad") return Math.min(to.maxState, Math.max(0, 2 * s - 1));
  return Math.min(to.maxState, Math.ceil(s / 2));
}

/** The state that shows a face. */
export function stateOfFace(book: Book, face: FaceId): number {
  for (let i = 0; i < book.leaves.length; i++) {
    if (book.leaves[i].front === face) return Math.min(i, book.maxState);
    if (book.leaves[i].back === face) return i + 1;
  }
  return 0;
}

const PAGE_LABELS = [
  "profile and index",
  "X",
  "Instagram",
  "GitHub",
  "Hugging Face",
  "Steam",
  "selected works and friends",
  "machinery",
  "notes",
  "contact",
];
const pad2 = (n: number) => String(n).padStart(2, "0");

export const STATE_LABELS: Record<Book["kind"], string[]> = {
  spread: [
    "Front cover",
    ...[0, 2, 4, 6, 8].map(
      (i) => `Pages ${pad2(i + 1)} and ${pad2(i + 2)}: ${PAGE_LABELS[i]}, ${PAGE_LABELS[i + 1]}`,
    ),
    "Back cover",
  ],
  pad: ["Front cover", ...PAGE_LABELS.map((label, i) => `Page ${pad2(i + 1)}: ${label}`), "Back cover"],
};
