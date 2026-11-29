/**
 * Cylindrical page curl, in the canonical frame of the turning leaf:
 * x is the distance from the spine (0 .. W), y runs down the page (0 .. H),
 * units are logical page units (the 420 × 588 design grid).
 *
 * A curl is a fold line (point F, unit normal N pointing at the free edge)
 * and a radius R. Paper with d = dot(p − F, N) ≤ 0 lies flat; 0 < d < πR
 * wraps around a cylinder of radius R; beyond πR it lies flipped at 2R.
 * The vertex shader (shaders.ts) applies the same mapping.
 */

export type Vec = { x: number; y: number };
export type Fold = { fx: number; fy: number; nx: number; ny: number; r: number };

const PI = Math.PI;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Keep the dragged point P where the grabbed point G can physically reach:
 * paper is attached along the spine, so P can be no farther from either end
 * of the spine than G is.
 */
function constrain(W: number, H: number, G: Vec, P: Vec): Vec {
  const rTop = Math.hypot(G.x, G.y);
  const rBot = Math.hypot(G.x, H - G.y);
  let x = P.x;
  let y = P.y;
  for (let i = 0; i < 6; i++) {
    let dx = x;
    let dy = y;
    let d = Math.hypot(dx, dy);
    if (d > rTop) {
      x = (dx / d) * rTop;
      y = (dy / d) * rTop;
    }
    dx = x;
    dy = y - H;
    d = Math.hypot(dx, dy);
    if (d > rBot) {
      x = (dx / d) * rBot;
      y = H + (dy / d) * rBot;
    }
  }
  return { x, y };
}

/**
 * Fold line for "grabbed point G is held at P" with curl radius R. The fold
 * is shifted towards the spine by πR/2 so that G lands exactly under P once
 * it has rolled over the cylinder. Returns null when nothing is lifted.
 */
export function solveFold(W: number, H: number, G: Vec, Pin: Vec, Rin: number): { fold: Fold | null; P: Vec; t: number } {
  const P = constrain(W, H, G, Pin);
  const vx = G.x - P.x;
  const vy = G.y - P.y;
  const len = Math.hypot(vx, vy);
  const t = clamp((W - P.x) / (2 * W), 0, 1);
  if (len < 1e-3) return { fold: null, P, t };
  const nx = vx / len;
  const ny = vy / len;
  const mx = (G.x + P.x) / 2;
  const my = (G.y + P.y) / 2;
  // The shifted fold line must not cross the spine (x = 0, 0 ≤ y ≤ H).
  const sTop = (0 - mx) * nx + (0 - my) * ny;
  const sBot = (0 - mx) * nx + (H - my) * ny;
  const rMax = Math.max(0, (-2 * Math.max(sTop, sBot)) / PI);
  const r = clamp(Rin, 0, rMax);
  return {
    fold: { fx: mx - (nx * PI * r) / 2, fy: my - (ny * PI * r) / 2, nx, ny, r },
    P,
    t,
  };
}

/** Curl pose along an automatic turn, e = 0 (at rest) .. 1 (landed on the other side). */
export function autoPose(W: number, H: number, G: Vec, e: number, radius: number): { P: Vec; R: number } {
  const x = W - 2 * W * e;
  // The corner rises a little towards the middle of the page while it travels.
  const side = (G.y - H / 2) / (H / 2);
  const lift = H * 0.085 * Math.sin(PI * e) * side;
  const R = radius * Math.pow(Math.sin(PI * clamp(e * 1.08, 0, 1)), 0.62);
  return { P: { x, y: G.y - lift }, R };
}

/** Radius while the reader drags a page, by turn progress. */
export function dragRadius(W: number, t: number): number {
  const lo = 11;
  const hi = W * 0.135;
  return lerp(lo, hi, smoothstep(0, 0.22, t)) * (1 - smoothstep(0.84, 1, t));
}

/**
 * Convex polygon of the page rectangle [0, W] × [0, H] on one side of the
 * fold line: side = −1 keeps the flat part (d ≤ 0), +1 keeps the lifted part.
 */
export function clipRect(W: number, H: number, f: Fold, side: 1 | -1): Vec[] {
  const pts: Vec[] = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: H },
    { x: 0, y: H },
  ];
  const dist = (p: Vec) => side * ((p.x - f.fx) * f.nx + (p.y - f.fy) * f.ny);
  const out: Vec[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const da = dist(a);
    const db = dist(b);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const k = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
    }
  }
  return out;
}

/**
 * How far the paper of a curling leaf reaches along x, seen from above: the
 * part that lies flat, the roll, and the part turned over. Returns [lo, hi]
 * in the canonical frame; lo below zero is paper that has crossed the spine.
 */
export function footprint(W: number, H: number, f: Fold): [number, number] {
  const turned = PI * f.r;
  let lo = 0;
  let hi = 0;
  for (const p of clipRect(W, H, f, -1)) hi = Math.max(hi, p.x);
  const lifted = clipRect(W, H, f, 1);
  // The roll stands out past the fold line by its radius.
  if (lifted.length) hi += Math.max(0, f.nx) * f.r;
  for (const p of lifted) {
    const d = (p.x - f.fx) * f.nx + (p.y - f.fy) * f.ny;
    const back = d < turned ? d - f.r * Math.sin(d / Math.max(f.r, 1e-6)) : 2 * d - turned;
    const x = p.x - f.nx * back;
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  }
  return [Math.max(lo, -W), Math.min(hi, W)];
}

/** Critically damped spring, implicit Euler (stable for any dt). */
export function spring(x: number, v: number, target: number, omega: number, dt: number): [number, number] {
  const f = 1 + 2 * dt * omega;
  const oo = omega * omega;
  const hoo = dt * oo;
  const hhoo = dt * hoo;
  const inv = 1 / (f + hhoo);
  return [(f * x + dt * v + hhoo * target) * inv, (v + hoo * (target - x)) * inv];
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
/** Gentle lift, fast middle, soft landing. */
export const easeTurn = (t: number) => {
  const a = easeInOut(t);
  return lerp(a, easeOut(t), 0.35);
};
