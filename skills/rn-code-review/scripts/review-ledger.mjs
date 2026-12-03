#!/usr/bin/env node
/**
 * Splits a collect-review-scope.mjs scope into feature-grouped reviewer shards
 * (`plan`) and verifies the coverage ledger reported back (`check`). Read-only.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const DEFAULT_MAX_FILES = 25;
const DEFAULT_MAX_LINES = 2000;
const STATUSES = new Set(["reviewed", "not-reviewed"]);

const SMALL_CHANGE_LIMITS = { maxFiles: 3, maxLines: 100 };
const CHANGE_MODES = new Set(["changed", "session", "staged", "branch"]);
const DEFAULT_GENERATED_LOCALE_PATTERNS = [/(^|\/)(?:locales|translations)\/[^/]+\.json$/];

const NEVER_SMALL = [
  /(^|\/)(package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|pnpm-workspace\.yaml|app\.json|app\.config\.[cm]?[jt]s|eas\.json|babel\.config\.[cm]?[jt]s|metro\.config\.[cm]?[jt]s|tsconfig[^/]*\.json|Podfile)$/,
  /^(?:patches|plugins)\//,
  /^(?:apps|packages)\/[^/]+\/(?:ios|android)\//,
  /^(?:ios|android)\//,
  /\.(?:swift|m|mm|h|kt|kts|java|gradle|podspec)$/,
];

function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    return { help: true };
  }
  if (command !== "plan" && command !== "check") {
    throw new Error(`Unknown command: ${command}`);
  }

  const limits = { maxFiles: DEFAULT_MAX_FILES, maxLines: DEFAULT_MAX_LINES };
  let limitsGiven = false;
  const positional = [];
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (arg === "--max-files" || arg === "--max-lines") {
      const value = Number(rest[index + 1]);
      index += 1;
      if (!Number.isInteger(value) || value < 1) {
        throw new Error(`${arg} requires a positive integer.`);
      }
      limits[arg === "--max-files" ? "maxFiles" : "maxLines"] = value;
      limitsGiven = true;
      continue;
    }
    positional.push(arg);
  }

  if (command === "plan" && positional.length !== 1) {
    throw new Error("plan requires <scope.json>.");
  }
  if (command === "check" && positional.length !== 2) {
    throw new Error("check requires <scope.json> <ledger.json>.");
  }
  if (command === "check" && limitsGiven) {
    throw new Error("--max-files and --max-lines are only valid with plan.");
  }
  return {
    command,
    scopePath: positional[0],
    ledgerPath: positional[1],
    ...limits,
    help: false,
  };
}

function readJson(filePath, label) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read ${label} ${filePath}: ${error.message}`);
  }
}

function loadGeneratedLocalePatterns(scope) {
  if (scope?.root) {
    const cfgPath = path.join(scope.root, ".agents", "rn-skills.json");
    if (existsSync(cfgPath)) {
      try {
        const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
        if (Array.isArray(cfg?.review?.generatedLocalePatterns) && cfg.review.generatedLocalePatterns.length > 0) {
          return cfg.review.generatedLocalePatterns.map((p) => new RegExp(p));
        }
      } catch {
        // fallback to defaults
      }
    }
  }
  return DEFAULT_GENERATED_LOCALE_PATTERNS;
}

function fileWeight(file) {
  const lines = (file.hunks ?? []).reduce((sum, hunk) => sum + hunk.oldLines + hunk.newLines, 0);
  return Math.max(1, lines);
}

// Keep a feature's screens, hooks, and services in the same shard for both
// monorepo (`packages/<pkg>/src/...`, `apps/<app>`) and single-app (`src/...`, `app/...`) layouts.
function groupKey(filePath) {
  const parts = filePath.split("/");
  if (parts[0] === "packages" && parts.length > 2) {
    if (parts[2] === "src" && parts.length > 5) {
      return `${parts[3]}/${parts[4]}`;
    }
    if (parts[2] === "assets" && (parts[3] === "translation" || parts[3] === "locales")) {
      return "translation";
    }
    return `${parts[0]}/${parts[1]}`;
  }
  if (["apps", "plugins", "modules"].includes(parts[0]) && parts.length > 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  if (parts[0] === "src" && parts.length > 3 && ["features", "modules", "screens", "shared"].includes(parts[1])) {
    return `${parts[1]}/${parts[2]}`;
  }
  if ((parts[0] === "src" || parts[0] === "app") && parts.length > 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  if (parts[0] === "scripts" && parts[1] === "tests") {
    return "scripts/tests";
  }
  if (["scripts", "patches", "ios", "android", "components", "features", "screens"].includes(parts[0]) && parts.length > 1) {
    return parts[0];
  }
  return "root";
}

function planShards(scope, { maxFiles, maxLines }) {
  const groups = new Map();
  for (const file of scope.files) {
    const key = groupKey(file.path);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ path: file.path, lines: fileWeight(file) });
  }

  const chunks = [];
  for (const key of [...groups.keys()].sort()) {
    let chunk = { groups: [key], files: [], lines: 0 };
    const entries = groups.get(key).sort((left, right) => left.path.localeCompare(right.path));
    for (const entry of entries) {
      const full = chunk.files.length >= maxFiles || chunk.lines + entry.lines > maxLines;
      if (chunk.files.length > 0 && full) {
        chunks.push(chunk);
        chunk = { groups: [key], files: [], lines: 0 };
      }
      chunk.files.push(entry);
      chunk.lines += entry.lines;
    }
    chunks.push(chunk);
  }

  const shards = [];
  for (const chunk of chunks) {
    const last = shards.at(-1);
    if (
      last &&
      last.files.length + chunk.files.length <= maxFiles &&
      last.lines + chunk.lines <= maxLines
    ) {
      last.files.push(...chunk.files);
      last.lines += chunk.lines;
      if (!last.groups.includes(chunk.groups[0])) {
        last.groups.push(chunk.groups[0]);
      }
      continue;
    }
    shards.push({
      groups: [...chunk.groups],
      files: [...chunk.files],
      lines: chunk.lines,
    });
  }
  return shards.map((shard, index) => ({ id: `S${index + 1}`, ...shard }));
}

function smallChangeGate(scope) {
  const generatedLocalePatterns = loadGeneratedLocalePatterns(scope);
  const counted = scope.files.filter(
    (file) => !generatedLocalePatterns.some((pattern) => pattern.test(file.path)),
  );
  const lines = counted.reduce((sum, file) => sum + fileWeight(file), 0);
  const reasons = [];
  if (!CHANGE_MODES.has(scope.mode)) {
    reasons.push(`not a change review (mode ${scope.mode})`);
  }
  if (counted.length > SMALL_CHANGE_LIMITS.maxFiles) {
    reasons.push(`${counted.length} files > ${SMALL_CHANGE_LIMITS.maxFiles}`);
  }
  if (lines > SMALL_CHANGE_LIMITS.maxLines) {
    reasons.push(`${lines} changed lines > ${SMALL_CHANGE_LIMITS.maxLines}`);
  }
  for (const file of counted) {
    if (NEVER_SMALL.some((pattern) => pattern.test(file.path))) {
      reasons.push(`dependency/config/native/patch file: ${file.path}`);
    }
  }
  return {
    eligible: reasons.length === 0,
    files: counted.length,
    lines,
    limits: SMALL_CHANGE_LIMITS,
    reasons,
  };
}

function checkLedger(scope, ledger) {
  const entries = Array.isArray(ledger) ? ledger : ledger?.files;
  if (!Array.isArray(entries)) {
    throw new Error("The ledger must be an array or an object with a files array.");
  }

  const scopePaths = new Set(scope.files.map((file) => file.path));
  const byPath = new Map();
  const unknown = [];
  const invalid = [];
  for (const entry of entries) {
    const valid =
      typeof entry?.path === "string" &&
      STATUSES.has(entry.status) &&
      (entry.status === "reviewed" ||
        (typeof entry.reason === "string" && entry.reason.trim() !== ""));
    if (!valid) {
      invalid.push(entry);
      continue;
    }
    if (!scopePaths.has(entry.path)) {
      unknown.push(entry.path);
      continue;
    }
    if (byPath.get(entry.path)?.status !== "reviewed") {
      byPath.set(entry.path, entry);
    }
  }

  const missing = [...scopePaths].filter((filePath) => !byPath.has(filePath));
  const notReviewed = [...byPath.values()]
    .filter((entry) => entry.status === "not-reviewed")
    .map((entry) => ({ path: entry.path, reason: entry.reason }));
  return {
    total: scopePaths.size,
    reviewed: byPath.size - notReviewed.length,
    notReviewed,
    missing,
    unknown,
    invalid,
    complete: missing.length === 0 && unknown.length === 0 && invalid.length === 0,
  };
}

function printHelp() {
  process.stdout.write(
    [
      "Usage:",
      "  review-ledger.mjs plan <scope.json> [--max-files N] [--max-lines N]",
      "  review-ledger.mjs check <scope.json> <ledger.json>",
      `plan groups files by feature directory into shards (defaults: ${DEFAULT_MAX_FILES} files, ${DEFAULT_MAX_LINES} lines)`,
      `and reports smallChange (change review, <= ${SMALL_CHANGE_LIMITS.maxFiles} files, <= ${SMALL_CHANGE_LIMITS.maxLines} lines, no config/native/patch).`,
      'check reads {"files":[{"path","status":"reviewed"|"not-reviewed","reason"}]} and exits 1 on gaps.',
      "",
    ].join("\n"),
  );
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    process.exit(0);
  }

  const scope = readJson(options.scopePath, "scope");
  if (!Array.isArray(scope?.files)) {
    throw new Error("The scope JSON has no files array. Pass collect-review-scope.mjs output.");
  }

  if (options.command === "plan") {
    const shards = planShards(scope, options);
    process.stdout.write(
      `${JSON.stringify(
        {
          mode: scope.mode,
          ...(scope.base ? { base: scope.base, head: scope.head } : {}),
          limits: { maxFiles: options.maxFiles, maxLines: options.maxLines },
          totalFiles: scope.files.length,
          totalLines: shards.reduce((sum, shard) => sum + shard.lines, 0),
          sharded: shards.length > 1,
          smallChange: smallChangeGate(scope),
          shards,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    const result = checkLedger(scope, readJson(options.ledgerPath, "ledger"));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.stderr.write(
      `review-ledger: ${result.reviewed} reviewed, ${result.notReviewed.length} not reviewed, ` +
        `${result.missing.length} missing of ${result.total}\n`,
    );
    if (!result.complete) {
      process.exitCode = 1;
    }
  }
} catch (error) {
  process.stderr.write(`review-ledger: ${error.message}\n`);
  process.exitCode = 1;
}
