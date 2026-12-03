import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { detectRnProject } from "./detect-rn-project.mjs";

const scriptPath = fileURLToPath(new URL("./detect-rn-project.mjs", import.meta.url));

function tempRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rn-setup-detect-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (rel, content) => {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
  };
  return { dir, write };
}

test("detects a single-app Expo CNG project with Expo Router and honest script gaps", (t) => {
  const repo = tempRepo(t);
  repo.write("package.json", {
    name: "my-expo-app",
    scripts: { typecheck: "tsc --noEmit", test: "jest" },
    dependencies: {
      expo: "~54.0.0",
      "expo-router": "~6.0.0",
      "expo-image": "~3.0.0",
      "react-native": "0.81.4",
      react: "19.1.0",
      "react-native-reanimated": "~4.1.0",
      "react-native-worklets": "0.5.0",
      zustand: "^5.0.0",
    },
    devDependencies: { typescript: "5.9.2" },
  });
  repo.write("package-lock.json", "{}");
  repo.write(".gitignore", "node_modules/\n/ios\n/android\n");
  repo.write("app.json", { expo: { name: "MyApp", newArchEnabled: true, experiments: { reactCompiler: true } } });
  repo.write("app/_layout.tsx", "export default function Layout() { return null; }\n");
  repo.write("components/Button.tsx", "export const Button = () => null;\n");

  const report = detectRnProject(repo.dir);
  assert.equal(report.detected.packageManager, "npm");
  assert.equal(report.detected.layout, "single-app");
  assert.equal(report.detected.framework, "expo-cng");
  assert.equal(report.detected.newArchitecture, true);
  assert.equal(report.detected.reactCompiler, true);
  assert.equal(report.suggestedConfig.reactCompiler, true);
  assert.deepEqual(report.detected.managedNativeDirs, ["ios", "android"]);
  assert.deepEqual(report.detected.stack.navigation, ["expo-router"]);
  assert.deepEqual(report.detected.stack.images, ["expo-image"]);
  assert.equal(report.detected.scripts.typecheck, "npm run typecheck");
  assert.equal(report.detected.scripts.test, "npm run test");
  assert.equal(report.detected.scripts.lint, null);
  assert.ok(report.gaps.some((g) => g.includes("lint")));
});

test("detects a bare React Native project and keeps native folders reviewable", (t) => {
  const repo = tempRepo(t);
  repo.write("package.json", {
    name: "bare-mobile",
    scripts: { lint: "eslint .", test: "jest" },
    dependencies: {
      "react-native": "0.79.2",
      react: "19.0.0",
      "@react-navigation/native-stack": "^7.0.0",
      "@shopify/flash-list": "^2.0.0",
    },
  });
  repo.write("yarn.lock", "");
  repo.write("ios/Podfile", "");
  repo.write("android/gradle.properties", "newArchEnabled=true\n");
  repo.write("src/App.tsx", "export default function App() { return null; }\n");

  const report = detectRnProject(repo.dir);
  assert.equal(report.detected.packageManager, "yarn");
  assert.equal(report.detected.layout, "single-app");
  assert.equal(report.detected.framework, "bare-rn");
  assert.equal(report.detected.newArchitecture, true);
  assert.equal(report.detected.reactCompiler, false);
  assert.deepEqual(report.detected.managedNativeDirs, []);
  assert.ok(report.detected.sourceRoots.includes("ios"));
  assert.ok(report.detected.sourceRoots.includes("android"));
  assert.equal(report.detected.scripts.lint, "yarn lint");
});

test("detects a multi-app pnpm Expo monorepo with patches and per-app typecheck scripts", (t) => {
  const repo = tempRepo(t);
  repo.write("package.json", {
    name: "mobile-monorepo",
    packageManager: "pnpm@10.0.0",
    scripts: {
      typecheck: "tsc --noEmit",
      "typecheck:alpha": "tsc -p apps/alpha/tsconfig.json --noEmit",
      "typecheck:beta": "tsc -p apps/beta/tsconfig.json --noEmit",
      boundaries: "depcruise",
      "ui:check": "node scripts/ui-check.mjs",
    },
    devDependencies: { typescript: "5.9.0", "eas-cli": "16.0.0" },
  });
  repo.write("pnpm-workspace.yaml", "packages:\n  - apps/*\n  - packages/*\n");
  repo.write(".gitignore", "**/ios/\n**/android/\n");
  repo.write("apps/alpha/ios/Generated.swift", "// prebuild output\n");
  repo.write("AGENTS.md", "# Rules\n");
  repo.write("DESIGN.md", "# Design\n");
  repo.write("eas.json", "{}");
  repo.write("patches/expo-image+3.0.0.patch", "diff --git a/x b/x\n");
  repo.write("apps/alpha/package.json", {
    name: "alpha",
    dependencies: { expo: "54.0.0", "react-native": "0.81.0", react: "19.1.0" },
  });
  repo.write("apps/alpha/app.json", { expo: { name: "Alpha" } });
  repo.write("apps/beta/package.json", {
    name: "beta",
    dependencies: { expo: "54.0.0", "react-native": "0.81.0", react: "19.1.0" },
  });
  repo.write("packages/shared/package.json", {
    name: "@repo/shared",
    dependencies: { "@tanstack/react-query": "^5.0.0", "react-native-keyboard-controller": "^1.16.0" },
  });
  repo.write("packages/shared/src/theme/animation.ts", "export const duration = {};\n");

  const report = detectRnProject(repo.dir);
  assert.equal(report.detected.packageManager, "pnpm");
  assert.equal(report.detected.layout, "monorepo");
  assert.equal(report.detected.framework, "expo-cng");
  assert.deepEqual(
    report.detected.apps.map((a) => [a.name, a.typecheck]),
    [
      ["alpha", "pnpm run typecheck:alpha"],
      ["beta", "pnpm run typecheck:beta"],
    ],
  );
  assert.deepEqual(report.detected.sharedPackages, ["packages/shared"]);
  assert.deepEqual(report.detected.managedNativeDirs, ["apps/*/ios", "apps/*/android"]);
  assert.equal(report.detected.patches.count, 1);
  assert.equal(report.detected.scripts.boundaries, "pnpm run boundaries");
  assert.equal(report.detected.scripts.uiCheck, "pnpm run ui:check");
  assert.equal(report.suggestedConfig.designSystem.motionTokensPath, "packages/shared/src/theme/animation.ts");
  assert.equal(report.detected.stack.eas, true);
});

test("CLI --write creates .agents/rn-skills.json and refuses overwrite without --force", (t) => {
  const repo = tempRepo(t);
  repo.write("package.json", { name: "demo", dependencies: { "react-native": "0.81.0", react: "19.1.0" } });

  const first = spawnSync(process.execPath, [scriptPath, "--root", repo.dir, "--write", "--config-only"], {
    encoding: "utf8",
  });
  assert.equal(first.status, 0, first.stderr);
  const configPath = path.join(repo.dir, ".agents", "rn-skills.json");
  assert.equal(fs.existsSync(configPath), true);
  assert.equal(JSON.parse(fs.readFileSync(configPath, "utf8")).schemaVersion, 1);

  const second = spawnSync(process.execPath, [scriptPath, "--root", repo.dir, "--write"], {
    encoding: "utf8",
  });
  assert.equal(second.status, 1);
  assert.match(second.stderr, /already exists/);

  const third = spawnSync(process.execPath, [scriptPath, "--root", repo.dir, "--write", "--force"], {
    encoding: "utf8",
  });
  assert.equal(third.status, 0, third.stderr);
});
