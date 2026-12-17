---
name: rn-dev-loop
description: End-to-end engineering workflow router for React Native and Expo repositories (single-app or monorepo). Handles features, bugfixes, copy edits, refactors, spike-extract optimizations, deliberate subtraction, reviews, commit prep, hotfixes, and release readiness through structured playbooks, optional pre-code design options, pre-review diff hygiene, mandatory rn-code-review self-review with Cold Read, plausible-finding execution proof, and fast local validation gates. Stops at the plan for direction/plan-only requests, runs read-only rn-code-review for review-only requests, and executes full implementation + verification when implementation is requested.
---

# RN Dev Loop

Coordinate React Native and Expo engineering tasks through consistent quality gates instead of ad hoc coding, reviewing, and committing. Your repository's `AGENTS.md` (or `CLAUDE.md`) and `.agents/rn-skills.json` (created by [rn-setup](../rn-setup/SKILL.md)) are the source of truth; this skill controls workflow order, specialist routing, durable state, and stop conditions.

Respond in the user's language while keeping code identifiers, file paths, and commands verbatim.

## Request Entry Points

- **Direction or plan-only request** (e.g., "plan only", "design approach first"): Read relevant code, `AGENTS.md`, `.agents/rn-skills.json`, and the matching playbook strictly read-only. Present target files, high-risk rules, multi-surface/multi-app target table (when applicable), design options (when open), and validation plan, then **stop**. Do not edit repository files (including `.agents/state/dev-loop.md`) or run mutating Git commands.
- **Implementation request**: Execute the loop end to end. Whenever React Native application code changes, run [rn-code-review](../rn-code-review/SKILL.md) as a mandatory self-review before completion (if no RN app code changed, state the reason and skip), then complete project validation and runtime/device verification for UI or flow changes. If invoked with no task, ask what behavior should change.
- **Review-only request** (e.g., "review only", "review PR #42"): Follow [review.md](playbooks/review.md) and run [rn-code-review](../rn-code-review/SKILL.md) strictly read-only without modifying files or Git staging. If review + fix are requested together, finish the read-only review first, fix confirmed defects, and re-review the fixed files.

## Source Precedence

When instructions conflict, follow this order:

1. User's latest explicit request.
2. Repository rule docs (`AGENTS.md` / `CLAUDE.md` and `DESIGN.md`).
3. Project profile (`.agents/rn-skills.json`).
4. Targeted specialist skills (`rn-code-review`, `rn-motion`, `rn-performance`, `rn-dependency-upgrade`, `rn-ota`, `rn-commit`, `rn-setup`).
5. Verified code patterns in the touched feature area.
6. This orchestration skill.

## Agent Compatibility

Codex, Claude Code, Gemini, and Cursor share the same skill files. Resolve `<skills-dir>` from the directory containing this `SKILL.md` (project `.agents/skills` / `.claude/skills`, or global `~/.agents/skills` / `~/.claude/skills`).

| Step | Codex | Claude Code | Gemini / Cursor |
|---|---|---|---|
| File edits | `apply_patch` | `Edit` / `Write` | File edit tool |
| Invoke sibling skill | `$rn-code-review session` | Skill tool (`rn-code-review`) | Open `<skills-dir>/<skill>/SKILL.md` and follow it |
| Search code | `rg`, `rg --files` | `Grep` / `Glob` | `rg` if on `PATH`, else `git grep` / `grep -rn` |
| Track playbook steps | `update_plan` | Task checklist tool | Step checklist tool |
| Worktree branch prefix | `codex/` | App prefix or `claude/` | App or user-specified prefix |

## State File (Optional Durable Memory)

Use the path configured in `.agents/rn-skills.json#stateFile` (default `.agents/state/dev-loop.md`) for substantial implementation tasks that benefit from durable cross-session memory. **Skip state-file writes for plan-only, review-only, and trivial one-off tasks**, or when the user prefers not to track `.agents/state/`.

