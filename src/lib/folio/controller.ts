/**
 * Folio controller: page state, input, springs, and the hand-off between the
 * native DOM faces and the WebGL leaf.
 *
 * At rest every visible face is plain DOM over the paper drawn by `under`.
 * While a leaf is lifted, its face is clipped to the part that still lies
 * flat, the face beneath it is clipped to the uncovered part, and only the
 * lifted part is drawn by `over`, printed with a texture painted from the DOM.
 * `over` also lays the afternoon light over the whole view, on every frame.
 *
 * Without curls (reduced motion, or no second WebGL context) a turn is a
 * quick cross-fade of the print alone: the paper never leaves the table.
 *
 * A wide window shows the whole spread and counts in states (leaves turned).
 * A narrow one frames one page of the same book and counts in pages: a step
 * either moves the view across the spine to the facing page, or turns a leaf
 * while the view follows it to the page that comes up (see model.ts).
 */

import {
  autoPose,
  clamp,
  clipRect,
  dragRadius,
  easeOut,
  easeTurn,
  footprint,
  lerp,
  smoothstep,
  solveFold,
  spring,
  type Fold,
  type Vec,
} from "./curl";
import { mountDesk, type Desk } from "../desk/desk";
import { sound } from "../sound";
import { stale } from "./bus";
import { makeFiberMap } from "./fiber";
import type { Frame } from "./gl";
import {
  FACE_IDS,
  LAST_PAGE,
  LEAVES,
  MAX_STATE,
  PAGE_NAMES,
  PAPER,
  SEED,
  STATE_LABELS,
  landingPage,
  openness,
  spreadShift,
  stackWidth,
  stateOfFace,
  stateOfPage,
  type FaceId,
} from "./model";
import { createOver, type LightScene, type Over, type OverScene } from "./over";
import { clearPainterCache, paintFace } from "./painter";
import { createUnder, type SideInfo, type Under, type UnderScene } from "./under";

type Layout = {
  mode: "desktop" | "mobile";
  vw: number;
  vh: number;
  dpr: number;
  glDpr: number;
  texScale: number;
  /** CSS px per logical unit. */
  u: number;
  /** Page size, CSS px (snapped to device pixels). */
  W: number;
  H: number;
  /** Page size, logical units. */
  Wl: number;
  Hl: number;
  top: number;
  cx: number;
  /** Narrow window: table left of a framed left page, and how much of the facing page shows beside a framed one. */
  margin: number;
  peek: number;
};

type Pose = { P: Vec; R: number };

type Turn = {
  kind: "peek" | "drag" | "settle";
  leaf: number;
  dir: 1 | -1;
  from: number;
  to: number;
  G: Vec;
  P: Vec;
  R: number;
  vx: number;
  vy: number;
  vr: number;
  fold: Fold | null;
  t: number;
  // settle
  start: number;
  dur: number;
  e0: number;
  e1: number;
  pose0: Pose;
  radius: number;
  commit: boolean;
  // narrow window: the page in view before the turn and after it, and where the view was when the leaf lifted
  pageFrom: number;
  pageTo: number;
  cam0: number;
};

/** A narrow window being drawn across the spine, from one page of the spread to the other. */
type Pan = { id: number; x0: number; shift0: number; from: number; to: number; samples: Array<{ t: number; x: number }> };

type Peek = { leaf: number; dir: 1 | -1; P: Vec; R: number };

type FacePlan = { x: number; clip: string | null; live: boolean };

/**
 * How much of the room's shade each paper is spared (see LIGHT_FS). The card
 * takes almost all of the dappled komorebi, like the oak around it; the inner
 * cotton sheets cushion the shadow contrast so typography stays effortless to read.
 */
const SHADE_EASE: readonly number[] = [0.14, 0.52, 0.56];

const DIAG = { x: -0.6, y: -0.8 };

/** Largest print of one face, in texture pixels: twelve of them live on the GPU. */
const MAX_INK_PIXELS = 1.7e6;
/**
 * The drifting light is drawn thirty times a second while the book rests: in
 * the first frame that begins at least this long after the one that drew it
 * last. That is every second refresh of a 60 Hz screen and every fourth at
 * 120 Hz, so the light keeps an even beat on either.
 */
const LIGHT_BEAT = 29;
/** A pointer that has not moved for this long before it lifts is let go at rest, not flung. */
const STILL_MS = 70;
/** Table beside the open spread, CSS px, below which the objects on it are put away. */
const DESK_MIN_MARGIN = 150;

