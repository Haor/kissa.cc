/**
 * Page 03 · Instagram — a strip of 35mm film laid on the page as a contact
 * print: perforations, edge print, and five frames in one brown-black ink,
 * each drawn here and screened into halftone dots. The strip winds on one
 * frame every three seconds; a click (or "next frame") releases the shutter.
 */

import site from "@/content/site.json";
import { sound } from "../sound";
import { clamp, ink, rng, typeFont, type Draw, type Maker } from "./runtime";

const FRAMES = site.instagram.frames;
const N = FRAMES.length;
/** 35mm film, scaled so the strip is FILM units tall: 1 mm = FILM / 35. */
const FILM = 150;
const MM = FILM / 35;
const FRAME_W = 36 * MM;
const FRAME_H = 24 * MM;
const PITCH = 38 * MM;
const PERF_W = 2.0 * MM;
const PERF_H = 2.8 * MM;
const PERF_PITCH = PITCH / 8;
const BASE = "#2a2420";
const EDGE_PRINT = "rgba(214, 198, 174, 0.78)";
const WAX = "rgba(240, 226, 206, 0.86)";
const HOLD = 3;
/** The strip is drawn at 1 mm = MM units and enlarged to fill its place, up to this much. */
const MAX_SCALE = 1.24;

type Scene = (c: CanvasRenderingContext2D, w: number, h: number, r: () => number) => void;

const grey = (v: number, a = 1) => `rgba(${v}, ${v}, ${v}, ${a})`;

