#!/usr/bin/env node
/**
 * Filters "path:line:" search hits (rg -n -H / git grep -n) to only hits
 * falling inside changed hunks recorded by collect-review-scope.mjs. Read-only.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  let scopePath;
  let context = 0;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--context" || arg === "-C") {
      context = Number(argv[index + 1]);
      index += 1;
      if (!Number.isInteger(context) || context < 0) {
        throw new Error("--context requires a non-negative integer.");
      }
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      return { help: true };
    }
    if (scopePath) {
      throw new Error(`Unexpected argument: ${arg}`);
    }
    scopePath = arg;
  }
  if (!scopePath) {
    throw new Error("A scope JSON file from collect-review-scope.mjs is required.");
  }
  return { scopePath, context, help: false };
}

function changedRanges(file, context) {
  return file.hunks.map((hunk) => {
    const end = hunk.newLines === 0 ? hunk.newStart : hunk.newStart + hunk.newLines - 1;
    return [Math.max(1, hunk.newStart - context), end + context];
  });
}

function buildIndex(scope, context) {
  const index = new Map();
  for (const file of scope.files) {
    const ranges = changedRanges(file, context);
    const keys = [file.path, path.join(scope.root, file.path)];
    if (file.materializedPath) {
      keys.push(file.materializedPath);
    }
    for (const key of keys) {
      index.set(key, ranges);
    }
  }
  return [...index.entries()].sort((left, right) => right[0].length - left[0].length);
}

function matchLine(line, entries) {
  for (const [key, ranges] of entries) {
    if (!line.startsWith(key)) continue;
    const match = /^[:-](\d+)[:-]/.exec(line.slice(key.length));
    if (!match) continue;
    const lineNumber = Number(match[1]);
    return {
      matched: true,
      keep: ranges.some(([start, end]) => lineNumber >= start && lineNumber <= end),
    };
  }
  return { matched: false, keep: false };
}

function withRealPath(line) {
  const pattern = /[:-]\d+[:-]/g;
  let match;
  while ((match = pattern.exec(line)) !== null) {
    const candidate = line.slice(0, match.index);
    if (existsSync(candidate)) {
      return realpathSync(candidate) + line.slice(match.index);
    }
  }
  return null;
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(
      [
        "Usage:",
        "  rg -n -H '<pattern>' <files> | filter-changed-lines.mjs <scope.json> [--context N]",
        "Keeps only hits inside the changed hunks recorded in <scope.json>.",
        "Paths may be files[].path, absolute repository paths, or materializedPath.",
        "",
      ].join("\n"),
    );
    process.exit(0);
  }

  const scope = JSON.parse(readFileSync(options.scopePath, "utf8"));
  const entries = buildIndex(scope, options.context);
  const input = readFileSync(0, "utf8");
  const lines = input.split("\n").filter((line) => line.length > 0);

  let matched = 0;
  const kept = [];
  for (const line of lines) {
    let result = matchLine(line, entries);
    if (!result.matched && path.isAbsolute(line)) {
      const resolved = withRealPath(line);
      if (resolved) {
        result = matchLine(resolved, entries);
      }
    }
    if (result.matched) matched += 1;
    if (result.keep) kept.push(line);
  }

  if (kept.length > 0) {
    process.stdout.write(`${kept.join("\n")}\n`);
  }
  process.stderr.write(`filter-changed-lines: kept ${kept.length} of ${matched} hits in scope files\n`);
  if (lines.length > 0 && matched === 0) {
    process.stderr.write(
      "filter-changed-lines: no input line named a scope file. Use rg -n -H and paths from files[].path or materializedPath.\n",
    );
  }
} catch (error) {
  process.stderr.write(`filter-changed-lines: ${error.message}\n`);
  process.exitCode = 1;
}
