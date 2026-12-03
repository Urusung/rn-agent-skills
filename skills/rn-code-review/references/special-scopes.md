# Special Review Scopes & Coverage Sharding

Load this reference when reviewing a GitHub PR number, another worktree or historical commit, or a large scope where `review-ledger.mjs plan` reports `sharded=true`.

## PR Number Review

Review a pull request without checking out its branch or disturbing the local working tree:

```bash
gh pr view <n> --json number,title,body,state,baseRefName,headRefName,mergeCommit,files
git fetch origin <baseRefName> "+pull/<n>/head:refs/remotes/origin/pr/<n>"
H=<skills-dir>/rn-code-review/scripts/collect-review-scope.mjs

# Open PR
node $H branch --base origin/<baseRefName> --head origin/pr/<n> --materialize <scratch>/pr-<n>/files > <scratch>/pr-<n>/scope.json

# Merged PR
node $H branch --base "<mergeCommit>^1" --head <mergeCommit> --materialize <scratch>/pr-<n>/files > <scratch>/pr-<n>/scope.json
```

Pass `-R <owner>/<repo>` to `gh` if the checkout has multiple remotes.

- `git fetch` updates remote-tracking refs only; never switch the active branch.
- For merged PRs, diff against `<mergeCommit>^1...<mergeCommit>`. Diffing a merged branch head against `origin/main` yields an empty scope with an "already contained" warning—never treat an empty scope as "no defects".
- Cross-check collected files against `gh pr view --json files`. Omissions such as docs or markdown may be intentional; restore any omitted source/config files.
- Read `materializedPath` rather than the working tree (which may hold a different commit). Trace consumers at the PR revision with `git grep -n '<symbol>' <head-ref>` and `git show <head-ref>:<path>`.
- Compare the PR title/body against the actual diff and report discrepancies in `Impact Check`. Inspect existing PR review comments (`gh pr view <n> --comments`) so already-resolved findings are not repeated blindly.
- Post PR comments or reviews only after the user reviews the findings and explicitly asks.

## Reviewing Another Worktree or Historical Commit

When inspecting another worktree or historical commit, disclose the target path and revision in `Rule Check`:

- Collect a historical commit from the default checkout with `branch --base <commit>^ --head <commit> --materialize <scratch>/files`.
- Invoke the collector script from the current checkout by absolute path with `cwd` set to the target worktree (historical checkouts may contain older skill scripts).
- Use the current checkout's `AGENTS.md` / `DESIGN.md` as the active rule source unless the user explicitly asks to evaluate against historical rules.
- If a scratch worktree is needed to run repository-local static checkers (such as `scripts.uiCheck`) against a historical commit, create a detached scratch worktree outside the main checkout, run the check, and remove any temporary symlinks before `git worktree remove --force`:

```bash
node <skills-dir>/rn-code-review/scripts/collect-review-scope.mjs branch --base <commit>^ --head <commit> --materialize <scratch>/files
git worktree add --detach <scratch>/wt <commit>
# Run read-only checks inside <scratch>/wt, then clean up:
git worktree remove --force <scratch>/wt
```

## Large Scopes and Coverage Ledger

```bash
L=<skills-dir>/rn-code-review/scripts/review-ledger.mjs
node $L plan <scratch>/scope.json > <scratch>/shards.json
node $L check <scratch>/scope.json <scratch>/ledger.json
```

- `plan` groups files by feature/package directory into shards capped at 25 files or 2,000 lines (changed lines for change reviews; full-file lengths for full reviews). When `sharded=false`, review in the current context.
- When `sharded=true`, assign one read-only discovery reviewer per shard (up to 4 concurrently; announce shard counts above 8 upfront). Supply each reviewer with its shard file/hunk/materialized paths, mode/base/head/target tree, and absolute paths to `SKILL.md` and active references.
- Shard reviewers execute Step 2 (perspectives A–H) only, read outside their shard only to trace consumers, anchor findings inside their shard, and run no builds/tests. If the repo has a configured `scripts.uiCheck`, the root runs it once across the full scope and routes errors to the owning shards.
- Each reviewer returns candidates plus a coverage status (`reviewed` or `not-reviewed` with reason) for every assigned file. Merge all statuses into `{"files":[{"path","status","reason"}]}` and verify with `review-ledger.mjs check`.
- Retry missing or unreviewed files once with a fresh reviewer; disclose any remaining gaps. Never claim "all files reviewed" if `review-ledger.mjs check` fails.
- Deduplicate cross-shard candidates before Step 3; judges must be distinct from the reviewers who discovered the candidates. Without subagent delegation, process shards sequentially and run the same ledger verification.
