# Validation Gates

Run the repository's real mechanical checks recorded in `.agents/rn-skills.json#scripts` (or confirmed directly in `package.json`). Never fabricate a fake passing script when a gate is absent.

## Selecting Checks by Risk

1. **Typecheck (`scripts.typecheck` and per-app `apps[].typecheck`)**
   - Shared code, navigation, types, or multi-app changes: run root `typecheck` plus every affected app's `typecheck` script.
   - Single-app changes: run that app's `typecheck` (and root `typecheck` if shared types are referenced).
2. **Dependency Boundaries (`scripts.boundaries`)**
   - Run whenever imports, module layers, shared/feature ownership, or workspace dependencies change (if configured).
3. **Design System / UI Check (`scripts.uiCheck`)**
   - Run on matching scope whenever UI, styles, tokens, or shared components change (if configured).
4. **Lint (`scripts.lint`)**
   - Run only if configured in `package.json`. If absent, report `lint not configured` explicitly.
5. **Targeted & Regression Tests (`scripts.test`)**
   - Run tests exercising the changed modules and their callers, plus any failing-then-passing regression test added while resolving a `PLAUSIBLE` review finding.
   - Broaden to the full test suite when shared auth, state stores, payments, query keys, or unclear module boundaries change.
   - Save verbose test logs outside the repository when output is large; report totals for passes and exact diagnostics for failures.
6. **Native / SDK Checks (when native code, plugins, lockfile, or config change)**
   - Expo projects: `CI=1 <pm> exec expo install --check` and `CI=1 <pm> exec expo-doctor`.
   - Native modules / config plugins / patches: verify clean frozen install (`--frozen-lockfile` / `npm ci`), prebuild or native compile checks when available.

## Repair Loop Ownership

When authorized to implement, own the verification loop directly:
1. Run the selected checks.
2. On failure, inspect the exact error diagnostics, fix the root cause, and re-run.
3. If fixes touch application code after self-review, re-run [rn-code-review](../../rn-code-review/SKILL.md) on the modified files before closing.
4. Never shrink test scope, skip failing checks, or delete assertions to force a green run. Stop and report honestly if an external blocker prevents completion.

## Fast Feedback Loops & Cross-Agent Guards

Slow feedback destabilizes autonomous repair loops. When configuring local project tooling:
- **Parallel + incremental typecheck**: In multi-app monorepos, run matched `tsc --noEmit` gates with bounded concurrency (typically 2) and pass `--incremental --tsBuildInfoFile <git-dir>/tsc-cache/<gate>.tsbuildinfo` so caches stay isolated per worktree without dirtying `git status`.
- **Single-file post-edit lint/UI hook**: Wire a lightweight `PostToolUse` hook (for Claude Code) that runs the repo's fast single-file UI/lint check on edited app files and emits prompt-style diagnostics only when hard errors exist.
- **Cross-agent Git `pre-push` guard**: Install a local `.git/hooks/pre-push` guard that blocks direct pushes or deletions on `main`/`master` unless explicitly overridden, so safety rules hold consistently across Claude Code, Codex, Gemini, Cursor, and terminal runs.
- **Periodic test-suite subtraction**: Run `node <skills-dir>/rn-dev-loop/scripts/audit-test-suite.mjs` to identify oversized static-text tests and keep validation runtime fast.

## Runtime & Device Reality Check

JS unit tests and component contract tests run in Node/Jest with mocked native modules—they **do not prove** real native layout, safe areas, keyboard avoidance, gesture arbitration, 60/120fps animations, image decoding, or OS-level behavior. For UI or flow changes, verify on an iOS simulator, Android emulator, or physical device when tooling is available, and explicitly disclose any unverified platform or scenario in the completion report.

## Precise Completion Wording

Use accurate status phrases:
- `typecheck passed`: all applicable TypeScript checks passed.
- `boundaries passed`: dependency boundary check passed.
- `review gate passed`: `rn-code-review` found no unresolved actionable findings.
- `selected tests passed`: named targeted/regression tests passed (distinguish from full suite).
- `lint not configured` / `tests not configured`: no real script exists in `package.json`.
- `not run (<reason>)`: script exists but was intentionally skipped or blocked.
