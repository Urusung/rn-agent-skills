import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { collectScores, scoreSource } from "./score-state-signals.mjs";

const scorer = fileURLToPath(new URL("./score-state-signals.mjs", import.meta.url));

function workspace(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "rn-state-signals-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (relative, text) => {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  const run = (...args) => spawnSync(process.execPath, [scorer, ...args], { encoding: "utf8" });
  return { root, write, run };
}

const FLOW = [
  "let pendingRequest = null;",
  "export function Flow() {",
  "  const [isLoading, setIsLoading] = useState(false);",
  "  const busyRef = useRef(false);",
  "  const requestIdRef = useRef(0);",
  "  const run = async () => {",
  "    busyRef.current = true;",
  "    setIsLoading(true);",
  "    try { await save(); } finally { busyRef.current = false; setIsLoading(false); }",
  "    setTimeout(() => undefined, 10);",
  "  };",
  "}",
].join("\n");

test("scoreSource counts state signals and applies their weights", () => {
  const { score, counts } = scoreSource(FLOW);
  assert.equal(counts.moduleLet, 1);
  assert.equal(counts.useState, 1);
  assert.equal(counts.booleanState, 1);
  assert.equal(counts.refFlag, 1);
  assert.equal(counts.refFlagWrite, 2);
  assert.equal(counts.identityRef, 1);
  assert.equal(counts.booleanSetter, 2);
  assert.equal(counts.timer, 1);
  assert.equal(counts.finallyBlock, 1);
  assert.equal(score, 16);
  assert.equal(scoreSource('const [phase, setPhase] = useState<"idle" | "busy">("idle");').counts.unionState, 1);
});

test("collectScores auto-detects monorepo and single-app roots and skips tests and generated dirs", (t) => {
  const w = workspace(t);
  w.write("packages/shared/src/features/a/Flow.tsx", FLOW);
  w.write("src/screens/Plain.ts", "export const value = 1;\n");
  w.write("src/screens/Flow.test.tsx", FLOW);
  w.write("src/types.d.ts", FLOW);
  w.write("apps/consumer/ios/Generated.ts", FLOW);
  w.write("apps/consumer/index.tsx", "const [open, setOpen] = useState(false);\n");
  w.write("scripts/outside.ts", FLOW);

  const rows = collectScores(w.root);
  assert.deepEqual(
    rows.map((row) => row.path),
    [
      "packages/shared/src/features/a/Flow.tsx",
      "apps/consumer/index.tsx",
      "src/screens/Plain.ts",
    ],
  );
  assert.deepEqual(rows.map((row) => row.score), [16, 3, 0]);
});

test("CLI filters by --min, respects --roots, and outputs TSV or JSON", (t) => {
  const w = workspace(t);
  w.write("src/Flow.tsx", FLOW);
  w.write("src/plain.ts", "export const value = 1;\n");
  const out = path.join(w.root, "scores.tsv");

  const tsv = w.run("--root", w.root, "--roots", "src", "--min", "1", "--out", out);
  assert.equal(tsv.status, 0, tsv.stderr);
  const lines = readFileSync(out, "utf8").trim().split("\n");
  assert.match(lines[0], /^score\tlines\tpath\tuseState\t/);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^16\t12\tsrc\/Flow\.tsx\t/);

  const json = w.run("--root", w.root, "--json");
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(
    JSON.parse(json.stdout).map((row) => row.path),
    ["src/Flow.tsx", "src/plain.ts"],
  );

  assert.equal(w.run("--bogus").status, 2);
  assert.equal(w.run("--min", "many").status, 2);
});
