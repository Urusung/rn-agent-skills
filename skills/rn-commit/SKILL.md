---
name: rn-commit
description: Analyze Git changes in a React Native or Expo repository, group independent work into clean atomic commits, preserve outside-group staged content, exclude sensitive and governance files, run mandatory rn-code-review checks before committing RN code, and execute only user-approved commit groups. Use when planning, splitting, or creating commits.
---

# RN Commit

Group and commit React Native or Expo repository changes cleanly without polluting feature commits with unrelated session edits, secrets, generated native folders, or governance docs.

Respond in the user's language while keeping code identifiers, file paths, and commands verbatim.

## Goal and Invariants

- Commit only when explicitly requested or after proposed groups and messages are approved.
- **Keep governance docs separate**: Exclude files listed in `.agents/rn-skills.json#commit.excludeFiles` (default `AGENTS.md`) from feature commits; commit rule updates only when requested as a standalone docs group.
- **Never commit secrets or generated artifacts**: Exclude `.env`, `.env.*`, `*.jks`, `*.p8`, `*.p12`, `*.key`, `*.mobileprovision`, `*.pem`, `node_modules/`, `.expo/`, `.turbo/`, `dist/`, and Expo CNG `managedNativeDirs`. Never delete or revert user files.
- **Inspect unrestricted index before every commit**: Run unrestricted `git diff --cached` to prove the entire index matches the approved group at file and hunk level.
- **Preserve staged vs unstaged boundaries**: Save outside-group staged content as temporary patches outside the repository before unstaging, and restore it after committing.
- **Never push or open a PR unless explicitly requested**: Push authorization is not PR authorization. Never add `Co-Authored-By` trailers unless the user asks.

## Workflow

### 1. Inspect Scope

```bash
git status --short
git diff --stat
git diff --cached --stat
git diff --name-status --diff-filter=ACDMRTUXB
git diff --cached --name-status --diff-filter=ACDMRTUXB
git ls-files --others --exclude-standard
```

Cross-check staged, unstaged, and untracked files including renames and deletions. Stop immediately if merge conflicts exist.

- **Staged-only request**: Propose, review, and commit only the initial index—exclude unstaged/untracked changes and never invoke `git add`.
- **Shared checkout (default)**: Collect [Session Review](../rn-code-review/SKILL.md#session-review) scope so only this session's files and hunks are proposed; list other sessions' dirty files as excluded and preserve them untouched.
- **Exclusive worktree**: All uncommitted worktree changes belong to the current task.
- **Branch safety**: If on `main`/`master` or a temporary agent branch, confirm the target branch before committing. Never move a branch ref checked out in another worktree via `git update-ref` or `git branch -f` (`git worktree list` first).

### 2. Exclude Unsafe or Out-of-Scope Files

Remove excluded files (governance docs unless explicitly requested, secrets/keys, generated native/build folders, other-session changes) from the commit plan even if currently staged, and disclose every exclusion clearly. Proposal stays strictly read-only.

### 3. Group for Functional Completeness

Functional completeness always precedes file-type splitting:
- Each commit (plus earlier commits in the sequence) must compile and keep required dependencies, types, and contracts intact—never depend on files left in a later commit or unstaged tree.
- Group related screens, hooks, services, tests, and feature-specific translations together.
- Keep `package.json` + lockfile changes together with the feature or dependency commit that requires them.
- Keep independent app/brand configs, workspace tooling, and `.agents/skills/**` in separate commits.
- Split mixed files by hunk only when hunks are genuinely independent.

### 4. Mandatory RN Review Gate

When committing React Native source files (`.ts`, `.tsx`, `.js`, `.jsx`, native modules, config plugins) and `.agents/rn-skills.json#commit.requireReviewForRn` is not `false`:
- Run [rn-code-review](../rn-code-review/SKILL.md) on the matching scope (`session`, `changed`, or `staged --materialize <scratch>/files`) before committing.
- If `.agents/rn-skills.json#scripts.uiCheck` is configured, run it against the staged/proposal scope.
- Block the commit group on unresolved `[CRITICAL]` or actionable `[WARNING]` findings and report location, rule/cause, and fix direction.

### 5. Propose Groups and Messages

Match the repository's existing commit style from `git log --oneline -12` (respecting `.agents/rn-skills.json#commit.language`, default `match-git-log`):
- Concise Conventional Commit subject (`type(scope): summary`, ~72 chars): `feat`, `fix`, `refactor`, `chore`, `docs`, `test`, `style`.
- Short dash bullets in the body only when needed to explain *why* or key non-obvious details; include only verified facts from the diff and validation. Omit ceremonial summaries.

Present each proposed group (files, message, validation status, exclusions) and wait for approval unless the user already authorized immediate execution.

### 6. Preserve Index, Stage, Validate, Commit

1. Record `HEAD`, original staged files/hunks, and original `git write-tree` OID. Back up `git diff --cached --binary --full-index` to a temporary file outside the repository.
2. Save outside-group staged content before unstaging:
   ```bash
   git diff --cached --binary --full-index -- <outside-files...> > <scratch>/deferred.patch
   git restore --staged --source=HEAD -- <outside-files...>
   ```
   For mixed files, unstage only outside hunks (`git restore --staged -p` or index patch) and save the exact diff between selected index tree and original index tree.
3. Stage approved files/hunks (`git add` for whole files, `git add -p` for partial files; never run `git add` in staged-only mode).
4. Inspect unrestricted `git diff --cached --name-status` and `git diff --cached` to confirm exact match.
5. Run required validation from `.agents/rn-skills.json#scripts` matching the staged group (typecheck, boundaries, tests, UI check). Revalidate whenever inputs changed since earlier runs.
6. Write the reviewed commit message to a temporary file outside the repository and run `git commit -F <scratch>/msg.txt`.
7. Verify `git show --stat --oneline HEAD`, then restore any non-empty deferred staged patch (`git apply --cached --check` then `git apply --cached`) and confirm working tree integrity.
8. On failure: if `HEAD` did not move, restore the original index cleanly from saved patches and never run `git reset --hard` or `git stash`. Keep backup patches until restoration is verified.
