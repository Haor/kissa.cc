/**
 * What every drawing on a page shares: a canvas sized in logical page units,
 * a clock that runs only while its face can be touched, pointer positions in
 * the same units, and the note to the folio that its print is out of date.
 *
 * A drawing is ink on the paper below it: the canvas stays transparent.
 */

import { touch } from "../folio/bus";

export const INK = "31, 27, 23";
export const ink = (alpha: number) => `rgba(${INK}, ${alpha})`;

const TYPE = '"Kissa Type", "Kissa Marks", ui-monospace, monospace';
/** The folio's type at a size in logical units: regular, or bold. */
export const typeFont = (size: number, style: "" | "bold" = "") => `${style === "bold" ? "700" : "400"} ${size}px ${TYPE}`;

export type Draw = {
  ctx: CanvasRenderingContext2D;
  /** Size of the drawing, logical units. */
  w: number;
  h: number;
  /** Device pixels per logical unit. */
  px: number;
};

export type Point = { x: number; y: number };

export type Widget = {
  /** The size changed (also called once before the first frame). */
  resize?(d: Draw): void;
  /**
   * Draw the present state. t: seconds this drawing has been awake; dt: since
   * the last frame. Return the time until it wants the next frame, in ms
   * (0 = next animation frame), or null to rest until something wakes it.
   */
  frame(d: Draw, t: number, dt: number): number | null;
  /**
   * For a drawing that moves more slowly than the screen refreshes. Called
   * before each frame of its clock: move the drawing on by dt, and return
   * true if it would draw just what the canvas already shows. The canvas is
   * then left as it is for this refresh (nothing is cleared, drawn or sent to
   * the screen) and the clock runs on; frame() is not called, and when it
   * next is, it must not move the drawing on a second time.
   */
  still?(d: Draw, t: number, dt: number): boolean;
  pointer?(kind: "enter" | "move" | "leave" | "down" | "up", p: Point, e: PointerEvent): void;
  /** A [data-act] control on the same face was pressed. */
  act?(name: string, e?: MouseEvent, el?: HTMLElement): void;
  /**
   * The face is leaving the table (its print is about to be taken): bring a
   * passing motion to its end. Return true if that changed what is drawn.
   */
  rest?(): boolean;
  dispose?(): void;
};

export type Host = {
  canvas: HTMLCanvasElement;
  face: string;
  reduced(): boolean;
  /** True only when the face is settled and interactive (false during silent pre-warm). */
  audible(): boolean;
  /** Something changed: draw again. */
  wake(): void;
  /** Seconds this drawing has been awake. */
  now(): number;
};

export type Maker = (host: Host) => Widget;