export function mountFolio(root: HTMLElement): () => void {
  const stage = root.querySelector<HTMLElement>("[data-stage]");
  const underCanvas = root.querySelector<HTMLCanvasElement>("[data-under]");
  const overCanvas = root.querySelector<HTMLCanvasElement>("[data-over]");
  const live = root.querySelector<HTMLElement>("[data-live]");
  const deskHost = root.querySelector<HTMLElement>("[data-desk]");
  if (!stage || !underCanvas || !overCanvas || !live) return () => {};
  const faces = {} as Record<FaceId, HTMLElement>;
  for (const id of FACE_IDS) {
    const el = stage.querySelector<HTMLElement>(`[data-face="${id}"]`);
    if (!el) return () => {};
    faces[id] = el;
  }

  const motionMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = motionMQ.matches;

  let under: Under | null = null;
  let over: Over | null = null;
  try {
    const fiber = makeFiberMap();
    under = createUnder(underCanvas, fiber);
    try {
      over = createOver(overCanvas, fiber, () => requestFrame());
    } catch (err) {
      console.warn(err);
      over = null;
    }
  } catch (err) {
    console.warn(err);
    under = null;
  }
  root.dataset.gl = "0";
  root.dataset.mode = "folio";

  let L = computeLayout();
  let s = 0;
  // Narrow window: the page in view, and the page a run of queued turns ends on.
  let page = 0;
  let pageGoal: number | null = null;
  let pan: Pan | null = null;
  let shiftX = restShift();
  let shiftV = 0;
  let dropL = 0;
  let dropR = 1;
  let turn: Turn | null = null;
  const queue: Array<1 | -1> = [];
  let quick = false;
  // A jump across several leaves (the index, the pen) riffles through them.
  let rush = false;
  // Cross-fade of the print for turns shown without a curl.
  let fade: { to: number; page: number; start: number; phase: "out" | "in" } | null = null;
  let textAlpha = 1;
  let inksReady = false;
  let interacted = false;
  let hint: number | null = null;
  let hintTimer = 0;
  let glReady = false;
  let firstFrame = false;
  let fontsDone = false;
  let revealed = false;
  let revealTimer = 0;
  let veilTimer = 0;
  // When the light was last drawn (the time stamp of that frame).
  let lightAt = -Infinity;
  // The frame asked for has no other reason than the beat of the light (see wakeIdle).
  let onBeat = false;
  let lastNow = 0;
  let raf = 0;
  let idleTimer = 0;
  let resizeTimer = 0;
  let disposed = false;

  // pointer state
  let hoverPt: { x: number; y: number } | null = null;
  let hoverBtn: 1 | -1 | null = null;
  let press: {
    id: number;
    x0: number;
    y0: number;
    side: 1 | -1;
    touch: boolean;
    target: Element | null;
    zone: boolean;
  } | null = null;
  let dragInfo: { id: number; offset: Vec; x0: number; y0: number; samples: Array<{ t: number; p: number }> } | null =
    null;
  let suppressClick = false;

  // Every face starts untouchable; the first frame wakes the ones in view,
  // and the drawings on them with it (folio:live).
  // x, top: where the face was last put, in thousandths of a CSS px.
  const domCache = {} as Record<FaceId, { x: number; top: number; clip: string; visible: boolean; live: boolean; warm: boolean }>;
  for (const id of FACE_IDS) {
    domCache[id] = { x: NaN, top: NaN, clip: "", visible: true, live: false, warm: false };
    faces[id].inert = true;
    // Child drawings mount before the folio effect runs and start live; pause
    // them now so hidden pages never tick or emit sound while the book is shut.
    faces[id].dispatchEvent(new CustomEvent("folio:live", { detail: { on: false, warm: false } }));
  }

  // One canvas prints every face in turn; the prints themselves live on the GPU.
  const scratch = document.createElement("canvas");
  // Small scratch canvas for live sub-rect GPU texture patching (Page 06 during leaf-3 curl).
  const patchScratch = document.createElement("canvas");
  let desk: Desk | null = null;

  /* ---------------------------------------------------------------- layout */

  function computeLayout(): Layout {
    const vv = window.visualViewport;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    // In-app browsers (X, WeChat, Instagram) can shrink the visible viewport with
    // docked sheets or toolbars while innerHeight lags behind; honour the tighter
    // unzoomed viewport height so pages never clip beneath browser chrome.
    const vvH = vv && Math.abs(vv.scale - 1) < 0.02 ? vv.height : Infinity;
    const rootH = root.clientHeight || Infinity;
    const vh = Math.min(window.innerHeight, rootH, vvH);
    const dpr = window.devicePixelRatio || 1;
    const glDpr = Math.min(dpr, 2);
    const inkScale = (W: number, H: number) => Math.min(dpr, 2.5, Math.sqrt(MAX_INK_PIXELS / (W * H)));
    const snap = (v: number) => Math.round(v * dpr) / dpr;
    if (vw >= 768) {
      const u0 = Math.min((0.8 * vh) / 588, (0.9 * vw) / 840);
      const W = Math.round(420 * u0 * dpr) / dpr;
      const u = W / 420;
      const H = Math.round(588 * u * dpr) / dpr;
      return {
        mode: "desktop",
        vw,
        vh,
        dpr,
        glDpr,
        texScale: inkScale(W, H),
        u,
        W,
        H,
        Wl: 420,
        Hl: H / u,
        top: snap((vh - H) / 2),
        cx: vw / 2,
        margin: 0,
        peek: 0,
      };
    }
    // One page fills the window but for a strip of table on its outer side
    // and a strip of the facing page across the spine. Read safe-area insets
    // (viewport-fit: cover) and bound --u by BOTH width (340u) and height
    // (576u) so short in-app browsers (e.g. X, WeChat) never clip text or footers.
    const cs = getComputedStyle(root);
    const sat = parseFloat(cs.scrollMarginTop) || 0;
    const sab = parseFloat(cs.scrollMarginBottom) || 0;
    const margin = vw < 360 ? 12 : 14;
    const peek = vw < 360 ? 14 : 18;
    const minPad = Math.min(30, Math.max(14, Math.round(vh * 0.048)));
    const topInset = Math.max(minPad, sat + 10);
    const botInset = Math.max(minPad, sab + 10);
    const availH = Math.max(240, vh - topInset - botInset);
    const maxW = vw - margin - peek;
    const W = snap(Math.min(maxW, Math.max(200, availH / 1.4)));
    const spare = (maxW - W) / 2;
    const H = snap(Math.min(availH, clamp(W * 1.75, W * 1.4, W * 1.85)));
    const u = clamp(Math.min(W / 340, H / 576), 0.48, 1.12);
    return {
      mode: "mobile",
      vw,
      vh,
      dpr,
      glDpr,
      texScale: inkScale(W, H),
      u,
      W,
      H,
      Wl: W / u,
      Hl: H / u,
      top: snap(topInset + (availH - H) / 2),
      cx: vw / 2,
      margin: margin + spare,
      peek: peek + spare,
    };
  }

  function applyLayout(): void {
    stage!.style.setProperty("--u", `${L.u}px`);
    stage!.style.setProperty("--pw", `${L.W}px`);
    stage!.style.setProperty("--ph", `${L.H}px`);
    root.dataset.layout = L.mode;
    under?.resize(L.vw, L.vh, L.glDpr);
    over?.resize(L.vw, L.vh, L.glDpr);
    // The cup, the pen and the petals need table to lie on: beside the open
    // spread on a wide screen, nowhere on a narrow one.
    const show = !!under && L.mode === "desktop" && L.vw - (L.cx + L.W) >= DESK_MIN_MARGIN;
    root.dataset.desk = show ? "1" : "0";
    if (desk) {
      // The table is laid around the book as it lies now, in the new window.
      const spine = spineAt();
      const underScene = buildScene(spine).under;
      const { left, right, slipRight } = bookEdges(spine, underScene, performance.now());
      const slipLift = underScene.right.present ? underScene.right.layers / 6 : 0;
      desk.layout({ vw: L.vw, vh: L.vh, u: L.u, cx: L.cx, top: L.top, W: L.W, H: L.H, show, book: { left, right, slipRight, slipLift } });
    }
  }

  /** Outer edges of the book at rest in a state, with the whole spread in view (CSS px). */
  function restEdges(state: number): [number, number] {
    const spine = L.cx + L.W * spreadShift(state);
    const pages = (leaves: number) => (leaves > 0 ? (L.Wl + stackWidth(leaves)) * L.u : 0);
    return [spine - pages(state), spine + pages(MAX_STATE - state)];
  }

  /**
   * Where the book lies, for the table: its outer edges, and the edge the
   * receipt is tucked under. A closed folio is one page wide, an open one
   * two. While a leaf turns, each edge is where the paper of that side ends,
   * the turning leaf with it: the part of it that has come over the spine on
   * one side, what still lies or stands on the other. An edge on its way out
   * also runs ahead of the leaf: from early in the turn, and, once the leaf
   * is on its own way over, evenly over the time that takes (a leaf lifts
   * slowly and crosses fast). So what lies beside the book is moved off
   * gently and in good time, not swept away as the leaf lands. The folio
   * slides as it opens and shuts, and trails a little behind; that is not
   * counted, so the edges never pass where they rest before or after the turn.
   */
  function bookEdges(spine: number, scene: UnderScene, now: number): { left: number; right: number; slipRight: number | null; turning: boolean } {
    let reachL = scene.left.present ? L.Wl : 0;
    let reachR = scene.right.present ? L.Wl : 0;
    const turning = !!turn && turn.kind !== "peek";
    if (turn && turning && turn.fold) {
      const [lo, hi] = footprint(L.Wl, L.Hl, turn.fold);
      reachL = Math.max(reachL, turn.dir > 0 ? -lo : hi);
      reachR = Math.max(reachR, turn.dir > 0 ? hi : -lo);
    }
    // The rim of card beside a stack grows with the page that covers it.
    const out = (reach: number, side: SideInfo) => (reach + (stackWidth(side.layers) * reach) / L.Wl) * L.u;
    const a = restEdges(turn && turning ? turn.from : s);
    const b = restEdges(turn && turning ? turn.to : s);
    let ahead = 1;
    if (turn && turning) {
      ahead = smoothstep(0.08, 0.78, turn.t);
      if (turn.kind === "settle" && turn.commit) ahead = Math.max(ahead, smoothstep(0.02, 0.7, (now - turn.start) / 1000 / turn.dur));
    }
    let left = spine - out(reachL, scene.left);
    let right = spine + out(reachR, scene.right);
    if (b[0] < a[0]) left = Math.min(left, lerp(a[0], b[0], ahead));
    if (b[1] > a[1]) right = Math.max(right, lerp(a[1], b[1], ahead));
    return {
      left: Math.max(left, Math.min(a[0], b[0])),
      right: Math.min(right, Math.max(a[1], b[1])),
      slipRight: scene.right.present ? spine + out(L.Wl, scene.right) : null,
      turning,
    };
  }

  const curls = () => !!over && !reduced && inksReady;

  /* ------------------------------------------------------------- geometry */

  /** A narrow window frames one page of the book; a wide one shows the spread. */
  function narrow(): boolean {
    return L.mode === "mobile";
  }

  /**
   * Where the spine stands with a page framed in a narrow window, as an
   * offset from the centre in page widths. The covers sit in the middle of
   * the table. An inner page fills the window from its outer margin to the
   * spine, and a strip of the page across the spine shows beside it.
   */
  function pageShift(p: number): number {
    if (p <= 0) return -0.5;
    if (p >= LAST_PAGE) return 0.5;
    const spine = p % 2 ? L.margin + L.W : L.peek;
    return (spine - L.cx) / L.W;
  }

  /** Where the view rests in the present state. */
  function restShift(): number {
    return narrow() ? pageShift(page) : spreadShift(s);
  }

  function spineAt(): number {
    return L.cx + L.W * shiftX;
  }

  function toCanon(clientX: number, clientY: number, dir: 1 | -1, spine: number): Vec {
    return { x: ((clientX - spine) / L.u) * dir, y: (clientY - L.top) / L.u };
  }

  function canTurn(dir: 1 | -1, from = s): boolean {
    return dir > 0 ? from < MAX_STATE : from > 0;
  }

  /**
   * Whether a step in this direction turns a leaf. In a narrow window only
   * the step away from the spine does: forwards from a right-hand (even)
   * page, back from a left-hand (odd) one. The other step moves the view.
   */
  function turns(dir: 1 | -1): boolean {
    if (!canTurn(dir)) return false;
    return !narrow() || (dir > 0 ? page % 2 === 0 : page % 2 === 1);
  }

  function leafFor(dir: 1 | -1, from = s): number {
    return dir > 0 ? from : from - 1;
  }

  /** Which page (if any) is under a client point. */
  function pageAt(x: number, y: number, spine: number): 1 | -1 | 0 {
    if (y < L.top || y > L.top + L.H) return 0;
    if (x >= spine && x <= spine + L.W && s < MAX_STATE) return 1;
    if (x <= spine && x >= spine - L.W && s > 0) return -1;
    return 0;
  }

  function newTurn(kind: Turn["kind"], dir: 1 | -1, G: Vec): Turn {
    return {
      kind,
      leaf: leafFor(dir),
      dir,
      from: s,
      to: s + dir,
      G,
      P: { ...G },
      R: 0,
      vx: 0,
      vy: 0,
      vr: 0,
      fold: null,
      t: 0,
      start: 0,
      dur: 0,
      e0: 0,
      e1: 1,
      pose0: { P: { ...G }, R: 0 },
      radius: 0,
      commit: true,
      pageFrom: page,
      pageTo: landingPage(s + dir, dir),
      cam0: shiftX,
    };
  }

  /* --------------------------------------------------------------- peeks */

  function desiredPeek(now: number, spine: number): Peek | null {
    if (!curls() || fade || queue.length || pan) return null;
    const corner = { x: L.Wl, y: L.Hl };
    if (hint !== null) {
      const tau = (now - hint) / 1500;
      if (tau >= 1) {
        hint = null;
      } else if (turns(1)) {
        const a = Math.pow(Math.sin(Math.PI * tau), 2);
        return { leaf: leafFor(1), dir: 1, P: { x: corner.x + DIAG.x * 4 * a, y: corner.y + DIAG.y * 4 * a }, R: 8 * a };
      }
    }
    if (hoverBtn !== null) {
      const dir = hoverBtn;
      if (turns(dir)) {
        const a = 0.72;
        return {
          leaf: leafFor(dir),
          dir,
          P: { x: corner.x + DIAG.x * (6 + 16 * a), y: corner.y + DIAG.y * (6 + 16 * a) },
          R: 8 + 12 * a,
        };
      }
    }
    if (hoverPt) {
      for (const dir of [1, -1] as const) {
        if (!turns(dir)) continue;
        const q = toCanon(hoverPt.x, hoverPt.y, dir, spine);
        const dx = q.x - corner.x;
        const dy = q.y - corner.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 120 || q.x < 0) continue;
        const a = 1 - smoothstep(26, 120, dist);
        if (a <= 0) continue;
        let d = DIAG;
        if (dist > 1 && dx < 0 && dy < 0) {
          const nx = lerp(DIAG.x, dx / dist, 0.5);
          const ny = lerp(DIAG.y, dy / dist, 0.5);
          const n = Math.hypot(nx, ny);
          d = { x: nx / n, y: ny / n };
        }
        return {
          leaf: leafFor(dir),
          dir,
          P: { x: corner.x + d.x * (6 + 16 * a), y: corner.y + d.y * (6 + 16 * a) },
          R: 8 + 12 * a,
        };
      }
    }
    return null;
  }

  /* --------------------------------------------------------------- turns */

  function plannedState(): number {
    let p = s;
    if (turn && turn.kind === "settle") p = turn.commit ? turn.to : turn.from;
    for (const d of queue) p += d;
    return p;
  }

  /** Narrow window: the page in view once everything under way has landed. */
  function plannedPage(): number {
    if (pageGoal !== null) return pageGoal;
    if (turn && turn.kind === "settle") return turn.commit ? turn.pageTo : turn.pageFrom;
    return page;
  }

  /** Change state without a curl: the print fades out, the book changes, the print fades in. */
  function fadeTo(state: number, toPage: number): void {
    queue.length = 0;
    pageGoal = null;
    if (fade) {
      fade.to = state;
      fade.page = toPage;
    } else if (state !== s || toPage !== page || turn) {
      turn = null;
      fade = { to: state, page: toPage, start: performance.now(), phase: "out" };
    }
    requestFrame();
  }

  /** Queue the leaf turns that lead to a state. */
  function queueTurns(goal: number, riffle: boolean): void {
    const base = plannedState();
    if (goal === base) return;
    const dir: 1 | -1 = goal > base ? 1 : -1;
    const steps = Math.abs(goal - base);
    quick = quick || steps > 1 || queue.length > 0;
    rush = rush || (riffle && steps > 1);
    for (let i = 0; i < steps; i++) queue.push(dir);
    requestFrame();
  }

  /** Wide window: go to a state. */
  function go(target: number, riffle = false): void {
    interacted = true;
    hint = null;
    if (turn?.kind === "drag") return;
    const goal = clamp(Math.round(target), 0, MAX_STATE);
    if (!curls()) fadeTo(goal, landingPage(goal, 1));
    else queueTurns(goal, riffle);
  }

  /** Narrow window: bring a page into view. */
  function goPage(target: number, riffle = false): void {
    interacted = true;
    hint = null;
    if (turn?.kind === "drag" || pan) return;
    const goal = clamp(Math.round(target), 0, LAST_PAGE);
    const state = stateOfPage(goal);
    if (state === plannedState() && !reduced && !fade) {
      // The other page of the same spread: only the view moves.
      if (goal === plannedPage()) return;
      if (turn || queue.length) pageGoal = goal;
      else setPage(goal);
      requestFrame();
    } else if (!curls()) {
      fadeTo(state, goal);
    } else {
      pageGoal = goal;
      queueTurns(state, riffle);
    }
  }

  function setPage(p: number): void {
    if (page === p) return;
    page = p;
    announce();
  }

  /** One step on: a state in a wide window, a page in a narrow one. */
  function step(dir: 1 | -1): void {
    if (narrow()) goPage(plannedPage() + dir);
    else go(plannedState() + dir);
  }

  function goToFace(face: FaceId): void {
    if (narrow()) goPage(FACE_IDS.indexOf(face), true);
    else go(stateOfFace(face), true);
  }

  function startQueued(now: number): void {
    const dir = queue.shift();
    if (dir === undefined) return;
    if (!canTurn(dir)) {
      queue.length = 0;
      return;
    }
    const corner = { x: L.Wl, y: L.Hl };
    let pose0: Pose = { P: { ...corner }, R: 0 };
    if (turn && turn.kind === "peek" && turn.leaf === leafFor(dir) && turn.dir === dir) {
      pose0 = { P: { ...turn.P }, R: turn.R };
    }
    const t = newTurn("settle", dir, corner);
    t.P = { ...pose0.P };
    t.R = pose0.R;
    t.pose0 = pose0;
    t.start = now;
    // Held close, a page is turned a little faster than a whole spread on the table.
    t.dur = rush ? 0.24 : quick ? 0.5 : narrow() ? 0.8 : 0.92;
    t.e0 = 0;
    t.e1 = 1;
    t.radius = L.Wl * 0.145;
    t.commit = true;
    turn = t;
    beginTurn(t.leaf, rush);
  }

  /**
   * Keep Page 06 (Steam) silently pre-warmed on adjacent spreads and during any
   * turn uncovering or curling leaf 3 (forward OR backward), patching its live
   * canvas into the curling WebGL texture so it never freezes mid-turn.
   */
  function shouldWarmP6(): boolean {
    if (s === 2 || s === 3 || s === 4) return true;
    if (turn && (turn.leaf === 3 || turn.to === 3 || turn.from === 3 || (turn.from === 2 && turn.dir > 0) || (turn.from === 4 && turn.dir < 0))) {
      return true;
    }
    return plannedState() === 3;
  }

  /** A leaf leaves the table: hold the pages still and print them as they are now. */
  function beginTurn(leaf: number, cascade = false): void {
    const warmP6 = shouldWarmP6() || leaf === 2 || leaf === 3;
    for (const id of FACE_IDS) setLive(id, false, id === "p6" && warmP6);
    printStale(leaf);
    sound.play(cascade ? "riffle" : "page");
  }

  function release(now: number, commit: boolean): void {
    if (!turn) return;
    const t = turn;
    t.kind = "settle";
    t.pose0 = { P: { ...t.P }, R: t.R };
    t.e0 = t.t;
    t.e1 = commit ? 1 : 0;
    t.commit = commit;
    t.start = now;
    t.dur = clamp(0.2 + 0.6 * Math.abs(t.e1 - t.e0), 0.22, 0.75);
    t.radius = L.Wl * 0.15;
  }

  function finishTurn(): void {
    if (!turn) return;
    const done = turn;
    turn = null;
    const was = `${s}/${page}`;
    if (done.commit) {
      s = done.to;
      page = done.pageTo;
    }
    if (!queue.length) {
      // The last turn of a run ends on the page that was asked for, and so
      // does a leaf that fell back while its facing page was asked for.
      if (pageGoal !== null && stateOfPage(pageGoal) === s) page = pageGoal;
      pageGoal = null;
      quick = false;
      rush = false;
    }
    if (was !== `${s}/${page}`) announce();
  }

  function stepTurn(now: number, dt: number, spine: number): boolean {
    const want = turn && turn.kind !== "peek" ? null : desiredPeek(now, spine);
    if (!turn && want) {
      turn = newTurn("peek", want.dir, { x: L.Wl, y: L.Hl });
      printStale(turn.leaf);
    }
    if (!turn) return false;
    const t = turn;
    if (t.kind === "peek") {
      const same = want && want.leaf === t.leaf && want.dir === t.dir;
      const goal: Pose = same ? { P: want.P, R: want.R } : { P: t.G, R: 0 };
      const w = 15;
      [t.P.x, t.vx] = spring(t.P.x, t.vx, goal.P.x, w, dt);
      [t.P.y, t.vy] = spring(t.P.y, t.vy, goal.P.y, w, dt);
      [t.R, t.vr] = spring(t.R, t.vr, goal.R, w, dt);
      if (!same && Math.hypot(t.P.x - t.G.x, t.P.y - t.G.y) < 0.04 && t.R < 0.05) {
        turn = null;
        return true;
      }
    } else if (t.kind === "drag") {
      t.R = dragRadius(L.Wl, t.t);
    } else {
      const tau = clamp((now - t.start) / 1000 / t.dur, 0, 1);
      const e = lerp(t.e0, t.e1, easeTurn(tau));
      const pose = autoPose(L.Wl, L.Hl, t.G, e, t.radius);
      const w = smoothstep(0, 0.35, tau);
      t.P = { x: lerp(t.pose0.P.x, pose.P.x, w), y: lerp(t.pose0.P.y, pose.P.y, w) };
      t.R = lerp(t.pose0.R, pose.R, w);
      if (tau >= 1) {
        finishTurn();
        return true;
      }
    }
    const solved = solveFold(L.Wl, L.Hl, t.G, t.P, t.R);
    t.fold = solved.fold;
    t.t = solved.t;
    return true;
  }

  /* ------------------------------------------------------------- scene */

  function polygon(points: Vec[], side: 1 | -1): string | null {
    if (points.length < 3) return null;
    const u = L.u;
    return `polygon(${points
      .map((p) => `${((side > 0 ? p.x : L.Wl - p.x) * u).toFixed(2)}px ${(p.y * u).toFixed(2)}px`)
      .join(", ")})`;
  }

  function buildScene(spine: number): {
    plan: Map<FaceId, FacePlan>;
    under: UnderScene;
    over: OverScene | null;
  } {
    const leaves = LEAVES;
    const n = leaves.length;
    const curling = turn && turn.fold ? turn : null;
    // Leaves that rest on each side; a turning leaf belongs to neither.
    const turned = curling ? curling.leaf : s;
    const waiting = curling ? n - curling.leaf - 1 : n - s;
    const leftTop: number | null = turned >= 1 ? turned - 1 : null;
    const rightTop: number | null = waiting >= 1 ? n - waiting : null;
    // Leaves in each stack: the height of its arch and of its shadow, and the
    // rim of card beside it. A turning leaf leaves its stack as it lifts and
    // joins the other as it lands, so none of them jumps.
    let layL = turned;
    let layR = waiting;
    if (curling) {
      const leaving = 1 - smoothstep(0, 0.5, curling.t);
      const landing = smoothstep(0.55, 1, curling.t);
      layL += curling.dir > 0 ? landing : leaving;
      layR += curling.dir > 0 ? leaving : landing;
    }
    layL = Math.min(n, layL);
    layR = Math.min(n, layR);
    const stacks: [number, number] = [layL / n, layR / n];
    const busy = (!!turn && turn.kind !== "peek") || !!pan;
    const plan = new Map<FaceId, FacePlan>();
    const leftX = spine - L.W;
    const rightX = spine;
    if (leftTop !== null) {
      plan.set(leaves[leftTop].back, { x: leftX, clip: null, live: !busy });
    }
    if (rightTop !== null) {
      plan.set(leaves[rightTop].front, { x: rightX, clip: null, live: !busy });
    }

    let overScene: OverScene | null = null;
    let underCurl: UnderScene["curl"] = null;
    const progress = curling ? curling.t : 0;
    const from = turn && turn.kind !== "peek" ? turn.from : s;
    const to = turn && turn.kind !== "peek" ? turn.to : s;
    const o = lerp(openness(from), openness(to), turn && turn.kind !== "peek" ? progress : 0);
    const open = smoothstep(0.55, 1, o);
    const closed = smoothstep(0.55, 1, 1 - o);

    if (curling && curling.fold) {
      const leaf = leaves[curling.leaf];
      const f = curling.fold;
      const upFace = curling.dir > 0 ? leaf.front : leaf.back;
      const downFace = curling.dir > 0 ? leaf.back : leaf.front;
      const peeking = curling.kind === "peek";
      if (curling.dir > 0) {
        const flat = polygon(clipRect(L.Wl, L.Hl, f, -1), 1);
        if (flat) plan.set(leaf.front, { x: rightX, clip: flat, live: peeking });
        if (rightTop !== null) {
          const id = leaves[rightTop].front;
          const p = plan.get(id);
          const lifted = polygon(clipRect(L.Wl, L.Hl, f, 1), 1);
          if (p && lifted) plan.set(id, { ...p, clip: lifted, live: false });
          else plan.delete(id);
        }
      } else {
        const flat = polygon(clipRect(L.Wl, L.Hl, f, -1), -1);
        if (flat) plan.set(leaf.back, { x: leftX, clip: flat, live: peeking });
        if (leftTop !== null) {
          const id = leaves[leftTop].back;
          const p = plan.get(id);
          const lifted = polygon(clipRect(L.Wl, L.Hl, f, 1), -1);
          if (p && lifted) plan.set(id, { ...p, clip: lifted, live: false });
          else plan.delete(id);
        }
      }
      underCurl = { side: curling.dir, fold: f, paper: PAPER[upFace], seed: SEED[upFace] };
      const faceOf = (id: FaceId) => ({ paper: PAPER[id], seed: SEED[id], ink: id, spare: SHADE_EASE[PAPER[id]] });
      overScene = {
        spine,
        top: L.top,
        Wl: L.Wl,
        Hl: L.Hl,
        fold: f,
        dir: curling.dir,
        a: faceOf(upFace),
        b: faceOf(downFace),
        open,
        progress,
        stacks,
        shadow: peeking ? 0.36 : 0.3,
        skirt: 1 / L.u,
        bleed: leaf.bleed,
      };
    }
    // A narrow window frames one page: the strip of the facing page beside it is not to be touched.
    if (narrow()) {
      const framed = FACE_IDS[page];
      for (const [id, p] of plan) if (p.live && id !== framed) plan.set(id, { ...p, live: false });
    }

    const side = (top: number | null, which: "front" | "back", layers: number): SideInfo => {
      // The last leaf of a stack has only the table under it.
      if (top === null) return { present: false, paper: 0, seed: 0, layers };
      const id = leaves[top][which];
      return { present: true, paper: PAPER[id], seed: SEED[id], layers };
    };
    const curlRight = !!underCurl && underCurl.side > 0;
    const curlLeft = !!underCurl && underCurl.side < 0;
    // With nothing under a lifting leaf, only the part of it that still lies
    // flat rests on the table; with no leaf at all, nothing does.
    const flatReach = underCurl ? Math.max(0, ...clipRect(L.Wl, L.Hl, underCurl.fold, -1).map((p) => p.x)) : L.Wl;
    const reach = (top: number | null, curlHere: boolean) => (top !== null ? L.Wl : curlHere ? flatReach : 0);
    const underScene: UnderScene = {
      spine,
      top: L.top,
      Wl: L.Wl,
      Hl: L.Hl,
      right: side(rightTop, "front", layR),
      left: side(leftTop, "back", layL),
      curl: underCurl,
      open,
      closed,
      drop: [dropL, dropR],
      extent: [reach(leftTop, curlLeft), reach(rightTop, curlRight)],
    };
    return { plan, under: underScene, over: overScene };
  }

  function applyDom(plan: Map<FaceId, FacePlan>): void {
    const warmP6 = shouldWarmP6();
    for (const id of FACE_IDS) {
      const el = faces[id];
      const c = domCache[id];
      const p = plan.get(id);
      const visible = !!p;
      if (c.visible !== visible) {
        el.style.visibility = visible ? "visible" : "hidden";
        c.visible = visible;
      }
      if (!p) {
        setLive(id, false, id === "p6" && warmP6);
        continue;
      }
      const x = Math.round(p.x * 1000);
      const top = Math.round(L.top * 1000);
      if (c.x !== x || c.top !== top) {
        el.style.transform = `translate(${p.x.toFixed(3)}px, ${L.top.toFixed(3)}px)`;
        c.x = x;
        c.top = top;
      }
      const clip = p.clip ?? "";
      if (c.clip !== clip) {
        el.style.clipPath = clip;
        c.clip = clip;
      }
      setLive(id, p.live, id === "p6" && !p.live && warmP6);
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active.closest("[inert]")) {
      stage!.focus({ preventScroll: true });
    }
  }

  /** A face that cannot be touched is at rest: the drawings on it pause with it unless pre-warming silently. */
  function setLive(id: FaceId, on: boolean, warm = false): void {
    const c = domCache[id];
    const w = !on && warm;
    if (c.live === on && c.warm === w) return;
    c.live = on;
    c.warm = w;
    faces[id].inert = !on;
    faces[id].dispatchEvent(new CustomEvent("folio:live", { detail: { on, warm: w } }));
  }

  function announce(): void {
    live!.textContent = (narrow() ? PAGE_NAMES[page] : STATE_LABELS[s]) ?? "";
    root.dataset.state = String(s);
    if (narrow()) root.dataset.page = String(page);
    else delete root.dataset.page;
  }

  /* --------------------------------------------------------------- frame */

  const fr: Frame = { dpr: 1, time: 0, drift: 1, unit: 1 };

  function requestFrame(): void {
    if (disposed || document.hidden) return;
    onBeat = false;
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = 0;
    }
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame(now: number): void {
    raf = 0;
    if (disposed) return;
    if (onBeat && now - lightAt < LIGHT_BEAT) {
      // Asked for between two refreshes of the screen, a frame can come at
      // once, with the time of the refresh already past: too early for the
      // light. The frame after it comes with the next refresh, on the beat.
      raf = requestAnimationFrame(frame);
      return;
    }
    onBeat = false;
    const dt = Math.min(0.05, lastNow ? (now - lastNow) / 1000 : 1 / 60);
    lastNow = now;
    let active = false;

    if (fade) {
      active = true;
      const tau = (now - fade.start) / (fade.phase === "out" ? 120 : 200);
      if (fade.phase === "out") {
        textAlpha = 1 - easeOut(clamp(tau, 0, 1));
        if (tau >= 1) {
          s = fade.to;
          page = fade.page;
          shiftX = restShift();
          shiftV = 0;
          dropL = s > 0 ? 1 : 0;
          dropR = s < MAX_STATE ? 1 : 0;
          fade.phase = "in";
          fade.start = now;
          announce();
        }
      } else {
        textAlpha = easeOut(clamp(tau, 0, 1));
        if (tau >= 1) {
          fade = null;
          textAlpha = 1;
        }
      }
      // Only the print fades; the paper under it is drawn by `under` at full strength.
      stage!.style.opacity = textAlpha < 1 ? textAlpha.toFixed(3) : "";
    }

    let spine = spineAt();
    if (!turn && queue.length && !fade) startQueued(now);
    if (stepTurn(now, dt, spine)) active = true;

    // The folio slides so that what is in view stays in view: the whole
    // spread in a wide window; in a narrow one the page a turning leaf comes
    // from, then the page it uncovers. A hand drawing the view across the
    // spine holds it where it is.
    if (pan) {
      active = true;
    } else {
      let target = restShift();
      let omega = 8.5;
      if (turn && turn.kind !== "peek") {
        const glide = smoothstep(0.05, 0.95, turn.t);
        if (narrow()) {
          target = lerp(turn.cam0, pageShift(pageGoal ?? turn.pageTo), glide);
          // Under a finger the view keeps up with the leaf.
          if (turn.kind === "drag") omega = 24;
        } else {
          target = lerp(spreadShift(turn.from), spreadShift(turn.to), glide);
        }
      }
      [shiftX, shiftV] = spring(shiftX, shiftV, target, omega, dt);
      if (Math.abs(shiftX - target) < 1e-4 && Math.abs(shiftV) < 1e-3) {
        shiftX = target;
        shiftV = 0;
      } else {
        active = true;
      }
    }

    // Static drop shadows fade with the stacks they belong to.
    const leftNow = turn && turn.fold ? turn.leaf >= 1 || turn.dir < 0 : s > 0;
    const rightNow = turn && turn.fold ? turn.leaf + 1 < LEAVES.length || turn.dir > 0 : s < MAX_STATE;
    const dl = clamp(dropL + (leftNow ? 1 : -1) * dt * 6, 0, 1);
    const dr = clamp(dropR + (rightNow ? 1 : -1) * dt * 6, 0, 1);
    if (dl !== dropL || dr !== dropR) active = true;
    dropL = dl;
    dropR = dr;

    spine = spineAt();
    if (!active) spine = Math.round(spine * L.dpr) / L.dpr;
    const scene = buildScene(spine);
    applyDom(scene.plan);
    if (desk) {
      const at = bookEdges(spine, scene.under, now);
      const slipLift = scene.under.right.present ? scene.under.right.layers / 6 : 0;
      desk.book(at.left, at.right, at.slipRight, at.turning, slipLift);
      // The steam of the cup keeps the slow beat of the light (see Desk.beat).
      desk.beat(now);
    }

    fr.dpr = underCanvas!.width / Math.max(1, L.vw);
    fr.time = now / 1000;
    fr.drift = reduced ? 0 : 1;
    fr.unit = L.u;
    // `under` draws only when what it shows has changed: at rest, never.
    if (under && !under.lost() && under.draw(fr, scene.under) && !glReady) {
      glReady = true;
      root.dataset.gl = "1";
      // Page 01 prints its sound switch only where the table has none.
      stale.add("p1");
    }
    if (over && !over.lost()) {
      if (scene.over && turn?.leaf === 3 && inksReady && stale.has("p6")) {
        syncLiveCanvas("p6");
      }
      // `over` draws every frame a leaf is in the air; without one, when the
      // light lies differently on the pages, and otherwise on its slow beat,
      // however often a frame is asked for (a pointer on the move asks for
      // one at every refresh).
      const due = !reduced && now - lightAt >= LIGHT_BEAT;
      if (over.draw(fr, scene.over, lightScene(spine, scene.under), due)) lightAt = now;
    }
    if (!firstFrame) {
      firstFrame = true;
      maybeReveal();
    }

    if (active) {
      requestFrame();
    } else if (over && !reduced && !document.hidden) {
      // The shadows of the tree at the window keep drifting while the book rests.
      idleTimer = window.setTimeout(wakeIdle, Math.max(0, now + LIGHT_BEAT - performance.now()));
    }
  }

  function wakeIdle(): void {
    idleTimer = 0;
    requestFrame();
    onBeat = true;
  }

  /** A tab out of sight draws nothing and keeps no timer; back in sight, it starts from a still clock. */
  function onVisibility(): void {
    if (document.hidden) {
      cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(idleTimer);
      idleTimer = 0;
    } else {
      lastNow = 0;
      requestFrame();
    }
  }

  /** Where the light layer finds the paper, and the cup that stands on the table. */
  function lightScene(spine: number, scene: UnderScene): LightScene {
    const cup = desk?.cup() ?? { x: 0, y: 0, amount: 0, radius: 1 };
    const spare = (side: SideInfo) => (side.present ? SHADE_EASE[side.paper] : 0);
    return {
      spine,
      top: L.top,
      Wl: L.Wl,
      Hl: L.Hl,
      ease: [spare(scene.left), spare(scene.right)],
      curl: scene.curl && { side: scene.curl.side, fold: scene.curl.fold, spare: SHADE_EASE[scene.curl.paper] },
      cup,
    };
  }

  /* --------------------------------------------------------------- input */

  const interactive = (el: Element | null) => !!el?.closest("a, button, canvas, [data-go], [data-goto]");
  /** Drawings that take the pointer for themselves: no corner lifts under them. */
  const held = (el: EventTarget | null) => el instanceof Element && !!el.closest("[data-hold]");

  function inZone(x: number, y: number, side: 1 | -1, spine: number): boolean {
    const edge = Math.max(44, L.W * 0.14);
    const outer = side > 0 ? spine + L.W : spine - L.W;
    const fromOuter = Math.abs(outer - x);
    const cornerDist = Math.min(Math.hypot(outer - x, L.top + L.H - y), Math.hypot(outer - x, L.top - y));
    return fromOuter <= edge || cornerDist <= 110 * L.u;
  }

  function onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || fade || pan) return;
    if ((turn && turn.kind !== "peek") || queue.length) return;
    const spine = spineAt();
    const side = pageAt(e.clientX, e.clientY, spine);
    if (!side) return;
    // Held close, the book is moved and turned by swipes, whatever the pointer.
    const touch = e.pointerType !== "mouse" || narrow();
    const zone = touch || inZone(e.clientX, e.clientY, side, spine);
    if (!zone) return;
    press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, side, touch, target: e.target as Element, zone };
  }

  function capture(e: PointerEvent): void {
    root.dataset.dragging = "1";
    window.getSelection()?.removeAllRanges();
    try {
      root.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already released */
    }
    suppressClick = true;
  }

  function startDrag(e: PointerEvent): void {
    if (!press) return;
    const spine = spineAt();
    let dir: 1 | -1 = press.side;
    if (narrow()) {
      // A swipe to the left asks for the next page, one to the right for the page before.
      dir = e.clientX < press.x0 ? 1 : -1;
      if (!turns(dir)) {
        const to = page + dir;
        const there = to >= 1 && to < LAST_PAGE && stateOfPage(to) === s;
        if (there && reduced) goPage(to);
        else if (there) startPan(e, to);
        press = null;
        return;
      }
    }
    if (!canTurn(dir) || !curls()) {
      // Without curls a swipe still turns the page, just as a fade.
      if (!curls() && canTurn(dir) && press.touch) step(dir);
      press = null;
      return;
    }
    interacted = true;
    hint = null;
    beginTurn(leafFor(dir));
    const q0 = toCanon(press.x0, press.y0, dir, spine);
    let G: Vec = { x: L.Wl, y: clamp(q0.y, 0, L.Hl) };
    if (G.y > L.Hl - 70) G = { x: L.Wl, y: L.Hl };
    else if (G.y < 70) G = { x: L.Wl, y: 0 };
    // Held close, a leaf is always taken by its lower outer corner.
    if (narrow()) G = { x: L.Wl, y: L.Hl };
    const keep = turn && turn.kind === "peek" && turn.dir === dir && turn.leaf === leafFor(dir);
    const t = keep && turn ? turn : newTurn("drag", dir, G);
    t.kind = "drag";
    t.cam0 = shiftX;
    if (!keep) {
      t.G = G;
      t.P = { ...G };
    }
    turn = t;
    dragInfo = {
      id: press.id,
      offset: { x: t.P.x - q0.x, y: t.P.y - q0.y },
      x0: press.x0,
      y0: press.y0,
      samples: [],
    };
    capture(e);
    press = null;
    moveDrag(e);
  }

  function moveDrag(e: PointerEvent): void {
    if (!dragInfo || !turn || turn.kind !== "drag") return;
    const spine = spineAt();
    if (narrow()) {
      // The view follows the leaf, so the leaf cannot follow a point on the
      // screen: the finger's travel across the page sets how far it has turned.
      const dx = (e.clientX - dragInfo.x0) * -turn.dir;
      const p = clamp(dx / (L.W * 0.85), 0, 1);
      const pose = autoPose(L.Wl, L.Hl, turn.G, p, L.Wl * 0.15);
      turn.P = { x: pose.P.x, y: pose.P.y + ((e.clientY - dragInfo.y0) / L.u) * 0.3 };
    } else {
      const q = toCanon(e.clientX, e.clientY, turn.dir, spine);
      turn.P = { x: q.x + dragInfo.offset.x, y: q.y + dragInfo.offset.y };
    }
    const solved = solveFold(L.Wl, L.Hl, turn.G, turn.P, dragRadius(L.Wl, turn.t));
    const now = performance.now();
    dragInfo.samples.push({ t: now, p: solved.t });
    while (dragInfo.samples.length > 2 && now - dragInfo.samples[0].t > 90) dragInfo.samples.shift();
    requestFrame();
  }

  /* The facing page of the same spread: the book is drawn across under the finger. */

  function startPan(e: PointerEvent, to: number): void {
    if (!press) return;
    interacted = true;
    hint = null;
    pan = { id: press.id, x0: e.clientX, shift0: shiftX, from: page, to, samples: [] };
    shiftV = 0;
    capture(e);
    movePan(e);
  }

  function movePan(e: PointerEvent): void {
    if (!pan) return;
    const a = pageShift(pan.from);
    const b = pageShift(pan.to);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    let x = pan.shift0 + (e.clientX - pan.x0) / L.W;
    // Past either page the book gives a little, and no more.
    if (x < lo) x = lo - 0.05 * (1 - Math.exp((x - lo) / 0.05));
    else if (x > hi) x = hi + 0.05 * (1 - Math.exp((hi - x) / 0.05));
    shiftX = x;
    const now = performance.now();
    pan.samples.push({ t: now, x: e.clientX });
    while (pan.samples.length > 2 && now - pan.samples[0].t > 90) pan.samples.shift();
    requestFrame();
  }

  function endPan(commitAllowed: boolean): void {
    if (!pan) return;
    const p = pan;
    pan = null;
    delete root.dataset.dragging;
    const a = pageShift(p.from);
    const b = pageShift(p.to);
    // A finger that came to rest before it lifted has no speed to pass on.
    let v = 0;
    if (p.samples.length >= 2) {
      const first = p.samples[0];
      const last = p.samples[p.samples.length - 1];
      if (last.t - first.t > 8 && performance.now() - last.t < STILL_MS) v = ((last.x - first.x) / (last.t - first.t)) * 1000;
    }
    // Speed towards the page being brought in, in page widths a second.
    const towards = (v / L.W) * Math.sign(b - a);
    const done = (shiftX - a) / (b - a);
    const commit = commitAllowed && ((done > 0.5 && towards > -0.6) || towards > 0.6);
    // The view keeps the speed the finger left it with.
    shiftV = clamp(v / L.W, -4, 4);
    setPage(commit ? p.to : p.from);
    window.setTimeout(() => {
      suppressClick = false;
    }, 0);
    requestFrame();
  }

  function onPointerMove(e: PointerEvent): void {
    if (e.pointerType === "mouse") {
      hoverPt = held(e.target) ? null : { x: e.clientX, y: e.clientY };
      const spine = spineAt();
      const side = pageAt(e.clientX, e.clientY, spine);
      const grab = side && !dragInfo && !pan && !narrow() && inZone(e.clientX, e.clientY, side, spine) && curls();
      root.dataset.grab = grab ? "1" : "";
      requestFrame();
    }
    if (pan && e.pointerId === pan.id) {
      movePan(e);
      return;
    }
    if (dragInfo && e.pointerId === dragInfo.id) {
      moveDrag(e);
      return;
    }
    if (press && e.pointerId === press.id) {
      const dx = e.clientX - press.x0;
      const dy = e.clientY - press.y0;
      if (press.touch) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 0.9) startDrag(e);
        else if (Math.abs(dy) > 14) press = null;
      } else if (Math.hypot(dx, dy) > 5) {
        startDrag(e);
      }
    }
  }

  function onPointerUp(e: PointerEvent): void {
    if (pan && e.pointerId === pan.id) {
      endPan(true);
      return;
    }
    if (dragInfo && e.pointerId === dragInfo.id) {
      const samples = dragInfo.samples;
      let v = 0;
      if (samples.length >= 2) {
        const a = samples[0];
        const b = samples[samples.length - 1];
        if (b.t - a.t > 8 && performance.now() - b.t < STILL_MS) v = ((b.p - a.p) / (b.t - a.t)) * 1000;
      }
      const t = turn?.t ?? 0;
      const commit = (t > 0.5 && v > -1.1) || v > 1.1;
      dragInfo = null;
      delete root.dataset.dragging;
      release(performance.now(), commit && t > 0.02);
      window.setTimeout(() => {
        suppressClick = false;
      }, 0);
      requestFrame();
      return;
    }
    if (press && e.pointerId === press.id) {
      const p = press;
      press = null;
      if (interactive(p.target)) return;
      if (window.getSelection()?.toString()) return;
      const spine = spineAt();
      if (narrow()) {
        // A tap on the outer part of the page in view, or on the strip of the
        // page beside it, steps that way.
        const left = page % 2 === 0 ? spine : spine - L.W;
        const rel = (e.clientX - left) / L.W;
        if (rel > 0.78) step(1);
        else if (rel < 0.22) step(-1);
      } else if (p.touch) {
        const left = p.side > 0 ? spine : spine - L.W;
        const rel = (e.clientX - left) / L.W;
        if (p.side > 0 ? rel > 0.7 : rel < 0.3) go(s + p.side);
      } else if (p.zone) {
        go(s + p.side);
      }
    }
  }

  function onPointerCancel(e: PointerEvent): void {
    if (pan && e.pointerId === pan.id) endPan(false);
    if (dragInfo && e.pointerId === dragInfo.id) {
      dragInfo = null;
      delete root.dataset.dragging;
      release(performance.now(), false);
      requestFrame();
    }
    if (press && e.pointerId === press.id) press = null;
  }

  function onPointerLeave(e: PointerEvent): void {
    if (e.pointerType === "mouse") {
      hoverPt = null;
      hoverBtn = null;
      root.dataset.grab = "";
      requestFrame();
    }
  }

  function onClickCapture(e: MouseEvent): void {
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    }
  }

  function onClick(e: MouseEvent): void {
    const el = (e.target as Element | null)?.closest<HTMLElement>("[data-go], [data-goto]");
    if (!el || !root.contains(el)) return;
    e.preventDefault();
    const face = el.dataset.goto as FaceId | undefined;
    if (face) {
      if (FACE_IDS.includes(face)) goToFace(face);
      return;
    }
    const action = el.dataset.go;
    if (action === "next") step(1);
    else if (action === "prev") step(-1);
    else if (action === "start") goToFace("cover");
    else if (action === "end") goToFace("back");
  }

  function onOver(e: PointerEvent): void {
    if (e.pointerType !== "mouse") return;
    const el = (e.target as Element | null)?.closest<HTMLElement>("[data-go]");
    const action = el?.dataset.go;
    hoverBtn = action === "next" ? 1 : action === "prev" ? -1 : null;
  }

  /*
   * One swipe of a trackpad turns one leaf. macOS goes on sending wheel
   * events for a second or more after the fingers have left (inertia), and
   * the tail is quantized: its deltas fall, but they jitter on the way down
   * (3, 7, 3, 2, 5 ...). So after a turn the wheel is locked, and only one of
   * these opens it again:
   *   - a clean pause in the stream;
   *   - a firm delta the other way (inertia never turns round);
   *   - the same way, once the tail has died down to almost nothing: two
   *     frames in a row far above it. One frame of jitter is not a swipe.
   *
   * A turn begins with work (two faces are printed), and while the page is
   * busy it hears no wheel: the events wait, and may arrive late, at once, or
   * merged into one. None of that is a pause or a swipe. So the stream is
   * timed by the events' own time stamps, a merged event counts for what it
   * carries a frame, and a gap is a pause only if a frame came that long
   * after the last event and found none waiting (a browser hands the page
   * the wheel events it holds before it runs a frame).
   */
  const WHEEL_PAUSE = 160;
  const WHEEL_REVERSE = { delta: 8, after: 260 };
  const WHEEL_AGAIN = { delta: 15, ratio: 4, low: 3, after: 520, frames: 2 };
  /** Longer than any inertia: after this much silence the wheel is free whatever else is known. */
  const WHEEL_STALE = 1500;
  let wheelAcc = 0;
  let wheelLast = 0;
  let wheelAt = 0;
  let wheelDir = 0;
  let wheelLow = Infinity;
  let wheelSpike = 0;
  let wheelLocked = false;
  // While the wheel is locked: when the page last ran a frame, having heard every wheel event made before it.
  let wheelHeard = 0;
  let wheelBeat = 0;

  function wheelListen(): void {
    wheelBeat = 0;
    if (!wheelLocked || disposed) return;
    wheelHeard = performance.now();
    if (wheelHeard - wheelLast < WHEEL_STALE) wheelBeat = requestAnimationFrame(wheelListen);
  }

  function onWheel(e: WheelEvent): void {
    if (e.ctrlKey) return;
    e.preventDefault();
    const now = performance.now();
    // When the event was made, not when the page came round to it.
    const at = Math.max(wheelLast, e.timeStamp > 0 && Math.abs(now - e.timeStamp) < 5000 ? e.timeStamp : now);
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * k;
    const dir = Math.sign(d);
    const gap = at - wheelLast;
    // What it carries a frame: an event that stands for several is no stronger than they were.
    const ad = (Math.abs(d) * 16) / clamp(gap, 16, 400);
    const unlock = () => {
      wheelAcc = 0;
      wheelLocked = false;
      wheelLow = Infinity;
      wheelSpike = 0;
    };

    if (!wheelLocked) {
      if (gap > WHEEL_PAUSE) wheelAcc = 0;
    } else if (gap > WHEEL_STALE || (gap > WHEEL_PAUSE && wheelHeard - wheelLast > WHEEL_PAUSE)) {
      unlock();
    } else {
      const since = at - wheelAt;
      const reversed = dir !== 0 && dir !== wheelDir && ad >= WHEEL_REVERSE.delta && since > WHEEL_REVERSE.after;
      const strong =
        dir === wheelDir &&
        since > WHEEL_AGAIN.after &&
        wheelLow <= WHEEL_AGAIN.low &&
        ad >= WHEEL_AGAIN.delta &&
        ad > wheelLow * WHEEL_AGAIN.ratio;
      // A strong event that stands for three frames or more is that many strong frames.
      wheelSpike = strong ? wheelSpike + (gap >= 44 ? Math.round(gap / 16) : 1) : 0;
      if (reversed || wheelSpike >= WHEEL_AGAIN.frames) unlock();
      else if (ad > 0) wheelLow = Math.min(wheelLow, ad);
    }
    wheelLast = at;
    if (wheelLocked) {
      if (!wheelBeat) wheelBeat = requestAnimationFrame(wheelListen);
      return;
    }
    if (dragInfo || pan) return;
    wheelAcc += d;
    if (Math.abs(wheelAcc) > 34) {
      wheelLocked = true;
      wheelAt = at;
      wheelDir = Math.sign(wheelAcc);
      wheelLow = Math.max(ad, 1);
      wheelSpike = 0;
      if (!wheelBeat) wheelBeat = requestAnimationFrame(wheelListen);
      step(wheelDir > 0 ? 1 : -1);
    }
  }

  function onKey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    const el = document.activeElement;
    const onControl = !!el && el !== document.body && el !== stage && !!el.closest("a, button, input, textarea, select");
    switch (e.key) {
      case "ArrowRight":
      case "PageDown":
        e.preventDefault();
        step(1);
        break;
      case "ArrowLeft":
      case "PageUp":
        e.preventDefault();
        step(-1);
        break;
      case " ":
        if (onControl) return;
        e.preventDefault();
        step(e.shiftKey ? -1 : 1);
        break;
      case "Home":
        e.preventDefault();
        goToFace("cover");
        break;
      case "End":
        e.preventDefault();
        goToFace("back");
        break;
    }
  }

  /* -------------------------------------------------------------- inks */

  /**
   * Where the drawing on a face lies in the print of that face (texture
   * pixels): where it is drawn (d), and the whole pixels that takes (p).
   */
  type LivePatch = {
    viz: HTMLCanvasElement;
    dx: number;
    dy: number;
    dw: number;
    dh: number;
    px: number;
    py: number;
    pw: number;
    ph: number;
    tw: number;
    th: number;
  };
  // Measured once for a print of the face: nothing on a face moves until it is printed again.
  const livePatches = new Map<FaceId, LivePatch | null>();
  // Faces whose DOM changed since they were printed: a patch of the drawing alone would not bring them up to date.
  const domStale = new Set<FaceId>();

  function measureLive(id: FaceId): LivePatch | null {
    const face = faces[id];
    const viz = face.querySelector<HTMLCanvasElement>("canvas.viz");
    if (!viz) return null;
    const box = face.getBoundingClientRect();
    const r = viz.getBoundingClientRect();
    if (box.width < 1 || box.height < 1 || r.width < 1 || r.height < 1) return null;
    const tw = Math.max(1, Math.round(box.width * L.texScale));
    const th = Math.max(1, Math.round(box.height * L.texScale));
    const sx = tw / box.width;
    const sy = th / box.height;
    const dx = (r.left - box.left) * sx;
    const dy = (r.top - box.top) * sy;
    const dw = r.width * sx;
    const dh = r.height * sy;
    const px = Math.max(0, Math.floor(dx));
    const py = Math.max(0, Math.floor(dy));
    const pw = Math.min(tw, Math.ceil(dx + dw)) - px;
    const ph = Math.min(th, Math.ceil(dy + dh)) - py;
    if (pw < 1 || ph < 1) return null;
    return { viz, dx, dy, dw, dh, px, py, pw, ph, tw, th };
  }

  /** Patch only a face's animated <canvas> sub-rect into its GPU ink texture (~0.2 ms). */
  function syncLiveCanvas(id: FaceId): void {
    if (!over || !over.hasInk(id)) return;
    if (domStale.has(id)) {
      printFace(id);
      return;
    }
    let p = livePatches.get(id);
    if (p === undefined) {
      p = measureLive(id);
      livePatches.set(id, p);
    }
    if (!p || p.viz.width < 1 || p.viz.height < 1) return;
    if (patchScratch.width !== p.pw || patchScratch.height !== p.ph) {
      patchScratch.width = p.pw;
      patchScratch.height = p.ph;
    }
    const pctx = patchScratch.getContext("2d");
    if (!pctx) return;
    pctx.globalCompositeOperation = "source-over";
    pctx.clearRect(0, 0, p.pw, p.ph);
    pctx.drawImage(p.viz, p.dx - p.px, p.dy - p.py, p.dw, p.dh);
    // Preserve soaked coffee stains (.face-stain) over the patched sub-rect,
    // matching painter.ts's multiply composite bit-for-bit so turning leaf 3
    // never erases stains inside the invaders canvas box.
    const stain = faces[id].querySelector<HTMLCanvasElement>("canvas.face-stain");
    if (stain && stain.width > 0 && stain.height > 0) {
      pctx.save();
      pctx.globalCompositeOperation = "multiply";
      pctx.drawImage(stain, -p.px, -p.py, p.tw, p.th);
      pctx.restore();
    }
    if (over.patchInk(id, patchScratch, p.px, p.py)) {
      stale.delete(id);
    }
  }

  /** Print one face from its DOM, as it is at this moment, into its texture. */
  function printFace(id: FaceId): void {
    if (!over) return;
    root.dataset.painting = "1";
    try {
      over.setInk(id, paintFace(faces[id], L.texScale, scratch));
    } finally {
      delete root.dataset.painting;
    }
    stale.delete(id);
    domStale.delete(id);
    livePatches.delete(id);
  }

  /**
   * Bring the two faces of a leaf up to date before it lifts. A face goes
   * stale when a drawing on it moves or the reader changes it; it is printed
   * here, once, and not on every frame it changes.
   */
  function printStale(leaf: number): void {
    if (!inksReady) return;
    const l = LEAVES[leaf];
    if (!l) return;
    if (stale.has(l.front)) printFace(l.front);
    if (stale.has(l.back)) printFace(l.back);
  }

  let paintToken = 0;
  async function repaint(): Promise<void> {
    if (!over) return;
    const token = ++paintToken;
    await document.fonts.ready;
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    if (disposed || token !== paintToken) return;
    // One face to a task, the faces in view first and then outwards from
    // them: twelve prints in a row would hold up every frame due meanwhile.
    const near = (id: FaceId) => Math.abs(stateOfFace(id) - s);
    for (const id of [...FACE_IDS].sort((a, b) => near(a) - near(b))) {
      printFace(id);
      await new Promise<void>((r) => window.setTimeout(r, 0));
      if (disposed || token !== paintToken) return;
    }
    inksReady = true;
    scheduleHint();
    requestFrame();
  }

  function scheduleHint(): void {
    if (hintTimer || interacted || reduced) return;
    hintTimer = window.setTimeout(() => {
      if (!interacted && s === 0 && !turn && curls()) {
        hint = performance.now();
        requestFrame();
      }
    }, 1200);
  }

  function onInkChange(e: Event): void {
    const id = (e as CustomEvent<{ face?: FaceId }>).detail?.face;
    if (id && FACE_IDS.includes(id)) {
      stale.add(id);
      domStale.add(id);
    }
  }

  function onGoto(e: Event): void {
    const id = (e as CustomEvent<{ face?: FaceId }>).detail?.face;
    if (id && FACE_IDS.includes(id)) goToFace(id);
  }

  /* ------------------------------------------------------------ resize */

  function relayout(): void {
    const next = computeLayout();
    // It is the same book at every width. A window that narrows frames the
    // left page of the open spread; one that stays narrow keeps its page.
    const state = plannedState();
    const kept = plannedPage();
    const was = L.mode;
    L = next;
    s = state;
    page = was === "mobile" && stateOfPage(kept) === state ? kept : landingPage(state, 1);
    pageGoal = null;
    pan = null;
    press = null;
    dragInfo = null;
    delete root.dataset.dragging;
    turn = null;
    queue.length = 0;
    quick = false;
    rush = false;
    fade = null;
    textAlpha = 1;
    stage!.style.opacity = "";
    shiftX = restShift();
    shiftV = 0;
    dropL = s > 0 ? 1 : 0;
    dropR = s < MAX_STATE ? 1 : 0;
    inksReady = false;
    applyLayout();
    clearPainterCache();
    announce();
    requestFrame();
    void repaint();
  }

  function onResize(): void {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(relayout, 90);
  }

  function onVisualViewportResize(): void {
    const vv = window.visualViewport;
    if (!vv || Math.abs(vv.scale - 1) >= 0.02) return;
    if (Math.abs(vv.height - L.vh) < 2 && Math.abs(vv.width - L.vw) < 2) return;
    onResize();
  }

  /** The folio never scrolls (see globals.css); where a browser scrolls it all the same, put it back. */
  function onScroll(): void {
    if (root.scrollLeft || root.scrollTop) root.scrollTo(0, 0);
  }

  function onMotionChange(): void {
    reduced = motionMQ.matches;
    hint = null;
    requestFrame();
  }

  function onContextLost(e: Event): void {
    e.preventDefault();
    under = null;
    over = null;
    root.dataset.gl = "0";
    turn = null;
    requestFrame();
  }

  function maybeReveal(): void {
    if (revealed || disposed || !firstFrame || !fontsDone) return;
    revealed = true;
    const boot = (window as unknown as { __kissaBoot?: number }).__kissaBoot ?? performance.now();
    const minDwell = reduced ? 0 : 260;
    const wait = Math.max(0, minDwell - (performance.now() - boot));
    const lift = () => {
      if (disposed) return;
      requestAnimationFrame(() => {
        if (disposed) return;
        root.dataset.ready = "1";
        document.documentElement.classList.add("js-ready");
        // Once it has faded the veil is taken away, and its sweep, which never ends, with it.
        veilTimer = window.setTimeout(() => {
          const veil = root.querySelector<HTMLElement>("[data-veil]");
          if (veil) veil.style.display = "none";
        }, 900);
      });
    };
    if (wait > 16) revealTimer = window.setTimeout(lift, wait);
    else lift();
  }

  /* ------------------------------------------------------------- start */

  if (deskHost) {
    desk = mountDesk(deskHost, {
      goToFace: (face) => goToFace(face as FaceId),
      live: (face) => domCache[face as FaceId]?.live ?? false,
      requestFrame,
      reduced: () => reduced,
      beats: () => !!over && !reduced,
    });
  }
  applyLayout();
  announce();
  requestFrame();
  void repaint();
  void Promise.race([
    document.fonts.ready,
    new Promise<void>((r) => window.setTimeout(r, 900)),
  ]).then(() => {
    fontsDone = true;
    maybeReveal();
  });

  const onDragStart = (e: DragEvent) => e.preventDefault();
  root.addEventListener("dragstart", onDragStart);
  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("pointermove", onPointerMove);
  root.addEventListener("pointerup", onPointerUp);
  root.addEventListener("pointercancel", onPointerCancel);
  root.addEventListener("pointerleave", onPointerLeave);
  root.addEventListener("pointerover", onOver);
  root.addEventListener("click", onClickCapture, true);
  root.addEventListener("click", onClick);
  window.addEventListener("wheel", onWheel, { passive: false, capture: true });
  root.addEventListener("folio:ink", onInkChange);
  root.addEventListener("folio:goto", onGoto);
  root.addEventListener("scroll", onScroll);
  window.addEventListener("keydown", onKey);
  window.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("resize", onVisualViewportResize);
  motionMQ.addEventListener("change", onMotionChange);
  document.addEventListener("visibilitychange", onVisibility);
  underCanvas.addEventListener("webglcontextlost", onContextLost);
  overCanvas.addEventListener("webglcontextlost", onContextLost);

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    clearTimeout(idleTimer);
    clearTimeout(resizeTimer);
    clearTimeout(hintTimer);
    clearTimeout(revealTimer);
    clearTimeout(veilTimer);
    document.removeEventListener("visibilitychange", onVisibility);
    root.removeEventListener("dragstart", onDragStart);
    root.removeEventListener("pointerdown", onPointerDown);
    root.removeEventListener("pointermove", onPointerMove);
    root.removeEventListener("pointerup", onPointerUp);
    root.removeEventListener("pointercancel", onPointerCancel);
    root.removeEventListener("pointerleave", onPointerLeave);
    root.removeEventListener("pointerover", onOver);
    root.removeEventListener("click", onClickCapture, true);
    root.removeEventListener("click", onClick);
    window.removeEventListener("wheel", onWheel, { capture: true });
    cancelAnimationFrame(wheelBeat);
    root.removeEventListener("folio:ink", onInkChange);
    root.removeEventListener("folio:goto", onGoto);
    root.removeEventListener("scroll", onScroll);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("resize", onResize);
    window.visualViewport?.removeEventListener("resize", onVisualViewportResize);
    motionMQ.removeEventListener("change", onMotionChange);
    underCanvas.removeEventListener("webglcontextlost", onContextLost);
    overCanvas.removeEventListener("webglcontextlost", onContextLost);
    desk?.dispose();
    under?.dispose();
    over?.dispose();
  };
}
