/**
 * Optional sound: a handful of very quiet, synthesized noises (no audio
 * files). Off until the reader turns it on from page 01; the AudioContext is
 * created by that click, so nothing is allocated for readers who never do.
 *
 * Everything here is paper, wood, cloth and a little liquid: filtered noise
 * and low, short tones. Nothing rings and nothing sweeps upward.
 */

export type SoundName = "page" | "cup" | "pen" | "petal" | "stamp" | "key" | "slip" | "shutter" | "pop";

type Listener = (on: boolean) => void;

let ctx: AudioContext | null = null;
let out: AudioNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let enabled = false;
const listeners = new Set<Listener>();
const lastPlayed = new Map<SoundName, number>();

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  // Everything passes one warm low-pass: nothing in here should ever sound sharp.
  const soften = ctx.createBiquadFilter();
  soften.type = "lowpass";
  soften.frequency.value = 4200;
  const master = ctx.createGain();
  master.gain.value = 0.8;
  soften.connect(master).connect(ctx.destination);
  out = soften;

  // Two seconds of pink noise (Paul Kellet's filter): paper, not hiss.
  const length = ctx.sampleRate * 2;
  noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22;
  }
  return ctx;
}

type Noise = { at?: number; dur: number; gain: number; type: BiquadFilterType; from: number; to?: number; q?: number; attack?: number };
type Tone = { at?: number; dur: number; gain: number; freq: number; to?: number; wave?: OscillatorType; attack?: number };

function envelope(ac: AudioContext, t0: number, dur: number, gain: number, attack: number): GainNode {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  return g;
}

function noise(ac: AudioContext, n: Noise): void {
  if (!noiseBuffer || !out) return;
  const t0 = ac.currentTime + (n.at ?? 0);
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ac.createBiquadFilter();
  filter.type = n.type;
  filter.Q.value = n.q ?? 0.8;
  filter.frequency.setValueAtTime(n.from, t0);
  if (n.to) filter.frequency.exponentialRampToValueAtTime(n.to, t0 + n.dur);
  src.connect(filter).connect(envelope(ac, t0, n.dur, n.gain, n.attack ?? 0.006)).connect(out);
  src.start(t0, Math.random() * 1.5, n.dur + 0.05);
}

function tone(ac: AudioContext, t: Tone): void {
  if (!out) return;
  const t0 = ac.currentTime + (t.at ?? 0);
  const osc = ac.createOscillator();
  osc.type = t.wave ?? "sine";
  osc.frequency.setValueAtTime(t.freq, t0);
  if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, t0 + t.dur);
  osc.connect(envelope(ac, t0, t.dur, t.gain, t.attack ?? 0.004)).connect(out);
  osc.start(t0);
  osc.stop(t0 + t.dur + 0.05);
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

