/**
 * Build the small self-hosted woff2 files in public/fonts/.
 *
 *   Kissa Type    ← Courier Prime (Regular / Bold / Italic)  labels, numbers, handles, notes
 *   Kissa Display ← Cutive (Regular)                         "AS I DREAMED", the name, page titles, small headings
 *   Kissa Book    ← Lora (Regular / Medium, upright)         running text, titles, values
 *   Kissa Mincho  ← Zen Old Mincho (Regular)                 喫茶, 椎名晴樹
 *   Kissa Marks   ← drawn by scripts/gen-marks.py            → ← ↗ ↺ ✓
 *
 * Sources live in scripts/font-sources/ (gitignored, see README). All are from
 * Google Fonts under the SIL OFL; the two Lora statics are instances of the
 * variable font:
 *   fonttools varLib.instancer "Lora[wght].ttf" wght=400 -o Lora-Regular.ttf
 *   fonttools varLib.instancer "Lora[wght].ttf" wght=500 -o Lora-Medium.ttf
 *
 * The character set is printable ASCII plus every non-ASCII character found
 * in src/ (code comments are stripped first). Glyphs a font does not have are
 * skipped by pyftsubset, so one character set serves the Latin families; the
 * mincho keeps the non-ASCII characters only.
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
  /** Keep only the non-ASCII characters (the mincho never sets Latin text). */
  nonAsciiOnly?: boolean;
};

const JOBS: Job[] = [
  { source: "CourierPrime-Regular.ttf", output: "kissa-type-400.woff2" },
  { source: "CourierPrime-Bold.ttf", output: "kissa-type-700.woff2" },
  { source: "CourierPrime-Italic.ttf", output: "kissa-type-400-italic.woff2" },
  { source: "Cutive-Regular.ttf", output: "kissa-display-400.woff2" },
  { source: "Lora-Regular.ttf", output: "kissa-book-400.woff2" },
  { source: "Lora-Medium.ttf", output: "kissa-book-500.woff2" },
  { source: "ZenOldMincho-Regular.ttf", output: "kissa-mincho-400.woff2", features: ["vert", "vrt2"], nonAsciiOnly: true },
];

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

for (const job of JOBS) {
  const source = join(SOURCES, job.source);
  if (!existsSync(source)) {
    console.log(`[gen-fonts] source not found (${source}); keeping committed ${job.output}`);
    continue;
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

const python = join(dirname(PYFTSUBSET), "python3");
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
