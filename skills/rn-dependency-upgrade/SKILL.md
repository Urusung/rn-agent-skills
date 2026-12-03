---
name: rn-dependency-upgrade
description: Audit React Native, Expo SDK, and third-party dependencies for upgrade feasibility across single-app or monorepo repositories, analyze local patch upstream diffs and native runtime fingerprint (OTA) impact, and execute user-approved upgrade tiers safely in an isolated worktree. Default mode is strictly read-only; mutates manifests, lockfiles, or patches only after the user approves a tier or package scope.
---

# RN Dependency Upgrade

Audit and upgrade Expo SDK, React Native, and third-party dependencies without breaking local `patch-package` patches, live OTA runtime fingerprints, or low-end Android memory/performance budgets.

Respond in the user's language while keeping code identifiers, file paths, and commands verbatim.

## Mode Rule (Read-Only by Default)

- **Audit / feasibility requests** (e.g., "check outdated packages", "can we upgrade Expo SDK?", "what's safe to update?"): Stay strictly **read-only**. Never modify `package.json`, lockfiles, `patches/`, or run `expo install --fix` / `pnpm up` / `npm update`. Present the 4-tier audit report and stop for the user to approve a scope.
- **Execution requests** (e.g., "apply Tier 1 + Tier 2", "upgrade Expo patch versions"): Proceed only within the explicitly approved tier or package list, using an isolated git worktree ([worktrees.md](../rn-dev-loop/references/worktrees.md)) whenever the main checkout has unrelated dirty files or native dependencies change.

## Phase 1 — Read-Only Audit

1. Run the bundled zero-dependency auditor from the repository root (resolve `<skills-dir>` from the directory containing this `SKILL.md`—project `.agents/skills` / `.claude/skills`, or global `~/.agents/skills` / `~/.claude/skills`):

```bash
node <skills-dir>/rn-dependency-upgrade/scripts/audit-dependencies.mjs
```

Pass `--json` for raw structured fields (`baseline`, `tiers`, `patchChecks`, `workspace`, `expoExpectedByApp`). Pass `--no-check-patches` when offline, or `--skip-expo-check` to skip `expo install --check` / `expo-doctor`.

The script automatically:
- Detects package manager (`pnpm`/`yarn`/`npm`/`bun`), layout (`single-app` vs `monorepo`), apps (via `.agents/rn-skills.json#apps` or `apps/*` scan), and whether Expo is installed.
- Checks installed baseline vs npm `dist-tags` (`expo`, `react-native`, `react`, `typescript`, `expo-modules-core`, `expo-doctor`, `eas-cli`) and distinguishes a new major Expo SDK from same-SDK patch updates.
- On Expo projects, runs `CI=1` `expo install --check` across discovered apps (never hangs on interactive prompts) and `CI=1` `expo-doctor` on the first app.
- Compares outdated packages (plus transitive patched packages like `expo-modules-core`) against the target Expo version's `bundledNativeModules.json` and `expo/package.json`.
- Inspects `patches/*.patch` and compares every patched file against upstream `@current -> @target` on unpkg (`unchanged` vs `changed` vs `missing`).
- Checks `git status --short`, lockfile/workspace metadata, and Expo config hints (`expo.install.exclude`, `buildFromSource`, iOS deployment target).

2. Inspect upstream changelogs and release notes for:
   - Important bug fixes in Tier 1 Expo SDK packages.
   - Whether any local patch hunk was already absorbed upstream (check `patchChecks` entries with `changedCount > 0` before assuming a manual rebase is required).
   - Breaking changes in Tier 3 high-risk native packages (`react-native-reanimated` + `react-native-worklets`, native media/IAP/Firebase modules) and Tier 4 majors/blockers.

## Phase 2 — Report & Confirm Scope

Lead with the conclusion:

1. **Summary**: Current baseline (Expo SDK / RN / React / TypeScript / package manager), same-SDK patch vs new major SDK status, total outdated count, and recommended starting tier.
2. **4-Tier Classification Table**:
   - **Tier 1 (Expo SDK aligned patches)**: `expo`, `expo-*`, `babel-preset-expo`, `expo-modules-core`, and `bundledNativeModules`-aligned native packages (noting any `expo.install.exclude` items and upstream patch diff summaries).
   - **Tier 2 (Pure JS runtime & dev tools)**: Packages that do not alter the native runtime fingerprint (OTA-compatible for pure JS changes).
   - **Tier 3 (Native minor/patch beyond Expo pins or external native modules)**: Separated into light native patches vs high-risk native pairs (such as `react-native-reanimated` + `react-native-worklets` or packages with large native patches).
   - **Tier 4 (Major breaking / compatibility blocked)**: Hard compatibility blocks (e.g., bundler `@babel/core` major range, Expo exact `react` pin) and separate-track major upgrades.
3. **Operational Notes**:
   - **OTA & runtime fingerprint impact**: Tier 1, 3, and 4 alter native runtime fingerprints and require a new store/native build; live store binaries receiving OTAs must stay on their matching baseline lockfile/patches. Pure-JS Tier 2 updates keep runtime fingerprints unchanged.
   - **Worktree isolation & validation plan**: Recommend an isolated worktree if the checkout is dirty or native deps change, and list the real validation commands from `.agents/rn-skills.json#scripts`.
4. **Offer Clear Options and Stop**:
   1. Recommended: Tier 1 + Tier 2
   2. Expo SDK patches only (Tier 1)
   3. OTA-safe pure JS & dev tools only (Tier 2)
   4. Tier 1 + Tier 2 + selected light Tier 3 packages
   5. Hold / do not upgrade now

## Phase 3 — Execute Approved Upgrade

Proceed only after the user approves a scope. Follow [upgrade-playbook.md](references/upgrade-playbook.md):

1. **Isolate**: Create a dedicated git worktree unless the user explicitly requested updating the current clean checkout.
2. **Sync manifests**: Keep dependency versions aligned across root `package.json`, workspace apps, and shared packages so duplicate copies or peer mismatches do not split across apps.
3. **Rebase or retire patches**: For each upgraded package in `patches/`, perform a clean 3-way rebase, drop hunks confirmed absorbed upstream, delete the old `.patch` filename, and verify a clean frozen install applies every patch cleanly.
4. **Validate by tier**:
   - **Tier 2 (JS/dev)**: Frozen lockfile install, root + app typechecks, boundary checks (if configured), tests, and fingerprint equality check if OTA compatibility is expected.
   - **Tier 1 / 3 / 4 (Expo SDK or native)**: All Tier 2 checks plus `CI=1 expo install --check`, `CI=1 expo-doctor`, clean prebuild/native compile checks, and release-build animation/memory smoke checks when RN/Reanimated/Worklets change.
   - Run [rn-code-review](../rn-code-review/SKILL.md) if any TS/TSX, config plugin, or native source file changed.
5. **Stop before remote/git actions**: Do not stage, commit, push, trigger builds, or publish OTAs unless explicitly requested.

## Skill Maintenance Validation

```bash
node --test skills/rn-dependency-upgrade/scripts/audit-dependencies.test.mjs
```
