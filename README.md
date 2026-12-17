# rn-agent-skills

[English](README.md) | [한국어](README.ko.md)

Production engineering workflow skills and zero-dependency Node.js helper scripts for **React Native** and **Expo** repositories—compatible with **Claude Code**, **Codex**, **Gemini**, and **Cursor**.

While official packs like `expo/skills` (`expo-*`, `eas-*`) and `callstackincubator/agent-skills` (`react-native-*`) provide framework and library recipes, `rn-agent-skills` focuses on the **day-to-day operational harness**: project bootstrapping, end-to-end dev loops, read-only code review with independent judging, implicit state-machine analysis, Reanimated 4 motion, performance diagnosis, dependency/patch auditing, and index-safe atomic commits.

All skills use the `rn-` prefix so you can install them alongside official Expo or Callstack skills without name collisions.

## Quick Start

### 1. Install

```bash
# Universal Agent Skills CLI (Claude Code, Cursor, Codex, etc.)
npx skills add Urusung/rn-agent-skills
```

Or clone directly and link into `.agents/skills/` (and `.claude/skills/` for Claude Code).

### 2. Run `rn-setup` Once Per Repository

Run `rn-setup` inside your React Native or Expo repository (single-app or monorepo, Expo CNG or bare RN):

```bash
node .agents/skills/rn-setup/scripts/detect-rn-project.mjs --json
```

Or invoke `$rn-setup` / `rn-setup` in your coding agent. It scans your repo read-only and generates `.agents/rn-skills.json` with:
- Package manager (`pnpm`, `yarn`, `npm`, `bun`) and layout (`single-app` vs `monorepo`)
- Framework (`expo-cng`, `expo-bare`, `bare-rn`), core versions, New Architecture, and React Compiler status (auto-adapting `rn-code-review` memoization rules)
- Installed navigation, animation, list, image, state, keyboard, sheet, styling, and i18n libraries
- Real validation scripts from `package.json` (`typecheck`, `lint`, `test`, `boundaries`, `uiCheck`)—reporting missing scripts honestly instead of inventing fake commands
- `managedNativeDirs` so Expo CNG prebuild outputs are excluded from reviews while bare RN native folders stay in scope

Every `rn-*` skill reads `.agents/rn-skills.json` automatically (and still works with safe defaults if the file is absent). See [examples/rn-skills.example.json](examples/rn-skills.example.json) for a full monorepo sample.

### 3. Example Prompts

- Setup a repository: *"Run `rn-setup` to scan this repo and create `.agents/rn-skills.json`."*
- Build or fix with full gates: *"Use `rn-dev-loop` to fix the duplicate purchase tap bug and verify with a regression test."*
- Read-only PR / diff review: *"Run `rn-code-review` on PR #42 without modifying any files."*
- Dependency & patch audit: *"Run `rn-dependency-upgrade` read-only and show which updates are OTA-safe."*
- OTA eligibility or rollback: *"Run `rn-ota` against our live store build commit to check what can ship via EAS Update."*

## Included Skills (8)

| Skill | Purpose | Entry Point |
|---|---|---|
| `rn-setup` | Scan an RN/Expo repo read-only, generate `.agents/rn-skills.json`, propose `AGENTS.md` wiring, and verify multi-agent links | [skills/rn-setup/SKILL.md](skills/rn-setup/SKILL.md) |
| `rn-dev-loop` | End-to-end workflow router with 9 playbooks (`feature`, `bugfix`, `refactor`, `spike-extract`, `subtract`, `review`, `commit`, `hotfix`, `release`), optional pre-code design options, pre-review diff hygiene, mandatory self-review, and execution proof for `PLAUSIBLE` findings | [skills/rn-dev-loop/SKILL.md](skills/rn-dev-loop/SKILL.md) |
| `rn-code-review` | Strictly read-only review across 8 perspectives (`A–H`), refute-first independent judging, blind Cold Read verification, Small Change Path, implicit state-machine checks, and deterministic scope/sharding scripts | [skills/rn-code-review/SKILL.md](skills/rn-code-review/SKILL.md) |
| `rn-motion` | Reanimated 4 (CSS transitions, `mass: 4` trap, `scheduleOnRN`), Gesture Handler 3 (hook vs builder, SVG detectors), single-driver scroll UI, `expo-haptics`, and OS Reduce Motion | [skills/rn-motion/SKILL.md](skills/rn-motion/SKILL.md) |
| `rn-performance` | Evidence-based diagnosis for startup latency, scroll/input jank, streaming/list render costs, and native/JS memory leaks (low-end Android first) | [skills/rn-performance/SKILL.md](skills/rn-performance/SKILL.md) |
| `rn-dependency-upgrade` | Read-only 4-tier Expo/RN dependency auditor (`pnpm`/`npm`/`yarn`/`bun`) with unpkg upstream diffing for `patches/*.patch` and OTA runtime fingerprint classification | [skills/rn-dependency-upgrade/SKILL.md](skills/rn-dependency-upgrade/SKILL.md) |
| `rn-ota` | Live-binary OTA eligibility classifier (JS-only vs native patch hunks, Expo SDK parity check), native-path restoration workflow, and safe EAS Update rollback planner | [skills/rn-ota/SKILL.md](skills/rn-ota/SKILL.md) |
| `rn-commit` | Functional commit grouping, session-only hunk isolation, outside-group staged index backup/restore, secret/governance exclusions, and pre-commit RN review | [skills/rn-commit/SKILL.md](skills/rn-commit/SKILL.md) |

