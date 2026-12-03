#!/usr/bin/env node
/**
 * Ranks TS/TSX source files by implicit-state-machine signals for Inventory Mode
 * in references/state-machines.md. The score orders reading priority only; it
 * is not a defect verdict. Zero external dependencies.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const USAGE =
  "Usage: node score-state-signals.mjs [--root <dir>] [--roots <a,b>] [--min <score>] [--out <file>] [--json]";

export const SIGNALS = [
  { name: "useState", pattern: /\buseState\b/g, weight: 1 },
  { name: "booleanState", pattern: /useState(?:<boolean>)?\(\s*(?:true|false)\s*\)|useState<boolean>/g, weight: 2 },
  { name: "unionState", pattern: /useState<\s*["'][^"']+["']\s*\|/g, weight: 3 },
  { name: "statusName", pattern: /\b\w*(?:[Ss]tatus|[Pp]hase|[Ss]tage|[Ss]tep|[Mm]ode)\b\s*[:=]/g, weight: 1 },
  { name: "refFlag", pattern: /useRef(?:<boolean>)?\(\s*(?:true|false)\s*\)/g, weight: 3 },
  { name: "refFlagWrite", pattern: /\.current\s*=\s*(?:true|false)\b/g, weight: 1 },
  {
    name: "identityRef",
    pattern: /\b\w*(?:[Rr]equestId|[Gg]eneration|[Ee]poch|[Rr]evision|[Ss]eq|[Tt]oken|[Aa]ttempt|[Vv]ersion|[Oo]wner)\w*Ref\b/g,
    weight: 2,
  },
  { name: "moduleLet", pattern: /^let\s+\w+/gm, weight: 2 },
  {
    name: "timer",
    pattern: /\b(?:setTimeout|setInterval|requestAnimationFrame|InteractionManager\.runAfterInteractions)\b/g,
    weight: 1,
  },
  { name: "booleanSetter", pattern: /\bset[A-Z]\w*\(\s*(?:true|false)\s*\)/g, weight: 1 },
  { name: "storeBooleanSet", pattern: /\bset\(\s*\{[^}]*:\s*(?:true|false)\b/g, weight: 2 },
  { name: "cancellation", pattern: /\b(?:AbortController|cancelled|canceled|isMounted|mountedRef|aborted)\b/g, weight: 1 },
  { name: "finallyBlock", pattern: /\bfinally\b/g, weight: 1 },
];

const CANDIDATE_SOURCE_ROOTS = [
  "apps",
  "packages",
  "src",
  "app",
  "components",
  "features",
  "screens",
  "hooks",
  "navigation",
  "services",
  "store",
  "stores",
  "state",
  "lib",
  "modules",
];

const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  "ios",
  "android",
  "build",
  "dist",
  "coverage",
  "__generated__",
  "__tests__",
  "__mocks__",
  "design-system",
]);

const isSourceFile = (name) =>
  /\.tsx?$/.test(name) && !name.endsWith(".d.ts") && !/\.(?:test|spec)\.tsx?$/.test(name);

export function scoreSource(text) {
  const counts = {};
  let score = 0;
  for (const { name, pattern, weight } of SIGNALS) {
    const count = (text.match(pattern) ?? []).length;
    counts[name] = count;
    score += count * weight;
  }
  return { score, counts };
}

function resolveSourceRoots(root, explicitRoots) {
  if (Array.isArray(explicitRoots) && explicitRoots.length > 0) {
    return explicitRoots;
  }
  const cfgPath = path.join(root, ".agents", "rn-skills.json");
  if (existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
      if (Array.isArray(cfg?.sourceRoots) && cfg.sourceRoots.length > 0) {
        return cfg.sourceRoots.filter((r) => !["ios", "android", "patches", "plugins"].includes(r));
      }
    } catch {
      // fall back to auto-detection
    }
  }
  return CANDIDATE_SOURCE_ROOTS.filter((candidate) => existsSync(path.join(root, candidate)));
}

function walk(directory, files) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) walk(entryPath, files);
    } else if (entry.isFile() && isSourceFile(entry.name)) {
      files.push(entryPath);
    }
  }
}

export function collectScores(root, explicitRoots = null) {
  const files = [];
  for (const sourceRoot of resolveSourceRoots(root, explicitRoots)) {
    walk(path.join(root, sourceRoot), files);
  }
  return files
    .map((file) => {
      const text = readFileSync(file, "utf8");
      const { score, counts } = scoreSource(text);
      return {
        path: path.relative(root, file).split(path.sep).join("/"),
        score,
        lines: text.split("\n").length,
        counts,
      };
    })
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
}

export function formatTsv(rows) {
  const names = SIGNALS.map((signal) => signal.name);
  const header = ["score", "lines", "path", ...names].join("\t");
  const body = rows.map((row) =>
    [row.score, row.lines, row.path, ...names.map((name) => row.counts[name])].join("\t"),
  );
  return `${[header, ...body].join("\n")}\n`;
}

function parseArgs(args) {
  const options = {
    root: process.cwd(),
    roots: null,
    min: Number.NEGATIVE_INFINITY,
    out: null,
    json: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--root" || arg === "--roots" || arg === "--min" || arg === "--out") {
      const value = args[index + 1];
      if (value === undefined) throw new Error(`${arg} needs a value\n${USAGE}`);
      index += 1;
      if (arg === "--root") options.root = path.resolve(value);
      else if (arg === "--roots") options.roots = value.split(",").map((s) => s.trim()).filter(Boolean);
      else if (arg === "--out") options.out = value;
      else {
        options.min = Number(value);
        if (!Number.isFinite(options.min)) throw new Error(`--min needs a number\n${USAGE}`);
      }
    } else {
      throw new Error(`Unknown argument: ${arg}\n${USAGE}`);
    }
  }
  return options;
}

function main(args) {
  const options = parseArgs(args);
  const rows = collectScores(options.root, options.roots).filter((row) => row.score >= options.min);
  const output = options.json ? `${JSON.stringify(rows, null, 2)}\n` : formatTsv(rows);
  if (options.out) writeFileSync(options.out, output);
  else process.stdout.write(output);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
