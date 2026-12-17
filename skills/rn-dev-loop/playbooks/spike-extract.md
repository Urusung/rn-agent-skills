# Spike & Extract Playbook (Bold Exploration -> Minimal Clean PR)

Use when conservative incremental edits are likely to get stuck in a local optimum—such as major startup/scroll/memory optimization, payload or bundle reduction, architectural simplification, or large-scale test-suite cleanup. Keep ordinary bugfixes and scoped features on their standard conservative playbooks.

Copy these steps into the task list before task-specific subtasks (`SKILL.md`, Intake).

1. **Lucidly Delusional Pre-Check (Reality & Tradeoffs First)**: Before committing to an ambitious target (e.g., cutting startup latency by 60%, reducing payload size by 80%, or halving test runtime), challenge the target first:
   - Identify physical/platform floors, multi-app compatibility constraints, and non-negotiable product invariants.
   - Define a **numeric target** and an automated **Verification Loop** command (benchmark, profiler trace, bundle analyzer, or simulator timing harness) so progress is measured objectively.
   - Ask the user before altering user-visible behavior or dropping supported capabilities.
2. **Isolate a Spike Worktree**: Create a dedicated worktree (see [worktrees.md](../references/worktrees.md)) so bold exploratory edits never pollute the primary checkout or active PR branches. Record the baseline metric before editing.
3. **Run the Bold Exploration Loop**: Test structural changes—removing redundant layers, introducing caching, parallelizing work, or rewriting hot paths—while re-running the Verification Loop after every hypothesis until the target is hit or a physical floor is proven.
   - Do not optimize for PR tidiness during the spike; the goal is a **proof of possibility** backed by measurements.
   - Stop once the target is proven, the floor is documented, or the iteration budget is reached.
4. **Extract the Minimal Production PR**: Treat a large exploratory diff as a reference artifact, never as a mergeable PR:
   - Identify the minimal mechanisms that deliver the bulk of the measured gain (often 70–85% of the win in a small fraction of the diff).
   - Start a clean worktree from the base branch and re-implement only those proven mechanisms cleanly under `AGENTS.md` / `DESIGN.md` and project boundaries.
   - Re-run the exact Verification Loop on the extracted PR to confirm the before/after metrics hold.
5. **Run Full Gates on the Extracted PR**: Complete `Pre-review Diff Hygiene`, [UI system gate](../references/ui-system-gate.md) (when UI changed), [rn-code-review](../../rn-code-review/SKILL.md) including [Cold Read](../../rn-code-review/references/cold-read.md), [validation.md](../references/validation.md), and device/simulator checks where runtime behavior changed.
6. **Clean Up & Report**: Report baseline vs spike vs extracted PR numbers, diff-size reduction, rejected hypotheses, and remaining tradeoffs.
