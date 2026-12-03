#!/usr/bin/env node
/**
 * Read-only review scope collector for React Native & Expo repositories.
 *
 * Supports single-app and monorepo layouts, Expo CNG and bare RN native
 * boundaries, Claude Code session transcript discovery, explicit session
 * file lists (Codex / Gemini / Cursor), and safe out-of-repo materialization
 * for staged and branch/PR reviews.
 *
 * Zero external dependencies. Never mutates the repository.
 */

import { execFileSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

const MODES = new Set(["changed", "staged", "branch", "all", "path", "session"]);
const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "NotebookEdit", "Write"]);

const REVIEW_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".patch",
  ".svg",
  ".webp",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".ttf",
  ".otf",
  ".yaml",
  ".yml",
  ".kt",
  ".kts",
  ".java",
  ".swift",
  ".m",
  ".mm",
  ".h",
  ".c",
  ".cpp",
  ".gradle",
  ".properties",
  ".pro",
  ".xml",
  ".plist",
  ".entitlements",
  ".podspec",
  ".xcconfig",
  ".xcprivacy",
  ".strings",
  ".stringsdict",
  ".storyboard",
  ".xib",
]);

const ROOT_FILES = new Set([
  ".dependency-cruiser.cjs",
  ".npmrc",
  "App.js",
  "App.jsx",
  "App.ts",
  "App.tsx",
  "app.json",
  "bun.lock",
  "bun.lockb",
  "eas.json",
  "index.js",
  "index.ts",
  "index.tsx",
  "package-lock.json",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.json",
  "yarn.lock",
]);

const DEFAULT_REVIEW_PREFIXES = [
  "apps/",
  "packages/",
  "patches/",
  "plugins/",
  "scripts/",
  "src/",
  "app/",
  "components/",
  "features/",
  "screens/",
  "hooks/",
  "navigation/",
  "services/",
  "store/",
  "stores/",
  "state/",
  "lib/",
  "utils/",
  "theme/",
  "constants/",
  "assets/",
  "i18n/",
  "locales/",
  "modules/",
  "ios/",
  "android/",
];

const EXCLUDED_SEGMENTS = [
  "/.cxx/",
  "/.expo/",
  "/.git/",
  "/.gradle/",
  "/Pods/",
  "/build/",
  "/coverage/",
  "/dist/",
  "/node_modules/",
];

function git(args, { allowFailure = false } = {}) {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", allowFailure ? "ignore" : "pipe"],
    });
  } catch (error) {
    if (allowFailure) {
      return "";
    }
    const stderr = error?.stderr?.toString().trim();
    throw new Error(stderr || `git ${args.join(" ")} failed`);
  }
}

function normalizePath(filePath) {
  return filePath.replaceAll("\\", "/").replace(/^\.\/+/, "");
}

function globDirPatternToRegex(pattern) {
  const cleaned = normalizePath(pattern).replace(/\/+$/, "");
  const escaped = cleaned
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, ".*")
    .replace(/\*/g, "[^/]+");
  return new RegExp(`^${escaped}(?:/|$)`);
}

function loadRepoReviewConfig(root) {
  const configPath = path.join(root, ".agents", "rn-skills.json");
  let config = null;
  if (existsSync(configPath)) {
    try {
      config = JSON.parse(readFileSync(configPath, "utf8"));
    } catch {
      config = null;
    }
  }

  const includePrefixes =
    Array.isArray(config?.review?.includePrefixes) && config.review.includePrefixes.length > 0
      ? config.review.includePrefixes.map((p) => {
          const norm = normalizePath(p);
          return norm.endsWith("/") ? norm : `${norm}/`;
        })
      : DEFAULT_REVIEW_PREFIXES;

  let managedNativeDirs;
  if (Array.isArray(config?.managedNativeDirs)) {
    managedNativeDirs = config.managedNativeDirs;
  } else {
    // Default: exclude monorepo prebuild outputs under apps/*/{ios,android};
    // also exclude root ios/android only if .gitignore ignores them (Expo CNG).
    managedNativeDirs = ["apps/*/ios", "apps/*/android"];
    const giPath = path.join(root, ".gitignore");
    if (existsSync(giPath)) {
      const lines = readFileSync(giPath, "utf8")
        .split(/\r?\n/)
        .map((l) => l.trim());
      if (lines.some((l) => l === "/ios" || l === "/ios/" || l === "ios/" || l === "**/ios" || l === "**/ios/")) {
        managedNativeDirs.push("ios");
      }
      if (lines.some((l) => l === "/android" || l === "/android/" || l === "android/" || l === "**/android" || l === "**/android/")) {
        managedNativeDirs.push("android");
      }
    }
  }

  const managedNativeRegexes = managedNativeDirs.map(globDirPatternToRegex);
  const excludeRegexes = Array.isArray(config?.review?.excludePatterns)
    ? config.review.excludePatterns
        .filter((p) => typeof p === "string" && p.trim())
        .map((p) => new RegExp(p))
    : [];

  return { includePrefixes, managedNativeRegexes, excludeRegexes };
}

