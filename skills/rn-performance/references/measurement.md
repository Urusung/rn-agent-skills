# Measurement and Before/After Comparison

## Shared Comparison Conditions

- Record app, platform, build type (`debug` vs minified `release`), JS revision/OTA, device model/OS, display refresh rate (`60Hz` vs `120Hz`), and data scale. Confirm native dependencies and patches are actually present in the running binary.
- Separate cold start, warm start, screen re-entry, empty disk cache, and warm cache runs.
- Use Debug builds + React DevTools to identify *why* renders or allocations happen; compare final numbers under matching minified Release builds (never compare Debug against Release).
- Record repetitions and report median/range, not a single best run. Discard or separately track the first warmup run after relaunch in development builds (JIT/lazy-require costs heavily skew run 1).
- Watch for confounding overhead: concurrent host builds, thermal throttling, low-power mode, screen recording, and profiler/accessibility-tree polling overhead. Alternate before/after runs when feasible.

## Profiling Tool Selection

| Symptom | Recommended Tools | What to Read |
|---|---|---|
| Excessive or slow React renders, typing lag | React Native DevTools Profiler (or `agent-device react-devtools profile start/stop/report` if installed) | Wasted renders, `memo` defeats, context/store fan-out, commit duration, effect chains |
| Dropped frames / jank | Android `adb shell dumpsys gfxinfo <pkg> framestats`, Perfetto, iOS Instruments Core Animation / Time Profiler | UI-thread vs JS-thread stalls, slow frames past 16.6ms (60Hz) or 8.3ms (120Hz) |
| Process memory (total) | Android `adb shell dumpsys meminfo <pkg>` (PSS), iOS Instruments Allocations / Leaks / VM Tracker | Total PSS / physical footprint, native Graphics/GL/Image/WebView allocations |
| JS heap growth & leaks | Hermes Chrome DevTools Protocol (CDP) heap snapshots (baseline → action → cleanup triplet) | Retained objects surviving after leaving screen + GC, retainer reference paths |
| Allocation pressure | CDP allocation timeline / hotspots | High-churn allocations causing GC pauses (does not alone prove a leak) |
| Native CPU & system trace | Android `simpleperf` / Perfetto; iOS `xctrace` / Instruments Time Profiler | Native module, image decode, layout, and thread scheduling costs |
| Bundle evaluation / size | Expo Atlas (`EXPO_UNSTABLE_ATLAS=1`), Metro visualizer, `source-map-explorer` | Unexpected eager imports, heavy polyfills, barrel-file bloat |

Keep each profiling capture tightly bounded to the single interaction under test so unrelated commits do not dilute results.

## Release-Build Profiling

When Debug overhead hides or distorts a real bottleneck, consider release-compatible profilers in an isolated experiment branch (never ship them enabled in production):
- `@callstack/inspector`: attaches React DevTools to a release build (`enabled: false` by default).
- `react-native-release-profiler`: captures Hermes sampling traces from release builds for Speedscope or Perfetto.

## Startup Latency Breakdown

Separate distinct startup stages on a single clock:
1. Native process launch & runtime init
2. JS bundle load & module evaluation
3. Bootstrap / auth / policy / forced-update / OTA checks (distinguish parallel vs sequential requests)
4. Navigation mount & splash hide
5. First meaningful route content readiness (interactive)

- Never sum parallel requests as sequential latency, and never subtract p90 percentiles from different cohorts to estimate stage duration.
- Moving an analytics/TTI marker earlier without making content genuinely usable is not optimization.
- Verify mandatory auth/policy/forced-update contracts before deferring startup requests.

## Scrolling, Input, and Animation

- Separate JS/React commit time from UI-thread layout, image decode, and rasterization.
- Match entry path, scroll distance/speed, item count, and image/animation state across runs. Screen video alone cannot distinguish JS stalls from UI-thread decode bottlenecks.
- For `FlashList`, distinguish outer virtualization from inner-cell recycling state leaks and image `recyclingKey` churn.
- For React Compiler experiments, verify Rules of React compliance first and adopt incrementally; do not strip all manual memoization blindly or flag non-adoption as a defect.

## Streaming & Cumulative Data

- Measure flush cadence, per-flush parse/transform cost, query/store write propagation, and unchanged-row identity stability. Network chunk count is not equal to UI commit count.
- Benchmark short, typical, and maximum message/history sizes. Desktop Node microbenchmarks verify algorithmic complexity and reference stability, but never substitute for Hermes mobile timings.
- Any added parse/format cache must enforce bounded size, invalidation on source changes, and reset on logout/account switch.

## Memory & Repeated Entry

JS heap alone never tells the whole mobile memory story—native bitmaps, video buffers, and WebViews often dominate Android PSS and iOS footprint.

1. Fix a repeatable loop: `enter screen → scroll/interact → leave → wait/idle → re-enter` (e.g., 5–10 cycles). Record baseline, peak, and post-exit residual memory.
2. Distinguish normal GC delay and bounded disk/memory cache warmup from unbounded monotonic growth.
3. For continuing growth, trace exact retainers and cleanup owners (observers, active subscriptions, timers, listeners, media players, module-level `Map`/`Set` caches).
4. Separate image decode dimensions, concurrent decode count, and `cachePolicy` effects—changing cache policy never fixes a native retain cycle.

## Recording Results

Present symptom, environment/build/data conditions, tools/repetitions, before/after median & range, traces/captures, functional regression checks, and remaining unknowns together. Mark improvements **inconclusive** when differences fall within run-to-run noise or conditions differ.
