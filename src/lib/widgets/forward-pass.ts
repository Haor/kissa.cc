/**
 * Page 05 · Hugging Face — a real six-layer SiLU MLP (4 → 5 → 6 → 5 → 4 → 7)
 * drawn as a fine-line monograph schematic, paired with live Top-3 Softmax
 * readout bars on the right.
 *
 * Architecture & math:
 *   - He (Kaiming) normal initialization, centered inputs in [-1, 1],
 *     SiLU (Swish) hidden activations z · σ(z), and calibrated T = 1.0 Softmax.
 *   - Pre-trained once at mount (~8 ms) with AdamW + label-smoothed cross-entropy
 *     (ε = 0.20) across the 16 corners of (drip, rain, dusk, hum) → 7 classes,
 *     so all 7 labels are semantically grounded and probabilities stay calibrated.
 *   - Real inverted dropout (1 / (1 - p)) in both forward and backward passes
 *     when hidden neurons are pruned ("×").
 *   - Real multi-step cross-entropy backpropagation with global L2 gradient
 *     clipping when an output node or candidate bar is clicked.
 *
 * Interactions:
 *   - Hover any node to trace its incoming/outgoing receptive field and SiLU value.
 *   - Click an input node (left) to toggle it on/off and re-run immediately.
 *   - Click any hidden node (h1..h4) to prune / restore it (inverted Dropout "×").
 *   - Click any output node or right-side candidate bar to run 1 step of
 *     cross-entropy backprop (right → left), updating all 5 layers.
 *   - Click "run pass →" to sample a fresh input pattern (keeping learned weights).
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { clamp, ink, lerp, rng, smooth, typeFont, type Maker, type Point } from "./runtime";

const GUESSES = site.huggingface.guesses;
const N_CLASSES = Math.max(3, GUESSES.length);
/** Visual schematic column counts (output column shows the Top-3 active classes of the 7-class head). */
const VIS_SIZES = [4, 5, 6, 5, 4, 3] as const;
/** Full MLP layer widths (4 → 5 → 6 → 5 → 4 → N_CLASSES). */
const MODEL_SIZES = [4, 5, 6, 5, 4, N_CLASSES] as const;
const LAYERS = VIS_SIZES.length;
const NAMES = ["in", "h1", "h2", "h3", "h4", "out"] as const;
const INPUT_TAGS = ["drip", "rain", "dusk", "hum"] as const;

/**
 * Semantic prototype partition over all 16 binary corners of [drip, rain, dusk, hum]:
 *   0: more_vram        (hum without drip: 0001, 0101, 0011)
 *   1: hand_drip        (drip daytime:     1000, 1001)
 *   2: vrc_afk          (rain + dusk:      0110, 0111)
 *   3: sleep_debt       (quiet / late:     0000, 0010)
 *   4: cat_on_keyboard  (rain daytime:     0100, 1100, 1101)
 *   5: late_night_fix   (drip+dusk+hum:    1011, 1111)
 *   6: gin_tonic        (drip+dusk, calm:  1010, 1110)
 */
const CORNER_CLASS = [3, 1, 4, 4, 3, 6, 2, 6, 0, 1, 0, 4, 0, 5, 2, 5] as const;

const IDLE_EVERY = 7.2;
const USER_HOLD = 18;
const TEACH_LR = 0.055;
const GRAD_CLIP = 2.0;
const BACKPROP_DUR = 0.86;
const LOSS_REVEAL_DUR = 0.54;
const STATUS_FADE_DUR = 0.24;

/** Visual synapse connecting layer l node i to visual slot j of layer l + 1. */
type VisEdge = { l: number; i: number; j: number; w: number };
type Carrier = { e: VisEdge; jitter: number; strength: number };
type Hit =
  | { kind: "node"; l: number; i: number }
  | { kind: "outbar"; i: number };
type PendingTeach = {
  targetSlot: number;
  targetName: string;
  lossBefore: number;
  lossAfter: number;
  prevDisplayedLoss: number | null;
};

const silu = (z: number) => z / (1 + Math.exp(-clamp(z, -12, 12)));
const dsilu = (z: number) => {
  const cz = clamp(z, -12, 12);
  const s = 1 / (1 + Math.exp(-cz));
  return s * (1 + cz * (1 - s));
};
const randn = (r: () => number) =>
  Math.sqrt(-2 * Math.log(Math.max(1e-7, r()))) * Math.cos(2 * Math.PI * r());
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

/**
 * Draw monospace text with a clipped per-character vertical letterpress roll
 * for glyphs that changed from `fromStr` to `toStr`, leaving unchanged glyphs anchored.
 */