function createReviewFilter(repoConfig) {
  return function isReviewable(filePath) {
    const normalized = normalizePath(filePath);
    const wrapped = `/${normalized}/`;

    if (
      repoConfig.managedNativeRegexes.some((re) => re.test(normalized)) ||
      EXCLUDED_SEGMENTS.some((segment) => wrapped.includes(segment)) ||
      repoConfig.excludeRegexes.some((re) => re.test(normalized))
    ) {
      return false;
    }

    if (
      ROOT_FILES.has(normalized) ||
      /^tsconfig(?:\.[^/]+)?\.json$/.test(normalized) ||
      /^[^/]+\.config\.(?:js|cjs|mjs|ts)$/.test(normalized)
    ) {
      return true;
    }

    if (!repoConfig.includePrefixes.some((prefix) => normalized.startsWith(prefix))) {
      return false;
    }

    const baseName = path.posix.basename(normalized);
    if (baseName === "Podfile" || baseName === "Gemfile") {
      return true;
    }

    return REVIEW_EXTENSIONS.has(path.posix.extname(normalized).toLowerCase());
  };
}

function parseNameStatus(output) {
  const parts = output.split("\0");
  if (parts.at(-1) === "") {
    parts.pop();
  }

  const files = [];
  for (let index = 0; index < parts.length; ) {
    const status = parts[index++];
    if (!status) {
      continue;
    }

    const kind = status[0];
    if (kind === "R" || kind === "C") {
      const oldPath = normalizePath(parts[index++] ?? "");
      const filePath = normalizePath(parts[index++] ?? "");
      files.push({ status, path: filePath, oldPath });
      continue;
    }

    const filePath = normalizePath(parts[index++] ?? "");
    files.push({ status, path: filePath });
  }

  return files;
}

function parseNullPaths(output) {
  return output
    .split("\0")
    .filter(Boolean)
    .map(normalizePath);
}

function verifyRef(ref) {
  return Boolean(
    git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
      allowFailure: true,
    }),
  );
}

function resolveBranchBase(requestedBase) {
  if (requestedBase) {
    if (!verifyRef(requestedBase)) {
      throw new Error(`Cannot resolve branch base: ${requestedBase}`);
    }
    return requestedBase;
  }

  for (const candidate of ["origin/main", "main", "origin/master", "master"]) {
    if (verifyRef(candidate)) {
      return candidate;
    }
  }

  throw new Error("Cannot resolve branch base. Pass --base <ref>.");
}

function resolveBranchHead(requestedHead) {
  if (!requestedHead) {
    return "HEAD";
  }
  if (!verifyRef(requestedHead)) {
    throw new Error(`Cannot resolve branch head: ${requestedHead}`);
  }
  return requestedHead;
}

