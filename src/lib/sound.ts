/**
 * Optional acoustic foley: quiet, physical-modeling sounds synthesized in
 * memory (zero audio files). Off until the reader turns it on from page 01;
 * the AudioContext and buffers are only allocated on that click.
 *
 * Every voice shares a short warm wooden-room early-reflection convolver so
 * paper, stoneware, brass and wood sit together on the same sunlit table.
 * Rigid contacts use damped inharmonic modal impulses (no pitch-bending
 * cartoon oscillators); paper and nib strokes use textured cotton buffers.
 */

export type SoundName = "page" | "cup" | "pen" | "petal" | "stamp" | "key" | "slip" | "shutter" | "pop";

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
  type?: BiquadFilterType;
};

let ctx: AudioContext | null = null;
let bus: AudioNode | null = null;
let paperBuffer: AudioBuffer | null = null;
let nibBuffer: AudioBuffer | null = null;
let modalCache: Record<string, AudioBuffer> | null = null;
let enabled = false;
const listeners = new Set<Listener>();
const lastPlayed = new Map<SoundName, number>();

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Short warm wooden-table / cafe-room impulse response (~130 ms). */
function buildRoomIR(ac: AudioContext): AudioBuffer {
  const sr = ac.sampleRate;
  const len = Math.floor(sr * 0.13);
  const buf = ac.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rand = makeRng(4099);
  const taps: ReadonlyArray<readonly [number, number]> = [
    [0.0038, 0.28],
    [0.0086, -0.21],
    [0.0142, 0.17],
    [0.0208, -0.13],
    [0.0285, 0.09],
    [0.0375, -0.06],
    [0.048, 0.045],
    [0.06, -0.025],
  ];
  for (const [sec, amp] of taps) {
    const idx = Math.floor(sec * sr);
    if (idx < len) d[idx] += amp;
  }
  let lp = 0;
  for (let i = Math.floor(0.011 * sr); i < len; i++) {
    const t = i / sr;
    lp = lp * 0.76 + (rand() * 2 - 1) * 0.24;
    d[i] += lp * Math.exp(-t * 30) * 0.05;
  }
  return buf;
}

/** Two seconds of velvety pink-tilted cotton-paper texture with subtle fiber modulation. */
function buildPaperBuffer(ac: AudioContext): AudioBuffer {
  const sr = ac.sampleRate;
  const len = sr * 2;
  const buf = ac.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rand = makeRng(1337);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let mod = 0.75;
  let modTgt = 0.75;
  let modCnt = 0;
  let crinkle = 0;
  let nextCrinkle = Math.floor(0.02 * sr);
  for (let i = 0; i < len; i++) {
    if (modCnt <= 0) {
      modCnt = Math.floor((0.005 + rand() * 0.016) * sr);
      modTgt = 0.5 + rand() * 0.65;
    }
    modCnt--;
    mod += (modTgt - mod) * 0.008;
    if (nextCrinkle <= 0) {
      nextCrinkle = Math.floor((0.014 + rand() * 0.036) * sr);
      crinkle = 0.22 + rand() * 0.42;
    }
    nextCrinkle--;
    crinkle *= 0.962;
    const w = rand() * 2 - 1;
    b0 = 0.996 * b0 + w * 0.099;
    b1 = 0.955 * b1 + w * 0.296;
    b2 = 0.56 * b2 + w * 0.95;
    const pink = (b0 + b1 + b2 + w * 0.14) * 0.26;
    d[i] = pink * (mod + crinkle * 0.6);
  }
  return buf;
}

/**
 * Two seconds of seamless cotton-tooth nib friction: non-tonal high-emphasized
 * micro-textured noise with two organic grain rates (medium weave + fine tooth)
 * so drawing sounds like a fine nib on Midori cotton, never ocean surf or clicks.
 */
function buildNibBuffer(ac: AudioContext): AudioBuffer {
  const sr = ac.sampleRate;
  const len = sr * 2;
  const buf = ac.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rand = makeRng(9001);
  let p1 = 0;
  let p2 = 0;
  let tex = 0.7;
  let texTgt = 0.7;
  let texCnt = 0;
  let fine = 0.8;
  let fineTgt = 0.8;
  let fineCnt = 0;
  for (let i = 0; i < len; i++) {
    if (texCnt <= 0) {
      texCnt = Math.floor((0.01 + rand() * 0.018) * sr);
      texTgt = 0.55 + rand() * 0.55;
    }
    texCnt--;
    tex += (texTgt - tex) * 0.006;
    if (fineCnt <= 0) {
      fineCnt = Math.floor((0.0018 + rand() * 0.003) * sr);
      fineTgt = 0.48 + rand() * 0.72;
    }
    fineCnt--;
    fine += (fineTgt - fine) * 0.035;
    const w = rand() * 2 - 1;
    const crisp = (w - 1.35 * p1 + 0.45 * p2) * 0.45;
    p2 = p1;
    p1 = w;
    d[i] = crisp * tex * fine;
  }
  const fade = Math.floor(0.04 * sr);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    d[i] = d[i] * k + d[len - fade + i] * (1 - k);
  }
  return buf;
}

