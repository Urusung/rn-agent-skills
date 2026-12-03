import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const helper = fileURLToPath(new URL("./collect-review-scope.mjs", import.meta.url));
const nativeFiles = [
  "packages/native-audio-focus/android/build.gradle",
  "packages/native-audio-focus/android/src/main/AndroidManifest.xml",
  "packages/native-audio-focus/android/src/main/Module.kt",
  "packages/native-audio-focus/android/src/main/Tracker.java",
  "packages/native-audio-focus/ios/Module.swift",
  "packages/native-audio-focus/ios/Module.podspec",
  "packages/native-billing-bridge/android/proguard-rules.pro",
  "plugins/app-switcher-splash/AppSwitcherSplash.java",
  "plugins/app-switcher-splash/AppSwitcherSplash.swift",
  "plugins/home-widgets/android/res/layout/widget.xml",
  "plugins/home-widgets/ios/Widget/Info.plist",
  "plugins/home-widgets/ios/Widget/Widget.entitlements",
  "plugins/home-widgets/ios/Widget/en.lproj/Localizable.strings",
  "plugins/home-widgets/ios/Widget/Assets.xcassets/Contents.json",
];
const binaryAsset = "plugins/home-widgets/android/res/drawable/icon.png";
const generatedFiles = [
  "apps/consumer/android/app/src/main/Module.kt",
  "apps/consumer/ios/AppDelegate.swift",
  "apps/studio/android/app/src/main/AndroidManifest.xml",
  "apps/studio/ios/Assets.xcassets/Contents.json",
  "packages/native-audio-focus/android/build/generated/Module.java",
  "packages/native-audio-focus/android/.gradle/cache.json",
  "packages/native-audio-focus/android/.cxx/cache.json",
  "plugins/home-widgets/ios/build/Contents.json",
];

function fixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "rn-review-scope-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const write = (file, contents = "source\n") => {
    const absolutePath = path.join(root, file);
    mkdirSync(path.dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, contents);
  };
  const commit = () => {
    git("add", ".");
    git("commit", "--allow-empty", "-qm", "Fixture");
    return git("rev-parse", "HEAD");
  };
  const runWith = (env, ...args) =>
    spawnSync(process.execPath, [helper, ...args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...env },
    });
  const collectWith = (env, ...args) => {
    const result = runWith(env, ...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    return JSON.parse(result.stdout);
  };
  const run = (...args) => runWith({}, ...args);
  const collect = (...args) => collectWith({}, ...args);
  git("init", "-q");
  git("config", "user.email", "rn-review-scope@example.invalid");
  git("config", "user.name", "RN review scope fixture");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", path.join(root, "disabled-hooks"));
  return { root, git, write, commit, run, collect, runWith, collectWith };
}

