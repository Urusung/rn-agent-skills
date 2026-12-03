# Dependency & Expo SDK Upgrade Playbook

Read this playbook before executing an approved upgrade tier.

## 1. Workspace Manifest Alignment

In monorepos, keep shared runtime dependency versions aligned across root `package.json`, every app under `apps/*/package.json`, and `packages/*/package.json` (`dependencies` and `peerDependencies`) so the package manager does not hoist duplicate copies of React Native, Expo, or native modules.

Check `expo.install.exclude` and `expo.autolinking.{android,ios}.buildFromSource` whenever an Expo module gains or retires a native patch. (When Android uses prebuilt AARs, a local patch under `node_modules/<expo-pkg>/android/` will not take effect unless that package is listed in `android.buildFromSource`.)

## 2. Package Manager & Expo CLI Gotchas

- **Always set `CI=1`** when running `expo install --check` or `expo-doctor` in scripts or agent shells so interactive `Fix dependencies? (Y/n)` prompts never hang.
- **Package manager version alignment**: Ensure the version declared in `package.json#packageManager` (via Corepack or PATH) is resolved first before running `expo install`.
- **Stale registry metadata cache**: If `pnpm install` fails with `ERR_PNPM_NO_MATCHING_VERSION` on a freshly published package, clear only the affected scope metadata cache instead of wiping the entire store.
- **Release-age exclusions & overrides**: Review any auto-added `minimumReleaseAgeExclude` entries (pnpm) and security `overrides`/`resolutions`; remove obsolete overrides once upgraded parent packages resolve them cleanly.

## 3. Patch-Package Rebase Checklist

For every upgraded package with a file under `patches/<pkg>+<old>.patch`:

1. Inspect git history (`git log -n 5 --oneline -- patches/<file>`) so every hunk's original motivation is understood before touching it.
2. Check upstream diffs between `<old>` and `<new>`:
   - If upstream fixed the bug, drop the absorbed hunk and verify the upstream code directly (keeping or adding a regression test if critical).
   - If the patch is still needed, perform a clean 3-way merge (`old upstream -> patched -> new upstream`).
3. Delete the old `patches/<pkg>+<old>.patch` file and write `patches/<pkg>+<new>.patch`.
   - **pnpm hoisted workspace gotcha**: Running `patch-package <pkg>` in *creation* mode can stall in large pnpm workspaces. Generate a clean unified diff against pristine upstream files in a temporary git directory (`a/node_modules/<pkg>/...` → `b/node_modules/<pkg>/...`), then verify *apply* mode via a clean frozen install.
4. Search tests and scripts for references to the old patch filename or patched symbols.
5. Verify clean install + patch application (`pnpm install --frozen-lockfile`, `npm ci`, or `yarn install --frozen-lockfile`).

## 4. High-Risk & Separate-Track Upgrades

Keep these out of routine patch refreshes and schedule dedicated migration tracks:
- **Expo SDK / React Native major bumps**: Run phased validation (baseline Release build → manifests → TypeScript/API fixes → 3-way patch migration → config plugins & prebuild → iOS/Android Debug & Release builds → device QA).
- **Coupled animation/runtime pairs (`react-native-reanimated` + `react-native-worklets`)**: Upgrade together, verify Babel worklets plugin config, and run Debug (Fast Refresh + animations) and Release (memory/crash/scroll) checks on Android and iOS.
- **Native SDK paradigm shifts** (e.g., Firebase/Google Sign-In CocoaPods → Swift Package Manager transitions, Nitro/JSI/IAP major rewrites, AsyncStorage/PagerView majors): Verify native build systems, iOS deployment targets, and Android 16KB page-size / NDK compatibility where applicable.
- **Compiler/bundler majors (`typescript`, `@babel/core`)**: Wait until Expo/Metro/Babel presets and project tooling explicitly support the new major range.

## 5. Runtime Fingerprint & OTA Policy

- **Tier 1 / 3 / 4** alter native modules, native patches, or config plugins → changes require a new native/store build. Live store binaries must keep receiving OTAs built against their matching baseline lockfile and patches.
- **Tier 2 pure JS** does not alter native modules or config plugins → runtime fingerprint remains unchanged and OTA-compatible (verify fingerprint equality before publishing).

## 6. Tier Validation Matrix

| Scope | Required Checks |
|---|---|
| Tier 2 (pure JS / dev tools) | Clean frozen install, root + affected app typechecks, boundary check (if configured), tests, `rn-code-review` (if app source touched), fingerprint check if OTA-bound |
| Tier 1 (Expo SDK patch) / Tier 3 (native minor) | All Tier 2 checks + `CI=1 expo install --check` + `CI=1 expo-doctor` + clean prebuild / native compile check + Release-build smoke check (memory/ANR/crash) when RN/Reanimated/Worklets change |
| Tier 4 (major / SDK major) | Full Tier 1/3 matrix + iOS & Android Release builds + physical-device QA across primary user flows |
