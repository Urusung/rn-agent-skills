# Release Playbook

Classify build vs OTA eligibility and verify release readiness for React Native and Expo apps. Copy these numbered steps into your task list before task-specific items.

1. Require an explicit target app (in monorepos), release channel/track, and platform (`ios` / `android`) before any release action; never infer targets from the current working directory.
2. Classify the diff against the live store binary's baseline before recommending an OTA update (use [rn-ota](../../rn-ota/SKILL.md) and its bundled `scan-native-changes.mjs` / `rollback-plan.mjs` scripts for Expo / EAS Update):
   - **OTA-eligible**: Pure JavaScript, TypeScript, and JS-bundled asset changes whose native runtime version / fingerprint matches the live store binary.
   - **Store / native build required**: Any change to native dependencies, lockfile native versions, Expo config plugins, `app.json`, `app.config.*`, `eas.json`, `ios/`, `android/`, native patches (`patches/`), `runtimeVersion`, entitlements/permissions, or build-time native assets/fonts.
3. Verify release safety prerequisites before building or publishing:
   - Clean or intentionally isolated git state; target commit matches the intended release branch/tag.
   - Matching typechecks, tests, `expo install --check` / `expo-doctor` (for Expo), and `rn-code-review` passed on the release diff.
   - Runtime version / fingerprint compatibility verified for OTA; signing profiles, version codes/build numbers, and changelog notes verified for store builds.
4. Treat read-only inspection (status checks, diff classification, fingerprint comparison, dry-run exports) as safe. Never execute remote builds, store submissions, OTA publishes, or rollbacks without explicit user confirmation.
