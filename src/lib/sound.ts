/**
 * Acoustic foley. Enabled by default; to honor browser autoplay policy without
 * console warnings, the AudioContext and the seven small CC0 recordings in
 * public/sounds/ (~37 KB total) unlock silently on the reader's first gesture.
 *
 * - Page turns, receipt slides (`page-1.mp3`), fountain-pen writing (`nib.mp3`),
 *   matte stoneware cup (`cup.mp3`), vintage film shutter (`shutter.mp3`),
 *   mechanical typewriter key (`key.mp3`), wooden stamp (`stamp.mp3`), and
 *   brass pen settle (`pen.mp3`) use real CC0 studio recordings routed through
 *   the shared warm wooden-room IR, with procedural modal/paper synthesis as an
 *   instant fallback while decoding or offline.
 * - Micro-voices (`drip`, `petal`, `pop`) remain lightweight procedural models
 *   through the same velvet analog master chain (-5.5 dB @ 3.1 kHz, 165 ms IR).
 */

export type SoundName =
  | "page"
  | "riffle"
  | "cup"
  | "drip"
  | "pen"
  | "petal"
  | "vellumOpen"
  | "vellumClose"
  | "tag"
  | "stamp"
  | "mark"
  | "key"
  | "lid"
  | "slipOut"
  | "slipIn"
  | "shutter"
  | "pop"
  | "gameHit"
  | "gameArmor"
  | "gameCharge"
  | "gameWash"
  | "gameSwoosh"
  | "gameWarn"
  | "gameShockwave"
  | "gameHurt"
  | "gameReward"
  | "gameBossClear";

type Listener = (on: boolean) => void;
type Mode = readonly [freq: number, amp: number, decay: number, phase?: number];
type Click = { dur: number; amp: number; alpha: number };
type Paper = {
  at?: number;
  dur: number;
  attack?: number;
  hold?: number;
  gain: number;
  hp?: number;
  from: number;
  to?: number;
  q?: number;
};

const PAGE_URL = "/sounds/page-1.mp3?v=5";
const NIB_URL = "/sounds/nib.mp3";
type FoleyKey =
  | "cup"
  | "shutter"
  | "key"
  | "stamp"
  | "mark"
  | "lid"
  | "vellumOpen"
  | "vellumClose"
  | "tag"
  | "slipOut"
  | "slipIn"
  | "pen"
  | "petal"
  | "pop"
  | "drip"
  | "gameHit"
  | "gameArmor"
  | "gameCharge"
  | "gameWash"
  | "gameSwoosh"
  | "gameWarn"
  | "gameShockwave"
  | "gameHurt"
  | "gameReward"
  | "gameBossClear";
const FOLEY_URLS: Readonly<Record<FoleyKey, string>> = {
  cup: "/sounds/cup.mp3?v=2",
  shutter: "/sounds/shutter.mp3",
  key: "/sounds/key.mp3?v=2",
  stamp: "/sounds/stamp.mp3?v=4",
  mark: "/sounds/mark.mp3?v=1",
  lid: "/sounds/lid.mp3?v=1",
  vellumOpen: "/sounds/vellum-open.mp3?v=1",
  vellumClose: "/sounds/vellum-close.mp3?v=1",
  tag: "/sounds/tag.mp3?v=1",
  slipOut: "/sounds/slip-out.mp3?v=1",
  slipIn: "/sounds/slip-in.mp3?v=1",
  pen: "/sounds/pen.mp3?v=2",
  petal: "/sounds/petal.mp3?v=2",
  pop: "/sounds/pop.mp3?v=2",
  drip: "/sounds/drip.mp3?v=2",
  gameHit: "/sounds/game-hit.mp3?v=1",
  gameArmor: "/sounds/game-armor.mp3?v=1",
  gameCharge: "/sounds/game-charge.mp3?v=1",
  gameWash: "/sounds/game-wash.mp3?v=1",
  gameSwoosh: "/sounds/game-swoosh.mp3?v=1",
  gameWarn: "/sounds/game-warn.mp3?v=1",
  gameShockwave: "/sounds/game-shockwave.mp3?v=1",
  gameHurt: "/sounds/game-hurt.mp3?v=1",
  gameReward: "/sounds/game-reward.mp3?v=1",
  gameBossClear: "/sounds/game-boss-clear.mp3?v=1",
};

let ctx: AudioContext | null = null;
let bus: AudioNode | null = null;
let foleyBus: AudioNode | null = null;
let paperBuffer: AudioBuffer | null = null;
let nibBuffer: AudioBuffer | null = null;
let realNibBuffer: AudioBuffer | null = null;
let realPageBuffer: AudioBuffer | null = null;
const realFoley: Partial<Record<FoleyKey, AudioBuffer>> = {};
let cachedSampleRate = 0;
let ctxGen = 0;
let loadedGen = -1;
let lastVariant = -1;
let lastPageAt = -1e9;
let riffleStep = 0;
let modalCache: Record<string, AudioBuffer> | null = null;
let enabled = true;
const listeners = new Set<Listener>();
const lastPlayed = new Map<SoundName, number>();
let pendingPlay: { name: SoundName; at: number } | null = null;
const rawSamples = new Map<string, Promise<ArrayBuffer | null>>();

const IS_IOS =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const REBUILD_COOLDOWN_MS = 800;

function prefetchRaw(url: string): Promise<ArrayBuffer | null> {
  let p = rawSamples.get(url);
  if (!p) {
    p = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
    rawSamples.set(url, p);
  }
  return p;
}

/**
 * A sound asked for while the context is not yet running is kept this long
 * and played when it starts. A phone opens its audio session only some
 * hundreds of milliseconds after the tap that asked for it; a sound older
 * than this would come too late to belong to what the reader did.
 */
const PENDING_MS = 500;

// Strictly opt-in on-device diagnostic HUD (?debug=audio); zero DOM or overhead otherwise.
const DEBUG_AUDIO =
  typeof window !== "undefined" && new URLSearchParams(window.location.search).get("debug") === "audio";
const dbgLines: string[] = [];
const dbgBoot = typeof performance !== "undefined" ? performance.now() : 0;
let dbgBox: HTMLDivElement | null = null;
let dbgHead: HTMLDivElement | null = null;
let dbgBody: HTMLPreElement | null = null;

function dbgSnapshot(): string {
  const st = ctx ? (ctx.state as string) : "null";
  const ct = ctx ? ctx.currentTime.toFixed(3) : "-";
  const sr = ctx ? ctx.sampleRate : 0;
  const as =
    typeof navigator !== "undefined"
      ? ((navigator as unknown as { audioSession?: { type?: string } }).audioSession?.type ?? "none")
      : "none";
  const uaAct =
    typeof navigator !== "undefined"
      ? String((navigator as { userActivation?: { isActive?: boolean } }).userActivation?.isActive)
      : "n/a";
  return `st=${st} ct=${ct} sr=${sr} arm=${armed ? 1 : 0} en=${enabled ? 1 : 0} res=${resuming ? 1 : 0} as=${as} act=${uaAct}`;
}

