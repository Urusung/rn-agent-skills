import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyPackage,
  compareSemver,
  extractPatchedFiles,
  formatMarkdownReport,
  getBumpType,
  parseBunOutdatedText,
  parseExpoInstallCheckOutput,
  parsePatchFilename,
  parseYarnOutdatedJson,
} from "./audit-dependencies.mjs";

test("parsePatchFilename handles scoped, unscoped, and prerelease suffixes", () => {
  assert.deepEqual(parsePatchFilename("expo-image+3.0.1.patch"), {
    packageName: "expo-image",
    version: "3.0.1",
  });
  assert.deepEqual(parsePatchFilename("@shopify+flash-list+2.3.2.patch"), {
    packageName: "@shopify/flash-list",
    version: "2.3.2",
  });
  assert.deepEqual(parsePatchFilename("react-native-maps+1.2.0-rc.1.patch"), {
    packageName: "react-native-maps",
    version: "1.2.0-rc.1",
  });
  assert.equal(parsePatchFilename("README.md"), null);
});

test("extractPatchedFiles returns sorted unique package-relative paths", () => {
  const patch = [
    "diff --git a/node_modules/expo-image/ios/ImageView.swift b/node_modules/expo-image/ios/ImageView.swift",
    "--- a/node_modules/expo-image/ios/ImageView.swift",
    "+++ b/node_modules/expo-image/ios/ImageView.swift",
    "diff --git a/node_modules/expo-image/android/A.kt b/node_modules/expo-image/android/A.kt",
    "diff --git a/node_modules/other-pkg/foo.js b/node_modules/other-pkg/foo.js",
  ].join("\n");
  assert.deepEqual(extractPatchedFiles(patch, "expo-image"), ["android/A.kt", "ios/ImageView.swift"]);
});

test("parseExpoInstallCheckOutput extracts expected versions and skipped packages", () => {
  const sample = `
Skipped checking dependencies: @shopify/flash-list, react-native-reanimated, and react-native-worklets. These dependencies are listed in expo.install.exclude in package.json.
The following packages should be updated for best compatibility with the installed expo version:
  expo@54.0.10 - expected version: ~54.0.14
  react-native-screens@4.16.0 - expected version: ~4.16.1
`;
  const parsed = parseExpoInstallCheckOutput(sample);
  assert.deepEqual(parsed.skipped, ["@shopify/flash-list", "react-native-reanimated", "react-native-worklets"]);
  assert.deepEqual(parsed.expected, {
    expo: { found: "54.0.10", expected: "~54.0.14" },
    "react-native-screens": { found: "4.16.0", expected: "~4.16.1" },
  });
});

test("compareSemver and getBumpType handle major, minor, patch, and prerelease", () => {
  assert.equal(compareSemver("54.0.10", "54.0.14"), -1);
  assert.equal(compareSemver("19.1.0", "19.1.0"), 0);
  assert.equal(compareSemver("0.7.4", "1.2.0"), -1);
  assert.equal(getBumpType("0.7.4", "1.2.0"), "major");
  assert.equal(getBumpType("54.0.10", "54.0.14"), "patch");
  assert.equal(getBumpType("4.1.0", "4.2.0"), "minor");
});

test("classifyPackage places Expo SDK, pure JS, high-risk native, major, and blocked packages accurately", () => {
  const context = {
    expoExpectedMap: {
      expo: { found: "54.0.10", expected: "~54.0.14" },
      "react-native-screens": { found: "4.16.0", expected: "~4.16.1" },
    },
    bundledNativeModules: {
      react: "19.1.0",
      "@shopify/flash-list": "2.0.2",
      "react-native-safe-area-context": "~5.6.1",
      "react-native-reanimated": "4.1.0",
      "@react-native-async-storage/async-storage": "2.2.0",
    },
    expoDeps: {
      "babel-preset-expo": "~54.0.14",
      "expo-modules-core": "~3.0.20",
    },
    excludedPackages: new Set(["react-native-safe-area-context", "react-native-reanimated"]),
    bundlerBabelRange: "^7.20.0",
  };

  const babel = classifyPackage(
    { name: "@babel/core", current: "7.28.0", latest: "8.0.0", dependencyType: "devDependencies", isNative: false, patchInfo: null },
    context,
  );
  assert.equal(babel.tier, "tier4_major_or_blocked");
  assert.equal(babel.subtype, "blocked");

  const react = classifyPackage(
    { name: "react", current: "19.1.0", latest: "19.1.1", dependencyType: "dependencies", isNative: false, patchInfo: null },
    context,
  );
  assert.equal(react.tier, "tier4_major_or_blocked");
  assert.equal(react.subtype, "blocked");

  const safeArea = classifyPackage(
    { name: "react-native-safe-area-context", current: "5.5.0", latest: "5.6.1", dependencyType: "dependencies", isNative: true, patchInfo: null },
    context,
  );
  assert.equal(safeArea.tier, "tier1_expo_sdk");
  assert.equal(safeArea.subtype, "expo_sdk_excluded");
  assert.equal(safeArea.recommendedTarget, "5.6.1");

  const zustand = classifyPackage(
    { name: "zustand", current: "5.0.2", latest: "5.0.8", dependencyType: "dependencies", isNative: false, patchInfo: null },
    context,
  );
  assert.equal(zustand.tier, "tier2_js_and_dev");
  assert.equal(zustand.changesFingerprint, false);

  const easCli = classifyPackage(
    { name: "eas-cli", current: "16.0.0", latest: "17.2.0", dependencyType: "devDependencies", isNative: false, patchInfo: null },
    context,
  );
  assert.equal(easCli.tier, "tier2_js_and_dev");
  assert.equal(easCli.subtype, "dev_tool");

  const reanimated = classifyPackage(
    { name: "react-native-reanimated", current: "4.1.0", latest: "4.2.0", dependencyType: "dependencies", isNative: true, patchInfo: null },
    context,
  );
  assert.equal(reanimated.tier, "tier3_native_minor");
  assert.equal(reanimated.subtype, "native_high_risk");

  const rnfb = classifyPackage(
    { name: "@react-native-firebase/app", current: "22.0.0", latest: "23.0.0", dependencyType: "dependencies", isNative: true, patchInfo: null },
    context,
  );
  assert.equal(rnfb.tier, "tier4_major_or_blocked");
  assert.equal(rnfb.subtype, "major");
});

