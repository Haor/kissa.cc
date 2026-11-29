/**
 * Print a DOM face into a transparent canvas, glyph by glyph, at the exact
 * positions the browser laid them out (Range.getClientRects), so the texture
 * a curling leaf carries matches the native page it replaces.
 *
 * Only what the faces use is reproduced: text (horizontal and vertical-rl),
 * solid borders and solid backgrounds. Nodes inside [data-paint="skip"] are
 * ignored.
 */

/** Distance from the top of a text box to its baseline, measured by layout. */
const baselineCache = new Map<string, number>();

function baselineOffset(font: string): number {
  let off = baselineCache.get(font);
  if (off === undefined) {
    const probe = document.createElement("span");
    probe.style.cssText =
      "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;letter-spacing:0;line-height:normal";
    probe.style.font = font;
    const text = document.createTextNode("Hxgy");
    const mark = document.createElement("span");
    mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
    probe.append(text, mark);
    document.body.appendChild(probe);
    const range = document.createRange();
    range.selectNodeContents(probe);
    range.setEnd(text, text.length);
    const box = range.getBoundingClientRect();
    off = mark.getBoundingClientRect().top - box.top;
    probe.remove();
    baselineCache.set(font, off);
  }
  return off;
}

function transparent(color: string): boolean {
  return color === "transparent" || /rgba\([^)]*,\s*0\)$/.test(color);
}

export function clearPainterCache(): void {
  baselineCache.clear();
}

export function paintFace(face: HTMLElement, scale: number, canvas?: HTMLCanvasElement): HTMLCanvasElement {
  const box = face.getBoundingClientRect();
  const out = canvas ?? document.createElement("canvas");
  out.width = Math.max(1, Math.round(box.width * scale));
  out.height = Math.max(1, Math.round(box.height * scale));
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  const sx = out.width / box.width;
  const sy = out.height / box.height;
  ctx.setTransform(sx, 0, 0, sy, -box.left * sx, -box.top * sy);
  ctx.clearRect(box.left, box.top, box.width, box.height);

  const skip = (el: Element | null) => !!el?.closest('[data-paint="skip"]');

  // Rules and fills.
  for (const el of Array.from(face.querySelectorAll<HTMLElement>("*"))) {
    if (skip(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (!transparent(cs.backgroundColor)) {
      ctx.fillStyle = cs.backgroundColor;
      ctx.fillRect(r.left, r.top, r.width, r.height);
    }
    const sides = [
      ["Top", r.left, r.top, r.width, 0],
      ["Bottom", r.left, r.bottom, r.width, 0],
      ["Left", r.left, r.top, 0, r.height],
      ["Right", r.right, r.top, 0, r.height],
    ] as const;
    for (const [name, x, y, w, h] of sides) {
      const width = parseFloat(cs.getPropertyValue(`border-${name.toLowerCase()}-width`));
      const style = cs.getPropertyValue(`border-${name.toLowerCase()}-style`);
      const color = cs.getPropertyValue(`border-${name.toLowerCase()}-color`);
      if (!width || style === "none" || style === "hidden" || transparent(color)) continue;
      ctx.fillStyle = color;
      if (name === "Top") ctx.fillRect(x, y, w, width);
      else if (name === "Bottom") ctx.fillRect(x, y - width, w, width);
      else if (name === "Left") ctx.fillRect(x, y, width, h);
      else ctx.fillRect(x - width, y, width, h);
    }
  }

  // Glyphs.
  const range = document.createRange();
  const walker = document.createTreeWalker(face, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement;
    if (!parent || skip(parent)) continue;
    const text = node.data;
    if (!text.trim()) continue;
    const cs = getComputedStyle(parent);
    if (cs.display === "none") continue;
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const vertical = cs.writingMode.startsWith("vertical");
    const size = parseFloat(cs.fontSize);
    const base = vertical ? 0 : baselineOffset(font);
    ctx.font = font;
    ctx.fillStyle = cs.color;
    ctx.textAlign = vertical ? "center" : "left";
    ctx.textBaseline = vertical ? "middle" : "alphabetic";
    let i = 0;
    for (const ch of text) {
      const len = ch.length;
      if (!/\s/.test(ch)) {
        range.setStart(node, i);
        range.setEnd(node, i + len);
        const rects = range.getClientRects();
        const r = Array.from(rects).find((q) => q.width > 0 || q.height > 0);
        if (r) {
          if (vertical) {
            ctx.fillText(ch, r.left + r.width / 2, r.top + size / 2);
          } else {
            ctx.fillText(ch, r.left, r.top + base);
          }
        }
      }
      i += len;
    }
  }
  range.detach();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return out;
}