function dbgRender(): void {
  if (!DEBUG_AUDIO || !dbgHead || !dbgBody) return;
  dbgHead.textContent = dbgSnapshot();
  dbgBody.textContent = dbgLines.slice(-14).join("\n");
}

function dbg(tag: string, extra = ""): void {
  if (!DEBUG_AUDIO) return;
  const dt = ((performance.now() - dbgBoot) / 1000).toFixed(2);
  const st = ctx ? (ctx.state as string) : "null";
  const ct = ctx ? ctx.currentTime.toFixed(3) : "-";
  dbgLines.push(`+${dt}s ${tag}${extra ? " " + extra : ""} [${st} ct=${ct} arm=${armed ? 1 : 0} rb=${needsRebuild ? 1 : 0}]`);
  if (dbgLines.length > 80) dbgLines.shift();
  dbgRender();
}

function mountDebugHud(): void {
  if (!DEBUG_AUDIO || dbgBox || typeof document === "undefined") return;
  const host = document.body ?? document.documentElement;
  if (!host) {
    window.addEventListener("DOMContentLoaded", mountDebugHud, { once: true });
    return;
  }
  const box = document.createElement("div");
  box.id = "kissa-audio-dbg";
  Object.assign(box.style, {
    position: "fixed",
    top: "6px",
    left: "6px",
    right: "6px",
    maxWidth: "420px",
    zIndex: "999999",
    background: "rgba(250, 246, 238, 0.94)",
    color: "#1f1b17",
    border: "1px solid rgba(31,27,23,0.28)",
    borderRadius: "6px",
    padding: "6px 8px",
    font: "10px/1.35 ui-monospace, Menlo, monospace",
    boxShadow: "0 4px 14px rgba(0,0,0,0.14)",
    userSelect: "text",
    WebkitUserSelect: "text",
  });
  const bar = document.createElement("div");
  Object.assign(bar.style, { display: "flex", gap: "6px", alignItems: "center", marginBottom: "4px" });
  const head = document.createElement("div");
  head.style.flex = "1";
  head.style.fontWeight = "700";
  head.style.wordBreak = "break-all";
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.textContent = "Copy";
  Object.assign(copyBtn.style, {
    font: "inherit",
    padding: "2px 6px",
    border: "1px solid rgba(31,27,23,0.35)",
    borderRadius: "4px",
    background: "#fff",
    color: "#1f1b17",
  });
  copyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const standalone =
      (navigator as unknown as { standalone?: boolean }).standalone ??
      window.matchMedia("(display-mode: standalone)").matches;
    const payload = [
      `UA: ${navigator.userAgent}`,
      `standalone=${standalone} hidden=${document.hidden} vis=${document.visibilityState}`,
      `NOW: ${dbgSnapshot()}`,
      ...dbgLines,
    ].join("\n");
    const done = () => {
      copyBtn.textContent = "Copied!";
      setTimeout(() => {
        copyBtn.textContent = "Copy";
      }, 1200);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(payload).then(done, () => {
        window.prompt("Copy audio debug log:", payload);
      });
    } else {
      window.prompt("Copy audio debug log:", payload);
    }
  });
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.textContent = "×";
  Object.assign(closeBtn.style, {
    font: "inherit",
    padding: "2px 6px",
    border: "1px solid rgba(31,27,23,0.25)",
    borderRadius: "4px",
    background: "transparent",
    color: "#1f1b17",
  });
  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    box.remove();
  });
  bar.append(head, copyBtn, closeBtn);
  const body = document.createElement("pre");
  Object.assign(body.style, {
    margin: "0",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
    maxHeight: "180px",
    overflow: "auto",
    opacity: "0.88",
  });
  box.append(bar, body);
  host.appendChild(box);
  dbgBox = box;
  dbgHead = head;
  dbgBody = body;
  dbgRender();
  window.setInterval(dbgRender, 250);
}

function flushPending(ac: AudioContext): void {
  if (!pendingPlay || !enabled || ac !== ctx || ac.state !== "running") return;
  const { name, at } = pendingPlay;
  pendingPlay = null;
  if (performance.now() - at > PENDING_MS) {
    dbg("flush:stale", name);
    return;
  }
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -1e9) < GAP[name]) return;
  lastPlayed.set(name, now);
  dbg("flush:play", name);
  VOICES[name](ac, 0.96 + Math.random() * 0.08);
}

/*
 * Web Audio is unlocked silently on a real user gesture while sound is
 * enabled, so the very first tap, drag or keypress is heard. No context is
 * made before that gesture: a page that only loads logs no autoplay warning.
 *
 * On iOS Safari, backgrounding interrupts the AudioContext and calling resume()
 * inside visibilitychange throws "InvalidStateError: Failed to start the audio
 * device" and leaves the context in a zombie "running" state with a frozen
 * currentTime. Instead of calling resume() in visibilitychange or closing in
 * the background, we mark needsRebuild and cleanly close + recreate the
 * AudioContext inside the first foreground gesture (reusing the already-decoded
 * AudioBuffers kept in memory), then verify currentTime actually advances.
 */
const GESTURES = ["pointerdown", "pointerup", "touchend", "click", "keydown", "touchstart"] as const;
let armed = false;
let silence: AudioBuffer | null = null;
// A call to resume() made outside a gesture that has not been answered yet: one at a time is enough.
let resuming: Promise<void> | null = null;
let needsRebuild = false;
let lastBuildAt = -1e9;
let lastAudioTime = 0;
let lastWallTime = 0;
let healthTimer = 0;

function cancelHealthCheck(): void {
  if (healthTimer) {
    clearTimeout(healthTimer);
    healthTimer = 0;
  }
}

function isBrokenState(ac: AudioContext): boolean {
  const st = ac.state as string;
  return st === "closed" || st === "interrupted";
}

function arm(): void {
  if (armed || typeof window === "undefined") return;
  armed = true;
  for (const ev of GESTURES) window.addEventListener(ev, onGesture, { capture: true, passive: true });
}

function disarm(): void {
  if (!armed) return;
  armed = false;
  for (const ev of GESTURES) window.removeEventListener(ev, onGesture, true);
}

/**
 * Tear down a broken or post-background AudioContext in the foreground while
 * preserving all context-agnostic decoded AudioBuffers in RAM so the fresh
 * context plays studio samples immediately with zero network wait.
 */
function teardown(): void {
  closeNib();
  cancelHealthCheck();
  const old = ctx;
  ctx = null;
  bus = null;
  foleyBus = null;
  silence = null;
  resuming = null;
  lastWallTime = 0;
  lastAudioTime = 0;
  ctxGen++;
  if (old && old.state !== "closed") {
    try {
      void old.close().catch(() => {});
    } catch {
      /* already closing */
    }
  }
}

