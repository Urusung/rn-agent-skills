# Review Output Format

Report `rn-code-review` results in the exact section order below. Write prose in the user's language while preserving structured verdict labels (`CONFIRMED` / `PLAUSIBLE`) and code identifiers.

## Findings

Order by severity (`[CRITICAL]` → `[WARNING]` → `[INFO]`), then `CONFIRMED` before `PLAUSIBLE`. State "No defects found" (or equivalent in the user's language) if empty. Use one reporting channel:

### Claude Code (`ReportFindings` tool if available)

Call `ReportFindings` once (load deferred schema first if required). Empty findings pass an empty array. Do not repeat full finding prose afterward; give a brief count/priority summary, then the remaining sections.

| Field | Content |
|---|---|
| `file`, `line` | Repository path and start line (relocate materialized/historical line to current checkout when possible; omit `line` for file-level findings) |
| `summary` | Severity tag + behavioral defect sentence (< 80 chars) |
| `short_summary` | Severity tag + concise claim (< 60 chars, no long cause/effect clause) |
| `failure_scenario` | Triggering condition → impact; concise `Evidence:`, `Fix Direction:`, and `Verification Step:` (required for `PLAUSIBLE`) |
| `category` | Discovery perspective category (`correctness`, `removed-behavior`, `impact`, `data-safety`, `rn-pitfall`, `ui-navigation`, `android-performance`, `data-platform`, `state-machines`, `altitude`, `test-coverage`) |
| `verdict` | `CONFIRMED` or `PLAUSIBLE` |

When updating a previously tool-reported finding's status after fixing, re-report the list with `outcome`: `fixed`, `no_change_needed`, or `skipped`.

### Codex (`::code-comment` directives if supported)

Use `::code-comment` directives with severity in the title, start the body with `Verdict: CONFIRMED` or `Verdict: PLAUSIBLE`, and summarize top priorities in prose without duplicating every full finding.

### Text Fallback (Gemini / Cursor / CLI)

For each finding include:
- **Title**: `[CRITICAL|WARNING|INFO] <behavioral outcome>`
- **Location**: `path/to/file.tsx:line`
- **Verdict**: `CONFIRMED` or `PLAUSIBLE`
- **Failure Scenario**: Triggering input/order/platform → user or system harm
- **Evidence**: Quoted code line, rule citation, or source commit hash
- **Fix Direction**: Minimal concrete change at the owning layer
- **Verification Step** *(required for `PLAUSIBLE`)*: Minimal failing test inputs/call order or exact device/runtime reproduction sequence

`rn-dev-loop` requires fixing `[CRITICAL]` and actionable `[WARNING]` findings before commit, and resolving `PLAUSIBLE` findings with execution evidence (reproducing test/probe or device check) rather than speculative patches or prose dismissals.

## Impact Check

Summarize reviewed symbols and contracts, direct and indirect consumers, affected apps/screens/services, propagation stopping boundaries, static-analysis gaps (dynamic registries/dispatch), and needed tests or runtime scenarios. If there is no broader impact, briefly cite the consumer search that confirmed it. Keep actual defects in `Findings` only.

When a change review alters user-visible behavior, include a concise one-line `Before -> After` summary with supporting `file:line`, even when `Findings` is empty.

## Accepted / Deferred

Include only explicit current-session user acceptances or deferrals. Never import stale history or hide unaccepted defects here. Omit this section if empty.

## Rule Check

Briefly report active rule tracks, perspective candidate/refuted counts (including user-decision reclassifications), delegated vs same-context judging (or Small Change Path eligibility), Cold Read grade and separation (`Cold Read: A|B|C|skipped (<reason>)`), and any skipped perspectives with reasons. For sharded reviews, report shard count, ledger verification result, and any unreviewed files with reasons.

## Validation Handoff

Reference real commands from `.agents/rn-skills.json#scripts` (or observed `package.json` scripts). Reuse valid same-source results; report executed checks, any configured UI check counts/judgments, minimal remaining commands to run, `PLAUSIBLE` confirmation scenarios, and runtime platforms/screens to verify.

## Residual Risk

List external API, backend contract, native build, store/OTA, or physical-device risks that cannot be proven from source alone. Omit if none. Even when `Findings` is empty, disclose the reviewed scope, loaded references, and any unexecuted validation.
