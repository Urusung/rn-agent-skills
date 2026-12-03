# Hotfix Playbook

Urgent production fix that may skip broad cleanup but never skips core safety checks. Copy these numbered steps into your task list before task-specific items.

1. Record the classification and urgency reason in the state file (skip for plan-only or review-only requests).
2. Follow steps 2–5 of [bugfix.md](bugfix.md): reproduce/trace the failure, name the cause pattern, and sweep for same-cause siblings. Fix the urgent path now and list any deferred siblings with explicit reasons.
3. Skip broad refactors and unrelated cleanup; still run [Pre-review Diff Hygiene](../SKILL.md#pre-review-diff-hygiene) on artifacts introduced by your own patch.
4. Keep mandatory safety checks: self-review (`SKILL.md`, Review Gate), affected typechecks/boundaries/tests (`SKILL.md`, Validation Gate), and verification of the fixed path.
5. If shipping via OTA update or store build, verify eligibility through [release.md](release.md).
6. Report the fix, checks executed, and follow-up cleanup deferred for later.
