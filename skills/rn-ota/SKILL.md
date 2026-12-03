---
name: rn-ota
description: Plan, validate, deploy, and roll back live-binary-compatible JavaScript and asset OTA updates (EAS Update) for React Native and Expo apps (single-app or monorepo). Classifies JS-only vs native changes between a live store binary baseline and target source via deterministic Node scripts, enforces Expo SDK major parity and runtime fingerprint matching, isolates native path restoration in a dedicated worktree, and plans safe rollbacks (republish or roll-back-to-embedded). Use for OTA eligibility checks, EAS Update publishing, or OTA rollbacks.
---

# RN OTA (Runtime-Safe EAS Update)

Ship JavaScript and asset fixes to live store binaries through EAS Update without breaking native runtime fingerprints or accidentally shipping code compiled for a different Expo SDK.

Respond in the user's language while keeping code identifiers, file paths, and commands verbatim.

Resolve `<skills-dir>` from the directory containing this `SKILL.md` (project `.agents/skills` / `.claude/skills`, or global `~/.agents/skills` / `~/.claude/skills`).

## Authorization & Safety Boundaries

- **Target clarity**: Always establish the explicit target app (for monorepos), platform (`android` / `ios`), and channel/profile before publishing or rolling back; never guess from the current directory.
- **Eligibility / audit requests** (e.g., "can we OTA this?", "check OTA eligibility"): Stay strictly **read-only**. Run `scan-native-changes.mjs` and report eligible JS scope vs native changes requiring a store build. Never create branches, push, or publish.
- **Explicit deploy requests**: Prepare an isolated OTA worktree, restore baseline native paths, verify runtime fingerprint equality, run typechecks/tests, export per platform, and publish only after fingerprint equality is proven.
- **Explicit rollback requests**: Generate the read-only rollback plan via `rollback-plan.mjs` first, verify the target runtime and group, then execute the printed `eas update:republish` or `update:roll-back-to-embedded` command and verify the served update.
- **Hard stop conditions**: Stop and ask the user on Expo SDK major mismatch (exit code 3), runtime fingerprint mismatch, unresolved JS references to absent native modules, or unrelated test failures.

## Core Rule: Match the Binary's Expo SDK Line

Store binaries can only run JS bundles compatible with their installed Expo SDK and native modules:
- If `origin/main` is on the same Expo SDK major as the store binary's build commit, source from `origin/main`.
- If `origin/main` upgraded to a newer Expo SDK, **never merge `main` into the OTA branch**. Source from the older SDK release line (e.g., `origin/release/sdk<N>-ota`) and cherry-pick only JS-safe commits onto it.
- `scan-native-changes.mjs` enforces this automatically and exits with code `3` if the baseline and head Expo SDK majors differ.

## Phase 1 — Classify Changes (Read-Only)

Run the bundled zero-dependency scanner against the store binary's baseline build commit:

```bash
# Single-app repository
node <skills-dir>/rn-ota/scripts/scan-native-changes.mjs \
  --base <store-build-commit> \
  --head origin/main \
  --write-restore-list <scratch>/restore-paths.txt

# Monorepo (select app by name or --app-dir)
node <skills-dir>/rn-ota/scripts/scan-native-changes.mjs \
  --app <app-name> \
  --base <store-build-commit> \
  --head origin/main \
  --write-restore-list <scratch>/restore-paths.txt
```

Pass `--json` for structured output. Review every section carefully:
- **Restore**: native-source `patches/*.patch`, lockfiles and workspace manifests (when lockfile changed), target app runtime configs (`app.json`, `app.config.*`, `eas.json`, `package.json`, `google-services.json`, `GoogleService-Info.plist`), config plugins, fingerprint configs, and modified/added local native modules.
- **Keep**: JS-only patches (whose changed hunks touch only `.js`/`.ts` files and no native files, when lockfile is unchanged), unrelated sibling apps' configs (when lockfile is unchanged), docs/tooling.
- **Review manually**: Bundle-shaping files (`metro.config.*`, `babel.config.*`, `index.*`, `tsconfig.json`), JS `requireNativeModule` / `TurboModuleRegistry` diffs, and newly imported packages. If source JS relies on a native module absent from the store binary, revert or guard that feature on the OTA branch (keep optional no-op checks like `requireOptionalNativeModule`).

See [restore-patterns.md](references/restore-patterns.md) for lockfile, patch, and multi-platform restoration patterns.

## Phase 2 — Isolated Deployment Branch & Validation

Only when deployment is authorized (or when proving fingerprint equality locally):

1. Create an isolated worktree from the SDK-matched source ref—never mutate the user's active checkout:
   ```bash
   git worktree add --no-track -b ota/<app-or-release>-<version> <scratch>/ota-wt <source-ref>
   ```
2. Restore only the reviewed native paths from `<store-build-commit>` (deleting paths added after `<store-build-commit>` and checking out modified paths from `<store-build-commit>`), commit the restoration cleanly on the OTA branch (never merge OTA branches back into `main`), and run a clean frozen install (`pnpm install --frozen-lockfile` / `npm ci` / `yarn install --frozen-lockfile`).
3. **Verify runtime fingerprint equality**: Compute the branch's fingerprint (`npx expo-updates fingerprint:generate --platform <android|ios>` or `npx eas-cli fingerprint:generate`) and confirm it equals the live store binary's `runtimeVersion`. **Abort publication if they differ.**
4. **Validate code**: Run `.agents/rn-skills.json#scripts` (`typecheck`, `boundaries`, `test`) inside the OTA worktree. Any test failure must be explicitly explained by restored native files or investigated before shipping.
5. **Export & publish per platform**: Export and publish `android` and `ios` separately so platform-specific bundle hashes stay deterministic. Push the OTA branch before publishing so the recorded `gitCommitHash` remains traceable.
6. Clean up temporary worktrees/export directories while retaining the remote OTA branch for audit history, and report target runtime, update group/ID, included commits, excluded native work, and validation results.

## Rollback

Plan any rollback read-only first using the bundled planner:

```bash
# Single-app repository
node <skills-dir>/rn-ota/scripts/rollback-plan.mjs \
  --platform <android|ios> \
  [--profile production] [--channel <channel>] [--runtime <runtime>] [--group <group-to-undo>] [--reason "<reason>"]

# Monorepo
node <skills-dir>/rn-ota/scripts/rollback-plan.mjs \
  --app <app-name> --platform <android|ios> \
  [--runtime <runtime>] [--group <group-to-undo>] [--reason "<reason>"]
```

The planner inspects the channel's branch and runtime history, identifies the group to undo and the prior same-runtime group (or `update:roll-back-to-embedded` when undoing the first OTA on a runtime or when the prior group is already a rollback-to-embedded), warns about partial rollouts or newer groups above `--group`, and prints exact shell-quoted `eas` commands.

Execute the printed command only when rollback is authorized, then verify the newly published update group via `eas update:view <new-group-id> --json` and report what user-visible changes were reverted.

## Skill Maintenance Validation

```bash
node --test skills/rn-ota/scripts/*.test.mjs
```