/** Verify 350ms after reaching "running" that the hardware clock (currentTime) actually ticks. */
function scheduleHealthCheck(ac: AudioContext): void {
  cancelHealthCheck();
  if (typeof window === "undefined" || ac !== ctx || ac.state !== "running") return;
  const t0 = ac.currentTime;
  healthTimer = window.setTimeout(() => {
    healthTimer = 0;
    if (document.hidden || !enabled || ac !== ctx) return;
    if (ac.state !== "running" || ac.currentTime <= t0 + 0.005) {
      needsRebuild = true;
      arm();
      dbg("health:frozen", `t0=${t0.toFixed(3)}`);
    } else {
      dbg("health:ok", `dt=${(ac.currentTime - t0).toFixed(3)}`);
    }
  }, 350);
}

/** The context runs: the gesture listeners have done their work, and a sound that waited for it plays. */
function settle(ac: AudioContext): void {
  if (ac !== ctx || ac.state !== "running" || needsRebuild) return;
  lastWallTime = 0;
  disarm();
  scheduleHealthCheck(ac);
  flushPending(ac);
}

/**
 * Inside a gesture: ask the context to run, and start one silent sample
 * straight into its output. That sample is what makes iOS open the audio
 * session; resume() alone is not always enough there.
 */
function unlock(ac: AudioContext): Promise<void> {
  try {
    silence ??= ac.createBuffer(1, 1, ac.sampleRate);
    const src = ac.createBufferSource();
    src.buffer = silence;
    src.connect(ac.destination);
    src.start(0);
  } catch {
    /* a context that is closing takes no source */
  }
  return ac.resume().then(
    () => {
      if (ac !== ctx) return;
      dbg("unlock:ok");
      settle(ac);
    },
    (err) => {
      if (ac !== ctx) return;
      dbg("unlock:err", String(err));
      needsRebuild = true;
      if (enabled) arm();
    },
  );
}

function onGesture(e?: Event): void {
  if (DEBUG_AUDIO && dbgBox && e?.target instanceof Node && dbgBox.contains(e.target)) return;
  if (!enabled) return;
  const now = performance.now();
  if (
    ctx &&
    (needsRebuild || isBrokenState(ctx)) &&
    (ctx.state === "closed" || now - lastBuildAt > REBUILD_COOLDOWN_MS)
  ) {
    needsRebuild = false;
    dbg(`gest:${e?.type ?? "?"}`, "REBUILD");
    teardown();
  }
  const hadCtx = !!ctx;
  const ac = ensure();
  if (!ac) return;
  dbg(`gest:${e?.type ?? "?"}`, hadCtx ? "" : "NEW");
  if (ac.state === "running") settle(ac);
  else void unlock(ac);
}

function onHide(): void {
  closeNib();
  pendingPlay = null;
  lastWallTime = 0;
  cancelHealthCheck();
  if (!ctx) return;
  if (enabled) arm();
  if (IS_IOS) {
    // Do not call close() or resume() during iOS backgrounding: defer clean
    // teardown + rebuild until the reader's first touch back in the foreground.
    needsRebuild = true;
  } else if (ctx.state === "running") {
    try {
      void ctx.suspend().catch(() => {});
    } catch {
      /* closing */
    }
  }
}

function onShow(): void {
  if (document.hidden || !enabled) return;
  if (!ctx) {
    arm();
    return;
  }
  if (IS_IOS || needsRebuild || isBrokenState(ctx)) {
    // On iOS, never call ac.resume() inside visibilitychange (causes InvalidStateError
    // and wedges currentTime); keep gesture listeners armed for clean foreground rebuild.
    if (IS_IOS && (ctx.state !== "running" || needsRebuild)) needsRebuild = true;
    arm();
    return;
  }
  if (ctx.state !== "running") {
    arm();
    const ac = ctx;
    void ac.resume().then(
      () => {
        if (ac !== ctx) return;
        dbg("vis:resume:ok");
        settle(ac);
      },
      (err) => {
        dbg("vis:resume:err", String(err));
      },
    );
  }
}

if (typeof window !== "undefined") {
  // Prefetch the small CC0 recordings as raw bytes (no AudioContext yet)
  // so the very first gesture decodes them immediately with zero network wait.
  for (const url of [PAGE_URL, NIB_URL, ...Object.values(FOLEY_URLS)]) void prefetchRaw(url);
  arm();
  if (DEBUG_AUDIO) {
    mountDebugHud();
    dbg("init", `vis=${document.visibilityState} ios=${IS_IOS ? 1 : 0}`);
    window.addEventListener("pagehide", (e) => dbg("pagehide", `persisted=${e.persisted}`));
    window.addEventListener("pageshow", (e) => dbg("pageshow", `persisted=${e.persisted}`));
    window.addEventListener("blur", () => dbg("blur"));
    window.addEventListener("focus", () => dbg("focus"));
  }
  document.addEventListener("visibilitychange", () => {
    dbg(`vis:${document.visibilityState}`);
    if (document.hidden) onHide();
    else onShow();
  });
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  window.addEventListener("blur", () => {
    closeNib();
  });
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Warm, heavily damped wooden cafe-room impulse response (~165 ms). */
function buildRoomIR(ac: AudioContext): AudioBuffer {
  const sr = ac.sampleRate;
  const len = Math.floor(sr * 0.165);
  const buf = ac.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rand = makeRng(4099);
  const taps: ReadonlyArray<readonly [number, number]> = [
    [0.0052, 0.24],
    [0.0114, -0.19],
    [0.0188, 0.15],
    [0.0275, -0.11],
    [0.038, 0.08],
    [0.051, -0.055],
    [0.066, 0.038],
    [0.084, -0.022],
  ];
  for (const [sec, amp] of taps) {
    const idx = Math.floor(sec * sr);
    if (idx + 2 < len) {
      d[idx] += amp * 0.4;
      d[idx + 1] += amp * 0.4;
      d[idx + 2] += amp * 0.2;
    }
  }
  let lp1 = 0;
  let lp2 = 0;
  for (let i = Math.floor(0.012 * sr); i < len; i++) {
    const t = i / sr;
    lp1 = lp1 * 0.84 + (rand() * 2 - 1) * 0.16;
    lp2 = lp2 * 0.84 + lp1 * 0.16;
    d[i] += lp2 * Math.exp(-t * 22) * 0.07;
  }
  return buf;
}

/** Two seconds of plush, low-passed 120gsm cotton-paper fiber texture (fallback & vellum). */
function buildPaperBuffer(ac: AudioContext): AudioBuffer {
  const sr = ac.sampleRate;
  const len = sr * 2;
  const buf = ac.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rand = makeRng(1337);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let lp = 0;
  let mod = 0.8;
  let modTgt = 0.8;
  let modCnt = 0;
  for (let i = 0; i < len; i++) {
    if (modCnt <= 0) {
      modCnt = Math.floor((0.008 + rand() * 0.022) * sr);
      modTgt = 0.58 + rand() * 0.52;
    }
    modCnt--;
    mod += (modTgt - mod) * 0.005;
    const w = rand() * 2 - 1;
    b0 = 0.996 * b0 + w * 0.099;
    b1 = 0.955 * b1 + w * 0.296;
    b2 = 0.58 * b2 + w * 0.82;
    const pink = (b0 + b1 + b2 + w * 0.08) * 0.25;
    lp = lp * 0.55 + pink * 0.45;
    d[i] = lp * mod;
  }
  return buf;
}

/** Procedural fallback nib friction loop until public/sounds/nib.mp3 finishes decoding. */
function buildNibBuffer(ac: AudioContext): AudioBuffer {
  const sr = ac.sampleRate;
  const len = sr * 2;
  const buf = ac.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rand = makeRng(9001);
  let b0 = 0;
  let b1 = 0;
  let lp = 0;
  let tex = 0.75;
  let texTgt = 0.75;
  let texCnt = 0;
  let fine = 0.8;
  let fineTgt = 0.8;
  let fineCnt = 0;
  for (let i = 0; i < len; i++) {
    if (texCnt <= 0) {
      texCnt = Math.floor((0.014 + rand() * 0.024) * sr);
      texTgt = 0.6 + rand() * 0.48;
    }
    texCnt--;
    tex += (texTgt - tex) * 0.004;
    if (fineCnt <= 0) {
      fineCnt = Math.floor((0.0025 + rand() * 0.0045) * sr);
      fineTgt = 0.56 + rand() * 0.58;
    }
    fineCnt--;
    fine += (fineTgt - fine) * 0.02;
    const w = rand() * 2 - 1;
    b0 = 0.96 * b0 + w * 0.24;
    b1 = 0.72 * b1 + w * 0.45;
    const satin = b1 - b0 * 0.75;
    lp = lp * 0.52 + satin * 0.48;
    d[i] = lp * tex * fine * 0.85;
  }
  const fade = Math.floor(0.05 * sr);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    d[i] = d[i] * k + d[len - fade + i] * (1 - k);
  }
  return buf;
}

