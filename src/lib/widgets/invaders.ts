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
const SIGHT_DASH = [2.2, 3.2];
const HALO_DASH = [2.6, 3.4];

const B_DROP = 0;
const B_ORB = 1;
const B_CLAW = 2;
const B_SPARK = 3;
const MAX_DROPS = 68;
const DUO_CALLOUT: readonly string[] = ["CROSS STITCH", "PINCHER POUNCE", "TWIN ORBIT", "TWIN FINALE"];

/** Combinatorial wave & encore-boss mutator flags. */
const MOD_SPLIT = 1 << 0;
const MOD_WIND = 1 << 1;
const MOD_RICOCHET = 1 << 2;
const MOD_VOLLEY = 1 << 3;
const MOD_SWOOP = 1 << 4;
const MOD_ARMOR = 1 << 5;
const MOD_ESCORT = 1 << 6;
const MOD_OVERDRIVE = 1 << 7;

const FORM_MOD_POOL: readonly number[] = [MOD_SPLIT, MOD_WIND, MOD_RICOCHET, MOD_VOLLEY, MOD_SWOOP, MOD_ARMOR];
const BOSS_MOD_POOL: readonly number[] = [MOD_ESCORT, MOD_WIND, MOD_RICOCHET, MOD_OVERDRIVE];
const STREAK_LABELS: readonly string[] = ["", "1.25", "1.5", "1.75", "2.0"];

/** Mirror a 4-bit half-row (bit 3 = col 0 .. bit 0 = col 3) into a symmetric 8-bit row. */
function mirrorRow(half: number): number {
  let row = 0;
  for (let c = 0; c < 4; c++) {
    if ((half >> (3 - c)) & 1) row |= (1 << c) | (1 << (7 - c));
  }
  return row;
}

/** Pack four 4-bit symmetric half-rows into a 32-bit formation mask. */
function packMask(r0: number, r1: number, r2: number, r3: number): number {
  return (mirrorRow(r0) | (mirrorRow(r1) << 8) | (mirrorRow(r2) << 16) | (mirrorRow(r3) << 24)) >>> 0;
}

const MASK_CLASSIC = packMask(0b1111, 0b1111, 0b1111, 0b1111); // 32
const MASK_CHEVRON = packMask(0b1111, 0b0111, 0b1011, 0b0011); // 24
const MASK_WINGS = packMask(0b1110, 0b1110, 0b1101, 0b1001); // 22
const CURATED_MASKS: readonly { name: string; mask: number }[] = [
  { name: "FORTRESS", mask: packMask(0b1111, 0b1100, 0b1101, 0b0111) }, // 24
  { name: "LOOM", mask: packMask(0b1010, 0b0101, 0b1011, 0b1101) }, // 20
  { name: "ARCH", mask: packMask(0b0111, 0b1101, 0b1100, 0b1100) }, // 20
  { name: "DIAMOND", mask: packMask(0b0011, 0b0111, 0b1111, 0b0111) }, // 24
];
const PROC_NAMES: readonly string[] = ["CROWN", "PRISM", "SPINDLE", "LATTICE", "WEAVE", "FRAME", "GATE", "CREST"];

function modTitle(bit: number): string {
  if (bit === MOD_SPLIT) return "SPLIT MARCH";
  if (bit === MOD_WIND) return "CROSSWIND";
  if (bit === MOD_RICOCHET) return "RICOCHET";
  if (bit === MOD_VOLLEY) return "VOLLEY";
  if (bit === MOD_SWOOP) return "SWOOP";
  if (bit === MOD_ARMOR) return "ARMORED";
  if (bit === MOD_ESCORT) return "ESCORT";
  if (bit === MOD_OVERDRIVE) return "OVERDRIVE";
  return "";
}

function modShort(bit: number, wind: number): string {
  if (bit === MOD_SPLIT) return "SPLIT";
  if (bit === MOD_WIND) return wind < 0 ? "< WIND" : "WIND >";
  if (bit === MOD_RICOCHET) return "RICOCHET";
  if (bit === MOD_VOLLEY) return "VOLLEY";
  if (bit === MOD_SWOOP) return "SWOOP";
  if (bit === MOD_ARMOR) return "ARMOR";
  if (bit === MOD_ESCORT) return "ESCORT";
  if (bit === MOD_OVERDRIVE) return "OVERDRIVE";
  return "";
}

function formatMods(mods: number, compact: boolean, wind: number): string {
  if (mods === 0) return "";
  const parts: string[] = [];
  for (let b = 0; b < 8; b++) {
    const bit = 1 << b;
    if (mods & bit) parts.push(compact ? modShort(bit, wind) : modTitle(bit));
  }
  return parts.join(" + ");
}

function countBits(mask: number): number {
  let v = mask >>> 0;
  let n = 0;
  while (v) {
    v &= v - 1;
    n++;
  }
  return n;
}

function hashStep(state: number): number {
  let v = (state + 0x9e3779b9) >>> 0;
  v = Math.imul(v ^ (v >>> 16), 0x85ebca6b) >>> 0;
  v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35) >>> 0;
  return (v ^ (v >>> 16)) >>> 0;
}

function genSymmetricMask(seed: number, avoid: number): { name: string; mask: number } {
  let s = seed >>> 0;
  for (let attempt = 0; attempt < 12; attempt++) {
    const halves = [0, 0, 0, 0];
    for (let r = 0; r < ROWS; r++) {
      s = hashStep(s);
      // 1..15 so every row has at least 2 symmetric cells.
      halves[r] = 1 + (s % 15);
    }
    let mask = packMask(halves[0], halves[1], halves[2], halves[3]);
    let total = countBits(mask);
    // Keep density in the sweet spot (18..26 cells) by toggling symmetric pairs.
    for (let guard = 0; guard < 12 && (total < 18 || total > 26); guard++) {
      s = hashStep(s);
      const r = s & 3;
      const bit = 1 << ((s >>> 2) & 3);
      if (total < 18) {
        if (!(halves[r] & bit)) {
          halves[r] |= bit;
          total += 2;
        }
      } else if ((halves[r] & bit) && (halves[r] ^ bit) !== 0) {
        halves[r] ^= bit;
        total -= 2;
      }
    }
    mask = packMask(halves[0], halves[1], halves[2], halves[3]);
    if (mask !== avoid && mask !== MASK_CLASSIC && countBits(mask) >= 16) {
      s = hashStep(s);
      return { name: PROC_NAMES[s % PROC_NAMES.length], mask };
    }
  }
  const fallback = CURATED_MASKS[(seed >>> 3) % CURATED_MASKS.length];
  return fallback.mask === avoid ? CURATED_MASKS[((seed >>> 3) + 1) % CURATED_MASKS.length] : fallback;
}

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
type Bullet = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  orb: boolean;
  kind?: number;
  bounces?: number;
  delay?: number;
  hold?: number;
};
type Blot = { x: number; y: number; at: number; seed: number; size: number };
type Tally = { x: number; y: number; at: number; text: string; long: boolean };
type Spark = { x: number; y: number; vx: number; vy: number; at: number };
type Ring = { x: number; y: number; at: number; dur: number; r0: number; r1: number; rx: number; dashed: boolean };
type Diver = { i: number; at: number; tx: number; side: number; x: number; y: number; fired: boolean };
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
  sight: number;
  sightX: number;
  sightY: number;
  pounceTrail: number;
  clawTell: number;
  earLit: number;
  earAt: number;
};