When multiple agents share a checkout:
- Read only the top entries or search (`rg`/`git grep`); never load an entire long history file.
- Insert new entries directly below `# Dev Loop State` (newest first).
- Re-read the top right before editing and touch only your own entry. Never overwrite or reorder another session's entry.

## Workflow

### 1. Intake

Classify the request before editing and open its playbook:

| Type | Use for | Playbook |
|---|---|---|
| `feature` | New or changed user-visible behavior or UI | [feature.md](playbooks/feature.md) |
| `bugfix` | Incorrect behavior, crash, data issue, regression | [bugfix.md](playbooks/bugfix.md) |
| `refactor` | Structural change with intended behavior unchanged | [refactor.md](playbooks/refactor.md) |
| `spike-extract` | Bold benchmarked optimization or structural proof-of-possibility followed by clean minimal PR extraction | [spike-extract.md](playbooks/spike-extract.md) |
| `subtract` | Deliberate removal or consolidation of dead code, low-signal/redundant tests, unused tokens, or stale harness guards | [subtract.md](playbooks/subtract.md) |
| `review` | Read-only review of changes, branch, PR, or paths | [review.md](playbooks/review.md) |
| `commit` | Group and commit existing changes safely | [commit.md](playbooks/commit.md) |
| `release` | Store build, submit, OTA eligibility, or release readiness | [release.md](playbooks/release.md) |
| `hotfix` | Urgent fix that skips broad cleanup but keeps safety gates | [hotfix.md](playbooks/hotfix.md) |

- Copy the playbook's numbered steps into your task list before task-specific subtasks. Keep inapplicable steps marked `skip: <reason>`.
- Mixed requests follow every matching playbook. Any task touching UI or user-visible copy also runs the [UI system gate](references/ui-system-gate.md).

### 2. Context

Read only what is needed: `git status --short` (never revert unrelated dirty files), `.agents/rn-skills.json` (if present; suggest `rn-setup` if absent on a complex repo), relevant source files, governing `AGENTS.md` / `DESIGN.md` sections, and matching specialist skills.

### 3. Plan

Create a short plan for non-trivial work: files/modules to touch, high-risk rules, real validation commands from `.agents/rn-skills.json#scripts`, release/OTA impact (if any), and user decisions needed.

