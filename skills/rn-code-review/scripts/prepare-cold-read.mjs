#!/usr/bin/env node
// Builds a blind (description-free, commit-message-free, branch-name-free) diff bundle
// for independent Cold Read verification. Strictly read-only, zero external dependencies.
//
// Usage:
//   node prepare-cold-read.mjs <changed|staged|branch> [--base <ref>] [--head <ref>] [--files-from <list>] [--max-diff-bytes <n>] [--out <path>]

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_MAX_DIFF_BYTES = 120_000;
const DEFAULT_GENERATED_IGNORE = [
  /(^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?)$/,
  /(^|\/)locales\/[^/]+\.json$/,
];

const BOUNDARY_PATTERNS = [
  { tag: "export-contract", re: /^[+-]\s*export\s+(?:default\s+)?(?:function|const|class|type|interface|enum)\b/m },
  { tag: "state-store", re: /\b(?:create\s*\(|persist\s*\()|\b(?:use\w*Store|AsyncStorage|MMKV|queryKey|invalidateQueries|createSlice)\b/ },
  { tag: "api-network", re: /\bfetch\s*\(|\b(?:axios|apiClient|endpoint|mutationFn|queryFn)\b|\/api\// },
  { tag: "payment-auth", re: /\b(?:purchase|iap|billing|credit|coin|subscription|payment|token|logout|login|auth|session)\b/i },
  { tag: "navigation-modal", re: /\b(?:navigate|goBack|reset|replace|push)\s*\(|\b(?:BottomSheet|Dialog|Modal|router\.)\b/ },
  { tag: "config-native", re: /(^|\/)(?:package\.json|app\.json|app\.config\.[cm]?[jt]s|eas\.json|tsconfig[^/]*\.json)|^(?:patches|plugins)\/|\.(?:swift|m|mm|kt|java|gradle|podspec)$/, pathOnly: true },
];

export function parseColdReadArgs(argv) {
  const args = [...argv];
  if (!args.length || args.includes("--help") || args.includes("-h")) {
    return { help: true };
  }
  const mode = args.shift();
  if (!["changed", "staged", "branch"].includes(mode)) {
    throw new Error(`Unsupported mode: ${mode}. Use changed, staged, or branch.`);
  }
  const options = {
    mode,
    base: null,
    head: null,
    filesFrom: null,
    maxDiffBytes: DEFAULT_MAX_DIFF_BYTES,
    out: null,
    cwd: process.cwd(),
  };
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (["--base", "--head", "--files-from", "--max-diff-bytes", "--out", "--cwd"].includes(flag)) {
      const value = args[++i];
      if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value.`);
      if (flag === "--base") options.base = value;
      else if (flag === "--head") options.head = value;
      else if (flag === "--files-from") options.filesFrom = value;
      else if (flag === "--out") options.out = value;
      else if (flag === "--cwd") options.cwd = value;
      else if (flag === "--max-diff-bytes") {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1000) throw new Error("--max-diff-bytes must be an integer >= 1000.");
        options.maxDiffBytes = n;
      }
    } else {
      throw new Error(`Unknown argument: ${flag}`);
    }
  }
  if (mode !== "branch" && (options.base || options.head)) {
    throw new Error("--base and --head are only valid with branch mode.");
  }
  return { help: false, ...options };
}

function git(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function resolveDefaultBase(cwd) {
  for (const candidate of ["origin/main", "main", "origin/master", "master"]) {
    try {
      git(cwd, ["rev-parse", "--verify", `${candidate}^{commit}`]);
      return candidate;
    } catch {
      // try next
    }
  }
  throw new Error("Could not resolve default base branch; pass --base <ref>.");
}

function loadGeneratedPatterns(root) {
  const patterns = [...DEFAULT_GENERATED_IGNORE];
  const cfgPath = path.join(root, ".agents", "rn-skills.json");
  if (existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
      for (const pat of cfg?.review?.generatedLocalePatterns ?? []) {
        if (typeof pat === "string" && pat.trim()) {
          const escaped = pat
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*\*/g, ".*")
            .replace(/\*/g, "[^/]*");
          patterns.push(new RegExp(`^${escaped}$`));
        }
      }
    } catch {
      // ignore malformed optional config
    }
  }
  return patterns;
}

function loadFileFilter(filesFrom, root) {
  if (!filesFrom) return null;
  const raw = readFileSync(filesFrom, "utf8").trim();
  const list = raw.startsWith("[")
    ? JSON.parse(raw)
    : raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  return new Set(
    list.map((f) => (path.isAbsolute(f) ? path.relative(root, f) : f).split(path.sep).join("/")),
  );
}

function detectBoundaries(filePath, diffText) {
  const tags = new Set();
  for (const rule of BOUNDARY_PATTERNS) {
    if (rule.pathOnly ? rule.re.test(filePath) : rule.re.test(diffText)) {
      tags.add(rule.tag);
    }
  }
  return [...tags].sort();
}

export function buildColdReadBundle(options) {
  const root = git(options.cwd, ["rev-parse", "--show-toplevel"]).trim();
  const filter = loadFileFilter(options.filesFrom, root);
  const generatedPatterns = loadGeneratedPatterns(root);

  let diffBaseArgs;
  let includeUntracked = false;
  if (options.mode === "staged") {
    diffBaseArgs = ["diff", "--cached", "--no-color", "--no-ext-diff"];
  } else if (options.mode === "changed") {
    diffBaseArgs = ["diff", "HEAD", "--no-color", "--no-ext-diff"];
    includeUntracked = true;
  } else {
    const base = options.base ?? resolveDefaultBase(root);
    const head = options.head ?? "HEAD";
    const mergeBase = git(root, ["merge-base", base, head]).trim();
    diffBaseArgs = ["diff", `${mergeBase}..${head}`, "--no-color", "--no-ext-diff"];
  }

  const tokens = git(root, [...diffBaseArgs, "--name-status", "-z"]).split("\0").filter(Boolean);
  const files = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const status = tokens[i];
    if (/^[RC]/.test(status)) {
      const oldPath = tokens[++i];
      const newPath = tokens[++i];
      files.push({ status, path: newPath, oldPath });
    } else {
      files.push({ status, path: tokens[++i] });
    }
  }

  if (includeUntracked) {
    for (const filePath of git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean)) {
      files.push({ status: "A?", path: filePath });
    }
  }

  const filtered = files.filter((entry) => !filter || filter.has(entry.path));
  const omittedGenerated = [];
  const inspected = [];
  const boundarySummary = new Set();
  const diffChunks = [];
  let totalAdded = 0;
  let totalDeleted = 0;

  for (const entry of filtered) {
    if (generatedPatterns.some((re) => re.test(entry.path))) {
      omittedGenerated.push(entry.path);
      continue;
    }

    let fileDiff = "";
    if (entry.status === "A?") {
      const fullPath = path.join(root, entry.path);
      if (existsSync(fullPath)) {
        const lines = readFileSync(fullPath, "utf8").split("\n");
        totalAdded += lines.length;
        fileDiff = `diff --git a/${entry.path} b/${entry.path}\nnew file\n--- /dev/null\n+++ b/${entry.path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join("\n")}\n`;
      }
    } else {
      fileDiff = git(root, [...diffBaseArgs, "--", entry.path]);
      for (const line of fileDiff.split("\n")) {
        if (line.startsWith("+") && !line.startsWith("+++")) totalAdded += 1;
        else if (line.startsWith("-") && !line.startsWith("---")) totalDeleted += 1;
      }
    }

    const boundaries = detectBoundaries(entry.path, fileDiff);
    for (const b of boundaries) boundarySummary.add(b);
    inspected.push({
      status: entry.status,
      path: entry.path,
      ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
      boundaries,
    });
    if (fileDiff.trim()) diffChunks.push(fileDiff.trimEnd());
  }

  const rawDiff = diffChunks.join("\n\n");
  const truncated = Buffer.byteLength(rawDiff, "utf8") > options.maxDiffBytes;
  const diff = truncated
    ? rawDiff.slice(0, options.maxDiffBytes) + "\n\n... [TRUNCATED: inspect remaining files directly] ..."
    : rawDiff;

  return {
    version: 1,
    blind: true,
    mode: options.mode,
    fileCount: inspected.length,
    omittedGeneratedCount: omittedGenerated.length,
    omittedGenerated,
    lines: { added: totalAdded, deleted: totalDeleted },
    boundaries: [...boundarySummary].sort(),
    files: inspected,
    diffTruncated: truncated,
    diff,
    readerPrompt: [
      "You are performing a blind Cold Read. PR title, description, branch name, and commit messages are intentionally omitted.",
      "Based strictly on the diff and touched files:",
      "1. Summarize what user-visible and internal behavior actually changed.",
      "2. List every touched boundary (exports, stores, APIs, auth/payments, navigation/modals, config/native).",
      "3. Flag any unstated side effects, dropped guards, fallbacks, or unrelated scope creep.",
      "Do not speculate about intent; state only what the code does.",
    ].join("\n"),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    const parsed = parseColdReadArgs(process.argv.slice(2));
    if (parsed.help) {
      console.log(
        "Usage: node prepare-cold-read.mjs <changed|staged|branch> [--base <ref>] [--head <ref>] [--files-from <list>] [--max-diff-bytes <n>] [--out <path>]",
      );
      process.exit(0);
    }
    const bundle = buildColdReadBundle(parsed);
    const json = `${JSON.stringify(bundle, null, 2)}\n`;
    if (parsed.out) {
      writeFileSync(parsed.out, json);
      console.log(`Cold read bundle written: ${parsed.out} (${bundle.fileCount} files, +${bundle.lines.added}/-${bundle.lines.deleted})`);
    } else {
      process.stdout.write(json);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
