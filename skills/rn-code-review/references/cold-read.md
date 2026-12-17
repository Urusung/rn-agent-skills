# Cold Read Verification (Independent Blind Diff Audit)

A **Cold Read** checks whether a diff actually does what its author or PR description claims—and catches hidden side effects, dropped guards, or scope creep—by hiding author prose and reviewing only the code changes from a clean context.

## When to Run

- Before opening or merging any change that does not qualify for the [Small Change Path](../SKILL.md#small-change-path) (over 3 files or 100 changed lines, or touching shared state, auth, payments, navigation, API contracts, build config, or native code).
- During post-implementation self-review (`rn-dev-loop` Review Gate) whenever the author wrote the code in the same session and a fresh read-only context or second model is available.
- Skip only for Small Change Path edits or when explicitly excluded by the user (disclose in `Rule Check`).

## Separation Rules

1. **Hide intent from the reader.** Never pass the PR title, PR description, commit messages, branch name, or prior conversation to the cold reader.
2. **Build a deterministic blind bundle** using the bundled helper script:

```bash
node <skills-dir>/rn-code-review/scripts/prepare-cold-read.mjs changed
node <skills-dir>/rn-code-review/scripts/prepare-cold-read.mjs branch --base origin/main --head HEAD
node <skills-dir>/rn-code-review/scripts/prepare-cold-read.mjs staged
```

3. **Run an independent reader** (a different model when multi-model orchestration is available, otherwise a clean read-only subagent) with only the blind bundle and read-only file access:
   - Summarize actual user-visible and internal behavior changes strictly from the diff.
   - List every touched boundary (`export-contract`, `state-store`, `api-network`, `payment-auth`, `navigation-modal`, `config-native`).
   - Flag any unstated side effects, removed guards, fallbacks, or unrelated edits.
4. **Grade alignment** against the stated goal or PR description:

| Grade | Meaning | Gate Action |
|---|---|---|
| `A` | Blind summary matches stated goal/PR description and accounts for every touched boundary. | Pass |
| `B` | Minor description omission or imprecise phrasing with no hidden behavioral change or unstated risk. | Update PR description or summary before commit/PR |
| `C` | Material mismatch: unstated behavior change, dropped guard/invariant, unintended scope creep, or claimed behavior absent from the diff. | **Block** completion/PR until fixed and re-read |

## Reporting

In [Rule Check](output-format.md#rule-check), report:
- `Cold Read: <A|B|C|skipped (<reason>)>`
- Separation mode (e.g., `cross-model fresh context`, `fresh read-only subagent`, or `skipped: Small Change Path`)
- Any mismatch found and how it was resolved.
