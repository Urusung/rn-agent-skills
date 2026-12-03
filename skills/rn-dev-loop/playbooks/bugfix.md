# Bugfix Playbook

Incorrect behavior, crash, data corruption, or regression. Copy these numbered steps into your task list before task-specific items.

Every bugfix includes a **same-cause sweep** before completion.

1. Record the classification and reported symptom in the state file when durable tracking applies (skip for plan-only or review-only requests).
2. Reproduce or trace the reported path first. Match the exact screen, entry path, auth/account state, platform, OS/device class, and orientation; for performance bugs, establish a baseline before changing code ([rn-performance](../../rn-performance/SKILL.md)).
3. Name the root cause as a **pattern** (a prop combination, an unguarded hook, a layout cascade, a missing identity/abort guard, an overloaded flag). Search the codebase across all features and apps (`rg` / `git grep`) for every other caller or sibling sharing that pattern. For async, payment, retry, persisted-pending, modal-callback, or route-ownership bugs, start with the recurring patterns in [Implicit State Machines](../../rn-code-review/references/state-machines.md#4-five-recurring-production-failure-patterns).
4. Fix every same-cause instance in the same change, or explicitly list deferred instances with reasons. When choosing between a quick workaround and a root fix carries meaningful trade-offs (for example JS mitigation vs native patch, or shared contract change), compare options with [design-options.md](../references/design-options.md). Lock the invariant with types, runtime guards, or a failing-then-passing regression test rather than constraint comments, then run [Pre-review Diff Hygiene](../SKILL.md#pre-review-diff-hygiene).
5. For platform or device-class issues (tablets, foldables, notched devices, new OS versions), check for a shared fix first (shared frame, hook, navigator option, or config) before patching individual screens.
6. When UI changes, run [ui-system-gate.md](../references/ui-system-gate.md). When behavior spans multiple surfaces or apps, fill the [Application Target Table](feature.md#application-target-table).
7. Run self-review with [rn-code-review](../../rn-code-review/SKILL.md) (`SKILL.md`, Review Gate).
8. Run validation (`SKILL.md`, Validation Gate) and verify the fix on the reproduced path/test.
9. Include the **Same-Cause Sweep** table in the completion report: location, same cause (yes/no), fixed or left and why.