function drawRolledText(
  ctx: CanvasRenderingContext2D,
  fromStr: string | null,
  toStr: string,
  x: number,
  y: number,
  align: "left" | "right",
  progress: number,
  baseAlpha: number,
  peakAlpha: number,
  travel: number,
  clipAbove: number,
  clipBelow: number,
): void {
  const n = toStr.length;
  const totalW = ctx.measureText(toStr).width;
  const startX = align === "right" ? x - totalW : x;
  const sameLen = fromStr !== null && fromStr.length === n;
  const clipW = fromStr !== null && !sameLen ? Math.max(totalW, ctx.measureText(fromStr).width) : totalW;
  const clipX = align === "right" ? x - clipW : x;

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.beginPath();
  ctx.rect(clipX - 2, y - clipAbove, clipW + 4, clipAbove + clipBelow);
  ctx.clip();

  // If the string length changed (e.g. 9.99 -> 10.01 or 09 -> 100), glide the old string out as a unit.
  if (fromStr !== null && !sameLen && progress < 0.72) {
    const outEase = 1 - Math.pow(1 - clamp(progress / 0.72, 0, 1), 3);
    const outA = baseAlpha * Math.pow(1 - progress / 0.72, 1.5);
    const oldX = align === "right" ? x - ctx.measureText(fromStr).width : x;
    ctx.fillStyle = ink(outA);
    ctx.fillText(fromStr, oldX, y - travel * outEase);
  }

  let changedIdx = 0;
  for (let idx = 0; idx < n; idx++) {
    const ch = toStr[idx];
    const oldCh = sameLen ? fromStr![idx] : null;
    if (ch === " " && (oldCh === " " || oldCh === null)) continue;
    const cx = startX + ctx.measureText(toStr.slice(0, idx)).width;

    if (oldCh === ch) {
      ctx.fillStyle = ink(baseAlpha);
      ctx.fillText(ch, cx, y);
      continue;
    }

    const delay = Math.min(0.24, changedIdx * 0.055);
    changedIdx++;
    const localU = clamp((progress - delay) / Math.max(0.01, 1 - delay), 0, 1);
    const ease = 1 - Math.pow(1 - localU, 3);
    const inkFlash = Math.sin(Math.min(1, localU * 1.25) * Math.PI);

    if (oldCh !== null && localU < 0.82) {
      const outA = baseAlpha * Math.pow(1 - localU / 0.82, 1.55);
      ctx.fillStyle = ink(outA);
      ctx.fillText(oldCh, cx, y - travel * ease);
    }

    const inA = lerp(0, baseAlpha, smooth(0, 0.32, localU)) + (peakAlpha - baseAlpha) * inkFlash;
    ctx.fillStyle = ink(inA);
    ctx.fillText(ch, cx, y + travel * (1 - ease));
  }
  ctx.restore();
}