function parseArgs(argv) {
  let mode = "changed";
  let target;
  let base;
  let head;
  let materialize;
  let filesFrom;
  let useTranscript = true;
  const transcripts = [];
  const positional = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--base" || arg === "--head" || arg === "--materialize") {
      const value = argv[index + 1];
      index += 1;
      if (!value) {
        throw new Error(
          arg === "--materialize"
            ? "--materialize requires a directory."
            : `${arg} requires a git ref.`,
        );
      }
      if (arg === "--base") base = value;
      else if (arg === "--head") head = value;
      else materialize = value;
      continue;
    }
    if (arg === "--files-from" || arg === "--transcript") {
      const value = argv[index + 1];
      index += 1;
      if (!value) {
        throw new Error(`${arg} requires a file.`);
      }
      if (arg === "--files-from") filesFrom = value;
      else transcripts.push(value);
      continue;
    }
    if (arg === "--no-transcript") {
      useTranscript = false;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      return { help: true };
    }
    positional.push(arg);
  }

  if (positional.length > 0 && MODES.has(positional[0])) {
    mode = positional.shift();
  } else if (positional.length > 0) {
    mode = "path";
  }

  if (mode === "path") {
    target = positional.shift();
    if (!target) {
      throw new Error("path mode requires a file or directory.");
    }
  }
  const sessionFiles = mode === "session" ? positional.splice(0) : [];

  if (positional.length > 0) {
    throw new Error(`Unexpected arguments: ${positional.join(" ")}`);
  }
  if ((base || head) && mode !== "branch") {
    throw new Error("--base and --head are only valid in branch mode.");
  }
  if (materialize && mode !== "branch" && mode !== "staged") {
    throw new Error("--materialize is only valid in branch and staged modes.");
  }
  if ((filesFrom || transcripts.length > 0 || !useTranscript) && mode !== "session") {
    throw new Error(
      "--files-from, --transcript and --no-transcript are only valid in session mode.",
    );
  }

  return {
    mode,
    target,
    base,
    head,
    materialize,
    sessionFiles,
    filesFrom,
    transcripts,
    useTranscript,
    help: false,
  };
}

function isAncestor(ancestor, descendant) {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", ancestor, descendant], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

function branchWarnings(base, head) {
  const baseOid = git(["rev-parse", `${base}^{commit}`]).trim();
  const headOid = git(["rev-parse", `${head}^{commit}`]).trim();
  if (baseOid !== headOid && isAncestor(headOid, baseOid)) {
    return [
      `${head} is already contained in ${base}, so ${base}...${head} is empty. ` +
        "For a merged PR use --base <mergeCommit>^1 --head <mergeCommit>.",
    ];
  }
  return [];
}

function resolveMaterializeRoot(directory, invocationCwd, root) {
  const absolute = path.resolve(invocationCwd, directory);
  let existing = absolute;
  while (!existsSync(existing)) {
    existing = path.dirname(existing);
  }
  const resolved = path.join(
    realpathSync(existing),
    path.relative(existing, absolute),
  );
  const relative = path.relative(realpathSync(root), resolved);
  if (
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  ) {
    throw new Error(
      `--materialize directory must be outside the repository: ${directory}`,
    );
  }
  mkdirSync(resolved, { recursive: true });
  return resolved;
}

function materializeFile(file, mode, head, materializeRoot) {
  const spec = mode === "staged" ? `:${file.path}` : `${head}:${file.path}`;
  const contents = execFileSync("git", ["show", spec], {
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const destination = path.join(materializeRoot, file.path);
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, contents);
  return destination;
}

function resolveReviewTarget(target, root) {
  const absoluteTarget = path.resolve(root, target);
  if (!existsSync(absoluteTarget)) {
    throw new Error(`Review path does not exist: ${target}`);
  }
  const relativeTarget = path.relative(realpathSync(root), realpathSync(absoluteTarget));
  if (
    relativeTarget === ".." ||
    relativeTarget.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeTarget)
  ) {
    throw new Error(`Review path must be inside the repository: ${target}`);
  }
  const stats = statSync(absoluteTarget);
  if (!stats.isFile() && !stats.isDirectory()) {
    throw new Error(`Review path must be a file or directory: ${target}`);
  }
  return normalizePath(relativeTarget) || ".";
}

function forEachLine(filePath, callback) {
  const descriptor = openSync(filePath, "r");
  const buffer = Buffer.alloc(1024 * 1024);
  let pieces = [];
  try {
    for (let read = readSync(descriptor, buffer); read > 0; read = readSync(descriptor, buffer)) {
      let start = 0;
      for (
        let newline = buffer.indexOf(10, start);
        newline !== -1 && newline < read;
        newline = buffer.indexOf(10, start)
      ) {
        pieces.push(buffer.subarray(start, newline));
        callback(Buffer.concat(pieces).toString("utf8"));
        pieces = [];
        start = newline + 1;
      }
      if (start < read) {
        pieces.push(Buffer.from(buffer.subarray(start, read)));
      }
    }
    if (pieces.length > 0) {
      callback(Buffer.concat(pieces).toString("utf8"));
    }
  } finally {
    closeSync(descriptor);
  }
}

function claudeSessionTranscripts(sessionId) {
  const projects = path.join(
    process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"),
    "projects",
  );
  if (!/^[\w-]+$/.test(sessionId) || !existsSync(projects)) {
    return [];
  }
  const transcripts = [];
  for (const project of readdirSync(projects)) {
    const main = path.join(projects, project, `${sessionId}.jsonl`);
    if (existsSync(main)) {
      transcripts.push(main);
    }
    const subagents = path.join(projects, project, sessionId, "subagents");
    if (existsSync(subagents)) {
      for (const name of readdirSync(subagents).sort()) {
        if (name.endsWith(".jsonl")) {
          transcripts.push(path.join(subagents, name));
        }
      }
    }
  }
  return transcripts;
}

function transcriptEditedFiles(transcript) {
  const edits = [];
  forEachLine(transcript, (line) => {
    if (!line.includes('"tool_use"') && !line.includes('"file-history-snapshot"')) {
      return;
    }
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      return;
    }
    for (const file of Object.keys(record.snapshot?.trackedFileBackups ?? {})) {
      edits.push({ file, cwd: record.cwd });
    }
    const content = Array.isArray(record.message?.content) ? record.message.content : [];
    for (const block of content) {
      const input =
        block?.type === "tool_use" && EDIT_TOOLS.has(block.name)
          ? block.input
          : undefined;
      const file = input?.file_path ?? input?.notebook_path;
      if (typeof file === "string" && file) {
        edits.push({ file, cwd: record.cwd });
      }
    }
  });
  return edits;
}

