# Implicit State Machines

Use this track when a reviewed flow involves status or boolean flags, async request lifecycles, paid or publishing actions (IAP, credits, rewards, unlocks, submissions), retries, timeouts, recovery logic, persisted pending records, sockets or reconnects, timers, modal callback or route ownership, or work spanning focus, blur, or unmount. Review the affected flow and every reader and writer of its state. An ordinary change review does not run a repo-wide inventory; only an explicit full-scope audit uses [Inventory Mode](#inventory-mode). Stateless rendering and pure calculations do not need this track.

The goal is to expose real transitions and broken invariants—not to demand an FSM library, speculative abstractions, or extra boilerplate. Multiple booleans or refs are not defects on their own.

## 1. Identify State Carriers and Authority

- **Carriers**: `useState` booleans/unions, refs (`busyRef.current = true`), request/attempt/generation/revision IDs, timer handles, module-scope `let`, store fields (Zustand/Redux), persisted records (`AsyncStorage`/`MMKV`/`SecureStore`), route params, and native event queues (IAP, media players, VoIP/CallKeep, sockets).
- **Authority**: Name the authoritative source for each decision (server response/ledger, client store, native player/IAP queue, persisted record). List derived copies (optimistic counters, local like maps, balance snapshots) and who reconciles them.
- **Explicit vs layered**: A single string union or React Query's `isPending`/`error`/`data` alone is already explicit; inspect it closely when extra local flags are layered on top.

## 2. Reconstruct Transitions Before Judging Flags

Build a compact transition table using the code's actual identifiers:

| Current state / source | Event | Guard / owner | Next state / source | Side effect / invariant |
|---|---|---|---|---|

Trace every guard, write, side effect, `catch`, and `finally` in execution order. Mark every `await` boundary where another tap, screen transition, socket message, `AppState` transition, or account switch can interleave. For paid or publishing flows, always map retry, rollback, and recovery as explicit rows.

## 3. High-Risk Event Orderings to Trace

- **Concurrency & rapid taps**: Double-tap, second confirmation dialog opened before the first settles, or two screens reading the same pending record—what synchronous owner (single-flight lock, persisted record, request ID) arbitrates?
- **Stale completion**: Response arriving after switching rooms, tabs, items, or accounts—can an old result overwrite newer state, or can a stale `finally` clear a newer request's busy flag?
- **Off-screen completion**: Blur, unmount, hardware back, or a modal pushed on top while work is in flight—does the server-confirmed result still reach its authoritative store, and does completion avoid popping or navigating from a screen no longer on top?
- **Lifecycle interruptions**: Background/foreground (`AppState`), network drop/reconnect (`NetInfo`), screen rotation, PiP, or app minimize—what restarts stalled flows, and what proves state caught up?
- **Session boundary**: Logout or account switch resets and in-flight responses arriving after reset.
- **Failure classification**: Distinguish caller cancellation, transport failure/timeout (**unknown outcome**), and confirmed server rejection. For paid or publishing requests, only confirmed server rejection is a safe failure.
- **Cold restart with persisted state**: App restarted while a pending/submitted record exists on disk—is there a reconciliation exit, or does the record permanently lock the user out?

## 4. Five Recurring Production Failure Patterns

Search for these patterns first—they cause the majority of severe React Native state bugs:

1. **Unknown outcome treated as failure**
   - On paid, purchase, reward, or publishing requests, treating a timeout or dropped socket/HTTP response as a failure lets "Retry" submit a duplicate charge or duplicate post.
   - **Require**: an idempotency key preserved across retries and verified to be honored by the backend, an explicit uncertain/pending state, server reconciliation before another attempt, and fresh user confirmation for a deliberate new action.
2. **Entered state without a reachable exit**
   - A `isPurchasing`, `isSubmitting`, persisted pending lock, reconnect backoff cap, or error flag is entered and never cleared when a native callback drops, a retry cap hits, a rollback re-triggers an auto-save effect, or the app restarts with a stale persisted record.
   - **Require**: a reachable exit from every state (success, definitive failure, reconciliation acknowledgment, timeout, or reconnect trigger via `AppState`/`NetInfo`/user action), including states restored from disk.
3. **Guards that drop the authoritative write (or omit identity checks)**
   - Mounted or active-screen guards (`if (!isMountedRef.current) return`) placed *before* updating the authoritative store silently discard server-confirmed mutations (likes, unblocks, purchases) if the user navigated away.
   - Conversely, omitting request/input identity checks lets late responses overwrite newer input or recycled list cells.
   - **Require**: gate *UI presentation* (toasts, local component state, navigation) on screen/mount status; gate *authoritative store writes* only on account, session, and request identity.
4. **Focus or navigation stack changes shift ownership**
   - Refocus effects re-trigger one-time setup requests; leave guards ignore in-flight saves; bare `navigation.goBack()` after `await` closes whichever screen happens to be on top; unmounting a stale screen clears a shared global resource (active room or shared socket) now owned by a newer screen.
   - **Require**: close only the owning route key when dismissing after async work, verify resource ownership before tearing down shared globals, and preserve in-progress server mutations across blur.
5. **One carrier overloaded with two meanings**
   - A partially populated map read as "fully loaded"; a one-shot callback registry consumed on the first click of a repeatable action; load failure and submit failure sharing one error flag; transient network errors rendered as empty state or revoked permissions; a single-field rollback restoring a stale whole-object snapshot and erasing concurrent edits.
   - **Require**: separate carriers for distinct lifecycle meanings, use persistent callbacks for repeatable actions, and scope rollbacks to the single mutated field or item.

## 5. Backend Contract Verification

Whenever client state safety relies on backend behavior—an echoed `requestId`, `submissionId` deduplication, an idempotent retry header, or a result lookup endpoint—verify the backend contract directly when accessible, or flag the unverified client-only assumption in `Residual Risk`. A strict client check against an unshipped backend contract fails every request.

## 6. Reporting Defects

Report a defect only with a reachable event sequence, exact causal line, affected screens/platforms/apps, broken invariant, and concrete user harm. Fix directions must name the exact missing guard, identity check, conditional transition, reconciliation path, exit trigger, or cleanup owner ("use a state machine" is not an actionable fix).

## Search Signals

```bash
rg -n 'useState(<boolean>)?\((true|false)\)|useRef(<boolean>)?\((true|false)\)|\.current = (true|false)' <review-files>
rg -n -i 'pending|uncertain|unconfirmed|requestId|attemptId|submissionId|idempot|generation|revision|inFlight|singleFlight|finally' <review-files>
rg -n 'goBack\(\)|AsyncStorage\.(setItem|removeItem)|SecureStore|MMKV' <review-files>
rg -n 'AppState\.addEventListener|NetInfo|setTimeout|setInterval|reconnect' <review-files>
```

Matches are reading cues, never findings on their own.

## Inventory Mode

Use only for an explicit full-codebase audit (e.g., "audit all implicit state machines in the app"). Full inventories are expensive—run them before major releases or post-incident, not during routine reviews.

1. Rank files by state-signal density:
   ```bash
   node <skills-dir>/rn-code-review/scripts/score-state-signals.mjs --out <scratch>/scores.tsv
   ```
   The score orders reading priority; it is not a defect verdict.
2. Partition by feature area into review slices (~30–50k lines each), giving high-complexity flows (chat, media player, checkout/IAP, realtime/calls) dedicated slices.
3. Read state sections (state, refs, effects, handlers, store actions) of every file scoring `>= 15`, signal-search the rest, and classify each flow: `guarded`, `fragile` (impossible combinations representable, no reachable defect found), or `defect-candidate`.
4. Run every `defect-candidate` through [Candidate Judging](judging.md), re-reading causal lines of payment and auth candidates in the root context.
5. Output a report grouping defects by user harm, recurring causes, fix priority, and per-slice appendix.
