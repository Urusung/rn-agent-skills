---
name: rn-performance
description: Diagnose React Native and Expo startup latency, scroll/input/animation jank, streaming/list render overhead, and memory growth with midrange/low-end Android first. Use for performance root-cause analysis, profiling, optimization planning, and controlled before/after comparisons. Ordinary code-level performance checks during reviews belong to rn-code-review.
---

# RN Performance Diagnosis

Diagnose bottlenecks in React Native and Expo apps and establish whether optimizations are warranted by evidence. Prioritize midrange and low-end Android devices while tracking iOS native memory and platform differences.

Respond in the user's language while keeping code identifiers, file paths, and commands verbatim.

## Relationship to Existing Workflows

- The repository's `AGENTS.md` and `.agents/rn-skills.json` remain the source of truth. Keep [rn-code-review](../rn-code-review/SKILL.md) for ordinary and post-change self-reviews; this skill does not replace it.
- Investigation and measurement requests do **not** authorize editing application code. When optimization fixes are requested, implement and validate through [rn-dev-loop](../rn-dev-loop/SKILL.md), then remeasure under matching conditions.

## Investigation Depth

| Request Type | Expected Work |
|---|---|
| Assessment / "is this slow?" | Identify concrete costs in code, consumers, and available telemetry; never claim device measurements were taken. |
| Jank / memory / startup root cause | Reproduce symptom at realistic data scale and measure relevant layers to isolate the dominant bottleneck. |
| Fix / optimize / before-after compare | Establish baseline first, apply minimal owning-layer fix, remeasure under matching conditions, and verify no functional regression. |

Inspect code, config, and available telemetry before asking the user questions. Ask only when the target app, device class, or reproduction scenario materially changes the conclusion and cannot be inferred.

## Scope and Baseline

Record before drawing conclusions: app/target, screen route/action, platform/device/OS, git revision, uncommitted changes, build type (`debug` vs minified `release`), runtime/OTA version, and data conditions (list length, message count/body size, images, login state, network, cache state).

Never equate a local source checkout with a live production binary. Verify actual installed versions, patches, and config flags.

Form a concrete cost hypothesis, then load only the needed section of [measurement.md](references/measurement.md):

| Symptom | Distinguish First |
|---|---|
| Startup / screen entry latency | Native launch, JS bundle evaluation, auth/policy/OTA/network waits, content readiness, interactive marker timing |
| Scroll / input / transition jank | JS computation, React render/commit cost, UI-thread layout, image decode, worklet/native bridge calls |
| Slow streaming or live updates | Flush cadence, cumulative reparsing, full-history mapping, selector fan-out, unchanged-row identity churn |
| Memory growth across repeated visits | JS heap, native bitmaps/video/WebView allocations, retained queries/listeners/registries vs normal cache reuse |

## Narrow Causes in Code

Apply [Android Performance Review](../rn-code-review/references/android-performance.md) to the target path and direct/indirect consumers without duplicating that checklist here.

For every candidate bottleneck, document: **invocation frequency × data scale × affected consumers**, exact `file:line`, triggering condition, added computation/wait/allocation/remount, and minimal change direction. Drop candidates refuted by intentional retention, cleanup, equality guards, or batching.

Verify external optimization advice against the installed library versions (already-default flags, removed props such as FlashList v2 `estimatedItemSize`, or unrelated router patterns are not missing optimizations).

## Measurement and Decisions

- Debug builds and React DevTools trace *causes* (render counts, wasted commits, JS retainers); final speed/memory comparisons require **matching minified release builds** or explicitly disclosed matching instrumentation. Never compare a debug run against a store release build.
- Without a baseline, a single fast post-change run proves no improvement. Discard cold warmup outliers or compare runs at identical positions.
- Fix the layer owning the largest cost first. Before shortening timeouts, shrinking caches, or deferring startup gates, verify maintenance, forced-update, auth, continued-send, and image-state contracts.
- Test both representative and worst-case inputs. Memory leaks, blank virtualized cells, broken scroll position, touch drops, or recovery regressions fail regardless of frame-rate gains.

## Evidence and Reporting

Lead with whether optimization is warranted and its priority. Strictly separate three evidence tiers:

- **Measured**: environment, scenario, tool, repetitions, median/range, and trace/capture paths (separating production telemetry from controlled runs).
- **Code-confirmed cost**: concrete waits, recalculations, unstable references, retention, and consumer fan-out (does not alone prove perceived FPS gain).
- **Hypothesis**: unverified mechanism plus the minimum measurement required to confirm or refute it.

After implementing optimizations, report `rn-code-review`, matching before/after comparison numbers, and functional regression results. Explicitly disclose any unmeasured scope—never claim a performance gain is verified without measurements.
