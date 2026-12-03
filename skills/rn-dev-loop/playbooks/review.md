# Review Playbook

Inspect changes, a branch, a PR, or specific files without editing unless fixes are requested. Copy these numbered steps into your task list before task-specific items.

1. Select the narrowest matching scope (`session`, `changed`, `staged`, `branch`, PR number, or `path`).
2. Run [rn-code-review](../../rn-code-review/SKILL.md) strictly read-only, following its scope, independent judging, and output format rules.
3. Do not modify repository files (including `.agents/state/dev-loop.md`) or touch Git staging unless the user also requested fixes. When fixes are requested, resolve `[CRITICAL]`/`[WARNING]` `PLAUSIBLE` findings via failing reproduction test or device check before patching or refuting, fix confirmed findings, and re-review the fixed files (`SKILL.md`, Review Gate).
4. Post PR comments or reviews only after the user reads the findings and explicitly asks.
5. Lead with findings, followed by impact and anything the review could not verify statically.