/** Pre-synthesize a soft-attack physical modal impulse (half-cosine onset, zero click stab). */
function buildModal(ac: AudioContext, durSec: number, modes: readonly Mode[], click?: Click, attackSec = 0.0022): AudioBuffer {
  const sr = ac.sampleRate;
  const len = Math.ceil(sr * durSec);
  const buf = ac.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rand = makeRng(777);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let s = 0;
    const att = t < attackSec ? 0.5 - 0.5 * Math.cos((Math.PI * t) / attackSec) : 1;
    for (const [freq, amp, decay, phase = 0] of modes) {
      s += Math.sin(2 * Math.PI * freq * t + phase) * amp * att * Math.exp(-t / decay);
    }
    if (click && t < click.dur) {
      const w = rand() * 2 - 1;
      lp = lp * (1 - click.alpha) + w * click.alpha;
      const env = Math.sin(Math.PI * (t / click.dur)) * Math.exp(-t / (click.dur * 0.5));
      s += lp * click.amp * env;
    }
    d[i] = s;
  }
  return buf;
}

/** Tiny hot coffee droplet landing on cotton paper: hushed rising liquid plip. */
function buildDrip(ac: AudioContext): AudioBuffer {
  const sr = ac.sampleRate;
  const dur = 0.048;
  const len = Math.ceil(sr * dur);
  const buf = ac.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const k = t / dur;
    const f = 520 + 560 * Math.pow(k, 0.72);
    phase += (2 * Math.PI * f) / sr;
    const att = t < 0.0028 ? 0.5 - 0.5 * Math.cos((Math.PI * t) / 0.0028) : 1;
    d[i] = Math.sin(phase) * att * Math.exp(-t / 0.011) * 0.34;
  }
  return buf;
}

