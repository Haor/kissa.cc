/**
 * Page 01 — a pressed blossom kept under a slip of vellum, held at one corner
 * by a strip of paper tape. Drawn once; nothing here moves. Apricot-white and
 * warm brown only.
 */

import site from "@/content/site.json";
import { ink, rng, typeFont, type Maker } from "./runtime";

function petalPath(ctx: CanvasRenderingContext2D, len: number, wide: number): void {
  // From the base, out along one side to a notched tip, and back.
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(wide * 0.95, -len * 0.22, wide * 1.05, -len * 0.78, wide * 0.3, -len);
  ctx.quadraticCurveTo(0, -len * 0.88, -wide * 0.3, -len);
  ctx.bezierCurveTo(-wide * 1.05, -len * 0.78, -wide * 0.95, -len * 0.22, 0, 0);
  ctx.closePath();
}

export const petal: Maker = () => ({
  frame({ ctx, w, h, px }) {
    const r = rng(303);
    const cx = w / 2;
    const cy = h / 2 + 3;

    // Vellum: a pale, half-clear sheet with a soft shadow of its own.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.07);
    const vw = Math.min(w - 16, 70);
    const vh = Math.min(h - 18, 88);
    ctx.shadowColor = "rgba(60, 38, 14, 0.2)";
    ctx.shadowBlur = 5 * px;
    ctx.shadowOffsetX = 0.9 * px;
    ctx.shadowOffsetY = 1.5 * px;
    ctx.fillStyle = "rgba(255, 252, 246, 0.5)";
    ctx.fillRect(-vw / 2, -vh / 2, vw, vh);
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = ink(0.1);
    ctx.lineWidth = 0.5;
    ctx.strokeRect(-vw / 2, -vh / 2, vw, vh);

    // Stem and a bare twig, in warm brown.
    ctx.strokeStyle = "rgba(139, 110, 88, 0.72)";
    ctx.lineCap = "round";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-3, 36);
    ctx.bezierCurveTo(-7, 20, 3, 8, 0, -6);
    ctx.stroke();
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-3.4, 22);
    ctx.quadraticCurveTo(-11, 17, -15, 9);
    ctx.stroke();

    // The blossom: five petals pressed flat, each a little see-through.
    const bx = 0;
    const by = -8;
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.translate(bx, by);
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
      ctx.arc(bx + Math.cos(ang) * dist, by + Math.sin(ang) * dist, 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // One petal that came loose in the press.
    ctx.save();
    ctx.translate(16, 22);
    ctx.rotate(2.2);
    petalPath(ctx, 13, 6);
    ctx.fillStyle = "rgba(238, 222, 208, 0.9)";
    ctx.fill();
    ctx.strokeStyle = "rgba(176, 142, 122, 0.45)";
    ctx.lineWidth = 0.4;
    ctx.stroke();
    ctx.restore();

    ctx.font = typeFont(5.6);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = ink(0.46);
    ctx.fillText(site.profile.petal, 0, vh / 2 - 4.5);
    ctx.restore();

    // Paper tape across the upper corner, torn at both ends.
    ctx.save();
    ctx.translate(cx - vw / 2 + 9, cy - vh / 2 + 5);
    ctx.rotate(-0.62);
    const tw = 40;
    const th = 10.5;
    ctx.beginPath();
    ctx.moveTo(-tw / 2, -th / 2);
    ctx.lineTo(tw / 2, -th / 2);
    for (let i = 1; i <= 5; i++) ctx.lineTo(tw / 2 + (i % 2 ? 1.5 : 0), -th / 2 + (th * i) / 5);
    ctx.lineTo(-tw / 2, th / 2);
    for (let i = 1; i <= 5; i++) ctx.lineTo(-tw / 2 - (i % 2 ? 1.5 : 0), th / 2 - (th * i) / 5);
    ctx.closePath();
    ctx.shadowColor = "rgba(60, 38, 14, 0.16)";
    ctx.shadowBlur = 2.5 * px;
    ctx.shadowOffsetY = 0.8 * px;
    ctx.fillStyle = "rgba(226, 208, 184, 0.78)";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "rgba(255, 248, 236, 0.3)";
    for (let x = -tw / 2 + 3; x < tw / 2 - 2; x += 5) ctx.fillRect(x, -th / 2, 1.6, th);
    ctx.restore();
    return null;
  },
});