function claudeConfig(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "rn-review-claude-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const transcript = (sessionId, records, subagent) => {
    const project = path.join(directory, "projects", "-fixture-project");
    const file = subagent
      ? path.join(project, sessionId, "subagents", `${subagent}.jsonl`)
      : path.join(project, `${sessionId}.jsonl`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${records.map((record) => JSON.stringify(record)).join("\n")}\n`);
    return file;
  };
  return { directory, transcript };
}

function toolUse(cwd, name, input) {
  return { type: "assistant", cwd, message: { content: [{ type: "tool_use", name, input }] } };
}

function assertScopeError(result, expectedMessage) {
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, expectedMessage);
}

test("all includes native source and resources but excludes generated monorepo app/build files", (t) => {
  const f = fixture(t);
  for (const file of [...nativeFiles, ...generatedFiles]) f.write(file);
  f.write(binaryAsset, Buffer.from([137, 80, 78, 71, 0, 10]));
  f.commit();
  const scope = f.collect("all");
  assert.deepEqual(
    scope.files.map((file) => file.path).sort(),
    [...nativeFiles, binaryAsset].sort(),
  );
  assert.equal(scope.files.find((file) => file.path === binaryAsset).binary, true);
  assert.deepEqual(scope.files.find((file) => file.path === nativeFiles[0]).hunks, [
    { oldStart: 0, oldLines: 0, newStart: 1, newLines: 1 },
  ]);
  assert.equal(f.git("status", "--porcelain"), "");
});

test("supports single-app bare RN native folders and respects managedNativeDirs from .agents/rn-skills.json", (t) => {
  const f = fixture(t);
  f.write("src/App.tsx", "export const App = () => null;\n");
  f.write("ios/AppDelegate.swift", "class AppDelegate {}\n");
  f.write("android/app/src/main/MainActivity.kt", "class MainActivity {}\n");
  f.commit();

  // Without managedNativeDirs or gitignored ios/android, bare RN native files stay in scope.
  const bareScope = f.collect("all");
  assert.deepEqual(
    bareScope.files.map((entry) => entry.path).sort(),
    ["android/app/src/main/MainActivity.kt", "ios/AppDelegate.swift", "src/App.tsx"],
  );

  // With Expo CNG managedNativeDirs configured, ios/ and android/ are excluded automatically.
  f.write(
    ".agents/rn-skills.json",
    JSON.stringify({ managedNativeDirs: ["ios", "android"], review: { includePrefixes: ["src/", "ios/", "android/"] } }),
  );
  const cngScope = f.collect("all");
  assert.deepEqual(
    cngScope.files.map((entry) => entry.path),
    ["src/App.tsx"],
  );
});

for (const mode of ["changed", "staged", "branch"]) {
  test(`${mode} preserves native modifications, renames, deletions and scope boundaries`, (t) => {
    const f = fixture(t);
    for (const file of [...nativeFiles, ...generatedFiles]) f.write(file, `source: ${file}\n`);
    f.write(binaryAsset, Buffer.from([0, 1, 2]));
    const base = f.commit();
    const renamed = nativeFiles[2].replace("Module.kt", "Renamed.kt");
    renameSync(path.join(f.root, nativeFiles[2]), path.join(f.root, renamed));
    rmSync(path.join(f.root, nativeFiles[4]));
    const modified = nativeFiles.filter((file) => ![nativeFiles[2], nativeFiles[4]].includes(file));
    for (const file of [...modified, ...generatedFiles]) f.write(file, "updated\n");
    f.write(binaryAsset, Buffer.from([0, 3, 4]));
    const added = "packages/native-audio-focus/ios/NewModule.swift";
    f.write(added);
    f.git("add", ".");
    if (mode === "branch") f.commit();
    const untracked = "plugins/home-widgets/ios/Widget/NewWidget.swift";
    f.write(untracked);
    const before = f.git("status", "--porcelain");
    const scope = f.collect(mode, ...(mode === "branch" ? ["--base", base] : []));
    assert.deepEqual(
      scope.files.map((file) => file.path).sort(),
      [...modified, binaryAsset, renamed, nativeFiles[4], added, ...(mode === "changed" ? [untracked] : [])].sort(),
    );
    const rename = scope.files.find((file) => file.path === renamed);
    assert.match(rename.status, /^R/);
    assert.equal(rename.oldPath, nativeFiles[2]);
    const deleted = scope.files.find((file) => file.path === nativeFiles[4]);
    assert.equal(deleted.deleted, true);
    assert.equal(deleted.hunks[0].newLines, 0);
    assert.equal(scope.files.find((file) => file.path === added).status, "A");
    assert.equal(scope.files.find((file) => file.path === binaryAsset).binary, true);
    assert.equal(f.git("status", "--porcelain"), before);
  });
}

test("path reviews an unchanged native file in full with relative and absolute input", (t) => {
  const f = fixture(t);
  f.write(nativeFiles[4], "class Module {\n  func run() {}\n}\n");
  f.commit();
  const relative = f.collect("path", nativeFiles[4]);
  const absolute = f.collect("path", path.join(f.root, nativeFiles[4]));
  assert.deepEqual(relative, absolute);
  assert.equal(relative.files.length, 1);
  assert.deepEqual(relative.files[0].hunks, [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 3 }]);
  assert.equal(f.git("status", "--porcelain"), "");
});

test("path accepts untracked native source and limits collection to the selected directory", (t) => {
  const f = fixture(t);
  f.commit();
  f.write(nativeFiles[4]);
  f.write(nativeFiles[2]);
  const scope = f.collect("path", "packages/native-audio-focus/ios");
  assert.deepEqual(scope.files.map((file) => file.path), [nativeFiles[4]]);
  assert.equal(scope.files[0].untracked, true);
});

test("path treats spaces and Git pathspec metacharacters literally", (t) => {
  const f = fixture(t);
  const file = "packages/native fixtures/[ios]/Module[1].swift";
  f.write(file);
  f.write("packages/native fixtures/i/Module1.swift");
  f.commit();
  for (const target of [file, path.dirname(file)]) {
    assert.deepEqual(f.collect("path", target).files.map((entry) => entry.path), [file]);
  }
});

test("path rejects missing, outside, empty, generated, unsupported, and ignored targets", (t) => {
  const f = fixture(t);
  f.write(".gitignore", "packages/ignored/\n");
  f.write(generatedFiles[0]);
  f.write("packages/example/notes.txt");
  f.commit();
  f.write("packages/ignored/Module.swift");
  mkdirSync(path.join(f.root, "packages/empty"), { recursive: true });

  assertScopeError(f.run("path", "packages/typo.ts"), /Review path does not exist/);
  assertScopeError(f.run("path", path.dirname(f.root)), /must be inside the repository/);
  assertScopeError(f.run("path", "packages/empty"), /No reviewable files found/);
  assertScopeError(f.run("path", "apps/consumer/android"), /No reviewable files found/);
  assertScopeError(f.run("path", "packages/example/notes.txt"), /No reviewable files found/);
  assertScopeError(f.run("path", "packages/ignored"), /No reviewable files found/);
});

test("empty changed, staged and branch scopes still succeed", (t) => {
  const f = fixture(t);
  f.write(nativeFiles[0]);
  const base = f.commit();
  for (const mode of ["changed", "staged", "branch"]) {
    const scope = f.collect(mode, ...(mode === "branch" ? ["--base", base] : []));
    assert.deepEqual(scope.files, []);
  }
});

function featureBranch(f) {
  f.write(nativeFiles[0], "base\n");
  f.write(nativeFiles[4], "removed on feature\n");
  const base = f.commit();
  const original = f.git("rev-parse", "--abbrev-ref", "HEAD");
  f.git("switch", "-q", "-c", "feature");
  f.write(nativeFiles[0], "feature\n");
  f.write(nativeFiles[5], "added on feature\n");
  rmSync(path.join(f.root, nativeFiles[4]));
  f.commit();
  f.git("switch", "-q", original);
  return { base, original };
}

function outsideDirectory(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "rn-review-materialize-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("branch --head and --materialize read another ref without checking it out", (t) => {
  const f = fixture(t);
  const { base, original } = featureBranch(f);
  const outside = outsideDirectory(t);
  const scope = f.collect("branch", "--base", base, "--head", "feature", "--materialize", outside);
  assert.equal(scope.base, base);
  assert.equal(scope.head, "feature");
  assert.equal(scope.materializedRoot, realpathSync(outside));
  const byPath = new Map(scope.files.map((file) => [file.path, file]));
  assert.equal(readFileSync(byPath.get(nativeFiles[0]).materializedPath, "utf8"), "feature\n");
  assert.equal(readFileSync(byPath.get(nativeFiles[5]).materializedPath, "utf8"), "added on feature\n");
  assert.equal(byPath.get(nativeFiles[4]).materializedPath, undefined);
  assert.equal(f.git("rev-parse", "--abbrev-ref", "HEAD"), original);

  const inside = path.join(f.root, "materialized");
  assertScopeError(
    f.run("branch", "--base", base, "--head", "feature", "--materialize", inside),
    /must be outside the repository/,
  );
  assert.equal(existsSync(inside), false);
});

test("staged --materialize reads the index, not later working tree edits", (t) => {
  const f = fixture(t);
  f.write(nativeFiles[0], "base\n");
  f.commit();
  f.write(nativeFiles[0], "staged\n");
  f.git("add", nativeFiles[0]);
  f.write(nativeFiles[0], "unstaged\n");
  const scope = f.collect("staged", "--materialize", outsideDirectory(t));
  assert.deepEqual(scope.files.map((file) => file.path), [nativeFiles[0]]);
  assert.equal(readFileSync(scope.files[0].materializedPath, "utf8"), "staged\n");
  assert.equal(readFileSync(path.join(f.root, nativeFiles[0]), "utf8"), "unstaged\n");
});

test("a merged head warns instead of returning a silent empty scope", (t) => {
  const f = fixture(t);
  f.write(nativeFiles[0], "one\n");
  f.commit();
  f.write(nativeFiles[0], "two\n");
  const merged = f.commit();
  f.write(nativeFiles[1], "later\n");
  const main = f.commit();

  const empty = f.collect("branch", "--base", main, "--head", merged);
  assert.deepEqual(empty.files, []);
  assert.match(empty.warnings[0], /already contained/);

  const pr = f.collect("branch", "--base", `${merged}^1`, "--head", merged);
  assert.deepEqual(pr.files.map((file) => file.path), [nativeFiles[0]]);
  assert.equal(pr.warnings, undefined);
});

test("session keeps Claude Code transcript edits and explicit file lists for Codex/Gemini", (t) => {
  const f = fixture(t);
  const [mine, theirs, bySubagent, restored, inSnapshot] = [0, 1, 3, 4, 5].map((i) => nativeFiles[i]);
  for (const file of [mine, theirs, bySubagent, restored, inSnapshot]) f.write(file, "base\n");
  f.commit();
  for (const file of [mine, theirs, bySubagent, inSnapshot]) f.write(file, `changed: ${file}\n`);
  const created = "packages/native-audio-focus/ios/Created.swift";
  f.write(created);
  const claude = claudeConfig(t);
  const sessionId = "11111111-2222-3333-4444-555555555555";
  claude.transcript(sessionId, [
    toolUse(f.root, "Edit", { file_path: path.join(f.root, mine), old_string: "a", new_string: "b" }),
    toolUse(f.root, "Write", { file_path: path.join(f.root, created), content: "source\n" }),
    toolUse(f.root, "Edit", { file_path: path.join(f.root, restored), old_string: "a", new_string: "b" }),
    {
      type: "file-history-snapshot",
      snapshot: { trackedFileBackups: { [path.join(f.root, inSnapshot)]: { version: 1 } } },
    },
  ]);
  claude.transcript(
    sessionId,
    [toolUse(f.root, "MultiEdit", { file_path: path.join(f.root, bySubagent), edits: [] })],
    "agent-review",
  );

  const scope = f.collectWith({ CLAUDE_CONFIG_DIR: claude.directory, CLAUDE_CODE_SESSION_ID: sessionId }, "session");
  assert.deepEqual(scope.files.map((file) => file.path).sort(), [mine, created, bySubagent, inSnapshot].sort());
  assert.deepEqual(scope.session.otherChanged, [theirs]);
  assert.deepEqual(scope.session.unchanged, [restored]);

  const list = path.join(claude.directory, "session-files.txt");
  writeFileSync(list, `# explicit list\n${theirs}\n`);
  const fromList = f.collectWith(
    { CLAUDE_CONFIG_DIR: claude.directory, CLAUDE_CODE_SESSION_ID: "ignored" },
    "session",
    "--no-transcript",
    "--files-from",
    list,
  );
  assert.deepEqual(fromList.files.map((file) => file.path), [theirs]);
});

test("rejects invalid mode combinations and missing session inputs", (t) => {
  const f = fixture(t);
  f.write(nativeFiles[0]);
  f.commit();
  const claude = claudeConfig(t);
  const env = { CLAUDE_CONFIG_DIR: claude.directory, CLAUDE_CODE_SESSION_ID: undefined };
  assertScopeError(f.runWith(env, "session"), /found no files for this session/);
  assertScopeError(f.run("changed", "--head", "HEAD"), /only valid in branch mode/);
  assertScopeError(f.run("all", "--materialize", os.tmpdir()), /only valid in branch and staged modes/);
  assertScopeError(f.run("changed", "--files-from", "files.txt"), /only valid in session mode/);
});