/** Each scene is painted in greys (0 black .. 255 white) and screened afterwards. */
const SCENES: Scene[] = [
  // Afternoon light through window blinds, on a bare wall.
  (c, w, h) => {
    c.fillStyle = grey(52);
    c.fillRect(0, 0, w, h);
    c.save();
    c.transform(1, 0.2, -0.32, 1, w * 0.3, -h * 0.12);
    const patch = c.createLinearGradient(0, 0, w * 0.72, 0);
    patch.addColorStop(0, grey(246));
    patch.addColorStop(1, grey(170));
    c.fillStyle = patch;
    for (let i = 0; i < 9; i++) c.fillRect(w * 0.04, h * (0.1 + i * 0.1), w * 0.7, h * 0.058);
    // The glazing bar of the window.
    c.fillStyle = grey(52);
    c.fillRect(w * 0.37, 0, w * 0.035, h * 1.2);
    c.restore();
    // A cup on the sill, and the sill itself.
    c.fillStyle = grey(24);
    c.fillRect(0, h * 0.86, w, h * 0.14);
    c.fillStyle = grey(30);
    c.fillRect(w * 0.1, h * 0.72, w * 0.1, h * 0.15);
    c.fillRect(w * 0.2, h * 0.76, w * 0.03, h * 0.06);
    const fall = c.createLinearGradient(0, 0, w, 0);
    fall.addColorStop(0, grey(0, 0.3));
    fall.addColorStop(0.5, grey(0, 0));
    fall.addColorStop(1, grey(0, 0.4));
    c.fillStyle = fall;
    c.fillRect(0, 0, w, h);
  },
  // Rain on the window glass, the street lights behind it out of focus.
  (c, w, h, r) => {
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, grey(96));
    sky.addColorStop(1, grey(44));
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      const x = r() * w;
      const y = h * (0.25 + r() * 0.6);
      const rad = h * (0.08 + r() * 0.14);
      const glow = c.createRadialGradient(x, y, 0, x, y, rad);
      glow.addColorStop(0, grey(236, 0.62));
      glow.addColorStop(0.7, grey(226, 0.45));
      glow.addColorStop(1, grey(220, 0));
      c.fillStyle = glow;
      c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 46; i++) {
      const x = r() * w;
      const y = r() * h;
      const rad = h * (0.012 + r() * r() * 0.045);
      // A drop is a small lens: it shows the scene upside down.
      const lens = c.createLinearGradient(0, y - rad, 0, y + rad);
      lens.addColorStop(0, grey(20, 0.9));
      lens.addColorStop(0.55, grey(120, 0.75));
      lens.addColorStop(1, grey(250, 0.95));
      c.fillStyle = lens;
      c.beginPath();
      c.ellipse(x, y, rad * 0.86, rad, 0, 0, Math.PI * 2);
      c.fill();
      if (r() < 0.3) {
        c.fillStyle = grey(200, 0.26);
        c.fillRect(x - rad * 0.3, y - rad * (3 + r() * 9), rad * 0.6, rad * (3 + r() * 9));
      }
    }
  },
  // A hand-drip: the dripper on its server, steam rising against the dark.
  (c, w, h) => {
    c.fillStyle = grey(26);
    c.fillRect(0, 0, w, h);
    const cx = w * 0.46;
    c.fillStyle = grey(58);
    c.fillRect(0, h * 0.84, w, h * 0.16);
    // Server.
    const glass = c.createLinearGradient(cx - w * 0.14, 0, cx + w * 0.14, 0);
    glass.addColorStop(0, grey(200));
    glass.addColorStop(0.18, grey(70));
    glass.addColorStop(0.8, grey(44));
    glass.addColorStop(1, grey(120));
    c.fillStyle = glass;
    c.beginPath();
    c.roundRect(cx - w * 0.13, h * 0.56, w * 0.26, h * 0.29, h * 0.04);
    c.fill();
    c.fillStyle = grey(14);
    c.fillRect(cx - w * 0.115, h * 0.7, w * 0.23, h * 0.13);
    // Dripper.
    const cone = c.createLinearGradient(cx - w * 0.17, 0, cx + w * 0.17, 0);
    cone.addColorStop(0, grey(236));
    cone.addColorStop(0.3, grey(150));
    cone.addColorStop(1, grey(74));
    c.fillStyle = cone;
    c.beginPath();
    c.moveTo(cx - w * 0.17, h * 0.33);
    c.lineTo(cx + w * 0.17, h * 0.33);
    c.lineTo(cx + w * 0.06, h * 0.56);
    c.lineTo(cx - w * 0.06, h * 0.56);
    c.closePath();
    c.fill();
    c.fillStyle = grey(244);
    c.fillRect(cx - w * 0.185, h * 0.315, w * 0.37, h * 0.028);
    // Steam.
    c.lineCap = "round";
    for (let k = 0; k < 3; k++) {
      for (let pass = 0; pass < 2; pass++) {
        c.strokeStyle = grey(235, pass ? 0.5 : 0.14);
        c.lineWidth = h * (pass ? 0.012 : 0.06);
        c.beginPath();
        for (let i = 0; i <= 20; i++) {
          const y = h * (0.3 - i * 0.0145);
          const x = cx + w * (k - 1) * 0.07 + Math.sin(i * 0.42 + k * 2.1) * w * (0.012 + i * 0.0016);
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.stroke();
      }
    }
    // The thin stream from a kettle out of frame.
    c.strokeStyle = grey(220, 0.7);
    c.lineWidth = h * 0.008;
    c.beginPath();
    c.moveTo(w, h * 0.12);
    c.quadraticCurveTo(cx + w * 0.16, h * 0.1, cx + w * 0.03, h * 0.32);
    c.stroke();
  },
  // A desk late at night, in the pool of one lamp.
  (c, w, h) => {
    c.fillStyle = grey(16);
    c.fillRect(0, 0, w, h);
    c.fillStyle = grey(30);
    c.fillRect(0, h * 0.62, w, h * 0.38);
    const lx = w * 0.3;
    const pool = c.createRadialGradient(lx + w * 0.06, h * 0.72, 0, lx + w * 0.06, h * 0.72, w * 0.4);
    pool.addColorStop(0, grey(250, 0.96));
    pool.addColorStop(0.45, grey(210, 0.5));
    pool.addColorStop(1, grey(200, 0));
    c.save();
    c.beginPath();
    c.rect(0, h * 0.62, w, h * 0.38);
    c.clip();
    c.transform(1, 0, 0, 0.5, 0, h * 0.36);
    c.fillStyle = pool;
    c.fillRect(0, 0, w, h * 2);
    c.restore();
    const cone = c.createLinearGradient(0, h * 0.2, 0, h * 0.64);
    cone.addColorStop(0, grey(240, 0.42));
    cone.addColorStop(1, grey(240, 0.05));
    c.fillStyle = cone;
    c.beginPath();
    c.moveTo(lx - w * 0.03, h * 0.2);
    c.lineTo(lx + w * 0.07, h * 0.2);
    c.lineTo(lx + w * 0.36, h * 0.64);
    c.lineTo(lx - w * 0.2, h * 0.64);
    c.closePath();
    c.fill();
    // Lamp: arm and shade.
    c.strokeStyle = grey(92);
    c.lineWidth = h * 0.014;
    c.beginPath();
    c.moveTo(w * 0.07, h * 0.62);
    c.lineTo(w * 0.12, h * 0.18);
    c.lineTo(lx, h * 0.13);
    c.stroke();
    c.fillStyle = grey(124);
    c.beginPath();
    c.moveTo(lx - w * 0.05, h * 0.2);
    c.lineTo(lx + w * 0.09, h * 0.2);
    c.lineTo(lx + w * 0.05, h * 0.09);
    c.lineTo(lx - w * 0.02, h * 0.09);
    c.closePath();
    c.fill();
    // Notebook, cup, and a screen left on.
    c.fillStyle = grey(244);
    c.save();
    c.transform(1, 0, -0.5, 1, w * 0.36, 0);
    c.fillRect(w * 0.3, h * 0.7, w * 0.2, h * 0.12);
    c.restore();
    c.fillStyle = grey(20);
    c.beginPath();
    c.ellipse(w * 0.24, h * 0.76, w * 0.035, h * 0.03, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = grey(8);
    c.fillRect(w * 0.64, h * 0.26, w * 0.3, h * 0.36);
    const screen = c.createLinearGradient(0, h * 0.28, 0, h * 0.58);
    screen.addColorStop(0, grey(150));
    screen.addColorStop(1, grey(88));
    c.fillStyle = screen;
    c.fillRect(w * 0.655, h * 0.285, w * 0.27, h * 0.29);
    c.fillStyle = grey(30, 0.8);
    for (let i = 0; i < 6; i++) c.fillRect(w * 0.675, h * (0.32 + i * 0.04), w * (0.08 + ((i * 37) % 11) * 0.012), h * 0.012);
  },
  // A skyline in morning mist.
  (c, w, h, r) => {
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, grey(206));
    sky.addColorStop(0.7, grey(240));
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    const sun = c.createRadialGradient(w * 0.7, h * 0.26, 0, w * 0.7, h * 0.26, h * 0.3);
    sun.addColorStop(0, grey(255, 1));
    sun.addColorStop(0.25, grey(255, 0.8));
    sun.addColorStop(1, grey(255, 0));
    c.fillStyle = sun;
    c.fillRect(0, 0, w, h);
    const layers = [
      { tone: 186, base: 0.5, rise: 0.2, step: 0.05 },
      { tone: 132, base: 0.62, rise: 0.26, step: 0.07 },
      { tone: 58, base: 0.78, rise: 0.3, step: 0.1 },
    ];
    layers.forEach((layer, n) => {
      let x = -w * 0.02;
      while (x < w) {
        const bw = w * layer.step * (0.5 + r());
        const top = h * (layer.base - layer.rise * r() * r());
        c.fillStyle = grey(layer.tone);
        c.fillRect(x, top, bw, h - top);
        if (n === 1 && r() < 0.14) c.fillRect(x + bw * 0.45, top - h * 0.14, bw * 0.08, h * 0.14);
        x += bw + w * 0.004;
      }
      // Mist settles at the foot of each row of buildings.
      const mist = c.createLinearGradient(0, h * (layer.base - 0.06), 0, h * (layer.base + 0.2));
      mist.addColorStop(0, grey(236, 0));
      mist.addColorStop(1, grey(236, n === 2 ? 0.3 : 0.78));
      c.fillStyle = mist;
      c.fillRect(0, 0, w, h);
    });
  },
];