/** Lazy-load any not-yet-decoded studio foley samples onto `ac` from the RAM prefetch cache. */
function loadRealSamples(ac: AudioContext): void {
  if (loadedGen === ctxGen) return;
  loadedGen = ctxGen;
  const gen = ctxGen;
  const load = async (url: string): Promise<AudioBuffer | null> => {
    try {
      const raw = await prefetchRaw(url);
      if (!raw || gen !== ctxGen) return null;
      return await ac.decodeAudioData(raw.slice(0));
    } catch {
      return null;
    }
  };
  if (!realPageBuffer) {
    void load(PAGE_URL).then((buf) => {
      if (buf && gen === ctxGen) realPageBuffer = buf;
    });
  }
  if (!realNibBuffer) {
    void load(NIB_URL).then((buf) => {
      if (buf && gen === ctxGen) {
        realNibBuffer = buf;
        // If a fallback nib loop wasn't active, next stroke automatically picks up the real recording.
        if (!nib) return;
        closeNib();
      }
    });
  }
  for (const [k, url] of Object.entries(FOLEY_URLS) as Array<[FoleyKey, string]>) {
    if (realFoley[k]) continue;
    void load(url).then((buf) => {
      if (buf && gen === ctxGen) realFoley[k] = buf;
    });
  }
}

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  lastBuildAt = performance.now();
  const ac = ctx;
  // Running, it needs no gesture; suspended or interrupted (a phone does
  // both when the tab leaves the screen), it needs the next one.
  ac.addEventListener("statechange", () => {
    if (ac !== ctx) return;
    dbg(`state:${ac.state as string}`);
    if (ac.state === "running") {
      settle(ac);
    } else if (isBrokenState(ac)) {
      lastWallTime = 0;
      needsRebuild = true;
      if (enabled) arm();
    } else {
      lastWallTime = 0;
      if (enabled) arm();
    }
  });

  const conv = ctx.createConvolver();
  conv.buffer = buildRoomIR(ctx);

  // 1. Velvet master bus for modal voices: presence dip -> warmth -> 4.6 kHz roll-off -> room.
  const dip = ctx.createBiquadFilter();
  dip.type = "peaking";
  dip.frequency.value = 3100;
  dip.Q.value = 0.85;
  dip.gain.value = -5.5;

  const warm = ctx.createBiquadFilter();
  warm.type = "lowshelf";
  warm.frequency.value = 320;
  warm.gain.value = 2;

  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 4600;
  lp.Q.value = 0.45;

  const dry = ctx.createGain();
  dry.gain.value = 0.8;
  const wet = ctx.createGain();
  wet.gain.value = 0.28;

  const master = ctx.createGain();
  master.gain.value = 0.62;

  dip.connect(warm).connect(lp);
  lp.connect(dry).connect(master);
  lp.connect(conv).connect(wet).connect(master);
  master.connect(ctx.destination);
  bus = dip;

  // 2. Warm foley bus for real CC0 microphone recordings (silky 5.2 kHz roll-off + shared wooden room glue).
  const foleyLp = ctx.createBiquadFilter();
  foleyLp.type = "lowpass";
  foleyLp.frequency.value = 5200;
  foleyLp.Q.value = 0.5;
  const foleyDry = ctx.createGain();
  foleyDry.gain.value = 0.88;
  const foleyWet = ctx.createGain();
  foleyWet.gain.value = 0.16;
  foleyLp.connect(foleyDry).connect(master);
  foleyLp.connect(conv).connect(foleyWet).connect(master);
  foleyBus = foleyLp;

  // Reuse cached AudioBuffers across foreground rebuilds when sample rate matches;
  // re-synthesize / re-decode from RAM only on initial build or hardware sample-rate change.
  if (cachedSampleRate !== ctx.sampleRate || !paperBuffer || !nibBuffer || !modalCache) {
    if (cachedSampleRate !== 0 && cachedSampleRate !== ctx.sampleRate) {
      realPageBuffer = null;
      realNibBuffer = null;
      for (const k of Object.keys(realFoley) as FoleyKey[]) delete realFoley[k];
    }
    cachedSampleRate = ctx.sampleRate;
    paperBuffer = buildPaperBuffer(ctx);
    nibBuffer = buildNibBuffer(ctx);

    modalCache = {
      pagePat: buildModal(ctx, 0.08, [[145, 0.22, 0.018, 0], [265, 0.09, 0.01, 0.5]], { dur: 0.009, amp: 0.1, alpha: 0.18 }, 0.004),
      // Heavy matte hand-thrown ceramic coffee mug filled with hot coffee on woven linen.
      cup: buildModal(
        ctx,
        0.18,
        [
          [685, 0.42, 0.034, 0],
          [1585, 0.16, 0.013, 0.8],
          [255, 0.24, 0.019, 0.3],
        ],
        { dur: 0.0045, amp: 0.18, alpha: 0.28 },
        0.0032,
      ),
      // Heavy solid brushed brass pen resting onto thick oiled oak (two-point settle).
      penA: buildModal(
        ctx,
        0.09,
        [
          [255, 0.42, 0.016, 0],
          [475, 0.24, 0.01, 0.5],
          [1240, 0.1, 0.006, 1.1],
        ],
        { dur: 0.003, amp: 0.24, alpha: 0.35 },
        0.002,
      ),
      penB: buildModal(
        ctx,
        0.07,
        [
          [310, 0.24, 0.012, 0.2],
          [590, 0.14, 0.008, 0.8],
          [1480, 0.06, 0.005, 0.1],
        ],
        { dur: 0.0025, amp: 0.16, alpha: 0.35 },
        0.002,
      ),
      // Small wooden hanko rubber stamp cushioned on thick cotton sheets.
      stamp: buildModal(
        ctx,
        0.09,
        [
          [155, 0.42, 0.016, 0],
          [295, 0.26, 0.011, 0.4],
          [620, 0.13, 0.007, 1],
        ],
        { dur: 0.006, amp: 0.22, alpha: 0.24 },
        0.003,
      ),
      // Plush, hushed vintage mechanical typewriter key thock.
      key: buildModal(
        ctx,
        0.06,
        [
          [380, 0.34, 0.012, 0],
          [920, 0.16, 0.007, 0.5],
          [1680, 0.06, 0.004, 1.1],
        ],
        { dur: 0.0032, amp: 0.28, alpha: 0.36 },
        0.0018,
      ),
      // Damped brass cloth-curtain Leica M shutter.
      shutterOpen: buildModal(
        ctx,
        0.05,
        [
          [780, 0.28, 0.008, 0],
          [1620, 0.16, 0.005, 0.5],
          [2650, 0.05, 0.003, 1.1],
        ],
        { dur: 0.0026, amp: 0.28, alpha: 0.42 },
        0.0016,
      ),
      shutterClose: buildModal(
        ctx,
        0.06,
        [
          [540, 0.3, 0.01, 0.2],
          [1220, 0.14, 0.006, 0.9],
        ],
        { dur: 0.003, amp: 0.22, alpha: 0.36 },
        0.002,
      ),
      // Ultra-soft minimal warm woodblock breath for HF & Steam.
      pop: buildModal(ctx, 0.06, [[510, 0.32, 0.012, 0], [890, 0.11, 0.006, 0.7]], { dur: 0.0028, amp: 0.12, alpha: 0.3 }, 0.0025),
      // Soft hot coffee droplet landing on cotton paper.
      drip: buildDrip(ctx),
    };
  }

  loadRealSamples(ctx);
  return ctx;
}

function playPaper(ac: AudioContext, p: Paper): void {
  if (!paperBuffer || !bus) return;
  const t0 = ac.currentTime + (p.at ?? 0);
  const src = ac.createBufferSource();
  src.buffer = paperBuffer;
  const hp = ac.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = p.hp ?? 520;
  hp.Q.value = 0.5;
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = p.q ?? 0.55;
  bp.frequency.setValueAtTime(p.from, t0);
  if (p.to) bp.frequency.exponentialRampToValueAtTime(p.to, t0 + p.dur);
  const g = ac.createGain();
  const att = p.attack ?? 0.035;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(p.gain, t0 + att);
  if (p.hold) g.gain.linearRampToValueAtTime(p.gain * 0.85, t0 + p.hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + p.dur);
  src.connect(hp).connect(bp).connect(g).connect(bus);
  src.start(t0, Math.random() * 1.4, p.dur + 0.06);
}

function playModal(ac: AudioContext, key: string, gain: number, rate: number, at = 0): void {
  const buf = modalCache?.[key];
  if (!buf || !bus) return;
  const t0 = ac.currentTime + at;
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(g).connect(bus);
  src.start(t0);
}

function playSample(
  ac: AudioContext,
  buf: AudioBuffer,
  gain: number,
  rate: number,
  offset = 0,
  dur?: number,
  fadeIn = 0.004,
  tiltDb = 0,
): void {
  if (!foleyBus) return;
  const t0 = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = ac.createGain();
  let head: AudioNode = src;
  if (Math.abs(tiltDb) > 0.05) {
    const shelf = ac.createBiquadFilter();
    shelf.type = "highshelf";
    shelf.frequency.value = 2200;
    shelf.gain.value = tiltDb;
    src.connect(shelf);
    head = shelf;
  }
  if (dur !== undefined) {
    const playDur = dur / rate;
    const fi = Math.min(fadeIn, playDur * 0.35);
    const fo = Math.min(0.05, playDur * 0.35);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + fi);
    g.gain.setValueAtTime(gain, t0 + Math.max(fi, playDur - fo));
    g.gain.linearRampToValueAtTime(0.0001, t0 + playDur);
    head.connect(g).connect(foleyBus);
    src.start(t0, offset, dur);
  } else {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + fadeIn);
    head.connect(g).connect(foleyBus);
    src.start(t0, offset);
  }
}

