/**
 * Subset the three site typefaces into small self-hosted woff2 files.
 *
 *   Kissa Sans   ← Inter 4 (static Regular / Medium)          body, titles, values
 *   Kissa Mono   ← IBM Plex Mono (Regular / Medium)            labels, numbers, actions
 *   Kissa Mincho ← Zen Old Mincho (Regular / Medium)           "Kissa", 喫茶, 椎名晴樹
 *
 * Sources live in scripts/font-sources/ (gitignored, see README). The character
 * set is printable ASCII plus every non-ASCII character found in src/ (code
 * comments are stripped first). Glyphs a font does not have are skipped by
 * pyftsubset, so one character set serves all three families.
 *
 * Without pyftsubset (CI, Cloudflare Pages) the script exits early and the
 * build uses the committed woff2 files in public/fonts/.
 *
 * Local toolchain:
 *   python3 -m venv /tmp/fontvenv
 *   /tmp/fontvenv/bin/pip install fonttools brotli
 * or point the PYFTSUBSET env var at another pyftsubset executable.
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
import { join } from "node:path";

const ROOT = process.cwd();
const SOURCES = join(ROOT, "scripts/font-sources");
const OUT_DIR = join(ROOT, "public/fonts");
const PYFTSUBSET = process.env.PYFTSUBSET ?? "/tmp/fontvenv/bin/pyftsubset";

type Job = {
  source: string;
  output: string;
  /** Extra OpenType features to keep on top of pyftsubset's defaults. */
  features?: string[];
};

const JOBS: Job[] = [
  { source: "Inter-Regular.ttf", output: "kissa-sans-400.woff2", features: ["tnum", "case"] },
  { source: "Inter-Medium.ttf", output: "kissa-sans-500.woff2", features: ["tnum", "case"] },
  { source: "IBMPlexMono-Regular.ttf", output: "kissa-mono-400.woff2" },
  { source: "IBMPlexMono-Medium.ttf", output: "kissa-mono-500.woff2" },
  { source: "ZenOldMincho-Regular.ttf", output: "kissa-mincho-400.woff2", features: ["vert", "vrt2"] },
  { source: "ZenOldMincho-Medium.ttf", output: "kissa-mincho-500.woff2", features: ["vert", "vrt2"] },
];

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
const text = ascii + collectNonAscii();
const workDir = mkdtempSync(join(tmpdir(), "kissa-fonts-"));
const charsFile = join(workDir, "chars.txt");
writeFileSync(charsFile, text, "utf-8");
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
      `--text-file=${charsFile}`,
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
  console.log(`[gen-fonts] ${job.output.padEnd(24)} ${kb} KB`);
}