- When structure, ownership, or the problem premise is open—or the change spans three or more features/screens or a shared multi-app contract—run the [Design Options Protocol](references/design-options.md) before coding. Skip it for straightforward local fixes and urgent `hotfix` work.
- When a feature can appear on multiple surfaces or apps, fill the [Application Target Table](playbooks/feature.md#application-target-table).
- Stop for user input only when a product decision, credential, release target, or destructive action is needed. For plan-only requests, present this plan and stop.

### 4. Implement

Implement conservatively inside the smallest relevant feature boundary:
- Reuse existing shared UI primitives, theme tokens, and navigation/modal patterns.
- Treat midrange/low-end Android performance as the default UI constraint.
- Preserve app/brand separation in multi-app monorepos and layer boundaries (`app -> features -> shared`).
- Load specialist skills when entering their domain ([specialist-skills.md](references/specialist-skills.md)): [rn-motion](../rn-motion/SKILL.md), [rn-performance](../rn-performance/SKILL.md), [rn-dependency-upgrade](../rn-dependency-upgrade/SKILL.md).

#### Pre-review Diff Hygiene

Right after implementing—and before running `rn-code-review`—inspect only this session's diff to remove AI-generated bloat without broadening task scope:
- Remove obvious/narrating comments, commented-out code, single-use indirection wrappers, unreachable defensive branches, dead exports/flags, and unrelated formatting churn.
- Upgrade constraint comments (`// do not ...`, `// must ...`, `// hack`) into types, runtime guards, or regression tests wherever feasible. Keep comments that document non-obvious invariants, upstream/platform bug references, or explicit user/product decisions.
- In `hotfix`, clean only artifacts introduced by your own patch.

### 5. UI System Gate

Run [ui-system-gate.md](references/ui-system-gate.md) for any change touching screens, visual components, controls, sheets, forms, lists, empty/loading/error states, or user-visible copy.

### 6. Review Gate

Run [rn-code-review](../rn-code-review/SKILL.md) whenever React Native application, config, plugin, or native code changes. After implementation, run this self-review before reporting completion without waiting for the user to ask.

- Use [Session Review](../rn-code-review/SKILL.md#session-review) in a shared checkout and `changed` in a session-exclusive worktree.
- Fix `[CRITICAL]` and actionable `[WARNING]` `CONFIRMED` findings before moving to commit prep, then re-review the fixed files. Re-review whenever later edits, merges, or rebases touch reviewed code.
- Resolve `[CRITICAL]` and `[WARNING]` `PLAUSIBLE` findings with **execution evidence** before closing them—never apply speculative patches or dismiss them with prose alone:
  1. When testable in logic, hooks, stores, or component contracts, write and run a minimal failing regression test or probe from the finding's `Verification Step` first. If it reproduces, promote to `CONFIRMED`, fix the cause, keep the regression test, and re-review the fixed files. If execution + code tracing prove the path unreachable or already guarded, record the executed scenario and close as refuted.
  2. When the mechanism depends on native runtime, layout, keyboard, gestures, or OS behavior that JS tests cannot prove, verify it on a simulator/emulator or device and attach the result.
  3. When external blockers prevent execution proof, keep the finding open in `Residual Risk` instead of marking it resolved.
- Lead the completion report with the review result: mode, file count, confirmed findings found and fixed, how each `PLAUSIBLE` finding was resolved, and any remaining risk.

### 7. Validation Gate

Follow [validation.md](references/validation.md) using the real commands recorded in `.agents/rn-skills.json#scripts` (or verified in `package.json`):

- Run the narrowest matching `typecheck` (root + affected apps in monorepos), `boundaries` (when imports/layers change), `uiCheck` (if configured and UI changed), `lint` (if configured), and targeted tests covering changed behavior and callers (including any regression test added for a `PLAUSIBLE` finding).
- Own the fix-and-rerun repair loop directly until checks pass or a real external blocker stops progress. Never invent fake passing scripts; report absent checks honestly as `not configured`.
- For UI or interactive flow changes, note what was verified in simulator/emulator/device versus what remains unverified—unit tests and typechecks never prove native layout, keyboard, gesture, or visual correctness.

### 8. Commit Gate

Group and commit through [commit.md](playbooks/commit.md) using [rn-commit](../rn-commit/SKILL.md) after review passes. Never stage, commit, push, or open a PR unless explicitly requested.

### 9. Release Gate

Classify store-build vs OTA eligibility through [release.md](playbooks/release.md) and route OTA eligibility checks, native-path restoration, publishing, and rollbacks to [rn-ota](../rn-ota/SKILL.md). Never run remote builds, submissions, or OTA publishes without explicit user authorization and an explicit target app/channel.

### 10. State & Prevention Update

Update the optional state file (`.agents/state/dev-loop.md`) for substantial tasks with a compact entry (`Status`, `Type`, `Scope`, `Decisions`, `Validation`, `Next`), and record recurring root causes using [prevention.md](references/prevention.md).

## Worktree Isolation

Use an isolated git worktree for large, risky, dependency-upgrade, or parallel tasks when the active checkout has unrelated uncommitted changes ([worktrees.md](references/worktrees.md)).

## Completion Criteria

Before finishing an implementation task, confirm:
- Every step of the matching playbook is done or explicitly marked `skip: <reason>`.
- Implementation and `Pre-review Diff Hygiene` are complete.
- Self-review (`rn-code-review`) completed and summarized first (including execution resolution for any `[CRITICAL]`/`[WARNING]` `PLAUSIBLE` findings), or skipped with explicit reason.
- Applicable real validation scripts passed, or unconfigured/skipped checks disclosed honestly.
- Multi-surface/multi-app target tables (features) or same-cause sweep lists (bugfixes) checked and included.
- No unrequested staging, commit, push, PR, or release action was performed.
