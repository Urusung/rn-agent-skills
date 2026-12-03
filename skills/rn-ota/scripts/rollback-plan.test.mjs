import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  messageLabel,
  parseArgs,
  pickRollback,
  republishCommand,
  rollBackToEmbeddedCommand,
  rollbackMessage,
  shellQuote,
  utcDay,
  verifyViewCommand,
} from "./rollback-plan.mjs";

const script = fileURLToPath(new URL("./rollback-plan.mjs", import.meta.url));
const GROUPS = [
  "4e17f962-b669-491a-a208-5406f5b3cd75",
  "d79d6f4a-2dc3-41bf-b6db-66e3d82c551b",
  "d86e751d-14c8-490c-a293-22e281e7165f",
].map((group) => ({ group, isRollBackToEmbedded: false, platforms: "ios", runtimeVersion: "rt-1" }));

test("pickRollback selects newest or explicit group and tracks newer groups", () => {
  const latest = pickRollback(GROUPS);
  assert.equal(latest.current.group, GROUPS[0].group);
  assert.equal(latest.previous.group, GROUPS[1].group);
  assert.deepEqual(latest.newer, []);

  const older = pickRollback(GROUPS, GROUPS[1].group);
  assert.equal(older.current.group, GROUPS[1].group);
  assert.equal(older.previous.group, GROUPS[2].group);
  assert.deepEqual(older.newer.map((g) => g.group), [GROUPS[0].group]);

  assert.equal(pickRollback(GROUPS.slice(2)).previous, null);
  assert.throws(() => pickRollback(GROUPS, "missing"), /not among the newest 3/);
  assert.throws(() => pickRollback([]), /No updates/);
});

test("messageLabel, utcDay, and rollbackMessage format clear audit messages", () => {
  assert.equal(messageLabel("DemoApp 1.2.0 iOS: fix checkout", "DemoApp iOS"), "DemoApp 1.2.0 iOS");
  assert.equal(messageLabel("preflight", "DemoApp Android"), "DemoApp Android");
  assert.equal(utcDay("2026-03-05T10:00:00.000Z"), "03/05");

  assert.equal(
    rollbackMessage({
      label: "DemoApp 1.2.0 iOS",
      current: { group: GROUPS[1].group, createdAt: "2026-03-05T10:00:00.000Z" },
      previous: { group: GROUPS[2].group, createdAt: "2026-03-04T08:00:00.000Z" },
      reason: "crash regression",
    }),
    "DemoApp 1.2.0 iOS: revert 03/05 OTA (d79d6f4a) -> republish 03/04 update d86e751d (crash regression)",
  );
  assert.equal(
    rollbackMessage({
      label: "DemoApp 1.2.0 Android",
      current: { group: GROUPS[2].group, createdAt: "2026-03-04T08:00:00.000Z" },
      previous: null,
      reason: "urgent rollback",
    }),
    "DemoApp 1.2.0 Android: revert 03/04 OTA (d86e751d) -> roll back to embedded store bundle (urgent rollback)",
  );
});

test("commands shell-quote safely and adapt to single-app vs monorepo directories", () => {
  assert.equal(shellQuote("it's ok"), "'it'\\''s ok'");
  assert.equal(
    republishCommand({ appDir: ".", group: GROUPS[2].group, platform: "ios", message: "Demo: it's back" }),
    "npx eas-cli update:republish --group d86e751d-14c8-490c-a293-22e281e7165f --platform ios --message 'Demo: it'\\''s back' --json",
  );
  assert.equal(
    republishCommand({
      appDir: "apps/consumer",
      group: GROUPS[2].group,
      platform: "android",
      message: "back",
      useLocalNodeBin: true,
    }),
    "(cd apps/consumer && node ../../node_modules/eas-cli/bin/run update:republish --group d86e751d-14c8-490c-a293-22e281e7165f --platform android --message 'back' --json)",
  );
  assert.match(
    rollBackToEmbeddedCommand({
      appDir: "apps/consumer",
      channel: "production",
      runtime: "rt-1",
      platform: "android",
      message: "m",
    }),
    /^\(cd apps\/consumer && npx eas-cli update:roll-back-to-embedded --channel production --runtime-version rt-1 --platform android --message 'm' --non-interactive\)$/,
  );
  assert.equal(verifyViewCommand({ appDir: "." }), "npx eas-cli update:view <new-group-id> --json");
});

test("parseArgs validates required platform and CLI prints help cleanly", () => {
  assert.equal(parseArgs(["--platform", "android", "--app", "consumer"]).profile, "production");
  assert.throws(() => parseArgs(["--app", "consumer"]), /--platform/);
  assert.throws(() => parseArgs(["--platform", "web"]), /--platform/);
  assert.throws(() => parseArgs(["--platform", "ios", "--unknown", "1"]), /Unknown argument/);

  const help = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Read-only: never publishes/);

  const missing = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(missing.status, 2);
});