function repositoryPath(filePath, base, rootReal) {
  const absolute = path.resolve(base, filePath);
  let existing = absolute;
  while (!existsSync(existing)) {
    existing = path.dirname(existing);
  }
  const resolved = path.join(realpathSync(existing), path.relative(existing, absolute));
  const relative = path.relative(rootReal, resolved);
  if (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return undefined;
  }
  return normalizePath(relative.split(path.sep).join("/"));
}

function sessionFileSet(options, invocationCwd, root) {
  const rootReal = realpathSync(root);
  const warnings = [];
  const transcripts = options.transcripts.map((file) => {
    const absolute = path.resolve(invocationCwd, file);
    if (!existsSync(absolute)) {
      throw new Error(`Transcript does not exist: ${file}`);
    }
    return absolute;
  });
  const sessionId = process.env.CLAUDE_CODE_SESSION_ID;
  if (options.useTranscript && transcripts.length === 0 && sessionId) {
    transcripts.push(...claudeSessionTranscripts(sessionId));
    if (transcripts.length === 0) {
      warnings.push(
        "CLAUDE_CODE_SESSION_ID is set but its transcript was not found; only the listed files are in scope.",
      );
    }
  }

  const files = new Set();
  for (const transcript of transcripts) {
    for (const { file, cwd } of transcriptEditedFiles(transcript)) {
      const relative = repositoryPath(file, cwd || root, rootReal);
      if (relative && !relative.startsWith(".claude/worktrees/")) {
        files.add(relative);
      }
    }
  }
  const listed = [...options.sessionFiles];
  if (options.filesFrom) {
    listed.push(
      ...readFileSync(path.resolve(invocationCwd, options.filesFrom), "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#")),
    );
  }
  const directories = new Set();
  for (const file of listed) {
    const relative = repositoryPath(file, root, rootReal);
    if (!relative) {
      throw new Error(`Session file must be inside the repository: ${file}`);
    }
    const absolute = path.join(root, relative);
    if (existsSync(absolute) && statSync(absolute).isDirectory()) {
      directories.add(relative);
    } else {
      files.add(relative);
    }
  }

  if (files.size === 0 && directories.size === 0) {
    throw new Error(
      "session mode found no files for this session. Run inside a Claude Code session or pass the files this session changed.",
    );
  }
  return { files, directories, transcripts, listed: listed.length, warnings };
}