/** Screen a grey painting into dots of one ink on a pale ground. */
function halftone(scene: Scene, seed: number, px: number): HTMLCanvasElement {
  const r = rng(seed);
  const sw = 216;
  const sh = 144;
  const src = document.createElement("canvas");
  src.width = sw;
  src.height = sh;
  const sc = src.getContext("2d", { willReadFrequently: true })!;
  scene(sc, sw, sh, r);
  const tone = sc.getImageData(0, 0, sw, sh).data;

  const out = document.createElement("canvas");
  out.width = Math.round(FRAME_W * px);
  out.height = Math.round(FRAME_H * px);
  const c = out.getContext("2d")!;
  c.setTransform(px, 0, 0, px, 0, 0);
  c.fillStyle = "#e9dfd0";
  c.fillRect(0, 0, FRAME_W, FRAME_H);
  c.fillStyle = "#241e19";
  // A 45° screen: two square lattices, the second offset by half a cell.
  const cell = 2.3;
  c.beginPath();
  for (let row = -1; row * (cell / 2) < FRAME_H + cell; row++) {
    const y = row * (cell / 2);
    for (let x = row % 2 ? cell / 2 : 0; x < FRAME_W + cell; x += cell) {
      const tx = clamp(Math.round((x / FRAME_W) * sw), 0, sw - 1);
      const ty = clamp(Math.round((y / FRAME_H) * sh), 0, sh - 1);
      const dark = 1 - tone[(ty * sw + tx) * 4] / 255;
      const rad = cell * 0.74 * Math.sqrt(clamp(dark + (r() - 0.5) * 0.09, 0, 1));
      if (rad < 0.12) continue;
      c.moveTo(x + rad, y);
      c.arc(x, y, rad, 0, Math.PI * 2);
    }
  }
  c.fill();
  return out;
}

