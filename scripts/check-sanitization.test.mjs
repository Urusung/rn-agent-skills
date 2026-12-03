import assert from "node:assert/strict";
import { test } from "node:test";
import { scanContent } from "./check-sanitization.mjs";

test("scanContent flags personal home paths, secrets, real emails, and extra forbidden terms", () => {
  const synthetic = [
    ["/", "Users", "/alice/project/file.ts"].join(""),
    ["ghp", "_", "A1B2C3D4E5F6G7H8I9J0K1L2"].join(""),
    ["contact", "@", "privatecorp.io"].join(""),
    "internalcodename value",
  ].join("\n");

  const findings = scanContent(synthetic, "sample.md", ["internalcodename"]);
  assert.deepEqual(
    findings.map((f) => f.rule),
    ["personal-home-path", "secret-token", "non-example-email", "extra-forbidden-term"],
  );
});

test("scanContent allows example emails and clean relative paths", () => {
  const clean = [
    "user@example.com",
    "fixture@example.invalid",
    "12345+dev@users.noreply.github.com",
    "packages/shared/src/App.tsx",
  ].join("\n");

  const findings = scanContent(clean, "README.md", ["secretbrand"]);
  assert.deepEqual(findings, []);
});
