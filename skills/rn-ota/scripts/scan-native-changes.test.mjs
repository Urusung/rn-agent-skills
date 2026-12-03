import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const scanner = fileURLToPath(new URL("./scan-native-changes.mjs", import.meta.url));

function gitRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rn-ota-scan-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (rel, content) => {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
  };
  const commit = (msg = "commit") => {
    git("add", "-A");
    git("commit", "--allow-empty", "-qm", msg);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "ota-fixture@example.invalid");
  git("config", "user.name", "OTA Fixture");
  git("config", "commit.gpgsign", "false");
  return { dir, git, write, commit };
}

test("monorepo scan splits JS-only patches (keep) from native patches (restore) and isolates sibling apps", (t) => {
  const repo = gitRepo(t);
  repo.write("package.json", { name: "monorepo" });
  repo.write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  repo.write("apps/alpha/package.json", { name: "alpha", dependencies: { expo: "~54.0.10" } });
  repo.write("apps/alpha/app.json", { expo: { name: "Alpha", version: "1.0.0" } });
  repo.write("apps/alpha/index.ts", "import './App';\n");
  repo.write("apps/beta/package.json", { name: "beta", dependencies: { expo: "~54.0.10" } });
  repo.write("apps/beta/app.json", { expo: { name: "Beta", version: "1.0.0" } });
  const base = repo.commit("base");

  // Changes after store build
  repo.write("apps/alpha/app.json", { expo: { name: "Alpha", version: "1.0.1" } });
  repo.write("apps/alpha/index.ts", "// comment\nimport './App';\n");
  repo.write("apps/beta/app.json", { expo: { name: "Beta", version: "2.0.0" } });
  repo.write(
    "patches/pure-js-pkg+1.0.0.patch",
    "diff --git a/node_modules/pure-js-pkg/index.js b/node_modules/pure-js-pkg/index.js\n--- a/node_modules/pure-js-pkg/index.js\n+++ b/node_modules/pure-js-pkg/index.js\n@@ -1 +1 @@\n-a\n+b\n",
  );
  repo.write(
    "patches/expo-image+3.0.0.patch",
    "diff --git a/node_modules/expo-image/ios/ImageView.swift b/node_modules/expo-image/ios/ImageView.swift\n--- a/node_modules/expo-image/ios/ImageView.swift\n+++ b/node_modules/expo-image/ios/ImageView.swift\n@@ -1 +1 @@\n-a\n+b\n",
  );
  const head = repo.commit("updates");

  const listFile = path.join(repo.dir, "restore.txt");
  const res = spawnSync(
    process.execPath,
    [scanner, "--root", repo.dir, "--app", "alpha", "--base", base, "--head", head, "--write-restore-list", listFile, "--json"],
    { encoding: "utf8" },
  );
  assert.equal(res.status, 0, res.stderr);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.lockChanged, false);
  assert.deepEqual(parsed.restoreList, ["apps/alpha/app.json", "patches/expo-image+3.0.0.patch"]);
  assert.ok(parsed.kept.some((k) => k.includes("patches/pure-js-pkg+1.0.0.patch")));
  assert.ok(parsed.kept.some((k) => k.includes("apps/beta/app.json")));
  assert.ok(parsed.review.some((r) => r.includes("apps/alpha/index.ts")));
  assert.equal(fs.readFileSync(listFile, "utf8").trim(), "apps/alpha/app.json\npatches/expo-image+3.0.0.patch");
});

test("single-app scan detects native access diffs, new imports, and added local native modules", (t) => {
  const repo = gitRepo(t);
  repo.write("package.json", { name: "single-app", dependencies: { expo: "~54.0.10", react: "19.1.0" } });
  repo.write("package-lock.json", "{}\n");
  repo.write("src/App.tsx", "import React from 'react';\nexport const App = () => null;\n");
  const base = repo.commit("base");

  repo.write("package-lock.json", "{\"lockfileVersion\":3}\n");
  repo.write(
    "src/App.tsx",
    "import React from 'react';\nimport { z } from 'zod';\nimport { requireNativeModule } from 'expo-modules-core';\nexport const mod = requireNativeModule('Custom');\nexport const schema = z.string();\n",
  );
  repo.write("modules/custom-native/expo-module.config.json", { platforms: ["ios", "android"] });
  repo.write("modules/custom-native/ios/Custom.swift", "class Custom {}\n");
  const head = repo.commit("add native module");

  const res = spawnSync(
    process.execPath,
    [scanner, "--root", repo.dir, "--base", base, "--head", head, "--json"],
    { encoding: "utf8" },
  );
  assert.equal(res.status, 0, res.stderr);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.appDir, ".");
  assert.equal(parsed.lockChanged, true);
  assert.ok(parsed.restoreList.includes("package-lock.json"));
  assert.ok(parsed.restoreList.includes("modules/custom-native"));
  assert.ok(parsed.sections.nativeAccess.some((l) => l.includes("requireNativeModule")));
  assert.ok(parsed.sections.importedPackages.added.includes("zod"));
});

test("refuses mismatched Expo SDK major versions with exit code 3", (t) => {
  const repo = gitRepo(t);
  repo.write("package.json", { name: "demo", dependencies: { expo: "~53.0.20" } });
  const base = repo.commit("sdk53");
  repo.write("package.json", { name: "demo", dependencies: { expo: "~54.0.10" } });
  const head = repo.commit("sdk54");

  const res = spawnSync(process.execPath, [scanner, "--root", repo.dir, "--base", base, "--head", head], {
    encoding: "utf8",
  });
  assert.equal(res.status, 3);
  assert.match(res.stderr, /Expo SDK mismatch: baseline .* SDK 53 .* SDK 54/);
});
