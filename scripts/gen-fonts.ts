/**
 * Build the small self-hosted woff2 files in public/fonts/.
 *
 *   Kissa Type    ← FF Magda Clean Mono OT (Regular / Bold)  every line of Latin text in the folio
 *   Kissa Mincho  ← Zen Old Mincho (Regular)                 喫茶, 椎名晴樹
 *   Kissa Marks   ← drawn by scripts/gen-marks.py            ↗ ↺ ✓ (and → ← as a fallback)
 *
 * Sources live in scripts/font-sources/ (gitignored, see README):
 *   FFMagdaCleanMono-Regular.ttf, FFMagdaCleanMono-Bold.ttf   licensed font, supplied by the owner of the site
 *   ZenOldMincho-Regular.ttf                                  Google Fonts, SIL OFL
 *
 * The two Magda files arrive with scrambled family names and both declare
 * weight 400. scripts/normalize-font.py writes a copy of each with a plain
 * name table ("Kissa Type", Regular / Bold) and the matching weight and style
 * flags; the subset is cut from that copy.
 *
 * The character set is printable ASCII plus every non-ASCII character found
 * in src/ (code comments are stripped first). Glyphs a font does not have are
 * skipped by pyftsubset; the mincho keeps the non-ASCII characters only.
 * Ligatures are left out: the type is monospaced, and a canvas would set them.
 *
 * Without pyftsubset (CI, Cloudflare Pages) the script exits early and the
 * build uses the committed woff2 files in public/fonts/.
 *
 * Local toolchain:
 *   python3 -m venv /tmp/fontvenv
 *   /tmp/fontvenv/bin/pip install fonttools brotli
 * or point the PYFTSUBSET env var at another pyftsubset executable (its
 * directory must also hold the matching python3).
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const ROOT = process.cwd();
const SOURCES = join(ROOT, "scripts/font-sources");
const OUT_DIR = join(ROOT, "public/fonts");
const PYFTSUBSET = process.env.PYFTSUBSET ?? "/tmp/fontvenv/bin/pyftsubset";

type Job = {
  source: string;
  output: string;
  /** Extra OpenType features to keep on top of pyftsubset's defaults. */
  features?: string[];
  /** OpenType features to drop from pyftsubset's defaults. */
  drop?: string[];
  /** Keep only the non-ASCII characters (the mincho never sets Latin text). */
  nonAsciiOnly?: boolean;
  /** Family, style and weight to write into the font before it is cut (see normalize-font.py). */
  normalize?: { family: string; style: string; weight: number };
};

const JOBS: Job[] = [
  {
    source: "FFMagdaCleanMono-Regular.ttf",
    output: "kissa-type-400.woff2",
    drop: ["liga"],
    normalize: { family: "Kissa Type", style: "Regular", weight: 400 },
  },
  {
    source: "FFMagdaCleanMono-Bold.ttf",
    output: "kissa-type-700.woff2",
    drop: ["liga"],
    normalize: { family: "Kissa Type", style: "Bold", weight: 700 },
  },
  { source: "ZenOldMincho-Regular.ttf", output: "kissa-mincho-400.woff2", features: ["vert", "vrt2"], nonAsciiOnly: true },
];

const NORMALIZE = "scripts/normalize-font.py";
const MARKS = { script: "scripts/gen-marks.py", output: "kissa-marks-400.woff2" };

function listFiles(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (exts.some((e) => p.endsWith(e))) out.push(p);
    }
  };
  walk(dir);
  return out;
}

function collectNonAscii(): string {
  const files = listFiles(join(ROOT, "src"), [".tsx", ".ts", ".json"]).filter(
    (f) => !f.endsWith(".schema.json"),
  );
  const chars = new Set<string>();
  for (const f of files) {
    let text = readFileSync(f, "utf-8");
    if (!f.endsWith(".json")) {
      text = text
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    }
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp !== undefined && cp > 127) chars.add(ch);
    }
  }
  return Array.from(chars).sort().join("");
}

if (!existsSync(PYFTSUBSET)) {
  console.log(`[gen-fonts] pyftsubset not found (${PYFTSUBSET}); using committed woff2 files.`);
  process.exit(0);
}

let ascii = "";
for (let cp = 0x20; cp < 0x7f; cp++) ascii += String.fromCharCode(cp);
const nonAscii = collectNonAscii();
const workDir = mkdtempSync(join(tmpdir(), "kissa-fonts-"));
const charsFile = join(workDir, "chars.txt");
const nonAsciiFile = join(workDir, "chars-non-ascii.txt");
writeFileSync(charsFile, ascii + nonAscii, "utf-8");
writeFileSync(nonAsciiFile, nonAscii, "utf-8");
mkdirSync(OUT_DIR, { recursive: true });
const python = join(dirname(PYFTSUBSET), "python3");

for (const job of JOBS) {
  let source = join(SOURCES, job.source);
  if (!existsSync(source)) {
    console.log(`[gen-fonts] source not found (${source}); keeping committed ${job.output}`);
    continue;
  }
  if (job.normalize) {
    if (!existsSync(python)) {
      console.log(`[gen-fonts] python3 not found (${python}); keeping committed ${job.output}`);
      continue;
    }
    const named = join(workDir, job.source);
    const { family, style, weight } = job.normalize;
    const fixed = spawnSync(python, [join(ROOT, NORMALIZE), source, named, family, style, String(weight)], {
      stdio: "inherit",
    });
    if (fixed.status !== 0) {
      console.error(`[gen-fonts] ${NORMALIZE} failed for ${job.source}`);
      process.exit(1);
    }
    source = named;
  }
  const output = join(OUT_DIR, job.output);
  const result = spawnSync(
    PYFTSUBSET,
    [
      source,
      `--output-file=${output}`,
      "--flavor=woff2",
      `--text-file=${job.nonAsciiOnly ? nonAsciiFile : charsFile}`,
      ...(job.features ? [`--layout-features+=${job.features.join(",")}`] : []),
      ...(job.drop ? [`--layout-features-=${job.drop.join(",")}`] : []),
      "--no-hinting",
      "--desubroutinize",
      "--name-IDs=0,1,2,3,4,5,6",
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) {
    console.error(`[gen-fonts] pyftsubset failed for ${job.output}`);
    process.exit(1);
  }
  const kb = (statSync(output).size / 1024).toFixed(1);
  console.log(`[gen-fonts] ${job.output.padEnd(28)} ${kb} KB`);
}

if (existsSync(python)) {
  const output = join(OUT_DIR, MARKS.output);
  // A fixed date for the font's own timestamps, so an unchanged font is the same file on every build.
  const result = spawnSync(python, [join(ROOT, MARKS.script), output], {
    stdio: "inherit",
    env: { ...process.env, SOURCE_DATE_EPOCH: "1767225600" },
  });
  if (result.status !== 0) {
    console.error(`[gen-fonts] ${MARKS.script} failed`);
    process.exit(1);
  }
  const kb = (statSync(output).size / 1024).toFixed(1);
  console.log(`[gen-fonts] ${MARKS.output.padEnd(28)} ${kb} KB`);
} else {
  console.log(`[gen-fonts] python3 not found (${python}); keeping committed ${MARKS.output}`);
}
