# Turning Recurring Defects into Structural Safeguards

Optional prevention tracking lives in `.agents/state/prevention-backlog.json`. While `.agents/state/dev-loop.md` logs individual tasks chronologically, the prevention backlog groups incidents sharing the **same root cause** so teams convert repeated bugs into permanent code, type, lint, or test safeguards.

## Registering and Grouping Causes

1. Search existing `id`, `cause`, and `occurrences` before adding a new entry. Group by verified root cause—never by superficial symptom similarity.
2. When the same root cause recurs, append `{ date, source, summary }` to the existing item rather than creating a duplicate entry.
3. For a new recurring cause, record a stable kebab-case `id`, `title`, `cause`, `risk` (`high` | `medium` | `low`), `status`, `occurrences`, and a concrete `nextAction`.
4. Prioritize safeguards in this order:
   1. **Make the bug impossible in shared code or types** (strongest).
   2. **Catch it automatically** via AST/lint/boundary/type check or regression test.
   3. **Tighten skill/review procedures** only when static or runtime automation cannot catch it.

## Status Lifecycle

| Status | Meaning |
|---|---|
| `observing` | Cause is hypothesized or single occurrence; collect more evidence |
| `ready` | Confirmed recurring or high-risk cause ready for a structural safeguard |
| `implementing` | Safeguard is being built in the current task |
| `guarded` | Real code, check, or regression test exists with dated execution proof |
| `deferred` | Explicitly deferred with rationale in `reason` |

Never mark an item `guarded` based only on a prose reminder in documentation. `guarded` requires real code/check/test files plus executed verification evidence. If a `guarded` cause recurs, reopen it to `ready` and diagnose why the guard failed.

## Shared-Checkout Discipline

Re-read `.agents/state/prevention-backlog.json` immediately before editing and update only the relevant item so concurrent sessions never overwrite each other's entries.
