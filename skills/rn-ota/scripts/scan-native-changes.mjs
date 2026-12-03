#!/usr/bin/env node
/**
 * Read-only OTA native-change classifier for React Native and Expo repos
 * (single-app or monorepo).
 *
 * Compares a live store binary's baseline commit (`--base`) against a source
 * ref (`--head`), enforces Expo SDK major parity, splits `patches/*.patch`
 * hunks into JS-only vs native changes, detects local native module changes
 * and JS native-module access diffs, and outputs a proposed restore list.
 *
 * Zero external dependencies. Never mutates repository tracked files.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LOCK_FILES = new Set([
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "package.json",
  ".npmrc",
  ".pnpmfile.cjs",
]);

const APP_RUNTIME_FILES = new Set([
  "app.json",
  "app.config.js",
  "app.config.ts",
  "app.config.cjs",
  "app.config.mjs",
  "eas.json",
  "package.json",
  "firebase.json",
  "google-services.json",
  "GoogleService-Info.plist",
  "fingerprint.config.js",
  "fingerprint.config.cjs",
]);

const APP_BUNDLE_FILES = new Set([
  "metro.config.js",
  "metro.config.cjs",
  "metro.config.mjs",
  "babel.config.js",
  "babel.config.cjs",
  "babel.config.mjs",
  "index.ts",
  "index.tsx",
  "index.js",
  "tsconfig.json",
]);

const FINGERPRINT_FILES = new Set([
  ".fingerprintignore",
  "fingerprint.config.js",
  "fingerprint.config.cjs",
  "scripts/appFingerprintConfig.cjs",
]);

const NATIVE_EXTENSIONS = new Set([
  ".kt",
  ".kts",
  ".java",
  ".swift",
  ".m",
  ".mm",
  ".h",
  ".hpp",
  ".c",
  ".cc",
  ".cpp",
  ".gradle",
  ".podspec",
  ".pbxproj",
  ".xcconfig",
  ".entitlements",
  ".pro",
  ".so",
  ".aar",
  ".jar",
  ".a",
]);

const NATIVE_ACCESS =
  /requireNativeModule|requireOptionalNativeModule|NativeModules\b|TurboModuleRegistry|requireNativeComponent|codegenNativeComponent|requireNativeView|NativeEventEmitter|UIManager\./;
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const COMMON_ALIASES = new Set(["@", "@app", "@shared", "@features", "@assets", "@brand", "@components", "@src", "~"]);

export function isNativeFile(file) {
  const base = path.posix.basename(file);
  if (base === "CMakeLists.txt" || base === "Podfile" || base === "AndroidManifest.xml") return true;
  if (/(^|\/)(android|ios)\//.test(file)) return true;
  return NATIVE_EXTENSIONS.has(path.posix.extname(file));
}

export function patchSections(text) {
  const sections = new Map();
  for (const part of (text ?? "").split(/^(?=diff --git )/m)) {
    const header = part.match(/^diff --git a\/(\S+) b\/(\S+)/);
    if (header) sections.set(header[2], part);
  }
  return sections;
}

export function patchPackageName(file) {
  const parts = path.posix.basename(file, ".patch").split("+");
  parts.pop();
  return parts.join("/");
}

function normalizeRel(p) {
  return p.replaceAll("\\", "/").replace(/^\.\/+/, "").replace(/\/+$/, "") || ".";
}

function git(cwd, args, { allowExit1 = false } = {}) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    if (allowExit1 && error.status === 1) return "";
    throw error;
  }
}

function showFile(cwd, revision, file) {
  try {
    return git(cwd, ["show", `${revision}:${file}`]);
  } catch {
    return null;
  }
}

function refExists(cwd, ref) {
  try {
    git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function resolveDefaultMainRef(cwd) {
  for (const candidate of ["origin/main", "main", "origin/master", "master", "HEAD"]) {
    if (refExists(cwd, candidate)) return candidate;
  }
  return "HEAD";
}

function resolveAppTarget(rootDir, options) {
  if (options["app-dir"]) {
    const rel = normalizeRel(options["app-dir"]);
    return { name: options.app ?? (rel === "." ? path.basename(rootDir) : path.posix.basename(rel)), appDir: rel };
  }
  const cfgPath = path.join(rootDir, ".agents", "rn-skills.json");
  let cfg = null;
  if (fs.existsSync(cfgPath)) {
    try {
      cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    } catch {
      cfg = null;
    }
  }
  if (options.app) {
    const fromCfg = cfg?.apps?.find((a) => a.name === options.app);
    if (fromCfg?.path) {
      return { name: options.app, appDir: normalizeRel(fromCfg.path) };
    }
    const candidate = `apps/${options.app}`;
    if (fs.existsSync(path.join(rootDir, candidate, "package.json"))) {
      return { name: options.app, appDir: candidate };
    }
    throw new Error(`Cannot locate app "${options.app}". Pass --app-dir <path> or check apps/<name>/package.json.`);
  }
  if (Array.isArray(cfg?.apps) && cfg.apps.length === 1) {
    return { name: cfg.apps[0].name, appDir: normalizeRel(cfg.apps[0].path) };
  }
  if (fs.existsSync(path.join(rootDir, "apps"))) {
    const apps = fs
      .readdirSync(path.join(rootDir, "apps"), { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(rootDir, "apps", e.name, "package.json")))
      .map((e) => e.name);
    if (apps.length === 1) return { name: apps[0], appDir: `apps/${apps[0]}` };
    if (apps.length > 1) {
      throw new Error(`Multiple apps found (${apps.join(", ")}). Pass --app <name> or --app-dir <path>.`);
    }
  }
  const rootPkgPath = path.join(rootDir, "package.json");
  const rootName = fs.existsSync(rootPkgPath) ? JSON.parse(fs.readFileSync(rootPkgPath, "utf8")).name : path.basename(rootDir);
  return { name: rootName || path.basename(rootDir), appDir: "." };
}

function expoSdkMajor(cwd, revision, appDir) {
  const manifest = appDir === "." ? "package.json" : `${appDir}/package.json`;
  const text = showFile(cwd, revision, manifest);
  if (!text) return null;
  try {
    const pkg = JSON.parse(text);
    const expoSpec = pkg.dependencies?.expo ?? pkg.devDependencies?.expo;
    const major = typeof expoSpec === "string" ? expoSpec.match(/(\d+)\./)?.[1] : undefined;
    return major ? Number(major) : null;
  } catch {
    return null;
  }
}

function localNativePackagePaths(cwd, revision) {
  const dirs = new Set();
  for (const parent of ["packages", "modules"]) {
    const listing = git(cwd, ["ls-tree", "-r", "--name-only", revision, "--", parent], { allowExit1: true });
    for (const file of listing.split("\n")) {
      const match = file.match(new RegExp(`^(${parent}/[^/]+)/(.+)$`));
      if (
        match &&
        (match[2] === "expo-module.config.json" ||
          /^(android|ios)\//.test(match[2]) ||
          match[2].endsWith(".podspec"))
      ) {
        dirs.add(match[1]);
      }
    }
  }
  return dirs;
}

function classify(file, appDir, nativePackages) {
  const isSingleApp = appDir === ".";
  if (!isSingleApp && LOCK_FILES.has(file)) return { kind: "lock" };
  if (isSingleApp && LOCK_FILES.has(file) && file !== "package.json") return { kind: "lock" };
  if (FINGERPRINT_FILES.has(file)) return { kind: "fingerprint" };
  if (file === ".easignore") return { kind: "build-only" };
  if (/^patches\/.+\.patch$/.test(file)) return { kind: "patch" };
  if (file.startsWith("plugins/")) return { kind: "plugin" };

  if (isSingleApp) {
    if (APP_RUNTIME_FILES.has(file) || /^(plugins|ios|android|credentials)\//.test(file)) {
      return { kind: "app-runtime" };
    }
    if (APP_BUNDLE_FILES.has(file)) {
      return { kind: "app-bundle" };
    }
  } else {
    const appMatch = file.match(/^apps\/([^/]+)\/(.+)$/);
    if (appMatch) {
      const [, owner, rest] = appMatch;
      const isTarget = `apps/${owner}` === appDir;
      const runtime = APP_RUNTIME_FILES.has(rest) || /^(plugins|ios|android|credentials)\//.test(rest);
      if (runtime) return { kind: isTarget ? "app-runtime" : "other-app", owner };
      if (APP_BUNDLE_FILES.has(rest)) return { kind: isTarget ? "app-bundle" : "other-app", owner };
      return { kind: isTarget ? "js" : "other-app-js", owner };
    }
  }

  for (const pkgDir of nativePackages) {
    if (file === pkgDir || file.startsWith(`${pkgDir}/`)) {
      return { kind: "local-native", pkgDir };
    }
  }

  const pkgMatch = file.match(/^(packages|modules)\/([^/]+)\/(.+)$/);
  if (pkgMatch && pkgMatch[3] === "package.json") {
    return { kind: "package-manifest", pkgDir: `${pkgMatch[1]}/${pkgMatch[2]}` };
  }

  if (isNativeFile(file) && !file.startsWith("docs/")) return { kind: "other-native" };
  return { kind: "js" };
}

function importedPackages(cwd, revision, appDir) {
  const roots = appDir === "." ? ["."] : ["packages", appDir];
  const output = git(
    cwd,
    [
      "grep",
      "-h",
      "-I",
      "-o",
      "-E",
      String.raw`(from |import\(|require\()["'][^"'./][^"']*["']`,
      revision,
      "--",
      ...roots,
      ":(exclude)*.test.*",
      ":(exclude)*.spec.*",
      ":(exclude)*/tests/*",
      ":(exclude)*/__tests__/*",
      ":(exclude)docs/*",
      ":(exclude)scripts/*",
    ],
    { allowExit1: true },
  );
  const packages = new Set();
  for (const line of output.split("\n")) {
    const specifier = line.match(/(?:from |import\(|require\()["']([^"']+)["']/)?.[1];
    if (!specifier) continue;
    const segments = specifier.split("/");
    const name = specifier.startsWith("@") ? segments.slice(0, 2).join("/") : segments[0];
    if (!COMMON_ALIASES.has(segments[0]) && !name.startsWith("node:")) packages.add(name);
  }
  return packages;
}

function nativeAccessChanges(cwd, base, head, appDir) {
  const scopePaths = appDir === "." ? ["."] : ["packages", "apps"];
  const diff = git(
    cwd,
    [
      "diff",
      "-U0",
      base,
      head,
      "--",
      ...scopePaths,
      ":(exclude)*.test.*",
      ":(exclude)*.spec.*",
      ":(exclude)*/tests/*",
      ":(exclude)*/__tests__/*",
      ":(exclude)docs/*",
    ],
    { allowExit1: true },
  );
  const changes = [];
  let file = null;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      file = line === "+++ /dev/null" ? file : line.slice(6);
      continue;
    }
    if (line.startsWith("--- ")) {
      if (line !== "--- /dev/null") file = line.slice(6);
      continue;
    }
    if ((line.startsWith("+") || line.startsWith("-")) && file && CODE_FILE.test(file) && NATIVE_ACCESS.test(line)) {
      changes.push(`${file}: ${line.slice(0, 160)}`);
    }
  }
  return changes;
}

export function scanOtaChanges(options) {
  const cwd = path.resolve(options.root ?? process.cwd());
  const rootDir = git(cwd, ["rev-parse", "--show-toplevel"]).trim();
  const { name: appName, appDir } = resolveAppTarget(rootDir, options);

  const base = git(rootDir, ["rev-parse", "--verify", `${options.base}^{commit}`]).trim();
  const baseSdk = expoSdkMajor(rootDir, base, appDir);
  const defaultMain = resolveDefaultMainRef(rootDir);
  const mainSdk = expoSdkMajor(rootDir, defaultMain, appDir);
  const expectedSourceRef =
    baseSdk !== null && mainSdk !== null && baseSdk !== mainSdk
      ? `origin/release/sdk${baseSdk}-ota`
      : defaultMain;
  const headRef = options.head ?? expectedSourceRef;

  if (!refExists(rootDir, headRef)) {
    const err = new Error(`${headRef} does not exist. Fetch remotes or pass --head <ref>.`);
    err.exitCode = 3;
    throw err;
  }

  const head = git(rootDir, ["rev-parse", "--verify", `${headRef}^{commit}`]).trim();
  const headSdk = expoSdkMajor(rootDir, head, appDir);
  if (baseSdk !== null && headSdk !== null && baseSdk !== headSdk) {
    const err = new Error(
      `Expo SDK mismatch: baseline ${base.slice(0, 8)} is on SDK ${baseSdk} but ${headRef} is on SDK ${headSdk}. ` +
        `Live binaries only run SDK ${baseSdk} JS; target a SDK ${baseSdk} source branch (e.g. ${expectedSourceRef}).`,
    );
    err.exitCode = 3;
    throw err;
  }

  const nativePackages = new Set([
    ...localNativePackagePaths(rootDir, base),
    ...localNativePackagePaths(rootDir, head),
  ]);
  const entries = git(rootDir, ["diff", "--no-renames", "--name-status", base, head])
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [status, file] = line.split("\t");
      return { status, file, ...classify(file, appDir, nativePackages) };
    });

  const commitCount = Number(git(rootDir, ["rev-list", "--count", `${base}..${head}`]).trim());
  const lockChanged = entries.some(
    (entry) => entry.kind === "lock" || (appDir === "." && entry.file === "package.json"),
  );

  const restore = [];
  const kept = [];
  const review = [];
  const appLines = [];
  const patchLines = [];
  const nativeLines = [];

  for (const entry of entries.filter((item) => item.kind === "app-runtime" || item.kind === "app-bundle")) {
    if (entry.kind === "app-runtime") {
      restore.push(entry.file);
      appLines.push(`${entry.status} ${entry.file} -> restore (native build or fingerprint input)`);
    } else {
      review.push(`${entry.file} (bundle config; ships with update)`);
      appLines.push(`${entry.status} ${entry.file} -> review (bundle config, not a runtime input)`);
    }
  }

  for (const entry of entries.filter((item) => item.kind === "patch")) {
    const before = patchSections(showFile(rootDir, base, entry.file));
    const after = patchSections(showFile(rootDir, head, entry.file));
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
      (file) => before.get(file) !== after.get(file),
    );
    const native = changed.filter(isNativeFile);
    const name = patchPackageName(entry.file);
    const shortList = (files) => files.map((f) => f.replace(/^node_modules\/(@[^/]+\/)?[^/]+\//, "")).join(", ");
    if (native.length > 0 || lockChanged) {
      restore.push(entry.file);
      const reason = native.length > 0 ? `native: ${shortList(native)}` : "lockfile changed";
      patchLines.push(`${entry.status} ${entry.file} (${name}) ${reason} -> restore`);
    } else {
      kept.push(`${entry.file} (JS-only patch: ${shortList(changed)})`);
      patchLines.push(`${entry.status} ${entry.file} (${name}) JS only: ${shortList(changed)} -> keep`);
    }
  }

  const changedNativePackages = new Map();
  for (const entry of entries) {
    if (entry.kind === "local-native") {
      changedNativePackages.set(entry.pkgDir, (changedNativePackages.get(entry.pkgDir) ?? 0) + 1);
    } else if (entry.kind === "plugin" || entry.kind === "fingerprint" || entry.kind === "other-native") {
      restore.push(entry.file);
      nativeLines.push(`${entry.status} ${entry.file} -> restore (${entry.kind})`);
    } else if (entry.kind === "package-manifest") {
      if (lockChanged) {
        restore.push(entry.file);
        nativeLines.push(`${entry.status} ${entry.file} -> restore (workspace manifest)`);
      } else {
        review.push(`${entry.file} (workspace manifest; lockfile unchanged)`);
        nativeLines.push(`${entry.status} ${entry.file} -> review (lockfile unchanged)`);
      }
    } else if (entry.kind === "lock") {
      restore.push(entry.file);
      nativeLines.push(`${entry.status} ${entry.file} -> restore (lockfile/workspace)`);
    } else if (entry.kind === "build-only") {
      kept.push(`${entry.file} (build archive only)`);
    }
  }

  for (const [pkgDir, count] of changedNativePackages) {
    restore.push(pkgDir);
    const state =
      showFile(rootDir, base, `${pkgDir}/package.json`) === null
        ? "added after baseline, removed by restore"
        : "changed";
    nativeLines.push(`${pkgDir} (${count} file(s), ${state}) -> restore whole local native module`);
  }

  const otherApps = entries.filter((entry) => entry.kind === "other-app");
  for (const entry of otherApps) {
    if (lockChanged && path.posix.basename(entry.file) === "package.json") restore.push(entry.file);
    else kept.push(`${entry.file} (other app; not in this app's runtime)`);
  }

  const nativeAccess = nativeAccessChanges(rootDir, base, head, appDir);
  const beforePkgs = importedPackages(rootDir, base, appDir);
  const afterPkgs = importedPackages(rootDir, head, appDir);
  const addedPackages = [...afterPkgs].filter((n) => !beforePkgs.has(n)).sort();
  const removedPackages = [...beforePkgs].filter((n) => !afterPkgs.has(n)).sort();
  const restoreList = [...new Set(restore)].sort();

  return {
    app: appName,
    appDir,
    base,
    head,
    headRef,
    baseSdk,
    headSdk,
    commitCount,
    totalFiles: entries.length,
    lockChanged,
    sections: {
      appLines,
      patchLines,
      nativeLines,
      otherApps: otherApps.map((e) => `${e.status} ${e.file}`),
      nativeAccess,
      importedPackages: {
        baseCount: beforePkgs.size,
        headCount: afterPkgs.size,
        added: addedPackages,
        removed: removedPackages,
      },
    },
    restoreList,
    kept,
    review,
  };
}

export function formatScanReport(result) {
  const out = [];
  const section = (title, lines) => {
    out.push(`\n== ${title}`);
    for (const line of lines.length ? lines : ["(none)"]) out.push(`  ${line}`);
  };
  out.push(
    `== OTA scan: ${result.app} (${result.appDir}) ${result.base.slice(0, 8)}..${result.head.slice(0, 8)} (${result.commitCount} commits, ${result.totalFiles} files)`,
  );
  out.push(`JS source: ${result.headRef} (Expo SDK ${result.headSdk ?? "?"}; baseline SDK ${result.baseSdk ?? "?"})`);
  out.push(
    result.lockChanged
      ? "lockfile/workspace: CHANGED (restore every workspace manifest and lockfile)"
      : "lockfile/workspace: unchanged",
  );
  section(`target app (${result.appDir})`, result.sections.appLines);
  section("patches (changed sections)", result.sections.patchLines);
  section("plugins, fingerprint, lockfile, workspace manifests, local native modules", result.sections.nativeLines);
  if (result.appDir !== ".") {
    section("other apps", result.sections.otherApps);
  }
  section("JS native module access changed (tests excluded)", result.sections.nativeAccess);
  section("imported packages diff", [
    `base ${result.sections.importedPackages.baseCount}, head ${result.sections.importedPackages.headCount}`,
    `added: ${result.sections.importedPackages.added.join(", ") || "(none)"}`,
    `removed: ${result.sections.importedPackages.removed.join(", ") || "(none)"}`,
  ]);
  section(`proposed restore list (${result.restoreList.length}; baseline = ${result.base.slice(0, 8)})`, result.restoreList);
  section("kept on purpose", result.kept);
  section("review by hand", result.review);
  return `${out.join("\n")}\n`;
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "-h" || flag === "--help") return { help: true };
    if (flag === "--json") {
      options.json = true;
      continue;
    }
    if (!["--app", "--app-dir", "--base", "--head", "--root", "--write-restore-list"].includes(flag)) {
      throw new Error(`Unknown argument: ${flag}`);
    }
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`Missing value for ${flag}`);
    options[flag.slice(2)] = value;
    i += 1;
  }
  return options;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(
        "Usage: node scan-native-changes.mjs --base <commit> [--head <ref>] [--app <name> | --app-dir <dir>] [--root <dir>] [--write-restore-list <file>] [--json]",
      );
      process.exit(0);
    }
    if (!options.base) {
      console.error("Missing required --base <commit>");
      process.exit(2);
    }
    const result = scanOtaChanges(options);
    if (options["write-restore-list"]) {
      fs.writeFileSync(options["write-restore-list"], result.restoreList.map((f) => `${f}\n`).join(""), "utf8");
    }
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      process.stdout.write(formatScanReport(result));
      if (options["write-restore-list"]) {
        console.log(`\nWrote ${result.restoreList.length} path(s) to ${options["write-restore-list"]}`);
      }
    }
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(err.exitCode ?? 2);
  }
}
