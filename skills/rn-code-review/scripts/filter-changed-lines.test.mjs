import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const filter = fileURLToPath(new URL("./filter-changed-lines.mjs", import.meta.url));

const scope = {
  root: "/repo",
  files: [
    {
      path: "packages/shared/src/A.tsx",
      materializedPath: "/scratch/files/packages/shared/src/A.tsx",
      hunks: [{ oldStart: 10, oldLines: 0, newStart: 11, newLines: 2 }],
    },
    {
      path: "packages/shared/src/B.ts",
      hunks: [{ oldStart: 5, oldLines: 3, newStart: 4, newLines: 0 }],
    },
  ],
};

function runFilter(t, input, ...args) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "rn-review-filter-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const scopePath = path.join(directory, "scope.json");
  writeFileSync(scopePath, JSON.stringify(scope));
  return spawnSync(process.execPath, [filter, scopePath, ...args], {
    input,
    encoding: "utf8",
  });
}

test("keeps hits inside changed hunks and drops the rest", (t) => {
  const result = runFilter(
    t,
    [
      "packages/shared/src/A.tsx:11:const a = 1;",
      "packages/shared/src/A.tsx:12:const b = 2;",
      "packages/shared/src/A.tsx:30:const c = 3;",
      "packages/shared/src/B.ts:4:return x;",
      "packages/shared/src/B.ts:9:return y;",
    ].join("\n"),
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split("\n"), [
    "packages/shared/src/A.tsx:11:const a = 1;",
    "packages/shared/src/A.tsx:12:const b = 2;",
    "packages/shared/src/B.ts:4:return x;",
  ]);
  assert.match(result.stderr, /kept 3 of 5 hits/);
});

test("context widens the window and materialized or absolute paths match", (t) => {
  const result = runFilter(
    t,
    [
      "/scratch/files/packages/shared/src/A.tsx:14:near",
      "/repo/packages/shared/src/A.tsx:16:far",
      "/repo/packages/shared/src/B.ts-2-before the deletion",
    ].join("\n"),
    "--context",
    "2",
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split("\n"), [
    "/scratch/files/packages/shared/src/A.tsx:14:near",
    "/repo/packages/shared/src/B.ts-2-before the deletion",
  ]);
});

test("warns when no input line names a scope file", (t) => {
  const result = runFilter(t, "other/file.ts:1:x\n");
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /no input line named a scope file/);
});

test("rejects a missing scope argument and a bad context", () => {
  for (const [args, message] of [
    [[], /scope JSON file/],
    [["scope.json", "--context", "-1"], /non-negative integer/],
  ]) {
    const result = spawnSync(process.execPath, [filter, ...args], {
      input: "",
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
});
