/**
 * Print a DOM face into a transparent canvas, glyph by glyph, at the exact
 * positions the browser laid them out (Range.getClientRects), so the texture
 * a curling leaf carries matches the native page it replaces.
 *
 * Only what the faces use is reproduced: text (horizontal and vertical-rl),
 * solid backgrounds, solid and dotted borders, outer box shadows (the paper
 * label on the cover), and <canvas> elements, copied as they are at this
 * moment. Boxes are painted square; pseudo-elements are not painted. Nodes
 * inside [data-paint="skip"] are ignored.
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

type Shadow = { color: string; x: number; y: number; blur: number; spread: number };

/** Outer shadows of a computed `box-shadow` value, in CSS order (topmost first). */
function parseShadows(value: string): Shadow[] {
  if (!value || value === "none") return [];
  const out: Shadow[] = [];
  for (const part of value.split(/,(?![^(]*\))/)) {
    if (/\binset\b/.test(part)) continue;
    const color = part.match(/(rgba?\([^)]*\)|#[0-9a-f]+)/i)?.[0];
    const lengths = part.replace(/(rgba?\([^)]*\)|#[0-9a-f]+)/i, "").match(/-?[\d.]+(?=px)/g);
    if (!color || !lengths || lengths.length < 2 || transparent(color)) continue;
    const [x, y, blur = 0, spread = 0] = lengths.map(Number);
    out.push({ color, x, y, blur, spread });
  }
  return out;
}

/** A dotted border side: round dots one border-width wide, about one width apart. */
function dottedLine(ctx: CanvasRenderingContext2D, x: number, y: number, length: number, width: number, vertical: boolean): void {
  const count = Math.max(1, Math.floor((length + width) / (2 * width)));
  const gap = count > 1 ? (length - count * width) / (count - 1) : 0;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const along = width / 2 + i * (width + gap);
    const cx = vertical ? x + width / 2 : x + along;
    const cy = vertical ? y + along : y + width / 2;
    ctx.moveTo(cx + width / 2, cy);
    ctx.arc(cx, cy, width / 2, 0, Math.PI * 2);
  }
  ctx.fill();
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

  // Shadows, fills and rules, in document order.
  const far = box.width + 4096;
  const multiplyCanvases: Array<{ el: HTMLCanvasElement; r: DOMRect }> = [];
  for (const el of Array.from(face.querySelectorAll<HTMLElement>("*"))) {
    if (skip(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;

    if (el instanceof HTMLCanvasElement) {
      if (el.width > 0 && el.height > 0) {
        if (cs.mixBlendMode === "multiply") multiplyCanvases.push({ el, r });
        else ctx.drawImage(el, r.left, r.top, r.width, r.height);
      }
      continue;
    }

    // The caster is drawn far off the canvas; only its shadow lands on it,
    // and only outside the box, as in CSS. Shadow offsets and blur are in
    // canvas pixels, whatever the transform.
    const shadows = parseShadows(cs.boxShadow);
    for (let i = shadows.length - 1; i >= 0; i--) {
      const sh = shadows[i];
      ctx.save();
      ctx.beginPath();
      ctx.rect(box.left - far, box.top - far, box.width + 2 * far, box.height + 2 * far);
      ctx.rect(r.left, r.top, r.width, r.height);
      ctx.clip("evenodd");
      ctx.shadowColor = sh.color;
      ctx.shadowBlur = sh.blur * sx;
      ctx.shadowOffsetX = (sh.x + far) * sx;
      ctx.shadowOffsetY = sh.y * sy;
      ctx.fillStyle = "#000";
      ctx.fillRect(r.left - sh.spread - far, r.top - sh.spread, r.width + 2 * sh.spread, r.height + 2 * sh.spread);
      ctx.restore();
    }

    if (!transparent(cs.backgroundColor)) {
      ctx.fillStyle = cs.backgroundColor;
      ctx.fillRect(r.left, r.top, r.width, r.height);
    }
    const sides = [
      ["top", r.left, r.top, r.width],
      ["bottom", r.left, r.bottom, r.width],
      ["left", r.left, r.top, r.height],
      ["right", r.right, r.top, r.height],
    ] as const;
    for (const [name, x, y, length] of sides) {
      const width = parseFloat(cs.getPropertyValue(`border-${name}-width`));
      const style = cs.getPropertyValue(`border-${name}-style`);
      const color = cs.getPropertyValue(`border-${name}-color`);
      if (!width || style === "none" || style === "hidden" || transparent(color)) continue;
      const vertical = name === "left" || name === "right";
      const bx = name === "right" ? x - width : x;
      const by = name === "bottom" ? y - width : y;
      ctx.fillStyle = color;
      if (style === "dotted") dottedLine(ctx, bx, by, length, width, vertical);
      else if (vertical) ctx.fillRect(bx, by, width, length);
      else ctx.fillRect(bx, by, length, width);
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
  if (multiplyCanvases.length) {
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    for (const { el, r } of multiplyCanvases) {
      ctx.drawImage(el, r.left, r.top, r.width, r.height);
    }
    ctx.restore();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return out;
}
