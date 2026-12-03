# OTA Native-Path Restoration Patterns

Reference guide for keeping an EAS Update OTA branch strictly compatible with a live store binary.

## 1. JS-Only Patch vs Native Patch

`scan-native-changes.mjs` splits every changed `patches/*.patch` file into individual `diff --git` sections:
- **JS-only patch** (all changed hunks modify only `.js`/`.ts`/`.jsx`/`.tsx` files, and the lockfile did not change): Safe to **keep** on the OTA branch because Metro bundles those JS fixes directly into the Hermes bundle without altering native binaries.
- **Native patch** (any changed hunk touches `ios/`, `android/`, `.swift`, `.kt`, `.java`, `.m`, `.mm`, `.h`, `.cpp`, `.gradle`, `.podspec`, `CMakeLists.txt`, `AndroidManifest.xml`): Must be **restored** to the store build commit (or removed if added after the build). Also read the patch body to check whether new JS code calls newly added native methods or events—if so, guard or revert those JS call sites on the OTA branch.

## 2. Lockfile Changes

When `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, or `bun.lock` changed between the store build commit and `head`:
- Restore the lockfile **together with every workspace `package.json`** (root + apps + packages) and `patches/` to the baseline commit so frozen installs (`--frozen-lockfile` / `npm ci`) succeed cleanly without version skew.
- Verify `imported packages` in the scan output: any newly added npm package imported by source JS will fail to bundle after restoring the baseline lockfile and must be excluded/reverted from the OTA branch.

## 3. Local Native Modules & Config Plugins

- A local native package (containing `expo-module.config.json`, `*.podspec`, `android/`, or `ios/`) pairs native code with its JS wrapper. Restore or remove the **entire** local native package directory together so JS never invokes native functions absent from the store binary.
- Config plugins (`plugins/`) and fingerprint config files (`fingerprint.config.*`, `.fingerprintignore`) affect native prebuild/fingerprint hashes—restore them to the baseline commit.

## 4. Tracked Native Config Files (`google-services.json`, `GoogleService-Info.plist`)

If a repository started tracking Firebase/signing config files in Git *after* a store build commit whose CI injected the exact same file via EAS secrets/environment variables, blindly deleting those files during restoration can drop the plugin config and **change** the fingerprint instead of matching it. Verify fingerprint equality locally before deciding whether to restore or preserve newly tracked config files.

## 5. Multi-Platform Store Builds

- If Android and iOS store binaries were built from the **same** baseline commit, they can share one OTA branch tip (still export and publish `--platform android` and `--platform ios` separately so bundle hashes remain deterministic).
- If Android and iOS were built from **different** baseline commits, classify and restore them in separate worktrees/branches so each matches its own native fingerprint.

## 6. Never Merge OTA Branches Back to `main`

OTA deployment branches intentionally revert native patches, lockfiles, and manifests to match older store binaries. Keep them as isolated deployment branches for audit history and never merge them back into `main`.
