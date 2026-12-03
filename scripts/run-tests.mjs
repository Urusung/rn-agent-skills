#!/usr/bin/env node
/**
 * Cross-platform, Node 20+ compatible test runner for all *.test.mjs files.
 * Avoids Node 20 vs 22+ differences in `node --test` glob expansion.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SKIP_DIRS = new Set([".git", "node_modules"]);

function collectTestFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTestFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".test.mjs")) {
      out.push(full);
    }
  }
  return out;
}

const root = process.cwd();
const files = collectTestFiles(root).sort();
if (files.length === 0) {
  console.error("No *.test.mjs files found.");
  process.exit(1);
}

const result = spawnSync(process.execPath, ["--test", ...files], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