/** Pre-synthesize a physical damped modal impulse + dry contact transient. */
function buildModal(ac: AudioContext, durSec: number, modes: readonly Mode[], click?: Click): AudioBuffer {
  const sr = ac.sampleRate;
  const len = Math.ceil(sr * durSec);
  const buf = ac.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rand = makeRng(777);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let s = 0;
    for (const [freq, amp, decay, phase = 0] of modes) {
      const att = Math.min(1, t / 0.0006);
      s += Math.sin(2 * Math.PI * freq * t + phase) * amp * att * Math.exp(-t / decay);
    }
    if (click && t < click.dur) {
      const w = rand() * 2 - 1;
      lp = lp * (1 - click.alpha) + w * click.alpha;
      const env = Math.sin(Math.PI * (t / click.dur)) * Math.exp(-t / (click.dur * 0.45));
      s += lp * click.amp * env;
    }
    d[i] = s;
  }
  return buf;
}

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();

  // Warm upper roll-off + dry/wet early wooden-room reflections.
  const soften = ctx.createBiquadFilter();
  soften.type = "lowpass";
  soften.frequency.value = 7600;
  soften.Q.value = 0.5;

  const dry = ctx.createGain();
  dry.gain.value = 0.85;
  const wet = ctx.createGain();
  wet.gain.value = 0.23;
  const conv = ctx.createConvolver();
  conv.buffer = buildRoomIR(ctx);

  const master = ctx.createGain();
  master.gain.value = 0.85;

  soften.connect(dry).connect(master);
  soften.connect(conv).connect(wet).connect(master);
  master.connect(ctx.destination);
  bus = soften;

  paperBuffer = buildPaperBuffer(ctx);
  nibBuffer = buildNibBuffer(ctx);

  // Pre-bake physical modal impulses once (fast, zero per-click allocation).
  modalCache = {
    pagePat: buildModal(ctx, 0.07, [[160, 0.2, 0.015, 0], [310, 0.1, 0.009, 0.5]], { dur: 0.007, amp: 0.12, alpha: 0.22 }),
    // Handmade matte stoneware coffee mug filled with hot coffee on a linen coaster (inharmonic 1 : 2.38 : 3.65).
    cup: buildModal(
      ctx,
      0.16,
      [
        [1015, 0.38, 0.028, 0],
        [2415, 0.18, 0.011, 0.8],
        [3705, 0.06, 0.005, 1.5],
        [290, 0.22, 0.016, 0.3],
      ],
      { dur: 0.0028, amp: 0.3, alpha: 0.55 },
    ),
    // Solid brass pen settling on matte oak (two-point settle: heavy barrel first, lighter nib 36 ms later).
    penA: buildModal(
      ctx,
      0.08,
      [
        [315, 0.38, 0.014, 0],
        [560, 0.24, 0.009, 0.5],
        [1680, 0.12, 0.0055, 1.1],
        [2850, 0.045, 0.0035, 0.3],
      ],
      { dur: 0.0022, amp: 0.4, alpha: 0.65 },
    ),
    penB: buildModal(
      ctx,
      0.06,
      [
        [375, 0.22, 0.011, 0.2],
        [710, 0.14, 0.007, 0.8],
        [1950, 0.09, 0.0045, 0.1],
      ],
      { dur: 0.0018, amp: 0.28, alpha: 0.68 },
    ),
    petalCrinkle: buildModal(ctx, 0.03, [[1880, 0.12, 0.004, 0], [3240, 0.08, 0.003, 0.6]], { dur: 0.002, amp: 0.18, alpha: 0.6 }),
    // Small wooden hanko rubber stamp cushioned on a stack of cotton sheets.
    stamp: buildModal(
      ctx,
      0.08,
      [
        [175, 0.38, 0.014, 0],
        [340, 0.28, 0.01, 0.4],
        [790, 0.18, 0.006, 1],
      ],
      { dur: 0.005, amp: 0.34, alpha: 0.38 },
    ),
    // Distant quiet vintage mechanical typewriter platen thock + keybar tick.
    key: buildModal(
      ctx,
      0.06,
      [
        [460, 0.3, 0.01, 0],
        [1360, 0.2, 0.0065, 0.6],
        [2550, 0.11, 0.0045, 1.2],
      ],
      { dur: 0.0026, amp: 0.46, alpha: 0.72 },
    ),
    // Compact 35mm mechanical leaf shutter (open blade, then slightly deeper close blade).
    shutterOpen: buildModal(
      ctx,
      0.04,
      [
        [1120, 0.24, 0.007, 0],
        [2580, 0.2, 0.005, 0.5],
        [4200, 0.1, 0.003, 1.1],
      ],
      { dur: 0.002, amp: 0.44, alpha: 0.82 },
    ),
    shutterClose: buildModal(
      ctx,
      0.05,
      [
        [800, 0.26, 0.009, 0.2],
        [1920, 0.16, 0.006, 0.9],
        [3400, 0.08, 0.003, 0.4],
      ],
      { dur: 0.0025, amp: 0.34, alpha: 0.72 },
    ),
    // Minimal warm wooden micro-tick for HF & Steam.
    pop: buildModal(ctx, 0.05, [[620, 0.3, 0.01, 0], [1140, 0.13, 0.0055, 0.7]], { dur: 0.0018, amp: 0.17, alpha: 0.5 }),
  };

  return ctx;
}

