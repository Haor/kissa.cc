/**
 * Physical model of the folio.
 *
 * Desktop: two sheets folded and stitched. Seen as a book, that is three
 * leaves turning around the spine (the outer card is leaves 0 and 2, the
 * inner sheet is leaf 1). State s = number of leaves turned to the left:
 *   0 front cover · 1 spread I (01 | 02) · 2 spread II (03 | 04) · 3 back cover
 *
 * Mobile: a single-leaf pad. Every face is its own leaf with a blank back,
 * so each step is one page turn: cover → 01 → 02 → 03 → 04 → back.
 */

export const FACE_IDS = ["cover", "p1", "p2", "p3", "p4", "back"] as const;
export type FaceId = (typeof FACE_IDS)[number];

/** 0 = outer oat card (#EFEAE0), 1 = inner snow leaf (#FAF8F4). */
export type Paper = 0 | 1;

export const PAPER: Record<FaceId, Paper> = {
  cover: 0,
  p1: 0,
  p2: 1,
  p3: 1,
  p4: 0,
  back: 0,
};

/** Fiber seed per face, so every face has its own grain. */
export const SEED: Record<FaceId, number> = {
  cover: 0,
  p1: 1,
  p2: 2,
  p3: 3,
  p4: 4,
  back: 5,
};

export type Leaf = { front: FaceId; back: FaceId | null; paper: Paper };

export type Book = {
  kind: "spread" | "pad";
  leaves: Leaf[];
  /** Highest state. Spread: all leaves turned. Pad: the last leaf is never turned. */
  maxState: number;
};

export const SPREAD_BOOK: Book = {
  kind: "spread",
  leaves: [
    { front: "cover", back: "p1", paper: 0 },
    { front: "p2", back: "p3", paper: 1 },
    { front: "p4", back: "back", paper: 0 },
  ],
  maxState: 3,
};

export const PAD_BOOK: Book = {
  kind: "pad",
  leaves: FACE_IDS.map((f) => ({ front: f, back: null, paper: PAPER[f] })),
  maxState: FACE_IDS.length - 1,
};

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
  if (to.kind === "pad") return [0, 1, 3, 5][s] ?? 0;
  return [0, 1, 1, 2, 2, 3][s] ?? 0;
}

export const STATE_LABELS: Record<Book["kind"], string[]> = {
  spread: [
    "Front cover",
    "Pages 01 and 02: profile, contact and works",
    "Pages 03 and 04: machinery and elsewhere",
    "Back cover",
  ],
  pad: [
    "Front cover",
    "Page 01: profile and contact",
    "Page 02: works and friends",
    "Page 03: machinery",
    "Page 04: elsewhere",
    "Back cover",
  ],
};
