import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ledgerScript = fileURLToPath(new URL("./review-ledger.mjs", import.meta.url));

function workspace(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "rn-review-ledger-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const writeJson = (name, value) => {
    const filePath = path.join(directory, name);
    writeFileSync(filePath, JSON.stringify(value));
    return filePath;
  };
  const run = (...args) => spawnSync(process.execPath, [ledgerScript, ...args], { encoding: "utf8" });
  return { directory, writeJson, run };
}

const changed = (filePath, lines) => ({
  path: filePath,
  hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: lines }],
});

test("plan keeps a small scope in one shard for both monorepo and single-app layouts", (t) => {
  const w = workspace(t);
  const scope = w.writeJson("scope.json", {
    mode: "changed",
    files: [
      changed("src/features/checkout/CartScreen.tsx", 10),
      changed("package.json", 2),
    ],
  });
  const result = w.run("plan", scope);
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.sharded, false);
  assert.equal(plan.totalFiles, 2);
  assert.equal(plan.totalLines, 12);
  assert.deepEqual(plan.shards.map((shard) => shard.groups), [["features/checkout", "root"]]);
});

test("plan reports smallChange eligibility accurately", (t) => {
  const w = workspace(t);
  const smallChange = (scope) => {
    const result = w.run("plan", w.writeJson("scope.json", scope));
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout).smallChange;
  };

  const copyEdit = smallChange({
    mode: "session",
    files: [
      changed("src/features/feed/FeedScreen.tsx", 10),
      changed("src/i18n/source.json", 2),
      ...["en", "ko", "ja"].map((locale) => changed(`src/i18n/locales/${locale}.json`, 2)),
    ],
  });
  assert.deepEqual(copyEdit, {
    eligible: true,
    files: 2,
    lines: 12,
    limits: { maxFiles: 3, maxLines: 100 },
    reasons: [],
  });

  const wide = smallChange({
    mode: "changed",
    files: ["A", "B", "C", "D"].map((name) => changed(`src/features/feed/${name}.tsx`, 30)),
  });
  assert.equal(wide.eligible, false);
  assert.deepEqual(wide.reasons, ["4 files > 3", "120 changed lines > 100"]);

  const native = smallChange({
    mode: "staged",
    files: [changed("package.json", 2), changed("ios/Podfile.lock", 1)],
  });
  assert.equal(native.eligible, false);
  assert.deepEqual(native.reasons, [
    "dependency/config/native/patch file: package.json",
    "dependency/config/native/patch file: ios/Podfile.lock",
  ]);

  const full = smallChange({
    mode: "all",
    files: [changed("src/features/feed/A.tsx", 5)],
  });
  assert.equal(full.eligible, false);
  assert.deepEqual(full.reasons, ["not a change review (mode all)"]);
});

test("plan groups by feature, splits oversized groups and isolates heavy files", (t) => {
  const w = workspace(t);
  const files = [
    ...["A", "B", "C"].map((name) => changed(`packages/shared/src/features/live/screens/${name}.tsx`, 10)),
    changed("packages/shared/src/features/chat/screens/Chat.tsx", 10),
    changed("pnpm-lock.yaml", 500),
    changed("packages/shared/src/shared/theme/colors.ts", 10),
  ];
  const scope = w.writeJson("scope.json", {
    mode: "branch",
    base: "origin/main",
    head: "HEAD",
    files,
  });
  const result = w.run("plan", scope, "--max-files", "2", "--max-lines", "100");
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.sharded, true);
  assert.deepEqual(
    plan.shards.map((shard) => [
      shard.id,
      shard.groups,
      shard.files.map((file) => path.posix.basename(file.path)),
    ]),
    [
      ["S1", ["features/chat"], ["Chat.tsx"]],
      ["S2", ["features/live"], ["A.tsx", "B.tsx"]],
      ["S3", ["features/live"], ["C.tsx"]],
      ["S4", ["root"], ["pnpm-lock.yaml"]],
      ["S5", ["shared/theme"], ["colors.ts"]],
    ],
  );
});

test("check passes a complete ledger and fails on missing, unknown, or reasonless entries", (t) => {
  const w = workspace(t);
  const scope = w.writeJson("scope.json", {
    files: [changed("a.ts", 1), changed("b.ts", 1), changed("c.ts", 1)],
  });
  const good = w.writeJson("good.json", {
    files: [
      { path: "a.ts", status: "reviewed" },
      { path: "b.ts", status: "not-reviewed", reason: "binary asset" },
      { path: "c.ts", status: "not-reviewed", reason: "context limit" },
      { path: "c.ts", status: "reviewed" },
    ],
  });
  const passRes = w.run("check", scope, good);
  assert.equal(passRes.status, 0, passRes.stderr);
  const report = JSON.parse(passRes.stdout);
  assert.equal(report.complete, true);
  assert.equal(report.reviewed, 2);

  const bad = w.writeJson("bad.json", [
    { path: "a.ts", status: "not-reviewed" },
    { path: "typo.ts", status: "reviewed" },
  ]);
  const failRes = w.run("check", scope, bad);
  assert.equal(failRes.status, 1);
  const badReport = JSON.parse(failRes.stdout);
  assert.equal(badReport.complete, false);
  assert.deepEqual(badReport.unknown, ["typo.ts"]);
  assert.equal(badReport.invalid.length, 1);
});
