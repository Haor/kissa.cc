/**
 * The few things the folio, the drawings on its pages and the objects on the
 * table tell each other. Everything else stays inside its own module.
 *
 * Events, all dispatched on DOM elements:
 *   folio:live  on a face, detail { on }      the face became (un)touchable; drawings pause with it
 *   folio:ink   bubbling, detail { face }     the DOM of a face changed; its print is out of date
 *   folio:goto  bubbling, detail { face }     turn to the page that shows this face
 *   folio:breeze  on the folio                a breath of air over the table: loose petals drift
 *   folio:nib   on a drawing, detail Nib      the pen from the table writes on it
 */

/** Faces whose WebGL print is out of date. The controller prints them again just before a leaf lifts. */
export const stale = new Set<string>();

/** A drawing on this face changed. */
export function touch(face: string): void {
  stale.add(face);
}

export function goToFace(from: Element, face: string): void {
  from.dispatchEvent(new CustomEvent("folio:goto", { bubbles: true, detail: { face } }));
}

/** A breath of air from a page, for whatever lies loose on the table. */
export function breeze(from: Element): void {
  from.closest(".folio")?.dispatchEvent(new CustomEvent("folio:breeze"));
}

/**
 * One touch of the pen from the table on a drawing: where its point is
 * (client px), and when (ms). soft: it came down in passing, carried in from
 * the table, so the line begins fine; otherwise it was pressed to the paper.
 */
export type Nib = { kind: "down" | "move" | "up"; x: number; y: number; t: number; soft?: boolean; coffee?: number };

export function nib(drawing: Element, detail: Nib): void {
  drawing.dispatchEvent(new CustomEvent<Nib>("folio:nib", { detail }));
}
