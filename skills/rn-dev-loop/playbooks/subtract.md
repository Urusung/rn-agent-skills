# Subtract Playbook (Code, Test & Harness Deletion)

A workflow that only adds code accumulates drag over time. Use this playbook to deliberately **delete or consolidate** dead features, duplicated abstractions, low-signal/redundant tests, unused design tokens, or obsolete harness rules and hooks.

Copy these steps into the task list before task-specific subtasks (`SKILL.md`, Intake).

1. **Measure Before Deleting**: Record the baseline cost of the target area (lines of code, test file count and execution style via `node <skills-dir>/rn-dev-loop/scripts/audit-test-suite.mjs`, bundle size, or CI/local check duration).
2. **Audit Invariants & Blast Radius**:
   - Trace every consumer across apps, shared packages, navigation/modal registries, native config/patches, and build scripts.
   - For removed guards, fallbacks, or tests, inspect `git blame` and originating commit messages (`rn-code-review` Perspective B) to confirm whether the protected failure mode is already enforced by stronger types, behavioral tests, or architectural changes—or is still live.
   - Never delete a behavioral regression test unless an equivalent or stronger test still fails when the original bug is reintroduced.
3. **Delete or Consolidate in Focused Batches**: Keep deletions separate from unrelated feature additions so reviewers can verify removed invariants cleanly.
4. **Verify Nothing Regressed & Re-Measure**:
   - Run [rn-code-review](../../rn-code-review/SKILL.md) (emphasizing Perspective B `removed-behavior`, Perspective C `impact`, and [Cold Read](../../rn-code-review/references/cold-read.md) for large deletions).
   - Run applicable mechanical validation gates ([validation.md](../references/validation.md)) and runtime/device checks if UI or app behavior was touched.
   - Re-measure to confirm the reduction in code size, test bloat, or check duration.
5. **Report**: Summarize what was removed or consolidated, how surviving invariants remain protected, before/after measurements, and any deferred subtraction candidates.
