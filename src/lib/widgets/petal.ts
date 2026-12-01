/**
 * Page 01 — a pressed blossom kept under a slip of vellum, held at one corner
 * by a strip of paper tape. Apricot-white and warm brown only.
 *
 * It lies still until it is touched. Then the blossom stirs and settles, two
 * or three petals come away and drift down inside the vellum before they
 * fade, the petal that came loose in the press shifts to a new place, and the
 * small caption gives its next line. The same breath of air reaches the
 * petals on the table (folio:breeze).
 */

import site from "@/content/site.json";
import { breeze } from "../folio/bus";
import { sound } from "../sound";
import { clamp, ink, lerp, rng, smooth, typeFont, type Maker, type Point } from "./runtime";

const NOTES = [site.profile.petal, ...site.profile.petalNotes];
/** Seconds the blossom takes to come to rest again, and the longest a drifting petal lasts. */
const STIR = 2.4;
const DRIFT = 3.1;
/**
 * Where the blossom sits on the vellum, and the foot of its stem. The stem
 * ends well above the caption (its capitals stand at about y = 35), so the
 * specimen and its label are two things on the sheet.
 */
const BLOSSOM = { x: 0, y: -11 };
const FOOT = { x: -3, y: 24 };

type Pose = { x: number; y: number; a: number };
type Drifter = {
  from: Pose;
  /** Fall and sideways travel over its life, logical units. */
  fall: number;
  side: number;
  /** Sway across its path: reach, turns over its life, phase. */
  sway: number;
  turns: number;
  phase: number;
  spin: number;
  len: number;
  wide: number;
  delay: number;
  life: number;
};

function petalPath(ctx: CanvasRenderingContext2D, len: number, wide: number): void {
  // From the base, out along one side to a notched tip, and back.
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(wide * 0.95, -len * 0.22, wide * 1.05, -len * 0.78, wide * 0.3, -len);
  ctx.quadraticCurveTo(0, -len * 0.88, -wide * 0.3, -len);
  ctx.bezierCurveTo(-wide * 1.05, -len * 0.78, -wide * 0.95, -len * 0.22, 0, 0);
  ctx.closePath();
}