/** Subtle per-turn organic variations of the single light booklet recording. */
const PAGE_VARIANTS: ReadonlyArray<readonly [rate: number, tiltDb: number, gain: number, offset: number]> = [
  [1.0, 0.0, 0.3, 0.0],
  [1.045, 1.8, 0.28, 0.008],
  [0.955, -1.6, 0.31, 0.0],
  [1.025, 1.0, 0.29, 0.005],
  [0.975, -0.8, 0.3, 0.003],
];

/** Minimum time between two plays of the same sound, ms: no voice can stutter. */
const GAP: Record<SoundName, number> = {
  pen: 240,
  cup: 180,
  drip: 110,
  petal: 180,
  vellumOpen: 140,
  vellumClose: 140,
  tag: 140,
  shutter: 140,
  stamp: 90,
  mark: 55,
  slipOut: 220,
  slipIn: 220,
  page: 80,
  riffle: 80,
  key: 30,
  lid: 120,
  pop: 50,
  gameHit: 40,
  gameArmor: 45,
  gameCharge: 120,
  gameWash: 200,
  gameSwoosh: 110,
  gameWarn: 140,
  gameShockwave: 180,
  gameHurt: 160,
  gameReward: 140,
  gameBossClear: 260,
};

const VOICES: Record<SoundName, (ac: AudioContext, v: number) => void> = {
  // Real CC0 recorded light cotton-paper turn (single cohesive recording with
  // subtle organic pitch/air-tilt micro-variation per turn).
  page(ac, v) {
    if (realPageBuffer) {
      const now = performance.now();
      const rapid = now - lastPageAt < 420;
      lastPageAt = now;
      if (rapid) {
        riffleStep++;
        playSample(ac, realPageBuffer, 0.25, 1.02 + Math.min(riffleStep, 6) * 0.012);
        return;
      }
      riffleStep = 0;
      let idx = Math.floor(Math.random() * PAGE_VARIANTS.length);
      if (idx === lastVariant) idx = (idx + 1 + Math.floor(Math.random() * (PAGE_VARIANTS.length - 1))) % PAGE_VARIANTS.length;
      lastVariant = idx;
      const [baseRate, tiltDb, gain, offset] = PAGE_VARIANTS[idx];
      const jitter = (v - 1) * 0.25;
      playSample(ac, realPageBuffer, gain, baseRate + jitter, offset, undefined, 0.004, tiltDb);
      return;
    }
    // Instant procedural fallback while the small mp3 decodes.
    playPaper(ac, { at: 0, dur: 0.11, attack: 0.032, gain: 0.12, hp: 900, from: 1750 * v, to: 2100 * v, q: 0.65 });
    playPaper(ac, { at: 0.06, dur: 0.3, attack: 0.095, hold: 0.17, gain: 0.3, hp: 460, from: 1180 * v, to: 760 * v, q: 0.5 });
    playPaper(ac, { at: 0.29, dur: 0.16, attack: 0.032, gain: 0.17, hp: 380, from: 860 * v, to: 520 * v, q: 0.5 });
    playModal(ac, "pagePat", 0.08, v, 0.32);
  },
  // Multi-leaf cascade (Start over / Index jump): smooth rhythmic riffle on the
  // same light page-1 take with a gentle pitch rise across consecutive leaves.
  riffle(ac, v) {
    if (realPageBuffer) {
      const now = performance.now();
      riffleStep = now - lastPageAt < 450 ? riffleStep + 1 : 0;
      lastPageAt = now;
      playSample(ac, realPageBuffer, 0.25, 1.02 + Math.min(riffleStep, 6) * 0.012);
      return;
    }
    VOICES.page(ac, v);
  },
  // Thick matte hand-thrown ceramic coffee cup on woven linen coaster (Lumina SFX sculpted).
  cup(ac, v) {
    if (realFoley.cup) {
      playSample(ac, realFoley.cup, 0.34, 0.96 + (v - 0.96) * 0.9, 0, undefined, 0.002, -0.4 + (v - 1) * 10);
      return;
    }
    playModal(ac, "cup", 0.24, v);
  },
  // Warm coffee droplet splashing and soaking quietly into heavy cotton paper.
  drip(ac, v) {
    if (realFoley.drip) {
      playSample(ac, realFoley.drip, 0.24, v * (0.94 + Math.random() * 0.14), 0, undefined, 0.002, -0.6);
      return;
    }
    playModal(ac, "drip", 0.22, v * (0.94 + Math.random() * 0.14));
    playPaper(ac, { at: 0.006, dur: 0.055, attack: 0.01, gain: 0.075, hp: 900, from: 1450 * v, to: 920 * v, q: 0.65 });
  },
  // Heavy solid brushed brass & walnut pen laid onto oiled oak (warm two-point settle).
  pen(ac, v) {
    if (realFoley.pen) {
      playSample(ac, realFoley.pen, 0.32, v, 0, undefined, 0.002, -0.2 + (v - 1) * 10);
      return;
    }
    playModal(ac, "penA", 0.25, v, 0);
    playModal(ac, "penB", 0.11, v * 1.01, 0.038 + (v - 1) * 0.02);
  },
  // Whisper-soft translucent tracing paper / vellum flutter (Page 01 pressed flower).
  petal(ac, v) {
    if (realFoley.petal) {
      playSample(ac, realFoley.petal, 0.24, v, 0, undefined, 0.004, 0.5 + (v - 1) * 12);
      return;
    }
    playPaper(ac, { at: 0, dur: 0.095, attack: 0.028, gain: 0.13, hp: 1100, from: 2050 * v, to: 1550 * v, q: 0.7 });
    playPaper(ac, { at: 0.07, dur: 0.11, attack: 0.032, gain: 0.09, hp: 1300, from: 2350 * v, to: 1650 * v, q: 0.7 });
    playPaper(ac, { at: 0.145, dur: 0.105, attack: 0.03, gain: 0.055, hp: 1400, from: 2150 * v, to: 1500 * v, q: 0.65 });
  },
  // Delicate translucent linen/vellum proof lift (Page 07 open).
  vellumOpen(ac, v) {
    if (realFoley.vellumOpen) {
      playSample(ac, realFoley.vellumOpen, 0.34, v, 0, undefined, 0.002, 0.2 + (v - 1) * 8);
      return;
    }
    VOICES.petal(ac, v);
  },
  // Delicate translucent linen/vellum proof laydown (Page 07 close).
  vellumClose(ac, v) {
    if (realFoley.vellumClose) {
      playSample(ac, realFoley.vellumClose, 0.34, v, 0, undefined, 0.002, -0.2 + (v - 1) * 8);
      return;
    }
    VOICES.petal(ac, v * 0.96);
  },
  // Clean suede-cardstock hanging gear tag flip (Page 08).
  tag(ac, v) {
    if (realFoley.tag) {
      playSample(ac, realFoley.tag, 0.34, v, 0, undefined, 0.002, 0.1 + (v - 1) * 8);
      return;
    }
    VOICES.petal(ac, v);
  },
  // Single clean, rounded, muffled wooden-handle rubber postmark press (Page 10).
  stamp(ac, v) {
    if (realFoley.stamp) {
      playSample(ac, realFoley.stamp, 0.32, v, 0, undefined, 0.002, -0.4 + (v - 1) * 6);
      return;
    }
    playModal(ac, "stamp", 0.26, v);
    playPaper(ac, { at: 0.058, dur: 0.06, attack: 0.012, gain: 0.13, hp: 850, from: 1550 * v, to: 1150 * v, q: 0.75 });
  },
  // Light, crisp dry ink-dot dab for GitHub commit grid & neural-net teaching (Pages 04 & 05).
  mark(ac, v) {
    if (realFoley.mark) {
      playSample(ac, realFoley.mark, 0.28, 0.97 + (v - 0.96) * 1.2, 0, undefined, 0.002, 0.2 + (v - 1) * 12);
      return;
    }
    playModal(ac, "pop", 0.22, v * 1.15);
  },
  // Plush, hushed gasket-mount mechanical keystroke (Page 02 ticker, Page 05 verdict).
  key(ac, v) {
    if (realFoley.key) {
      playSample(ac, realFoley.key, 0.26, 0.96 + (v - 0.96) * 1.2, 0, undefined, 0.002, -0.4 + (v - 1) * 14);
      return;
    }
    playModal(ac, "key", 0.22, v);
  },
  // Magnetic matte case lid detent for AirPods Pro sound toggle.
  lid(ac, v) {
    if (realFoley.lid) {
      playSample(ac, realFoley.lid, 0.3, v, 0, undefined, 0.002, 0.3);
      return;
    }
    playModal(ac, "key", 0.22, v);
  },
  // Smooth satin thermal receipt sliding horizontally out from under the book.
  slipOut(ac, v) {
    if (realFoley.slipOut) {
      playSample(ac, realFoley.slipOut, 0.34, v, 0, undefined, 0.002, 0.2 + (v - 1) * 8);
      return;
    }
    playPaper(ac, { at: 0, dur: 0.26, attack: 0.055, hold: 0.14, gain: 0.24, hp: 850, from: 1750 * v, to: 1320 * v, q: 0.6 });
  },
  // Smooth satin thermal receipt sliding horizontally back under the book.
  slipIn(ac, v) {
    if (realFoley.slipIn) {
      playSample(ac, realFoley.slipIn, 0.34, v, 0, undefined, 0.002, -0.2 + (v - 1) * 8);
      return;
    }
    playPaper(ac, { at: 0, dur: 0.22, attack: 0.045, hold: 0.1, gain: 0.2, hp: 760, from: 1450 * v, to: 1050 * v, q: 0.6 });
  },
  // Damped precision cloth-curtain film shutter.
  shutter(ac, v) {
    if (realFoley.shutter) {
      playSample(ac, realFoley.shutter, 0.25, v, 0, undefined, 0.002, 0.4 + (v - 1) * 10);
      return;
    }
    playModal(ac, "shutterOpen", 0.24, v, 0);
    playModal(ac, "shutterClose", 0.21, v, 0.048);
    playPaper(ac, { at: 0.09, dur: 0.095, attack: 0.02, gain: 0.08, hp: 1200, from: 2100 * v, to: 1650 * v, q: 1 });
  },
  // Ultra-soft warm felt micro-tick for Page 05 HF forward-pass.
  pop(ac, v) {
    if (realFoley.pop) {
      playSample(ac, realFoley.pop, 0.24, 0.96 + (v - 0.96) * 1.1, 0, undefined, 0.002, -0.4);
      return;
    }
    playModal(ac, "pop", 0.16, v);
  },
  // ---- Page 06 ink-dot pocket arcade voices (Lumina SFX sculpted) ----
  gameHit(ac, v) {
    if (realFoley.gameHit) {
      playSample(ac, realFoley.gameHit, 0.19, 0.97 + (v - 0.96) * 1.1, 0, undefined, 0.001, -0.2);
      return;
    }
    playModal(ac, "pop", 0.16, v);
  },
  gameArmor(ac, v) {
    if (realFoley.gameArmor) {
      playSample(ac, realFoley.gameArmor, 0.18, 0.97 + (v - 0.96) * 1.1, 0, undefined, 0.001, -0.2);
      return;
    }
    playModal(ac, "key", 0.16, v * 1.1);
  },
  gameCharge(ac, v) {
    if (realFoley.gameCharge) {
      playSample(ac, realFoley.gameCharge, 0.22, 0.99 + (v - 1) * 0.4, 0, undefined, 0.002, 0);
      return;
    }
    playModal(ac, "pop", 0.18, v * 1.18);
  },
  gameWash(ac, v) {
    if (realFoley.gameWash) {
      playSample(ac, realFoley.gameWash, 0.22, v, 0, undefined, 0.002, -0.2);
      return;
    }
    VOICES.petal(ac, v);
  },
  gameSwoosh(ac, v) {
    if (realFoley.gameSwoosh) {
      playSample(ac, realFoley.gameSwoosh, 0.2, 0.96 + (v - 0.96) * 1.1, 0, undefined, 0.002, -0.2);
      return;
    }
    VOICES.petal(ac, v * 1.06);
  },
  gameWarn(ac, v) {
    if (realFoley.gameWarn) {
      playSample(ac, realFoley.gameWarn, 0.2, 0.99 + (v - 1) * 0.35, 0, undefined, 0.002, -0.2);
      return;
    }
    playModal(ac, "key", 0.18, v * 0.92);
  },
  gameShockwave(ac, v) {
    if (realFoley.gameShockwave) {
      playSample(ac, realFoley.gameShockwave, 0.25, v, 0, undefined, 0.002, -0.4);
      return;
    }
    playModal(ac, "stamp", 0.24, v * 0.88);
  },
  gameHurt(ac, v) {
    if (realFoley.gameHurt) {
      playSample(ac, realFoley.gameHurt, 0.24, v, 0, undefined, 0.002, -0.4);
      return;
    }
    playModal(ac, "stamp", 0.24, v);
  },
  gameReward(ac, v) {
    if (realFoley.gameReward) {
      playSample(ac, realFoley.gameReward, 0.22, 0.99 + (v - 1) * 0.3, 0, undefined, 0.002, 0);
      return;
    }
    playModal(ac, "pop", 0.18, v * 1.24);
  },
  gameBossClear(ac, v) {
    if (realFoley.gameBossClear) {
      playSample(ac, realFoley.gameBossClear, 0.24, 1.0, 0, undefined, 0.002, 0);
      return;
    }
    VOICES.petal(ac, v);
  },
};

