/**
 * Physical model of the folio: a small hand-bound booklet of six leaves
 * turning around the spine. The first and the last leaf are the cover card,
 * the four between them are the inner sheets. State s = number of leaves
 * turned to the left:
 *   0 front cover · 1 spread I (01 | 02) · 2 spread II (03 | 04) ·
 *   3 spread III (05 | 06) · 4 spread IV (07 | 08) · 5 spread V (09 | 10) ·
 *   6 back cover
 *
 * A wide window shows the whole spread. A narrow one holds the same book
 * closer and frames one page of it at a time: page p (the index of its face,
 * 0 front cover .. 11 back cover) lies in state ⌈p / 2⌉, odd pages left of
 * the spine and even ones right of it. Going from one page of a spread to the
 * other moves the view across the spine; going on from there turns a leaf.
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
  back: FaceId;
  /** How much the print on the far side shows through once the leaf is lifted. */
  bleed: number;
};

// The cover card is opaque; only the thin inner sheets let a trace of print through.
export const LEAVES: readonly Leaf[] = [
  { front: "cover", back: "p1", bleed: 0 },
  { front: "p2", back: "p3", bleed: 0.02 },
  { front: "p4", back: "p5", bleed: 0.02 },
  { front: "p6", back: "p7", bleed: 0.02 },
  { front: "p8", back: "p9", bleed: 0.02 },
  { front: "p10", back: "back", bleed: 0 },
];

/** Highest state: every leaf turned, the back cover on top. */
export const MAX_STATE = LEAVES.length;
/** Last page: the back cover. */
export const LAST_PAGE = FACE_IDS.length - 1;

/**
 * How far the cover card under a stack shows past the sheets on it, in
 * logical units (the square of the binding). A closed folio shows none: the
 * card on top covers its twin. UNDER_FS (shaders.ts) draws the rim from the
 * same number.
 */
export function stackWidth(layers: number): number {
  return 2.25 * Math.min(1, Math.max(0, layers)) * Math.min(1, Math.max(0, MAX_STATE - layers));
}

/** Horizontal offset of the spine from the viewport centre with the whole spread in view, in page widths. */
export function spreadShift(s: number): number {
  if (s <= 0) return -0.5;
  if (s >= MAX_STATE) return 0.5;
  return 0;
}

/** How far the folio is open (drives the gutter shading), 0 closed .. 1 spread. */
export function openness(s: number): number {
  return s > 0 && s < MAX_STATE ? 1 : 0;
}

/** The state that shows a face. */
export function stateOfFace(face: FaceId): number {
  return stateOfPage(FACE_IDS.indexOf(face));
}

/** The state a page lies in. */
export function stateOfPage(page: number): number {
  return Math.ceil(page / 2);
}

/** The page a narrow window frames when it comes to state s by turning a leaf forwards (1) or back (-1). */
export function landingPage(s: number, dir: 1 | -1): number {
  if (s <= 0) return 0;
  if (s >= MAX_STATE) return LAST_PAGE;
  return dir > 0 ? 2 * s - 1 : 2 * s;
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

/** What is in view, for the live region: by state with the spread in view, by page with one page framed. */
export const STATE_LABELS: readonly string[] = [
  "Front cover",
  ...[0, 2, 4, 6, 8].map((i) => `Pages ${pad2(i + 1)} and ${pad2(i + 2)}: ${PAGE_LABELS[i]}, ${PAGE_LABELS[i + 1]}`),
  "Back cover",
];
export const PAGE_NAMES: readonly string[] = [
  "Front cover",
  ...PAGE_LABELS.map((label, i) => `Page ${pad2(i + 1)}: ${label}`),
  "Back cover",
];
