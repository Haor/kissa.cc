/**
 * The few things the folio, the drawings on its pages and the objects on the
 * table tell each other. Everything else stays inside its own module.
 *
 * Events, all dispatched on DOM elements:
 *   folio:live  on a face, detail { on }      the face became (un)touchable; drawings pause with it
 *   folio:ink   bubbling, detail { face }     the DOM of a face changed; its print is out of date
 *   folio:goto  bubbling, detail { face }     turn to the page that shows this face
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
