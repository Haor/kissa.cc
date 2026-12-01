/**
 * Page 05 · Hugging Face — a six-layer network drawn as a wide, fine-line
 * monograph schematic, paired with live Softmax readout bars on the right.
 *
 * Ink runs through curved synapses from left to right; the output distribution
 * is computed deterministically by the network itself.
 *
 * Interactions:
 *   - Hover any node to trace its incoming/outgoing receptive field.
 *   - Click an input node (left) to toggle it on/off and re-run immediately.
 *   - Click any hidden node (h1..h4) to prune / restore it (Dropout "×").
 *   - Click any output node or right-side candidate bar to run a real 1-step
 *     backpropagation wave (right → left), updating the weights and lowering loss.
 *   - Click "run pass →" to sample a fresh input pattern (keeping learned weights).
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { clamp, ink, lerp, rng, smooth, typeFont, type Maker, type Point } from "./runtime";

const SIZES = [4, 5, 6, 5, 4, 3] as const;
const LAYERS = SIZES.length;
const NAMES = ["in", "h1", "h2", "h3", "h4", "out"] as const;
const INPUT_TAGS = ["drip", "rain", "dusk", "hum"] as const;
const GUESSES = site.huggingface.guesses;

const IDLE_EVERY = 7.2;
const USER_HOLD = 18;
const SOFTMAX_TEMP = 0.22;
const BACKPROP_LR = 0.28;
const BACKPROP_DUR = 0.86;

type Edge = { l: number; i: number; j: number; w: number };
type Carrier = { e: Edge; jitter: number; strength: number };
type Hit =
  | { kind: "node"; l: number; i: number }
  | { kind: "outbar"; i: number };

const sigmoid = (z: number) => 1 / (1 + Math.exp(-clamp(z, -10, 10)));
const easeInOut = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);

/** Evaluate a horizontal-tangent cubic Bezier curve between a and b at parameter u ∈ [0, 1]. */
function bezierAt(a: Point, b: Point, u: number): Point {
  const c1x = lerp(a.x, b.x, 0.46);
  const c2x = lerp(a.x, b.x, 0.54);
  const m = 1 - u;
  const m2 = m * m;
  const u2 = u * u;
  return {
    x: m2 * m * a.x + 3 * m2 * u * c1x + 3 * m * u2 * c2x + u2 * u * b.x,
    y: m2 * m * a.y + 3 * m2 * u * a.y + 3 * m * u2 * b.y + u2 * u * b.y,
  };
}

/** Stroke the full gentle S-curve between two nodes. */
function traceCurve(ctx: CanvasRenderingContext2D, a: Point, b: Point): void {
  ctx.moveTo(a.x, a.y);
  ctx.bezierCurveTo(lerp(a.x, b.x, 0.46), a.y, lerp(a.x, b.x, 0.54), b.y, b.x, b.y);
}

/** Draw a tapered ink-silk pulse traveling along a curve from u0 to u1. */
function drawPulse(
  ctx: CanvasRenderingContext2D,
  a: Point,
  b: Point,
  u: number,
  tailLen: number,
  alpha: number,
  reverse: boolean,
): void {
  const from = reverse ? b : a;
  const to = reverse ? a : b;
  const u1 = clamp(u, 0, 1);
  const u0 = clamp(u - tailLen, 0, 1);
  if (u1 - u0 < 0.005) return;

  const segs = 5;
  ctx.lineCap = "round";
  let prev = bezierAt(from, to, u0);
  for (let s = 1; s <= segs; s++) {
    const f = s / segs;
    const cur = bezierAt(from, to, lerp(u0, u1, f));
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(cur.x, cur.y);
    ctx.strokeStyle = ink(alpha * (0.12 + 0.78 * f * f));
    ctx.lineWidth = 0.38 + 0.92 * f;
    ctx.stroke();
    prev = cur;
  }

  // Head ink bead (solid on forward pass, crisp open ring on backward pass).
  if (u1 > 0.02 && u1 < 0.985) {
    ctx.beginPath();
    ctx.arc(prev.x, prev.y, reverse ? 1.7 : 1.35, 0, Math.PI * 2);
    if (reverse) {
      ctx.fillStyle = "rgb(250, 246, 238)";
      ctx.fill();
      ctx.lineWidth = 0.85;
      ctx.strokeStyle = ink(alpha * 0.95);
      ctx.stroke();
    } else {
      ctx.fillStyle = ink(alpha * 0.94);
      ctx.fill();
    }
  }
}