test("formatMarkdownReport renders all tiers, worktree warning, and patch diff summary", () => {
  const md = formatMarkdownReport({
    generatedAt: "2026-01-15T00:00:00.000Z",
    totalOutdated: 1,
    baseline: {
      installed: { expo: "54.0.10", "react-native": "0.81.4", react: "19.1.0", typescript: "5.9.2" },
      distTags: { expo: { latest: "54.0.14" }, "react-native": { latest: "0.81.4" } },
      currentExpoMajor: 54,
      latestExpoMajor: 54,
      hasNewMajorExpoSdk: false,
      targetExpoVersion: "54.0.14",
    },
    workspace: { rootPackageManager: "pnpm@10.0.0", dirtyFileCount: 2 },
    expoDoctorSummary: "15/15 checks passed",
    tiers: {
      tier1_expo_sdk: [
        {
          name: "expo-image",
          current: "3.0.1",
          recommendedTarget: "3.0.4",
          latest: "3.0.4",
          subtype: "expo_sdk",
          patchInfo: { filename: "expo-image+3.0.1.patch", files: ["ios/ImageView.swift"] },
          reasons: ["expo install --check expects ~3.0.4"],
        },
      ],
      tier2_js_and_dev: [],
      tier3_native_minor: [],
      tier4_major_or_blocked: [],
    },
    patchChecks: {
      "expo-image": {
        patchFile: "expo-image+3.0.1.patch",
        fromVersion: "3.0.1",
        toVersion: "3.0.4",
        totalFiles: 1,
        unchangedCount: 0,
        changedCount: 1,
        missingCount: 0,
        changedFiles: ["ios/ImageView.swift"],
        missingFiles: [],
      },
    },
    errors: [],
  });
  assert.match(md, /Tier 1 — Expo SDK/);
  assert.match(md, /expo-image/);
  assert.match(md, /ios\/ImageView\.swift/);
  assert.match(md, /isolated worktree/);
});

test("parseYarnOutdatedJson and parseBunOutdatedText parse yarn NDJSON and bun tables", () => {
  const yarnOut = [
    JSON.stringify({ type: "info", data: "Color legend" }),
    JSON.stringify({
      type: "table",
      data: {
        head: ["Package", "Current", "Wanted", "Latest", "Package Type"],
        body: [
          ["zustand", "5.0.0", "5.0.5", "5.0.8", "dependencies"],
          ["typescript", "5.8.0", "5.9.0", "6.0.0", "devDependencies"],
        ],
      },
    }),
  ].join("\n");
  assert.deepEqual(parseYarnOutdatedJson(yarnOut), {
    zustand: { current: "5.0.0", wanted: "5.0.5", latest: "5.0.8", dependencyType: "dependencies" },
    typescript: { current: "5.8.0", wanted: "5.9.0", latest: "6.0.0", dependencyType: "devDependencies" },
  });

  const bunOut = [
    "| Package | Current | Update | Latest |",
    "| --- | --- | --- | --- |",
    "| expo-image | 3.0.1 | 3.0.4 | 3.0.4 |",
    "| typescript (dev) | 5.8.0 | 5.9.2 | 5.9.2 |",
  ].join("\n");
  assert.deepEqual(parseBunOutdatedText(bunOut), {
    "expo-image": { current: "3.0.1", wanted: "3.0.4", latest: "3.0.4", dependencyType: "dependencies" },
    typescript: { current: "5.8.0", wanted: "5.9.2", latest: "5.9.2", dependencyType: "devDependencies" },
  });
});