export const forwardPass: Maker = (host) => {
  // 1. Initialize full 6-layer MLP weights with He (Kaiming) normal initialization.
  const initRng = rng(4217);
  const W: number[][][] = [];
  const B: number[][] = [];
  for (let l = 0; l < LAYERS - 1; l++) {
    const nIn = MODEL_SIZES[l];
    const nOut = MODEL_SIZES[l + 1];
    const std = Math.sqrt(2 / nIn);
    W.push(Array.from({ length: nIn }, () => Array.from({ length: nOut }, () => randn(initRng) * std)));
    B.push(new Array<number>(nOut).fill(0));
  }

  const muted: boolean[][] = VIS_SIZES.map((n) => new Array<boolean>(n).fill(false));

  /** Exact deterministic forward pass through W, B, SiLU, inverted dropout, and T = 1.0 Softmax. */
  function forward(x: readonly number[], applyDropout: boolean): {
    pre: Array<number[] | null>;
    rawAct: number[][];
    dropScale: number[];
    allProbs: number[];
  } {
    const pre: Array<number[] | null> = [null];
    const rawAct: number[][] = [x.map((v) => v * 2 - 1)];
    const dropScale: number[] = [1];

    for (let l = 0; l < LAYERS - 1; l++) {
      const prev = rawAct[l];
      const nIn = MODEL_SIZES[l];
      const nOut = MODEL_SIZES[l + 1];
      const z = B[l].slice();
      for (let i = 0; i < nIn; i++) {
        const a = prev[i];
        const wi = W[l][i];
        for (let j = 0; j < nOut; j++) z[j] += a * wi[j];
      }
      pre.push(z);

      if (l === LAYERS - 2) {
        const maxZ = Math.max(...z);
        const exps = z.map((v) => Math.exp(v - maxZ));
        const sumE = exps.reduce((a, b) => a + b, 0) || 1;
        rawAct.push(exps.map((v) => v / sumE));
        dropScale.push(1);
      } else {
        const layerMute = applyDropout ? muted[l + 1] : null;
        let active = nOut;
        if (layerMute) {
          active = 0;
          for (let j = 0; j < nOut; j++) if (!layerMute[j]) active++;
        }
        const scale = active > 0 ? nOut / active : 0;
        dropScale.push(scale);
        const next = new Array<number>(nOut);
        for (let j = 0; j < nOut; j++) {
          next[j] = layerMute && layerMute[j] ? 0 : silu(z[j]) * scale;
        }
        rawAct.push(next);
      }
    }

    return { pre, rawAct, dropScale, allProbs: rawAct[LAYERS - 1] };
  }

  // 2. Pre-train once at mount with AdamW + label-smoothed cross-entropy (ε = 0.20)
  //    so every input combination produces semantically meaningful, calibrated probabilities.
  {
    const trainSet = CORNER_CLASS.map((cls, mask) => ({
      x: [0, 1, 2, 3].map((k) => ((mask >> k) & 1 ? 0.9 : 0.1)),
      y: cls % N_CLASSES,
    }));
    const mW = W.map((mat) => mat.map((row) => new Array<number>(row.length).fill(0)));
    const vW = W.map((mat) => mat.map((row) => new Array<number>(row.length).fill(0)));
    const mB = B.map((vec) => new Array<number>(vec.length).fill(0));
    const vB = B.map((vec) => new Array<number>(vec.length).fill(0));
    const preLr = 0.055;
    const wd = 0.01;
    const smoothEps = 0.2;
    const invN = 1 / trainSet.length;

    for (let ep = 1; ep <= 110; ep++) {
      const gW = W.map((mat) => mat.map((row) => new Array<number>(row.length).fill(0)));
      const gB = B.map((vec) => new Array<number>(vec.length).fill(0));

      for (const sample of trainSet) {
        const { pre, rawAct, allProbs } = forward(sample.x, false);
        let delta = allProbs.map(
          (p, j) => (p - (j === sample.y ? 1 - smoothEps + smoothEps / N_CLASSES : smoothEps / N_CLASSES)) * invN,
        );
        for (let l = LAYERS - 2; l >= 0; l--) {
          const prev = rawAct[l];
          const nIn = MODEL_SIZES[l];
          const nOut = MODEL_SIZES[l + 1];
          const nextDelta = l > 0 ? new Array<number>(nIn).fill(0) : null;
          for (let j = 0; j < nOut; j++) gB[l][j] += delta[j];
          for (let i = 0; i < nIn; i++) {
            const a = prev[i];
            const wi = W[l][i];
            const gwi = gW[l][i];
            for (let j = 0; j < nOut; j++) {
              gwi[j] += a * delta[j];
              if (nextDelta) nextDelta[i] += wi[j] * delta[j];
            }
          }
          if (nextDelta) {
            const pz = pre[l]!;
            for (let i = 0; i < nIn; i++) nextDelta[i] *= dsilu(pz[i]);
            delta = nextDelta;
          }
        }
      }

      const bc1 = 1 - Math.pow(0.9, ep);
      const bc2 = 1 - Math.pow(0.999, ep);
      for (let l = 0; l < LAYERS - 1; l++) {
        for (let j = 0; j < MODEL_SIZES[l + 1]; j++) {
          const g = gB[l][j];
          mB[l][j] = 0.9 * mB[l][j] + 0.1 * g;
          vB[l][j] = 0.999 * vB[l][j] + 0.001 * g * g;
          B[l][j] -= (preLr * (mB[l][j] / bc1)) / (Math.sqrt(vB[l][j] / bc2) + 1e-8);
        }
        for (let i = 0; i < MODEL_SIZES[l]; i++) {
          for (let j = 0; j < MODEL_SIZES[l + 1]; j++) {
            const g = gW[l][i][j] + wd * W[l][i][j];
            mW[l][i][j] = 0.9 * mW[l][i][j] + 0.1 * g;
            vW[l][i][j] = 0.999 * vW[l][i][j] + 0.001 * g * g;
            W[l][i][j] -= (preLr * (mW[l][i][j] / bc1)) / (Math.sqrt(vW[l][i][j] / bc2) + 1e-8);
          }
        }
      }
    }
  }

  // 3. Build visual edge table (layers 0..3 static shape, layer 4 synced to the Top-3 displayed classes).
  const edges: VisEdge[] = [];
  const byLayer: VisEdge[][] = Array.from({ length: LAYERS - 1 }, () => []);
  for (let l = 0; l < LAYERS - 1; l++) {
    for (let i = 0; i < VIS_SIZES[l]; i++) {
      for (let j = 0; j < VIS_SIZES[l + 1]; j++) {
        const e: VisEdge = { l, i, j, w: 0 };
        edges.push(e);
        byLayer[l].push(e);
      }
    }
  }

  // Shuffled corner cycle so every visit & every "run pass" explores distinct semantic regions.
  const cornerOrder = Array.from({ length: 16 }, (_, i) => i);
  let cornerPos = Math.floor(Math.random() * 16);
  const sampleRng = rng(Math.floor(Math.random() * 100_000) + 101);
  for (let i = cornerOrder.length - 1; i > 0; i--) {
    const j = Math.floor(sampleRng() * (i + 1));
    const tmp = cornerOrder[i];
    cornerOrder[i] = cornerOrder[j];
    cornerOrder[j] = tmp;
  }

  function cornerToInputs(mask: number): number[] {
    return [0, 1, 2, 3].map((k) => {
      const high = ((mask >> k) & 1) === 1;
      return high ? 0.76 + sampleRng() * 0.2 : 0.06 + sampleRng() * 0.18;
    });
  }

  // Mutable runtime state.
  let inputs: number[] = cornerToInputs(cornerOrder[cornerPos]);
  let slotClasses: [number, number, number] = [0, 1, 2];
  let pinnedHeads = false;
  let rawAct: number[][] = MODEL_SIZES.map((n) => new Array<number>(n).fill(0));
  let visAct: number[][] = VIS_SIZES.map((n) => new Array<number>(n).fill(0));
  let prevVisAct: number[][] = VIS_SIZES.map((n) => new Array<number>(n).fill(0));
  let probs: [number, number, number] = [1 / 3, 1 / 3, 1 / 3];
  let prevProbs: [number, number, number] = [1 / 3, 1 / 3, 1 / 3];
  const shownProbs: [number, number, number] = [0, 0, 0];
  let hasArrived = false;

  const candidateName = (slot: number) => GUESSES[slotClasses[slot] % GUESSES.length];

  /** Pick Top-3 classes from full 7-class Softmax, ordered by class index for uniform slot balance & stability. */
  function selectTop3(allProbs: readonly number[]): [number, number, number] {
    const ranked = allProbs.map((p, cls) => ({ cls, p })).sort((a, b) => b.p - a.p).slice(0, 3);
    ranked.sort((a, b) => a.cls - b.cls);
    return [ranked[0].cls, ranked[1].cls, ranked[2].cls];
  }

  /** Sync visual edge weights from W (mapping layer 4 slots directly to their active class columns). */
  function syncVisEdges(): void {
    for (let l = 0; l < LAYERS - 1; l++) {
      for (const e of byLayer[l]) {
        const col = l === LAYERS - 2 ? slotClasses[e.j] : e.j;
        e.w = W[l][e.i][col];
      }
    }
  }

  /** Project raw model activations into [0, 1] ink intensities for rendering. */
  function buildVisAct(raw: readonly number[][], slotProbs: readonly number[]): number[][] {
    const out: number[][] = [inputs.slice()];
    for (let l = 1; l < LAYERS - 1; l++) {
      const layer = new Array<number>(VIS_SIZES[l]);
      for (let i = 0; i < VIS_SIZES[l]; i++) {
        layer[i] = muted[l][i] ? 0 : clamp(Math.tanh(Math.max(0, raw[l][i]) * 0.78), 0, 1);
      }
      out.push(layer);
    }
    out.push([slotProbs[0], slotProbs[1], slotProbs[2]]);
    return out;
  }

  // Animation timelines.
  let carriers: Carrier[] = [];
  let backCarriers: Carrier[] = [];
  let passAt = -100;
  let passLen = 1.45;
  let backAt = -100;
  let backTarget = -1;
  let trainSteps = 0;
  let typedTo = -1;
  let runs = 0;
  let lastUserAt = -100;
  let statusNote = "";
  let statusAt = -100;
  let statusUntil = -100;
  let hoverAt = -100;
  let lastLoss: number | null = null;
  const lossHistory: number[] = [];
  let pendingTeach: PendingTeach | null = null;
  let commitAt = -100;
  let commitFromLoss: number | null = null;
  let commitToLoss: number | null = null;
  let commitFromStep = 0;
  let commitPrefix = "";
  let commitValStr = "";
  let statusIsCommit = false;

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

    pos = VIS_SIZES.map((n, l) => {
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
      labelY: Math.min(h - 72, Math.round(cy + ((VIS_SIZES[2] - 1) / 2) * gap + 34)),
      noteY: h - 46,
      ruleY: h - 29,
      baseY: h - 12,
      barX,
      barW,
    };
  }
  rebuildLayout();

  /** Pick the strongest active synapses per layer for the ink-silk pulse wave. */
  function buildCarriers(curVis: readonly number[][]): Carrier[] {
    const out: Carrier[] = [];
    for (let l = 0; l < LAYERS - 1; l++) {
      const scored = byLayer[l]
        .filter((e) => !(l > 0 && muted[l][e.i]) && !(l + 1 < LAYERS - 1 && muted[l + 1][e.j]))
        .map((e) => {
          const s = Math.abs(e.w) * (0.2 + curVis[l][e.i]) * (0.2 + curVis[l + 1][e.j]);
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

  function startForward(crisp: boolean, startAt = host.now(), keepHeads = false): void {
    prevProbs = probs.slice() as [number, number, number];
    prevVisAct = visAct.map((layer) => layer.slice());
    const res = forward(inputs, true);
    rawAct = res.rawAct;
    if (!keepHeads && !pinnedHeads) {
      slotClasses = selectTop3(res.allProbs);
    }
    probs = [res.allProbs[slotClasses[0]], res.allProbs[slotClasses[1]], res.allProbs[slotClasses[2]]];
    syncVisEdges();
    visAct = buildVisAct(rawAct, probs);
    carriers = buildCarriers(visAct);
    runs++;
    passAt = startAt;
    passLen = crisp ? 1.15 : 1.95;
    typedTo = -1;
    host.wake();
  }

  /** Commit a queued backprop loss / step update once the confirmation wave lands (or on interruption). */
  function commitPending(at: number, updateStatus: boolean): void {
    const p = pendingTeach;
    if (!p) return;
    pendingTeach = null;
    trainSteps++;
    if (lossHistory.length === 0) lossHistory.push(p.lossBefore);
    lossHistory.push(p.lossAfter);
    if (lossHistory.length > 16) lossHistory.shift();
    lastLoss = p.lossAfter;

    commitAt = at;
    commitFromLoss = p.prevDisplayedLoss;
    commitToLoss = p.lossAfter;
    commitFromStep = trainSteps - 1;

    if (updateStatus) {
      commitPrefix = `backprop · ${p.targetName} · loss ${p.lossBefore.toFixed(2)} `;
      commitValStr = p.lossAfter.toFixed(2);
      statusNote = `${commitPrefix}→ ${commitValStr}`;
      statusAt = at;
      statusUntil = at + 7.5;
      statusIsCommit = true;
    }
  }

  /** Sample the next distinct semantic input region with continuous jitter. */
  function sampleInputs(): void {
    const prevWin = slotClasses[probs.indexOf(Math.max(...probs))];
    for (let tries = 0; tries < 16; tries++) {
      cornerPos = (cornerPos + 1) % cornerOrder.length;
      const mask = cornerOrder[cornerPos];
      if (CORNER_CLASS[mask] % N_CLASSES !== prevWin || tries === 15) {
        inputs = cornerToInputs(mask);
        break;
      }
    }
    pinnedHeads = false;
    statusUntil = 0;
    statusIsCommit = false;
  }

  /** Real 1-step cross-entropy backpropagation toward target visual output slot k. */
  function teach(targetSlot: number): void {
    const now = host.now();
    // If another backprop is already in flight, commit its weight step cleanly before queueing the next.
    if (pendingTeach) commitPending(now, false);
    lastUserAt = now;
    pinnedHeads = true;
    const targetCls = slotClasses[targetSlot];

    const before = forward(inputs, true);
    const lossBefore = -Math.log(Math.max(1e-4, before.allProbs[targetCls]));

    // Exact analytical cross-entropy + T = 1.0 Softmax gradient: dL / dz_out = p - one_hot(target).
    let delta = before.allProbs.map((p, j) => p - (j === targetCls ? 1 : 0));
    const gW = W.map((mat) => mat.map((row) => new Array<number>(row.length).fill(0)));
    const gB = B.map((vec) => new Array<number>(vec.length).fill(0));
    let gradNorm2 = 0;

    for (let l = LAYERS - 2; l >= 0; l--) {
      const prev = before.rawAct[l];
      const nIn = MODEL_SIZES[l];
      const nOut = MODEL_SIZES[l + 1];
      const nextDelta = l > 0 ? new Array<number>(nIn).fill(0) : null;

      for (let j = 0; j < nOut; j++) {
        gB[l][j] = delta[j];
        gradNorm2 += delta[j] * delta[j];
      }
      for (let i = 0; i < nIn; i++) {
        const a = prev[i];
        const wi = W[l][i];
        const gwi = gW[l][i];
        for (let j = 0; j < nOut; j++) {
          const g = a * delta[j];
          gwi[j] = g;
          gradNorm2 += g * g;
          if (nextDelta) nextDelta[i] += wi[j] * delta[j];
        }
      }

      if (nextDelta) {
        const pz = before.pre[l]!;
        const sc = before.dropScale[l];
        for (let i = 0; i < nIn; i++) {
          nextDelta[i] = muted[l][i] ? 0 : nextDelta[i] * dsilu(pz[i]) * sc;
        }
        delta = nextDelta;
      }
    }

    // Global L2 gradient clipping + SGD step across all 5 weight matrices and biases.
    const clip = Math.min(1, GRAD_CLIP / Math.max(1e-8, Math.sqrt(gradNorm2)));
    for (let l = 0; l < LAYERS - 1; l++) {
      for (let j = 0; j < MODEL_SIZES[l + 1]; j++) {
        B[l][j] -= TEACH_LR * gB[l][j] * clip;
      }
      for (let i = 0; i < MODEL_SIZES[l]; i++) {
        for (let j = 0; j < MODEL_SIZES[l + 1]; j++) {
          W[l][i][j] -= TEACH_LR * gW[l][i][j] * clip;
        }
      }
    }

    // Score visual edges by their exact gradient magnitudes for the backward wave animation.
    backCarriers = [];
    for (let l = 0; l < LAYERS - 1; l++) {
      const scored = byLayer[l]
        .filter((e) => !(l > 0 && muted[l][e.i]) && !(l + 1 < LAYERS - 1 && muted[l + 1][e.j]))
        .map((e) => {
          const col = l === LAYERS - 2 ? slotClasses[e.j] : e.j;
          return { e, mag: Math.abs(gW[l][e.i][col]) };
        })
        .sort((a, b) => b.mag - a.mag)
        .slice(0, l === LAYERS - 2 ? 4 : 5);
      const peak = scored[0]?.mag || 1;
      scored.forEach(({ e, mag }, idx) => {
        const jitter = ((idx * 29 + e.i * 11 + e.j * 5) % 9) / 9 - 0.5;
        backCarriers.push({ e, jitter: jitter * 0.14, strength: clamp(mag / peak, 0.4, 1) });
      });
    }

    const after = forward(inputs, true);
    const lossAfter = -Math.log(Math.max(1e-4, after.allProbs[targetCls]));
    const targetName = candidateName(targetSlot);

    pendingTeach = {
      targetSlot,
      targetName,
      lossBefore,
      lossAfter,
      prevDisplayedLoss: lastLoss,
    };

    backAt = now;
    backTarget = targetSlot;
    statusNote = `backprop · ${targetName} · loss ${lossBefore.toFixed(2)}`;
    statusAt = now;
    statusUntil = now + 7.5;
    statusIsCommit = false;
    if (host.audible()) sound.play("mark");

    // Defer loss/step/status reveal until the backward + confirmation forward wave arrives at `out`.
    if (host.reduced()) {
      commitPending(now, true);
      startForward(true, now, true);
    } else {
      startForward(true, now + BACKPROP_DUR * 0.92, true);
    }
  }

  function countMuted(): number {
    let n = 0;
    for (let l = 1; l < LAYERS - 1; l++) {
      for (let i = 0; i < VIS_SIZES[l]; i++) if (muted[l][i]) n++;
    }
    return n;
  }

  function hitTest(p: Point): Hit | null {
    let best: Hit | null = null;
    let bestDist = 11.5;
    for (let l = 0; l < LAYERS; l++) {
      for (let i = 0; i < VIS_SIZES[l]; i++) {
        const q = pos[l][i];
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d < bestDist) {
          bestDist = d;
          best = { kind: "node", l, i };
        }
      }
    }
    if (best) return best;

    for (let i = 0; i < outBars.length; i++) {
      const b = outBars[i];
      if (p.x >= b.x - 4 && p.x <= b.x + b.w + 2 && p.y >= b.y && p.y <= b.y + b.h) {
        return { kind: "outbar", i };
      }
    }
    return null;
  }

  /** Determine if an edge lies on the receptive field of the currently hovered node. */
  function isFocusEdge(e: VisEdge): boolean {
    if (!hover) return false;
    if (hover.kind === "outbar") {
      return e.l === LAYERS - 2 && e.j === hover.i;
    }
    return (e.l === hover.l && e.i === hover.i) || (e.l === hover.l - 1 && e.j === hover.i);
  }

  function hoverHint(): string {
    if (!hover) return "";
    const displayProbs = pendingTeach ? prevProbs : probs;
    if (hover.kind === "outbar") {
      const ce = -Math.log(Math.max(1e-4, displayProbs[hover.i]));
      return `out:${candidateName(hover.i)} · L=${ce.toFixed(2)} · click to teach`;
    }
    const { l, i } = hover;
    if (l === 0) {
      const label = INPUT_TAGS[i] ?? `x${i}`;
      return `in:${label} ${inputs[i].toFixed(2)} · click to toggle`;
    }
    if (l === LAYERS - 1) {
      const ce = -Math.log(Math.max(1e-4, displayProbs[i]));
      return `out:${candidateName(i)} · L=${ce.toFixed(2)} · click to teach`;
    }
    if (muted[l][i]) return `${NAMES[l]}:${i + 1} dropped · click to restore`;
    const v = rawAct[l][i];
    return `${NAMES[l]}:${i + 1} silu ${v >= 0 ? "+" : ""}${v.toFixed(2)} · click to drop`;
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
        if (pendingTeach) commitPending(t, false);
        sampleInputs();
        startForward(false, t);
      }

      const fwdElapsed = t - passAt;
      const front = still ? LAYERS : fwdElapsed < 0 ? -1 : (fwdElapsed / passLen) * (LAYERS - 0.35) - 0.25;
      const done = front >= LAYERS - 1;
      if (done || still) {
        hasArrived = true;
        if (pendingTeach) commitPending(t, true);
      }

      const revealElapsed = t - commitAt;
      const inReveal = !still && revealElapsed >= 0 && revealElapsed < LOSS_REVEAL_DUR;
      const revealU = inReveal ? clamp(revealElapsed / LOSS_REVEAL_DUR, 0, 1) : 1;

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
      const nodeAct = inBack && pendingTeach ? prevVisAct : visAct;
      const outNodeProbs = inBack && pendingTeach ? prevProbs : probs;
      const outNodeBestIdx = outNodeProbs.indexOf(Math.max(...outNodeProbs));
      for (let l = 0; l < LAYERS; l++) {
        for (let i = 0; i < VIS_SIZES[l]; i++) {
          const p = pos[l][i];
          const rad = l === 0 || l === LAYERS - 1 ? 4.4 : 3.7;
          const isMuted = l > 0 && l < LAYERS - 1 && muted[l][i];
          const isHovered =
            (hover?.kind === "node" && hover.l === l && hover.i === i) ||
            (hover?.kind === "outbar" && l === LAYERS - 1 && hover.i === i);

          const lit = inBack ? 1 : smooth(l - 0.14, l + 0.22, front);
          let fill = isMuted ? 0 : nodeAct[l][i] * lit;
          if (l === LAYERS - 1) {
            fill = i === outNodeBestIdx ? Math.max(0.55, outNodeProbs[i]) * lit : outNodeProbs[i] * 0.72 * lit;
          }

          if (!still && !isMuted) {
            const arriveF = front - l;
            if (!inBack && arriveF > 0 && arriveF < 0.85 && visAct[l][i] > 0.42) {
              const rk = arriveF / 0.85;
              ctx.beginPath();
              ctx.arc(p.x, p.y, rad + 1 + rk * 5.8, 0, Math.PI * 2);
              ctx.lineWidth = 0.65 * (1 - rk);
              ctx.strokeStyle = ink(0.36 * (1 - rk) * (1 - rk) * visAct[l][i]);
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
        for (let i = 0; i < VIS_SIZES[0]; i++) {
          const p = pos[0][i];
          const active = inputs[i] > 0.5;
          const isHov = hover?.kind === "node" && hover.l === 0 && hover.i === i;
          ctx.fillStyle = ink(isHov ? 0.85 : active ? 0.56 : 0.28);
          ctx.fillText(INPUT_TAGS[i], p.x - 9, p.y + 0.5);
        }
        ctx.textBaseline = "alphabetic";
      }

      // 8. Right-side live Top-3 Softmax readout tied directly to the 3 active class heads.
      const numW = 22;
      const trackW = Math.max(28, layout.barW - numW - 4);
      for (let i = 0; i < VIS_SIZES[LAYERS - 1]; i++) {
        const node = pos[LAYERS - 1][i];
        const bx = layout.barX;
        const pVal = clamp(shownProbs[i], 0, 1);
        const winner = i === bestIdx && (done || still);
        const isHov =
          (hover?.kind === "outbar" && hover.i === i) ||
          (hover?.kind === "node" && hover.l === LAYERS - 1 && hover.i === i);
        const isTaught = inBack && i === backTarget;

        ctx.beginPath();
        ctx.moveTo(node.x + 6, node.y);
        ctx.lineTo(bx - 3, node.y);
        ctx.lineWidth = winner || isHov ? 0.65 : 0.4;
        ctx.strokeStyle = ink(winner || isHov ? 0.42 : 0.16);
        ctx.stroke();

        ctx.font = typeFont(layout.compact ? 7.2 : 7.6, winner || isTaught ? "bold" : "");
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = ink(isHov || isTaught ? 0.92 : winner ? 0.84 : 0.44);
        ctx.fillText(candidateName(i), bx, node.y - 2.5);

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

      // 9. Layer column labels + right-aligned Top-3 Softmax caption.
      ctx.font = typeFont(7.5);
      ctx.fillStyle = ink(0.46);
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      for (let l = 0; l < LAYERS; l++) {
        ctx.fillText(NAMES[l], pos[l][0].x, layout.labelY);
      }
      ctx.textAlign = "right";
      ctx.fillStyle = ink(0.4);
      ctx.fillText(layout.compact ? "top-3" : "top-3 p(y|x)", w, layout.labelY);

      // 10. Quiet contextual interaction / training note + live loss sparkline above the bottom hairline.
      const hovText = hoverHint();
      const mutedN = countMuted();
      const hasStatus = t < statusUntil && (!!statusNote || pendingTeach !== null);
      const showStatus = hasStatus && (!hovText || statusAt >= hoverAt);
      const pendingStatus = showStatus && pendingTeach !== null;
      const statusElapsed = t - statusAt;
      const inStatusFade =
        !still &&
        showStatus &&
        (!statusIsCommit || pendingTeach !== null) &&
        statusElapsed >= 0 &&
        statusElapsed < STATUS_FADE_DUR;

      let quietLine = "";
      if (pendingStatus && pendingTeach) {
        quietLine = `backprop · ${pendingTeach.targetName} · loss ${pendingTeach.lossBefore.toFixed(2)}`;
      } else if (showStatus) {
        quietLine = statusNote;
      } else if (hovText) {
        quietLine = hovText;
      } else if (mutedN > 0) {
        quietLine = `${mutedN} hidden node${mutedN > 1 ? "s" : ""} dropped · inverted scale active`;
      } else {
        quietLine = layout.compact
          ? "tap node to toggle or drop · tap output to teach"
          : "click input to toggle · hidden to drop · output to teach";
      }

      ctx.font = typeFont(7.2);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      let leftOccupiedW = ctx.measureText(quietLine).width;

      if (showStatus && !pendingTeach && statusIsCommit && inReveal) {
        // Keep the pre-update prefix steady and roll `→ lossAfter` in with fresh ink + fading hairline underscore.
        ctx.fillStyle = ink(0.58);
        ctx.fillText(commitPrefix, 0, layout.noteY);
        const px = ctx.measureText(commitPrefix).width;
        const suffixText = `→ ${commitValStr}`;
        drawRolledText(ctx, null, suffixText, px, layout.noteY, "left", revealU, 0.58, 0.92, 6.8, 8.2, 2.6);

        const arrowW = ctx.measureText("→ ").width;
        const valW = ctx.measureText(commitValStr).width;
        const lineDraw = smooth(0.1, 0.5, revealU);
        const lineFade = 1 - smooth(0.55, 1.0, revealU);
        if (lineDraw > 0 && lineFade > 0.01) {
          ctx.beginPath();
          ctx.moveTo(px + arrowW, layout.noteY + 2.2);
          ctx.lineTo(px + arrowW + valW * lineDraw, layout.noteY + 2.2);
          ctx.lineWidth = 0.65;
          ctx.strokeStyle = ink(0.46 * lineFade);
          ctx.stroke();
        }
      } else if (inStatusFade) {
        const sfU = clamp(statusElapsed / STATUS_FADE_DUR, 0, 1);
        const sfEase = 1 - Math.pow(1 - sfU, 3);
        const sfAlpha = 0.58 * sfEase + 0.16 * Math.sin(sfU * Math.PI);
        ctx.save();
        ctx.beginPath();
        ctx.rect(-2, layout.noteY - 9, w + 4, 12.5);
        ctx.clip();
        ctx.fillStyle = ink(sfAlpha);
        ctx.fillText(quietLine, 0, layout.noteY + 3.5 * (1 - sfEase));
        ctx.restore();
      } else {
        ctx.fillStyle = ink(showStatus || hovText ? 0.58 : 0.32);
        ctx.fillText(quietLine, 0, layout.noteY);
      }

      if (pendingStatus && !still) {
        // Three quiet rippling ink dots while backprop & verification pass travel through the network.
        for (let d = 0; d < 3; d++) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 7.2 - d * 1.15);
          ctx.beginPath();
          ctx.arc(leftOccupiedW + 4.5 + d * 3.4, layout.noteY - 2.1, 0.72, 0, Math.PI * 2);
          ctx.fillStyle = ink(0.16 + 0.44 * pulse * pulse);
          ctx.fill();
        }
        leftOccupiedW += 15;
      }

      if (lastLoss !== null) {
        const lossValStr = lastLoss.toFixed(2);
        const lossLabel = `L ${lossValStr}`;
        const labelW = ctx.measureText(lossLabel).width;
        const sparkW = lossHistory.length >= 2 && !layout.compact ? 26 : 0;
        const sparkGap = sparkW > 0 ? 5 : 0;
        if (leftOccupiedW + sparkW + sparkGap + labelW + 10 < w) {
          if (inReveal && commitToLoss !== null) {
            const toVal = commitToLoss.toFixed(2);
            const fromVal = commitFromLoss !== null ? commitFromLoss.toFixed(2) : null;
            const valW = ctx.measureText(toVal).width;
            ctx.textAlign = "right";
            ctx.fillStyle = ink(fromVal === null ? 0.5 * smooth(0, 0.4, revealU) : 0.5);
            ctx.fillText("L ", w - valW, layout.noteY);
            drawRolledText(ctx, fromVal, toVal, w, layout.noteY, "right", revealU, 0.5, 0.88, 7.2, 8.2, 2.6);
          } else {
            ctx.textAlign = "right";
            ctx.fillStyle = ink(0.5);
            ctx.fillText(lossLabel, w, layout.noteY);
          }

          if (sparkW > 0) {
            const sx0 = w - labelW - sparkGap - sparkW;
            const sy0 = layout.noteY - 6.8;
            const sh = 7.2;
            const maxL = Math.max(0.5, ...lossHistory);
            const minL = Math.min(0, ...lossHistory);
            const span = Math.max(0.25, maxL - minL);
            const nPts = lossHistory.length;
            const ptAt = (k: number): Point => ({
              x: sx0 + (k / (nPts - 1)) * sparkW,
              y: sy0 + (1 - (lossHistory[k] - minL) / span) * sh,
            });
            const segEase = inReveal ? 1 - Math.pow(1 - clamp(revealU / 0.72, 0, 1), 3) : 1;
            const prevPt = ptAt(nPts - 2);
            const endPt = ptAt(nPts - 1);
            const tipX = lerp(prevPt.x, endPt.x, segEase);
            const tipY = lerp(prevPt.y, endPt.y, segEase);

            ctx.beginPath();
            for (let k = 0; k < nPts - 1; k++) {
              const pt = ptAt(k);
              if (k === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            }
            ctx.lineTo(tipX, tipY);
            ctx.lineWidth = 0.75;
            ctx.strokeStyle = ink(0.42);
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(tipX, tipY, 1.25, 0, Math.PI * 2);
            ctx.fillStyle = ink(inReveal ? 0.65 + 0.25 * (1 - revealU) : 0.65);
            ctx.fill();

            if (inReveal && revealU > 0.14) {
              const rk = clamp((revealU - 0.14) / 0.86, 0, 1);
              ctx.beginPath();
              ctx.arc(tipX, tipY, 1.4 + rk * 4.2, 0, Math.PI * 2);
              ctx.lineWidth = 0.6 * (1 - rk);
              ctx.strokeStyle = ink(0.45 * (1 - rk) * (1 - rk));
              ctx.stroke();
            }
          }
        }
      }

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
      const shownRuns = pendingTeach && inBack ? Math.max(1, runs - 1) : runs;
      const passPart = `${site.huggingface.pass} ${String(shownRuns).padStart(2, "0")}`;
      if (trainSteps > 0) {
        if (inReveal) {
          const tailStr = ` · ${passPart}`;
          const newStepStr = String(trainSteps).padStart(2, "0");
          if (commitFromStep === 0) {
            ctx.fillText(passPart, w, layout.baseY);
            const passW = ctx.measureText(passPart).width;
            drawRolledText(ctx, null, `step ${newStepStr} · `, w - passW, layout.baseY, "right", revealU, 0.5, 0.85, 8.2, 9.5, 3.0);
          } else {
            ctx.fillText(tailStr, w, layout.baseY);
            const tailW = ctx.measureText(tailStr).width;
            const stepW = ctx.measureText(newStepStr).width;
            const oldStepStr = String(commitFromStep).padStart(2, "0");
            ctx.fillText("step ", w - tailW - stepW, layout.baseY);
            drawRolledText(ctx, oldStepStr, newStepStr, w - tailW, layout.baseY, "right", revealU, 0.5, 0.88, 8.2, 9.5, 3.0);
          }
        } else {
          ctx.fillText(`step ${String(trainSteps).padStart(2, "0")} · ${passPart}`, w, layout.baseY);
        }
      } else {
        ctx.fillText(passPart, w, layout.baseY);
      }

      if (still) return null;
      if (inBack || !done || shown < verdict.length || barsMoving || humActive || inReveal || inStatusFade || pendingTeach !== null) {
        return 0;
      }

      const idleSince = t - (passAt + passLen);
      const waitIdle = (userQuiet ? IDLE_EVERY : USER_HOLD) - (t - passAt);
      let waitHum = 1.2 - idleSince;
      if (waitHum <= 0) {
        const period = 3.4;
        const into = (idleSince - 1.2) % period;
        waitHum = period - into;
      }
      return Math.max(40, Math.round(Math.min(Math.max(0.05, waitIdle), Math.max(0.05, waitHum)) * 1000));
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
        if (h) hoverAt = host.now();
        host.canvas.style.cursor = h ? "pointer" : "default";
        host.wake();
      }

      if (kind !== "down") return;

      const now = host.now();
      if (!h) {
        if (pendingTeach) commitPending(now, false);
        lastUserAt = now;
        sampleInputs();
        startForward(true, now);
        if (host.audible()) sound.play("pop");
        return;
      }

      if (h.kind === "outbar" || (h.kind === "node" && h.l === LAYERS - 1)) {
        teach(h.i);
        return;
      }

      if (h.l === 0) {
        // Toggle input node cleanly between strong (0.90) and quiet (0.10) and recompute Top-3.
        if (pendingTeach) commitPending(now, false);
        lastUserAt = now;
        pinnedHeads = false;
        inputs[h.i] = inputs[h.i] > 0.5 ? 0.1 : 0.9;
        statusNote = `in:${INPUT_TAGS[h.i]} → ${inputs[h.i] > 0.5 ? "high" : "low"}`;
        statusAt = now;
        statusUntil = now + 4.5;
        statusIsCommit = false;
        if (host.audible()) sound.play("pop");
        startForward(true, now);
        return;
      }

      // Toggle hidden node inverted Dropout ("×").
      if (pendingTeach) commitPending(now, false);
      lastUserAt = now;
      muted[h.l][h.i] = !muted[h.l][h.i];
      statusNote = muted[h.l][h.i]
        ? `dropped ${NAMES[h.l]}:${h.i + 1} · inverted scale active`
        : `restored ${NAMES[h.l]}:${h.i + 1}`;
      statusAt = now;
      statusUntil = now + 5;
      statusIsCommit = false;
      if (host.audible()) sound.play("pop");
      startForward(true, now, pinnedHeads);
    },
    act(name) {
      if (name === "pass") {
        const now = host.now();
        if (pendingTeach) commitPending(now, false);
        lastUserAt = now;
        sampleInputs();
        startForward(true, now);
      }
    },
    rest() {
      let dirty = false;
      if (hover) {
        hover = null;
        host.canvas.style.cursor = "";
        dirty = true;
      }
      if (pendingTeach) {
        commitPending(host.now(), true);
        commitAt = -100;
        statusAt = -100;
        dirty = true;
      } else if (host.now() - commitAt < LOSS_REVEAL_DUR) {
        commitAt = -100;
        dirty = true;
      }
      return dirty;
    },
  };
};
