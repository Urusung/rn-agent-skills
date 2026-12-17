#!/usr/bin/env node
// Audits repository test files to support deliberate test-suite subtraction and maintenance:
// classifies tests by execution style (pure behavioral import, runtime/UI harness,
// static source-text assertion, mixed, tooling) and ranks largest files.
// Read-only. Zero external dependencies.
//
// Usage:
//   node audit-test-suite.mjs [--root <dir>] [--top <n>] [--json]

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_TOP = 15;
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".expo", "ios", "android", "coverage"]);
const TEST_FILE_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

export function parseAuditArgs(argv) {
  const options = { root: process.cwd(), top: DEFAULT_TOP, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--root" || arg === "--top") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`${arg} requires a value.`);
      if (arg === "--root") options.root = path.resolve(value);
      else {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1) throw new Error("--top must be a positive integer.");
        options.top = n;
      }
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function collectTestFiles(dir, root, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTestFiles(full, root, out);
    else if (entry.isFile() && TEST_FILE_RE.test(entry.name)) {
      out.push(path.relative(root, full).split(path.sep).join("/"));
    }
  }
  return out;
}

export function classifyTestSource(source) {
  const usesFsRead = /\b(?:readFileSync|readFile)\s*\(/.test(source);
  const importsProduct =
    /from\s+["'][^"']*(?:\/(?:src|apps|packages)\/|@(?:app|shared|features|repo)\/)/.test(source) ||
    /require\s*\(\s*["'][^"']*(?:\/(?:src|apps|packages)\/|@(?:app|shared|features|repo)\/)/.test(source);
  const usesHarness = /\b(?:render\s*\(|renderHook\s*\(|loadRuntimeModule|loadUiComponent|createHookHarness|ts\.transpileModule)\b/.test(source);
  const importsTooling = /from\s+["']\.\.\/(?!\.\.\/)/.test(source);
  const testCount = (source.match(/\b(?:test|it)\s*\(/g) ?? []).length;

  let kind;
  if (importsTooling && !importsProduct && !usesHarness) kind = "tooling-or-other";
  else if (usesFsRead && !importsProduct && !usesHarness) kind = "static-text-only";
  else if (usesFsRead && !importsProduct && usesHarness) kind = "runtime-harness";
  else if (usesFsRead && importsProduct) kind = "mixed-import-and-fs";
  else if (importsProduct || usesHarness) kind = "behavioral";
  else kind = "tooling-or-other";

  return { kind, usesFsRead, importsProduct, usesHarness, testCount };
}

export function auditTestSuite(root, { top = DEFAULT_TOP } = {}) {
  const relFiles = collectTestFiles(root, root).sort();
  const entries = relFiles.map((rel) => {
    const abs = path.join(root, rel);
    const source = readFileSync(abs, "utf8");
    const lines = source.split("\n").length;
    const bytes = statSync(abs).size;
    return { path: rel, lines, bytes, ...classifyTestSource(source) };
  });

  const byKind = {};
  for (const e of entries) {
    byKind[e.kind] ??= { files: 0, lines: 0, testCases: 0 };
    byKind[e.kind].files += 1;
    byKind[e.kind].lines += e.lines;
    byKind[e.kind].testCases += e.testCount;
  }

  const totalLines = entries.reduce((sum, e) => sum + e.lines, 0);
  const totalTestCases = entries.reduce((sum, e) => sum + e.testCount, 0);
  const largest = [...entries].sort((a, b) => b.lines - a.lines).slice(0, top);
  const largestStaticText = entries
    .filter((e) => e.kind === "static-text-only")
    .sort((a, b) => b.lines - a.lines)
    .slice(0, top);

  return {
    totalFiles: entries.length,
    totalLines,
    totalTestCases,
    byKind,
    largest: largest.map(({ path: p, lines, kind, testCount }) => ({ path: p, lines, kind, testCount })),
    largestStaticText: largestStaticText.map(({ path: p, lines, testCount }) => ({ path: p, lines, testCount })),
  };
}

function formatReport(report) {
  const lines = [
    `Test Suite Audit: ${report.totalFiles} files, ${report.totalLines.toLocaleString()} lines, ~${report.totalTestCases.toLocaleString()} test/it calls`,
    "",
    "By execution style:",
    ...Object.entries(report.byKind)
      .sort((a, b) => b[1].lines - a[1].lines)
      .map(([kind, s]) => `  - ${kind}: ${s.files} files, ${s.lines.toLocaleString()} lines, ~${s.testCases} tests`),
  ];
  if (report.largest.length) {
    lines.push(
      "",
      `Top ${report.largest.length} largest test files:`,
      ...report.largest.map((e) => `  - ${String(e.lines).padStart(5)} lines [${e.kind}] ${e.path}`),
    );
  }
  if (report.largestStaticText.length) {
    lines.push(
      "",
      `Top ${report.largestStaticText.length} pure static source-text tests (subtraction/upgrade candidates):`,
      ...report.largestStaticText.map((e) => `  - ${String(e.lines).padStart(5)} lines (${e.testCount} tests) ${e.path}`),
    );
  }
  return lines.join("\n");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    const options = parseAuditArgs(process.argv.slice(2));
    if (options.help) {
      console.log("Usage: node audit-test-suite.mjs [--root <dir>] [--top <n>] [--json]");
      process.exit(0);
    }
    const report = auditTestSuite(options.root, options);
    console.log(options.json ? JSON.stringify(report, null, 2) : formatReport(report));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
