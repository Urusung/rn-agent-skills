---
name: rn-setup
description: Bootstrap and configure rn-agent-skills for any React Native or Expo repository (single-app or monorepo, Expo CNG or bare RN). Scans the repository read-only to detect package manager, apps, versions, navigation/animation/state stack, real validation scripts, and native prebuild boundaries, then generates .agents/rn-skills.json, proposes AGENTS.md integration without overwriting existing rules, and verifies multi-agent skill links. Use when setting up rn-agent-skills for the first time, onboarding a new app/workspace, or refreshing project settings after stack or script changes.
---

# RN Setup

Configure `rn-agent-skills` for the current React Native or Expo repository so `rn-dev-loop`, `rn-code-review`, `rn-motion`, `rn-performance`, `rn-dependency-upgrade`, and `rn-commit` adapt to the repository's real layout, scripts, and constraints instead of guessing.

Respond in the user's language while keeping code identifiers, file paths, and commands verbatim.

## Principles

- **Scan before writing**: Always run `detect-rn-project.mjs` in read-only mode first and inspect the result.
- **Never fabricate validation scripts**: Record only commands that exist in `package.json`. Missing `lint`, `test`, `boundaries`, or UI check scripts are recorded as `null` and reported as explicit gaps.
- **Never overwrite existing rules**: If `AGENTS.md`, `CLAUDE.md`, or `DESIGN.md` already exists, preserve it and propose a concise integration block rather than replacing the file.
- **Single source of truth**: Store detected project metadata in `.agents/rn-skills.json`. Every other `rn-*` skill reads this file when present and falls back to safe RN defaults when absent.

## Agent Compatibility

Codex, Claude Code, Gemini, and Cursor share the same skill files and helper scripts. When skills live under `.agents/skills/<name>`, link `.claude/skills/<name>` to the same directory (relative symlink) so Claude Code and other agents never drift.

## Procedure

### 1. Run Read-Only Project Detection

Run the bundled zero-dependency scanner from the repository root (resolve `<skills-dir>` from the directory containing this `SKILL.md`—e.g. `.agents/skills`, `.claude/skills`, or global `~/.agents/skills` / `~/.claude/skills`):

```bash
node <skills-dir>/rn-setup/scripts/detect-rn-project.mjs --json
```

Inspect:
- **Layout & package manager**: `single-app` vs `monorepo`, `pnpm`/`yarn`/`npm`/`bun`, detected apps and shared packages.
- **Framework & native boundary**: `expo-cng`, `expo-bare`, `expo-managed`, or `bare-rn`, plus `managedNativeDirs` (Expo CNG prebuild folders excluded from review vs bare native folders kept in scope).
- **Stack & versions**: Expo SDK, React Native, React, TypeScript, New Architecture, navigation, animation/worklets, lists, images, state, keyboard, sheets, styling, i18n, patches.
- **Validation scripts & gaps**: Real `typecheck`, `lint`, `test`, `boundaries`, `uiCheck` commands vs missing gates.
- **Existing docs & agent links**: `AGENTS.md`, `CLAUDE.md`, `DESIGN.md`, `.agents/skills`, `.claude/skills`.

If the user asked only to inspect or preview setup (e.g., "check setup", "dry run", "what will rn-setup detect?"), present the detected summary and `suggestedConfig` and stop without writing files.

### 2. Confirm Ambiguous Choices

Ask the user only when detection cannot settle a real project policy:
- Monorepo apps where only a subset are active targets or where brand/white-label overlays have specific representative QA rules.
- Whether `ios/` and `android/` are generated via Expo CNG (`managedNativeDirs`) or hand-maintained native source when `.gitignore` is ambiguous.
- Whether to create a starter `AGENTS.md` (if none exists) or append an integration section (if one exists).
- Commit message language/format preference (`english`, `korean`, or `match-git-log`, default `match-git-log`).

For a clear setup request with no ambiguity, proceed directly to step 3 and show the generated diff.

### 3. Write `.agents/rn-skills.json`

Review the schema in [config-schema.md](references/config-schema.md), then write `.agents/rn-skills.json`:

```bash
node <skills-dir>/rn-setup/scripts/detect-rn-project.mjs --write
```

Use `--force` only when refreshing an existing `.agents/rn-skills.json` with user consent. Refine any fields that require human context (such as `designSystem.tokensPaths`, `review.generatedLocalePatterns`, `review.forbiddenPatterns`, or `architecture.layerDirection`) directly in `.agents/rn-skills.json`.

### 4. Wire Rules (`AGENTS.md` / `CLAUDE.md`)

- **No `AGENTS.md` yet**: Offer to scaffold one from [agents-md-starter.md](references/agents-md-starter.md), filled with the detected versions, package manager, real validation commands, and stack rules (e.g., Reanimated 4 worklets plugin, `react-native-keyboard-controller`, `expo-image`, low-end Android defaults).
- **Existing `AGENTS.md` or `CLAUDE.md`**: Do not rewrite it. Propose a short section pointing agents to `.agents/rn-skills.json`, `rn-dev-loop` (for implementation), and `rn-code-review` (for self-review and PR review).

### 5. Verify Multi-Agent Links & Smoke-Test Helpers

1. Verify that installed skills resolve cleanly across the user's active tools (for example `.agents/skills/rn-*` linked from `.claude/skills/rn-*` when both are used).
2. Run a quick read-only smoke check on the review scope collector to confirm `.agents/rn-skills.json` is accepted without errors:

```bash
node <skills-dir>/rn-code-review/scripts/collect-review-scope.mjs changed
```

3. Report concisely:
   - Detected stack summary (layout, framework, versions, key libraries).
   - Files created or updated (`.agents/rn-skills.json`, optional `AGENTS.md` / `.agents/state/dev-loop.md`).
   - Validation scripts wired vs explicit gaps (`lint`, `test`, `boundaries`, `uiCheck`).
   - Next step (for example invoking `rn-dev-loop` on a feature/bugfix or `rn-code-review changed` on current work).

Do not commit, stage, push, or modify application source files during setup unless explicitly requested.

## Skill Maintenance Validation

```bash
node --test skills/rn-setup/scripts/detect-rn-project.test.mjs
```