function collectFiles(mode, target, range) {
  if (mode === "changed") {
    const changed = parseNameStatus(
      git(["diff", "--name-status", "-z", "-M", "HEAD", "--"]),
    );
    const untracked = parseNullPaths(
      git(["ls-files", "--others", "--exclude-standard", "-z", "--"]),
    ).map((filePath) => ({ status: "?", path: filePath }));
    return [...changed, ...untracked];
  }

  if (mode === "staged") {
    return parseNameStatus(
      git(["diff", "--cached", "--name-status", "-z", "-M", "--"]),
    );
  }

  if (mode === "branch") {
    return parseNameStatus(
      git(["diff", "--name-status", "-z", "-M", range, "--"]),
    );
  }

  const pathspec = mode === "path" ? [`:(literal)${target}`] : [];
  const tracked = parseNullPaths(git(["ls-files", "-z", "--", ...pathspec])).map(
    (filePath) => ({ status: "P", path: filePath }),
  );
  const untracked = parseNullPaths(
    git([
      "ls-files",
      "--others",
      "--exclude-standard",
      "-z",
      "--",
      ...pathspec,
    ]),
  ).map((filePath) => ({ status: "?", path: filePath }));
  return [...tracked, ...untracked];
}

function lineCount(filePath) {
  if (!existsSync(filePath)) return 0;
  const contents = readFileSync(filePath, "utf8");
  if (contents.length === 0) return 0;
  return contents.split(/\r?\n/).length - (contents.endsWith("\n") ? 1 : 0);
}

function isBinaryFile(filePath) {
  if (!existsSync(filePath)) return false;
  return readFileSync(filePath).includes(0);
}

function parseHunks(diff) {
  const hunks = [];
  const pattern = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: (.*))?$/gm;
  let match;
  while ((match = pattern.exec(diff)) !== null) {
    hunks.push({
      oldStart: Number(match[1]),
      oldLines: match[2] === undefined ? 1 : Number(match[2]),
      newStart: Number(match[3]),
      newLines: match[4] === undefined ? 1 : Number(match[4]),
      context: match[5] || undefined,
    });
  }
  return hunks;
}

function diffForFile(file, mode, range) {
  const paths = file.oldPath ? [file.oldPath, file.path] : [file.path];
  if (mode === "changed") {
    return git(["diff", "--unified=0", "--no-color", "HEAD", "--", ...paths]);
  }
  if (mode === "staged") {
    return git(["diff", "--cached", "--unified=0", "--no-color", "--", ...paths]);
  }
  if (mode === "branch") {
    return git(["diff", "--unified=0", "--no-color", range, "--", ...paths]);
  }
  return "";
}

function addScopeMetadata(file, mode, range) {
  const kind = file.status[0];
  const deleted = kind === "D";
  const untracked = file.status === "?";
  const wholeFile = untracked || mode === "all" || mode === "path";
  let hunks = [];
  let binary = false;

  if (wholeFile && !deleted) {
    binary = isBinaryFile(file.path);
    if (!binary) {
      const lines = lineCount(file.path);
      hunks = lines > 0 ? [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lines }] : [];
    }
  } else {
    const diff = diffForFile(file, mode, range);
    hunks = parseHunks(diff);
    binary = /Binary files|GIT binary patch/.test(diff);
  }

  return {
    status: file.status,
    path: file.path,
    ...(file.oldPath ? { oldPath: file.oldPath } : {}),
    deleted,
    untracked,
    binary,
    hunks,
  };
}

function uniqueReviewableFiles(files, isReviewable) {
  const byPath = new Map();
  for (const file of files) {
    if (!isReviewable(file.path) && !(file.oldPath && isReviewable(file.oldPath))) {
      continue;
    }
    byPath.set(file.path, file);
  }
  return [...byPath.values()].sort((left, right) => left.path.localeCompare(right.path));
}

function linePolicyFor(mode) {
  if (mode === "all" || mode === "path") {
    return "Review complete current files, including existing defects. Anchor findings to the smallest relevant source range; no diff is required.";
  }
  const shared =
    mode === "session"
      ? " A file may also hold another session's uncommitted hunks; review the hunks this session wrote and say when a file was shared."
      : "";
  return `Review defects introduced by the selected changes. Hunks include old and new ranges.${shared} Anchor deleted-code findings to the nearest surviving changed line; use a file-level finding when no line survives.`;
}

