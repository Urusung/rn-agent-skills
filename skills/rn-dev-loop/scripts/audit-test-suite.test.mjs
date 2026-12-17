import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { auditTestSuite, classifyTestSource, parseAuditArgs } from "./audit-test-suite.mjs";

test("classifyTestSource separates static source-text, behavioral, runtime-harness, and mixed tests", () => {
  assert.equal(
    classifyTestSource(`import { readFileSync } from "node:fs"; test("a", () => { readFileSync("x"); });`).kind,
    "static-text-only",
  );
  assert.equal(
    classifyTestSource(`import { fn } from "../../src/utils/fn"; test("a", () => fn());`).kind,
    "behavioral",
  );
  assert.equal(
    classifyTestSource(`import { readFileSync } from "node:fs"; import { render } from "@testing-library/react-native"; test("a", () => { readFileSync("x"); render(null); });`).kind,
    "runtime-harness",
  );
  assert.equal(
    classifyTestSource(`import { readFileSync } from "node:fs"; import { fn } from "../../packages/shared/src/fn"; test("a", () => { readFileSync("x"); fn(); });`).kind,
    "mixed-import-and-fs",
  );
});

test("auditTestSuite scans repository tests and ranks static-text candidates", (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "rn-audit-tests-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, "tests"), { recursive: true });
  mkdirSync(path.join(root, "node_modules/pkg"), { recursive: true });
  writeFileSync(path.join(root, "node_modules/pkg/ignored.test.ts"), "test('skip', () => {});\n");
  writeFileSync(
    path.join(root, "tests/static.test.ts"),
    `import { readFileSync } from "node:fs";\ntest("s", () => { readFileSync("a"); });\n${"// pad\n".repeat(10)}`,
  );
  writeFileSync(
    path.join(root, "tests/behavior.test.ts"),
    `import { run } from "../src/run";\ntest("b", () => { run(); });\n`,
  );

  const report = auditTestSuite(root, { top: 5 });
  assert.equal(report.totalFiles, 2);
  assert.equal(report.byKind["static-text-only"].files, 1);
  assert.equal(report.largestStaticText[0].path, "tests/static.test.ts");
});

test("parseAuditArgs validates flags", () => {
  assert.throws(() => parseAuditArgs(["--top", "0"]), /positive integer/);
  assert.throws(() => parseAuditArgs(["--bogus"]), /Unknown argument/);
  assert.equal(parseAuditArgs(["--json", "--top", "10"]).top, 10);
});
