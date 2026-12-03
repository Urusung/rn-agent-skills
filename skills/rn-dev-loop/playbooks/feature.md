# Feature Playbook

New or changed user-visible behavior or UI. Copy these numbered steps into your task list before task-specific items.

1. Classify the request and record the goal in the state file when durable cross-session tracking applies (skip for plan-only or review-only requests).
2. Gather context (`SKILL.md`, Context): existing feature patterns, `.agents/rn-skills.json`, and governing `AGENTS.md` / `DESIGN.md` rules.
3. Fill the [Application Target Table](#application-target-table) whenever the feature can appear on multiple surfaces or apps. When structure, ownership, or the premise is open—or the change spans three or more features/screens or shared multi-app contracts—run [design-options.md](../references/design-options.md) before coding.
4. When UI or user-visible copy changes, run "Before Implementing" in [ui-system-gate.md](../references/ui-system-gate.md).
5. Implement within the smallest relevant feature boundary and run [Pre-review Diff Hygiene](../SKILL.md#pre-review-diff-hygiene) on this session's diff.
6. When UI or copy changes, run "After Implementing" in [ui-system-gate.md](../references/ui-system-gate.md).
7. Run self-review with [rn-code-review](../../rn-code-review/SKILL.md) (`SKILL.md`, Review Gate).
8. Run applicable validation commands (`SKILL.md`, Validation Gate) and verify UI/flow changes on simulator/device (or explicitly list unverified runtime paths).
9. Reconcile the Application Target Table against finished code and write the completion report.

## Application Target Table

Fill a compact target table whenever a feature can reach more than one screen surface or app in a monorepo. A frequent bug is adding behavior to one entry point (e.g., feed detail) while leaving sibling surfaces (e.g., search, modal player, mini-player, or secondary apps) inconsistent.

| Surface | App A (or Platform: iOS) | App B (or Platform: Android) |
|---|---|---|
| Primary screen / flow | | |
| Secondary / embedded surface | | |
| Mini / modal / background state (if applicable) | | |

- Fill each cell with `apply`, `skip: <reason>` (explicit user decision, product policy, or platform limit), or `n/a` when that app/platform lacks the surface. Any undecided cell is a product question for the user.
- Re-check every `apply` cell against the finished code before reporting completion.