function playPaper(ac: AudioContext, p: Paper): void {
  if (!paperBuffer || !bus) return;
  const t0 = ac.currentTime + (p.at ?? 0);
  const src = ac.createBufferSource();
  src.buffer = paperBuffer;
  const hp = ac.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = p.hp ?? 700;
  hp.Q.value = 0.55;
  const bp = ac.createBiquadFilter();
  bp.type = p.type ?? "bandpass";
  bp.Q.value = p.q ?? 0.65;
  bp.frequency.setValueAtTime(p.from, t0);
  if (p.to) bp.frequency.exponentialRampToValueAtTime(p.to, t0 + p.dur);
  const g = ac.createGain();
  const att = p.attack ?? 0.025;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(p.gain, t0 + att);
  if (p.hold) g.gain.linearRampToValueAtTime(p.gain * 0.82, t0 + p.hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + p.dur);
  src.connect(hp).connect(bp).connect(g).connect(bus);
  src.start(t0, Math.random() * 1.4, p.dur + 0.05);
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

/** Minimum time between two plays of the same sound, ms: no voice can stutter. */
const GAP: Record<SoundName, number> = {
  pen: 240,
  cup: 180,
  petal: 180,
  shutter: 140,
  stamp: 70,
  slip: 260,
  page: 80,
  key: 30,
  pop: 50,
};

const VOICES: Record<SoundName, (ac: AudioContext, v: number) => void> = {
  // Small A5 cotton folio leaf turning: crisp fingertip lift, velvety arched swish, cushioned stack kiss.
  page(ac, v) {
    playPaper(ac, { at: 0, dur: 0.1, attack: 0.024, gain: 0.14, hp: 1350, from: 2600 * v, to: 3200 * v, q: 0.75 });
    playPaper(ac, { at: 0.055, dur: 0.27, attack: 0.075, hold: 0.15, gain: 0.25, hp: 680, from: 1550 * v, to: 1020 * v, q: 0.55 });
    playPaper(ac, { at: 0.075, dur: 0.22, attack: 0.06, gain: 0.12, hp: 1850, from: 3200 * v, to: 2050 * v, q: 0.75 });
    playPaper(ac, { at: 0.26, dur: 0.15, attack: 0.025, gain: 0.16, hp: 520, from: 1120 * v, to: 680 * v, q: 0.55 });
    playModal(ac, "pagePat", 0.075, v, 0.29);
  },
  // Handmade matte stoneware coffee cup on linen coaster, damped by warm coffee inside.
  cup(ac, v) {
    playModal(ac, "cup", 0.22, v);
  },
  // Solid brushed brass pen gently laid onto matte oak ("tk..tk" two-point settle).
  pen(ac, v) {
    playModal(ac, "penA", 0.22, v, 0);
    playModal(ac, "penB", 0.1, v * 1.01, 0.034 + (v - 1) * 0.02);
  },
  // Delicate translucent Japanese washi / glassine vellum rustle when touching the pressed sakura.
  petal(ac, v) {
    playPaper(ac, { at: 0, dur: 0.075, attack: 0.016, gain: 0.12, hp: 1650, from: 2900 * v, to: 2250 * v, q: 0.85 });
    playPaper(ac, { at: 0.055, dur: 0.085, attack: 0.022, gain: 0.09, hp: 1950, from: 3400 * v, to: 2550 * v, q: 0.85 });
    playPaper(ac, { at: 0.12, dur: 0.09, attack: 0.024, gain: 0.055, hp: 2100, from: 3200 * v, to: 2300 * v, q: 0.8 });
    playModal(ac, "petalCrinkle", 0.07, v, 0.02);
  },
  // Wooden hanko rubber stamp pressing onto cotton paper + subtle dry lift.
  stamp(ac, v) {
    playModal(ac, "stamp", 0.24, v);
    playPaper(ac, { at: 0.054, dur: 0.055, attack: 0.008, gain: 0.14, hp: 1200, from: 2100 * v, to: 1600 * v, q: 0.85 });
  },
  // Distant quiet vintage mechanical typewriter keystroke.
  key(ac, v) {
    playModal(ac, "key", 0.19, v);
  },
  // Smooth thin kissa receipt slipping out from between cotton sheets.
  slip(ac, v) {
    playPaper(ac, { at: 0, dur: 0.24, attack: 0.042, hold: 0.13, gain: 0.22, hp: 1150, from: 2300 * v, to: 1750 * v, q: 0.65 });
    playPaper(ac, { at: 0.02, dur: 0.2, attack: 0.035, gain: 0.1, hp: 2300, from: 3700 * v, to: 2850 * v, q: 0.85 });
  },
  // Compact 35mm mechanical leaf shutter (open, close, faint film-advance whisper).
  shutter(ac, v) {
    playModal(ac, "shutterOpen", 0.23, v, 0);
    playModal(ac, "shutterClose", 0.19, v, 0.046);
    playPaper(ac, { at: 0.085, dur: 0.09, attack: 0.015, gain: 0.09, hp: 1700, from: 2800 * v, to: 2300 * v, q: 1.2 });
  },
  // Minimal warm wooden micro-tick for HF & Steam.
  pop(ac, v) {
    playModal(ac, "pop", 0.15, v);
  },
};

/*
 * Fountain pen nib on Midori cotton paper: one unbroken high-passed cotton-tooth
 * loop modulated gently in gain, playback rate and upper roll-off by hand speed.
 */
const STROKE_GAIN = 0.34;
const STROKE_LP_BASE = 4400;
const STROKE_IDLE = 50;

let nib: { src: AudioBufferSourceNode; lp: BiquadFilterNode; body: GainNode } | null = null;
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
  nib.body.gain.setTargetAtTime(0, t, 0.02);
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
      const ac = ensure();
      if (!ac) return;
      ready = ac.resume();
    } else {
      closeNib();
    }
    enabled = on;
    for (const fn of listeners) fn(enabled);
    // One quiet typewriter tick, so the reader hears what "on" means.
    void ready?.then(() => sound.play("key"));
  },
  toggle(): void {
    sound.set(!enabled);
  },
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  play(name: SoundName): void {
    if (!enabled || !ctx || ctx.state !== "running") return;
    const now = performance.now();
    if (now - (lastPlayed.get(name) ?? -1e9) < GAP[name]) return;
    lastPlayed.set(name, now);
    VOICES[name](ctx, 0.96 + Math.random() * 0.08);
  },
  /** The nib is moving on the paper. speed: logical page units per millisecond. */
  stroke(speed: number): void {
    if (!enabled || !ctx || !bus || !nibBuffer || ctx.state !== "running") return;
    const t = ctx.currentTime;
    if (!nib) {
      const src = ctx.createBufferSource();
      src.buffer = nibBuffer;
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1850;
      hp.Q.value = 0.7;
      const mid = ctx.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 2850;
      mid.Q.value = 1.2;
      mid.gain.value = 4.5;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = STROKE_LP_BASE;
      lp.Q.value = 0.7;
      const body = ctx.createGain();
      body.gain.value = 0;
      src.connect(hp).connect(mid).connect(lp).connect(body).connect(bus);
      src.start(t, Math.random() * 1.4);
      nib = { src, lp, body };
    }
    clearTimeout(nibClose);
    nibClose = 0;
    const k = Math.min(1, Math.max(0, speed / 1.1));
    nib.body.gain.setTargetAtTime(STROKE_GAIN * Math.pow(k, 0.75), t, 0.018);
    nib.src.playbackRate.setTargetAtTime(0.88 + 0.24 * k, t, 0.025);
    nib.lp.frequency.setTargetAtTime(STROKE_LP_BASE * (0.82 + 0.32 * k), t, 0.025);
    clearTimeout(nibIdle);
    nibIdle = window.setTimeout(quietNib, STROKE_IDLE);
  },
  /** The nib has left the paper. */
  strokeEnd(): void {
    quietNib();
  },
};
