#!/usr/bin/env node
/**
 * Read-only React Native / Expo repository scanner for rn-setup.
 *
 * Detects package manager, single-app vs monorepo layout, Expo CNG vs bare RN,
 * core versions, UI/animation/state stack, real validation scripts, and
 * generates a ready-to-use `.agents/rn-skills.json` profile.
 *
 * Zero external dependencies. Never mutates files unless `--write` is passed.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const STACK_DETECTORS = {
  navigation: [
    "expo-router",
    "@react-navigation/native",
    "@react-navigation/native-stack",
    "@react-navigation/bottom-tabs",
    "@react-navigation/drawer",
    "react-native-navigation",
  ],
  animation: [
    "react-native-reanimated",
    "react-native-worklets",
    "react-native-gesture-handler",
    "expo-haptics",
    "@shopify/react-native-skia",
    "lottie-react-native",
    "moti",
  ],
  lists: ["@shopify/flash-list", "@legendapp/list"],
  images: ["expo-image", "react-native-fast-image", "react-native-nitro-image"],
  state: [
    "zustand",
    "@tanstack/react-query",
    "@reduxjs/toolkit",
    "jotai",
    "mobx",
    "recoil",
    "swr",
  ],
  keyboard: ["react-native-keyboard-controller", "react-native-keyboard-aware-scroll-view"],
  sheets: ["@gorhom/bottom-sheet", "react-native-actions-sheet", "react-native-true-sheet"],
  styling: [
    "nativewind",
    "react-native-unistyles",
    "tamagui",
    "styled-components",
    "@shopify/restyle",
    "twrnc",
  ],
  i18n: ["i18next", "react-i18next", "expo-localization", "react-intl", "lingui", "@lingui/core"],
};

const CANDIDATE_SINGLE_APP_DIRS = [
  "src",
  "app",
  "components",
  "features",
  "screens",
  "hooks",
  "navigation",
  "services",
  "store",
  "stores",
  "state",
  "lib",
  "utils",
  "theme",
  "constants",
  "assets",
  "i18n",
  "locales",
  "modules",
  "plugins",
  "patches",
];

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return "";
  }
}

function cleanVersion(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^[~^>=<\s]+/, "");
  if (!cleaned || cleaned.startsWith("workspace:") || cleaned === "*" || cleaned === "latest") {
    return null;
  }
  return cleaned;
}

export function detectPackageManager(rootDir, rootPkg) {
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

function runPrefix(packageManager) {
  if (packageManager === "npm") return "npm run";
  if (packageManager === "yarn") return "yarn";
  if (packageManager === "bun") return "bun run";
  return "pnpm run";
}

function hasWorkspaceConfig(rootDir, rootPkg) {
  if (fs.existsSync(path.join(rootDir, "pnpm-workspace.yaml"))) return true;
  if (Array.isArray(rootPkg?.workspaces) && rootPkg.workspaces.length > 0) return true;
  if (Array.isArray(rootPkg?.workspaces?.packages) && rootPkg.workspaces.packages.length > 0) return true;
  return fs.existsSync(path.join(rootDir, "apps")) && fs.existsSync(path.join(rootDir, "packages"));
}

function listImmediatePackages(baseDir) {
  if (!fs.existsSync(baseDir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const pkgDir = path.join(baseDir, entry.name);
    const pkg = readJsonSafe(path.join(pkgDir, "package.json"));
    if (pkg) {
      results.push({ dirName: entry.name, dir: pkgDir, pkg });
    }
  }
  return results.sort((a, b) => a.dirName.localeCompare(b.dirName));
}

function allDeps(pkg) {
  return {
    ...(pkg?.peerDependencies ?? {}),
    ...(pkg?.devDependencies ?? {}),
    ...(pkg?.dependencies ?? {}),
  };
}

function hasExpoConfigFile(dir) {
  for (const name of ["app.json", "app.config.js", "app.config.ts", "app.config.cjs", "app.config.mjs"]) {
    if (fs.existsSync(path.join(dir, name))) return name;
  }
  return null;
}

function gitignoreIgnoresNative(rootDir) {
  const gi = readTextSafe(path.join(rootDir, ".gitignore"));
  const lines = gi
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  const matches = (platform) =>
    lines.some(
      (l) =>
        l === `/${platform}` ||
        l === `/${platform}/` ||
        l === `${platform}/` ||
        l === platform ||
        l === `**/${platform}` ||
        l === `**/${platform}/` ||
        l === `apps/*/${platform}` ||
        l === `apps/*/${platform}/` ||
        l === `/apps/*/${platform}` ||
        l === `/apps/*/${platform}/`,
    );
  return { ios: matches("ios"), android: matches("android") };
}

function detectFramework(rootDir, layout, apps, mergedDeps) {
  const hasExpo = Boolean(mergedDeps.expo);
  const hasRn = Boolean(mergedDeps["react-native"]);
  const ignored = gitignoreIgnoresNative(rootDir);

  if (!hasExpo) {
    return hasRn ? "bare-rn" : "unknown";
  }

  const checkDirs =
    layout === "monorepo" && apps.length > 0
      ? apps.map((a) => path.join(rootDir, a.path))
      : [rootDir];

  let anyNativeExists = false;
  for (const dir of checkDirs) {
    if (fs.existsSync(path.join(dir, "ios")) || fs.existsSync(path.join(dir, "android"))) {
      anyNativeExists = true;
      break;
    }
  }

  if (ignored.ios || ignored.android) {
    return "expo-cng";
  }
  if (!anyNativeExists) {
    return "expo-cng";
  }
  return "expo-bare";
}

function detectNewArchitecture(rootDir, appDirs, rnVersion) {
  for (const dir of appDirs) {
    const appJson = readJsonSafe(path.join(dir, "app.json"));
    const flag = appJson?.expo?.newArchEnabled ?? appJson?.newArchEnabled;
    if (typeof flag === "boolean") return flag;
    const gradleProps = readTextSafe(path.join(dir, "android", "gradle.properties"));
    const match = gradleProps.match(/^newArchEnabled\s*=\s*(true|false)/m);
    if (match) return match[1] === "true";
  }
  if (rnVersion) {
    const minorMatch = rnVersion.match(/^0\.(\d+)\./);
    if (minorMatch && Number(minorMatch[1]) >= 76) return true;
  }
  return "unknown";
}

function detectReactCompiler(rootDir, appDirs, mergedDeps) {
  for (const dir of appDirs) {
    const appJson = readJsonSafe(path.join(dir, "app.json"));
    if (appJson?.expo?.experiments?.reactCompiler === true) return true;
    for (const cfgName of ["babel.config.js", "babel.config.cjs", "babel.config.mjs", "babel.config.ts"]) {
      const babelText = readTextSafe(path.join(dir, cfgName));
      if (babelText.includes("babel-plugin-react-compiler")) return true;
    }
  }
  for (const cfgName of ["babel.config.js", "babel.config.cjs", "babel.config.mjs", "babel.config.ts"]) {
    const babelText = readTextSafe(path.join(rootDir, cfgName));
    if (babelText.includes("babel-plugin-react-compiler")) return true;
  }
  return Boolean(mergedDeps["babel-plugin-react-compiler"]);
}

function pickScript(scripts, candidates, prefix) {
  if (!scripts || typeof scripts !== "object") return null;
  for (const key of candidates) {
    if (typeof scripts[key] === "string" && scripts[key].trim()) {
      return `${prefix} ${key}`;
    }
  }
  return null;
}

function detectDocs(rootDir) {
  const findFirst = (names) => names.find((n) => fs.existsSync(path.join(rootDir, n))) ?? null;
  return {
    rules: findFirst(["AGENTS.md", "CLAUDE.md", "docs/AGENTS.md"]),
    claude: findFirst(["CLAUDE.md"]),
    design: findFirst(["DESIGN.md", "docs/DESIGN.md", "docs/design-system.md"]),
  };
}

function detectMotionTokens(rootDir) {
  const candidates = [
    "src/theme/animation.ts",
    "src/theme/motion.ts",
    "src/shared/theme/animation.ts",
    "packages/shared/src/shared/theme/animation.ts",
    "packages/shared/src/theme/animation.ts",
    "packages/ui/src/theme/animation.ts",
    "theme/animation.ts",
    "constants/animation.ts",
  ];
  return candidates.find((rel) => fs.existsSync(path.join(rootDir, rel))) ?? null;
}

function detectAgentLinks(rootDir) {
  const agentsSkills = path.join(rootDir, ".agents", "skills");
  const claudeSkills = path.join(rootDir, ".claude", "skills");
  const inspect = (dir) => {
    if (!fs.existsSync(dir)) return { exists: false, skills: [] };
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() || e.isSymbolicLink())
      .map((e) => e.name)
      .sort();
    return { exists: true, skills: entries };
  };
  return {
    agentsSkillsDir: inspect(agentsSkills),
    claudeSkillsDir: inspect(claudeSkills),
  };
}

export function detectRnProject(rootDirInput) {
  const rootDir = path.resolve(rootDirInput ?? process.cwd());
  const rootPkg = readJsonSafe(path.join(rootDir, "package.json")) ?? {};
  const packageManager = detectPackageManager(rootDir, rootPkg);
  const prefix = runPrefix(packageManager);
  const isMonorepo = hasWorkspaceConfig(rootDir, rootPkg);
  const layout = isMonorepo ? "monorepo" : "single-app";

  const rootScripts = rootPkg.scripts ?? {};
  const mergedDeps = { ...allDeps(rootPkg) };
  const apps = [];
  const sharedPackages = [];

  if (isMonorepo) {
    const appEntries = listImmediatePackages(path.join(rootDir, "apps"));
    for (const entry of appEntries) {
      Object.assign(mergedDeps, allDeps(entry.pkg));
      const appScripts = entry.pkg.scripts ?? {};
      const rootAppTypecheck = rootScripts[`typecheck:${entry.dirName}`]
        ? `${prefix} typecheck:${entry.dirName}`
        : null;
      const localTypecheck = appScripts.typecheck
        ? `${packageManager === "pnpm" ? `pnpm --dir apps/${entry.dirName} run typecheck` : `${prefix} typecheck --workspace=apps/${entry.dirName}`}`
        : null;
      apps.push({
        name: entry.dirName,
        path: `apps/${entry.dirName}`,
        expoConfig: hasExpoConfigFile(entry.dir),
        typecheck: rootAppTypecheck ?? localTypecheck,
      });
    }

    const pkgEntries = listImmediatePackages(path.join(rootDir, "packages"));
    for (const entry of pkgEntries) {
      Object.assign(mergedDeps, allDeps(entry.pkg));
      sharedPackages.push(`packages/${entry.dirName}`);
    }
  } else {
    apps.push({
      name: typeof rootPkg.name === "string" && rootPkg.name ? rootPkg.name : path.basename(rootDir),
      path: ".",
      expoConfig: hasExpoConfigFile(rootDir),
      typecheck: pickScript(rootScripts, ["typecheck", "type-check", "tsc", "check-types"], prefix),
    });
  }

  const installedVersion = (pkgName) => {
    const installed = readJsonSafe(path.join(rootDir, "node_modules", pkgName, "package.json"))?.version;
    return cleanVersion(installed) ?? cleanVersion(mergedDeps[pkgName]);
  };

  const versions = {
    expo: installedVersion("expo"),
    reactNative: installedVersion("react-native"),
    react: installedVersion("react"),
    typescript: installedVersion("typescript"),
  };

  const framework = detectFramework(rootDir, layout, apps, mergedDeps);
  const appDirs = apps.map((a) => path.join(rootDir, a.path));
  const newArchitecture = detectNewArchitecture(rootDir, appDirs, versions.reactNative);
  const reactCompiler = detectReactCompiler(rootDir, appDirs, mergedDeps);

  const stack = {};
  for (const [category, packages] of Object.entries(STACK_DETECTORS)) {
    stack[category] = packages.filter((pkgName) => Boolean(mergedDeps[pkgName]));
  }
  if (stack.styling.length === 0) {
    stack.styling.push("StyleSheet");
  }
  const hasFirebase = Object.keys(mergedDeps).some((k) => k.startsWith("@react-native-firebase/"));
  const hasEas = fs.existsSync(path.join(rootDir, "eas.json")) || Boolean(mergedDeps["eas-cli"]);

  const sourceRoots = [];
  if (isMonorepo) {
    for (const candidate of ["apps", "packages", "plugins", "patches", "modules"]) {
      if (fs.existsSync(path.join(rootDir, candidate))) sourceRoots.push(candidate);
    }
  } else {
    for (const candidate of CANDIDATE_SINGLE_APP_DIRS) {
      if (fs.existsSync(path.join(rootDir, candidate))) sourceRoots.push(candidate);
    }
    if (framework === "bare-rn" || framework === "expo-bare") {
      for (const nativeDir of ["ios", "android"]) {
        if (fs.existsSync(path.join(rootDir, nativeDir))) sourceRoots.push(nativeDir);
      }
    }
  }

  const managedNativeDirs =
    framework === "expo-cng"
      ? isMonorepo
        ? ["apps/*/ios", "apps/*/android"]
        : ["ios", "android"]
      : [];

  const scripts = {
    typecheck: pickScript(rootScripts, ["typecheck", "type-check", "tsc", "check-types"], prefix),
    lint: pickScript(rootScripts, ["lint", "lint:check", "eslint", "biome:check"], prefix),
    test: pickScript(rootScripts, ["test", "test:unit", "jest", "vitest"], prefix),
    boundaries: pickScript(rootScripts, ["boundaries", "lint:boundaries", "depcruise"], prefix),
    uiCheck: pickScript(rootScripts, ["ui:check", "design-system:check", "lint:ui"], prefix),
  };

  const gaps = [];
  if (!scripts.typecheck) gaps.push("No root typecheck script detected in package.json");
  if (!scripts.lint) gaps.push("No lint script detected in package.json");
  if (!scripts.test) gaps.push("No test script detected in package.json");
  if (isMonorepo && !scripts.boundaries) gaps.push("No dependency boundary check script detected for monorepo");

  const docs = detectDocs(rootDir);
  if (!docs.rules) gaps.push("No AGENTS.md or CLAUDE.md found (offer starter AGENTS.md)");

  const patchDir = path.join(rootDir, "patches");
  const patchFiles = fs.existsSync(patchDir)
    ? fs.readdirSync(patchDir).filter((f) => f.endsWith(".patch")).sort()
    : [];

  const includePrefixes = [
    ...new Set([
      ...sourceRoots.map((d) => `${d}/`),
      ...(fs.existsSync(path.join(rootDir, "scripts")) ? ["scripts/"] : []),
    ]),
  ];

  const suggestedConfig = {
    schemaVersion: 1,
    packageManager,
    layout,
    framework,
    versions,
    newArchitecture,
    reactCompiler,
    apps: apps.map(({ name, path: appPath, typecheck }) => ({
      name,
      path: appPath,
      ...(typecheck ? { typecheck } : {}),
    })),
    ...(sharedPackages.length > 0 ? { sharedPackages } : {}),
    sourceRoots,
    managedNativeDirs,
    stack: {
      ...stack,
      firebase: hasFirebase,
      eas: hasEas,
    },
    scripts,
    docs: {
      rules: docs.rules,
      design: docs.design,
    },
    designSystem: {
      motionTokensPath: detectMotionTokens(rootDir),
    },
    review: {
      includePrefixes,
      excludePatterns: [],
      generatedLocalePatterns: ["(^|/)(locales|translations)/[^/]+\\.json$"],
      forbiddenPatterns: ["TouchableOpacity", "TouchableHighlight", "TouchableWithoutFeedback"],
    },
    commit: {
      language: "match-git-log",
      excludeFiles: ["AGENTS.md"],
      requireReviewForRn: true,
    },
    stateFile: ".agents/state/dev-loop.md",
  };

  return {
    rootDir,
    detected: {
      packageManager,
      layout,
      framework,
      versions,
      newArchitecture,
      reactCompiler,
      apps,
      sharedPackages,
      sourceRoots,
      managedNativeDirs,
      stack: { ...stack, firebase: hasFirebase, eas: hasEas },
      scripts,
      docs,
      patches: { count: patchFiles.length, files: patchFiles },
      agentLinks: detectAgentLinks(rootDir),
    },
    gaps,
    suggestedConfig,
  };
}

function parseArgs(argv) {
  const opts = {
    root: process.cwd(),
    json: false,
    configOnly: false,
    write: false,
    force: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--root" && argv[i + 1]) {
      opts.root = argv[++i];
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--config-only") {
      opts.configOnly = true;
    } else if (arg === "--write") {
      opts.write = true;
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function formatSummary(report) {
  const { detected, gaps } = report;
  const lines = [
    "# RN Project Detection Summary",
    "",
    `- Layout: ${detected.layout} (${detected.packageManager})`,
    `- Framework: ${detected.framework} (New Architecture: ${detected.newArchitecture}, React Compiler: ${detected.reactCompiler})`,
    `- Versions: expo=${detected.versions.expo ?? "none"}, react-native=${detected.versions.reactNative ?? "none"}, react=${detected.versions.react ?? "none"}, typescript=${detected.versions.typescript ?? "none"}`,
    `- Apps: ${detected.apps.map((a) => `${a.name} (${a.path})`).join(", ") || "none"}`,
    `- Managed native dirs excluded from review: ${detected.managedNativeDirs.join(", ") || "none (native dirs kept in scope)"}`,
    `- Patches: ${detected.patches.count}`,
    `- Scripts: typecheck=${detected.scripts.typecheck ?? "missing"}, lint=${detected.scripts.lint ?? "missing"}, test=${detected.scripts.test ?? "missing"}, boundaries=${detected.scripts.boundaries ?? "missing"}, uiCheck=${detected.scripts.uiCheck ?? "missing"}`,
    `- Docs: rules=${detected.docs.rules ?? "missing"}, design=${detected.docs.design ?? "missing"}`,
  ];
  if (gaps.length > 0) {
    lines.push("", "## Gaps");
    for (const gap of gaps) lines.push(`- ${gap}`);
  }
  return `${lines.join("\n")}\n`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(
        "Usage: node detect-rn-project.mjs [--root <dir>] [--json] [--config-only] [--write [--force]]\n",
      );
      process.exit(0);
    }
    const report = detectRnProject(opts.root);
    if (opts.write) {
      const target = path.join(report.rootDir, ".agents", "rn-skills.json");
      if (fs.existsSync(target) && !opts.force) {
        throw new Error(`${target} already exists. Pass --force to overwrite.`);
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `${JSON.stringify(report.suggestedConfig, null, 2)}\n`, "utf8");
      process.stderr.write(`Wrote ${target}\n`);
    }
    if (opts.configOnly) {
      process.stdout.write(`${JSON.stringify(report.suggestedConfig, null, 2)}\n`);
    } else if (opts.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(formatSummary(report));
    }
  } catch (err) {
    process.stderr.write(`detect-rn-project: ${err.message}\n`);
    process.exitCode = 1;
  }
}
