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
 */

import {
  autoPose,
  clamp,
  clipRect,
  dragRadius,
  easeOut,
  easeTurn,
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
  PAD_BOOK,
  PAPER,
  SEED,
  SPREAD_BOOK,
  STATE_LABELS,
  mapState,
  openness,
  spreadShift,
  stackWidth,
  stateOfFace,
  type Book,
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
  margin: number;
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
};

type Peek = { leaf: number; dir: 1 | -1; P: Vec; R: number };

type FacePlan = { x: number; clip: string | null; live: boolean };

/**
 * How much of the room's shade each paper is spared (see LIGHT_FS). The card
 * takes almost all of it, like the oak around it; the white sheets keep
 * more of their tone.
 */
const SHADE_EASE: readonly number[] = [0.1, 0.4, 0.44];

const DIAG = { x: -0.6, y: -0.8 };

/** Most leaves a stack shows at its fore-edge. */
const MAX_LAYERS = 6;
/** Largest print of one face, in texture pixels: twelve of them live on the GPU. */
const MAX_INK_PIXELS = 1.7e6;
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
      over = createOver(overCanvas, fiber);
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
  let book: Book = L.mode === "desktop" ? SPREAD_BOOK : PAD_BOOK;
  let s = 0;
  let shiftX = spreadShift(book, s);
  let shiftV = 0;
  let dropL = 0;
  let dropR = 1;
  let turn: Turn | null = null;
  const queue: Array<1 | -1> = [];
  let quick = false;
  // A jump across several leaves (the index, the pen) riffles through them.
  let rush = false;
  // Cross-fade of the print for turns shown without a curl.
  let fade: { to: number; start: number; phase: "out" | "in" } | null = null;
  let textAlpha = 1;
  let inksReady = false;
  let interacted = false;
  let hint: number | null = null;
  let hintTimer = 0;
  let glReady = false;
  let underDirty = true;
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
  const domCache = {} as Record<FaceId, { transform: string; clip: string; visible: boolean; live: boolean }>;
  for (const id of FACE_IDS) {
    domCache[id] = { transform: "", clip: "", visible: true, live: false };
    faces[id].inert = true;
  }

  // One canvas prints every face in turn; the prints themselves live on the GPU.
  const scratch = document.createElement("canvas");
  let desk: Desk | null = null;

  /* ---------------------------------------------------------------- layout */

  function computeLayout(): Layout {
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight;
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
      };
    }
    const margin = vw < 360 ? 14 : 18;
    const W = Math.round((vw - 2 * margin) * dpr) / dpr;
    const u = clamp(W / 340, 0.94, 1.12);
    const H = Math.round(clamp(Math.min(vh - 64, W * 1.8), W * 1.38, W * 1.9) * dpr) / dpr;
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
      top: snap(Math.max(14, (vh - H) / 2)),
      cx: vw / 2,
      margin,
    };
  }

  function applyLayout(): void {
    stage!.style.setProperty("--u", `${L.u}px`);
    stage!.style.setProperty("--pw", `${L.W}px`);
    stage!.style.setProperty("--ph", `${L.H}px`);
    root.dataset.layout = L.mode;
    under?.resize(L.vw, L.vh, L.glDpr);
    over?.resize(L.vw, L.vh, L.glDpr);
    underDirty = true;
    // The cup, the pen and the petals need table to lie on: beside the open
    // spread on a wide screen, nowhere on a narrow one.
    const show = !!under && L.mode === "desktop" && L.vw - (L.cx + L.W) >= DESK_MIN_MARGIN;
    root.dataset.desk = show ? "1" : "0";
    desk?.layout({ vw: L.vw, vh: L.vh, u: L.u, cx: L.cx, top: L.top, W: L.W, H: L.H, show });
  }

  const curls = () => !!over && !reduced && inksReady;

  /* ------------------------------------------------------------- geometry */

  function spineAt(): number {
    if (book.kind === "pad") return L.margin;
    return L.cx + L.W * shiftX;
  }

  function toCanon(clientX: number, clientY: number, dir: 1 | -1, spine: number): Vec {
    return { x: ((clientX - spine) / L.u) * dir, y: (clientY - L.top) / L.u };
  }

  function canTurn(dir: 1 | -1, from = s): boolean {
    return dir > 0 ? from < book.maxState : from > 0;
  }

  function leafFor(dir: 1 | -1, from = s): number {
    return dir > 0 ? from : from - 1;
  }

  /** Which page (if any) is under a client point. */
  function pageAt(x: number, y: number, spine: number): 1 | -1 | 0 {
    if (y < L.top || y > L.top + L.H) return 0;
    if (book.kind === "pad") return x >= L.margin && x <= L.margin + L.W ? 1 : 0;
    if (x >= spine && x <= spine + L.W && s < book.maxState) return 1;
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
    };
  }

  /* --------------------------------------------------------------- peeks */

  function desiredPeek(now: number, spine: number): Peek | null {
    if (!curls() || fade || queue.length) return null;
    const corner = { x: L.Wl, y: L.Hl };
    if (hint !== null) {
      const tau = (now - hint) / 1500;
      if (tau >= 1) {
        hint = null;
      } else if (canTurn(1)) {
        const a = Math.pow(Math.sin(Math.PI * tau), 2);
        return { leaf: leafFor(1), dir: 1, P: { x: corner.x + DIAG.x * 4 * a, y: corner.y + DIAG.y * 4 * a }, R: 8 * a };
      }
    }
    if (hoverBtn !== null) {
      const dir = hoverBtn;
      if (canTurn(dir) && (dir > 0 || book.kind === "spread")) {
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
        if (!canTurn(dir) || (dir < 0 && book.kind === "pad")) continue;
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

  function go(target: number, riffle = false): void {
    interacted = true;
    hint = null;
    if (turn?.kind === "drag") return;
    const goal = clamp(Math.round(target), 0, book.maxState);
    if (!curls()) {
      queue.length = 0;
      if (fade) {
        fade.to = goal;
      } else if (goal !== s || turn) {
        turn = null;
        fade = { to: goal, start: performance.now(), phase: "out" };
      }
      requestFrame();
      return;
    }
    const base = plannedState();
    if (goal === base) return;
    const dir: 1 | -1 = goal > base ? 1 : -1;
    const steps = Math.abs(goal - base);
    quick = quick || steps > 1 || queue.length > 0;
    rush = rush || (riffle && steps > 1);
    for (let i = 0; i < steps; i++) queue.push(dir);
    requestFrame();
  }

  function goToFace(face: FaceId): void {
    go(stateOfFace(book, face), true);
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
    const full = book.kind === "spread" ? 0.92 : 0.72;
    t.dur = rush ? 0.24 : quick ? (book.kind === "spread" ? 0.5 : 0.4) : full;
    t.e0 = 0;
    t.e1 = 1;
    t.radius = L.Wl * (book.kind === "spread" ? 0.145 : 0.14);
    t.commit = true;
    turn = t;
    beginTurn(t.leaf);
  }

  /** A leaf leaves the table: hold the pages still and print them as they are now. */
  function beginTurn(leaf: number): void {
    for (const id of FACE_IDS) setLive(id, false);
    printStale(leaf);
    sound.play("page");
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
    if (done.commit) {
      s = done.to;
      announce();
    }
    if (!queue.length) {
      quick = false;
      rush = false;
    }
    underDirty = true;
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
    const leaves = book.leaves;
    const n = leaves.length;
    const pad = book.kind === "pad";
    const curling = turn && turn.fold ? turn : null;
    // Leaves that rest on each side; a turning leaf belongs to neither.
    const turned = curling ? curling.leaf : s;
    const waiting = curling ? n - curling.leaf - 1 : n - s;
    const leftTop: number | null = !pad && turned >= 1 ? turned - 1 : null;
    const rightTop: number | null = waiting >= 1 ? n - waiting : null;
    // Leaves in each stack, as its fore-edge shows them. A turning leaf
    // leaves its stack as it lifts and joins the other as it lands, so
    // neither edge jumps.
    let layL = turned;
    let layR = waiting;
    if (curling) {
      const leaving = 1 - smoothstep(0, 0.5, curling.t);
      const landing = smoothstep(0.55, 1, curling.t);
      layL += curling.dir > 0 ? landing : leaving;
      layR += curling.dir > 0 ? leaving : landing;
    }
    layL = Math.min(MAX_LAYERS, layL);
    layR = Math.min(MAX_LAYERS, layR);
    if (pad) layL = 0;
    const busy = !!turn && turn.kind !== "peek";
    const plan = new Map<FaceId, FacePlan>();
    const leftX = spine - L.W;
    const rightX = pad ? L.margin : spine;
    if (leftTop !== null) {
      const id = leaves[leftTop].back;
      if (id) plan.set(id, { x: leftX, clip: null, live: !busy });
    }
    if (rightTop !== null) {
      plan.set(leaves[rightTop].front, { x: rightX, clip: null, live: !busy });
    }

    let overScene: OverScene | null = null;
    let underCurl: UnderScene["curl"] = null;
    const progress = curling ? curling.t : 0;
    const from = turn && turn.kind !== "peek" ? turn.from : s;
    const to = turn && turn.kind !== "peek" ? turn.to : s;
    const o = lerp(openness(book, from), openness(book, to), turn && turn.kind !== "peek" ? progress : 0);
    const open = smoothstep(0.55, 1, o);
    const closed = book.kind === "spread" ? smoothstep(0.55, 1, 1 - o) : 0;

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
      } else if (!pad && leaf.back) {
        const flat = polygon(clipRect(L.Wl, L.Hl, f, -1), -1);
        if (flat) plan.set(leaf.back, { x: leftX, clip: flat, live: peeking });
        if (leftTop !== null) {
          const id = leaves[leftTop].back;
          const p = id ? plan.get(id) : undefined;
          const lifted = polygon(clipRect(L.Wl, L.Hl, f, 1), -1);
          if (id && p && lifted) plan.set(id, { ...p, clip: lifted, live: false });
          else if (id) plan.delete(id);
        }
      }
      const paperOf = (id: FaceId | null) => (id ? PAPER[id] : leaf.blank);
      if (!(pad && curling.dir < 0)) {
        underCurl = { side: curling.dir, fold: f, paper: paperOf(upFace), seed: upFace ? SEED[upFace] : 6 };
      }
      const seedOf = (id: FaceId | null, fallback: FaceId) => (id ? SEED[id] : SEED[fallback] + 6);
      // A turned leaf of the pad leaves the view past the left margin. It stays
      // opaque for as long as it lies over the page; it fades only at the very
      // end, when all that is left of it is a sliver in the margin.
      const alpha = pad ? (curling.dir > 0 ? 1 - smoothstep(0.965, 1, progress) : smoothstep(0, 0.035, progress)) : 1;
      overScene = {
        spine,
        top: L.top,
        Wl: L.Wl,
        Hl: L.Hl,
        fold: f,
        dir: curling.dir,
        a: { paper: paperOf(upFace), seed: seedOf(upFace, leaf.front), ink: upFace, spare: SHADE_EASE[paperOf(upFace)] },
        b: {
          paper: paperOf(downFace),
          seed: seedOf(downFace, leaf.front),
          ink: downFace,
          spare: SHADE_EASE[paperOf(downFace)],
        },
        open,
        alpha,
        shadow: (peeking ? 0.36 : 0.3) * alpha,
        skirt: 1 / L.u,
        bleed: leaf.bleed,
      };
    }

    const side = (top: number | null, which: "front" | "back", layers: number): SideInfo => {
      // The last leaf of a stack has only the table under it.
      if (top === null) return { present: false, paper: 0, seed: 0, layers };
      const leaf = leaves[top];
      const id = which === "front" ? leaf.front : leaf.back;
      return { present: true, paper: id ? PAPER[id] : leaf.blank, seed: id ? SEED[id] : 0, layers };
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
        setLive(id, false);
        continue;
      }
      const transform = `translate(${p.x.toFixed(3)}px, ${L.top.toFixed(3)}px)`;
      if (c.transform !== transform) {
        el.style.transform = transform;
        c.transform = transform;
      }
      const clip = p.clip ?? "";
      if (c.clip !== clip) {
        el.style.clipPath = clip;
        c.clip = clip;
      }
      setLive(id, p.live);
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active.closest("[inert]")) {
      stage!.focus({ preventScroll: true });
    }
  }

  /** A face that cannot be touched is at rest: the drawings on it pause with it. */
  function setLive(id: FaceId, on: boolean): void {
    const c = domCache[id];
    if (c.live === on) return;
    c.live = on;
    faces[id].inert = !on;
    faces[id].dispatchEvent(new CustomEvent("folio:live", { detail: { on } }));
  }

  function announce(): void {
    live!.textContent = STATE_LABELS[book.kind][s] ?? "";
    root.dataset.state = String(s);
  }

  /* --------------------------------------------------------------- frame */

  function requestFrame(): void {
    if (disposed) return;
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = 0;
    }
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame(now: number): void {
    raf = 0;
    if (disposed) return;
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
          shiftX = spreadShift(book, s);
          shiftV = 0;
          dropL = book.kind === "spread" && s > 0 ? 1 : 0;
          dropR = book.kind === "pad" || s < book.maxState ? 1 : 0;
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

    // Folio slides so that what is visible stays centred.
    let target = spreadShift(book, s);
    if (turn && turn.kind !== "peek") {
      target = lerp(spreadShift(book, turn.from), spreadShift(book, turn.to), smoothstep(0.05, 0.95, turn.t));
    }
    [shiftX, shiftV] = spring(shiftX, shiftV, target, 8.5, dt);
    if (Math.abs(shiftX - target) < 1e-4 && Math.abs(shiftV) < 1e-3) {
      shiftX = target;
      shiftV = 0;
    } else {
      active = true;
    }

    // Static drop shadows fade with the stacks they belong to.
    const leftNow = book.kind === "spread" && (turn && turn.fold ? turn.leaf >= 1 || turn.dir < 0 : s > 0);
    const rightNow = book.kind === "pad" || (turn && turn.fold ? turn.leaf + 1 < book.leaves.length || turn.dir > 0 : s < book.maxState);
    const dl = clamp(dropL + (leftNow ? 1 : -1) * dt * 6, 0, 1);
    const dr = clamp(dropR + (rightNow ? 1 : -1) * dt * 6, 0, 1);
    if (dl !== dropL || dr !== dropR) active = true;
    dropL = dl;
    dropR = dr;

    spine = spineAt();
    if (!active) spine = Math.round(spine * L.dpr) / L.dpr;
    const scene = buildScene(spine);
    applyDom(scene.plan);
    // The slip is tucked under the right-hand stack, while there is one.
    desk?.book(
      scene.under.right.present ? spine + (L.Wl + stackWidth(scene.under.right.layers)) * L.u : null,
      !!turn && turn.kind !== "peek",
    );

    const fr: Frame = {
      view: [underCanvas!.width, underCanvas!.height],
      dpr: underCanvas!.width / Math.max(1, L.vw),
      time: now / 1000,
      drift: reduced ? 0 : 1,
      unit: L.u,
    };
    if (under && !under.lost()) {
      if (active || underDirty) {
        under.draw(fr, scene.under);
        underDirty = false;
        if (!glReady) {
          glReady = true;
          root.dataset.gl = "1";
        }
      }
    }
    if (over && !over.lost()) {
      over.draw({ ...fr, view: [overCanvas!.width, overCanvas!.height] }, scene.over, lightScene(spine, scene.under));
    }

    if (active) {
      requestFrame();
    } else if (over && !reduced) {
      // The light keeps drifting, slowly, while nothing else moves.
      idleTimer = window.setTimeout(() => {
        idleTimer = 0;
        requestFrame();
      }, 66);
    }
  }

  /** Where the light layer finds the paper, and the cup that stands on the table. */
  function lightScene(spine: number, scene: UnderScene): LightScene {
    const cup = desk?.cup() ?? { x: 0, y: 0, amount: 0 };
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
    if (e.button !== 0 || fade) return;
    if (turn && turn.kind !== "peek") return;
    const spine = spineAt();
    const side = pageAt(e.clientX, e.clientY, spine);
    if (!side) return;
    const touch = e.pointerType !== "mouse" || book.kind === "pad";
    const zone = touch || inZone(e.clientX, e.clientY, side, spine);
    if (!zone) return;
    press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, side, touch, target: e.target as Element, zone };
  }

  function startDrag(e: PointerEvent): void {
    if (!press) return;
    const spine = spineAt();
    let dir: 1 | -1 = press.side;
    if (book.kind === "pad") dir = e.clientX < press.x0 ? 1 : -1;
    if (!canTurn(dir) || !curls()) {
      // Without curls a swipe still turns the page, just as a fade.
      if (!curls() && canTurn(dir) && press.touch) go(s + dir);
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
    if (book.kind === "pad") G = { x: L.Wl, y: L.Hl };
    const keep = turn && turn.kind === "peek" && turn.dir === dir && turn.leaf === leafFor(dir);
    const t = keep && turn ? turn : newTurn("drag", dir, G);
    t.kind = "drag";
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
    root.dataset.dragging = "1";
    window.getSelection()?.removeAllRanges();
    try {
      root.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already released */
    }
    suppressClick = true;
    press = null;
    moveDrag(e);
  }

  function moveDrag(e: PointerEvent): void {
    if (!dragInfo || !turn || turn.kind !== "drag") return;
    const spine = spineAt();
    if (book.kind === "pad") {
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

  function onPointerMove(e: PointerEvent): void {
    if (e.pointerType === "mouse") {
      hoverPt = held(e.target) ? null : { x: e.clientX, y: e.clientY };
      const spine = spineAt();
      const side = pageAt(e.clientX, e.clientY, spine);
      const grab = side && !dragInfo && inZone(e.clientX, e.clientY, side, spine) && curls();
      root.dataset.grab = grab ? "1" : "";
      requestFrame();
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
    if (dragInfo && e.pointerId === dragInfo.id) {
      const samples = dragInfo.samples;
      let v = 0;
      if (samples.length >= 2) {
        const a = samples[0];
        const b = samples[samples.length - 1];
        if (b.t - a.t > 8) v = ((b.p - a.p) / (b.t - a.t)) * 1000;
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
      if (p.touch) {
        const x = e.clientX;
        const left = book.kind === "pad" ? L.margin : p.side > 0 ? spine : spine - L.W;
        const rel = (x - left) / L.W;
        if (book.kind === "pad") {
          if (rel > 0.74) go(s + 1);
          else if (rel < 0.26) go(s - 1);
        } else if (p.side > 0 ? rel > 0.7 : rel < 0.3) {
          go(s + p.side);
        }
      } else if (p.zone) {
        go(s + p.side);
      }
    }
  }

  function onPointerCancel(e: PointerEvent): void {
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
    if (action === "next") go(plannedState() + 1);
    else if (action === "prev") go(plannedState() - 1);
    else if (action === "start") go(0);
    else if (action === "end") go(book.maxState);
  }

  function onOver(e: PointerEvent): void {
    if (e.pointerType !== "mouse") return;
    const el = (e.target as Element | null)?.closest<HTMLElement>("[data-go]");
    const action = el?.dataset.go;
    hoverBtn = action === "next" ? 1 : action === "prev" ? -1 : null;
  }

  let wheelAcc = 0;
  let wheelLast = 0;
  let wheelLocked = false;
  function onWheel(e: WheelEvent): void {
    if (e.ctrlKey) return;
    e.preventDefault();
    const now = performance.now();
    if (now - wheelLast > 240) {
      wheelAcc = 0;
      wheelLocked = false;
    }
    wheelLast = now;
    if (wheelLocked || dragInfo) return;
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * k;
    wheelAcc += d;
    if (Math.abs(wheelAcc) > 34) {
      wheelLocked = true;
      go(plannedState() + (wheelAcc > 0 ? 1 : -1));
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
        go(plannedState() + 1);
        break;
      case "ArrowLeft":
      case "PageUp":
        e.preventDefault();
        go(plannedState() - 1);
        break;
      case " ":
        if (onControl) return;
        e.preventDefault();
        go(plannedState() + (e.shiftKey ? -1 : 1));
        break;
      case "Home":
        e.preventDefault();
        go(0);
        break;
      case "End":
        e.preventDefault();
        go(book.maxState);
        break;
    }
  }

  /* -------------------------------------------------------------- inks */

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
  }

  /**
   * Bring the two faces of a leaf up to date before it lifts. A face goes
   * stale when a drawing on it moves or the reader changes it; it is printed
   * here, once, and not on every frame it changes.
   */
  function printStale(leaf: number): void {
    if (!inksReady) return;
    const l = book.leaves[leaf];
    if (!l) return;
    if (stale.has(l.front)) printFace(l.front);
    if (l.back && stale.has(l.back)) printFace(l.back);
  }

  let paintToken = 0;
  async function repaint(): Promise<void> {
    if (!over) return;
    const token = ++paintToken;
    await document.fonts.ready;
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    if (disposed || token !== paintToken) return;
    for (const id of FACE_IDS) printFace(id);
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
    if (id && FACE_IDS.includes(id)) stale.add(id);
  }

  function onGoto(e: Event): void {
    const id = (e as CustomEvent<{ face?: FaceId }>).detail?.face;
    if (id && FACE_IDS.includes(id)) goToFace(id);
  }

  /* ------------------------------------------------------------ resize */

  function relayout(): void {
    const next = computeLayout();
    const nextBook = next.mode === "desktop" ? SPREAD_BOOK : PAD_BOOK;
    const planned = plannedState();
    L = next;
    if (nextBook !== book) {
      s = mapState(book, nextBook, planned);
      book = nextBook;
    } else {
      s = planned;
    }
    turn = null;
    queue.length = 0;
    quick = false;
    rush = false;
    fade = null;
    textAlpha = 1;
    stage!.style.opacity = "";
    shiftX = spreadShift(book, s);
    shiftV = 0;
    dropL = book.kind === "spread" && s > 0 ? 1 : 0;
    dropR = book.kind === "pad" || s < book.maxState ? 1 : 0;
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

  function onMotionChange(): void {
    reduced = motionMQ.matches;
    hint = null;
    underDirty = true;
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

  /* ------------------------------------------------------------- start */

  if (deskHost) {
    desk = mountDesk(deskHost, { goToFace: (face) => goToFace(face as FaceId), requestFrame, reduced: () => reduced });
  }
  applyLayout();
  announce();
  requestFrame();
  void repaint();

  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("pointermove", onPointerMove);
  root.addEventListener("pointerup", onPointerUp);
  root.addEventListener("pointercancel", onPointerCancel);
  root.addEventListener("pointerleave", onPointerLeave);
  root.addEventListener("pointerover", onOver);
  root.addEventListener("click", onClickCapture, true);
  root.addEventListener("click", onClick);
  root.addEventListener("wheel", onWheel, { passive: false });
  root.addEventListener("folio:ink", onInkChange);
  root.addEventListener("folio:goto", onGoto);
  window.addEventListener("keydown", onKey);
  window.addEventListener("resize", onResize);
  motionMQ.addEventListener("change", onMotionChange);
  underCanvas.addEventListener("webglcontextlost", onContextLost);
  overCanvas.addEventListener("webglcontextlost", onContextLost);

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    clearTimeout(idleTimer);
    clearTimeout(resizeTimer);
    clearTimeout(hintTimer);
    root.removeEventListener("pointerdown", onPointerDown);
    root.removeEventListener("pointermove", onPointerMove);
    root.removeEventListener("pointerup", onPointerUp);
    root.removeEventListener("pointercancel", onPointerCancel);
    root.removeEventListener("pointerleave", onPointerLeave);
    root.removeEventListener("pointerover", onOver);
    root.removeEventListener("click", onClickCapture, true);
    root.removeEventListener("click", onClick);
    root.removeEventListener("wheel", onWheel);
    root.removeEventListener("folio:ink", onInkChange);
    root.removeEventListener("folio:goto", onGoto);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("resize", onResize);
    motionMQ.removeEventListener("change", onMotionChange);
    underCanvas.removeEventListener("webglcontextlost", onContextLost);
    overCanvas.removeEventListener("webglcontextlost", onContextLost);
    desk?.dispose();
    under?.dispose();
    over?.dispose();
  };
}
