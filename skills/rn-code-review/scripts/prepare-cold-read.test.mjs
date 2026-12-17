import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { buildColdReadBundle, parseColdReadArgs } from "./prepare-cold-read.mjs";

function makeRepo(t) {
  const root = mkdtempSync(path.join(tmpdir(), "rn-cold-read-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const write = (rel, body) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), body);
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "Test");
  write("src/features/auth/session.ts", "export function getSession() { return null; }\n");
  write("src/i18n/locales/en.json", '{"ok":"OK"}\n');
  git("add", ".");
  git("commit", "-qm", "initial");
  return { root, git, write };
}

test("branch bundle hides commit messages and branch names, omits generated locales, and tags boundaries", (t) => {
  const { root, git, write } = makeRepo(t);
  git("checkout", "-qb", "feat/hidden-branch-title");
  write("src/features/auth/session.ts", "export function getSession() { return fetch('/api/session'); }\n");
  write("src/i18n/locales/en.json", '{"ok":"Done"}\n');
  git("add", ".");
  git("commit", "-qm", "SECRET_AUTHOR_PROSE_MUST_NOT_LEAK");

  const bundle = buildColdReadBundle({
    mode: "branch",
    base: "main",
    head: "HEAD",
    filesFrom: null,
    maxDiffBytes: 120_000,
    cwd: root,
  });

  assert.equal(bundle.blind, true);
  assert.equal(bundle.fileCount, 1);
  assert.equal(bundle.omittedGeneratedCount, 1);
  assert.ok(bundle.boundaries.includes("api-network"));
  assert.ok(bundle.boundaries.includes("payment-auth"));
  assert.ok(bundle.boundaries.includes("export-contract"));
  assert.doesNotMatch(JSON.stringify(bundle), /SECRET_AUTHOR_PROSE_MUST_NOT_LEAK/);
  assert.doesNotMatch(JSON.stringify(bundle), /feat\/hidden-branch-title/);
});

test("changed mode includes untracked files and filters via --files-from", (t) => {
  const { root, write } = makeRepo(t);
  write("src/features/feed/card.tsx", "export const Card = () => null;\n");
  write("src/features/feed/unused.tsx", "export const Unused = () => null;\n");
  const filter = path.join(root, ".git/session-files.txt");
  writeFileSync(filter, "src/features/feed/card.tsx\n");

  const bundle = buildColdReadBundle({
    mode: "changed",
    base: null,
    head: null,
    filesFrom: filter,
    maxDiffBytes: 120_000,
    cwd: root,
  });

  assert.equal(bundle.fileCount, 1);
  assert.equal(bundle.files[0].path, "src/features/feed/card.tsx");
  assert.match(bundle.diff, /\+export const Card/);
});

test("parseColdReadArgs validates mode and branch-only flags", () => {
  assert.throws(() => parseColdReadArgs(["unknown"]), /Unsupported mode/);
  assert.throws(() => parseColdReadArgs(["changed", "--base", "main"]), /only valid with branch/);
});
