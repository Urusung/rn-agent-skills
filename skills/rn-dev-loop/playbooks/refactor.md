# Refactor Playbook

Structural improvement whose intended user-visible behavior stays unchanged. Copy these numbered steps into your task list before task-specific items.

1. Record the classification in the state file when durable tracking applies (skip for plan-only or review-only requests).
2. Write down the exact invariants and behavior that must not change, and trace every direct and indirect consumer of symbols you plan to move, rename, or delete. When multiple module boundaries or ownership shapes are viable, compare them using [design-options.md](../references/design-options.md) before moving code.
3. Keep the diff tightly scoped to the requested refactor, and run [Pre-review Diff Hygiene](../SKILL.md#pre-review-diff-hygiene) to remove leftover compatibility wrappers, dead exports, and narrating comments.
4. When screens or UI components change, run [ui-system-gate.md](../references/ui-system-gate.md).
5. Run self-review with [rn-code-review](../../rn-code-review/SKILL.md) (`SKILL.md`, Review Gate).
6. Run affected typechecks, boundary checks, and regression tests (`SKILL.md`, Validation Gate); verify unchanged UI appearance and behavior on simulator/device when UI was touched.
7. Report what moved or simplified, which invariants were proven unchanged, and how.