export const invaders: Maker = (host) => {
  const r = rng(404); // the page's own play
  const q = rng(909); // the reader's run
  let field = { w: 352, h: 286 };
  const alive: boolean[] = new Array<boolean>(COLS * ROWS).fill(true);
  const cellHp = new Uint8Array(COLS * ROWS);
  const cellTrait = new Uint8Array(COLS * ROWS);
  const rowOx = new Float32Array(ROWS);
  const rowDir = new Int8Array(ROWS);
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
  const rings: Ring[] = [];
  let bossHp = 0;
  let bossMax = 1;
  let bossAt = 0;
  let bossDone = -1;
  let bossP2 = false;
  let bossP2Pause = 0;
  let bossSkill = 0;
  let skillT = 0;
  let skillCycle = 0;
  let callout = "";
  let calloutAt = -100;
  let duoLink = 0;
  let orbitVis = 0;
  let orbitAng = 0;
  let pace = 1;
  let zip = 1;

  // Combinatorial wave & retention state (active only in RUN; AUTO stays untouched).
  let runSeed = 1;
  let waveMods = 0;
  let lastFormMods = 0;
  let lastBossMods = 0;
  let lastMask = MASK_CLASSIC;
  let waveTotal = COLS * ROWS;
  let waveTitle = "";
  let waveSub = "";
  let waveAt = -100;
  let waveBannerW = -1;
  let waveTag = "";
  let windDir = 0;
  let splitDropAt = -100;
  let volleyAt = 0;
  let volleyWarn = 0;
  let volleyGapX = 176;
  let lastVolleyLane = -1;
  let ricochetTick = 0;
  let escortBonus = false;
  let streak = 0;
  let waveHurt = false;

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
  const cellX = (i: number) => left() + ox + rowOx[(i / COLS) | 0] + (i % COLS) * GAP_X;
  const cellY = (i: number) => 34 + oy + Math.floor(i / COLS) * GAP_Y;
  const floor = () => field.h - 14;
  const nibY = () => floor() - 6 * PX - 3;
  const bunkTop = () => nibY() - 28;
  const bunkLeft = (k: number) => field.w * (0.2 + 0.3 * k) - (ARCH_W * PX) / 2;
  const pad = (n: number, mod: number) => String(n % mod).padStart(4, "0");
  const streakMult = () => 1 + streak * 0.25;

  function refreshTag(): void {
    const modPart = formatMods(waveMods, true, windDir);
    const multPart = streak > 0 ? `x${STREAK_LABELS[streak]}` : "";
    waveTag = modPart && multPart ? `${modPart}  ${multPart}` : modPart || multPart;
  }

  function say(name: SoundName): void {
    if (!hush && host.audible()) sound.play(name);
  }

  function muster(): void {
    alive.fill(true);
    cellHp.fill(1);
    cellTrait.fill(0);
    rowOx.fill(0);
    rowDir.fill(1);
    waveTotal = COLS * ROWS;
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
          say("gameHit");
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
    rings.length = 0;
    bossP2 = false;
    bossP2Pause = 0;
    bossSkill = 0;
    skillT = 0;
    skillCycle = 0;
    callout = "";
    calloutAt = -100;
    duoLink = 0;
    orbitVis = 0;
    orbitAng = 0;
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
    waveMods = 0;
    waveTitle = "";
    waveSub = "";
    waveAt = -100;
    waveBannerW = -1;
    waveTag = "";
    windDir = 0;
    splitDropAt = -100;
    volleyAt = 0;
    volleyWarn = 0;
    lastVolleyLane = -1;
    ricochetTick = 0;
    escortBonus = false;
    streak = 0;
    waveHurt = false;
    rowOx.fill(0);
    rowDir.fill(1);
    cellHp.fill(1);
    cellTrait.fill(0);
  }

  function begin(t: number): void {
    clearField();
    muster();
    mode = RUN;
    sceneAt = t;
    runAt = t;
    beganAt = t;
    runSeed = ((Date.now() ^ Math.floor(t * 1000)) >>> 0) || 1;
    lastFormMods = 0;
    lastBossMods = 0;
    lastMask = MASK_CLASSIC;
    waveAt = et;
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
    refreshTag();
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
    rings.length = 0;
    callout = "";
    duoLink = 0;
    orbitVis = 0;
    washAt = -1;
    ufoOn = false;
    power = -1;
    holdAt = -1;
    volleyWarn = 0;
    windDir = 0;
  }

  /** The nib is struck. True when that ended the run. */
  function hurt(t: number, always = false): boolean {
    if (!always && t - stunned < MERCY) return false;
    stunned = t;
    lives--;
    waveHurt = true;
    if (streak > 0) {
      streak = 0;
      refreshTag();
    }
    holdAt = -1;
    cue = 0;
    splash(nib, nibY() + 4, t, 7, 1.5);
    // A ring of ink runs out from the nib and takes the nearest shots with it.
    rippleAt = t;
    rippleX = nib;
    say("gameHurt");
    if (lives > 0) return false;
    finish(t);
    return true;
  }

  /** A creature takes damage; armored elites crack first unless struck by pierce or a sweep. */
  function hitCell(
    i: number,
    x: number,
    y: number,
    t: number,
    dmg: number,
    worth: number,
    fed: boolean,
    suppressEcho: boolean,
  ): void {
    if (cellHp[i] > dmg) {
      cellHp[i] -= dmg;
      splash(x, y, t, i * 17 + wave, 0.7);
      burst(x, y, t, 4);
      score += 10;
      if (fed) gauge = Math.min(1, gauge + 0.008);
      say("gameArmor");
      return;
    }
    fell(i, x, y, t, worth, fed, suppressEcho);
  }

  /** A creature goes down. */
  function fell(i: number, x: number, y: number, t: number, worth: number, fed: boolean, suppressEcho = false): void {
    const wasEcho = cellTrait[i] === 1;
    alive[i] = false;
    cellHp[i] = 0;
    cellTrait[i] = 0;
    washMark[i] = 0;
    if (crowd > 0) crowd--;
    if (diving[i]) {
      diving[i] = 0;
      for (const d of divers) if (d.i === i) d.i = -1;
    }
    splash(x, y, t, i * 13 + wave, 1);
    const base = (ROWS - Math.floor(i / COLS)) * 10 * worth + (wasEcho ? 10 : 0);
    score += Math.round(base * streakMult());
    if (fed) gauge = Math.min(1, gauge + 0.012);
    if (wasEcho && !suppressEcho && mode === RUN && drops.length < MAX_DROPS - 4) {
      const spd = 56 + Math.min(26, grade * 2.5);
      spawnBullet(x, y + 2, (q() - 0.5) * 20, spd, B_SPARK, waveMods & MOD_RICOCHET ? 1 : 0, 0);
    }
    say("gameHit");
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
    ufoNext = t + (bill ? 11 + q() * 3.5 : 16 + q() * 4);
    score += 150;
    splash(x, FISH_Y + 4, t, 31 + loot, 1.7);
    burst(x, FISH_Y + 4, t, 6);
    lift(x, FISH_Y + 16, t, "+150", true);
    say("gameHit");
    capsules.push({ x: clamp(x, 12, field.w - 12), y: FISH_Y + 8, kind: loot++ % 3, at: t });
  }

  function addRing(x: number, y: number, t: number, dur: number, r0: number, r1: number, dashed = false, rx = 1): void {
    if (rings.length >= 10) rings.shift();
    rings.push({ x, y, at: t, dur, r0, r1, rx, dashed });
  }

  function announce(text: string, t: number): void {
    callout = text;
    calloutAt = t;
  }

  /** The cats lose some of their patience; at the end of it they are simply pleased. */
  function strike(n: number, t: number): void {
    if (bossDone >= 0 || bosses.length === 0 || et - bossAt < 1.1) return;
    bossHp -= n;
    gauge = Math.min(1, gauge + 0.004 * n);
    if (bossHp > 0) {
      if (!bossP2 && bossHp <= bossMax * 0.5) {
        bossP2 = true;
        bossP2Pause = 0.58;
        duoLink = 0;
        orbitVis = 0;
        for (const b of bosses) {
          b.face = TELL;
          b.sight = 0;
          b.clawTell = 0;
          b.pounceTrail = 0;
          b.earLit = 0;
          b.tilt = 0;
          addRing(b.x, b.y + 18, t, 0.55, 10, 48, false, 1);
          addRing(b.x, b.y + 18, t, 0.55, 6, 36, true, 1);
          burst(b.x, b.y + 18, t, 7);
        }
        if (bosses.length > 1) {
          bossSkill = 3;
          skillT = 0;
          announce(DUO_CALLOUT[3], t);
        } else {
          bossSkill = (bossSkill + 1) % 3;
          skillT = 0;
          announce("PHASE II", t);
        }
        say("gameWarn");
      }
      return;
    }
    bossHp = 0;
    bossDone = t;
    bossP2Pause = 0;
    duoLink = 0;
    orbitVis = 0;
    callout = "";
    const prize = Math.round(BOSS_PRIZE[bill] * streakMult());
    score += prize;
    stars++;
    for (const b of drops) splash(b.x, b.y, t, ((b.x * 7 + b.y * 3) | 0) + 1, 0.6);
    drops.length = 0;
    // Any remaining encore escorts pop cleanly when the boss is pleased.
    if (crowd > 0) {
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i]) continue;
        splash(cellX(i) + SPRITE_W / 2, cellY(i) + 3.5 * PX, t, i * 13 + wave, 0.9);
        alive[i] = false;
        cellHp[i] = 0;
        cellTrait[i] = 0;
      }
      crowd = 0;
    }
    let mid = 0;
    for (const b of bosses) {
      b.face = HAPPY;
      b.tilt = 0;
      b.sight = 0;
      b.clawTell = 0;
      b.pounceTrail = 0;
      b.earLit = 0;
      b.top = b.y;
      addRing(b.x, b.y + 18, t, 0.55, 8, 42, true, 1);
      burst(b.x, b.y + 18, t, 7);
      mid += b.x / bosses.length;
    }
    let floatY = bosses[0].y + 50;
    lift(mid, floatY, t, `+${prize}`, true);
    if (!waveHurt) {
      streak = Math.min(4, streak + 1);
      score += 200;
      refreshTag();
      floatY += 12;
      lift(mid, floatY, t, streak > 1 ? `NO HIT +200 x${STREAK_LABELS[streak]}` : "NO HIT +200", true);
    }
    if (bill === 3 && lives < 3) {
      lives++;
      floatY += 12;
      lift(mid, floatY, t, "+1 NIB", true);
      burst(mid, bosses[0].y + 38, t, 8);
    }
    // Half of what was eaten out of the shelters grows back.
    for (let k = 0; k < bunk.length; k++) if (!bunk[k] && ARCH_CELLS[k % ARCH_N] && q() < 0.5) bunk[k] = 1;
    say("gameBossClear");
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

  function applyMask(mask: number): void {
    let total = 0;
    for (let i = 0; i < alive.length; i++) {
      const on = ((mask >>> i) & 1) !== 0;
      alive[i] = on;
      cellHp[i] = on ? 1 : 0;
      cellTrait[i] = 0;
      if (on) total++;
    }
    crowd = total;
    waveTotal = Math.max(1, total);
    lastMask = mask;
  }

  function seedElites(seed: number, armorPairs: number, echoPairs: number): void {
    let s = seed >>> 0;
    const pairs: number[] = [];
    // Order rows front-shield, crown, then inner ranks so elites feel anchored to the silhouette.
    const order = [3, 0, 2, 1];
    for (const row of order) {
      for (let col = 0; col < 4; col++) {
        const i = row * COLS + col;
        if (alive[i] && alive[row * COLS + (7 - col)]) pairs.push(i);
      }
    }
    let placedArmor = 0;
    for (let k = 0; k < pairs.length && placedArmor < armorPairs; k++) {
      s = hashStep(s);
      // Lightly bias toward front/crown while still mixing symmetric pairs.
      const idx = k + (s % Math.min(3, pairs.length - k));
      const tmp = pairs[k];
      pairs[k] = pairs[idx];
      pairs[idx] = tmp;
      const i = pairs[k];
      const row = (i / COLS) | 0;
      const col = i % COLS;
      const mir = row * COLS + (7 - col);
      cellHp[i] = 2;
      cellHp[mir] = 2;
      placedArmor++;
    }
    const echoPool: number[] = [];
    for (const i of pairs) if (cellHp[i] === 1) echoPool.push(i);
    if (echoPool.length < echoPairs) {
      for (const i of pairs) if (cellHp[i] > 1) echoPool.push(i);
    }
    let placedEcho = 0;
    for (let k = 0; k < echoPool.length && placedEcho < echoPairs; k++) {
      s = hashStep(s);
      const idx = k + (s % (echoPool.length - k));
      const tmp = echoPool[k];
      echoPool[k] = echoPool[idx];
      echoPool[idx] = tmp;
      const i = echoPool[k];
      const row = (i / COLS) | 0;
      const col = i % COLS;
      const mir = row * COLS + (7 - col);
      cellTrait[i] = 1;
      cellTrait[mir] = 1;
      placedEcho++;
    }
  }

  function pickMods(pool: readonly number[], count: number, avoid: number, seed: number): number {
    let s = seed >>> 0;
    const fresh: number[] = [];
    for (const bit of pool) if (!(avoid & bit)) fresh.push(bit);
    const src = fresh.length > 0 ? fresh : pool;
    s = hashStep(s);
    const first = src[s % src.length];
    if (count <= 1) return first;
    const rest: number[] = [];
    for (const bit of pool) if (bit !== first && (first | bit) !== avoid) rest.push(bit);
    s = hashStep(s);
    const second = rest.length > 0 ? rest[s % rest.length] : pool[s % pool.length];
    return first | second;
  }

  function advance(t: number): void {
    const was = bill;
    wave++;
    bill = billing(wave);
    cleared = -1;
    waveHurt = false;
    drops.length = 0;
    divers.length = 0;
    diving.fill(0);
    bosses.length = 0;
    rings.length = 0;
    bossDone = -1;
    bossP2 = false;
    bossP2Pause = 0;
    bossSkill = 0;
    skillT = 0;
    skillCycle = 0;
    callout = "";
    calloutAt = -100;
    duoLink = 0;
    orbitVis = 0;
    orbitAng = 0;
    bannerW = -1;
    waveBannerW = -1;
    waveMods = 0;
    waveTitle = "";
    waveSub = "";
    windDir = 0;
    splitDropAt = -100;
    volleyWarn = 0;
    lastVolleyLane = -1;
    ricochetTick = 0;
    escortBonus = false;
    rowOx.fill(0);
    rowDir.fill(1);
    const seed = hashStep((runSeed ^ Math.imul(wave, 0x9e3779b1)) >>> 0);
    if (was === 0) for (let k = 0; k < 3; k++) bunk.set(ARCH_CELLS, k * ARCH_N);
    if (bill === 0) {
      marches++;
      grade = Math.min(12, marches - 1);
      ox = 0;
      oy = 0;
      dir = 1;
      waveAt = et;
      if (wave === 2) {
        applyMask(MASK_CLASSIC);
      } else if (wave === 4) {
        applyMask(MASK_CHEVRON);
        waveMods = MOD_ARMOR;
        waveTitle = "CHEVRON";
        seedElites(seed, 3, 1);
      } else if (wave === 6) {
        applyMask(MASK_WINGS);
        waveMods = MOD_SPLIT;
        waveTitle = "WINGS";
        seedElites(seed, 2, 1);
      } else {
        // Wave 08+: curated silhouettes blended with infinite symmetric procedural shapes.
        const useCurated = wave === 8 || (marches % 3 === 1 && (seed & 1) === 0);
        const picked = useCurated
          ? (() => {
              const cand = CURATED_MASKS[(seed >>> 4) % CURATED_MASKS.length];
              return cand.mask === lastMask
                ? CURATED_MASKS[((seed >>> 4) + 1) % CURATED_MASKS.length]
                : cand;
            })()
          : genSymmetricMask(seed, lastMask);
        applyMask(picked.mask);
        waveTitle = picked.name;
        const modCount = marches >= 7 ? 2 : 1;
        waveMods = pickMods(FORM_MOD_POOL, modCount, lastFormMods, hashStep(seed));
        const armorBase = waveMods & MOD_ARMOR ? 4 + Math.min(2, Math.floor((grade - 4) / 3)) : Math.min(3, Math.floor(grade / 3));
        const echoBase = waveMods & MOD_ARMOR ? 2 : Math.min(2, 1 + Math.floor(grade / 5));
        seedElites(hashStep(seed ^ 0x517cc1b7), armorBase, echoBase);
      }
      if (waveMods !== 0) lastFormMods = waveMods;
      if (waveMods & MOD_SPLIT) {
        for (let row = 0; row < ROWS; row++) rowDir[row] = row % 2 === 0 ? 1 : -1;
      }
      if (waveMods & MOD_WIND) windDir = (seed & 1) === 0 ? 1 : -1;
      if (waveMods & MOD_VOLLEY) volleyAt = et + 1.6;
      waveSub = formatMods(waveMods, false, windDir);
      nextDive = et + (waveMods & MOD_SWOOP ? 1.5 + q() : 3 + q() * 2);
      refreshTag();
      return;
    }
    alive.fill(false);
    cellHp.fill(0);
    cellTrait.fill(0);
    crowd = 0;
    waveTotal = 0;
    ox = 0;
    oy = 0;
    dir = 1;
    // The cats have been round before: a little more patience, a little more pace, plus Encore affixes from Wave 10+.
    const again = Math.min(8, Math.max(0, stars - 3));
    const duo = bill === 3;
    if (bill !== 2) bosses.push(cat(0, duo ? field.w * 0.34 : field.w / 2, duo ? 36 : 44, duo ? 36 : 70));
    if (bill !== 1) bosses.push(cat(1, duo ? field.w * 0.66 : field.w / 2, duo ? 46 : 44, duo ? 36 : 104));
    bossMax = Math.round(
      (bill === 1 ? 62 : bill === 2 ? 84 : 128) * (1 + Math.min(again, 5) * 0.16 + Math.max(0, again - 5) * 0.09),
    );
    bossHp = bossMax;
    bossAt = et;
    pace = Math.max(0.72, 1 - Math.min(again, 5) * 0.052 - Math.max(0, again - 5) * 0.015);
    zip = Math.min(1.28, 1 + Math.min(again, 5) * 0.045 + Math.max(0, again - 5) * 0.018);
    if (stars >= 3) {
      const affixCount = stars >= 6 ? 2 : 1;
      waveMods = pickMods(BOSS_MOD_POOL, affixCount, lastBossMods, hashStep(seed));
      lastBossMods = waveMods;
      if (waveMods & MOD_WIND) windDir = (seed & 1) === 0 ? 1 : -1;
      if (waveMods & MOD_OVERDRIVE) {
        pace = Math.max(0.65, pace * 0.86);
        zip = Math.min(1.35, zip * 1.09);
      }
      if (waveMods & MOD_ESCORT) {
        const slots = [0, 1, 6, 7];
        for (const i of slots) {
          alive[i] = true;
          cellHp[i] = 2;
          cellTrait[i] = 0;
        }
        crowd = slots.length;
        waveTotal = slots.length;
        oy = -40;
      }
      waveSub = formatMods(waveMods, false, windDir);
    }
    refreshTag();
    // Keep the fish visiting reliably during longer boss fights so power-ups stay rewarding.
    if (!ufoOn) ufoNext = Math.min(ufoNext, t + 5.5 + q() * 2.5);
  }

  function cat(who: 0 | 1, cx: number, top: number, reach: number): Boss {
    // However narrow the page, a cat stays on it.
    const swing = Math.max(0, Math.min(reach, cx - BOSS_W / 2 - 3, field.w - cx - BOSS_W / 2 - 3));
    return {
      who,
      cx,
      top,
      swing,
      x: cx,
      y: -40,
      face: IDLE,
      tilt: 0,
      lean: 1,
      aimX: cx,
      paws: 0,
      sight: 0,
      sightX: cx,
      sightY: top + 80,
      pounceTrail: 0,
      clawTell: 0,
      earLit: 0,
      earAt: -100,
    };
  }

  function spawnBullet(
    x: number,
    y: number,
    vx: number,
    vy: number,
    kind = B_ORB,
    bounces = 0,
    delay = 0,
  ): void {
    if (drops.length >= MAX_DROPS) return;
    // Encore Boss RICOCHET affix upgrades every 3rd angled boss projectile into a wall-rebounding pearl.
    if (bill > 0 && (waveMods & MOD_RICOCHET) && bounces === 0 && Math.abs(vx) > 16 && ricochetTick++ % 3 === 0) {
      kind = B_SPARK;
      bounces = 1;
    }
    drops.push({
      x: clamp(x, 4, field.w - 4),
      y: Math.max(20, y),
      vx,
      vy,
      orb: kind !== B_DROP,
      kind,
      bounces,
      delay,
      hold: delay,
    });
  }

  function fire(
    x: number,
    y: number,
    ang: number,
    speed: number,
    orb: boolean,
    kind = orb ? B_ORB : B_DROP,
    bounces = 0,
    delay = 0,
  ): void {
    spawnBullet(x, y, Math.cos(ang) * speed, Math.sin(ang) * speed, kind, bounces, delay);
  }

  function bossClampX(x: number, margin = 6): number {
    const padX = BOSS_W / 2 + margin;
    return clamp(x, padX, Math.max(padX, field.w - padX));
  }

  function pounceDepth(): number {
    return clamp(Math.min(field.h * 0.48, bunkTop() - 74), 96, field.h * 0.52);
  }

  function glide(cur: number, target: number, rate: number, edt: number): number {
    return cur + (target - cur) * Math.min(1, 1 - Math.exp(-rate * edt));
  }

  function emitHalo(b: Boss, t: number, count: number, speedMul = 1): void {
    const cx = b.x;
    const cy = b.y + 18;
    const rad = 26;
    const spreadSpd = 54 * zip * speedMul;
    const downSpd = 56 * zip * speedMul;
    const phase = (skillCycle & 1 ? 0.5 : 0) * ((Math.PI * 2) / count);
    addRing(cx, cy, t, 0.42, rad - 2, rad + 10, true, 1);
    for (let i = 0; i < count; i++) {
      const ang = phase + (i / count) * Math.PI * 2;
      const px = cx + Math.cos(ang) * rad;
      const py = Math.max(21, cy + Math.sin(ang) * rad);
      spawnBullet(px, py, Math.cos(ang) * spreadSpd, Math.sin(ang) * spreadSpd * 0.52 + downSpd, B_ORB, 0, 0.38);
    }
    say("gameSwoosh");
  }

  function emitClawRake(b: Boss, dir: 1 | -1, count = 5, speedMul = 1): void {
    const half = (count - 1) / 2;
    const baseAng = Math.PI * 0.5 - dir * 0.34;
    for (let k = 0; k < count; k++) {
      const i = k - half;
      const sx = b.x + i * 7.2 * dir;
      const sy = b.y + 28 + Math.abs(i) * 3.2 - i * 1.8;
      const ang = baseAng - i * 0.085 * dir;
      const spd = (94 + (half - Math.abs(i)) * 7) * zip * speedMul;
      fire(sx, sy, ang, spd, true, B_CLAW, 0, 0);
    }
    say("gameSwoosh");
  }

  function emitShockwave(b: Boss, t: number, pairs = 4, bounceOuter = false): void {
    const sy = b.y + 32;
    addRing(b.x, sy, t, 0.48, 8, 54, false, 2);
    addRing(b.x, sy, t, 0.42, 6, 40, true, 1.85);
    burst(b.x, sy, t, 6);
    say("gameShockwave");
    for (let side = -1; side <= 1; side += 2) {
      for (let j = 0; j < pairs; j++) {
        const outer = bounceOuter && j === pairs - 1;
        const vx = side * (24 + j * 27) * zip;
        const vy = (74 - j * 9.5) * zip;
        spawnBullet(b.x + side * (5 + j * 3), sy, vx, vy, outer ? B_SPARK : B_ORB, outer ? 1 : 0, 0);
      }
    }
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
      if (cleared < 0) {
        cleared = t;
        volleyWarn = 0;
        if (!waveHurt) {
          streak = Math.min(4, streak + 1);
          score += 100;
          refreshTag();
          lift(
            field.w * 0.5,
            field.h * 0.45,
            t,
            streak > 1 ? `NO HIT +100 x${STREAK_LABELS[streak]}` : "NO HIT +100",
            true,
          );
          say("gameReward");
        }
      } else if (t - cleared > 1.1) advance(t);
      return false;
    }
    const gLo = Math.min(grade, 6);
    const gHi = Math.max(0, grade - 6);
    const speed = 15 + Math.max(0, waveTotal - crowd) * 0.85 + gLo * 2.8 + gHi * 1.4;
    if (ranks === 0) return false;
    if (waveMods & MOD_SPLIT) {
      let stepped = false;
      const baseLeft = left();
      for (let row = 0; row < ROWS; row++) {
        let rLo = COLS;
        let rHi = -1;
        for (let col = 0; col < COLS; col++) {
          const i = row * COLS + col;
          if (!alive[i] || diving[i]) continue;
          if (col < rLo) rLo = col;
          if (col > rHi) rHi = col;
        }
        if (rHi < 0) continue;
        rowOx[row] += speed * 0.9 * rowDir[row] * edt;
        const minX = baseLeft + ox + rowOx[row] + rLo * GAP_X;
        const maxX = baseLeft + ox + rowOx[row] + rHi * GAP_X + SPRITE_W;
        if (rowDir[row] > 0 && maxX > field.w - 4) {
          rowOx[row] -= maxX - (field.w - 4);
          rowDir[row] = -1;
          if (!stepped && et - splitDropAt > 0.48) {
            oy += 4.5;
            splitDropAt = et;
            stepped = true;
          }
        } else if (rowDir[row] < 0 && minX < 4) {
          rowOx[row] += 4 - minX;
          rowDir[row] = 1;
          if (!stepped && et - splitDropAt > 0.48) {
            oy += 4.5;
            splitDropAt = et;
            stepped = true;
          }
        }
      }
    } else {
      ox += speed * dir * edt;
      const minX = left() + ox + lo * GAP_X;
      const maxX = left() + ox + top * GAP_X + SPRITE_W;
      if ((dir > 0 && maxX > field.w - 4) || (dir < 0 && minX < 4)) {
        dir = -dir;
        oy += 7;
      }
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
      rowOx.fill(0);
      if (hurt(t, true)) return true;
    }
    // Synchronized curtain volley with a guaranteed shifting safe corridor.
    if (waveMods & MOD_VOLLEY) {
      if (volleyWarn > 0) {
        volleyWarn -= edt;
        if (volleyWarn <= 0) {
          volleyWarn = 0;
          const vSpd = 74 + gLo * 3 + gHi * 1.5;
          const bnc = waveMods & MOD_RICOCHET ? 1 : 0;
          const knd = bnc ? B_SPARK : B_ORB;
          for (let col = 0; col < COLS; col++) {
            let pick = -1;
            for (let row = ROWS - 1; row >= 0 && pick < 0; row--) {
              const i = row * COLS + col;
              if (alive[i] && !diving[i]) pick = i;
            }
            if (pick < 0) continue;
            const sx = cellX(pick) + SPRITE_W / 2;
            if (Math.abs(sx - volleyGapX) < 30) continue;
            spawnBullet(sx, cellY(pick) + SPRITE_H, 0, vSpd, knd, bnc, 0);
          }
          say("gameSwoosh");
        }
      } else if (et >= volleyAt) {
        let lane = Math.floor(q() * 5);
        if (lane === lastVolleyLane) lane = (lane + 1 + Math.floor(q() * 3)) % 5;
        lastVolleyLane = lane;
        volleyGapX = field.w * (0.16 + lane * 0.17);
        volleyWarn = 0.55;
        volleyAt = et + Math.max(2.15, 2.85 - gLo * 0.08 - gHi * 0.03);
        say("gameWarn");
      }
    }
    if (q() < edt * (0.35 + gLo * 0.08 + gHi * 0.03)) {
      const i = nth(Math.floor(q() * ranks), true);
      if (i >= 0 && drops.length < 28) {
        const ric = (waveMods & MOD_RICOCHET) !== 0 && q() < 0.42;
        const lean = ric
          ? (q() < 0.5 ? -1 : 1) * (30 + gLo * 3.5)
          : grade >= 2
            ? (q() - 0.5) * 2 * (14 + gLo * 2.5 + gHi * 1.2)
            : 0;
        const vy = 62 + gLo * 5.5 + gHi * 2.5;
        spawnBullet(cellX(i) + SPRITE_W / 2, cellY(i) + SPRITE_H, lean, vy, ric ? B_SPARK : B_DROP, ric ? 1 : 0, 0);
      }
    }
    if (grade >= 1 && q() < edt * (0.2 + gLo * 0.04 + gHi * 0.015)) {
      // The back row takes aim.
      let n = Math.floor(q() * COLS);
      for (let k = 0; k < COLS; k++, n = (n + 1) % COLS) {
        const i = head * COLS + n;
        if (!alive[i] || diving[i]) continue;
        const x = cellX(i) + SPRITE_W / 2;
        const y = cellY(i) + SPRITE_H;
        const slope = clamp((nib - x) / Math.max(40, nibY() - y), -0.7, 0.7);
        const ric = (waveMods & MOD_RICOCHET) !== 0;
        if (drops.length < 28) {
          fire(x, y, Math.atan2(1, slope), 72 + gLo * 4.5 + gHi * 2, true, ric ? B_SPARK : B_ORB, ric ? 1 : 0, 0);
        }
        break;
      }
    }
    const swoopMod = (waveMods & MOD_SWOOP) !== 0;
    const maxDivers = swoopMod ? (ranks > 4 ? 3 : 2) : grade >= 2 ? 2 : 1;
    if ((grade >= 1 || swoopMod) && et > nextDive && divers.length < maxDivers && ranks > (swoopMod ? 2 : 3)) {
      const baseCd = grade >= 4 ? 3.2 : grade >= 2 ? 4.2 : 6;
      nextDive = et + baseCd * (swoopMod ? 0.54 : 1) * (0.8 + q() * 0.4);
      const from = Math.floor(q() * COLS);
      for (let k = 0; k < COLS; k++) {
        const col = (from + k) % COLS;
        let i = -1;
        for (let row = ROWS - 1; row >= 0 && i < 0; row--) if (alive[row * COLS + col]) i = row * COLS + col;
        if (i < 0 || diving[i]) continue;
        diving[i] = 1;
        divers.push({
          i,
          at: et,
          tx: clamp(nib - SPRITE_W / 2, 4, field.w - SPRITE_W - 4),
          side: q() < 0.5 ? -1 : 1,
          x: cellX(i),
          y: cellY(i),
          fired: false,
        });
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
      // Under SWOOP mutator, divers flick a single aimed ink pearl at the crest of the dive.
      if ((waveMods & MOD_SWOOP) && !d.fired && u >= 0.36 && d.y < nibY() - 48 && drops.length < 32) {
        d.fired = true;
        const sx = d.x + SPRITE_W / 2;
        const sy = d.y + SPRITE_H;
        const slope = clamp((nib - sx) / Math.max(40, nibY() - sy), -0.65, 0.65);
        const ric = (waveMods & MOD_RICOCHET) !== 0;
        fire(sx, sy, Math.atan2(1, slope), 78 + Math.min(24, grade * 2.5), true, ric ? B_SPARK : B_ORB, ric ? 1 : 0, 0);
      }
      trample(d.x, d.y);
      if (Math.abs(d.x + SPRITE_W / 2 - nib) < 10 && d.y + SPRITE_H > nibY() + 2 && t - stunned > MERCY) {
        splash(d.x + SPRITE_W / 2, d.y + 3.5 * PX, t, d.i * 13 + wave, 1);
        alive[d.i] = false;
        cellHp[d.i] = 0;
        cellTrait[d.i] = 0;
        diving[d.i] = 0;
        if (crowd > 0) crowd--;
        if (hurt(t)) return true;
        continue;
      }
      divers[n++] = d;
    }
    divers.length = n;
    return false;
  }

  function hauntMaodou(b: Boss, t: number, edt: number, prevT: number): void {
    const p2 = bossP2;
    const mouthY = b.y + 29;
    if (bossSkill === 0) {
      // Skill A: Rotating Petal Spiral (2-arm in P1, 3-arm faster in P2).
      const dur = p2 ? 2.95 : 3.25;
      const sway = Math.min(64, field.w * 0.22);
      const tx = bossClampX(field.w * 0.5 + Math.sin(skillT * 1.55 + skillCycle * 1.3) * sway);
      const ty = b.top + Math.sin(skillT * 2.4) * 3.5;
      b.x = glide(b.x, tx, 5.5, edt);
      b.y = glide(b.y, ty, 6.5, edt);
      b.tilt = Math.cos(skillT * 1.55 + skillCycle * 1.3) * 0.05;
      if (prevT < 0.14 && skillT >= 0.14) addRing(b.x, b.y + 18, t, 0.36, 8, 28, true, 1);
      const emitEnd = p2 ? 2.38 : 2.48;
      const every = (p2 ? 0.2 : 0.22) * pace;
      if (skillT >= 0.32 && prevT < emitEnd && beat(prevT, skillT, 0.32, every)) {
        const arms = p2 ? 3 : 2;
        const spinDir = skillCycle & 1 ? -1 : 1;
        const base = (skillT - 0.32) * (p2 ? 0.52 : 0.44) * spinDir;
        const spd = (p2 ? 72 : 66) * zip;
        for (let k = 0; k < arms; k++) {
          const f = (((base + k / arms) % 1) + 1) % 1;
          fire(b.x, mouthY, Math.PI * (0.17 + f * 0.66), spd, true, B_ORB, 0, 0);
        }
      }
      if (skillT >= dur) {
        bossSkill = 1;
        skillT = 0;
      }
      return;
    }
    if (bossSkill === 1) {
      // Skill B: Head-Tilt Sniper + Wall-Ricochet Pearls.
      const dur = p2 ? 2.45 : 2.6;
      const tx = bossClampX(field.w * (0.5 + (skillCycle & 1 ? 0.09 : -0.09)));
      b.x = glide(b.x, tx, 5.5, edt);
      b.y = glide(b.y, b.top, 6.5, edt);
      if (prevT < 0.05 && skillT >= 0.05) {
        b.lean = nib >= b.x ? 1 : -1;
        addRing(b.x, b.y + 18, t, 0.36, 10, 26, true, 1);
        say("gameWarn");
      }
      if (skillT >= 0.05 && skillT < 1.08) {
        b.face = TELL;
        b.tilt = 0.12 * b.lean * ease((skillT - 0.05) / 0.2) * (1 - ease((skillT - 0.96) / 0.12));
      }
      if (prevT < 0.48 && skillT >= 0.48) b.aimX = nib;
      const snipeSpd = (p2 ? 110 : 102) * zip;
      if ((prevT < 0.48 && skillT >= 0.48) || (prevT < 0.64 && skillT >= 0.64) || (prevT < 0.8 && skillT >= 0.8)) {
        const slope = clamp((b.aimX - b.x) / Math.max(40, nibY() - mouthY), -1.15, 1.15);
        fire(b.x, mouthY, Math.atan2(1, slope), snipeSpd, true, B_SPARK, 0, 0);
      }
      if (prevT < 0.54 && skillT >= 0.54) {
        const bSpd = (p2 ? 92 : 84) * zip;
        fire(b.x - 10, mouthY, Math.PI / 2 + 0.94, bSpd, true, B_SPARK, 1, 0);
        fire(b.x + 10, mouthY, Math.PI / 2 - 0.94, bSpd, true, B_SPARK, 1, 0);
      }
      if (p2 && prevT < 0.88 && skillT >= 0.88) {
        const bSpd = 88 * zip;
        fire(b.x - 10, mouthY, Math.PI / 2 + 0.78, bSpd, true, B_SPARK, 1, 0);
        fire(b.x + 10, mouthY, Math.PI / 2 - 0.78, bSpd, true, B_SPARK, 1, 0);
      }
      if (p2 && prevT < 0.96 && skillT >= 0.96) {
        const slope = clamp((nib - b.x) / Math.max(40, nibY() - mouthY), -1.15, 1.15);
        fire(b.x, mouthY, Math.atan2(1, slope), snipeSpd, true, B_SPARK, 0, 0);
      }
      if (skillT >= dur) {
        bossSkill = 2;
        skillT = 0;
      }
      return;
    }
    // Skill C: Cloud Halo Delayed Bloom.
    const dur = p2 ? 2.85 : 2.5;
    const s1 = skillCycle & 1 ? 1 : -1;
    const secondLeg = p2 && skillT >= 1.22;
    const tx = bossClampX(field.w * (0.5 + (secondLeg ? -s1 : s1) * 0.22), 14);
    b.x = glide(b.x, tx, 6.5, edt);
    b.y = glide(b.y, b.top + 2 + Math.sin(skillT * 2.2) * 2.5, 6.5, edt);
    if (prevT < 0.52 && skillT >= 0.52) emitHalo(b, t, p2 ? 8 : 6, p2 ? 1.08 : 1);
    if (skillT >= 0.45 && skillT < 0.92) b.face = TELL;
    if (p2) {
      if (prevT < 1.78 && skillT >= 1.78) emitHalo(b, t, 7, 1.12);
      if (skillT >= 1.7 && skillT < 2.18) b.face = TELL;
    }
    if (skillT >= dur) {
      bossSkill = 0;
      skillT = 0;
      skillCycle++;
    }
  }

  function hauntMao2nd(b: Boss, t: number, edt: number, prevT: number): void {
    const p2 = bossP2;
    if (bossSkill === 0) {
      // Skill A: Twin Diagonal Claw Slashes ('\' then '/', plus double-cross in P2).
      const dur = p2 ? 2.8 : 2.5;
      const tx = bossClampX(field.w * 0.5 + Math.sin(skillT * 1.9 + skillCycle) * Math.min(44, field.w * 0.14));
      b.x = glide(b.x, tx, 5.5, edt);
      b.y = glide(b.y, b.top + Math.sin(skillT * 2.5) * 2, 6.5, edt);
      if (skillT < 0.42) {
        b.face = TELL;
        b.tilt = -0.08 * ease(skillT / 0.2);
        b.clawTell = 1;
      } else if (skillT < 0.56) {
        b.tilt = 0.06 * (1 - ease((skillT - 0.42) / 0.14));
      }
      if (prevT < 0.42 && skillT >= 0.42) emitClawRake(b, 1, 5, p2 ? 1.08 : 1);
      if (skillT >= 0.72 && skillT < 1.1) {
        b.face = TELL;
        b.tilt = 0.08 * ease((skillT - 0.72) / 0.2);
        b.clawTell = -1;
      } else if (skillT >= 1.1 && skillT < 1.24) {
        b.tilt = -0.06 * (1 - ease((skillT - 1.1) / 0.14));
      }
      if (prevT < 1.1 && skillT >= 1.1) emitClawRake(b, -1, 5, p2 ? 1.08 : 1);
      if (p2) {
        if (skillT >= 1.48 && skillT < 1.84) {
          b.face = TELL;
          b.clawTell = 2;
        }
        if (prevT < 1.84 && skillT >= 1.84) {
          emitClawRake(b, 1, 4, 1.1);
          emitClawRake(b, -1, 4, 1.1);
        }
      }
      if (skillT >= dur) {
        bossSkill = 1;
        skillT = 0;
      }
      return;
    }
    if (bossSkill === 1) {
      // Skill B: Predator Dive-Pounce + 8-Pearl Horizontal Shockwave.
      const dur = p2 ? 2.25 : 2.45;
      const py = pounceDepth();
      if (skillT < 0.58) {
        if (skillT < 0.24) {
          b.x = glide(b.x, bossClampX(nib, 10), 8.5, edt);
          b.sightX = b.x;
        }
        if (prevT < 0.24 && skillT >= 0.24) {
          b.sightX = bossClampX(b.x, 10);
          say("gameWarn");
        }
        b.face = TELL;
        b.sight = clamp(skillT / 0.2, 0.25, 1);
        b.sightY = py;
        const coil = ease(skillT / 0.32);
        b.y = glide(b.y, b.top - 5 * coil, 12, edt);
        if (skillT >= 0.24) b.x = b.sightX + Math.sin(skillT * 58) * 1.4;
      } else if (skillT < 0.84) {
        if (prevT < 0.58) say("gameSwoosh");
        const u = ease((skillT - 0.58) / 0.26);
        b.face = TELL;
        b.x = b.sightX;
        b.y = b.top - 5 + (py - (b.top - 5)) * u;
        b.pounceTrail = Math.sin(u * Math.PI);
      } else if (skillT < 1.04) {
        if (prevT < 0.84) {
          b.x = b.sightX;
          b.y = py;
          emitShockwave(b, t, 4, p2);
        }
        b.face = TELL;
        b.x = b.sightX;
        b.y = py + Math.sin((skillT - 0.84) * 18) * 1.4;
      } else if (skillT < 1.6) {
        const u = ease((skillT - 1.04) / 0.56);
        b.x = glide(b.x, bossClampX(b.sightX, 10), 10, edt);
        b.y = py + (b.top - py) * u;
      } else {
        b.y = glide(b.y, b.top, 8, edt);
      }
      if (skillT >= dur) {
        bossSkill = 2;
        skillT = 0;
      }
      return;
    }
    // Skill C: Lynx-Ear Curtain Lanes.
    const dur = p2 ? 2.75 : 2.95;
    const sweepW = Math.max(0, field.w / 2 - BOSS_W / 2 - 10);
    const dir0 = skillCycle & 1 ? -1 : 1;
    const tx = field.w / 2 + Math.sin((skillT * (p2 ? 1.85 : 1.55) + 0.4) * dir0) * sweepW * 0.88;
    b.x = glide(b.x, tx, 6.5, edt);
    b.y = glide(b.y, b.top + Math.sin(skillT * 3.2) * 2.5, 8, edt);
    const every = (p2 ? 0.135 : 0.165) * pace;
    if (skillT >= 0.22 && prevT < 2.35 && beat(prevT, skillT, 0.22, every)) {
      const side = b.paws++ % 2 ? 1 : -1;
      b.earLit = side;
      b.earAt = et;
      spawnBullet(b.x + side * 19, b.y + 6, 0, (p2 ? 98 : 86) * zip, B_DROP, 0, 0);
      if (p2 && b.paws % 5 === 0) {
        spawnBullet(b.x + side * 19, b.y + 6, side * 26 * zip, 90 * zip, B_DROP, 0, 0);
      }
    }
    if (skillT >= dur) {
      bossSkill = 0;
      skillT = 0;
      skillCycle++;
    }
  }

  function nextDuoSkill(): void {
    skillT = 0;
    if (!bossP2) {
      bossSkill = (bossSkill + 1) % 3;
      if (bossSkill === 0) skillCycle++;
      return;
    }
    // Phase 2 Duo loop: TWIN FINALE -> PINCHER POUNCE -> TWIN ORBIT -> CROSS STITCH -> repeat.
    if (bossSkill === 3) bossSkill = 1;
    else if (bossSkill === 1) bossSkill = 2;
    else if (bossSkill === 2) bossSkill = 0;
    else {
      bossSkill = 3;
      skillCycle++;
    }
  }

  function hauntDuo(m0: Boss, m1: Boss, t: number, edt: number, prevT: number): void {
    const p2 = bossP2;
    if (prevT === 0 && skillT > 0) {
      const label = DUO_CALLOUT[bossSkill] ?? DUO_CALLOUT[0];
      if (!(bossSkill === 3 && callout === label && t - calloutAt < 0.85)) announce(label, t);
      if (bossSkill === 2) orbitAng = Math.atan2(m0.y - 44, m0.x - field.w * 0.5);
    }

    if (bossSkill === 0) {
      // Combo 1: CROSS STITCH — opposite flanks weaving interlocking diamond pearl lattice.
      const dur = p2 ? 3.25 : 3.55;
      const swap = skillCycle & 1 ? -1 : 1;
      const x0 = bossClampX(field.w * (0.5 - 0.28 * swap), 4);
      const x1 = bossClampX(field.w * (0.5 + 0.28 * swap), 4);
      m0.x = glide(m0.x, x0, 6.5, edt);
      m0.y = glide(m0.y, 38 + Math.sin(skillT * 2.2) * 2.5, 6.5, edt);
      m1.x = glide(m1.x, x1, 6.5, edt);
      m1.y = glide(m1.y, 38 + Math.cos(skillT * 2.2) * 2.5, 6.5, edt);
      if (prevT < 0.22 && skillT >= 0.22) {
        addRing(m0.x, m0.y + 18, t, 0.36, 8, 26, true, 1);
        addRing(m1.x, m1.y + 18, t, 0.36, 8, 26, true, 1);
        say("gameWarn");
      }
      if (skillT >= 0.18 && skillT < 0.58) {
        m0.face = TELL;
        m1.face = TELL;
        duoLink = ease((skillT - 0.18) / 0.18) * (1 - ease((skillT - 0.46) / 0.12));
      }
      const every = (p2 ? 0.23 : 0.27) * pace;
      if (skillT >= 0.56 && prevT < 2.75 && beat(prevT, skillT, 0.56, every)) {
        const idx = m0.paws++;
        const sway = Math.sin(idx * 0.72) * 0.15;
        const spd = (p2 ? 80 : 72) * zip;
        fire(m0.x, m0.y + 30, Math.PI / 2 - swap * (0.54 + sway), spd, true, B_ORB, 0, 0);
        fire(m1.x, m1.y + 30, Math.PI / 2 + swap * (0.54 + sway), spd, true, B_ORB, 0, 0);
        if (idx % 3 === 1) {
          const edgeKind = p2 ? B_SPARK : B_ORB;
          const bnc = p2 ? 1 : 0;
          fire(m0.x, m0.y + 30, Math.PI / 2 + swap * 0.22, 66 * zip, true, edgeKind, bnc, 0);
          fire(m1.x, m1.y + 30, Math.PI / 2 - swap * 0.22, 66 * zip, true, edgeKind, bnc, 0);
        }
      }
      if (skillT >= dur) nextDuoSkill();
      return;
    }

    if (bossSkill === 1) {
      // Combo 2: PINCHER POUNCE — maodou casts flanking containment arcs while mao2nd dive-pounces!
      const dur = p2 ? 3.05 : 3.25;
      const py = pounceDepth();
      m0.x = glide(m0.x, field.w * 0.5, 6.5, edt);
      m0.y = glide(m0.y, 32 + Math.sin(skillT * 2.5) * 2, 7, edt);
      const cast1 = prevT < 0.38 && skillT >= 0.38;
      const cast2 = prevT < 1.08 && skillT >= 1.08;
      const cast3 = p2 && prevT < 1.72 && skillT >= 1.72;
      if (cast1 || cast2 || cast3) {
        const spd = (p2 ? 60 : 54) * zip;
        for (let j = 0; j < 3; j++) {
          const spread = 0.46 + j * 0.2;
          fire(m0.x - 10, m0.y + 28, Math.PI / 2 + spread, spd, true, B_ORB, 0, 0);
          fire(m0.x + 10, m0.y + 28, Math.PI / 2 - spread, spd, true, B_ORB, 0, 0);
        }
        addRing(m0.x, m0.y + 18, t, 0.34, 8, 24, true, 1);
      }
      if ((skillT >= 0.3 && skillT < 0.6) || (skillT >= 1.0 && skillT < 1.3) || (p2 && skillT >= 1.64 && skillT < 1.94)) m0.face = TELL;

      if (skillT < 0.66) {
        if (skillT < 0.28) {
          m1.x = glide(m1.x, bossClampX(nib, 10), 8, edt);
          m1.sightX = m1.x;
        }
        if (prevT < 0.28 && skillT >= 0.28) {
          m1.sightX = bossClampX(m1.x, 10);
          say("gameWarn");
        }
        m1.face = TELL;
        m1.sight = clamp(skillT / 0.22, 0.25, 1);
        m1.sightY = py;
        m1.y = glide(m1.y, 44 - 4 * ease(skillT / 0.35), 11, edt);
        if (skillT >= 0.28) m1.x = m1.sightX + Math.sin(skillT * 58) * 1.4;
      } else if (skillT < 0.92) {
        if (prevT < 0.66) say("gameSwoosh");
        const u = ease((skillT - 0.66) / 0.26);
        m1.face = TELL;
        m1.x = m1.sightX;
        m1.y = 40 + (py - 40) * u;
        m1.pounceTrail = Math.sin(u * Math.PI);
      } else if (skillT < 1.12) {
        if (prevT < 0.92) {
          m1.x = m1.sightX;
          m1.y = py;
          emitShockwave(m1, t, p2 ? 4 : 3, p2);
        }
        m1.face = TELL;
        m1.x = m1.sightX;
        m1.y = py + Math.sin((skillT - 0.92) * 18) * 1.3;
      } else if (skillT < 1.68) {
        const u = ease((skillT - 1.12) / 0.56);
        m1.x = glide(m1.x, bossClampX(m1.sightX, 10), 9, edt);
        m1.y = py + (46 - py) * u;
      } else {
        m1.x = glide(m1.x, bossClampX(field.w * 0.66, 6), 5, edt);
        m1.y = glide(m1.y, 46, 7, edt);
      }
      if (skillT >= dur) nextDuoSkill();
      return;
    }

    if (bossSkill === 2) {
      // Combo 3: TWIN ORBIT — paired orbital dance weaving counter-rotating ink spirals.
      const dur = p2 ? 3.55 : 3.85;
      const ox0 = field.w * 0.5;
      const oy0 = 44;
      const rx = Math.min(76, field.w * 0.27);
      const ry = 11;
      orbitAng += edt * (p2 ? 2.05 : 1.68) * (skillCycle & 1 ? -1 : 1);
      orbitVis = ease(skillT / 0.45) * (1 - ease((skillT - (dur - 0.45)) / 0.45));
      const track = skillT < 0.5 ? 7.5 : 15;
      m0.x = glide(m0.x, ox0 + Math.cos(orbitAng) * rx, track, edt);
      m0.y = glide(m0.y, oy0 + Math.sin(orbitAng) * ry, track, edt);
      m1.x = glide(m1.x, ox0 + Math.cos(orbitAng + Math.PI) * rx, track, edt);
      m1.y = glide(m1.y, oy0 + Math.sin(orbitAng + Math.PI) * ry, track, edt);
      m0.tilt = -Math.sin(orbitAng) * 0.06;
      m1.tilt = Math.sin(orbitAng) * 0.06;
      const every = (p2 ? 0.2 : 0.23) * pace;
      if (skillT >= 0.48 && prevT < dur - 0.52 && beat(prevT, skillT, 0.48, every)) {
        const ph = (skillT - 0.48) * (p2 ? 0.56 : 0.48);
        const f0 = ((ph % 1) + 1) % 1;
        const f1 = (((-ph) % 1) + 1) % 1;
        const spd = (p2 ? 70 : 64) * zip;
        fire(m0.x, m0.y + 28, Math.PI * (0.2 + f0 * 0.6), spd, true, B_ORB, 0, 0);
        fire(m1.x, m1.y + 28, Math.PI * (0.2 + f1 * 0.6), spd, true, B_ORB, 0, 0);
        if (p2 && m0.paws++ % 2 === 0) {
          const g0 = (f0 + 0.5) % 1;
          const g1 = (f1 + 0.5) % 1;
          fire(m0.x, m0.y + 28, Math.PI * (0.2 + g0 * 0.6), spd * 0.94, true, B_SPARK, 0, 0);
          fire(m1.x, m1.y + 28, Math.PI * (0.2 + g1 * 0.6), spd * 0.94, true, B_SPARK, 0, 0);
        }
      }
      if (skillT >= dur) nextDuoSkill();
      return;
    }

    // Combo 4 (Phase 2 Signature): TWIN FINALE — maodou ricochet pearls + halo bloom & mao2nd twin diagonal claw rakes!
    const dur = 3.55;
    const tx0 = bossClampX(field.w * (0.3 + 0.08 * Math.sin(skillT * 1.9)), 8);
    const tx1 = bossClampX(field.w * (0.7 - 0.08 * Math.sin(skillT * 1.9)), 8);
    m0.x = glide(m0.x, tx0, 6.5, edt);
    m0.y = glide(m0.y, 35 + Math.sin(skillT * 2.4) * 2.5, 6.5, edt);
    m1.x = glide(m1.x, tx1, 6.5, edt);
    m1.y = glide(m1.y, 44 + Math.cos(skillT * 2.4) * 2.5, 6.5, edt);

    // Maodou: head-tilt ricochet + snipe -> delayed halo bloom -> closing ricochet pair.
    if (skillT >= 0.14 && skillT < 0.72) {
      m0.face = TELL;
      m0.tilt = 0.11 * ease((skillT - 0.14) / 0.18);
    }
    if (prevT < 0.5 && skillT >= 0.5) {
      m0.aimX = nib;
      const bSpd = 90 * zip;
      fire(m0.x - 8, m0.y + 28, Math.PI / 2 + 0.9, bSpd, true, B_SPARK, 1, 0);
      fire(m0.x + 8, m0.y + 28, Math.PI / 2 - 0.9, bSpd, true, B_SPARK, 1, 0);
      const slope = clamp((m0.aimX - m0.x) / Math.max(40, nibY() - (m0.y + 28)), -1.1, 1.1);
      fire(m0.x, m0.y + 28, Math.atan2(1, slope), 104 * zip, true, B_SPARK, 0, 0);
    }
    if (prevT < 0.68 && skillT >= 0.68) {
      const slope = clamp((m0.aimX - m0.x) / Math.max(40, nibY() - (m0.y + 28)), -1.1, 1.1);
      fire(m0.x, m0.y + 28, Math.atan2(1, slope), 104 * zip, true, B_SPARK, 0, 0);
    }
    if (prevT < 1.22 && skillT >= 1.22) emitHalo(m0, t, 6, 1.06);
    if (skillT >= 1.16 && skillT < 1.62) m0.face = TELL;
    if (prevT < 2.28 && skillT >= 2.28) {
      const bSpd = 88 * zip;
      fire(m0.x - 8, m0.y + 28, Math.PI / 2 + 0.84, bSpd, true, B_SPARK, 1, 0);
      fire(m0.x + 8, m0.y + 28, Math.PI / 2 - 0.84, bSpd, true, B_SPARK, 1, 0);
    }

    // Mao2nd: twin diagonal claw rakes ('\' then '/') + closing 3-claw snap.
    if (skillT >= 0.58 && skillT < 0.96) {
      m1.face = TELL;
      m1.clawTell = 1;
      m1.tilt = -0.075;
    }
    if (prevT < 0.96 && skillT >= 0.96) emitClawRake(m1, 1, 5, 1.06);
    if (skillT >= 1.44 && skillT < 1.82) {
      m1.face = TELL;
      m1.clawTell = -1;
      m1.tilt = 0.075;
    }
    if (prevT < 1.82 && skillT >= 1.82) emitClawRake(m1, -1, 5, 1.06);
    if (skillT >= 2.18 && skillT < 2.48) {
      m1.face = TELL;
      m1.clawTell = 2;
    }
    if (prevT < 2.48 && skillT >= 2.48) emitClawRake(m1, skillCycle & 1 ? 1 : -1, 3, 1.12);

    if (skillT >= dur) nextDuoSkill();
  }

  /** A cat on stage: where it is, what face it wears, what it throws. */
  function haunt(t: number, edt: number): void {
    if (bossDone >= 0) {
      const gone = ease((t - bossDone - 1.2) / 0.9);
      for (const b of bosses) b.y = b.top - gone * (b.top + 60);
      if (t - bossDone > 2.3) advance(t);
      return;
    }
    const duo = bosses.length > 1;
    const p = et - bossAt - 1.1; // time on stage, after the entrance
    if (p <= 0) {
      const k = ease((et - bossAt) / 1.1);
      duoLink = 0;
      orbitVis = 0;
      if (waveMods & MOD_ESCORT) {
        ox = 0;
        oy = -16 + 96 * k;
      }
      for (const b of bosses) {
        b.x = bossClampX(b.cx);
        b.y = -40 + (b.top + 40) * k;
        b.tilt = 0;
        b.sight = 0;
        b.clawTell = 0;
        b.pounceTrail = 0;
        b.face = (et * 0.9 + b.who * 1.7) % 4.2 < 0.16 ? BLINK : IDLE;
      }
      return;
    }
    if (bossP2Pause > 0) {
      bossP2Pause = Math.max(0, bossP2Pause - edt);
      duoLink = 0;
      orbitVis = 0;
      for (const b of bosses) {
        const tx = duo ? bossClampX(field.w * (b.who === 0 ? 0.36 : 0.64), 6) : bossClampX(b.x, 6);
        const ty = duo ? 38 : b.top;
        b.x = glide(b.x, tx, 8, edt) + Math.sin(et * 62 + b.who) * 0.8;
        b.y = glide(b.y, ty, 8, edt);
        b.face = TELL;
        b.tilt = 0;
        b.sight = 0;
        b.clawTell = 0;
        b.pounceTrail = 0;
      }
      return;
    }
    if (waveMods & MOD_ESCORT) {
      let standing = 0;
      for (let i = 0; i < COLS; i++) if (alive[i]) standing++;
      crowd = standing;
      if (standing > 0) {
        const reach = Math.min(18, Math.max(4, left() - 8));
        ox = Math.sin(p * 1.35) * reach;
        oy = 80 + Math.sin(p * 2.1) * 3;
        if (q() < edt * 0.55 && drops.length < MAX_DROPS - 10) {
          const idx = nth(Math.floor(q() * standing), true);
          if (idx >= 0) {
            spawnBullet(cellX(idx) + SPRITE_W / 2, cellY(idx) + SPRITE_H, 0, 66 * zip, B_DROP, 0, 0);
          }
        }
      } else if (!escortBonus) {
        escortBonus = true;
        const bonus = Math.round(120 * streakMult());
        score += bonus;
        gauge = Math.min(1, gauge + 0.25);
        lift(field.w * 0.5, 118, t, `ESCORT +${bonus}`, true);
        burst(field.w * 0.5, 118, t, 8);
        say("gameReward");
      }
    }
    duoLink = 0;
    orbitVis = 0;
    for (const b of bosses) {
      b.tilt = 0;
      b.sight = 0;
      b.clawTell = 0;
      b.pounceTrail = 0;
      b.face = (et * 0.9 + b.who * 1.7) % 4.2 < 0.16 ? BLINK : IDLE;
    }
    const prevT = skillT;
    skillT += edt;
    if (duo) hauntDuo(bosses[0], bosses[1], t, edt, prevT);
    else if (bosses[0].who === 0) hauntMaodou(bosses[0], t, edt, prevT);
    else hauntMao2nd(bosses[0], t, edt, prevT);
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
        hitCell(d.i, d.x + SPRITE_W / 2, d.y + 3.5 * PX, t, s.big ? 2 : 1, 2, true, false);
        return !s.big;
      }
    }
    if (crowd > 0) {
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i] || diving[i]) continue;
        const cx = cellX(i);
        const cy = cellY(i);
        if (s.x > cx - 1 && s.x < cx + SPRITE_W + 1 && s.y > cy && s.y < cy + SPRITE_H) {
          hitCell(i, cx + SPRITE_W / 2, cy + 3.5 * PX, t, s.big ? 2 : 1, 1, true, false);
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
        say("gameHit");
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
    say("gameWash");
  }

  const washY = (t: number) => {
    const k = clamp((t - washAt) / WASH_TIME, 0, 1);
    return floor() - (floor() - 17) * (1 - (1 - k) * (1 - k));
  };

  function runStep(t: number, dt: number): void {
    const edt = power === SLOW && t < powerUntil ? dt * 0.45 : dt;
    et += edt;
    const refillMul = bill > 0 && (waveMods & MOD_OVERDRIVE) ? 1.5 : 1;
    gauge = Math.min(1, gauge + dt * REFILL * refillMul);

    if (holdAt >= 0) {
      const held = t - holdAt;
      const stage = held >= 0.95 && gauge >= 0.95 ? 2 : held >= 0.35 && gauge >= ARC_COST ? 1 : 0;
      if (stage > cue) {
        cue = stage;
        flashAt = t;
        say("gameCharge");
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
        ufoNext = t + (bill ? 11 + q() * 3.5 : 16 + q() * 4);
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
        say("gameReward");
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
      if (b.delay && b.delay > 0) {
        b.delay -= edt;
        if (b.delay < 0) b.delay = 0;
        drops[n++] = b;
        continue;
      }
      const y0 = b.y;
      if (windDir !== 0) b.vx = clamp(b.vx + windDir * 24 * edt, -128, 128);
      b.x += b.vx * edt;
      b.y += b.vy * edt;
      if (b.bounces && b.bounces > 0) {
        if (b.x < 3.5 && b.vx < 0) {
          b.x = 3.5;
          b.vx = -b.vx;
          b.bounces--;
          splash(3.5, b.y, t, ((b.y * 7) | 0) + 3, 0.55);
        } else if (b.x > field.w - 3.5 && b.vx > 0) {
          b.x = field.w - 3.5;
          b.vx = -b.vx;
          b.bounces--;
          splash(field.w - 3.5, b.y, t, ((b.y * 7) | 0) + 11, 0.55);
        }
      }
      if (b.y > foot || b.y < 14 || b.x < -5 || b.x > field.w + 5) continue;
      if (gnaw(b.x, y0, b.y + 1.6)) continue;
      const hitR = b.kind === B_CLAW ? 5.6 : 5.2;
      if (Math.abs(b.x - nib) < hitR && b.y > ny + 1.5 && t - stunned > MERCY) {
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
          if (swept(a, x, y, 7)) hitCell(i, x, y, t, 2, diving[i] ? 2 : 1, false, true);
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
        if (y >= yf) hitCell(i, x, y, t, 9, 1, false, true);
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
    n = 0;
    for (let k = 0; k < rings.length; k++) if (t - rings[k].at < rings[k].dur) rings[n++] = rings[k];
    rings.length = n;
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

  function drawBossTelegraphs(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 17.5, w, h - 17.5);
    ctx.clip();
    if (rings.length > 0) {
      for (const r of rings) {
        const k = clamp((t - r.at) / r.dur, 0, 1);
        const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - k) * (1 - k));
        ctx.strokeStyle = tone((1 - k) * (r.dashed ? 0.44 : 0.58));
        ctx.lineWidth = r.dashed ? 0.85 : 1.15;
        if (r.dashed) ctx.setLineDash(HALO_DASH);
        ctx.beginPath();
        if (r.rx !== 1) ctx.ellipse(r.x, r.y, rad * r.rx, rad * 0.42, 0, 0, Math.PI * 2);
        else ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
        ctx.stroke();
        if (r.dashed) ctx.setLineDash(NO_DASH);
      }
    }
    if (bosses.length === 0 || bossDone >= 0 || mode !== RUN) {
      ctx.restore();
      return;
    }
    if (orbitVis > 0.01) {
      const rx = Math.min(76, w * 0.27);
      ctx.strokeStyle = tone(0.18 * orbitVis);
      ctx.lineWidth = 0.75;
      ctx.setLineDash(SIGHT_DASH);
      ctx.beginPath();
      ctx.ellipse(w / 2, 62, rx, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash(NO_DASH);
    }
    if (duoLink > 0.01 && bosses.length > 1) {
      ctx.strokeStyle = tone(0.32 * duoLink);
      ctx.lineWidth = 0.8;
      ctx.setLineDash(HALO_DASH);
      ctx.beginPath();
      ctx.moveTo(bosses[0].x, bosses[0].y + 18);
      ctx.lineTo(bosses[1].x, bosses[1].y + 18);
      ctx.stroke();
      ctx.setLineDash(NO_DASH);
    }
    for (const b of bosses) {
      if (b.sight > 0.01) {
        const y0 = b.y + 34;
        const y1 = b.sightY + 26;
        ctx.strokeStyle = tone(0.34 + 0.42 * b.sight);
        ctx.lineWidth = 0.9;
        ctx.setLineDash(SIGHT_DASH);
        ctx.beginPath();
        ctx.moveTo(b.sightX, y0);
        ctx.lineTo(b.sightX, y1);
        ctx.stroke();
        ctx.setLineDash(NO_DASH);
        // Depth mark & target reticle at the lunge landing line.
        const pulse = 3 + 1.4 * Math.abs(Math.sin(et * 16));
        ctx.strokeStyle = tone(0.45 + 0.35 * b.sight);
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(b.sightX - 13, y1);
        ctx.lineTo(b.sightX - 5.5, y1);
        ctx.moveTo(b.sightX + 5.5, y1);
        ctx.lineTo(b.sightX + 13, y1);
        ctx.moveTo(b.sightX, y1 - pulse);
        ctx.lineTo(b.sightX + pulse, y1);
        ctx.lineTo(b.sightX, y1 + pulse);
        ctx.lineTo(b.sightX - pulse, y1);
        ctx.closePath();
        ctx.stroke();
      }
      if (b.pounceTrail > 0.05) {
        ctx.strokeStyle = tone(0.36 * b.pounceTrail);
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        const len = 14 + 10 * b.pounceTrail;
        ctx.moveTo(b.x - 16, b.y + 2);
        ctx.lineTo(b.x - 16, b.y - len);
        ctx.moveTo(b.x, b.y - 2);
        ctx.lineTo(b.x, b.y - len - 6);
        ctx.moveTo(b.x + 16, b.y + 2);
        ctx.lineTo(b.x + 16, b.y - len);
        ctx.stroke();
      }
    }
    // Their patience, a pencil line with a crisp 50% phase tick and combo callout beneath.
    const barY = bosses.length > 1 ? 98 : 87;
    const k = ease((et - bossAt) / 1.1);
    ctx.fillStyle = tone(0.14 * k);
    ctx.fillRect(w / 2 - 55, barY, 110, 1.8);
    ctx.fillStyle = tone((bossP2 ? 0.86 : 0.72) * k);
    ctx.fillRect(w / 2 - 55, barY, (110 * bossHp) / bossMax, 1.8);
    ctx.fillStyle = tone((bossP2 ? 0.86 : 0.45) * k);
    ctx.fillRect(w / 2 - 0.45, barY - 1.6, 0.9, 5);
    if (callout && t - calloutAt < 1.55) {
      const age = t - calloutAt;
      const a = clamp(age / 0.14, 0, 1) * clamp((1.55 - age) / 0.32, 0, 1) * k;
      if (a > 0.01) {
        const cy = barY + 11;
        ctx.font = F_TINY;
        ctx.textAlign = "center";
        ctx.fillStyle = tone(0.84 * a);
        ctx.fillText(callout, w / 2, cy);
        const half = callout.length * 2.1 + 5.5;
        ctx.fillStyle = tone(0.38 * a);
        ctx.fillRect(w / 2 - half - 8, cy - 2.2, 8, 0.55);
        ctx.fillRect(w / 2 + half, cy - 2.2, 8, 0.55);
      }
    }
    ctx.restore();
  }

  function drawBossGlints(ctx: CanvasRenderingContext2D, b: Boss): void {
    if (b.clawTell !== 0) {
      const pulse = 0.62 + 0.38 * Math.abs(Math.sin(et * 16));
      ctx.strokeStyle = tone(0.84 * pulse);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      if (b.clawTell === 1 || b.clawTell === 2) {
        ctx.moveTo(b.x - 28, b.y + 6);
        ctx.lineTo(b.x - 23, b.y + 13);
        ctx.moveTo(b.x - 24.5, b.y + 4);
        ctx.lineTo(b.x - 19.5, b.y + 11);
      }
      if (b.clawTell === -1 || b.clawTell === 2) {
        ctx.moveTo(b.x + 28, b.y + 6);
        ctx.lineTo(b.x + 23, b.y + 13);
        ctx.moveTo(b.x + 24.5, b.y + 4);
        ctx.lineTo(b.x + 19.5, b.y + 11);
      }
      ctx.stroke();
    }
    if (b.earLit !== 0 && et - b.earAt < 0.14) {
      const f = 1 - (et - b.earAt) / 0.14;
      const ex = b.x + b.earLit * 21;
      const ey = b.y + 2;
      const size = 1.5 + 1.8 * f;
      ctx.fillStyle = tone(0.82 * f);
      ctx.beginPath();
      ctx.rect(ex - size, ey - 0.4, size * 2, 0.8);
      ctx.rect(ex - 0.4, ey - size, 0.8, size * 2);
      ctx.fill();
    }
  }

  function drawDrops(ctx: CanvasRenderingContext2D): void {
    if (drops.length === 0) return;
    let mask = 0;
    let hasDelay = false;
    ctx.fillStyle = TONES[60];
    ctx.beginPath();
    for (const d of drops) {
      if (d.delay && d.delay > 0) hasDelay = true;
      const k = d.kind ?? (d.orb ? B_ORB : B_DROP);
      if (k !== B_DROP) {
        mask |= 1 << k;
        continue;
      }
      ctx.moveTo(d.x, d.y - 3.4);
      ctx.quadraticCurveTo(d.x + 2, d.y + 0.6, d.x, d.y + 1.6);
      ctx.quadraticCurveTo(d.x - 2, d.y + 0.6, d.x, d.y - 3.4);
    }
    ctx.fill();
    if (mask & (1 << B_ORB)) {
      ctx.fillStyle = TONES[76];
      ctx.beginPath();
      for (const d of drops) {
        if ((d.kind ?? (d.orb ? B_ORB : B_DROP)) !== B_ORB) continue;
        const r = d.delay && d.delay > 0 ? 1.45 + 0.95 * (1 - clamp(d.delay / (d.hold || 0.38), 0, 1)) : 2.25;
        ctx.moveTo(d.x + r, d.y);
        ctx.arc(d.x, d.y, r, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    if (mask & (1 << B_SPARK)) {
      let bouncers = 0;
      ctx.fillStyle = TONES[86];
      ctx.beginPath();
      for (const d of drops) {
        if (d.kind !== B_SPARK) continue;
        if (d.bounces && d.bounces > 0) bouncers++;
        ctx.moveTo(d.x, d.y - 3.1);
        ctx.lineTo(d.x + 2.5, d.y);
        ctx.lineTo(d.x, d.y + 3.1);
        ctx.lineTo(d.x - 2.5, d.y);
        ctx.closePath();
      }
      ctx.fill();
      if (bouncers > 0) {
        ctx.fillStyle = PAPER;
        ctx.beginPath();
        for (const d of drops) {
          if (d.kind !== B_SPARK || !d.bounces || d.bounces <= 0) continue;
          ctx.moveTo(d.x + 1, d.y);
          ctx.arc(d.x, d.y, 1, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    }
    if (mask & (1 << B_CLAW)) {
      ctx.fillStyle = TONES[88];
      ctx.beginPath();
      for (const d of drops) {
        if (d.kind !== B_CLAW) continue;
        const len = Math.hypot(d.vx, d.vy) || 1;
        const ux = d.vx / len;
        const uy = d.vy / len;
        const px = -uy;
        const py = ux;
        ctx.moveTo(d.x + ux * 4.6, d.y + uy * 4.6);
        ctx.lineTo(d.x + px * 1.65, d.y + py * 1.65);
        ctx.lineTo(d.x - ux * 5.2, d.y - uy * 5.2);
        ctx.lineTo(d.x - px * 1.65, d.y - py * 1.65);
        ctx.closePath();
      }
      ctx.fill();
      ctx.strokeStyle = TONES[40];
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const d of drops) {
        if (d.kind !== B_CLAW) continue;
        const len = Math.hypot(d.vx, d.vy) || 1;
        const ux = d.vx / len;
        const uy = d.vy / len;
        ctx.moveTo(d.x - ux * 2.5, d.y - uy * 2.5);
        ctx.lineTo(d.x - ux * 8.4, d.y - uy * 8.4);
      }
      ctx.stroke();
    }
    if (hasDelay) {
      ctx.strokeStyle = TONES[36];
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      for (const d of drops) {
        if (!d.delay || d.delay <= 0) continue;
        const f = clamp(d.delay / (d.hold || 0.38), 0, 1);
        const rr = 2.6 + 5.2 * f;
        ctx.moveTo(d.x + rr, d.y);
        ctx.arc(d.x, d.y, rr, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      for (const d of drops) {
        if (!d.delay || d.delay <= 0) continue;
        ctx.moveTo(d.x + 0.7, d.y);
        ctx.arc(d.x, d.y, 0.7, 0, Math.PI * 2);
      }
      ctx.fill();
    }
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

  function drawWind(ctx: CanvasRenderingContext2D, w: number): void {
    const span = w + 64;
    const footY = floor() - 12;
    ctx.strokeStyle = TONES[16];
    ctx.lineWidth = 0.7;
    ctx.setLineDash(SIGHT_DASH);
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const y = 38 + k * 42;
      if (y > footY) break;
      const len = 24 + (k % 3) * 9;
      const phase = ((et * 36 * windDir + k * 79) % span + span) % span - 32;
      ctx.moveTo(phase, y);
      ctx.lineTo(phase + len, y);
    }
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    // Tiny downwind chevron tips so the breeze direction reads at a glance.
    ctx.strokeStyle = TONES[22];
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const y = 38 + k * 42;
      if (y > footY) break;
      const len = 24 + (k % 3) * 9;
      const phase = ((et * 36 * windDir + k * 79) % span + span) % span - 32;
      const tip = windDir > 0 ? phase + len : phase;
      const back = tip - windDir * 3;
      ctx.moveTo(back, y - 2);
      ctx.lineTo(tip, y);
      ctx.lineTo(back, y + 2);
    }
    ctx.stroke();
  }

  function drawElites(ctx: CanvasRenderingContext2D, dim: number): void {
    let hasArmor = false;
    let hasEcho = false;
    for (let i = 0; i < alive.length; i++) {
      if (!alive[i]) continue;
      if (cellHp[i] > 1) hasArmor = true;
      if (cellTrait[i] === 1) hasEcho = true;
    }
    if (hasArmor) {
      const arm = 2.8;
      ctx.strokeStyle = tone(0.76 * dim);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i] || cellHp[i] <= 1) continue;
        const cx = diving[i] ? diverX(i) : cellX(i);
        const cy = diving[i] ? diverY(i) : cellY(i);
        const x0 = cx - 1.6;
        const x1 = cx + SPRITE_W + 1.6;
        const y0 = cy - 1.4;
        const y1 = cy + SPRITE_H + 1.4;
        ctx.moveTo(x0, y0 + arm);
        ctx.lineTo(x0, y0);
        ctx.lineTo(x0 + arm, y0);
        ctx.moveTo(x1 - arm, y0);
        ctx.lineTo(x1, y0);
        ctx.lineTo(x1, y0 + arm);
        ctx.moveTo(x0, y1 - arm);
        ctx.lineTo(x0, y1);
        ctx.lineTo(x0 + arm, y1);
        ctx.moveTo(x1 - arm, y1);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x1, y1 - arm);
      }
      ctx.stroke();
    }
    if (hasEcho && dim > 0.35) {
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      for (let i = 0; i < alive.length; i++) {
        if (!alive[i] || cellTrait[i] !== 1) continue;
        const cx = (diving[i] ? diverX(i) : cellX(i)) + SPRITE_W / 2;
        const cy = (diving[i] ? diverY(i) : cellY(i)) + 3.5 * PX;
        ctx.moveTo(cx + 1.6, cy);
        ctx.arc(cx, cy, 1.6, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }

  function drawVolleyTell(ctx: CanvasRenderingContext2D): void {
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin(et * 22));
    ctx.fillStyle = tone(0.76 * pulse);
    ctx.beginPath();
    for (let col = 0; col < COLS; col++) {
      let pick = -1;
      for (let row = ROWS - 1; row >= 0 && pick < 0; row--) {
        const i = row * COLS + col;
        if (alive[i] && !diving[i]) pick = i;
      }
      if (pick < 0) continue;
      const sx = cellX(pick) + SPRITE_W / 2;
      if (Math.abs(sx - volleyGapX) < 30) continue;
      const sy = cellY(pick) + SPRITE_H + 3.8;
      ctx.rect(sx - 0.45, sy - 2.6, 0.9, 2.6);
      ctx.moveTo(sx + 1.35, sy + 1.2);
      ctx.arc(sx, sy + 1.2, 1.35, 0, Math.PI * 2);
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
      bannerW = -1;
      waveBannerW = -1;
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
      if (mode === RUN && waveTag && fk > 0) {
        ctx.font = F_SMALL;
        ctx.textAlign = "right";
        ctx.fillStyle = tone(0.46 * fk);
        ctx.fillText(waveTag, w, h - 3.5);
      }

      // Everything on the field comes in, and goes out, together.
      ctx.globalAlpha = clamp((t - sceneAt) / 0.35, 0, 1) * sinking;
      // When the run is over, what is left of them fades out of the paper under the lettering.
      const dim = mode === OVER ? 1 - clamp((t - overAt) / 0.6, 0, 1) : 1;

      if (mode === RUN && windDir !== 0) drawWind(ctx, w);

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
      if (mode === RUN && dim > 0) {
        drawElites(ctx, dim);
        if (bill === 0 && volleyWarn > 0) drawVolleyTell(ctx);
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

      if (bosses.length > 0 || rings.length > 0) drawBossTelegraphs(ctx, w, h, t);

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
        for (const b of bosses) {
          b.y -= gone;
          drawBoss(ctx, b);
          if (bossDone < 0 && mode === RUN) drawBossGlints(ctx, b);
          b.y += gone;
        }
        if (bossDone >= 0 && mode === RUN && t - bossDone < 1.5) {
          const k = (t - bossDone) / 1.2;
          ctx.fillStyle = tone(0.88 * clamp((1.5 - (t - bossDone)) / 0.3, 0, 1));
          ctx.beginPath();
          for (const b of bosses) mark(ctx, HEART, b.x - 2.5 * PX, b.y - 9 - 5 * ease(k), PX);
          ctx.fill();
        }
        if (passing) ctx.restore();
      }

      drawDrops(ctx);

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
      if (mode === RUN && bill === 0 && waveTitle && crowd > 0 && et - waveAt < 1.55) {
        // Formation silhouette & mutator title announced quietly in open paper between grid and shelters.
        const k = et - waveAt;
        const a = clamp(k / 0.16, 0, 1) * clamp((1.55 - k) / 0.28, 0, 1);
        const by = clamp(h * 0.57, 128, bunkTop() - 18);
        ctx.font = F_NOTE;
        ctx.fillStyle = tone(0.74 * a);
        ctx.fillText(waveTitle, w / 2, by);
        if (waveBannerW < 0) waveBannerW = ctx.measureText(waveTitle).width;
        const half = waveBannerW / 2 + 7;
        ctx.fillStyle = tone(0.4 * a);
        ctx.fillRect(w / 2 - half - 13, by - 3.4, 13, 0.6);
        ctx.fillRect(w / 2 + half, by - 3.4, 13, 0.6);
        if (waveSub) {
          ctx.font = F_TINY;
          ctx.fillStyle = tone(0.62 * a);
          ctx.fillText(waveSub, w / 2, by + 11.5);
        }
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
        if (waveSub) {
          ctx.font = F_TINY;
          ctx.fillStyle = tone(0.62 * a);
          ctx.fillText(waveSub, w / 2, h * 0.5 + 11.5);
        }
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
