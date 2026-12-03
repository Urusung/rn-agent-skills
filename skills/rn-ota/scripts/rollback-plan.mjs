#!/usr/bin/env node
/**
 * Read-only EAS Update rollback planner for single-app and monorepo Expo apps.
 *
 * Inspects channel -> branch -> same-runtime update history, identifies the
 * update group to undo and the prior group (or roll-back-to-embedded), warns
 * on newer groups, and prints exact shell-quoted republish and verify commands.
 *
 * Zero external dependencies. Never publishes or modifies files.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PLATFORM_LABELS = { android: "Android", ios: "iOS" };
const OPTION_KEYS = {
  "--app": "app",
  "--app-dir": "appDir",
  "--platform": "platform",
  "--profile": "profile",
  "--channel": "channel",
  "--runtime": "runtime",
  "--group": "group",
  "--branch": "branch",
  "--reason": "reason",
  "--root": "root",
};
const LIST_LIMIT = 10;

const USAGE = `Usage: rollback-plan.mjs --platform android|ios [--app <name> | --app-dir <dir>]
                         [--profile production] [--channel <channel>] [--branch <branch>]
                         [--runtime <runtime>] [--group <group-to-undo>] [--reason <text>]

Prints an EAS Update rollback plan for one app and platform. Read-only: never publishes.`;

export function parseArgs(argv) {
  const options = { profile: "production", reason: "user request" };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "-h" || flag === "--help") return { help: true };
    const key = OPTION_KEYS[flag];
    if (!key) throw new Error(`Unknown argument: ${flag}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} needs a value`);
    options[key] = value;
    index += 1;
  }
  if (!PLATFORM_LABELS[options.platform]) {
    throw new Error("Missing or invalid --platform. Use android or ios.");
  }
  return options;
}

export function utcDay(createdAt) {
  const date = new Date(Date.parse(createdAt));
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${month}/${day}`;
}

export function pickRollback(items, group) {
  if (items.length === 0) throw new Error("No updates found on this branch, platform, and runtime.");
  const index = group ? items.findIndex((item) => item.group === group) : 0;
  if (index < 0) {
    throw new Error(`Group ${group} is not among the newest ${items.length} updates on this runtime.`);
  }
  return {
    current: items[index],
    previous: items[index + 1] ?? null,
    newer: items.slice(0, index),
  };
}

export function messageLabel(message, fallback) {
  const match = /^"?([^:\n"]{1,60}):/.exec(String(message ?? "").trim());
  return match ? match[1].trim() : fallback;
}

export function rollbackMessage({ label, current, previous, reason }) {
  const undone = `revert ${utcDay(current.createdAt)} OTA (${current.group.slice(0, 8)})`;
  const target = previous
    ? `republish ${utcDay(previous.createdAt)} update ${previous.group.slice(0, 8)}`
    : "roll back to embedded store bundle";
  return `${label}: ${undone} -> ${target} (${reason})`;
}

export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function easPrefix(appDir, useLocalNodeBin) {
  const bin = useLocalNodeBin
    ? appDir === "."
      ? "node node_modules/eas-cli/bin/run"
      : "node ../../node_modules/eas-cli/bin/run"
    : "npx eas-cli";
  return appDir === "." ? bin : `(cd ${appDir} && ${bin}`;
}

function wrapCommand(appDir, useLocalNodeBin, subcommand) {
  const prefix = easPrefix(appDir, useLocalNodeBin);
  return appDir === "." ? `${prefix} ${subcommand}` : `${prefix} ${subcommand})`;
}

export function republishCommand({ appDir = ".", group, platform, message, useLocalNodeBin = false }) {
  return wrapCommand(
    appDir,
    useLocalNodeBin,
    `update:republish --group ${group} --platform ${platform} --message ${shellQuote(message)} --json`,
  );
}

export function rollBackToEmbeddedCommand({
  appDir = ".",
  channel,
  runtime,
  platform,
  message,
  useLocalNodeBin = false,
}) {
  return wrapCommand(
    appDir,
    useLocalNodeBin,
    `update:roll-back-to-embedded --channel ${channel} --runtime-version ${runtime} --platform ${platform} --message ${shellQuote(message)} --non-interactive`,
  );
}

export function verifyViewCommand({ appDir = ".", useLocalNodeBin = false }) {
  return wrapCommand(appDir, useLocalNodeBin, "update:view <new-group-id> --json");
}

function resolveAppDir(rootDir, options) {
  if (options.appDir) return options.appDir.replaceAll("\\", "/").replace(/^\.\/+/, "").replace(/\/+$/, "") || ".";
  const cfgPath = path.join(rootDir, ".agents", "rn-skills.json");
  let cfg = null;
  if (existsSync(cfgPath)) {
    try {
      cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    } catch {
      cfg = null;
    }
  }
  if (options.app) {
    const match = cfg?.apps?.find((a) => a.name === options.app);
    if (match?.path) return match.path;
    const candidate = `apps/${options.app}`;
    if (existsSync(path.join(rootDir, candidate, "eas.json")) || existsSync(path.join(rootDir, candidate, "package.json"))) {
      return candidate;
    }
    throw new Error(`App "${options.app}" not found. Pass --app-dir <path>.`);
  }
  if (Array.isArray(cfg?.apps) && cfg.apps.length === 1) return cfg.apps[0].path;
  if (existsSync(path.join(rootDir, "eas.json"))) return ".";
  throw new Error("Could not infer app directory containing eas.json. Pass --app <name> or --app-dir <path>.");
}

function runEas(rootDir, appDir, args) {
  const localBin = path.join(rootDir, "node_modules", "eas-cli", "bin", "run");
  const cwd = appDir === "." ? rootDir : path.join(rootDir, appDir);
  const cmd = existsSync(localBin) ? "node" : "npx";
  const fullArgs = existsSync(localBin) ? [localBin, ...args] : ["--no-install", "eas-cli", ...args];
  try {
    const output = execFileSync(cmd, fullArgs, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return JSON.parse(output);
  } catch (error) {
    const detail = String(error.stderr || error.message).trim().split("\n").slice(-3).join(" ");
    throw new Error(`eas ${args[0]} failed: ${detail}`);
  }
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    process.exit(2);
  }
  if (options.help) {
    console.log(USAGE);
    return;
  }

  const rootDir = path.resolve(options.root ?? process.cwd());
  const appDir = resolveAppDir(rootDir, options);
  const easJsonPath = path.join(rootDir, appDir, "eas.json");
  if (!existsSync(easJsonPath)) {
    throw new Error(`Missing eas.json at ${easJsonPath}.`);
  }
  const easJson = JSON.parse(readFileSync(easJsonPath, "utf8"));
  const channel = options.channel ?? easJson.build?.[options.profile]?.channel;
  if (!channel) {
    throw new Error(`No channel found for build profile "${options.profile}" in ${easJsonPath}. Pass --channel.`);
  }

  const channelView = runEas(rootDir, appDir, ["channel:view", channel, "--json", "--non-interactive"]).currentPage ?? {};
  const branches = (channelView.updateBranches ?? []).map((b) => b.name);
  const branch = options.branch ?? (branches.length === 1 ? branches[0] : null);
  if (!branch) {
    throw new Error(`Channel ${channel} points to ${branches.length} branches (${branches.join(", ")}); pass --branch.`);
  }

  const list = (extra) =>
    runEas(rootDir, appDir, ["update:list", "--branch", branch, "-p", options.platform, ...extra, "--limit", String(LIST_LIMIT), "--json"])
      .currentPage ?? [];
  const runtime = options.runtime ?? list([])[0]?.runtimeVersion;
  if (!runtime) throw new Error(`No ${options.platform} updates found on branch ${branch}.`);

  const { current, previous, newer } = pickRollback(list(["--runtime-version", runtime]), options.group);
  const viewUpdate = (groupId) => {
    const updates = runEas(rootDir, appDir, ["update:view", groupId, "--json"]);
    const found = (Array.isArray(updates) ? updates : [updates]).find((u) => u.platform === options.platform);
    if (!found) throw new Error(`Group ${groupId} has no ${options.platform} update.`);
    return found;
  };

  const currentUpdate = viewUpdate(current.group);
  const previousUpdate = previous && !previous.isRollBackToEmbedded ? viewUpdate(previous.group) : null;
  const appName = options.app ?? (appDir === "." ? path.basename(rootDir) : path.posix.basename(appDir));
  const label = messageLabel(currentUpdate.message, `${appName} ${PLATFORM_LABELS[options.platform]}`);
  const message = rollbackMessage({
    label,
    current: { group: current.group, createdAt: currentUpdate.createdAt },
    previous: previousUpdate ? { group: previous.group, createdAt: previousUpdate.createdAt } : null,
    reason: options.reason,
  });
  const useLocalNodeBin = existsSync(path.join(rootDir, "node_modules", "eas-cli", "bin", "run"));

  console.log(`== ${appName} ${PLATFORM_LABELS[options.platform]} rollback plan (read-only)`);
  console.log(`channel ${channel}${channelView.isPaused ? " (PAUSED)" : ""} -> branch ${branch}, runtime ${runtime}`);
  console.log(`undo:    group ${current.group} update ${currentUpdate.id} (${currentUpdate.createdAt})`);
  if (previousUpdate) {
    console.log(`back to: group ${previous.group} update ${previousUpdate.id} (${previousUpdate.createdAt})`);
  } else {
    const why = previous ? "prior group is a roll-back-to-embedded" : "no earlier update on this runtime";
    console.log(`back to: embedded store bundle (${why})`);
  }
  if (newer.length > 0) {
    console.log(`WARN: newer group(s) exist on this runtime: ${newer.map((n) => n.group.slice(0, 8)).join(", ")}`);
  }

  if (previousUpdate) {
    console.log("\nStep 1 — republish prior group:");
    console.log(`  ${republishCommand({ appDir, group: previous.group, platform: options.platform, message, useLocalNodeBin })}`);
  } else {
    console.log("\nStep 1 — roll back to embedded bundle:");
    console.log(
      `  ${rollBackToEmbeddedCommand({ appDir, channel, runtime, platform: options.platform, message, useLocalNodeBin })}`,
    );
  }
  console.log("Step 2 — verify published group:");
  console.log(`  ${verifyViewCommand({ appDir, useLocalNodeBin })}`);
}

let invokedPath = "";
try {
  invokedPath = process.argv[1] ? realpathSync(process.argv[1]) : "";
} catch {
  invokedPath = "";
}
if (invokedPath && pathToFileURL(invokedPath).href === import.meta.url) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
