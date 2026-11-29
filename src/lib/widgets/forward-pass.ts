/**
 * Page 05 · Hugging Face — a six-layer network as a fine line drawing. Now
 * and then a wave of ink runs through it from left to right; hovering an
 * input, a click, or "run pass" sends one at once, and the guess it ends on
 * is typed out below.
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { clamp, ink, lerp, rng, smooth, typeFont, type Maker } from "./runtime";

const SIZES = [5, 7, 8, 7, 5, 3];
const LAYERS = SIZES.length;
const NAMES = ["in", "h1", "h2", "h3", "h4", "out"];
const GUESSES = site.huggingface.guesses;
const IDLE_EVERY = 6.5;

type Edge = { l: number; i: number; j: number; w: number };

export const forwardPass: Maker = (host) => {
  const r = rng(6021);
  // Fixed weights: the same network on every visit.
  const edges: Edge[] = [];
  for (let l = 0; l < LAYERS - 1; l++) {
    for (let i = 0; i < SIZES[l]; i++) {
      for (let j = 0; j < SIZES[l + 1]; j++) edges.push({ l, i, j, w: r() * 2 - 1 });
    }
  }
  let act: number[][] = SIZES.map((n) => new Array<number>(n).fill(0));
  let carriers: Edge[] = [];
  let guess = "";
  let score = 0;
  let passAt = -100;
  let passLen = 1.5;
  let typedTo = -1;
  let hoverNode = -1;
  let runs = 0;
  let box = { w: 352, h: 286 };

  const nodeAt = (l: number, i: number) => {
    const top = 26;
    const bottom = box.h - 62;
    const gap = Math.min(28, (bottom - top) / 8);
    return {
      x: lerp(20, box.w - 20, l / (LAYERS - 1)),
      y: (top + bottom) / 2 + (i - (SIZES[l] - 1) / 2) * gap,
    };
  };

  function run(pinned: number, crisp: boolean): void {
    const rr = rng(1009 + runs++ * 7919 + (pinned + 1) * 31);
    const next: number[][] = [];
    next.push(Array.from({ length: SIZES[0] }, (_, i) => (i === pinned ? 1 : rr() < 0.55 ? 0.25 + rr() * 0.75 : rr() * 0.2)));
    for (let l = 0; l < LAYERS - 1; l++) {
      const sums = new Array<number>(SIZES[l + 1]).fill(0);
      for (const e of edges) if (e.l === l) sums[e.j] += e.w * next[l][e.i];
      const peak = Math.max(0.001, ...sums.map((v) => Math.abs(v)));
      next.push(sums.map((v) => clamp(0.5 + (v / peak) * 0.62, 0, 1)));
    }
    act = next;
    // Ink travels along the strongest connections of each layer.
    carriers = [];
    for (let l = 0; l < LAYERS - 1; l++) {
      carriers.push(
        ...edges
          .filter((e) => e.l === l)
          .sort((a, b) => Math.abs(b.w) * act[l][b.i] * act[l + 1][b.j] - Math.abs(a.w) * act[l][a.i] * act[l + 1][a.j])
          .slice(0, 7),
      );
    }
    guess = GUESSES[Math.floor(rr() * GUESSES.length)];
    score = 0.86 + rr() * 0.11;
    passAt = host.now();
    passLen = crisp ? 1.25 : 2.3;
    typedTo = -1;
    host.wake();
  }

  return {
    resize(d) {
      box = { w: d.w, h: d.h };
    },
    frame({ ctx, w, h }, t) {
      const still = host.reduced();
      if (!guess) run(-1, false);
      if (!still && t - passAt > IDLE_EVERY) run(-1, false);
      // The front of the wave, in layers: 0 at the inputs, LAYERS − 1 at the outputs.
      const front = still ? LAYERS : ((t - passAt) / passLen) * (LAYERS - 0.4) - 0.3;
      const done = front >= LAYERS - 1;

      ctx.textBaseline = "alphabetic";
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "left";
      ctx.fillText(site.huggingface.head, 0, 10);
      ctx.textAlign = "right";
      ctx.fillText(site.huggingface.shape, w, 10);

      // Every connection, as a hairline.
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = ink(0.13);
      ctx.beginPath();
      for (const e of edges) {
        const a = nodeAt(e.l, e.i);
        const b = nodeAt(e.l + 1, e.j);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();

      // The connections that carry this pass, and the ink running along them.
      for (const e of carriers) {
        const a = nodeAt(e.l, e.i);
        const b = nodeAt(e.l + 1, e.j);
        const k = clamp(front - e.l, 0, 1);
        if (k <= 0) continue;
        const settle = still ? 1 : 1 - 0.55 * smooth(1.2, 3.5, front - e.l);
        ctx.strokeStyle = ink(0.4 * settle);
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(lerp(a.x, b.x, k), lerp(a.y, b.y, k));
        ctx.stroke();
        if (k < 1) {
          ctx.fillStyle = ink(0.9);
          ctx.beginPath();
          ctx.arc(lerp(a.x, b.x, k), lerp(a.y, b.y, k), 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Nodes: an open ring, filled as far as the node fires.
      const best = act[LAYERS - 1].indexOf(Math.max(...act[LAYERS - 1]));
      for (let l = 0; l < LAYERS; l++) {
        for (let i = 0; i < SIZES[l]; i++) {
          const p = nodeAt(l, i);
          const rad = l === 0 || l === LAYERS - 1 ? 4.6 : 4;
          const lit = smooth(l - 0.12, l + 0.22, front);
          let fill = act[l][i] * lit;
          if (l === LAYERS - 1) fill = i === best ? lit : fill * 0.25;
          // Lines stop at the ring: an unfired node is bare paper.
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
          ctx.globalCompositeOperation = "destination-out";
          ctx.fillStyle = "#000";
          ctx.fill();
          ctx.globalCompositeOperation = "source-over";
          ctx.fillStyle = ink(0.04 + 0.84 * fill * fill);
          ctx.fill();
          ctx.lineWidth = l === 0 && i === hoverNode ? 1.3 : 0.75;
          ctx.strokeStyle = ink(0.78);
          ctx.stroke();
        }
      }

      const labelY = h - 44;
      ctx.font = typeFont(7.5);
      ctx.fillStyle = ink(0.46);
      ctx.textAlign = "center";
      for (let l = 0; l < LAYERS; l++) ctx.fillText(NAMES[l], nodeAt(l, 0).x, labelY);

      // The guess, typed once the wave is through.
      const base = h - 12;
      ctx.fillStyle = ink(0.16);
      ctx.fillRect(0, base - 17, w, 0.5);
      const line = `${site.huggingface.guess} → ${guess} (${score.toFixed(2)})`;
      const since = t - passAt - passLen * 0.92;
      const shown = still ? line.length : done ? clamp(Math.floor(since * 46), 0, line.length) : 0;
      if (shown > typedTo && shown > 0 && shown < line.length) sound.play("key");
      typedTo = shown;
      ctx.font = typeFont(10.5);
      ctx.textAlign = "left";
      ctx.fillStyle = ink(0.72);
      ctx.fillText(done ? line.slice(0, shown) : site.huggingface.thinking, 0, base);
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "right";
      ctx.fillText(`${site.huggingface.pass} ${String(runs).padStart(2, "0")}`, w, base);

      if (still) return null;
      if (!done || shown < line.length) return 0;
      return Math.max(40, (IDLE_EVERY - (t - passAt)) * 1000);
    },
    pointer(kind, p) {
      if (kind === "leave") {
        hoverNode = -1;
        host.wake();
        return;
      }
      let over = -1;
      for (let i = 0; i < SIZES[0]; i++) {
        const n = nodeAt(0, i);
        if (Math.hypot(p.x - n.x, p.y - n.y) < 11) over = i;
      }
      if (kind === "down") run(over, true);
      else if (over !== hoverNode && over >= 0) run(over, true);
      if (over !== hoverNode) {
        hoverNode = over;
        host.wake();
      }
    },
    act(name) {
      if (name === "pass") run(-1, true);
    },
  };
};