export const contactSheet: Maker = (host) => {
  let prints: HTMLCanvasElement[] = [];
  /** Frame at the centre of the strip; it only ever grows. */
  let pos = 0;
  let goal = 0;
  let wound = 0;
  // The frame the shutter was released for, and when.
  let shot = { frame: 0, at: -1 };
  const wobble = Array.from({ length: 24 }, (_, i) => rng(77 + i)());

  function build({ px }: Draw): void {
    prints = SCENES.map((scene, i) => halftone(scene, 9001 + i * 131, px * MAX_SCALE));
  }

  function advance(byHand: boolean): void {
    goal = Math.round(goal) + 1;
    wound = host.now();
    if (host.reduced()) pos = goal;
    if (byHand) {
      shot = { frame: goal, at: host.now() };
      sound.play("shutter");
    }
    host.wake();
  }

  /**
   * A keeper, ringed in wax pencil by an unsteady hand. The ring goes round
   * the picture between the two rows of perforations: sideways the hand
   * wanders in the gaps between frames, but up and down it has under a
   * millimetre of film, and what unsteadiness it has there leans in over the
   * picture, never out over the holes.
   */
  function ring(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number): void {
    ctx.strokeStyle = WAX;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const w = (k: number) => wobble[(seed * 5 + k) % wobble.length];
    const j = (k: number) => (w(k) - 0.5) * 5;
    const v = (k: number) => 0.35 + w(k) * 1.25;
    const l = x - 4;
    const t = y - 2.0;
    const r = x + FRAME_W + 4;
    const b = y + FRAME_H + 2.0;
    const third = (r - l) / 3;
    ctx.beginPath();
    ctx.moveTo(l + 8 + j(0), t + v(1));
    ctx.bezierCurveTo(l + third, t + v(2) * 0.5, r - third, t + v(11) * 0.5, r - 6, t + v(3));
    ctx.quadraticCurveTo(r + 3 + j(4), (t + b) / 2, r - 3 + j(5), b - v(12));
    ctx.bezierCurveTo(r - third, b - v(6) * 0.5, l + third, b - v(13) * 0.5, l + 6, b - v(7));
    ctx.quadraticCurveTo(l - 4 + j(8), (t + b) / 2, l + 3 + j(9), t + v(10));
    // The hand closes the ring a little past where it began.
    ctx.quadraticCurveTo(l + 8, t + 0.35, l + 19 + j(14), t + v(15));
    ctx.stroke();
  }

  return {
    resize: build,
    frame({ ctx, w: width, h }, t, dt) {
      let w = width;
      const still = host.reduced();
      if (!still && t - wound > HOLD && Math.abs(goal - pos) < 0.001) advance(false);
      if (pos !== goal) {
        pos += (goal - pos) * Math.min(1, dt * 9);
        if (Math.abs(goal - pos) < 0.0015) pos = goal;
      }
      const k = clamp((h - 96) / FILM, 0.8, MAX_SCALE);
      const stripTop = 20 + Math.max(8, (h - 62 - FILM * k) / 2);
      const centre = ((Math.round(pos) % N) + N) % N;

      ctx.textBaseline = "alphabetic";
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "left";
      ctx.fillText(site.instagram.head, 0, 10);
      ctx.textAlign = "right";
      ctx.fillText(site.instagram.stock, w, 10);

      // The strip, with the soft shadow of film lying on paper. From here on
      // the drawing is in film units: the top of the strip is y = 0.
      const full = w;
      ctx.save();
      ctx.translate(0, stripTop);
      ctx.scale(k, k);
      w = full / k;
      const top = 0;
      ctx.save();
      ctx.shadowColor = "rgba(40, 26, 12, 0.34)";
      ctx.shadowBlur = 5 * (ctx.getTransform().a || 1);
      ctx.shadowOffsetX = 1.2 * ctx.getTransform().a;
      ctx.shadowOffsetY = 1.8 * ctx.getTransform().a;
      ctx.fillStyle = BASE;
      ctx.fillRect(0, top, w, FILM);
      ctx.restore();
      const sheen = ctx.createLinearGradient(0, top, 0, top + FILM);
      sheen.addColorStop(0, "rgba(255, 240, 220, 0.07)");
      sheen.addColorStop(0.5, "rgba(255, 240, 220, 0)");
      sheen.addColorStop(1, "rgba(0, 0, 0, 0.12)");
      ctx.fillStyle = sheen;
      ctx.fillRect(0, top, w, FILM);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, w, FILM);
      ctx.clip();
      const x0 = w / 2 - FRAME_W / 2 - pos * PITCH;
      const first = Math.floor((-x0 - FRAME_W) / PITCH);
      const fy = top + (FILM - FRAME_H) / 2;
      // A frame just exposed settles from a shade lighter. The light is on
      // the frame itself and winds on with it.
      const settle = shot.at < 0 || still ? 1 : (t - shot.at) / 0.34;
      for (let i = first; i <= first + Math.ceil(w / PITCH) + 1; i++) {
        const n = ((i % N) + N) % N;
        const x = x0 + i * PITCH;
        if (prints[n]) ctx.drawImage(prints[n], x, fy, FRAME_W, FRAME_H);
        if (i === shot.frame && settle < 1) {
          ctx.fillStyle = `rgba(255, 246, 232, ${0.1 * (1 - settle) * (1 - settle)})`;
          ctx.fillRect(x, fy, FRAME_W, FRAME_H);
        }
        // Edge print: the frame number above, the stock below.
        ctx.font = typeFont(6.2, "bold");
        ctx.fillStyle = EDGE_PRINT;
        ctx.textAlign = "left";
        ctx.fillText(FRAMES[n].no, x + 13, top + 7.6);
        ctx.beginPath();
        ctx.moveTo(x + 4, top + 3);
        ctx.lineTo(x + 9, top + 5.3);
        ctx.lineTo(x + 4, top + 7.6);
        ctx.closePath();
        ctx.fill();
        ctx.fillText(site.instagram.edge, x + 4, top + FILM - 2.6);
        ctx.textAlign = "right";
        ctx.fillText(FRAMES[n].no.replace(/\D/g, ""), x + FRAME_W - 4, top + FILM - 2.6);
        if (FRAMES[n].keep) ring(ctx, x, fy, n);
      }
      // Perforations: the paper shows through.
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      const p0 = x0 - Math.ceil(x0 / PERF_PITCH + 2) * PERF_PITCH + (PERF_PITCH - PERF_W) / 2;
      ctx.beginPath();
      for (let x = p0; x < w + PERF_PITCH; x += PERF_PITCH) {
        ctx.roundRect(x, top + 2.05 * MM, PERF_W, PERF_H, 1.6);
        ctx.roundRect(x, top + FILM - 2.05 * MM - PERF_H, PERF_W, PERF_H, 1.6);
      }
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
      ctx.restore();
      ctx.restore();
      w = full;

      // Caption of the frame in the gate.
      const base = stripTop + FILM * k + 24;
      ctx.font = typeFont(10.5);
      ctx.fillStyle = ink(0.72);
      ctx.textAlign = "left";
      ctx.fillText(`${FRAMES[centre].no} · ${FRAMES[centre].caption}`, 0, base);
      ctx.font = typeFont(8.5);
      ctx.fillStyle = ink(0.5);
      ctx.textAlign = "right";
      ctx.fillText(`${centre + 1} / ${N}`, w, base);

      if (pos !== goal || settle < 1) return 0;
      return still ? null : Math.max(30, (HOLD - (t - wound)) * 1000);
    },
    pointer(kind) {
      if (kind === "down") advance(true);
    },
    act(name) {
      if (name === "shutter") advance(true);
    },
  };
};