## Deterministic Helper Scripts

All bundled scripts are zero-dependency pure Node.js ESM (`>= 20`) with unit tests:

| Script | What It Guarantees |
|---|---|
| [detect-rn-project.mjs](skills/rn-setup/scripts/detect-rn-project.mjs) | Scans single-app and monorepo RN/Expo repositories read-only and outputs `.agents/rn-skills.json` |
| [collect-review-scope.mjs](skills/rn-code-review/scripts/collect-review-scope.mjs) | Collects exact files/hunks for `changed`, `session`, `staged`, `branch`, `all`, and `path` scopes with out-of-repo `--materialize` |
| [filter-changed-lines.mjs](skills/rn-code-review/scripts/filter-changed-lines.mjs) | Filters `rg` / `git grep` output down to changed hunks recorded in `scope.json` |
| [review-ledger.mjs](skills/rn-code-review/scripts/review-ledger.mjs) | Splits large reviews into feature-grouped shards, checks Small Change Path eligibility, and verifies 100% file coverage |
| [score-state-signals.mjs](skills/rn-code-review/scripts/score-state-signals.mjs) | Ranks TS/TSX files by implicit-state-machine signal density for full-codebase audits |
| [prepare-cold-read.mjs](skills/rn-code-review/scripts/prepare-cold-read.mjs) | Builds a blind (description- and commit-message-free) diff bundle with boundary tags for independent Cold Read verification |
| [audit-test-suite.mjs](skills/rn-dev-loop/scripts/audit-test-suite.mjs) | Classifies repository test files (behavioral vs runtime harness vs static source-text) and ranks subtraction candidates |
| [audit-dependencies.mjs](skills/rn-dependency-upgrade/scripts/audit-dependencies.mjs) | Classifies outdated RN/Expo packages (`pnpm`/`npm`/`yarn`/`bun`) into Tiers 1–4 and diffs local `patches/*.patch` files against upstream versions |
| [scan-native-changes.mjs](skills/rn-ota/scripts/scan-native-changes.mjs) | Splits JS-only vs native changes and patch hunks against a store binary baseline, enforces Expo SDK parity, and writes OTA restore lists |
| [rollback-plan.mjs](skills/rn-ota/scripts/rollback-plan.mjs) | Inspects EAS Update channel/runtime history read-only and emits verified `update:republish` or `update:roll-back-to-embedded` rollback commands |

## Agent Compatibility

- **Claude Code**: Supports `.claude-plugin/plugin.json`, `Skill` tool invocation, automatic session transcript discovery (`CLAUDE_CODE_SESSION_ID`), subagent judging, and `ReportFindings`.
- **Codex**: Ships `agents/openai.yaml` metadata per skill and supports `--no-transcript --files-from` session scoping and `::code-comment` directives.
- **Gemini / Antigravity / Cursor**: Opens `SKILL.md` directly from `.agents/skills/` and runs the same bundled scripts with text findings output.

## Repository Checks

Run all unit tests, Markdown link/frontmatter validation, and sanitization checks locally:

```bash
npm run check
```

## Roadmap (v2 Optional Modules)

Planned environment-dependent extensions built on top of `.agents/rn-skills.json`:
- `rn-device-qa` — Simulator, emulator, and physical device verification workflows
- `rn-release` — Store build, submission, and release-note adapters
- `rn-wiki` — Repository-local knowledge base maintenance

## License

[MIT](LICENSE)