const VOICES: Record<SoundName, (ac: AudioContext, vary: number) => void> = {
  // A leaf of cotton paper turning: the low rub of the lift, the air it moves, and its soft landing.
  page(ac, v) {
    noise(ac, { dur: 0.22, gain: 0.036, type: "bandpass", from: 500 * v, to: 760 * v, q: 0.55, attack: 0.05 });
    noise(ac, { at: 0.08, dur: 0.17, gain: 0.024, type: "lowpass", from: 1300, to: 620, q: 0.5, attack: 0.04 });
    noise(ac, { at: 0.21, dur: 0.08, gain: 0.022, type: "lowpass", from: 360, q: 0.5, attack: 0.012 });
  },
  // The coffee answering a touch: a drop, a smaller one after it, and the dull warmth of the stoneware.
  cup(ac, v) {
    tone(ac, { dur: 0.055, gain: 0.02, freq: 310 * v, to: 540 * v, attack: 0.008 });
    tone(ac, { at: 0.065, dur: 0.045, gain: 0.009, freq: 420 * v, to: 590 * v, attack: 0.008 });
    tone(ac, { dur: 0.065, gain: 0.016, freq: 230, to: 175, attack: 0.006 });
  },
  // Thin brass set down on oak: the knock of the wood, a short muted click, a brush of the barrel.
  pen(ac, v) {
    tone(ac, { dur: 0.045, gain: 0.022, freq: 185 * v, to: 115 });
    tone(ac, { dur: 0.022, gain: 0.009, freq: 780 * v, attack: 0.002 });
    noise(ac, { dur: 0.012, gain: 0.012, type: "bandpass", from: 1300, q: 0.7, attack: 0.003 });
  },
  // Dry vellum and a pressed petal, stirred.
  petal(ac, v) {
    noise(ac, { dur: 0.14, gain: 0.015, type: "bandpass", from: 1080 * v, to: 720 * v, q: 0.6, attack: 0.025 });
  },
  // A rubber stamp coming down on paper.
  stamp(ac, v) {
    tone(ac, { dur: 0.08, gain: 0.05, freq: 150 * v, to: 68 });
    noise(ac, { dur: 0.035, gain: 0.03, type: "lowpass", from: 900 });
  },
  // One key of a typewriter, far away.
  key(ac, v) {
    noise(ac, { dur: 0.02, gain: 0.034, type: "bandpass", from: 1900 * v, q: 1.1, attack: 0.002 });
    tone(ac, { dur: 0.026, gain: 0.008, freq: 980 * v, wave: "triangle", attack: 0.002 });
  },
  // Paper drawn out from between two sheets: dry, level, unhurried.
  slip(ac, v) {
    noise(ac, { dur: 0.22, gain: 0.03, type: "bandpass", from: 900 * v, to: 740 * v, q: 0.55, attack: 0.05 });
  },
  // A leaf shutter: open, close.
  shutter(ac, v) {
    for (const at of [0, 0.058]) {
      noise(ac, { at, dur: 0.014, gain: 0.036, type: "bandpass", from: 1500 * v, q: 1.2, attack: 0.002 });
      tone(ac, { at, dur: 0.02, gain: 0.008, freq: 520, wave: "triangle", attack: 0.002 });
    }
  },
  // A blot of ink landing.
  pop(ac, v) {
    tone(ac, { dur: 0.07, gain: 0.014, freq: 440 * v, to: 230, wave: "triangle" });
  },
};

/*
 * A nib on cotton paper is one unbroken sound that follows the hand, not a
 * row of clicks: pink noise on a loop, through a band that opens a little as
 * the hand quickens, at a level set by its speed.
 */
const STROKE_GAIN = 0.018;
const STROKE_LOW = 1450;
const STROKE_HIGH = 2250;
/** A stroke that reports nothing for this long has stopped, ms. */
const STROKE_IDLE = 55;

let nib: { src: AudioBufferSourceNode; band: BiquadFilterNode; body: GainNode } | null = null;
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
  nib.body.gain.setTargetAtTime(0, t, 0.028);
  // The loop is put away once the hand has been off the paper for a while.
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
    // One key, so the reader hears what "on" means.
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
    VOICES[name](ctx, 0.94 + Math.random() * 0.12);
  },
  /** The nib is moving on the paper. speed: logical page units per millisecond. */
  stroke(speed: number): void {
    if (!enabled || !ctx || !out || !noiseBuffer || ctx.state !== "running") return;
    const t = ctx.currentTime;
    if (!nib) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.Q.value = 0.65;
      band.frequency.value = STROKE_LOW;
      const body = ctx.createGain();
      body.gain.value = 0;
      src.connect(band).connect(body).connect(out);
      src.start(t, Math.random() * 1.5);
      nib = { src, band, body };
    }
    clearTimeout(nibClose);
    nibClose = 0;
    const k = Math.min(1, Math.max(0, speed / 1.1));
    nib.body.gain.setTargetAtTime(STROKE_GAIN * Math.pow(k, 0.6), t, 0.03);
    nib.band.frequency.setTargetAtTime(STROKE_LOW + (STROKE_HIGH - STROKE_LOW) * k, t, 0.03);
    clearTimeout(nibIdle);
    nibIdle = window.setTimeout(quietNib, STROKE_IDLE);
  },
  /** The nib has left the paper. */
  strokeEnd(): void {
    quietNib();
  },
};