export const forwardPass: Maker = (host) => {
  // Deterministic weights and biases calibrated so different input states cleanly shift winners.
  const r = rng(6089);
  const edges: Edge[] = [];
  const byLayer: Edge[][] = Array.from({ length: LAYERS - 1 }, () => []);
  const biases: number[][] = SIZES.map((n, l) =>
    Array.from({ length: n }, () => (l === 0 ? 0 : (r() * 2 - 1) * 0.16)),
  );
  for (let l = 0; l < LAYERS - 1; l++) {
    const scale = 2.0 / Math.sqrt(SIZES[l]);
    for (let i = 0; i < SIZES[l]; i++) {
      for (let j = 0; j < SIZES[l + 1]; j++) {
        const w = (r() * 2 - 1) * scale;
        const e: Edge = { l, i, j, w };
        edges.push(e);
        byLayer[l].push(e);
      }
    }
  }

  // Active 3-candidate head drawn from site.huggingface.guesses.
  // Starts at a fresh offset per visit and steps by +3 so every rotation surfaces unseen labels.
  let headOffset = GUESSES.length >= 3 ? Math.floor(Math.random() * GUESSES.length) : 0;
  const candidateIdx = [0, 1, 2];
  function syncCandidates(): void {
    const n = Math.max(1, GUESSES.length);
    candidateIdx[0] = headOffset % n;
    candidateIdx[1] = (headOffset + 1) % n;
    candidateIdx[2] = (headOffset + 2) % n;
  }
  syncCandidates();
  const candidateName = (k: number) => GUESSES[candidateIdx[k] % GUESSES.length];

  // Mutable network state.
  let inputs: number[] = [0.92, 0.16, 0.86, 0.24];
  const muted: boolean[][] = SIZES.map((n) => new Array<boolean>(n).fill(false));
  let act: number[][] = SIZES.map((n) => new Array<number>(n).fill(0));
  let probs: number[] = [1 / 3, 1 / 3, 1 / 3];
  const shownProbs: number[] = [0, 0, 0];
  let hasArrived = false;

  // Animation timelines.
  let carriers: Carrier[] = [];
  let backCarriers: Carrier[] = [];
  let passAt = -100;
  let passLen = 1.45;
  let backAt = -100;
  let backTarget = -1;
  let trainSteps = 0;
  let lastTrainAt = -100;
  let typedTo = -1;
  let runs = 0;
  let lastUserAt = -100;
  let statusNote = "";
  let statusUntil = -100;

  // Hover and cached layout geometry.
  let hover: Hit | null = null;
  let box = { w: 352, h: 318 };
  let pos: Point[][] = [];
  let outBars: Array<{ x: number; y: number; w: number; h: number }> = [];
  let layout = { compact: false, labelY: 226, noteY: 262, ruleY: 289, baseY: 306, barX: 260, barW: 92 };

  function rebuildLayout(): void {
    const { w, h } = box;
    const compact = w < 320;
    const leftX = compact ? 15 : 38;
    const rightCol = compact ? 86 : 98;
    const netRight = w - rightCol - (compact ? 8 : 10);
    const barX = netRight + (compact ? 11 : 13);
    const barW = Math.max(66, w - barX);

    const cy = Math.round(h * 0.405);
    const gap = compact ? 19.5 : 21;
    const outGap = compact ? 36 : 38;

    pos = SIZES.map((n, l) => {
      const x = lerp(leftX, netRight, l / (LAYERS - 1));
      const g = l === LAYERS - 1 ? outGap : l === 0 ? (compact ? 25 : 27) : gap;
      return Array.from({ length: n }, (_, i) => ({
        x,
        y: cy + (i - (n - 1) / 2) * g,
      }));
    });

    outBars = pos[LAYERS - 1].map((p) => ({
      x: barX,
      y: p.y - 14,
      w: barW,
      h: 28,
    }));

    layout = {
      compact,
      labelY: Math.min(h - 72, Math.round(cy + ((SIZES[2] - 1) / 2) * gap + 34)),
      noteY: h - 46,
      ruleY: h - 29,
      baseY: h - 12,
      barX,
      barW,
    };
  }
  rebuildLayout();

  /** Pure deterministic forward pass through current weights, inputs, and dropout mask. */
  function evaluate(): { act: number[][]; probs: number[] } {
    const nextAct: number[][] = [inputs.slice()];

    for (let l = 0; l < LAYERS - 1; l++) {
      const prev = nextAct[l];
      const nOut = SIZES[l + 1];
      const sums = new Array<number>(nOut);
      for (let j = 0; j < nOut; j++) sums[j] = biases[l + 1][j];
      for (const e of byLayer[l]) {
        if (l > 0 && muted[l][e.i]) continue;
        // Center hidden/input activations around 0 so positive and negative synapses compete evenly.
        sums[e.j] += e.w * (prev[e.i] - 0.5) * 2;
      }
      if (l === LAYERS - 2) {
        const maxZ = Math.max(...sums);
        const exps = sums.map((z) => Math.exp((z - maxZ) / SOFTMAX_TEMP));
        const sumE = exps.reduce((a, b) => a + b, 0) || 1;
        const p = exps.map((v) => v / sumE);
        nextAct.push(p);
      } else {
        const layerAct = new Array<number>(nOut);
        for (let j = 0; j < nOut; j++) {
          layerAct[j] = muted[l + 1][j] ? 0 : sigmoid(sums[j] * 1.65);
        }
        nextAct.push(layerAct);
      }
    }

    return { act: nextAct, probs: nextAct[LAYERS - 1] };
  }

  /** Pick the strongest active synapses per layer for the ink-silk pulse wave. */
  function buildCarriers(curAct: number[][]): Carrier[] {
    const out: Carrier[] = [];
    for (let l = 0; l < LAYERS - 1; l++) {
      const scored = byLayer[l]
        .filter((e) => !(l > 0 && muted[l][e.i]) && !(l + 1 < LAYERS - 1 && muted[l + 1][e.j]))
        .map((e) => {
          const s = Math.abs(e.w) * (0.2 + curAct[l][e.i]) * (0.2 + curAct[l + 1][e.j]);
          return { e, s };
        })
        .sort((a, b) => b.s - a.s);
      const top = scored.slice(0, l === LAYERS - 2 ? 4 : 6);
      const peak = top[0]?.s || 1;
      top.forEach(({ e, s }, idx) => {
        const jitter = ((idx * 37 + e.i * 13 + e.j * 7) % 11) / 11 - 0.5;
        out.push({ e, jitter: jitter * 0.16, strength: clamp(s / peak, 0.35, 1) });
      });
    }
    return out;
  }

  function startForward(crisp: boolean, startAt = host.now()): void {
    const res = evaluate();
    act = res.act;
    probs = res.probs;
    carriers = buildCarriers(act);
    runs++;
    passAt = startAt;
    passLen = crisp ? 1.15 : 1.95;
    typedTo = -1;
    host.wake();
  }

  function sampleInputs(seedOffset: number, rotateHead: boolean): void {
    const rr = rng(2027 + runs * 6133 + seedOffset * 97);
    // Guarantee at least one vivid high input and one quiet low input for clear contrast.
    const next = Array.from({ length: SIZES[0] }, () => (rr() > 0.48 ? 0.72 + rr() * 0.25 : 0.06 + rr() * 0.22));
    const hi = Math.floor(rr() * SIZES[0]);
    const lo = (hi + 1 + Math.floor(rr() * (SIZES[0] - 1))) % SIZES[0];
    next[hi] = 0.88 + rr() * 0.1;
    next[lo] = 0.08 + rr() * 0.12;
    inputs = next;

    if (rotateHead && GUESSES.length >= 3) {
      headOffset = (headOffset + 3) % GUESSES.length;
      syncCandidates();
      statusUntil = 0;
    }
  }

  /** Real 1-step cross-entropy backpropagation toward target output node k. */
  function teach(target: number): void {
    const now = host.now();
    lastUserAt = now;
    lastTrainAt = now;
    const beforeRes = evaluate();
    const lossBefore = -Math.log(Math.max(0.015, beforeRes.probs[target]));

    // Backprop deltas per layer: delta[l][i] = dL / d(sum_l_i).
    const delta: number[][] = SIZES.map((n) => new Array<number>(n).fill(0));
    for (let j = 0; j < SIZES[LAYERS - 1]; j++) {
      delta[LAYERS - 1][j] = (beforeRes.probs[j] - (j === target ? 1 : 0)) / SOFTMAX_TEMP;
    }

    // Track per-edge gradient magnitudes so the backward wave traces the true synapses updated.
    const gradScored: Array<{ e: Edge; mag: number }>[] = Array.from({ length: LAYERS - 1 }, () => []);

    for (let l = LAYERS - 2; l >= 0; l--) {
      const prev = beforeRes.act[l];
      const curDelta = delta[l + 1];
      const prevDelta = delta[l];

      for (const e of byLayer[l]) {
        if (l > 0 && muted[l][e.i]) continue;
        if (l + 1 < LAYERS - 1 && muted[l + 1][e.j]) continue;
        const xCentered = (prev[e.i] - 0.5) * 2;
        const g = curDelta[e.j] * xCentered;
        gradScored[l].push({ e, mag: Math.abs(g) });

        if (l > 0) {
          prevDelta[e.i] += e.w * curDelta[e.j];
        }
        const layerLr = l === LAYERS - 2 ? BACKPROP_LR : BACKPROP_LR * 0.55;
        e.w = clamp(e.w - layerLr * g, -2.2, 2.2);
      }

      // Bias nudge on output & hidden layers.
      const bLr = l === LAYERS - 2 ? BACKPROP_LR * 0.45 : BACKPROP_LR * 0.2;
      for (let j = 0; j < SIZES[l + 1]; j++) {
        if (l + 1 < LAYERS - 1 && muted[l + 1][j]) continue;
        biases[l + 1][j] = clamp(biases[l + 1][j] - bLr * curDelta[j], -1.2, 1.2);
      }

      // Apply sigmoid derivative to layer l before stepping further left.
      if (l > 0) {
        for (let i = 0; i < SIZES[l]; i++) {
          if (muted[l][i]) {
            prevDelta[i] = 0;
          } else {
            const a = beforeRes.act[l][i];
            prevDelta[i] *= 2 * 1.65 * a * (1 - a);
          }
        }
      }
    }

    const afterRes = evaluate();
    const lossAfter = -Math.log(Math.max(0.015, afterRes.probs[target]));
    trainSteps++;

    backCarriers = [];
    for (let l = 0; l < LAYERS - 1; l++) {
      const sorted = gradScored[l].sort((a, b) => b.mag - a.mag).slice(0, l === LAYERS - 2 ? 4 : 5);
      const peak = sorted[0]?.mag || 1;
      sorted.forEach(({ e, mag }, idx) => {
        const jitter = ((idx * 29 + e.i * 11 + e.j * 5) % 9) / 9 - 0.5;
        backCarriers.push({ e, jitter: jitter * 0.14, strength: clamp(mag / peak, 0.4, 1) });
      });
    }

    backAt = now;
    backTarget = target;
    statusNote = `backprop · ${candidateName(target)} · loss ${lossBefore.toFixed(2)} → ${lossAfter.toFixed(2)}`;
    statusUntil = now + 7.5;
    if (host.audible()) sound.play("mark");

    // Start the confirmation forward pass right as the backward wave finishes reaching inputs.
    const fwdDelay = host.reduced() ? 0 : BACKPROP_DUR * 0.92;
    startForward(true, now + fwdDelay);
  }

  function countMuted(): number {
    let n = 0;
    for (let l = 1; l < LAYERS - 1; l++) {
      for (let i = 0; i < SIZES[l]; i++) if (muted[l][i]) n++;
    }
    return n;
  }

  function hitTest(p: Point): Hit | null {
    // Check nodes first.
    let best: Hit | null = null;
    let bestDist = 11.5;
    for (let l = 0; l < LAYERS; l++) {
      for (let i = 0; i < SIZES[l]; i++) {
        const q = pos[l][i];
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d < bestDist) {
          bestDist = d;
          best = { kind: "node", l, i };
        }
      }
    }
    if (best) return best;

    // Check right-side output candidate bars.
    for (let i = 0; i < outBars.length; i++) {
      const b = outBars[i];
      if (p.x >= b.x - 4 && p.x <= b.x + b.w + 2 && p.y >= b.y && p.y <= b.y + b.h) {
        return { kind: "outbar", i };
      }
    }
    return null;
  }

  /** Determine if an edge lies on the receptive field of the currently hovered node. */
  function isFocusEdge(e: Edge): boolean {
    if (!hover) return false;
    if (hover.kind === "outbar") {
      return e.l === LAYERS - 2 && e.j === hover.i;
    }
    return (e.l === hover.l && e.i === hover.i) || (e.l === hover.l - 1 && e.j === hover.i);
  }

  function hoverHint(): string {
    if (!hover) return "";
    if (hover.kind === "outbar") {
      return `click "${candidateName(hover.i)}" to backprop + teach`;
    }
    const { l, i } = hover;
    if (l === 0) {
      const label = INPUT_TAGS[i] ?? `x${i}`;
      return `in:${label} ${inputs[i].toFixed(2)} · click to toggle`;
    }
    if (l === LAYERS - 1) {
      return `out:${candidateName(i)} · click to backprop + teach`;
    }
    return muted[l][i]
      ? `${NAMES[l]}:${i + 1} pruned · click to restore`
      : `${NAMES[l]}:${i + 1} ${act[l][i].toFixed(2)} · click to prune`;
  }

  return {
    resize(d) {
      box = { w: d.w, h: d.h };
      rebuildLayout();
    },
    frame({ ctx, w, h }, t, dt) {
      const still = host.reduced();
      if (runs === 0) {
        startForward(false, t);
        for (let i = 0; i < 3; i++) shownProbs[i] = still ? probs[i] : 0;
      }

      const backElapsed = t - backAt;
      const inBack = !still && backElapsed >= 0 && backElapsed < BACKPROP_DUR;
      const backFront = inBack ? (LAYERS - 1) - (backElapsed / BACKPROP_DUR) * (LAYERS - 0.5) : -2;

      const userQuiet = t - lastUserAt > USER_HOLD;
      if (!still && !inBack && t - passAt > (userQuiet ? IDLE_EVERY : USER_HOLD)) {
        // Cycle candidate labels every 2 idle passes once any active backprop session has cooled down.
        sampleInputs(runs, t - lastTrainAt > USER_HOLD && runs % 2 === 0);
        startForward(false, t);
      }

      const fwdElapsed = t - passAt;
      const front = still ? LAYERS : fwdElapsed < 0 ? -1 : (fwdElapsed / passLen) * (LAYERS - 0.35) - 0.25;
      const done = front >= LAYERS - 1;
      if (done || still) hasArrived = true;

      // Smoothly ease displayed Softmax bars once the forward wave arrives at the output layer.
      const barRate = still ? 1 : 1 - Math.exp(-Math.max(0.001, dt) * 10);
      let barsMoving = false;
      for (let i = 0; i < 3; i++) {
        if (!hasArrived) {
          shownProbs[i] = 0;
          continue;
        }
        const targetP = done || still ? probs[i] : shownProbs[i];
        const nextP = lerp(shownProbs[i], targetP, barRate);
        if (Math.abs(nextP - targetP) > 0.002) barsMoving = true;
        shownProbs[i] = Math.abs(nextP - targetP) <= 0.002 ? targetP : nextP;
      }

      const bestIdx = probs.indexOf(Math.max(...probs));

      // 1. Top header row.
      ctx.textBaseline = "alphabetic";
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(inBack ? 0.72 : 0.5);
      ctx.textAlign = "left";
      ctx.fillText(inBack ? "backward pass" : site.huggingface.head, 0, 10);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "right";
      ctx.fillText(site.huggingface.shape, w, 10);

      // 2. Base curved synapse mesh (positive = solid hairline, strong negative = subtle dashed, muted = ghostly).
      ctx.save();
      ctx.lineWidth = 0.45;
      ctx.beginPath();
      for (const e of edges) {
        const isMuted = (e.l > 0 && muted[e.l][e.i]) || (e.l + 1 < LAYERS - 1 && muted[e.l + 1][e.j]);
        if (isMuted || e.w < -0.32 || isFocusEdge(e)) continue;
        traceCurve(ctx, pos[e.l][e.i], pos[e.l + 1][e.j]);
      }
      ctx.strokeStyle = ink(hover ? 0.08 : 0.13);
      ctx.stroke();

      // Inhibitory (negative weight) synapses as delicate dashed curves.
      ctx.setLineDash([2.2, 2.8]);
      ctx.beginPath();
      for (const e of edges) {
        const isMuted = (e.l > 0 && muted[e.l][e.i]) || (e.l + 1 < LAYERS - 1 && muted[e.l + 1][e.j]);
        if (isMuted || e.w >= -0.32 || isFocusEdge(e)) continue;
        traceCurve(ctx, pos[e.l][e.i], pos[e.l + 1][e.j]);
      }
      ctx.strokeStyle = ink(hover ? 0.065 : 0.1);
      ctx.stroke();

      // Pruned (muted) connections drawn ultra-faint so the cutout reads cleanly.
      ctx.setLineDash([1.2, 3.6]);
      ctx.beginPath();
      for (const e of edges) {
        const isMuted = (e.l > 0 && muted[e.l][e.i]) || (e.l + 1 < LAYERS - 1 && muted[e.l + 1][e.j]);
        if (!isMuted) continue;
        traceCurve(ctx, pos[e.l][e.i], pos[e.l + 1][e.j]);
      }
      ctx.strokeStyle = ink(0.045);
      ctx.stroke();
      ctx.setLineDash([]);

      // Receptive field hover highlight.
      if (hover) {
        for (const e of edges) {
          if (!isFocusEdge(e)) continue;
          const isMuted = (e.l > 0 && muted[e.l][e.i]) || (e.l + 1 < LAYERS - 1 && muted[e.l + 1][e.j]);
          if (isMuted) continue;
          const wNorm = clamp(Math.abs(e.w) / 1.4, 0.25, 1);
          ctx.beginPath();
          if (e.w < 0) ctx.setLineDash([2.5, 2.2]);
          else ctx.setLineDash([]);
          traceCurve(ctx, pos[e.l][e.i], pos[e.l + 1][e.j]);
          ctx.lineWidth = 0.55 + 0.65 * wNorm;
          ctx.strokeStyle = ink(0.24 + 0.34 * wNorm);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      ctx.restore();

      // 3. Forward pass ink-silk pulses + settled active traces.
      if (!inBack && front > -0.3) {
        for (const c of carriers) {
          const { e, jitter, strength } = c;
          const a = pos[e.l][e.i];
          const b = pos[e.l + 1][e.j];
          const rawK = clamp(front - e.l + jitter, 0, 1);
          if (rawK <= 0) continue;
          const k = easeInOut(rawK);
          const settle = still ? 0.55 : 1 - 0.6 * smooth(1.0, 3.2, front - e.l);

          // Settled thin curved trail along the active synapse.
          ctx.save();
          if (e.w < 0) ctx.setLineDash([2.8, 2.2]);
          ctx.strokeStyle = ink((0.16 + 0.24 * strength) * settle);
          ctx.lineWidth = 0.55 + 0.32 * strength;
          ctx.beginPath();
          if (k >= 0.995) {
            traceCurve(ctx, a, b);
          } else {
            ctx.moveTo(a.x, a.y);
            const steps = 6;
            for (let s = 1; s <= steps; s++) {
              const pt = bezierAt(a, b, (k * s) / steps);
              ctx.lineTo(pt.x, pt.y);
            }
          }
          ctx.stroke();
          ctx.restore();

          // Moving tapered ink-silk head while in flight.
          if (!still && rawK < 1) {
            drawPulse(ctx, a, b, k, 0.28, 0.55 + 0.4 * strength, false);
          }
        }
      }

      // 4. Subtle idle hum: one quiet whisper pulse between full passes (low 60fps duty cycle).
      let humActive = false;
      if (!still && !inBack && done && carriers.length > 0) {
        const idleSince = t - (passAt + passLen);
        if (idleSince > 1.2) {
          const period = 3.4;
          const cycle = Math.floor((idleSince - 1.2) / period);
          const phase = ((idleSince - 1.2) % period) / 0.75;
          if (phase >= 0 && phase <= 1) {
            humActive = true;
            const c = carriers[(cycle * 5) % carriers.length];
            drawPulse(ctx, pos[c.e.l][c.e.i], pos[c.e.l + 1][c.e.j], easeInOut(phase), 0.22, 0.2, false);
          }
        }
      }

      // 5. Backward pass (backprop) wave flowing right → left.
      if (inBack) {
        for (const c of backCarriers) {
          const { e, jitter, strength } = c;
          const a = pos[e.l][e.i];
          const b = pos[e.l + 1][e.j];
          // Reverse progress: 0 when wave reaches e.l + 1, 1 when it arrives at e.l.
          const rawK = clamp(e.l + 1 - backFront + jitter, 0, 1);
          if (rawK <= 0) continue;
          const k = easeInOut(rawK);
          ctx.save();
          ctx.setLineDash([2.2, 2.2]);
          ctx.strokeStyle = ink((0.28 + 0.34 * strength) * (1 - 0.5 * smooth(1, 2.5, e.l + 1 - backFront)));
          ctx.lineWidth = 0.75 + 0.35 * strength;
          ctx.beginPath();
          traceCurve(ctx, a, b);
          ctx.stroke();
          ctx.restore();

          if (rawK < 1) {
            drawPulse(ctx, a, b, k, 0.3, 0.65 + 0.3 * strength, true);
          }
        }
      }

      // 6. Nodes (with arrival ink ripples, hover ring, and Dropout "×").
      for (let l = 0; l < LAYERS; l++) {
        for (let i = 0; i < SIZES[l]; i++) {
          const p = pos[l][i];
          const rad = l === 0 || l === LAYERS - 1 ? 4.4 : 3.7;
          const isMuted = l > 0 && l < LAYERS - 1 && muted[l][i];
          const isHovered =
            (hover?.kind === "node" && hover.l === l && hover.i === i) ||
            (hover?.kind === "outbar" && l === LAYERS - 1 && hover.i === i);

          const lit = inBack ? 1 : smooth(l - 0.14, l + 0.22, front);
          let fill = isMuted ? 0 : act[l][i] * lit;
          if (l === LAYERS - 1) {
            fill = i === bestIdx ? Math.max(0.55, probs[i]) * lit : probs[i] * 0.65 * lit;
          }

          // Concentric ink ripple when forward or backward wave strikes an active node.
          if (!still && !isMuted) {
            const arriveF = front - l;
            if (!inBack && arriveF > 0 && arriveF < 0.85 && act[l][i] > 0.42) {
              const rk = arriveF / 0.85;
              ctx.beginPath();
              ctx.arc(p.x, p.y, rad + 1 + rk * 5.8, 0, Math.PI * 2);
              ctx.lineWidth = 0.65 * (1 - rk);
              ctx.strokeStyle = ink(0.36 * (1 - rk) * (1 - rk) * act[l][i]);
              ctx.stroke();
            }
            if (inBack) {
              const arriveB = l - backFront;
              if (arriveB > 0 && arriveB < 0.8) {
                const rk = arriveB / 0.8;
                ctx.beginPath();
                ctx.arc(p.x, p.y, rad + 1.2 + rk * 5.5, 0, Math.PI * 2);
                ctx.lineWidth = 0.65 * (1 - rk);
                ctx.strokeStyle = ink(0.34 * (1 - rk) * (1 - rk));
                ctx.stroke();
              }
            }
          }

          // Clear lines behind the node ring so bare paper shows through unfired neurons.
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
          ctx.globalCompositeOperation = "destination-out";
          ctx.fillStyle = "#000";
          ctx.fill();
          ctx.globalCompositeOperation = "source-over";

          if (isMuted) {
            ctx.fillStyle = ink(0.03);
            ctx.fill();
            ctx.save();
            ctx.setLineDash([1.6, 1.8]);
            ctx.lineWidth = isHovered ? 1.15 : 0.7;
            ctx.strokeStyle = ink(isHovered ? 0.75 : 0.4);
            ctx.stroke();
            ctx.restore();
            // Crisp tiny "×" marking Dropout.
            const xArm = rad * 0.56;
            ctx.beginPath();
            ctx.moveTo(p.x - xArm, p.y - xArm);
            ctx.lineTo(p.x + xArm, p.y + xArm);
            ctx.moveTo(p.x + xArm, p.y - xArm);
            ctx.lineTo(p.x - xArm, p.y + xArm);
            ctx.lineWidth = 0.85;
            ctx.strokeStyle = ink(isHovered ? 0.82 : 0.52);
            ctx.stroke();
          } else {
            ctx.fillStyle = ink(0.04 + 0.84 * fill * fill);
            ctx.fill();
            ctx.lineWidth = isHovered || (inBack && l === LAYERS - 1 && i === backTarget) ? 1.25 : 0.75;
            ctx.strokeStyle = ink(isHovered ? 0.92 : 0.74);
            ctx.stroke();
          }

          // Subtle hover outer halo.
          if (isHovered) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, rad + 2.6, 0, Math.PI * 2);
            ctx.lineWidth = 0.55;
            ctx.strokeStyle = ink(0.36);
            ctx.stroke();
          }
        }
      }

      // 7. Quiet input micro-tags on desktop (left of layer 0).
      if (!layout.compact) {
        ctx.font = typeFont(7.2);
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let i = 0; i < SIZES[0]; i++) {
          const p = pos[0][i];
          const active = inputs[i] > 0.5;
          const isHov = hover?.kind === "node" && hover.l === 0 && hover.i === i;
          ctx.fillStyle = ink(isHov ? 0.85 : active ? 0.56 : 0.28);
          ctx.fillText(INPUT_TAGS[i], p.x - 9, p.y + 0.5);
        }
        ctx.textBaseline = "alphabetic";
      }

      // 8. Right-side live Softmax readout (3 horizontal candidate rows tied directly to out nodes).
      const numW = 22;
      const trackW = Math.max(28, layout.barW - numW - 4);
      for (let i = 0; i < SIZES[LAYERS - 1]; i++) {
        const node = pos[LAYERS - 1][i];
        const bx = layout.barX;
        const pVal = clamp(shownProbs[i], 0, 1);
        const winner = i === bestIdx && (done || still);
        const isHov =
          (hover?.kind === "outbar" && hover.i === i) ||
          (hover?.kind === "node" && hover.l === LAYERS - 1 && hover.i === i);
        const isTaught = inBack && i === backTarget;

        // Tiny hairline leader connecting output node to its probability row.
        ctx.beginPath();
        ctx.moveTo(node.x + 6, node.y);
        ctx.lineTo(bx - 3, node.y);
        ctx.lineWidth = winner || isHov ? 0.65 : 0.4;
        ctx.strokeStyle = ink(winner || isHov ? 0.42 : 0.16);
        ctx.stroke();

        // Row line 1: candidate word.
        ctx.font = typeFont(layout.compact ? 7.2 : 7.6, winner || isTaught ? "bold" : "");
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = ink(isHov || isTaught ? 0.92 : winner ? 0.84 : 0.44);
        ctx.fillText(candidateName(i), bx, node.y - 2.5);

        // Row line 2: hairline track + filled ink probability bar + numeric readout.
        const barY = node.y + 5;
        const barH = winner ? 3 : 2.2;
        ctx.fillStyle = ink(0.11);
        ctx.fillRect(bx, barY - barH / 2, trackW, barH);
        if (hasArrived) {
          const fillW = Math.max(1.5, trackW * pVal);
          ctx.fillStyle = ink(isHov || isTaught ? 0.85 : winner ? 0.78 : 0.34);
          ctx.fillRect(bx, barY - barH / 2, fillW, barH);
        }

        ctx.font = typeFont(7);
        ctx.textAlign = "right";
        ctx.fillStyle = ink(isHov ? 0.85 : winner ? 0.72 : 0.38);
        ctx.fillText(hasArrived ? pVal.toFixed(2).replace(/^0/, "") : "--", bx + layout.barW, barY + 2.4);
      }

      // 9. Layer column labels + right-aligned Softmax column caption (matches top-right gridline).
      ctx.font = typeFont(7.5);
      ctx.fillStyle = ink(0.46);
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      for (let l = 0; l < LAYERS; l++) {
        ctx.fillText(NAMES[l], pos[l][0].x, layout.labelY);
      }
      ctx.textAlign = "right";
      ctx.fillStyle = ink(0.4);
      ctx.fillText("p(y|x)", w, layout.labelY);

      // 10. Quiet contextual interaction / training note above the bottom hairline.
      const hovText = hoverHint();
      const mutedN = countMuted();
      let quietLine = "";
      if (hovText) {
        quietLine = hovText;
      } else if (t < statusUntil && statusNote) {
        quietLine = statusNote;
      } else if (mutedN > 0) {
        quietLine = `${mutedN} hidden node${mutedN > 1 ? "s" : ""} pruned · click to restore`;
      } else {
        quietLine = layout.compact
          ? "tap node to toggle or prune · tap output to teach"
          : "click input to toggle · hidden to prune · output to teach";
      }
      ctx.font = typeFont(7.2);
      ctx.textAlign = "left";
      ctx.fillStyle = ink(hovText || t < statusUntil ? 0.56 : 0.32);
      ctx.fillText(quietLine, 0, layout.noteY);

      // 11. Bottom hairline + typed verdict + pass / step counter.
      ctx.fillStyle = ink(0.16);
      ctx.fillRect(0, layout.ruleY, w, 0.5);

      const topWord = candidateName(bestIdx);
      const topScore = probs[bestIdx];
      const verdict = `${site.huggingface.guess} → ${topWord} (${topScore.toFixed(2)})`;
      const sinceDone = t - passAt - passLen * 0.9;
      const shown = still ? verdict.length : done ? clamp(Math.floor(sinceDone * 48), 0, verdict.length) : 0;
      if (!inBack && shown > typedTo && shown > 0 && shown < verdict.length && host.audible()) {
        sound.play("key");
      }
      typedTo = shown;

      ctx.font = typeFont(10.5);
      ctx.textAlign = "left";
      ctx.fillStyle = ink(0.76);
      const leftBottom = inBack
        ? `updating weights ...`
        : done
          ? verdict.slice(0, shown)
          : site.huggingface.thinking;
      ctx.fillText(leftBottom, 0, layout.baseY);

      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "right";
      const rightBottom =
        trainSteps > 0
          ? `step ${String(trainSteps).padStart(2, "0")} · ${site.huggingface.pass} ${String(runs).padStart(2, "0")}`
          : `${site.huggingface.pass} ${String(runs).padStart(2, "0")}`;
      ctx.fillText(rightBottom, w, layout.baseY);

      if (still) return null;
      if (inBack || !done || shown < verdict.length || barsMoving || humActive) return 0;
      // Wake smoothly for the next quiet idle hum or next automatic pass.
      const nextIdle = Math.max(40, ((userQuiet ? IDLE_EVERY : USER_HOLD) - (t - passAt)) * 1000);
      const idleSince = t - (passAt + passLen);
      const nextHum = idleSince < 1.2 ? (1.2 - idleSince) * 1000 : (3.4 - ((idleSince - 1.2) % 3.4)) * 1000;
      return Math.min(nextIdle, Math.max(40, nextHum));
    },
    pointer(kind, p) {
      if (kind === "leave") {
        if (hover) {
          hover = null;
          host.canvas.style.cursor = "";
          host.wake();
        }
        return;
      }

      const h = hitTest(p);
      const changed =
        hover?.kind !== h?.kind ||
        (hover?.kind === "node" && h?.kind === "node" && (hover.l !== h.l || hover.i !== h.i)) ||
        (hover?.kind === "outbar" && h?.kind === "outbar" && hover.i !== h.i);

      if (changed) {
        hover = h;
        host.canvas.style.cursor = h ? "pointer" : "default";
        host.wake();
      }

      if (kind !== "down") return;

      const now = host.now();
      if (!h) {
        // Clicking open paper triggers a crisp fresh pass; keeps head steady while actively training.
        lastUserAt = now;
        sampleInputs(runs + 1, now - lastTrainAt > USER_HOLD);
        startForward(true, now);
        if (host.audible()) sound.play("pop");
        return;
      }

      if (h.kind === "outbar" || (h.kind === "node" && h.l === LAYERS - 1)) {
        const target = h.i;
        teach(target);
        return;
      }

      if (h.l === 0) {
        // Toggle input node cleanly between strong (0.94) and quiet (0.08).
        lastUserAt = now;
        inputs[h.i] = inputs[h.i] > 0.5 ? 0.08 : 0.94;
        statusNote = `in:${INPUT_TAGS[h.i]} → ${inputs[h.i] > 0.5 ? "high" : "low"}`;
        statusUntil = now + 4.5;
        if (host.audible()) sound.play("pop");
        startForward(true, now);
        return;
      }

      // Toggle hidden node Dropout ("×").
      lastUserAt = now;
      muted[h.l][h.i] = !muted[h.l][h.i];
      statusNote = muted[h.l][h.i]
        ? `pruned ${NAMES[h.l]}:${h.i + 1} · signal rerouted`
        : `restored ${NAMES[h.l]}:${h.i + 1}`;
      statusUntil = now + 5;
      if (host.audible()) sound.play("pop");
      startForward(true, now);
    },
    act(name) {
      if (name === "pass") {
        const now = host.now();
        lastUserAt = now;
        sampleInputs(runs + 1, true);
        startForward(true, now);
      }
    },
    rest() {
      if (hover) {
        hover = null;
        host.canvas.style.cursor = "";
      }
      return false;
    },
  };
};
