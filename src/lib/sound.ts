/**
 * Optional sound: a handful of very quiet, synthesized noises (no audio
 * files). Off until the reader turns it on from page 01; the AudioContext is
 * created by that click, so nothing is allocated for readers who never do.
 */

export type SoundName =
  | "page"
  | "cup"
  | "pen"
  | "stamp"
  | "key"
  | "slip"
  | "scribble"
  | "shutter"
  | "pop";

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
  // Everything passes one soft low-pass: nothing in here should ever sound sharp.
  const soften = ctx.createBiquadFilter();
  soften.type = "lowpass";
  soften.frequency.value = 8200;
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

/** Minimum time between two plays of the same sound, ms. */
const GAP: Partial<Record<SoundName, number>> = { scribble: 70, key: 24, pop: 40, page: 60 };

const VOICES: Record<SoundName, (ac: AudioContext, vary: number) => void> = {
  // A thin sheet turning: a soft band of noise that rises as the leaf comes over.
  page(ac, v) {
    noise(ac, { dur: 0.3, gain: 0.05, type: "bandpass", from: 800 * v, to: 2500 * v, q: 0.7, attack: 0.05 });
    noise(ac, { at: 0.16, dur: 0.14, gain: 0.02, type: "highpass", from: 3200, q: 0.5, attack: 0.03 });
  },
  // Glazed stoneware touched with a fingernail, and the coffee answering.
  cup(ac, v) {
    tone(ac, { dur: 0.55, gain: 0.024, freq: 2140 * v });
    tone(ac, { dur: 0.34, gain: 0.011, freq: 3475 * v });
    tone(ac, { dur: 0.2, gain: 0.005, freq: 5290 * v });
    tone(ac, { at: 0.03, dur: 0.5, gain: 0.008, freq: 312, to: 296, attack: 0.06 });
  },
  // Thin brass on oak.
  pen(ac, v) {
    noise(ac, { dur: 0.022, gain: 0.04, type: "highpass", from: 3000 });
    tone(ac, { dur: 0.1, gain: 0.016, freq: 2890 * v });
    tone(ac, { dur: 0.07, gain: 0.007, freq: 4410 * v });
    tone(ac, { dur: 0.06, gain: 0.026, freq: 185, to: 120 });
  },
  // A rubber stamp coming down on paper.
  stamp(ac, v) {
    tone(ac, { dur: 0.08, gain: 0.06, freq: 150 * v, to: 68 });
    noise(ac, { dur: 0.035, gain: 0.035, type: "lowpass", from: 900 });
  },
  // One key of a typewriter, far away.
  key(ac, v) {
    noise(ac, { dur: 0.02, gain: 0.04, type: "bandpass", from: 2400 * v, q: 1.2, attack: 0.002 });
    tone(ac, { dur: 0.028, gain: 0.01, freq: 1250 * v, wave: "triangle", attack: 0.002 });
  },
  // Paper drawn out from between two sheets.
  slip(ac, v) {
    noise(ac, { dur: 0.36, gain: 0.045, type: "bandpass", from: 650 * v, to: 1900, q: 0.8, attack: 0.09 });
  },
  // A fine nib on cotton paper.
  scribble(ac, v) {
    noise(ac, { dur: 0.07, gain: 0.014, type: "bandpass", from: 3100 * v, q: 0.9, attack: 0.012 });
  },
  // A leaf shutter: open, close.
  shutter(ac, v) {
    for (const at of [0, 0.058]) {
      noise(ac, { at, dur: 0.014, gain: 0.04, type: "bandpass", from: 1800 * v, q: 1.4, attack: 0.002 });
      tone(ac, { at, dur: 0.02, gain: 0.008, freq: 640, wave: "triangle", attack: 0.002 });
    }
  },
  // A blot of ink landing.
  pop(ac, v) {
    tone(ac, { dur: 0.07, gain: 0.016, freq: 520 * v, to: 250, wave: "triangle" });
  },
};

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
    if (now - (lastPlayed.get(name) ?? -1e9) < (GAP[name] ?? 0)) return;
    lastPlayed.set(name, now);
    VOICES[name](ctx, 0.94 + Math.random() * 0.12);
  },
};