function printHelp() {
  process.stdout.write(
    [
      "Usage:",
      "  collect-review-scope.mjs [changed|staged|branch|all]",
      "  collect-review-scope.mjs branch [--base <ref>] [--head <ref>] [--materialize <dir>]",
      "  collect-review-scope.mjs staged [--materialize <dir>]",
      "  collect-review-scope.mjs session [<file>...] [--files-from <list>] [--transcript <jsonl>] [--no-transcript]",
      "  collect-review-scope.mjs path <file-or-directory>",
      "  collect-review-scope.mjs <file-or-directory>",
      "Reads optional .agents/rn-skills.json for review.includePrefixes, managedNativeDirs, and review.excludePatterns.",
      "",
    ].join("\n"),
  );
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    process.exit(0);
  }

  const invocationCwd = process.cwd();
  const root = git(["rev-parse", "--show-toplevel"]).trim();
  process.chdir(root);
  const repoConfig = loadRepoReviewConfig(root);
  const isReviewable = createReviewFilter(repoConfig);

  const target = options.mode === "path" ? resolveReviewTarget(options.target, root) : undefined;
  const branchBase = options.mode === "branch" ? resolveBranchBase(options.base) : undefined;
  const branchHead = options.mode === "branch" ? resolveBranchHead(options.head) : undefined;
  const range = branchBase ? `${branchBase}...${branchHead}` : undefined;
  const warnings = branchBase ? branchWarnings(branchBase, branchHead) : [];
  const materializeRoot = options.materialize
    ? resolveMaterializeRoot(options.materialize, invocationCwd, root)
    : undefined;

  const collectMode = options.mode === "session" ? "changed" : options.mode;
  const session =
    options.mode === "session" ? sessionFileSet(options, invocationCwd, root) : undefined;
  const collected = collectFiles(collectMode, target, range);
  const inSession = (filePath) =>
    session.files.has(filePath) ||
    [...session.directories].some((directory) => filePath.startsWith(`${directory}/`));
  const selected = session
    ? collected.filter(
        (file) =>
          inSession(file.path) || (file.oldPath !== undefined && inSession(file.oldPath)),
      )
    : collected;
  const files = uniqueReviewableFiles(selected, isReviewable).map((file) => {
    const scoped = addScopeMetadata(file, collectMode, range);
    if (materializeRoot && !scoped.deleted) {
      scoped.materializedPath = materializeFile(file, options.mode, branchHead, materializeRoot);
    }
    return scoped;
  });
  if (options.mode === "path" && files.length === 0) {
    throw new Error(
      `No reviewable files found under path: ${target}. The target may be empty, ignored, generated, or unsupported.`,
    );
  }

  let sessionSummary;
  if (session) {
    const changedPaths = new Set(
      collected.flatMap((file) => (file.oldPath ? [file.path, file.oldPath] : [file.path])),
    );
    const selectedFiles = new Set(selected);
    sessionSummary = {
      transcripts: session.transcripts,
      listed: session.listed,
      files: [...session.files].sort(),
      ...(session.directories.size > 0 ? { directories: [...session.directories].sort() } : {}),
      unchanged: [...session.files].filter((file) => !changedPaths.has(file)).sort(),
      otherChanged: uniqueReviewableFiles(
        collected.filter((file) => !selectedFiles.has(file)),
        isReviewable,
      ).map((file) => file.path),
    };
    warnings.push(...session.warnings);
    if (files.length === 0) {
      warnings.push(
        "None of this session's files has uncommitted reviewable changes. If the work was already committed, review those commits with branch --base <commit> --head HEAD.",
      );
    }
  }

  process.stdout.write(
    `${JSON.stringify(
      {
        mode: options.mode,
        root,
        ...(branchBase ? { base: branchBase, head: branchHead } : {}),
        ...(target ? { target } : {}),
        ...(warnings.length > 0 ? { warnings } : {}),
        ...(materializeRoot ? { materializedRoot: materializeRoot } : {}),
        ...(sessionSummary ? { session: sessionSummary } : {}),
        linePolicy: linePolicyFor(options.mode),
        files,
      },
      null,
      2,
    )}\n`,
  );
} catch (error) {
  process.stderr.write(`collect-review-scope: ${error.message}\n`);
  process.exitCode = 1;
}
