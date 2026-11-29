/**
 * Tileable paper-grain map, generated once on the CPU and shared by both GL
 * contexts. RG = surface normal (x, y), B = albedo variation, A = unused.
 * Fine isotropic tooth plus faint horizontal fibres, like a smooth Takeo
 * text stock rather than a rough watercolour sheet.
 */

export const FIBER_SIZE = 512;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Periodic value noise on a cx × cy lattice stretched over the whole tile. */
function layer(rand: () => number, cx: number, cy: number): Float32Array {
  const S = FIBER_SIZE;
  const lat = new Float32Array(cx * cy);
  for (let i = 0; i < lat.length; i++) lat[i] = rand();
  const out = new Float32Array(S * S);
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let y = 0; y < S; y++) {
    const gy = (y / S) * cy;
    const y0 = Math.floor(gy);
    const fy = fade(gy - y0);
    const r0 = (y0 % cy) * cx;
    const r1 = ((y0 + 1) % cy) * cx;
    for (let x = 0; x < S; x++) {
      const gx = (x / S) * cx;
      const x0 = Math.floor(gx);
      const fx = fade(gx - x0);
      const c0 = x0 % cx;
      const c1 = (x0 + 1) % cx;
      const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * fx;
      const b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * fx;
      out[y * S + x] = a + (b - a) * fy;
    }
  }
  return out;
}

export function makeFiberMap(): Uint8Array {
  const S = FIBER_SIZE;
  const rand = mulberry32(0x6b697373);
  const tooth = layer(rand, 256, 256);
  const grain = layer(rand, 128, 128);
  const fibre = layer(rand, 24, 192);
  const cloud = layer(rand, 16, 16);
  const mottle = layer(rand, 48, 48);

  const h = new Float32Array(S * S);
  for (let i = 0; i < h.length; i++) {
    h[i] = 0.5 * tooth[i] + 0.3 * grain[i] + 0.2 * fibre[i];
  }

  const gx = new Float32Array(S * S);
  const gy = new Float32Array(S * S);
  let peak = 0;
  for (let y = 0; y < S; y++) {
    const yu = ((y + S - 1) % S) * S;
    const yd = ((y + 1) % S) * S;
    for (let x = 0; x < S; x++) {
      const xl = (x + S - 1) % S;
      const xr = (x + 1) % S;
      const i = y * S + x;
      const dx = (h[y * S + xr] - h[y * S + xl]) * 0.5;
      const dy = (h[yd + x] - h[yu + x]) * 0.5;
      gx[i] = dx;
      gy[i] = dy;
      peak = Math.max(peak, Math.abs(dx), Math.abs(dy));
    }
  }
  // Scale so that most slopes use the byte range without clipping.
  const k = 1 / (peak * 0.7);

  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    const nx = Math.max(-1, Math.min(1, -gx[i] * k));
    const ny = Math.max(-1, Math.min(1, -gy[i] * k));
    const albedo = 0.5 + (cloud[i] - 0.5) * 0.35 + (mottle[i] - 0.5) * 0.2 + (tooth[i] - 0.5) * 0.3;
    out[i * 4] = Math.round((nx * 0.5 + 0.5) * 255);
    out[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    out[i * 4 + 2] = Math.round(Math.max(0, Math.min(1, albedo)) * 255);
    out[i * 4 + 3] = 255;
  }
  return out;
}