/*
 * Fountain pen nib on heavy cotton paper: loops the real CC0 pen-writing
 * recording (nib.mp3) once decoded, modulated smoothly by hand speed.
 */
const REAL_STROKE_GAIN = 0.28;
const FALLBACK_STROKE_GAIN = 0.22;
const STROKE_IDLE = 50;

let nib: { src: AudioBufferSourceNode; lp: BiquadFilterNode; body: GainNode; real: boolean } | null = null;
let nibIdle = 0;
let nibClose = 0;

function closeNib(): void {
  clearTimeout(nibIdle);
  clearTimeout(nibClose);
  nibIdle = 0;
  nibClose = 0;
  if (!nib) return;
  try {
    nib.src.stop();
  } catch {
    /* never started */
  }
  nib.src.disconnect();
  nib.body.disconnect();
  nib = null;
}

function quietNib(): void {
  clearTimeout(nibIdle);
  nibIdle = 0;
  if (!nib || !ctx) return;
  const t = ctx.currentTime;
  nib.body.gain.cancelScheduledValues(t);
  nib.body.gain.setTargetAtTime(0, t, 0.022);
  clearTimeout(nibClose);
  nibClose = window.setTimeout(closeNib, 1500);
}

export const sound = {
  get on(): boolean {
    return enabled;
  },
  set(on: boolean): void {
    let ready: Promise<void> | null = null;
    if (on) {
      if (ctx && (needsRebuild || isBrokenState(ctx) || ctx.state !== "running")) {
        needsRebuild = false;
        teardown();
      }
      const ac = ensure();
      if (!ac) return;
      if (ac.state !== "running") arm();
      ready = unlock(ac);
    } else {
      closeNib();
      pendingPlay = null;
      cancelHealthCheck();
      disarm();
    }
    enabled = on;
    dbg(`set:${on ? "on" : "off"}`);
    for (const fn of listeners) fn(enabled);
    void ready?.then(() => sound.play("lid"));
  },
  toggle(): void {
    sound.set(!enabled);
  },
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  play(name: SoundName): void {
    if (!enabled) return;
    // No context is made outside a gesture (see onGesture): before the first one, nothing sounds.
    if (!ctx && typeof navigator !== "undefined" && (navigator as { userActivation?: { isActive?: boolean } }).userActivation?.isActive) ensure();
    if (!ctx) {
      dbg(`play:${name}`, "NOCTX");
      return;
    }
    if (ctx.state !== "running") {
      // The context exists, so a gesture has asked for it; keep the sound queued
      // and ensure gesture listeners stay armed. Only try resume() directly on
      // a normal "suspended" context (not an interrupted / pending-rebuild one,
      // which throws InvalidStateError on iOS outside a fresh foreground rebuild).
      dbg(`play:${name}`, `QUEUED(${ctx.state as string})`);
      pendingPlay = { name, at: performance.now() };
      arm();
      if (!resuming && !needsRebuild && !isBrokenState(ctx)) {
        const ac = ctx;
        const p = Promise.race([
          ac.resume().then(
            () => {
              if (ac !== ctx) return;
              dbg("play:resume:ok");
              settle(ac);
            },
            (err) => {
              if (ac !== ctx) return;
              dbg("play:resume:err", String(err));
              needsRebuild = true;
              arm();
            },
          ),
          new Promise<void>((r) => window.setTimeout(r, 600)),
        ]).finally(() => {
          if (resuming === p) resuming = null;
        });
        resuming = p;
      }
      return;
    }
    const now = performance.now();
    // Non-swallowing passive frozen-clock detector: if currentTime stays stuck across >600ms
    // of foreground playback, flag needsRebuild + arm so the next touch recovers cleanly.
    if (lastWallTime > 0 && now - lastWallTime > 600 && !document.hidden && ctx.currentTime <= lastAudioTime + 0.001) {
      dbg("play:frozen", `ct=${ctx.currentTime.toFixed(3)}`);
      needsRebuild = true;
      arm();
    }
    lastAudioTime = ctx.currentTime;
    lastWallTime = now;

    if (now - (lastPlayed.get(name) ?? -1e9) < GAP[name]) return;
    lastPlayed.set(name, now);
    dbg(`play:${name}`, "OK");
    VOICES[name](ctx, 0.96 + Math.random() * 0.08);
  },
  /** The nib is moving on the paper. speed: logical page units per millisecond. */
  stroke(speed: number): void {
    if (!enabled || !ctx || !bus || !foleyBus || !nibBuffer) return;
    if (ctx.state !== "running") {
      arm();
      return;
    }
    const t = ctx.currentTime;
    if (!nib) {
      const useReal = !!realNibBuffer;
      const src = ctx.createBufferSource();
      src.buffer = useReal ? realNibBuffer : nibBuffer;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = useReal ? 4800 : 2850;
      lp.Q.value = 0.6;
      const body = ctx.createGain();
      body.gain.value = 0;
      if (useReal) {
        src.connect(lp).connect(body).connect(foleyBus);
      } else {
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 1150;
        hp.Q.value = 0.6;
        const mid = ctx.createBiquadFilter();
        mid.type = "peaking";
        mid.frequency.value = 1750;
        mid.Q.value = 0.9;
        mid.gain.value = 3.5;
        src.connect(hp).connect(mid).connect(lp).connect(body).connect(bus);
      }
      const startMax = Math.max(0, (src.buffer?.duration ?? 1) - 0.2);
      src.start(t, Math.random() * startMax);
      nib = { src, lp, body, real: useReal };
    }
    clearTimeout(nibClose);
    nibClose = 0;
    const k = Math.min(1, Math.max(0, speed / 1.1));
    const maxGain = nib.real ? REAL_STROKE_GAIN : FALLBACK_STROKE_GAIN;
    nib.body.gain.setTargetAtTime(maxGain * Math.pow(k, 0.72), t, 0.022);
    nib.src.playbackRate.setTargetAtTime(0.86 + 0.28 * k, t, 0.03);
    nib.lp.frequency.setTargetAtTime(nib.real ? 3600 + 2000 * k : 2350 + 1050 * k, t, 0.03);
    clearTimeout(nibIdle);
    nibIdle = window.setTimeout(quietNib, STROKE_IDLE);
  },
  /** The nib has left the paper. */
  strokeEnd(): void {
    quietNib();
  },
};
