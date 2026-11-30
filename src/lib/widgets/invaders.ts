/**
 * Page 06 · Steam — a small shooting game printed on the page in one ink.
 * Left alone it plays itself, quietly. When the pointer comes over the frame
 * (or a finger touches it) the reader has the nib at the foot of the page and
 * a run of their own: the nib follows the pointer and flicks drops of ink by
 * itself; holding the button gathers ink at the tip, and letting go sweeps it
 * across the field. The dotted rule at the foot shows how much ink is left.
 * Every few waves one of the cats of the house comes down to play.
 */

import site from "@/content/site.json";
import { sound, type SoundName } from "../sound";
import { clamp, ink, rng, typeFont, type Maker } from "./runtime";

const PX = 1.7; // one printed pixel, logical units
const COLS = 8;
const ROWS = 4;
const GAP_X = 30;
const GAP_Y = 21;

/** Three creatures of the house, two poses each, 9 × 7. */
const CREATURES: string[][][] = [
  [
    ["..#####..", ".#######.", "##.###.##", "#########", ".##.#.##.", ".#.....#.", "#.......#"],
    ["..#####..", ".#######.", "##.###.##", "#########", ".##.#.##.", "..#...#..", ".#.....#."],
  ],
  [
    ["#..###..#", ".#######.", "###.#.###", "#########", ".#.###.#.", "#..#.#..#", ".#.....#."],
    ["...###...", "#########", "###.#.###", "#########", ".#.###.#.", ".#.#.#.#.", "#.......#"],
  ],
  [
    ["...###...", "..#####..", ".##.#.##.", ".#######.", ".#######.", ".#.#.#.#.", "#.#.#.#.#"],
    ["...###...", "..#####..", ".##.#.##.", ".#######.", ".#######.", "#.#.#.#.#", ".#.#.#.#."],
  ],
];
const NIB = ["....#....", "....#....", "...###...", "..#####..", ".###.###.", "###...###"];
const SPRITE_W = 9 * PX;
const SPRITE_H = 7 * PX;

/** A life left, a cat pleased, a heart, the fish that crosses the head of the field. */
const LIFE = ["..#..", ".###.", "##.##", "#...#"];
const STAR = ["..#..", ".###.", "#####", ".###.", "..#.."];
const HEART = [".#.#.", "#####", "#####", ".###.", "..#.."];
const FISH = ["..####....#", ".######..##", "#.#########", ".######..##", "..####....#"];
const FISH_W = 11 * PX;
const FISH_Y = 20.5;

/** A shelter above the nib, eaten away one printed pixel at a time. */
const ARCH = ["..########..", ".##########.", "############", "############", "####....####", "###......###"];
const ARCH_W = 12;
const ARCH_H = 6;
const ARCH_N = ARCH_W * ARCH_H;
const ARCH_CELLS = Uint8Array.from(ARCH.join(""), (c) => (c === "#" ? 1 : 0));

/**
 * The two cats, 19 × 15. ' ' nothing, 'o' the paper itself (it hides what is
 * behind the cat), '.' '+' '#' three depths of the one ink.
 */
const BOSS_PX = 2.4;
const BOSS_W = 19 * BOSS_PX;
const PAPER = "#FAF6EE";

const MAODOU_IDLE: readonly string[] = [
  "                   ",
  "  ##           ##  ",
  " ####         #### ",
  " #####+.....+##### ",
  " ########+++####+  ",
  " +#######ooooooo+. ",
  " +######ooooooooo. ",
  " +###oo#oooo##ooo. ",
  " +###oo#oooo##ooo. ",
  ".+#####oooooooooo..",
  " .++ooooo+ooooooo. ",
  ". .ooooo.+.oooooo..",
  "   .oooooooooooo.  ",
  "    ..oooooooo..   ",
  "      ........     ",
];
const MAO2ND_IDLE: readonly string[] = [
  "#                 #",
  " ##             ## ",
  " ####         #### ",
  "  ###++#.#.#++###  ",
  "  +##++#.#.#++##+  ",
  "  +.....#.#.....+  ",
  " +..+#.......#+..+ ",
  " ++..##.....##..++ ",
  ".+...##.....##...+.",
  " ++.............++ ",
  ". +....oo#oo....+ .",
  "  .+...oo.oo...+.  ",
  "   .+....o....+.   ",
  "    ..++...++..    ",
  "      .......      ",
];

/** The same face with some of its rows set again. */
function redrawn(base: readonly string[], rows: Record<number, string>): string[] {
  return base.map((row, j) => rows[j] ?? row);
}
const MAODOU_BLINK = redrawn(MAODOU_IDLE, { 7: " +######ooooooooo. " });
const MAODOU_WINK = redrawn(MAODOU_IDLE, { 7: " +###oo#ooooooooo. " });
const MAODOU_HAPPY = redrawn(MAODOU_IDLE, { 7: " +###o##ooooo#ooo. ", 8: " +##o#o#oooo#o#oo. " });
const MAO2ND_BLINK = redrawn(MAO2ND_IDLE, { 6: " +...............+ ", 7: " ++.............++ " });
const MAO2ND_PUFF = redrawn(MAO2ND_IDLE, {
  0: "#.               .#",
  9: ".++.............++.",
  11: ". .+...oo.oo...+. .",
  12: "  ..+....o....+..  ",
});
const MAO2ND_HAPPY = redrawn(MAO2ND_IDLE, {
  6: " +...............+ ",
  7: " ++..#.......#..++ ",
  8: ".+..#.#.....#.#..+.",
});

/** A face made ready for the press: the paper under it in runs, then each depth of ink. */
type Plate = { paper: Float32Array; inks: Float32Array[] };
const DEPTHS = ".+#";
function plate(rows: readonly string[]): Plate {
  const paper: number[] = [];
  const inks: number[][] = [[], [], []];
  rows.forEach((row, j) => {
    let from = -1;
    for (let i = 0; i <= row.length; i++) {
      const c = i < row.length ? row[i] : " ";
      if (c !== " " && from < 0) from = i;
      if (c === " " && from >= 0) {
        paper.push(from, j, i - from);
        from = -1;
      }
      const depth = DEPTHS.indexOf(c);
      if (depth >= 0) inks[depth].push(i, j);
    }
  });
  return { paper: Float32Array.from(paper), inks: inks.map((list) => Float32Array.from(list)) };
}
const IDLE = 0;
const BLINK = 1;
const TELL = 2;
const HAPPY = 3;
const FACES: Plate[][] = [
  [MAODOU_IDLE, MAODOU_BLINK, MAODOU_WINK, MAODOU_HAPPY].map(plate),
  [MAO2ND_IDLE, MAO2ND_BLINK, MAO2ND_PUFF, MAO2ND_HAPPY].map(plate),
];

/** Every hundredth of the ink, mixed once. */
const TONES: string[] = Array.from({ length: 101 }, (_, i) => ink(i / 100));
const tone = (a: number) => TONES[a <= 0 ? 0 : a >= 1 ? 100 : (a * 100 + 0.5) | 0];
const DEPTH_INK = [TONES[20], TONES[50], TONES[88]];

const F_HUD = typeFont(8.5);
const F_HUD_BOLD = typeFont(8.5, "bold");
const F_NOTE = typeFont(9.5);
const F_HEAD = typeFont(13, "bold");
const F_SMALL = typeFont(7.5);
const F_SMALL_BOLD = typeFont(7.5, "bold");
const F_TINY = typeFont(6.5, "bold");

const NO_DASH: number[] = [];
const DRY_A = [9, 2.5, 4, 2];
const DRY_B = [3, 3.5, 6, 2.5];

const AUTO = 0;
const RUN = 1;
const OVER = 2;

const SPREAD = 0;
const PIERCE = 1;
const SLOW = 2;
const POWER_MARK = ["S", "P", "T"];
const POWER_NAME = [site.steam.powerSpread, site.steam.powerPierce, site.steam.powerSlow];
const BOSS_NAME = ["", site.steam.bossMaodou, site.steam.bossMao2nd, site.steam.bossDuo];
const BOSS_PRIZE = [0, 500, 800, 1200];
const BOSS_PRIZE_TEXT = ["", "+500", "+800", "+1200"];
/** What comes after the seventh wave, round and round: 0 a formation, 1 maodou, 2 mao2nd, 3 both. */
const ENCORE = [0, 0, 1, 0, 2, 0, 0, 3];

const STORE = "kissa.steam.hi";
const REFILL = 0.2; // of the ink, per second
const ARC_COST = 0.45;
const ARC_R = 58;
const ARC_HALF = 48;
const WASH_TIME = 0.38;
const WASH_TRAIL = 56;
const MERCY = 1.3; // seconds the nib cannot be hit again
const RIPPLE_R = 75;
const RIPPLE_TIME = 0.55;

/** The same numbers as runtime's rng, without making a generator for every blot. */
let dice = 0;
function roll(): number {
  dice = (dice + 0x6d2b79f5) >>> 0;
  let v = dice;
  v = Math.imul(v ^ (v >>> 15), v | 1);
  v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
  return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
}

/** Where the wash is dry, and the mist ahead of it: one set, drawn the same every time. */
const WASH_N = 26;
const WASH_SET = (() => {
  const g = rng(77);
  return Float32Array.from({ length: WASH_N * 4 }, () => g());
})();

const sag = (dx: number) => ARC_R - Math.sqrt(Math.max(0, ARC_R * ARC_R - dx * dx));
const ease = (k: number) => {
  const v = clamp(k, 0, 1);
  return v * v * (3 - 2 * v);
};
/** True when a beat that comes round `every` seconds, first at `at`, fell between a and b. */
const beat = (a: number, b: number, at: number, every: number) => Math.floor((b - at) / every) > Math.floor((a - at) / every);

