# Worktree Operating Procedure

Use an isolated git worktree whenever isolation matters more than editing the primary checkout directly.

## Use a Worktree When

- The current working tree contains unrelated uncommitted user changes.
- The task is large or spans multiple features, apps, or dependency upgrades.
- Multiple agents or sessions are active concurrently in the same repository.
- The change is risky (SDK upgrade, native patch rebase, architecture spike) and should be easy to discard cleanly.
- A review/fix loop must not disturb the user's active branch or staging index.

## Avoid a Worktree When

- The user explicitly asks to edit the current checkout.
- The task is a small documentation or isolated single-file edit on a clean tree.
- The current dirty files are exclusively the files being intentionally updated in this task.

## Branch Naming

Use a concise, lowercase, hyphenated branch name with the agent's or team's prefix (e.g., `codex/<task>`, `claude/<task>`, `feat/<task>`, `fix/<task>`). Preserve whatever branch name the host tool assigns if it created the worktree automatically.

## Procedure

1. Run `git status --short` in the primary checkout first.
2. Note unrelated dirty files before creating an isolated worktree.
3. Create the worktree outside the repository (e.g., `git worktree add -b <branch> <path> origin/main`).
4. Keep generated native folders, credentials, `.env*` files, and temporary symlinks out of commits.
5. Run the same `rn-code-review` and validation gates inside the worktree.
6. Push, open a PR, or merge back only when the user explicitly requests it.

## Stop Conditions

Ask the user before proceeding when:
- The worktree would need to modify files that already have conflicting uncommitted edits in the main checkout.
- The task requires moving or deleting user-created files outside the feature scope.
- The task requires signing credentials, remote builds, or production mutations.
