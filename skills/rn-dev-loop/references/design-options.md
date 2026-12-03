# Design Options Protocol

Use this protocol during `rn-dev-loop` Plan (Step 3) only when the architecture, ownership, or premise of a change is genuinely open. Skip it for straightforward local fixes, routine UI tweaks, and urgent `hotfix` work.

## When to Run

Run before writing code when any of these apply:
- More than one viable architectural shape exists (shared hook vs screen wrapper, shared primitive extension vs dedicated component, client store vs React Query authority, JS mitigation vs native patch).
- The change spans three or more features/screens or modifies a shared multi-app contract (navigation, modal registry, auth, payments, media player, notifications).
- The stated solution may mask a deeper root cause, or the boundary between a workaround and an owning-layer fix carries real trade-offs.
- The user explicitly asks for direction, design options, or trade-off comparisons.

## 1. Reframe and Caller Boundary

Before listing files to edit, write 2–3 concise lines answering:
- **Caller contract**: Who calls or renders this, and what state, return shape, or invariant do they rely on?
- **Premise check**: Does the proposed change fix the owning layer, or add a symptom-level workaround (timeout, extra boolean flag, duplicated guard)?
- **Deletion first**: Can existing dead code, redundant flags, or indirection wrappers be removed or consolidated instead of adding another layer?

If reframing reveals an unmade product decision, surface it to the user immediately rather than guessing.

## 2. Compare 2–3 Real Options

Present 2–3 genuinely distinct options (no strawman option) across React Native constraints:

| Criterion | Option A | Option B |
|---|---|---|
| Scope & multi-surface / multi-app reach | | |
| Low-end Android cost & implicit state safety | | |
| `AGENTS.md` / design-system & shared-component protection | | |
| Release / OTA impact (JS-only vs native) & rollback | | |
| Validation & device verification effort | | |

Keep each cell to one phrase. Pick a recommended option and explain clearly why rejected options lose.

## 3. Bounded Parallel Design Spike (Optional)

Use only when code reading alone cannot settle a high-risk architectural trade-off (e.g., native vs JS gesture handling, or conflicting state authorities across screens):
- Spawn at most two independent read-only subagents with the same problem brief and constraints, without biasing one toward the other's proposal, to analyze competing approaches and failure modes.
- Synthesize one concrete plan in the root context; never implement two competing solutions inside the same working tree. If a physical prototype comparison is needed, isolate it in a scratch worktree ([worktrees.md](worktrees.md)) and discard the losing branch before implementing.
- Pause for user approval only when the choice changes product behavior, UX, or release targets. For pure technical implementation choices, record the decision in the state file (when active) and proceed.
