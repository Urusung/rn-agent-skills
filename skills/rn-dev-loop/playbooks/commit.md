# Commit Playbook

Group and commit existing changes cleanly. Copy these numbered steps into your task list before task-specific items.

1. Use [rn-commit](../../rn-commit/SKILL.md) for commit planning, splitting, or execution. Ensure `rn-code-review` ran first for any React Native source changes.
2. If the user asked for commit preparation, grouping, or message proposals, present the plan and stop for approval.
3. When the user explicitly authorizes committing (or approves the proposed groups), stage only approved files/hunks while preserving any outside-group staged content, verify unrestricted `git diff --cached`, and commit.
4. Keep application features, build/workspace configuration, dependency upgrades, and `.agents/skills/**` tooling in separate commits unless atomicity truly requires bundling them.
5. Exclude governance rule files listed in `.agents/rn-skills.json#commit.excludeFiles` (default `AGENTS.md` unless explicitly committing a rule change), `.env*` files, signing credentials/certificates, and generated native directories.
6. Never push or open a PR unless explicitly requested.
