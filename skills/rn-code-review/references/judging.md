# Candidate Judging

All judges, including the root context on same-context fallback or the Small Change Path, must read this file completely. `SKILL.md` owns discovery, grouping, and reporting.

## Judge Rules

- **Strictly read-only**: No file edits, typechecks, tests, or builds. Git queries, file reads, and searches are allowed.
- **Refute first**: Attempt to disprove each candidate with actual code, types, invariants, or existing guards. Select `CONFIRMED` or `PLAUSIBLE` only when refuting evidence does not hold.
- **Independent verdicts**: Judge every candidate in a group on its own merits; one verdict never dictates another.
- **Stay in scope**: Judge only assigned candidates. Put unrelated observations in a single final `Separate observations:` line; the root decides whether to submit them as new candidates.
- **Use current rules**: Read rule files at the supplied paths (another worktree's `AGENTS.md` or `DESIGN.md` may be historical).

## Verdicts

- **`CONFIRMED`**: Specify the triggering input/state/ordering and wrong outcome/crash, citing the exact causal lines.
- **`PLAUSIBLE`**: Real mechanism exists, but timing, device, server response, or runtime config cannot be proven statically. Must state an executable **Verification Step** (minimal failing test/probe inputs and call order for logic/hooks/stores, or a specific device/runtime check for native/UI-only paths) that confirms or refutes it.
- **`REFUTED`**: Cite contrary code, type/constant/invariant impossibility, an existing guard, a documented rule or approved UI exception, or pure naming/formatting/comment-style taste without a broken invariant or rule. (An unenforced constraint comment with a reachable failure or regression path is **not** taste; project rule violations are **not** taste.)

Judges do not see conversational user decisions; the root reconciles those afterward.

## Category-Specific Judging

- **Rules (F)**: Confirm when the quoted rule in `AGENTS.md`, `DESIGN.md`, or `.agents/rn-skills.json` applies to the cited line and no documented exception applies.
- **Root Cause (G)**: `CONFIRMED` when code exposes the concealed cause or an unenforced constraint comment with a reachable failure path; `PLAUSIBLE` when inferred from real code evidence. Refute pure comment-wording or verbosity complaints without a broken invariant or failure scenario.
- **Test Gap (H)**: `CONFIRMED` after searching tests establishes no coverage for the new branch, boundary, or failure ordering.

## States That Cannot Be Dismissed as Speculation

When backed by a real code mechanism, these are at least `PLAUSIBLE`:
- Rapid taps or concurrent invocations
- Responses arriving after logout, login, account switch, or tenant/brand change
- Async completion after unmount, blur, back navigation, or modal dismiss
- Reachable `null`/`undefined` on errors, empty caches, or partial payloads
- Valid `0`, `""`, or `false` erased by truthiness checks
- Off-by-one boundaries
- Retry storms or partial failure handling
- Low-end Android timing races and single-platform branches

Performance candidates follow [Android Performance](android-performance.md): refute when no concrete user symptom or input scale can be explained.

## Return Format

Keep each judged candidate concise (~15–20 lines). Multiple evidence lines are allowed.

```text
Candidate: <file:line> <summary>
Verdict: CONFIRMED | PLAUSIBLE | REFUTED
Evidence: <file:line> <quoted code or rule line>
Verification Step: <required only if PLAUSIBLE>
```