type Shot = { x: number; y: number; vx: number; big: boolean; spent: number };
type Bullet = { x: number; y: number; vx: number; vy: number; orb: boolean };
type Blot = { x: number; y: number; at: number; seed: number; size: number };
type Tally = { x: number; y: number; at: number; text: string; long: boolean };
type Spark = { x: number; y: number; vx: number; vy: number; at: number };
type Diver = { i: number; at: number; tx: number; side: number; x: number; y: number };
type Capsule = { x: number; y: number; kind: number; at: number };
type Arc = { x: number; y: number; prev: number; at: number; half: number; struck: number };
type Boss = {
  who: 0 | 1;
  cx: number;
  top: number;
  swing: number;
  x: number;
  y: number;
  face: number;
  tilt: number;
  lean: number;
  aimX: number;
  paws: number;
};

export const invaders: Maker = (host) => {
  const r = rng(404); // the page's own play
  const q = rng(909); // the reader's run
  let field = { w: 352, h: 286 };
  const alive: boolean[] = new Array<boolean>(COLS * ROWS).fill(true);
  let ox = 0;
  let oy = 0;
  let dir = 1;
  let nib = 176;
  let aim = 176;
  const shots: Shot[] = [];
  const drops: Bullet[] = [];
  const blots: Blot[] = [];
  let score = 0;
  let wave = 1;
  let trigger = false;
  let cooled = 0;
  let stunned = -100;
  let cleared = -1;
  let hush = false;

  // The reader's run.
  let mode = AUTO;
  let sceneAt = -100;
  let runAt = -100;
  let overAt = -100;
  let best = false;
  let hi = 0;
  let lives = 3;
  let gauge = 1;
  let bill = 0;
  let grade = 0;
  let marches = 1;
  let stars = 0;
  let et = 0; // the clock the other side keeps; it runs slow under SLOW
  let crowd = COLS * ROWS;

  // The reader's hand.
  let inside = false;
  let out = false;
  let away = 0;
  let lag = 0;
  let byTouch = false;
  let finger = false;
  let lastTouchAt = -100;
  let locked = false;
  let fresh = false;
  let beganAt = -100;
  let holdAt = -1;
  let cue = 0;
  let flashAt = -100;
  let downStamp = 0;
  let downX = 0;
  let restX = 0;
  let stillAt = 0;

  const arcs: Arc[] = [];
  let washAt = -1;
  let washDone = false;
  let washBoss = false;
  const washMark = new Uint8Array(COLS * ROWS);
  let washInk: CanvasGradient | null = null;
  let rippleAt = -100;
  let rippleX = 0;
  let recoilAt = -100;
  const floats: Tally[] = [];
  const sparks: Spark[] = [];

  const bunk = new Uint8Array(3 * ARCH_N);
  const divers: Diver[] = [];
  const diving = new Uint8Array(COLS * ROWS);
  let nextDive = 0;
  let ufoOn = false;
  let ufoX = 0;
  let ufoDir = -1;
  let ufoNext = 0;
  let loot = 0;
  const capsules: Capsule[] = [];
  let power = -1;
  let powerUntil = -100;

  const bosses: Boss[] = [];
  let bossHp = 0;
  let bossMax = 1;
  let bossAt = 0;
  let bossDone = -1;
  let pace = 1;
  let zip = 1;

  // Lettering is set again only when what it says has changed.
  let scoreText = "";
  let scoreSaid = -1;
  let scoreMod = 0;
  let scoreW = -1;
  let hiText = "";
  let hiSaid = -1;
  let waveText = "";
  let waveSaid = -1;
  let waveW = -1;
  let labelW = -1;
  let bannerW = -1;
  let overScore = "";
  let overHi = "";

  try {
    const kept = Number(window.localStorage.getItem(STORE));
    if (Number.isFinite(kept) && kept > 0) hi = Math.floor(kept);
  } catch {
    /* no storage: the best score lasts as long as the page does */
  }

  const left = () => (field.w - ((COLS - 1) * GAP_X + SPRITE_W)) / 2;
  const cellX = (i: number) => left() + ox + (i % COLS) * GAP_X;
  const cellY = (i: number) => 34 + oy + Math.floor(i / COLS) * GAP_Y;
  const floor = () => field.h - 14;
  const nibY = () => floor() - 6 * PX - 3;
  const bunkTop = () => nibY() - 28;
  const bunkLeft = (k: number) => field.w * (0.2 + 0.3 * k) - (ARCH_W * PX) / 2;
  const pad = (n: number, mod: number) => String(n % mod).padStart(4, "0");

  function say(name: SoundName): void {
    if (!hush && host.audible()) sound.play(name);
  }

  function muster(): void {
    alive.fill(true);
    ox = 0;
    oy = 0;
    dir = 1;
    drops.length = 0;
    cleared = -1;
  }

  /** The n-th creature still standing, counted from the head of the formation. */
  function nth(n: number, inFormation: boolean): number {
    for (let i = 0; i < alive.length; i++) {
      if (!alive[i] || (inFormation && diving[i])) continue;
      if (n-- === 0) return i;
    }
    return -1;
  }

  function sprite(ctx: CanvasRenderingContext2D, rows: string[], x: number, y: number): void {
    for (let j = 0; j < rows.length; j++) {
      for (let i = 0; i < rows[j].length; i++) {
        if (rows[j][i] === "#") ctx.rect(x + i * PX, y + j * PX, PX - 0.18, PX - 0.18);
      }
    }
  }

  /** A small mark in printed pixels of any size, read from the right when mirrored. */
  function mark(ctx: CanvasRenderingContext2D, rows: readonly string[], x: number, y: number, size: number, mirrored = false): void {
    const gap = size * 0.1;
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j];
      const n = row.length;
      for (let i = 0; i < n; i++) {
        if (row[mirrored ? n - 1 - i : i] === "#") ctx.rect(x + i * size, y + j * size, size - gap, size - gap);
      }
    }
  }

  function splash(x: number, y: number, t: number, seed: number, size: number): void {
    if (blots.length < 30) blots.push({ x, y, at: t, seed, size });
  }

  function lift(x: number, y: number, t: number, text: string, long = false): void {
    if (floats.length >= 12) floats.shift();
    floats.push({ x: clamp(x, 12, field.w - 12), y, at: t, text, long });
  }

  function burst(x: number, y: number, t: number, n: number): void {
    for (let k = 0; k < n && sparks.length < 36; k++) {
      const ang = (k / n) * Math.PI * 2 + q() * 0.8;
      const speed = 22 + q() * 30;
      sparks.push({ x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed - 12, at: t });
    }
  }

  // ---- the page's own play: what the reader finds before touching anything

  function demoStep(t: number, dt: number): void {
    let left0 = 0;
    for (let i = 0; i < alive.length; i++) if (alive[i]) left0++;
    if (left0 === 0) {
      if (cleared < 0) cleared = t;
      if (t - cleared > 1.1) {
        wave++;
        muster();
      }
    } else {
      // Fewer creatures march faster.
      const speed = (15 + (COLS * ROWS - left0) * 0.9 + wave * 1.5) * dir;
      ox += speed * dt;
      let lo = COLS;
      let top = -1;
      let low = 0;
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i]) continue;
        lo = Math.min(lo, i % COLS);
        top = Math.max(top, i % COLS);
        low = Math.max(low, Math.floor(i / COLS));
      }
      const minX = left() + ox + lo * GAP_X;
      const maxX = left() + ox + top * GAP_X + SPRITE_W;
      if ((dir > 0 && maxX > field.w - 4) || (dir < 0 && minX < 4)) {
        dir = -dir;
        oy += 7;
      }
      let standing = left0;
      if (34 + oy + low * GAP_Y + SPRITE_H > nibY() - 6) {
        muster();
        standing = alive.length;
      }
      if (r() < dt * (0.35 + wave * 0.05)) {
        const i = nth(Math.floor(r() * standing), false);
        drops.push({ x: cellX(i) + SPRITE_W / 2, y: cellY(i) + SPRITE_H, vx: 0, vy: 62 + wave * 4, orb: false });
      }
    }

    // The nib, under its own judgement.
    let pick = -1;
    let pickCost = 1e9;
    for (let i = 0; i < alive.length; i++) {
      if (!alive[i]) continue;
      const cost = Math.abs(cellX(i) + SPRITE_W / 2 - nib) - Math.floor(i / COLS) * 14;
      if (cost < pickCost) {
        pickCost = cost;
        pick = i;
      }
    }
    if (pick >= 0) aim = cellX(pick) + SPRITE_W / 2 + dir * 9;
    // It steps out from under a falling drop.
    for (const d of drops) if (Math.abs(d.x - nib) < 10 && d.y > nibY() - 70) aim = nib + (d.x > nib ? -26 : 26);
    nib += clamp(aim - nib, -120 * dt, 120 * dt);
    trigger = pick >= 0 && Math.abs(aim - nib) < 5;
    nib = clamp(nib, SPRITE_W / 2 + 2, field.w - SPRITE_W / 2 - 2);

    cooled -= dt;
    if (trigger && cooled <= 0 && shots.length < 3 && t - stunned > 0.5 && left0 > 0) {
      shots.push({ x: nib, y: nibY() - 2, vx: 0, big: false, spent: 0 });
      cooled = 0.52;
    }
    trigger = false;

    let n = 0;
    for (let k = 0; k < shots.length; k++) {
      const s = shots[k];
      s.y -= 250 * dt;
      if (s.y < 22) continue;
      let hit = false;
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i]) continue;
        const cx = cellX(i);
        const cy = cellY(i);
        if (s.x > cx - 1 && s.x < cx + SPRITE_W + 1 && s.y > cy && s.y < cy + SPRITE_H) {
          alive[i] = false;
          blots.push({ x: cx + SPRITE_W / 2, y: cy + 3.5 * PX, at: t, seed: i * 13 + wave, size: 1 });
          score += (ROWS - Math.floor(i / COLS)) * 10;
          say("pop");
          hit = true;
          break;
        }
      }
      if (!hit) shots[n++] = s;
    }
    shots.length = n;
    n = 0;
    for (let k = 0; k < drops.length; k++) {
      const d = drops[k];
      d.y += d.vy * dt;
      if (d.y > floor()) continue;
      if (Math.abs(d.x - nib) < SPRITE_W / 2 && d.y > nibY() && t - stunned > 1) {
        stunned = t;
        blots.push({ x: nib, y: nibY() + 4, at: t, seed: 7, size: 1 });
        continue;
      }
      drops[n++] = d;
    }
    drops.length = n;
  }

  // ---- the reader's run

  function billing(n: number): number {
    if (n < 8) return n === 3 ? 1 : n === 5 ? 2 : n === 7 ? 3 : 0;
    return ENCORE[(n - 8) % ENCORE.length];
  }

  function clearField(): void {
    shots.length = 0;
    drops.length = 0;
    blots.length = 0;
    floats.length = 0;
    sparks.length = 0;
    divers.length = 0;
    diving.fill(0);
    capsules.length = 0;
    arcs.length = 0;
    bosses.length = 0;
    washAt = -1;
    rippleAt = -100;
    ufoOn = false;
    power = -1;
    powerUntil = -100;
    holdAt = -1;
    cue = 0;
    stunned = -100;
    cooled = 0;
    trigger = false;
  }

  function begin(t: number): void {
    clearField();
    muster();
    mode = RUN;
    sceneAt = t;
    runAt = t;
    beganAt = t;
    best = false;
    score = 0;
    wave = 1;
    lives = 3;
    gauge = 1;
    bill = 0;
    grade = 0;
    marches = 1;
    stars = 0;
    crowd = alive.length;
    out = false;
    away = 0;
    locked = false;
    for (let k = 0; k < 3; k++) bunk.set(ARCH_CELLS, k * ARCH_N);
    nextDive = et + 5;
    ufoNext = t + 9 + q() * 3;
    labelW = -1;
    scoreW = -1;
    waveW = -1;
  }

  function keep(): void {
    try {
      window.localStorage.setItem(STORE, String(hi));
    } catch {
      /* no storage */
    }
  }

  /** Back to the page playing itself. */
  function retire(t: number): void {
    if (mode !== AUTO && score > hi) {
      hi = score;
      keep();
    }
    clearField();
    muster();
    mode = AUTO;
    sceneAt = t;
    score = 0;
    wave = 1;
    out = false;
    finger = false;
  }

  /** The same, for a face that is leaving the table: it is found again already at play. */
  function settle(): void {
    retire(host.now() + warmOffset - lag);
    sceneAt = -100;
    locked = false;
    inside = false;
    if (host.reduced()) return;
    hush = true;
    const stepDt = 1 / 30;
    for (let i = 0; i < 66; i++) {
      warmOffset += stepDt;
      demoStep(host.now() + warmOffset - lag, stepDt);
    }
    hush = false;
    blots.length = 0;
  }

  function finish(t: number): void {
    mode = OVER;
    overAt = t;
    best = score > hi;
    if (best) {
      hi = score;
      keep();
    }
    overScore = `${site.steam.score} ${pad(score, 100000)}`;
    overHi = `${site.steam.hi} ${pad(hi, 100000)}`;
    shots.length = 0;
    drops.length = 0;
    divers.length = 0;
    diving.fill(0);
    capsules.length = 0;
    arcs.length = 0;
    washAt = -1;
    ufoOn = false;
    power = -1;
    holdAt = -1;
  }

  /** The nib is struck. True when that ended the run. */
  function hurt(t: number, always = false): boolean {
    if (!always && t - stunned < MERCY) return false;
    stunned = t;
    lives--;
    holdAt = -1;
    cue = 0;
    splash(nib, nibY() + 4, t, 7, 1.5);
    // A ring of ink runs out from the nib and takes the nearest shots with it.
    rippleAt = t;
    rippleX = nib;
    say("stamp");
    if (lives > 0) return false;
    finish(t);
    return true;
  }

  /** A creature goes down. */
  function fell(i: number, x: number, y: number, t: number, worth: number, fed: boolean): void {
    alive[i] = false;
    washMark[i] = 0;
    if (diving[i]) {
      diving[i] = 0;
      for (const d of divers) if (d.i === i) d.i = -1;
    }
    splash(x, y, t, i * 13 + wave, 1);
    score += (ROWS - Math.floor(i / COLS)) * 10 * worth;
    if (fed) gauge = Math.min(1, gauge + 0.012);
    say("pop");
  }

  /** A shot of theirs is taken out of the air. */
  function wipe(b: Bullet, t: number, points: number): void {
    splash(b.x, b.y, t, ((b.x * 7 + b.y * 3) | 0) + 1, 0.6);
    if (points === 0) return;
    score += points;
    lift(b.x, b.y - 3, t, points === 5 ? "+5" : "+10");
  }

  /** The fish is caught: it leaves a bottle behind. */
  function bag(t: number): void {
    const x = ufoX + FISH_W / 2;
    ufoOn = false;
    ufoNext = t + 16 + q() * 4 + (bill ? 8 : 0);
    score += 150;
    splash(x, FISH_Y + 4, t, 31 + loot, 1.7);
    burst(x, FISH_Y + 4, t, 6);
    lift(x, FISH_Y + 16, t, "+150", true);
    say("pop");
    capsules.push({ x: clamp(x, 12, field.w - 12), y: FISH_Y + 8, kind: loot++ % 3, at: t });
  }

  /** The cats lose some of their patience; at the end of it they are simply pleased. */
  function strike(n: number, t: number): void {
    if (bossDone >= 0 || bosses.length === 0 || et - bossAt < 1.1) return;
    bossHp -= n;
    gauge = Math.min(1, gauge + 0.004 * n);
    if (bossHp > 0) return;
    bossHp = 0;
    bossDone = t;
    score += BOSS_PRIZE[bill];
    stars++;
    for (const b of drops) splash(b.x, b.y, t, ((b.x * 7 + b.y * 3) | 0) + 1, 0.6);
    drops.length = 0;
    let mid = 0;
    for (const b of bosses) {
      b.face = HAPPY;
      b.tilt = 0;
      b.top = b.y;
      burst(b.x, b.y + 16, t, 7);
      mid += b.x / bosses.length;
    }
    lift(mid, bosses[0].y + 50, t, BOSS_PRIZE_TEXT[bill], true);
    // Half of what was eaten out of the shelters grows back.
    for (let k = 0; k < bunk.length; k++) if (!bunk[k] && ARCH_CELLS[k % ARCH_N] && q() < 0.5) bunk[k] = 1;
    say("petal");
  }

  /** Something passing through the shelters from y0 to y1 takes a bite. True if it met any. */
  function gnaw(x: number, y0: number, y1: number): boolean {
    const top = bunkTop();
    const down = y1 > y0;
    const lo = down ? y0 : y1;
    const high = down ? y1 : y0;
    if (high < top || lo > top + ARCH_H * PX) return false;
    for (let k = 0; k < 3; k++) {
      const i = Math.floor((x - bunkLeft(k)) / PX);
      if (i < 0 || i >= ARCH_W) continue;
      const first = Math.floor(((down ? lo : high) - top) / PX);
      const last = Math.floor(((down ? high : lo) - top) / PX);
      const step = down ? 1 : -1;
      for (let j = first; down ? j <= last : j >= last; j += step) {
        if (j < 0 || j >= ARCH_H) continue;
        const at = k * ARCH_N + j * ARCH_W + i;
        if (!bunk[at]) continue;
        bunk[at] = 0;
        const side = i + (q() < 0.5 ? -1 : 1);
        if (q() < 0.6 && side >= 0 && side < ARCH_W) bunk[k * ARCH_N + j * ARCH_W + side] = 0;
        const deep = j + step;
        if (q() < 0.35 && deep >= 0 && deep < ARCH_H) bunk[k * ARCH_N + deep * ARCH_W + i] = 0;
        return true;
      }
      return false;
    }
    return false;
  }

  /** A creature walking through the shelters flattens what it covers. */
  function trample(x: number, y: number): void {
    const top = bunkTop();
    if (y + SPRITE_H < top || y > top + ARCH_H * PX) return;
    for (let k = 0; k < 3; k++) {
      const bx = bunkLeft(k);
      if (x + SPRITE_W < bx || x > bx + ARCH_W * PX) continue;
      const i0 = Math.max(0, Math.floor((x - bx) / PX));
      const i1 = Math.min(ARCH_W - 1, Math.floor((x + SPRITE_W - bx) / PX));
      const j0 = Math.max(0, Math.floor((y - top) / PX));
      const j1 = Math.min(ARCH_H - 1, Math.floor((y + SPRITE_H - top) / PX));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) bunk[k * ARCH_N + j * ARCH_W + i] = 0;
    }
  }

  function advance(): void {
    const was = bill;
    wave++;
    bill = billing(wave);
    cleared = -1;
    drops.length = 0;
    divers.length = 0;
    diving.fill(0);
    bosses.length = 0;
    bossDone = -1;
    bannerW = -1;
    if (was === 0) for (let k = 0; k < 3; k++) bunk.set(ARCH_CELLS, k * ARCH_N);
    if (bill === 0) {
      marches++;
      grade = Math.min(8, marches - 1);
      alive.fill(true);
      ox = 0;
      oy = 0;
      dir = 1;
      crowd = alive.length;
      nextDive = et + 3 + q() * 2;
      return;
    }
    alive.fill(false);
    crowd = 0;
    // The cats have been round before: a little more patience, a little more pace, never more than that.
    const again = Math.min(5, Math.max(0, stars - 3));
    const duo = bill === 3;
    if (bill !== 2) bosses.push(cat(0, duo ? field.w * 0.36 : field.w / 2, duo ? 34 : 44, duo ? 34 : 70));
    if (bill !== 1) bosses.push(cat(1, duo ? field.w * 0.64 : field.w / 2, duo ? 50 : 44, duo ? 34 : 104));
    bossMax = Math.round((bill === 1 ? 56 : bill === 2 ? 76 : 110) * (1 + again * 0.16));
    bossHp = bossMax;
    bossAt = et;
    pace = Math.max(0.74, 1 - again * 0.06);
    zip = Math.min(1.25, 1 + again * 0.05);
  }

  function cat(who: 0 | 1, cx: number, top: number, reach: number): Boss {
    // However narrow the page, a cat stays on it.
    const swing = Math.max(0, Math.min(reach, cx - BOSS_W / 2 - 3, field.w - cx - BOSS_W / 2 - 3));
    return { who, cx, top, swing, x: cx, y: -40, face: IDLE, tilt: 0, lean: 1, aimX: cx, paws: 0 };
  }

  function fire(x: number, y: number, ang: number, speed: number, orb: boolean): void {
    if (drops.length < 40) drops.push({ x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, orb });
  }

  /** A formation wave: the march, what it lets fall, and who breaks away. */
  function march(t: number, edt: number): boolean {
    let lo = COLS;
    let top = -1;
    let low = -1;
    let head = ROWS;
    let ranks = 0;
    crowd = 0;
    for (let i = 0; i < alive.length; i++) {
      if (!alive[i]) continue;
      crowd++;
      if (diving[i]) continue;
      ranks++;
      const col = i % COLS;
      const row = (i / COLS) | 0;
      if (col < lo) lo = col;
      if (col > top) top = col;
      if (row > low) low = row;
      if (row < head) head = row;
    }
    if (crowd === 0) {
      if (cleared < 0) cleared = t;
      else if (t - cleared > 1.1) advance();
      return false;
    }
    ox += (15 + (COLS * ROWS - crowd) * 0.9 + grade * 3.2) * dir * edt;
    if (ranks === 0) return false;
    const minX = left() + ox + lo * GAP_X;
    const maxX = left() + ox + top * GAP_X + SPRITE_W;
    if ((dir > 0 && maxX > field.w - 4) || (dir < 0 && minX < 4)) {
      dir = -dir;
      oy += 7;
    }
    const foot = 34 + oy + low * GAP_Y + SPRITE_H;
    if (foot > bunkTop()) {
      for (let i = low * COLS; i < (low + 1) * COLS; i++) if (alive[i] && !diving[i]) trample(cellX(i), cellY(i));
    }
    if (foot > nibY() - 6) {
      // They reached the foot of the page: it costs a nib, and they start again from the top.
      ox = 0;
      oy = 0;
      dir = 1;
      if (hurt(t, true)) return true;
    }
    if (q() < edt * (0.35 + grade * 0.09)) {
      const i = nth(Math.floor(q() * ranks), true);
      const lean = grade >= 2 ? (q() - 0.5) * 2 * (14 + grade * 3) : 0;
      if (drops.length < 26) drops.push({ x: cellX(i) + SPRITE_W / 2, y: cellY(i) + SPRITE_H, vx: lean, vy: 62 + grade * 6, orb: false });
    }
    if (grade >= 1 && q() < edt * (0.2 + grade * 0.045)) {
      // The back row takes aim.
      let n = Math.floor(q() * COLS);
      for (let k = 0; k < COLS; k++, n = (n + 1) % COLS) {
        const i = head * COLS + n;
        if (!alive[i] || diving[i]) continue;
        const x = cellX(i) + SPRITE_W / 2;
        const y = cellY(i) + SPRITE_H;
        const slope = clamp((nib - x) / Math.max(40, nibY() - y), -0.7, 0.7);
        if (drops.length < 26) fire(x, y, Math.atan2(1, slope), 72 + grade * 5, true);
        break;
      }
    }
    if (grade >= 1 && et > nextDive && divers.length < (grade >= 2 ? 2 : 1) && ranks > 3) {
      nextDive = et + (grade >= 4 ? 3.2 : grade >= 2 ? 4.2 : 6) * (0.8 + q() * 0.4);
      const from = Math.floor(q() * COLS);
      for (let k = 0; k < COLS; k++) {
        const col = (from + k) % COLS;
        let i = -1;
        for (let row = ROWS - 1; row >= 0 && i < 0; row--) if (alive[row * COLS + col]) i = row * COLS + col;
        if (i < 0 || diving[i]) continue;
        diving[i] = 1;
        divers.push({ i, at: et, tx: clamp(nib - SPRITE_W / 2, 4, field.w - SPRITE_W - 4), side: q() < 0.5 ? -1 : 1, x: cellX(i), y: cellY(i) });
        break;
      }
    }
    return false;
  }

  /** One of them leaves its place, swoops down past the nib like a swallow, and climbs back. */
  function swoop(t: number): boolean {
    let n = 0;
    for (let k = 0; k < divers.length; k++) {
      const d = divers[k];
      if (d.i < 0) continue;
      const u = (et - d.at) / 3;
      if (u >= 1) {
        diving[d.i] = 0;
        continue;
      }
      const hx = cellX(d.i);
      const hy = cellY(d.i);
      const s = Math.sin(u * Math.PI);
      d.x = hx + (d.tx - hx) * s * s + Math.sin(u * Math.PI * 2) * 18 * d.side;
      d.y = hy + (nibY() - 3 - hy) * Math.pow(s, 1.5);
      trample(d.x, d.y);
      if (Math.abs(d.x + SPRITE_W / 2 - nib) < 10 && d.y + SPRITE_H > nibY() + 2 && t - stunned > MERCY) {
        splash(d.x + SPRITE_W / 2, d.y + 3.5 * PX, t, d.i * 13 + wave, 1);
        alive[d.i] = false;
        diving[d.i] = 0;
        if (hurt(t)) return true;
        continue;
      }
      divers[n++] = d;
    }
    divers.length = n;
    return false;
  }

  /** A cat on stage: where it is, what face it wears, what it throws. */
  function haunt(t: number, edt: number): void {
    if (bossDone >= 0) {
      const gone = ease((t - bossDone - 1.2) / 0.9);
      for (const b of bosses) b.y = b.top - gone * (b.top + 60);
      if (t - bossDone > 2.3) advance();
      return;
    }
    const duo = bosses.length > 1;
    const p = et - bossAt - 1.1; // time on stage, after the entrance
    const a = p - edt;
    const k = ease((et - bossAt) / 1.1);
    for (const b of bosses) {
      const on = Math.max(0, p);
      b.x = b.cx + Math.sin(on * (b.who ? 0.5 : duo ? 0.5 : 0.55)) * b.swing;
      b.y = -40 + (b.top + 40) * k + Math.sin(on * 1.3 + b.who * 2) * 2.5 * k;
      b.tilt = 0;
      b.face = (et * 0.9 + b.who * 1.7) % 4.2 < 0.16 ? BLINK : IDLE;
      if (p <= 0) continue;
      const mouthY = b.y + 30;
      if (b.who === 0) {
        // maodou: a ring of five, then a tilt of the head and three in a row at the nib.
        if (duo) {
          if (beat(a, p, 0.6, 2.9)) for (let n = -2; n <= 2; n++) fire(b.x, mouthY, Math.PI / 2 + n * 0.38, 60 * zip, true);
          continue;
        }
        const turn = 3.4 * pace;
        const ph = p % turn;
        if (beat(a, p, 0.5, turn)) for (let n = -2; n <= 2; n++) fire(b.x, mouthY, Math.PI / 2 + n * 0.38, 60 * zip, true);
        if (beat(a, p, 1.55, turn)) b.lean = nib > b.x ? 1 : -1;
        if (ph >= 1.55 && ph < 2.42) {
          b.face = TELL;
          b.tilt = 0.09 * b.lean * ease((ph - 1.55) / 0.2) * (1 - ease((ph - 2.32) / 0.1));
        }
        if (beat(a, p, 2.0, turn)) b.aimX = nib;
        if (beat(a, p, 2.0, turn) || beat(a, p, 2.16, turn) || beat(a, p, 2.32, turn)) {
          const slope = clamp((b.aimX - b.x) / Math.max(40, nibY() - mouthY), -1.1, 1.1);
          fire(b.x, mouthY, Math.atan2(1, slope), 96 * zip, true);
        }
      } else {
        // mao2nd: a paw to each side as he sweeps, then a puff and a fan of seven.
        const turn = duo ? 4.6 : 4.8 * pace;
        const ph = p % turn;
        const from = duo ? 1.6 : 0.3;
        const till = duo ? 3.4 : 2.3;
        const every = duo ? 0.24 : 0.2;
        if (ph >= from && ph < till && beat(a, p, 0, every)) {
          const paw = b.paws++ % 2 ? 1 : -1;
          if (drops.length < 40) drops.push({ x: b.x + paw * 14, y: mouthY + 4, vx: 0, vy: 80 * zip, orb: false });
        }
        if (duo) continue;
        if (ph >= 2.75 && ph < 3.2) b.face = TELL;
        if (beat(a, p, 3.2, turn)) for (let n = -3; n <= 3; n++) fire(b.x, mouthY, Math.PI / 2 + n * 0.3, 86 * zip, true);
      }
    }
  }

  /** The reader's shot at (x, y), having come up from y0. True when it is used up. */
  function lands(s: Shot, y0: number, t: number): boolean {
    if (gnaw(s.x, y0, s.y)) return true;
    if (ufoOn && s.y < FISH_Y + 5 * PX && s.y > FISH_Y - 1 && Math.abs(s.x - ufoX - FISH_W / 2) < FISH_W / 2 + 1.5) {
      bag(t);
      return !s.big;
    }
    for (const d of divers) {
      if (d.i < 0) continue;
      if (s.x > d.x - 1 && s.x < d.x + SPRITE_W + 1 && s.y > d.y && s.y < d.y + SPRITE_H) {
        fell(d.i, d.x + SPRITE_W / 2, d.y + 3.5 * PX, t, 2, true);
        return !s.big;
      }
    }
    if (crowd > 0) {
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i] || diving[i]) continue;
        const cx = cellX(i);
        const cy = cellY(i);
        if (s.x > cx - 1 && s.x < cx + SPRITE_W + 1 && s.y > cy && s.y < cy + SPRITE_H) {
          fell(i, cx + SPRITE_W / 2, cy + 3.5 * PX, t, 1, true);
          return !s.big;
        }
      }
    }
    if (bossDone < 0 && et - bossAt >= 1.1) {
      for (let k = 0; k < bosses.length; k++) {
        const b = bosses[k];
        const dx = Math.abs(s.x - b.x);
        if (s.spent & (1 << k) || dx > 21 || s.y < b.y + 5 || s.y > b.y + (dx < 13 ? 33 : 26)) continue;
        splash(s.x, s.y, t, ((s.x * 5) | 0) + k, 0.6);
        say("pop");
        strike(s.big ? 2 : 1, t);
        if (!s.big) return true;
        s.spent |= 1 << k;
      }
    }
    return false;
  }

  /** Does the arc, in the step it has just made, pass over (x, y)? */
  function swept(a: Arc, x: number, y: number, slack: number): boolean {
    const dx = Math.abs(x - a.x);
    if (dx > a.half + slack) return false;
    const drop = sag(Math.min(dx, a.half));
    return y <= a.prev + drop + slack && y >= a.y + drop - slack;
  }

  /** Let go: 1 the arc, 2 the wash, 0 not enough ink gathered. */
  function sweep(t: number, kind: number): void {
    if (kind === 1 && arcs.length < 2) {
      gauge -= ARC_COST;
      arcs.push({ x: nib, y: nibY() - 4, prev: nibY() - 4, at: t, half: ARC_HALF * 0.4, struck: 0 });
    } else if (kind === 2 && washAt < 0) {
      gauge = 0;
      washAt = t;
      washDone = false;
      washBoss = false;
      // The wash is spent on the front line: the lowest creature of every column.
      washMark.fill(0);
      for (let col = 0; col < COLS; col++) {
        for (let row = ROWS - 1; row >= 0; row--) {
          if (!alive[row * COLS + col]) continue;
          washMark[row * COLS + col] = 1;
          break;
        }
      }
    } else {
      return;
    }
    recoilAt = t;
    say("slip");
  }

  const washY = (t: number) => {
    const k = clamp((t - washAt) / WASH_TIME, 0, 1);
    return floor() - (floor() - 17) * (1 - (1 - k) * (1 - k));
  };

  function runStep(t: number, dt: number): void {
    const edt = power === SLOW && t < powerUntil ? dt * 0.45 : dt;
    et += edt;
    gauge = Math.min(1, gauge + dt * REFILL);

    if (holdAt >= 0) {
      const held = t - holdAt;
      const stage = held >= 0.95 && gauge >= 0.95 ? 2 : held >= 0.35 && gauge >= ARC_COST ? 1 : 0;
      if (stage > cue) {
        cue = stage;
        flashAt = t;
        say("key");
      }
    }

    if (bill === 0) {
      if (march(t, edt)) return;
    } else {
      haunt(t, edt);
    }
    if (swoop(t)) return;

    // The fish, and what it dropped.
    if (ufoOn) {
      ufoX += ufoDir * 46 * dt;
      if (ufoX < -FISH_W - 2 || ufoX > field.w + 2) {
        ufoOn = false;
        ufoNext = t + 16 + q() * 4 + (bill ? 8 : 0);
      }
    } else if (t > ufoNext) {
      ufoOn = true;
      ufoDir = -ufoDir;
      ufoX = ufoDir > 0 ? -FISH_W : field.w;
    }
    let n = 0;
    for (let k = 0; k < capsules.length; k++) {
      const c = capsules[k];
      c.y += 34 * dt;
      if (c.y > floor() - 3) continue;
      if (Math.abs(c.x - nib) < 11 && c.y > nibY() - 5) {
        power = c.kind;
        powerUntil = t + 6.5;
        say("pen");
        continue;
      }
      capsules[n++] = c;
    }
    capsules.length = n;

    // The nib follows the hand, a little more carefully while it gathers ink.
    nib += (aim - nib) * Math.min(1, dt * (holdAt >= 0 ? 9 : 18));
    nib = clamp(nib, SPRITE_W / 2 + 2, field.w - SPRITE_W / 2 - 2);

    cooled -= dt;
    const lull = bill === 0 ? crowd === 0 : bossDone >= 0;
    if (holdAt < 0 && cooled <= 0 && t - stunned > 0.4 && !lull) {
      const kit = t < powerUntil ? power : -1;
      const y = nibY() - 2;
      if (kit === SPREAD && shots.length < 9) {
        for (let k = -1; k <= 1; k++) shots.push({ x: nib + k * 1.5, y, vx: k * 58, big: false, spent: 0 });
        cooled = 0.36;
      } else if (kit !== SPREAD && shots.length < 4) {
        shots.push({ x: nib, y, vx: 0, big: kit === PIERCE, spent: 0 });
        cooled = kit === PIERCE ? 0.38 : 0.3;
      }
    }

    n = 0;
    for (let k = 0; k < shots.length; k++) {
      const s = shots[k];
      const y0 = s.y;
      s.y -= 250 * dt;
      s.x += s.vx * dt;
      if (s.y < 22 || s.x < 0 || s.x > field.w) continue;
      if (lands(s, y0, t)) continue;
      shots[n++] = s;
    }
    shots.length = n;

    const ny = nibY();
    const foot = floor();
    n = 0;
    for (let k = 0; k < drops.length; k++) {
      const b = drops[k];
      const y0 = b.y;
      b.x += b.vx * edt;
      b.y += b.vy * edt;
      if (b.y > foot || b.x < -4 || b.x > field.w + 4) continue;
      if (gnaw(b.x, y0, b.y + 1.6)) continue;
      if (Math.abs(b.x - nib) < 5.2 && b.y > ny + 2 && t - stunned > MERCY) {
        // The run may end here, and the field with it.
        if (hurt(t)) return;
        continue;
      }
      drops[n++] = b;
    }
    drops.length = n;

    // The ring that runs out from a struck nib.
    const ring = (t - rippleAt) / RIPPLE_TIME;
    if (ring < 1) {
      const reach = RIPPLE_R * (1 - (1 - ring) * (1 - ring));
      n = 0;
      for (let k = 0; k < drops.length; k++) {
        const b = drops[k];
        if (Math.hypot(b.x - rippleX, b.y - ny) < reach) wipe(b, t, 0);
        else drops[n++] = b;
      }
      drops.length = n;
    }

    for (let k = arcs.length - 1; k >= 0; k--) {
      const a = arcs[k];
      a.prev = a.y;
      a.y -= 360 * dt;
      a.half = ARC_HALF * Math.min(1, 0.4 + (t - a.at) * 6);
      if (a.y < 6) {
        arcs[k] = arcs[arcs.length - 1];
        arcs.pop();
        continue;
      }
      n = 0;
      for (let j = 0; j < drops.length; j++) {
        const b = drops[j];
        if (swept(a, b.x, b.y, 5)) wipe(b, t, 5);
        else drops[n++] = b;
      }
      drops.length = n;
      if (crowd > 0) {
        for (let i = 0; i < alive.length; i++) {
          if (!alive[i]) continue;
          const x = (diving[i] ? diverX(i) : cellX(i)) + SPRITE_W / 2;
          const y = (diving[i] ? diverY(i) : cellY(i)) + 3.5 * PX;
          if (swept(a, x, y, 7)) fell(i, x, y, t, diving[i] ? 2 : 1, false);
        }
      }
      if (ufoOn && swept(a, ufoX + FISH_W / 2, FISH_Y + 4, 6)) bag(t);
      for (let j = 0; j < bosses.length; j++) {
        const b = bosses[j];
        if (a.struck & (1 << j) || Math.abs(b.x - a.x) > a.half + 18) continue;
        const drop = sag(clamp(b.x - a.x, -a.half, a.half));
        if (a.y + drop > b.y + 33 || a.prev + drop < b.y) continue;
        a.struck |= 1 << j;
        splash(clamp(b.x, a.x - a.half, a.x + a.half), b.y + 28, t, 51 + j, 1.4);
        strike(6, t);
      }
    }

    if (washAt >= 0 && !washDone) {
      const yf = washY(t);
      n = 0;
      for (let k = 0; k < drops.length; k++) {
        const b = drops[k];
        if (b.y >= yf) wipe(b, t, 10);
        else drops[n++] = b;
      }
      drops.length = n;
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i] || !(washMark[i] || diving[i])) continue;
        const x = (diving[i] ? diverX(i) : cellX(i)) + SPRITE_W / 2;
        const y = (diving[i] ? diverY(i) : cellY(i)) + 3.5 * PX;
        if (y >= yf) fell(i, x, y, t, 1, false);
      }
      if (ufoOn && FISH_Y + 4 >= yf) bag(t);
      if (!washBoss && bosses.length > 0) {
        let low = 0;
        for (const b of bosses) low = Math.max(low, b.y + 30);
        if (low >= yf) {
          washBoss = true;
          for (const b of bosses) splash(b.x, b.y + 28, t, 61 + b.who, 1.4);
          strike(Math.max(10, Math.round(bossMax * 0.12)), t);
        }
      }
      if (t - washAt >= WASH_TIME) washDone = true;
    }
    if (washAt >= 0 && t - washAt > WASH_TIME * 1.9) washAt = -1;
  }

  function diverX(i: number): number {
    for (const d of divers) if (d.i === i) return d.x;
    return cellX(i);
  }
  function diverY(i: number): number {
    for (const d of divers) if (d.i === i) return d.y;
    return cellY(i);
  }

  /** What has dried is taken off the list. */
  function tidy(t: number, dt: number): void {
    let n = 0;
    for (let k = 0; k < blots.length; k++) if (t - blots[k].at < 0.45) blots[n++] = blots[k];
    blots.length = n;
    n = 0;
    for (let k = 0; k < floats.length; k++) if (t - floats[k].at < (floats[k].long ? 1.4 : 0.8)) floats[n++] = floats[k];
    floats.length = n;
    n = 0;
    for (let k = 0; k < sparks.length; k++) {
      const s = sparks[k];
      if (t - s.at > 0.9) continue;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 46 * dt;
      sparks[n++] = s;
    }
    sparks.length = n;
  }

  // ---- drawing

  function drawFloor(ctx: CanvasRenderingContext2D, w: number, fk: number): void {
    const y = floor();
    if (fk <= 0) {
      ctx.fillStyle = TONES[30];
      for (let x = 0; x < w; x += 4) ctx.fillRect(x, y, 1.4, 0.6);
      return;
    }
    // The rule is the ink that is left. Spent, it empties from the middle;
    // it soaks back in from both ends, like ink into cotton paper.
    let said = -1;
    for (let x = 0; x < w; x += 4) {
      const d = Math.abs(x + 0.7 - w / 2) / (w / 2);
      const wet = d - (1 - gauge);
      let a = wet >= 0 ? 0.38 : wet > -0.05 ? 0.24 : 0.1;
      if (gauge >= 1 && d < 0.14) a = 0.55;
      const level = Math.round((0.3 + (a - 0.3) * fk) * 100);
      if (level !== said) {
        said = level;
        ctx.fillStyle = TONES[level];
      }
      ctx.fillRect(x, y, 1.4, 0.6);
    }
  }

  function drawBoss(ctx: CanvasRenderingContext2D, b: Boss): void {
    const face = FACES[b.who][b.face];
    const x = b.x - BOSS_W / 2;
    const y = b.y;
    if (b.tilt !== 0) {
      ctx.save();
      ctx.translate(b.x, y + 18);
      ctx.rotate(b.tilt);
      ctx.translate(-b.x, -(y + 18));
    }
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    const p = face.paper;
    for (let k = 0; k < p.length; k += 3) ctx.rect(x + p[k] * BOSS_PX, y + p[k + 1] * BOSS_PX, p[k + 2] * BOSS_PX, BOSS_PX + 0.25);
    ctx.fill();
    for (let depth = 0; depth < 3; depth++) {
      const cells = face.inks[depth];
      ctx.fillStyle = DEPTH_INK[depth];
      ctx.beginPath();
      for (let k = 0; k < cells.length; k += 2) ctx.rect(x + cells[k] * BOSS_PX, y + cells[k + 1] * BOSS_PX, BOSS_PX - 0.22, BOSS_PX - 0.22);
      ctx.fill();
    }
    if (b.tilt !== 0) ctx.restore();
  }

  function drawCharge(ctx: CanvasRenderingContext2D, t: number, tipY: number): void {
    const held = t - holdAt;
    const able = gauge >= ARC_COST;
    const k = clamp(held / 0.95, 0, 1);
    // A dotted ring drawing in on the tip, and motes of ink curving into it.
    const rad = 14 - 9 * k;
    ctx.fillStyle = TONES[able ? 46 : 18];
    ctx.beginPath();
    for (let n = 0; n < 14; n++) {
      const ang = (n / 14) * Math.PI * 2 + t * 0.9;
      const x = nib + Math.cos(ang) * rad;
      const y = tipY + Math.sin(ang) * rad;
      ctx.moveTo(x + 0.55, y);
      ctx.arc(x, y, 0.55, 0, Math.PI * 2);
    }
    ctx.fill();
    if (!able) return;
    ctx.fillStyle = TONES[62];
    ctx.beginPath();
    for (let n = 0; n < 5; n++) {
      const ph = (t * 1.7 + n / 5) % 1;
      const far = 17 * (1 - ph);
      const ang = Math.PI * (1.08 + n * 0.21) + ph * 1.6;
      const x = nib + Math.cos(ang) * far;
      const y = tipY - Math.abs(Math.sin(ang)) * far;
      const size = 0.4 + 0.5 * ph;
      ctx.moveTo(x + size, y);
      ctx.arc(x, y, size, 0, Math.PI * 2);
    }
    ctx.fill();
    // The drop that hangs at the tip.
    const drop = cue === 2 ? 2.7 : cue === 1 ? 1.8 : 0.5 + 1.1 * clamp(held / 0.35, 0, 1);
    ctx.fillStyle = TONES[90];
    ctx.beginPath();
    ctx.arc(nib, tipY - drop - 0.6, drop, 0, Math.PI * 2);
    ctx.fill();
    if (t - flashAt < 0.14) {
      // Ready: four short strokes round the tip, gone again at once.
      const reach = drop + 2.2 + (t - flashAt) * 26;
      ctx.beginPath();
      ctx.rect(nib - reach - 2.6, tipY - drop - 0.95, 2.6, 0.7);
      ctx.rect(nib + reach, tipY - drop - 0.95, 2.6, 0.7);
      ctx.rect(nib - 0.35, tipY - drop - 0.6 - reach - 2.6, 0.7, 2.6);
      ctx.fill();
    }
  }

  function drawArc(ctx: CanvasRenderingContext2D, a: Arc): void {
    const f = clamp((a.y - 14) / 26, 0, 1);
    if (f <= 0) return;
    const cy = a.y + ARC_R;
    const span = Math.asin(Math.min(1, a.half / ARC_R));
    const up = -Math.PI / 2;
    ctx.strokeStyle = tone(0.86 * f);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(a.x, cy, ARC_R, up - span, up + span);
    ctx.stroke();
    // Two drier strokes trail it, where the brush was running out.
    ctx.strokeStyle = tone(0.5 * f);
    ctx.lineWidth = 1.2;
    ctx.setLineDash(DRY_A);
    ctx.lineDashOffset = a.x * 0.3;
    ctx.beginPath();
    ctx.arc(a.x, cy + 3.6, ARC_R, up - span * 0.94, up + span * 0.94);
    ctx.stroke();
    ctx.strokeStyle = tone(0.3 * f);
    ctx.lineWidth = 0.7;
    ctx.setLineDash(DRY_B);
    ctx.beginPath();
    ctx.arc(a.x, cy + 6.8, ARC_R, up - span * 0.84, up + span * 0.84);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    ctx.lineDashOffset = 0;
    // Flecks thrown off behind it.
    ctx.fillStyle = tone(0.44 * f);
    ctx.beginPath();
    for (let n = 0; n < 9; n++) {
      const dx = (WASH_SET[n * 4] - 0.5) * 2 * a.half;
      const x = a.x + dx;
      const y = a.y + sag(dx) + 10 + WASH_SET[n * 4 + 1] * 16;
      const size = 0.45 + WASH_SET[n * 4 + 2] * 0.6;
      ctx.moveTo(x + size, y);
      ctx.arc(x, y, size, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  function drawWash(ctx: CanvasRenderingContext2D, w: number, t: number): void {
    const k = (t - washAt) / WASH_TIME;
    const f = k < 1 ? 1 : 1 - (k - 1) / 0.9;
    if (f <= 0) return;
    const yf = washY(t);
    const foot = floor();
    // The wash behind the front, thinner the further it lies behind: one
    // gradient, mixed once and carried along with the front.
    const trail = Math.min(WASH_TRAIL, foot - yf - 1);
    if (trail > 0) {
      if (!washInk) {
        washInk = ctx.createLinearGradient(0, 0, 0, WASH_TRAIL);
        washInk.addColorStop(0, ink(0.2));
        washInk.addColorStop(0.3, ink(0.11));
        washInk.addColorStop(1, ink(0));
      }
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * f;
      ctx.translate(0, yf + 1);
      ctx.fillStyle = washInk;
      ctx.fillRect(0, 0, w, trail);
      ctx.translate(0, -(yf + 1));
      ctx.globalAlpha = alpha;
    }
    // The front: a dark wet edge, broken where the brush ran dry.
    ctx.fillStyle = tone(0.5 * f);
    ctx.beginPath();
    let x = 0;
    for (let n = 0; n < WASH_N && x < w; n++) {
      const len = 8 + WASH_SET[n * 4] * 22;
      ctx.rect(x, yf - 0.9 + (WASH_SET[n * 4 + 1] - 0.5) * 1.2, Math.min(len, w - x), 1.7);
      x += len + 0.8 + WASH_SET[n * 4 + 2] * 3;
    }
    ctx.fill();
    ctx.fillStyle = tone(0.3 * f);
    ctx.beginPath();
    x = 5;
    for (let n = 0; n < WASH_N && x < w; n++) {
      const len = 5 + WASH_SET[n * 4 + 3] * 15;
      ctx.rect(x, yf + 2 + WASH_SET[n * 4] * 2.4, Math.min(len, w - x), 0.8);
      x += len + 4 + WASH_SET[n * 4 + 1] * 9;
    }
    // A mist of fine dots ahead of it.
    if (k < 1) {
      for (let n = 0; n < WASH_N; n++) {
        const mx = WASH_SET[n * 4 + 3] * w;
        const my = yf - 3 - WASH_SET[n * 4 + 2] * 13;
        if (my < 19) continue;
        const size = 0.35 + WASH_SET[n * 4 + 1] * 0.5;
        ctx.moveTo(mx + size, my);
        ctx.arc(mx, my, size, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  let prewarmed = false;
  let warmOffset = 0;

  return {
    resize(d) {
      field = { w: d.w, h: d.h };
      nib = clamp(nib, 10, d.w - 10);
      labelW = -1;
      scoreW = -1;
      waveW = -1;
      // Pre-step ~2.2 s silently once so even a direct jump from the index never
      // reveals a frozen initial grid before motion catches up.
      if (!prewarmed && !host.reduced()) {
        prewarmed = true;
        hush = true;
        const stepDt = 1 / 30;
        for (let i = 0; i < 66; i++) {
          warmOffset += stepDt;
          demoStep(warmOffset, stepDt);
          tidy(warmOffset, stepDt);
        }
        hush = false;
      }
    },
    frame({ ctx, w, h }, t0, dt) {
      const still = host.reduced();
      if (mode !== AUTO) {
        const now = t0 + warmOffset - lag;
        if (!host.audible()) {
          settle();
        } else if (mode === OVER) {
          if (now - overAt > 8) {
            retire(now);
            locked = inside;
          }
        } else if (byTouch) {
          // A run left alone by the finger that began it does not play on for ever.
          if (!finger && now - lastTouchAt > 15) retire(now);
        } else if (out) {
          // The mouse has left: the run waits a while for it, then the page takes the nib back.
          away += dt;
          lag += dt;
          if (away > 4.5) retire(t0 + warmOffset - lag);
        }
      }
      const t = t0 + warmOffset - lag;
      const paused = mode === RUN && !byTouch && out;
      const runs = mode !== AUTO || !still;
      if (dt > 0) {
        if (mode === AUTO) {
          if (!still) demoStep(t, dt);
        } else if (mode === RUN && !paused) {
          runStep(t, dt);
        }
        tidy(t, paused ? 0 : dt);
      }

      const fk = mode === AUTO ? 0 : clamp((t - runAt) / 0.5, 0, 1);
      const sinking = mode === OVER ? clamp((overAt + 8 - t) / 0.6, 0, 1) : 1;

      // The head of the page: score, wave, who has the nib.
      ctx.globalAlpha = 1;
      ctx.textBaseline = "alphabetic";
      ctx.font = F_HUD_BOLD;
      ctx.fillStyle = TONES[62];
      ctx.textAlign = "left";
      const mod = mode === AUTO ? 10000 : 100000;
      if (score !== scoreSaid || mod !== scoreMod) {
        scoreSaid = score;
        scoreMod = mod;
        const text = `${site.steam.score} ${pad(score, mod)}`;
        if (text.length !== scoreText.length) scoreW = -1;
        scoreText = text;
      }
      ctx.fillText(scoreText, 0, 10);
      if (fk > 0) {
        if (scoreW < 0) scoreW = ctx.measureText(scoreText).width;
        if (labelW < 0) labelW = ctx.measureText(site.steam.playing).width;
        const top = Math.max(hi, score);
        if (top !== hiSaid) {
          hiSaid = top;
          hiText = `${site.steam.hi} ${pad(top, 100000)}`;
        }
        ctx.font = F_HUD;
        ctx.fillStyle = tone(0.46 * fk);
        ctx.fillText(hiText, scoreW + 9, 10);
      }
      ctx.textAlign = "center";
      ctx.font = F_HUD;
      ctx.fillStyle = TONES[46];
      if (wave !== waveSaid) {
        waveSaid = wave;
        waveText = `${site.steam.wave} ${String(wave).padStart(2, "0")}`;
        waveW = -1;
      }
      ctx.fillText(waveText, w / 2, 10);
      if (stars > 0 && fk > 0) {
        // One small star for every cat pleased.
        if (waveW < 0) waveW = ctx.measureText(waveText).width;
        const x = w / 2 + waveW / 2 + 6;
        ctx.fillStyle = tone(0.7 * fk);
        ctx.beginPath();
        const shown = stars > 3 ? 1 : stars;
        for (let k = 0; k < shown; k++) mark(ctx, STAR, x + k * 6.6, 4.4, 1);
        ctx.fill();
        if (stars > 3) {
          ctx.textAlign = "left";
          ctx.fillText(String(stars), x + 7.5, 10);
        }
      }
      ctx.textAlign = "right";
      ctx.font = F_HUD_BOLD;
      const lit = mode === RUN && (!paused || Math.floor(away * 2.4) % 2 === 0);
      ctx.fillStyle = TONES[lit ? 82 : 50];
      ctx.fillText(mode === AUTO ? site.steam.auto : site.steam.playing, w, 10);
      if (fk > 0) {
        // Three nibs: the ones still in hand, and the ones spent.
        const x = w - labelW - 7 - 3 * 6 - 2 * 2.4;
        for (let pass = 0; pass < 2; pass++) {
          ctx.fillStyle = tone((pass ? 0.18 : 0.85) * fk);
          ctx.beginPath();
          for (let k = 0; k < 3; k++) if (k < lives === (pass === 0)) mark(ctx, LIFE, x + k * 8.4, 4.6, 1.2);
          ctx.fill();
        }
      }
      ctx.fillStyle = TONES[16];
      ctx.fillRect(0, 17, w, 0.5);
      // The foot of the field, a dotted rule.
      drawFloor(ctx, w, fk);
      if (mode !== AUTO && t < powerUntil && power >= 0) {
        const leftOf = powerUntil - t;
        ctx.font = F_SMALL;
        ctx.textAlign = "left";
        ctx.fillStyle = TONES[leftOf > 1.5 || Math.floor(t * 6) % 2 === 0 ? 60 : 24];
        ctx.fillText(POWER_NAME[power], 0, h - 3.5);
      }

      // Everything on the field comes in, and goes out, together.
      ctx.globalAlpha = clamp((t - sceneAt) / 0.35, 0, 1) * sinking;
      // When the run is over, what is left of them fades out of the paper under the lettering.
      const dim = mode === OVER ? 1 - clamp((t - overAt) / 0.6, 0, 1) : 1;

      if (fk > 0 && mode === RUN) {
        ctx.fillStyle = tone(0.78 * fk);
        ctx.beginPath();
        const top = bunkTop();
        for (let k = 0; k < 3; k++) {
          const bx = bunkLeft(k);
          for (let c = 0; c < ARCH_N; c++) {
            if (bunk[k * ARCH_N + c]) ctx.rect(bx + (c % ARCH_W) * PX, top + Math.floor(c / ARCH_W) * PX, PX - 0.18, PX - 0.18);
          }
        }
        ctx.fill();
      }

      const pose = Math.floor(t * 1.8) % 2;
      for (let row = 0; row < ROWS && dim > 0; row++) {
        ctx.beginPath();
        for (let col = 0; col < COLS; col++) {
          const i = row * COLS + col;
          if (!alive[i] || diving[i]) continue;
          sprite(ctx, CREATURES[row === 0 ? 2 : row < 3 ? 1 : 0][(pose + col) % 2], cellX(i), cellY(i));
        }
        ctx.fillStyle = tone((0.88 - row * 0.1) * dim);
        ctx.fill();
      }
      if (divers.length > 0) {
        ctx.beginPath();
        for (const d of divers) {
          const row = Math.floor(d.i / COLS);
          sprite(ctx, CREATURES[row === 0 ? 2 : row < 3 ? 1 : 0][Math.floor(t * 5) % 2], d.x, d.y);
        }
        ctx.fillStyle = TONES[82];
        ctx.fill();
      }

      if (ufoOn) {
        ctx.beginPath();
        mark(ctx, FISH, ufoX, FISH_Y, PX, ufoDir > 0);
        ctx.fillStyle = TONES[80];
        ctx.fill();
      }
      for (const c of capsules) {
        // A bottle of ink, turning as it falls, with the letter of what is in it.
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(Math.sin((t - c.at) * 2.6) * 0.42);
        ctx.fillStyle = TONES[84];
        ctx.beginPath();
        ctx.rect(-4.6, -3.4, 9.2, 8);
        ctx.rect(-1.9, -5.6, 3.8, 2.2);
        ctx.fill();
        ctx.fillStyle = PAPER;
        ctx.fillRect(-3.5, -2.3, 7, 5.8);
        ctx.font = F_TINY;
        ctx.textAlign = "center";
        ctx.fillStyle = TONES[90];
        ctx.fillText(POWER_MARK[c.kind], 0, 2.9);
        ctx.restore();
      }

      const ny = nibY() + (t - recoilAt < 0.06 ? 2 : 0);
      const dazed = t - stunned < (mode === AUTO ? 0.9 : MERCY);
      if (mode !== OVER && (!dazed || Math.floor(t * 14) % 2 === 0)) {
        ctx.beginPath();
        sprite(ctx, NIB, nib - SPRITE_W / 2, ny);
        ctx.fillStyle = TONES[92];
        ctx.fill();
      }

      ctx.fillStyle = TONES[92];
      ctx.beginPath();
      for (const s of shots) {
        const rad = s.big ? 2.4 : 1.5;
        ctx.moveTo(s.x + rad, s.y);
        ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.fillStyle = TONES[60];
      ctx.beginPath();
      let orbs = 0;
      for (const d of drops) {
        if (d.orb) {
          orbs++;
          continue;
        }
        ctx.moveTo(d.x, d.y - 3.4);
        ctx.quadraticCurveTo(d.x + 2, d.y + 0.6, d.x, d.y + 1.6);
        ctx.quadraticCurveTo(d.x - 2, d.y + 0.6, d.x, d.y - 3.4);
      }
      ctx.fill();
      if (orbs > 0) {
        ctx.fillStyle = TONES[74];
        ctx.beginPath();
        for (const d of drops) {
          if (!d.orb) continue;
          ctx.moveTo(d.x + 2.2, d.y);
          ctx.arc(d.x, d.y, 2.2, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      if (bosses.length > 0) {
        const gone = mode === OVER ? ease((t - overAt) / 0.7) * 130 : 0;
        // Coming and going they pass under the rule at the head of the field, not over the lettering.
        const passing = mode === OVER || bossDone >= 0 || et - bossAt < 1.1;
        if (passing) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 17.5, w, h);
          ctx.clip();
        }
        let under = 0;
        for (const b of bosses) {
          b.y -= gone;
          drawBoss(ctx, b);
          b.y += gone;
          under = Math.max(under, b.top + 15 * BOSS_PX + 7);
        }
        if (bossDone >= 0 && mode === RUN && t - bossDone < 1.5) {
          const k = (t - bossDone) / 1.2;
          ctx.fillStyle = tone(0.88 * clamp((1.5 - (t - bossDone)) / 0.3, 0, 1));
          ctx.beginPath();
          for (const b of bosses) mark(ctx, HEART, b.x - 2.5 * PX, b.y - 9 - 5 * ease(k), PX);
          ctx.fill();
        }
        if (passing) ctx.restore();
        if (bossDone < 0 && mode === RUN) {
          // Their patience, a pencil line under them.
          const k = ease((et - bossAt) / 1.1);
          ctx.fillStyle = tone(0.14 * k);
          ctx.fillRect(w / 2 - 55, under, 110, 1.5);
          ctx.fillStyle = tone(0.72 * k);
          ctx.fillRect(w / 2 - 55, under, (110 * bossHp) / bossMax, 1.5);
          const tell = bosses[0].who === 1 && bosses[0].face === TELL;
          if (tell) {
            // A glint by his ear before the fan.
            const b = bosses[0];
            const size = 1.6 + 1.4 * Math.abs(Math.sin(et * 14));
            ctx.fillStyle = TONES[80];
            ctx.beginPath();
            ctx.rect(b.x + 25 - size, b.y + 2.6, size * 2, 0.8);
            ctx.rect(b.x + 24.6, b.y + 3 - size, 0.8, size * 2);
            ctx.fill();
          }
        }
      }

      for (const a of arcs) drawArc(ctx, a);
      if (washAt >= 0) drawWash(ctx, w, t);
      const ring = (t - rippleAt) / RIPPLE_TIME;
      if (ring < 1 && ring >= 0) {
        const reach = RIPPLE_R * (1 - (1 - ring) * (1 - ring));
        ctx.strokeStyle = tone(0.5 * (1 - ring));
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(rippleX, nibY() + 4, reach, Math.PI, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = tone(0.28 * (1 - ring));
        ctx.lineWidth = 0.7;
        ctx.setLineDash(DRY_B);
        ctx.beginPath();
        ctx.arc(rippleX, nibY() + 4, reach * 0.8, Math.PI, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash(NO_DASH);
      }
      if (mode === RUN) {
        if (holdAt >= 0) {
          drawCharge(ctx, t, ny - 1);
        } else if (byTouch && gauge >= ARC_COST) {
          // Enough ink to sweep with: a drop waits at the tip.
          ctx.fillStyle = TONES[gauge >= 1 ? 90 : 62];
          ctx.beginPath();
          ctx.arc(nib, ny - 2.6, gauge >= 1 ? 1.7 : 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // A hit leaves a splash of ink that the paper drinks.
      for (const b of blots) {
        const k = (t - b.at) / 0.45;
        dice = b.seed >>> 0;
        ctx.fillStyle = tone(0.7 * (1 - k));
        ctx.beginPath();
        const dots = b.size < 1 ? 5 : 9;
        for (let n = 0; n < dots; n++) {
          const ang = roll() * Math.PI * 2;
          const dist = (3 + roll() * 10) * (0.3 + 0.7 * k) * b.size;
          const rad = (0.5 + roll() * 1.5) * (1 - 0.5 * k) * Math.min(1.25, b.size);
          const x = b.x + Math.cos(ang) * dist;
          const y = b.y + Math.sin(ang) * dist;
          ctx.moveTo(x + rad, y);
          ctx.arc(x, y, rad, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      if (sparks.length > 0) {
        ctx.fillStyle = TONES[72];
        ctx.beginPath();
        for (const s of sparks) {
          const size = 1.5 * (1 - (t - s.at) / 0.9);
          ctx.rect(s.x - size, s.y - 0.35, size * 2, 0.7);
          ctx.rect(s.x - 0.35, s.y - size, 0.7, size * 2);
        }
        ctx.fill();
      }
      if (floats.length > 0) {
        ctx.font = F_TINY;
        ctx.textAlign = "center";
        for (const f of floats) {
          const k = (t - f.at) / (f.long ? 1.4 : 0.8);
          ctx.fillStyle = tone(0.8 * (1 - k * k));
          ctx.fillText(f.text, f.x, f.y - 12 * k);
        }
      }

      ctx.textAlign = "center";
      if ((mode === AUTO || (mode === RUN && bill === 0)) && !alive.includes(true)) {
        ctx.font = F_NOTE;
        ctx.fillStyle = TONES[60];
        ctx.fillText(site.steam.cleared, w / 2, h * 0.36);
      }
      if (mode === RUN && bill > 0 && bossDone < 0 && et - bossAt < 1.25) {
        // The cat is announced, between two short rules.
        const k = et - bossAt;
        const a = clamp(k / 0.15, 0, 1) * clamp((1.25 - k) / 0.25, 0, 1);
        const name = BOSS_NAME[bill];
        ctx.font = F_NOTE;
        ctx.fillStyle = tone(0.74 * a);
        ctx.fillText(name, w / 2, h * 0.5);
        if (bannerW < 0) bannerW = ctx.measureText(name).width;
        const half = bannerW / 2 + 7;
        ctx.fillStyle = tone(0.4 * a);
        ctx.fillRect(w / 2 - half - 13, h * 0.5 - 3.4, 13, 0.6);
        ctx.fillRect(w / 2 + half, h * 0.5 - 3.4, 13, 0.6);
      }

      if (mode === OVER) {
        ctx.globalAlpha = clamp((t - overAt - 0.3) / 0.3, 0, 1) * sinking;
        const y = h * 0.4;
        ctx.font = F_HEAD;
        ctx.fillStyle = TONES[86];
        ctx.fillText(site.steam.gameOver, w / 2, y);
        ctx.font = F_HUD;
        ctx.fillStyle = TONES[60];
        ctx.textAlign = "right";
        ctx.fillText(overScore, w / 2 - 7, y + 15);
        ctx.textAlign = "left";
        ctx.fillText(overHi, w / 2 + 7, y + 15);
        ctx.fillRect(w / 2 - 0.7, y + 11.3, 1.4, 1.4);
        ctx.textAlign = "center";
        if (best) {
          ctx.font = F_SMALL_BOLD;
          ctx.fillStyle = TONES[74];
          ctx.fillText(site.steam.newBest, w / 2, y + 27);
        }
        ctx.font = F_SMALL;
        ctx.fillStyle = tone(0.36 + 0.2 * (0.5 + 0.5 * Math.sin(t * 3.2)));
        ctx.fillText(site.steam.retry, w / 2, y + (best ? 39 : 28));
      }
      ctx.globalAlpha = 1;
      return runs ? 0 : null;
    },
    pointer(kind, p, e) {
      const now = host.now() + warmOffset - lag;
      const touch = e.pointerType !== "mouse";
      if (kind === "leave") {
        if (touch) return;
        inside = false;
        locked = false;
        if (mode === RUN && !byTouch) {
          out = true;
          away = 0;
          holdAt = -1;
          cue = 0;
        }
        host.wake();
        return;
      }
      byTouch = touch;
      if (touch) {
        lastTouchAt = now;
        if (kind === "down") finger = true;
        else if (kind === "up") finger = false;
      } else {
        inside = true;
        out = false;
      }
      aim = p.x;
      if (mode === AUTO) {
        // A mouse found resting here when a game ended has to ask again.
        if (kind === "up" || (locked && kind === "move")) return;
        begin(now);
        fresh = true;
      } else if (mode === OVER) {
        if (kind === "down" && now - overAt > 0.45) {
          begin(now);
          fresh = true;
        }
      } else if (kind === "down") {
        // The press that began the run only began it.
        fresh = now - beganAt < 0.02;
        if (touch) {
          downStamp = e.timeStamp;
          downX = p.x;
          restX = p.x;
          stillAt = now;
        } else if (!fresh) {
          holdAt = now;
          cue = 0;
        }
      } else if (kind === "move") {
        if (touch && Math.abs(p.x - restX) > 3) {
          restX = p.x;
          stillAt = now;
        }
      } else if (kind === "up") {
        const released = e.type === "pointerup" && !fresh;
        if (touch) {
          // A tap, or a finger lifted after resting: sweep with whatever ink there is.
          const tap = e.timeStamp - downStamp < 200 && Math.abs(p.x - downX) < 10;
          if (released && (tap || now - stillAt > 0.3)) sweep(now, gauge >= 1 ? 2 : gauge >= ARC_COST ? 1 : 0);
        } else if (holdAt >= 0) {
          const held = now - holdAt;
          if (released) sweep(now, held >= 0.95 && gauge >= 0.95 ? 2 : held >= 0.35 && gauge >= ARC_COST ? 1 : 0);
          holdAt = -1;
          cue = 0;
        }
        fresh = false;
      }
      host.wake();
    },
    rest() {
      if (mode === AUTO) return false;
      settle();
      return true;
    },
  };
};