export const petal: Maker = (host) => {
  let touches = 0;
  /** When it was last touched (host clock), or far in the past. */
  let at = -1e9;
  let loose = { from: { x: 16, y: 22, a: 2.2 }, to: { x: 16, y: 22, a: 2.2 } };
  let note = { from: 0, to: 0 };
  let drifters: Drifter[] = [];
  let down: Point | null = null;
  let baked: { w: number; h: number; px: number; vellum: HTMLCanvasElement; tape: HTMLCanvasElement } | null = null;

  /** Pre-bake static vellum sheet & masking tape (with their soft shadows) once per size so animation uses zero shadowBlur. */
  function ensureStaticLayers(w: number, h: number, px: number) {
    if (baked && baked.w === w && baked.h === h && baked.px === px) return baked;
    const pw = Math.max(1, Math.round(w * px));
    const ph = Math.max(1, Math.round(h * px));
    const cx = w / 2;
    const cy = h / 2 + 3;
    const vw = Math.min(w - 16, 70);
    const vh = Math.min(h - 18, 88);

    const vellum = baked?.vellum ?? document.createElement("canvas");
    vellum.width = pw;
    vellum.height = ph;
    const vctx = vellum.getContext("2d")!;
    vctx.setTransform(px, 0, 0, px, 0, 0);
    vctx.save();
    vctx.translate(cx, cy);
    vctx.rotate(-0.07);
    vctx.shadowColor = "rgba(60, 38, 14, 0.2)";
    vctx.shadowBlur = 5 * px;
    vctx.shadowOffsetX = 0.9 * px;
    vctx.shadowOffsetY = 1.5 * px;
    vctx.fillStyle = "rgba(255, 252, 246, 0.5)";
    vctx.fillRect(-vw / 2, -vh / 2, vw, vh);
    vctx.shadowColor = "transparent";
    vctx.strokeStyle = ink(0.1);
    vctx.lineWidth = 0.5;
    vctx.strokeRect(-vw / 2, -vh / 2, vw, vh);
    vctx.restore();

    const tape = baked?.tape ?? document.createElement("canvas");
    tape.width = pw;
    tape.height = ph;
    const tctx = tape.getContext("2d")!;
    tctx.setTransform(px, 0, 0, px, 0, 0);
    tctx.save();
    tctx.translate(cx - vw / 2 + 9, cy - vh / 2 + 5);
    tctx.rotate(-0.62);
    const tw = 40;
    const th = 10.5;
    tctx.beginPath();
    tctx.moveTo(-tw / 2, -th / 2);
    tctx.lineTo(tw / 2, -th / 2);
    for (let i = 1; i <= 5; i++) tctx.lineTo(tw / 2 + (i % 2 ? 1.5 : 0), -th / 2 + (th * i) / 5);
    tctx.lineTo(-tw / 2, th / 2);
    for (let i = 1; i <= 5; i++) tctx.lineTo(-tw / 2 - (i % 2 ? 1.5 : 0), th / 2 - (th * i) / 5);
    tctx.closePath();
    tctx.shadowColor = "rgba(60, 38, 14, 0.16)";
    tctx.shadowBlur = 2.5 * px;
    tctx.shadowOffsetY = 0.8 * px;
    tctx.fillStyle = "rgba(226, 208, 184, 0.78)";
    tctx.fill();
    tctx.shadowColor = "transparent";
    tctx.fillStyle = "rgba(255, 248, 236, 0.3)";
    for (let x = -tw / 2 + 3; x < tw / 2 - 2; x += 5) tctx.fillRect(x, -th / 2, 1.6, th);
    tctx.restore();

    baked = { w, h, px, vellum, tape };
    return baked;
  }

  const busy = () => host.now() - at < Math.max(STIR, DRIFT);

  function stir(): void {
    const r = rng(811 + touches * 97);
    touches++;
    const still = host.reduced();
    // Whatever was still in the air is gone; the loose petal starts from where it has got to.
    const now = host.now();
    const k = still ? 1 : smooth(0, 1, (now - at) / 1.1);
    const here = { x: lerp(loose.from.x, loose.to.x, k), y: lerp(loose.from.y, loose.to.y, k), a: lerp(loose.from.a, loose.to.a, k) };
    loose = {
      from: here,
      to: { x: 9 + r() * 13, y: 15 + r() * 12, a: here.a + (r() > 0.5 ? 1 : -1) * (0.45 + r() * 0.7) },
    };
    note = { from: note.to, to: (note.to + 1) % NOTES.length };
    drifters = [];
    if (!still) {
      const count = 2 + (touches % 2);
      for (let i = 0; i < count; i++) {
        const ang = r() * Math.PI * 2;
        drifters.push({
          from: { x: BLOSSOM.x + Math.cos(ang) * (5 + r() * 7), y: BLOSSOM.y + Math.sin(ang) * (5 + r() * 7), a: r() * Math.PI * 2 },
          fall: 26 + r() * 16,
          side: (r() - 0.5) * 22,
          sway: 3 + r() * 4,
          turns: 1.1 + r() * 0.9,
          phase: r() * Math.PI * 2,
          spin: (r() - 0.5) * 3.4,
          len: 10 + r() * 3,
          wide: 4.6 + r() * 1.2,
          delay: i * 0.16 + r() * 0.1,
          life: 2.2 + r() * 0.6,
        });
      }
    }
    at = still ? -1e9 : now;
    if (still) {
      loose.from = loose.to;
      note.from = note.to;
    }
    sound.play("petal");
    breeze(host.canvas);
    host.wake();
  }

  return {
    frame({ ctx, w, h, px }, t) {
      const r = rng(303);
      const cx = w / 2;
      const cy = h / 2 + 3;
      const since = t - at;
      const moving = since < Math.max(STIR, DRIFT);
      // A damped sway about the foot of the stem, and the blossom breathing with it.
      const stirred = since < STIR ? Math.exp(-since * 2.3) * (1 - smooth(STIR - 0.5, STIR, since)) : 0;
      const sway = 0.085 * stirred * Math.sin(since * 8.2);
      const breath = 1 + 0.03 * stirred * Math.sin(since * 6.1 + 0.7);

      const layers = ensureStaticLayers(w, h, px);
      const vw = Math.min(w - 16, 70);
      const vh = Math.min(h - 18, 88);

      // Vellum: pre-baked translucent sheet and shadow (zero per-frame shadowBlur).
      ctx.drawImage(layers.vellum, 0, 0, w, h);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.07);

      // Stem and a bare twig, in warm brown.
      ctx.save();
      ctx.translate(FOOT.x, FOOT.y);
      ctx.rotate(sway * 0.4);
      ctx.translate(-FOOT.x, -FOOT.y);
      ctx.strokeStyle = "rgba(139, 110, 88, 0.72)";
      ctx.lineCap = "round";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(FOOT.x, FOOT.y);
      ctx.bezierCurveTo(-6.4, 12, 2.6, 2, BLOSSOM.x, BLOSSOM.y + 2);
      ctx.stroke();
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(-3, 12);
      ctx.quadraticCurveTo(-10.5, 7.5, -14.5, 0);
      ctx.stroke();

      // The blossom: five petals pressed flat, each a little see-through.
      ctx.translate(BLOSSOM.x, BLOSSOM.y);
      ctx.rotate(sway);
      ctx.scale(breath, breath);
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.rotate((i / 5) * Math.PI * 2 + 0.28 + (r() - 0.5) * 0.16);
        const len = 17 + r() * 2.5;
        const wide = 7.6 + r() * 1.2;
        const wash = ctx.createLinearGradient(0, 0, 0, -len);
        wash.addColorStop(0, "rgba(226, 198, 180, 0.94)");
        wash.addColorStop(0.45, "rgba(236, 219, 204, 0.9)");
        wash.addColorStop(1, "rgba(244, 233, 221, 0.92)");
        petalPath(ctx, len, wide);
        ctx.fillStyle = wash;
        ctx.fill();
        ctx.strokeStyle = "rgba(176, 142, 122, 0.5)";
        ctx.lineWidth = 0.4;
        ctx.stroke();
        // Veins fan out from the base.
        ctx.strokeStyle = "rgba(176, 142, 122, 0.3)";
        ctx.lineWidth = 0.3;
        for (let k = -2; k <= 2; k++) {
          ctx.beginPath();
          ctx.moveTo(0, -1.5);
          ctx.quadraticCurveTo(k * wide * 0.28, -len * 0.5, k * wide * 0.36, -len * (0.9 - Math.abs(k) * 0.05));
          ctx.stroke();
        }
        ctx.restore();
      }
      // Stamens.
      ctx.fillStyle = "rgba(128, 96, 72, 0.85)";
      for (let i = 0; i < 9; i++) {
        const ang = r() * Math.PI * 2;
        const dist = 1 + r() * 3.6;
        ctx.beginPath();
        ctx.arc(Math.cos(ang) * dist, Math.sin(ang) * dist, 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // One petal that came loose in the press; each touch moves it a little.
      const lk = smooth(0, 1, since / 1.1);
      ctx.save();
      ctx.translate(lerp(loose.from.x, loose.to.x, lk), lerp(loose.from.y, loose.to.y, lk));
      ctx.rotate(lerp(loose.from.a, loose.to.a, lk));
      petalPath(ctx, 13, 6);
      ctx.fillStyle = "rgba(238, 222, 208, 0.9)";
      ctx.fill();
      ctx.strokeStyle = "rgba(176, 142, 122, 0.45)";
      ctx.lineWidth = 0.4;
      ctx.stroke();
      ctx.restore();

      // Petals shaken free: they sink through the air under the vellum, swaying, and fade.
      if (moving && drifters.length) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(-vw / 2 + 0.5, -vh / 2 + 0.5, vw - 1, vh - 12);
        ctx.clip();
        for (const d of drifters) {
          const k = (since - d.delay) / d.life;
          if (k <= 0 || k >= 1) continue;
          const fall = k * k * (3 - 2 * k) * 0.35 + k * 0.65;
          const swing = Math.sin(k * d.turns * Math.PI * 2 + d.phase);
          const alpha = smooth(0, 0.12, k) * (1 - smooth(0.55, 1, k));
          ctx.save();
          ctx.translate(d.from.x + d.side * fall + d.sway * swing * smooth(0, 0.3, k), d.from.y + d.fall * fall);
          // A falling petal rocks as it sways: it leans into each swing.
          ctx.rotate(d.from.a + d.spin * k + 0.5 * Math.cos(k * d.turns * Math.PI * 2 + d.phase));
          ctx.translate(0, d.len / 2);
          petalPath(ctx, d.len, d.wide);
          ctx.fillStyle = `rgba(242, 228, 215, ${0.78 * alpha})`;
          ctx.fill();
          ctx.strokeStyle = `rgba(176, 142, 122, ${0.4 * alpha})`;
          ctx.lineWidth = 0.35;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }

      // The caption: one line goes as the next comes.
      ctx.font = typeFont(5.6);
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      const nk = note.from === note.to ? 1 : clamp((since - 0.15) / 0.75, 0, 1);
      if (nk < 0.5) {
        ctx.fillStyle = ink(0.46 * (1 - smooth(0, 0.5, nk)));
        ctx.fillText(NOTES[note.from], 0, vh / 2 - 4.5);
      } else {
        ctx.fillStyle = ink(0.46 * smooth(0.5, 1, nk));
        ctx.fillText(NOTES[note.to], 0, vh / 2 - 4.5);
      }
      ctx.restore();

      // Paper tape across the upper corner (pre-baked with soft shadow).
      ctx.drawImage(layers.tape, 0, 0, w, h);

      if (moving) return 0;
      // At rest: nothing is left in the air, and the caption has changed for good.
      drifters = [];
      loose.from = loose.to;
      note.from = note.to;
      return null;
    },
    pointer(kind, p) {
      // A touch is a press let go where it was made; a swipe across the page is not.
      if (kind === "down") down = p;
      else if (kind === "leave") down = null;
      else if (kind === "up" && down) {
        const near = Math.hypot(p.x - down.x, p.y - down.y) < 8;
        down = null;
        if (near) stir();
      }
    },
    rest() {
      if (!busy()) return false;
      at = -1e9;
      return true;
    },
  };
};