/** A small deterministic generator, so a drawing looks the same on every visit. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

type Kind = "enter" | "move" | "leave" | "down" | "up";
const KINDS: Record<string, Kind | undefined> = {
  pointerenter: "enter",
  pointermove: "move",
  pointerleave: "leave",
  pointerdown: "down",
  pointerup: "up",
  pointercancel: "up",
};

export function mountWidget(canvas: HTMLCanvasElement, face: string, make: Maker, hold: boolean): () => void {
  const faceEl = canvas.closest<HTMLElement>("[data-face]");
  const ctx = canvas.getContext("2d");
  if (!faceEl || !ctx) return () => {};
  const hostFace: HTMLElement = faceEl;

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let live = !faceEl.inert;
  let warm = false;
  let disposed = false;
  let raf = 0;
  let timer = 0;
  let clock = 0;
  let last = 0;
  let draw: Draw | null = null;
  let sized = false;

  const running = () => (live && !hostFace.inert) || warm;

  const host: Host = {
    canvas,
    face,
    reduced: () => motion.matches,
    audible: () => live && !hostFace.inert,
    wake,
    now: () => clock,
  };
  const widget = make(host);

  let cachedRect: DOMRect | null = null;
  const invalidateRect = () => {
    cachedRect = null;
  };

  function measure(): boolean {
    const rect = canvas.getBoundingClientRect();
    cachedRect = rect;
    const u = parseFloat(getComputedStyle(canvas).getPropertyValue("--u")) || 1;
    if (rect.width < 2 || rect.height < 2) return false;
    // Honour native 3x DPR on compact/mobile widgets so scrolling text maps 1:1
    // to physical OLED pixels (avoiding 2x -> 3x compositor moire), while keeping
    // very large desktop canvases capped at 2x for VRAM headroom.
    const maxScale = rect.width * rect.height <= 180_000 ? 3 : 2;
    const scale = Math.min(window.devicePixelRatio || 1, maxScale);
    const pw = Math.round(rect.width * scale);
    const ph = Math.round(rect.height * scale);
    const w = rect.width / u;
    const h = rect.height / u;
    if (draw && canvas.width === pw && canvas.height === ph && Math.abs(draw.w - w) < 0.01) return true;
    canvas.width = pw;
    canvas.height = ph;
    draw = { ctx: ctx!, w, h, px: pw / w };
    widget.resize?.(draw);
    sized = true;
    return true;
  }

  function paint(dt: number): number | null {
    if (!draw) return null;
    const { ctx: c, px } = draw;
    // Clear in device pixels: in logical units the last row would be only
    // partly cleared, and what is left of it would build up frame after frame.
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.setTransform(px, 0, 0, px, 0, 0);
    const next = widget.frame(draw, clock, dt);
    touch(face);
    return next;
  }

  function tick(now: number): void {
    raf = 0;
    if (disposed || !running()) return;
    if (!sized && !measure()) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    clock += dt;
    if (draw && widget.still?.(draw, clock, dt)) {
      raf = requestAnimationFrame(tick);
      return;
    }
    const next = paint(dt);
    if (next === null) {
      last = 0;
    } else if (next <= 0) {
      raf = requestAnimationFrame(tick);
    } else {
      timer = window.setTimeout(() => {
        timer = 0;
        last = 0;
        if (!raf && running() && !disposed) raf = requestAnimationFrame(tick);
      }, next);
    }
  }

  function wake(): void {
    if (disposed) return;
    if (!running()) {
      // At rest the drawing still shows what it holds, one still frame at a time.
      if (sized || measure()) paint(0);
      return;
    }
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function onLive(e: Event): void {
    const detail = (e as CustomEvent<{ on: boolean; warm?: boolean }>).detail;
    cachedRect = null;
    const wasRunning = running();
    live = !!detail?.on;
    warm = !live && !!detail?.warm;
    const nowRunning = running();
    if (nowRunning) {
      // Keep the animation clock seamless when promoting from warm -> live.
      if (!wasRunning) last = 0;
      wake();
    } else {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      raf = 0;
      timer = 0;
      // The page is printed as it will be found on return, not caught in mid-motion.
      if (widget.rest?.() && (sized || measure())) paint(0);
    }
  }

  const toPoint = (e: PointerEvent, refresh: boolean): Point => {
    if (refresh || !cachedRect) cachedRect = canvas.getBoundingClientRect();
    const rect = cachedRect;
    const k = draw ? draw.w / Math.max(1, rect.width) : 1;
    return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k };
  };

  function onPointer(e: PointerEvent): void {
    if (!widget.pointer) return;
    const kind = KINDS[e.type];
    // A pointer that went down on a live face is always let go, even if the
    // face has come to rest since.
    if (!kind || (!live && kind !== "up")) return;
    if (hold) {
      // The drawing keeps this pointer: the page under it must not start to turn.
      if (kind === "down") {
        if (e.button !== 0) return;
        e.stopPropagation();
        window.getSelection()?.removeAllRanges();
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          /* pointer already released */
        }
      }
    }
    const pt = toPoint(e, kind === "enter" || kind === "down");
    if (kind === "leave") cachedRect = null;
    widget.pointer(kind, pt, e);
  }

  function blockDefault(e: Event): void {
    if (live && e.cancelable) e.preventDefault();
  }

  function onAct(e: MouseEvent): void {
    const el = (e.target as Element | null)?.closest<HTMLElement>("[data-act]");
    if (el && live) widget.act?.(el.dataset.act ?? "", e, el);
  }

  const observer = new ResizeObserver(() => {
    if (measure()) wake();
  });
  observer.observe(canvas);
  faceEl.addEventListener("folio:live", onLive);
  faceEl.addEventListener("click", onAct);
  const events = ["pointerenter", "pointermove", "pointerleave", "pointerdown", "pointerup", "pointercancel"] as const;
  for (const name of events) canvas.addEventListener(name, onPointer);
  canvas.addEventListener("contextmenu", blockDefault);
  canvas.addEventListener("selectstart", blockDefault);
  if (hold) {
    // Stop iOS Safari from turning a long hold on a game/sketchpad canvas into
    // text selection or the Copy/Look Up callout; pointer* and window touchend still fire.
    canvas.addEventListener("touchstart", blockDefault, { passive: false });
    canvas.addEventListener("touchmove", blockDefault, { passive: false });
  }
  motion.addEventListener("change", wake);
  window.addEventListener("resize", invalidateRect, { passive: true });
  window.addEventListener("scroll", invalidateRect, { passive: true });
  // Lettering needs its fonts; draw again once they are in.
  void document.fonts.ready.then(() => {
    if (!disposed && (sized || measure())) wake();
  });

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    observer.disconnect();
    faceEl.removeEventListener("folio:live", onLive);
    faceEl.removeEventListener("click", onAct);
    for (const name of events) canvas.removeEventListener(name, onPointer);
    canvas.removeEventListener("contextmenu", blockDefault);
    canvas.removeEventListener("selectstart", blockDefault);
    if (hold) {
      canvas.removeEventListener("touchstart", blockDefault);
      canvas.removeEventListener("touchmove", blockDefault);
    }
    motion.removeEventListener("change", wake);
    window.removeEventListener("resize", invalidateRect);
    window.removeEventListener("scroll", invalidateRect);
    widget.dispose?.();
  };
}
