#!/usr/bin/env node
/**
 * Read-only dependency & Expo SDK upgrade feasibility auditor for React Native
 * and Expo repositories (single-app or monorepo, pnpm / npm / yarn / bun).
 *
 * Zero external dependencies. Never mutates repository files.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CORE_PACKAGES = [
  "expo",
  "react-native",
  "react",
  "typescript",
  "@babel/core",
  "babel-preset-expo",
  "expo-modules-core",
  "expo-doctor",
  "eas-cli",
  "@expo/fingerprint",
  "@expo/cli",
];

const HIGH_RISK_NATIVE_PACKAGES = new Set([
  "react-native-reanimated",
  "react-native-worklets",
  "react-native-gesture-handler",
  "react-native-keyboard-controller",
  "react-native-nitro-modules",
  "react-native-iap",
  "react-native-pager-view",
  "react-native-screens",
  "react-native-skia",
  "@shopify/react-native-skia",
]);

const KNOWN_PURE_JS_PACKAGES = new Set([
  "@tanstack/react-query",
  "zustand",
  "jotai",
  "lucide-react-native",
  "socket.io-client",
  "react-native-paper",
  "prop-types",
  "base64-js",
  "i18next",
  "react-i18next",
  "zod",
  "date-fns",
  "dayjs",
]);

export function parseSemver(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^[~^>=<\s]+/, "");
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
    raw: cleaned,
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease === pb.prerelease) return 0;
  return String(pa.prerelease) < String(pb.prerelease) ? -1 : 1;
}

export function getBumpType(current, target) {
  const c = parseSemver(current);
  const t = parseSemver(target);
  if (!c || !t) return "unknown";
  if (c.major === t.major && c.minor === t.minor && c.patch === t.patch && c.prerelease === t.prerelease) {
    return "same";
  }
  if (t.major !== c.major) return "major";
  if (t.minor !== c.minor) return "minor";
  return "patch";
}

export function parsePatchFilename(filename) {
  if (!filename.endsWith(".patch")) return null;
  const stem = filename.slice(0, -".patch".length);
  const parts = stem.split("+");
  if (stem.startsWith("@")) {
    if (parts.length < 3) return null;
    return {
      packageName: `${parts[0]}/${parts[1]}`,
      version: parts.slice(2).join("+"),
    };
  }
  if (parts.length < 2) return null;
  return {
    packageName: parts[0],
    version: parts.slice(1).join("+"),
  };
}

export function extractPatchedFiles(patchContent, packageName) {
  const prefix = `node_modules/${packageName}/`;
  const files = new Set();
  for (const match of patchContent.matchAll(/^diff --git a\/(.+?) b\/(.+?)$/gm)) {
    const aPath = match[1];
    const bPath = match[2];
    const target = aPath.startsWith(prefix) ? aPath : bPath.startsWith(prefix) ? bPath : null;
    if (target) files.add(target.slice(prefix.length));
  }
  return [...files].sort();
}

export function parseExpoInstallCheckOutput(output) {
  const expected = {};
  const skipped = [];
  for (const line of output.split(/\r?\n/)) {
    const skipMatch = line.match(/Skipped checking dependencies:\s*(.+?)\.\s*These dependencies/);
    if (skipMatch) {
      const items = skipMatch[1]
        .replace(/\band\b/g, ",")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      for (const item of items) skipped.push(item);
      continue;
    }
    const pkgMatch = line.match(/^\s+(@?[^\s@]+)@([^\s]+)\s+-\s+expected version:\s+([^\s]+)/);
    if (pkgMatch) {
      expected[pkgMatch[1]] = { found: pkgMatch[2], expected: pkgMatch[3] };
    }
  }
  return { expected, skipped };
}

export function detectNativePackage(pkgName, rootDir) {
  if (
    KNOWN_PURE_JS_PACKAGES.has(pkgName) ||
    pkgName.startsWith("@react-navigation/") ||
    pkgName === "expo-doctor" ||
    pkgName === "babel-preset-expo"
  ) {
    return false;
  }
  if (pkgName === "expo" || pkgName.startsWith("expo-") || pkgName.startsWith("@react-native-firebase/")) {
    return true;
  }
  const pkgDir = path.join(rootDir, "node_modules", pkgName);
  if (!fs.existsSync(pkgDir)) {
    return pkgName.startsWith("react-native-");
  }
  for (const indicator of ["ios", "android", "cpp", "Common", "apple", "app.plugin.js", "plugin"]) {
    if (fs.existsSync(path.join(pkgDir, indicator))) return true;
  }
  try {
    const entries = fs.readdirSync(pkgDir);
    if (entries.some((e) => e.endsWith(".podspec") || e === "expo-module.config.json")) {
      return true;
    }
  } catch {
    // ignore read errors
  }
  return false;
}

export function classifyPackage(entry, context) {
  const { name, current, latest, dependencyType, isNative, patchInfo } = entry;
  const {
    expoExpectedMap = {},
    bundledNativeModules = {},
    expoDeps = {},
    excludedPackages = new Set(),
    bundlerBabelRange = "^7.20.0",
  } = context;

  const isDev = dependencyType === "devDependencies";
  const bumpToLatest = getBumpType(current, latest);
  const bundledSpec = bundledNativeModules[name] ?? null;
  const bundledVersion = bundledSpec ? parseSemver(bundledSpec)?.raw ?? null : null;
  const expoCheckItem = expoExpectedMap[name] ?? null;
  const expoDepSpec = expoDeps[name] ?? null;
  const isExcluded = excludedPackages.has(name);
  const reasons = [];

  // 1. Hard compatibility blocks
  if (name === "@babel/core" && bumpToLatest === "major" && bundlerBabelRange.includes("7.")) {
    reasons.push(`Bundler presets require @babel/core ${bundlerBabelRange}`);
    return {
      ...entry,
      tier: "tier4_major_or_blocked",
      subtype: "blocked",
      recommendedTarget: current,
      bumpType: bumpToLatest,
      changesFingerprint: false,
      reasons,
    };
  }

  if (
    name === "react" &&
    bundledVersion &&
    compareSemver(current, bundledVersion) === 0 &&
    compareSemver(latest, bundledVersion) > 0
  ) {
    reasons.push(`Expo bundledNativeModules pins react to ${bundledSpec}`);
    return {
      ...entry,
      tier: "tier4_major_or_blocked",
      subtype: "blocked",
      recommendedTarget: bundledVersion,
      bumpType: bumpToLatest,
      changesFingerprint: false,
      reasons,
    };
  }

  // 2. Tier 1 — Expo SDK aligned packages
  if (
    name === "expo" ||
    name === "babel-preset-expo" ||
    name === "expo-modules-core" ||
    expoCheckItem ||
    (bundledVersion && compareSemver(current, bundledVersion) < 0)
  ) {
    const targetSpec = expoCheckItem?.expected ?? expoDepSpec ?? bundledSpec ?? latest;
    const targetVer = parseSemver(targetSpec)?.raw ?? latest;
    if (expoCheckItem) {
      reasons.push(`expo install --check expects ${expoCheckItem.expected}`);
    } else if (bundledSpec && compareSemver(current, bundledVersion) < 0) {
      reasons.push(`Expo bundledNativeModules expects ${bundledSpec}${isExcluded ? " (currently in expo.install.exclude)" : ""}`);
    } else if (expoDepSpec) {
      reasons.push(`Direct expo dependency requires ${expoDepSpec}`);
    }
    if (patchInfo) {
      reasons.push(`Local patch present (${patchInfo.filename}, ${patchInfo.files.length} file(s))`);
    }
    return {
      ...entry,
      tier: "tier1_expo_sdk",
      subtype: isExcluded ? "expo_sdk_excluded" : "expo_sdk",
      recommendedTarget: targetVer,
      targetSpec,
      bumpType: getBumpType(current, targetVer),
      changesFingerprint: name !== "babel-preset-expo",
      reasons,
    };
  }

  // 3. Tier 4 — Major version bumps
  if (bumpToLatest === "major") {
    if (name === "eas-cli") {
      reasons.push("Host CLI tool (no impact on app runtime fingerprint)");
      if (patchInfo) reasons.push(`Local patch rebase needed (${patchInfo.filename})`);
      return {
        ...entry,
        tier: "tier2_js_and_dev",
        subtype: "dev_tool",
        recommendedTarget: latest,
        bumpType: bumpToLatest,
        changesFingerprint: false,
        reasons,
      };
    }
    if (name === "typescript") {
      reasons.push("Major TypeScript compiler upgrade (verify tsconfig and tooling compatibility)");
    } else if (name.startsWith("@react-native-firebase/")) {
      reasons.push("Firebase native major upgrade (verify iOS SPM/CocoaPods and native SDK requirements)");
    } else if (bundledSpec) {
      reasons.push(`Major breaking upgrade (Expo currently pins ${bundledSpec})`);
    } else {
      reasons.push("Major version bump (requires breaking-change review and dedicated track)");
    }
    if (patchInfo) {
      reasons.push(`Local patch present (${patchInfo.filename}, ${patchInfo.files.length} file(s))`);
    }
    return {
      ...entry,
      tier: "tier4_major_or_blocked",
      subtype: "major",
      recommendedTarget: latest,
      bumpType: bumpToLatest,
      changesFingerprint: isNative,
      reasons,
    };
  }

  // 4. Tier 2 — Pure JS runtime packages & dev tools
  if (isDev || !isNative) {
    if (bundledVersion && compareSemver(latest, bundledVersion) > 0) {
      reasons.push(`Exceeds Expo bundledNativeModules pin (${bundledSpec})`);
    }
    if (patchInfo) {
      reasons.push(`Local patch present (${patchInfo.filename}, ${patchInfo.files.length} file(s))`);
    }
    reasons.push(
      isDev
        ? "Dev/tooling package (no impact on app runtime fingerprint)"
        : "Pure JS runtime package (no native fingerprint change; OTA-safe)",
    );
    return {
      ...entry,
      tier: "tier2_js_and_dev",
      subtype: isDev ? "dev_tool" : "pure_js",
      recommendedTarget: latest,
      bumpType: bumpToLatest,
      changesFingerprint: false,
      reasons,
    };
  }

  // 5. Tier 3 — Native minor/patch beyond Expo pin
  if (bundledVersion && compareSemver(latest, bundledVersion) > 0) {
    reasons.push(`Exceeds Expo bundledNativeModules pin (${bundledSpec})`);
  }
  const heavyNative =
    HIGH_RISK_NATIVE_PACKAGES.has(name) || Boolean(patchInfo && patchInfo.sizeBytes >= 10000);
  if (name === "react-native-reanimated" || name === "react-native-worklets") {
    reasons.push("Upgrade Reanimated + Worklets together and run Release-build animation/memory checks");
  }
  if (patchInfo) {
    reasons.push(`Local patch present (${patchInfo.filename}, ${patchInfo.files.length} file(s))`);
  }

  return {
    ...entry,
    tier: "tier3_native_minor",
    subtype: heavyNative ? "native_high_risk" : "native_light",
    recommendedTarget: latest,
    bumpType: bumpToLatest,
    changesFingerprint: true,
    reasons,
  };
}

function runCmd(cmd, args, opts = {}) {
  try {
    const stdout = execFileSync(cmd, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 16 * 1024 * 1024,
      ...opts,
    });
    return { ok: true, status: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      ok: false,
      status: err.status ?? 1,
      stdout: err.stdout?.toString?.("utf8") ?? "",
      stderr: err.stderr?.toString?.("utf8") ?? err.message,
    };
  }
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function detectPackageManager(rootDir, rootPkg) {
  const pmField = rootPkg?.packageManager;
  if (typeof pmField === "string") {
    for (const pm of ["pnpm", "yarn", "bun", "npm"]) {
      if (pmField.startsWith(`${pm}@`) || pmField === pm) return pm;
    }
  }
  if (fs.existsSync(path.join(rootDir, "pnpm-lock.yaml")) || fs.existsSync(path.join(rootDir, "pnpm-workspace.yaml"))) {
    return "pnpm";
  }
  if (fs.existsSync(path.join(rootDir, "yarn.lock"))) return "yarn";
  if (fs.existsSync(path.join(rootDir, "bun.lock")) || fs.existsSync(path.join(rootDir, "bun.lockb"))) {
    return "bun";
  }
  return "npm";
}

function discoverApps(rootDir, explicitApps) {
  if (Array.isArray(explicitApps) && explicitApps.length > 0) {
    return explicitApps.map((name) => {
      const candidate = path.join(rootDir, "apps", name);
      if (fs.existsSync(path.join(candidate, "package.json"))) {
        return { name, relPath: `apps/${name}` };
      }
      return { name, relPath: name };
    });
  }

  const cfg = readJsonSafe(path.join(rootDir, ".agents", "rn-skills.json"));
  if (Array.isArray(cfg?.apps) && cfg.apps.length > 0) {
    return cfg.apps
      .filter((a) => a?.path && fs.existsSync(path.join(rootDir, a.path, "package.json")))
      .map((a) => ({ name: a.name ?? path.basename(a.path), relPath: a.path }));
  }

  const appsDir = path.join(rootDir, "apps");
  if (fs.existsSync(appsDir)) {
    const entries = fs
      .readdirSync(appsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(appsDir, e.name, "package.json")))
      .map((e) => ({ name: e.name, relPath: `apps/${e.name}` }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (entries.length > 0) return entries;
  }

  const rootPkg = readJsonSafe(path.join(rootDir, "package.json"));
  return [{ name: rootPkg?.name || path.basename(rootDir), relPath: "." }];
}

async function fetchJsonWithTimeout(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    return { ok: true, status: res.status, data: await res.json() };
  } catch (err) {
    return { ok: false, status: 0, error: err.message, data: null };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { ok: false, status: res.status, text: null };
    return { ok: true, status: res.status, text: await res.text() };
  } catch (err) {
    return { ok: false, status: 0, error: err.message, text: null };
  } finally {
    clearTimeout(timer);
  }
}

async function checkPatchUpstreamDiff(patchInfo, currentVersion, targetVersion) {
  if (!patchInfo || !currentVersion || !targetVersion || currentVersion === targetVersion) {
    return null;
  }
  const unchanged = [];
  const changed = [];
  const missing = [];
  const queue = [...patchInfo.files];
  const workers = Array.from({ length: Math.min(6, queue.length) }, async () => {
    while (queue.length > 0) {
      const relFile = queue.shift();
      const [r1, r2] = await Promise.all([
        fetchTextWithTimeout(`https://unpkg.com/${patchInfo.packageName}@${currentVersion}/${relFile}`),
        fetchTextWithTimeout(`https://unpkg.com/${patchInfo.packageName}@${targetVersion}/${relFile}`),
      ]);
      if (!r1.ok || !r2.ok) {
        missing.push({ file: relFile, fromStatus: r1.status, toStatus: r2.status });
      } else if (r1.text === r2.text) {
        unchanged.push(relFile);
      } else {
        changed.push(relFile);
      }
    }
  });
  await Promise.all(workers);

  return {
    patchFile: patchInfo.filename,
    fromVersion: currentVersion,
    toVersion: targetVersion,
    totalFiles: patchInfo.files.length,
    unchangedCount: unchanged.length,
    changedCount: changed.length,
    missingCount: missing.length,
    changedFiles: changed.sort(),
    missingFiles: missing.sort((a, b) => a.file.localeCompare(b.file)),
  };
}

function readPatches(rootDir) {
  const patchDir = path.join(rootDir, "patches");
  const map = new Map();
  if (!fs.existsSync(patchDir)) return map;
  for (const filename of fs.readdirSync(patchDir).sort()) {
    const parsed = parsePatchFilename(filename);
    if (!parsed) continue;
    const content = fs.readFileSync(path.join(patchDir, filename), "utf8");
    map.set(parsed.packageName, {
      filename,
      packageName: parsed.packageName,
      patchVersion: parsed.version,
      sizeBytes: Buffer.byteLength(content, "utf8"),
      files: extractPatchedFiles(content, parsed.packageName),
    });
  }
  return map;
}

function collectWorkspaceContext(rootDir, appTargets) {
  const rootPkg = readJsonSafe(path.join(rootDir, "package.json")) ?? {};
  const packageManager = detectPackageManager(rootDir, rootPkg);
  const isMonorepo =
    fs.existsSync(path.join(rootDir, "pnpm-workspace.yaml")) ||
    Boolean(rootPkg.workspaces) ||
    appTargets.some((a) => a.relPath !== ".");

  const apps = {};
  const excludedPackages = new Set();
  for (const app of appTargets) {
    const appDir = path.join(rootDir, app.relPath);
    const pkg = readJsonSafe(path.join(appDir, "package.json"));
    const appJson = readJsonSafe(path.join(appDir, "app.json"));
    if (!pkg) continue;
    const expoCfg = appJson?.expo ?? appJson ?? {};
    const plugins = expoCfg.plugins ?? [];
    const bpPlugin = plugins.find((p) => Array.isArray(p) && p[0] === "expo-build-properties");
    const excludes = pkg.expo?.install?.exclude ?? [];
    for (const ex of excludes) excludedPackages.add(ex);
    apps[app.name] = {
      path: app.relPath,
      version: expoCfg.version ?? null,
      installExclude: excludes,
      buildFromSource: pkg.expo?.autolinking ?? null,
      iosDeploymentTarget: bpPlugin?.[1]?.ios?.deploymentTarget ?? null,
    };
  }

  const installedCore = {};
  for (const name of CORE_PACKAGES) {
    const p = readJsonSafe(path.join(rootDir, "node_modules", name, "package.json"));
    installedCore[name] = p?.version ?? null;
  }

  const metroPkg = readJsonSafe(path.join(rootDir, "node_modules", "@expo", "metro-config", "package.json"));
  const rnBabelPkg = readJsonSafe(path.join(rootDir, "node_modules", "@react-native", "babel-preset", "package.json"));
  const bundlerBabelRange =
    metroPkg?.dependencies?.["@babel/core"] ??
    rnBabelPkg?.dependencies?.["@babel/core"] ??
    "^7.20.0";

  const gitStatus = runCmd("git", ["status", "--short"], { cwd: rootDir });
  const dirtyFiles = gitStatus.ok
    ? gitStatus.stdout.split(/\r?\n/).filter((l) => l.trim().length > 0)
    : [];

  return {
    packageManager,
    isMonorepo,
    rootPackageManager: rootPkg.packageManager ?? packageManager,
    nodeEngine: rootPkg.engines?.node ?? null,
    apps,
    excludedPackages,
    installedCore,
    bundlerBabelRange,
    dirtyFileCount: dirtyFiles.length,
    dirtySample: dirtyFiles.slice(0, 10),
  };
}

function fetchDistTags(pkgNames) {
  const tags = {};
  for (const name of pkgNames) {
    const res = runCmd("npm", ["view", name, "dist-tags", "--json"]);
    if (res.ok) {
      try {
        tags[name] = JSON.parse(res.stdout);
      } catch {
        tags[name] = null;
      }
    } else {
      tags[name] = null;
    }
  }
  return tags;
}

export function parseYarnOutdatedJson(output) {
  const result = {};
  for (const line of String(output ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (parsed.type === "table" && Array.isArray(parsed.data?.body)) {
      for (const row of parsed.data.body) {
        const [name, current, wanted, latest, packageType] = row;
        if (!name || !current || !latest) continue;
        result[name] = {
          current,
          wanted: wanted ?? latest,
          latest,
          dependencyType: packageType || "dependencies",
        };
      }
    }
  }
  return result;
}

export function parseBunOutdatedText(output) {
  const result = {};
  for (const line of String(output ?? "").split(/\r?\n/)) {
    // Matches "| pkgName (dev) | 1.0.0 | 1.1.0 | 1.2.0 |" rows from `bun outdated`.
    const match = line.match(/^\|\s*([^|\s][^|]*?)\s*\|\s*(\d[^|\s]*)\s*\|\s*(\d[^|\s]*)\s*\|\s*(\d[^|\s]*)\s*\|/);
    if (!match) continue;
    const rawName = match[1].trim();
    const isDev = /\(dev\)$/.test(rawName);
    const name = rawName.replace(/\s*\((?:dev|peer|optional)\)$/, "").trim();
    if (!name || name === "Package") continue;
    result[name] = {
      current: match[2].trim(),
      wanted: match[3].trim(),
      latest: match[4].trim(),
      dependencyType: isDev ? "devDependencies" : "dependencies",
    };
  }
  return result;
}

function runOutdated(rootDir, packageManager, isMonorepo, errors) {
  if (packageManager === "pnpm") {
    const args = isMonorepo ? ["outdated", "-r", "--format", "json"] : ["outdated", "--format", "json"];
    const res = runCmd("pnpm", args, { cwd: rootDir });
    const jsonStart = res.stdout.indexOf("{");
    if (jsonStart >= 0) {
      try {
        return JSON.parse(res.stdout.slice(jsonStart));
      } catch (err) {
        errors.push(`pnpm outdated JSON parse failed: ${err.message}`);
      }
    } else if (!res.ok && res.stderr) {
      errors.push(`pnpm outdated error: ${res.stderr.slice(0, 200)}`);
    }
    return {};
  }

  if (packageManager === "yarn") {
    const res = runCmd("yarn", ["outdated", "--json"], { cwd: rootDir });
    const parsed = parseYarnOutdatedJson(res.stdout);
    if (Object.keys(parsed).length > 0) return parsed;
    if (!res.ok && res.stderr && !res.stdout.includes('"type":"table"')) {
      errors.push(`yarn outdated error (if using Yarn Berry, run yarn upgrade-interactive or npm outdated): ${res.stderr.slice(0, 200)}`);
    }
    return parsed;
  }

  if (packageManager === "bun") {
    const res = runCmd("bun", ["outdated"], { cwd: rootDir });
    const parsed = parseBunOutdatedText(res.stdout);
    if (Object.keys(parsed).length > 0) return parsed;
    if (!res.ok && res.stderr) {
      errors.push(`bun outdated error: ${res.stderr.slice(0, 200)}`);
    }
    return parsed;
  }

  const res = runCmd("npm", ["outdated", "--json"], { cwd: rootDir });
  const jsonStart = res.stdout.indexOf("{");
  if (jsonStart >= 0) {
    try {
      return JSON.parse(res.stdout.slice(jsonStart));
    } catch (err) {
      errors.push(`npm outdated JSON parse failed: ${err.message}`);
    }
  } else if (!res.ok && res.stderr) {
    errors.push(`npm outdated error: ${res.stderr.slice(0, 200)}`);
  }
  return {};
}

function runExpoTool(rootDir, appRelPath, packageManager, toolArgs) {
  const env = { ...process.env, CI: "1" };
  if (packageManager === "pnpm") {
    const args = appRelPath === "." ? ["exec", ...toolArgs] : ["--dir", appRelPath, "exec", ...toolArgs];
    return runCmd("pnpm", args, { cwd: rootDir, env });
  }
  if (packageManager === "yarn") {
    const args = appRelPath === "." ? toolArgs : ["--cwd", appRelPath, ...toolArgs];
    return runCmd("yarn", args, { cwd: rootDir, env });
  }
  if (packageManager === "bun") {
    const cwd = appRelPath === "." ? rootDir : path.join(rootDir, appRelPath);
    return runCmd("bunx", toolArgs, { cwd, env });
  }
  const cwd = appRelPath === "." ? rootDir : path.join(rootDir, appRelPath);
  return runCmd("npx", ["--no-install", ...toolArgs], { cwd, env });
}

export function formatMarkdownReport(report) {
  const lines = [];
  const { baseline, workspace, tiers, patchChecks, expoDoctorSummary, errors } = report;

  lines.push("# React Native & Expo Dependency Audit Report");
  lines.push("");
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(
    `- Baseline: Expo \`${baseline.installed.expo ?? "none"}\` (latest \`${baseline.distTags.expo?.latest ?? "?"}\`), React Native \`${baseline.installed["react-native"] ?? "?"}\` (latest \`${baseline.distTags["react-native"]?.latest ?? "?"}\`), React \`${baseline.installed.react ?? "?"}\`, TypeScript \`${baseline.installed.typescript ?? "?"}\`, PM \`${workspace.rootPackageManager ?? "?"}\``,
  );
  if (baseline.installed.expo) {
    if (baseline.hasNewMajorExpoSdk) {
      lines.push(
        `- **New major Expo SDK available**: SDK ${baseline.currentExpoMajor} → SDK ${baseline.latestExpoMajor} (dedicated major SDK track recommended)`,
      );
    } else {
      lines.push(
        `- **Expo SDK**: On latest major SDK (${baseline.currentExpoMajor}) — target patch \`${baseline.targetExpoVersion}\``,
      );
    }
    lines.push(`- \`expo-doctor\`: ${expoDoctorSummary ?? "not run"}`);
  }
  lines.push(
    `- Working tree: ${workspace.dirtyFileCount} uncommitted file(s)${workspace.dirtyFileCount > 0 ? " (**use an isolated worktree before upgrading**)" : " (clean)"}`,
  );
  lines.push(`- Total outdated packages: **${report.totalOutdated}**`);
  lines.push("");

  const renderSection = (title, items, note) => {
    lines.push(`## ${title} (${items.length})`);
    if (note) lines.push(note);
    lines.push("");
    if (items.length === 0) {
      lines.push("_None_");
      lines.push("");
      return;
    }
    lines.push("| Package | Current → Target | Latest | Kind | Local Patch | Notes |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const item of items) {
      const targetStr =
        item.recommendedTarget && item.recommendedTarget !== item.current
          ? `${item.current} → ${item.recommendedTarget}`
          : `${item.current} (hold)`;
      const patchDiff = patchChecks[item.name];
      let patchCol = "—";
      if (item.patchInfo) {
        patchCol = patchDiff
          ? `${patchDiff.totalFiles} file(s) (${patchDiff.unchangedCount} unchanged / ${patchDiff.changedCount} changed${patchDiff.missingCount ? ` / ${patchDiff.missingCount} missing` : ""})`
          : `${item.patchInfo.files.length} file(s)`;
      }
      lines.push(
        `| \`${item.name}\` | \`${targetStr}\` | \`${item.latest}\` | ${item.subtype} | ${patchCol} | ${item.reasons.join("; ")} |`,
      );
    }
    lines.push("");
  };

  renderSection(
    "Tier 1 — Expo SDK Aligned Patches",
    tiers.tier1_expo_sdk,
    "> Changes native runtime fingerprint. Requires a new native/store build; keep OTA branches on the live binary baseline.",
  );
  renderSection(
    "Tier 2 — Pure JS & Dev Tooling",
    tiers.tier2_js_and_dev,
    "> Does not modify native runtime fingerprint. Pure JS runtime updates are OTA-compatible.",
  );
  renderSection(
    "Tier 3 — Native Minor / Patch",
    tiers.tier3_native_minor,
    "> Changes native runtime fingerprint. High-risk native pairs (Reanimated/Worklets, large native patches) need Release-build checks.",
  );
  renderSection(
    "Tier 4 — Major Breaking / Compatibility Blocked",
    tiers.tier4_major_or_blocked,
    "> Blocked by peer/SDK pins or requires a dedicated major migration track.",
  );

  const changedPatches = Object.entries(patchChecks).filter(
    ([, d]) => d && (d.changedCount > 0 || d.missingCount > 0),
  );
  if (changedPatches.length > 0) {
    lines.push("## Local Patch Upstream Diff Details");
    lines.push("");
    for (const [pkg, d] of changedPatches) {
      const changedStr = d.changedFiles.length
        ? `changed: ${d.changedFiles.map((f) => `\`${f}\``).join(", ")}`
        : "";
      const missingStr = d.missingFiles.length
        ? `missing/added: ${d.missingFiles.map((m) => `\`${m.file}\`(${m.fromStatus}→${m.toStatus})`).join(", ")}`
        : "";
      lines.push(
        `- \`${pkg}\` (\`${d.fromVersion} → ${d.toVersion}\`, \`${d.patchFile}\`): ${[changedStr, missingStr].filter(Boolean).join(" / ")}`,
      );
    }
    lines.push("");
  }

  if (errors.length > 0) {
    lines.push("## Audit Warnings & Limits");
    lines.push("");
    for (const e of errors) lines.push(`- ${e}`);
    lines.push("");
  }

  return lines.join("\n");
}

export async function runAudit(options = {}) {
  const rootDir = path.resolve(options.root ?? process.cwd());
  const discoveredApps = discoverApps(rootDir, options.apps);
  const errors = [];
  const workspace = collectWorkspaceContext(rootDir, discoveredApps);
  const patches = readPatches(rootDir);

  const distTags = fetchDistTags([
    "expo",
    "react-native",
    "react",
    "typescript",
    "expo-modules-core",
    "expo-doctor",
    "eas-cli",
  ]);

  const hasExpo = Boolean(workspace.installedCore.expo);
  const currentExpoSemver = parseSemver(workspace.installedCore.expo);
  const latestExpoSemver = parseSemver(distTags.expo?.latest);
  const hasNewMajorExpoSdk = Boolean(
    currentExpoSemver && latestExpoSemver && latestExpoSemver.major > currentExpoSemver.major,
  );
  const sameSdkTag = currentExpoSemver ? `sdk-${currentExpoSemver.major}` : null;
  const targetExpoVersion = hasExpo
    ? hasNewMajorExpoSdk && sameSdkTag && distTags.expo?.[sameSdkTag]
      ? distTags.expo[sameSdkTag]
      : distTags.expo?.latest ?? workspace.installedCore.expo
    : null;

  let bundledNativeModules = {};
  let expoDeps = {};
  if (targetExpoVersion) {
    const [bnmRes, expoPkgRes] = await Promise.all([
      fetchJsonWithTimeout(`https://unpkg.com/expo@${targetExpoVersion}/bundledNativeModules.json`),
      fetchJsonWithTimeout(`https://unpkg.com/expo@${targetExpoVersion}/package.json`),
    ]);
    if (bnmRes.ok && bnmRes.data) bundledNativeModules = bnmRes.data;
    else errors.push(`Failed to fetch expo@${targetExpoVersion}/bundledNativeModules.json (status=${bnmRes.status})`);
    if (expoPkgRes.ok && expoPkgRes.data?.dependencies) expoDeps = expoPkgRes.data.dependencies;
    else errors.push(`Failed to fetch expo@${targetExpoVersion}/package.json (status=${expoPkgRes.status})`);
  }

  const expoExpectedByApp = {};
  const expoExpectedMerged = {};
  let expoDoctorSummary = null;
  if (hasExpo && !options.skipExpoCheck) {
    for (const app of discoveredApps) {
      const res = runExpoTool(rootDir, app.relPath, workspace.packageManager, ["expo", "install", "--check"]);
      const parsed = parseExpoInstallCheckOutput(`${res.stdout}\n${res.stderr}`);
      expoExpectedByApp[app.name] = parsed;
      for (const [pkg, info] of Object.entries(parsed.expected)) {
        expoExpectedMerged[pkg] = info;
      }
    }
    if (discoveredApps[0]) {
      const docRes = runExpoTool(rootDir, discoveredApps[0].relPath, workspace.packageManager, ["expo-doctor"]);
      const docOut = `${docRes.stdout}\n${docRes.stderr}`;
      const summaryMatch = docOut.match(/(\d+\/\d+\s+checks passed[^\r\n]*)/);
      expoDoctorSummary = summaryMatch ? summaryMatch[1].trim() : docRes.ok ? "passed" : "failed/unparsed";
    }
  }

  const outdatedRaw = runOutdated(rootDir, workspace.packageManager, workspace.isMonorepo, errors);
  const rawItems = Object.entries(outdatedRaw).map(([name, info]) => ({
    name,
    current: info.current,
    wanted: info.wanted,
    latest: info.latest,
    dependencyType: info.dependencyType ?? info.type ?? "dependencies",
    dependentPackages: (info.dependentPackages ?? []).map((p) => p.name).sort(),
    isNative: detectNativePackage(name, rootDir),
    patchInfo: patches.get(name) ?? null,
  }));

  if (
    hasExpo &&
    !outdatedRaw["expo-modules-core"] &&
    workspace.installedCore["expo-modules-core"] &&
    expoDeps["expo-modules-core"]
  ) {
    const targetCoreVer = parseSemver(expoDeps["expo-modules-core"])?.raw;
    const latestCoreVer = distTags["expo-modules-core"]?.latest ?? targetCoreVer;
    if (targetCoreVer && compareSemver(workspace.installedCore["expo-modules-core"], targetCoreVer) < 0) {
      rawItems.push({
        name: "expo-modules-core",
        current: workspace.installedCore["expo-modules-core"],
        wanted: workspace.installedCore["expo-modules-core"],
        latest: latestCoreVer,
        dependencyType: "transitive(expo)",
        dependentPackages: ["expo"],
        isNative: true,
        patchInfo: patches.get("expo-modules-core") ?? null,
      });
    }
  }

  const context = {
    expoExpectedMap: expoExpectedMerged,
    bundledNativeModules,
    expoDeps,
    excludedPackages: workspace.excludedPackages,
    bundlerBabelRange: workspace.bundlerBabelRange,
  };

  const tiers = {
    tier1_expo_sdk: [],
    tier2_js_and_dev: [],
    tier3_native_minor: [],
    tier4_major_or_blocked: [],
  };

  const classified = rawItems.map((item) => classifyPackage(item, context));
  classified.sort((a, b) => a.name.localeCompare(b.name));
  for (const item of classified) tiers[item.tier].push(item);

  const patchChecks = {};
  if (options.checkPatches !== false) {
    const patchedItems = classified.filter(
      (i) => i.patchInfo && i.recommendedTarget && i.recommendedTarget !== i.current,
    );
    const results = await Promise.all(
      patchedItems.map(async (item) => {
        const targetForDiff = item.tier === "tier1_expo_sdk" ? item.recommendedTarget : item.latest;
        const diff = await checkPatchUpstreamDiff(item.patchInfo, item.current, targetForDiff);
        return [item.name, diff];
      }),
    );
    for (const [name, diff] of results) {
      if (diff) patchChecks[name] = diff;
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    rootDir,
    apps: discoveredApps.map((a) => a.name),
    totalOutdated: classified.length,
    baseline: {
      installed: workspace.installedCore,
      distTags,
      currentExpoMajor: currentExpoSemver?.major ?? null,
      latestExpoMajor: latestExpoSemver?.major ?? null,
      hasNewMajorExpoSdk,
      targetExpoVersion,
    },
    workspace: {
      ...workspace,
      excludedPackages: [...workspace.excludedPackages].sort(),
    },
    expoExpectedByApp,
    expoDoctorSummary,
    tiers,
    patchChecks,
    errors,
  };
}

function parseCliArgs(argv) {
  const opts = {
    root: process.cwd(),
    json: false,
    checkPatches: true,
    skipExpoCheck: false,
    apps: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--no-check-patches") opts.checkPatches = false;
    else if (a === "--skip-expo-check") opts.skipExpoCheck = true;
    else if (a === "--root" && argv[i + 1]) opts.root = argv[++i];
    else if (a === "--apps" && argv[i + 1]) {
      opts.apps = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node audit-dependencies.mjs [--root <dir>] [--json] [--no-check-patches] [--skip-expo-check] [--apps app1,app2]",
      );
      process.exit(0);
    }
  }
  return opts;
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const opts = parseCliArgs(process.argv.slice(2));
  const report = await runAudit(opts);
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatMarkdownReport(report));
  }
}
