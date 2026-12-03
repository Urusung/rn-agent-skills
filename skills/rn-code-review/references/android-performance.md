# Android Performance Review

Apply to list, image, animation, gesture, memoization, lifecycle, cache, scroll, startup, font, bundle, or interactive-marker changes. Prioritize JS/UI-thread, memory, and image-decode costs on midrange and low-end Android devices while also tracing iOS native memory and platform branches in shared code. [rn-performance](../../rn-performance/SKILL.md) owns focused profiling, production telemetry analysis, and controlled before/after measurements; this reference covers ordinary code-level performance regressions.

## Judgment Principles

- Never demand speculative optimization without an explainable cost mechanism.
- Verify invocation frequency, data/collection scale, render fan-out, and cleanup paths instead of reacting to API or prop names alone.
- Require an explainable user symptom and input scale for performance findings.
- Separate code-confirmed waits, recalculations, unstable identities, and object retention from measured latency, FPS, or memory gains. Do not fabricate percentage improvements from static inspection.
- Verify installed package, lockfile, config, and patch versions. Do not request removed props or already-default flags.

## Rendering and Memoization

Check `.agents/rn-skills.json#reactCompiler` (or `app.json` / `babel.config.*`) before flagging missing manual memoization:
- **When React Compiler is enabled (`reactCompiler: true`)**: Do **not** demand manual `React.memo`, `useMemo`, or `useCallback` purely for prop stability—the compiler memoizes compliant components automatically. Focus instead on **Rules of React violations** that silently break or bail out compilation (mutating props/state/cached objects during render, reading/writing `ref.current` or shared values during render, conditional hooks, unjustified `"use no memo"` opt-outs) and structural costs the compiler cannot remove (whole-store/context fan-out, repeated heavy parsing, layout cascades).
- **When React Compiler is disabled (`reactCompiler: false`)**: Props-free Navigator and Screen wrappers should use `React.memo`. Other components justify `React.memo` through real render cost and stable props; memoizing components whose props change every render adds comparison overhead without benefit. Inspect inline functions, objects, and arrays—including `renderItem`, `keyExtractor`, and `ItemSeparatorComponent`—passed to memoized children. Inspect `useCallback`/`useMemo` dependency arrays for unstable references versus legitimate dependencies (such as theme colors, insets, or locale when output depends on them).
- Trace render fan-out for whole-context or whole-store subscriptions and selectors that allocate fresh objects/arrays on every call without equality checks.
- High-frequency streaming, typing, or polling transforms (`map`/`filter`/`sort`/Markdown parse) may recreate unchanged rows or nested arrays. Top-level `useMemo` alone does not prove row identity stability; inspect downstream selectors and memo boundaries.
- Evaluate cumulative parsing cost through flush cadence, history limits, and batching before demanding risky boundary-breaking partial parsers.

```bash
rg -n --glob '*.{ts,tsx}' 'memo\(|React\.memo|useMemo\(|useCallback\(' <review-files>
rg -n --glob '*.{ts,tsx}' 'use[A-Za-z]+Store\(\)|renderItem=|keyExtractor=' <review-files>
```

## Lists and Virtualization

- Default guide: `ScrollView` for short forms/profiles, `FlatList` for small or fixed-size horizontal lists, `FlashList` (if installed) for large/variable feeds, plain `View` for small static grids.
- Using `FlashList` alone proves neither safety nor speed; inspect sizing, cell recycling, nested lists, and `getItemType`. Do not request `estimatedItemSize` on FlashList v2+.
- Reject newly added `windowSize`, `maxToRenderPerBatch`, `initialNumToRender`, `updateCellsBatchingPeriod`, or `removeClippedSubviews` props unless backed by device measurements.
- Same-axis nested virtualized lists are an Android scroll and layout risk; cross-axis horizontal carousels inside vertical lists are normally acceptable.
- Check actual item count and pagination before flagging `ScrollView` + `.map()`; paginated small lists do not automatically require virtualization.
- Use accurate `getItemLayout` only for truly fixed-size cells; never force it onto variable-height items. Verify `scrollEventThrottle={16}` on animated scroll handlers.
- Distinguish outer `keyExtractor` from inner React keys. Item-ID-dependent inner keys can remount subtrees inside recycled cells; inspect actual recycling and local state/ref reset needs before recommending key removal.

```bash
rg -n --glob '*.{ts,tsx}' 'FlatList|FlashList|ScrollView|\.map\(' <review-files>
rg -n --glob '*.{ts,tsx}' 'windowSize|maxToRenderPerBatch|initialNumToRender|updateCellsBatchingPeriod|removeClippedSubviews|estimatedItemSize' <review-files>
```

## Images

- When `expo-image` (or another configured caching image component) is used, prefer it for network images with appropriate `contentFit` and disk caching. Virtualized list cells displaying network images need a stable item-identity `recyclingKey` to prevent wrong-image flashes on scroll; static single heroes/avatars outside virtualized lists do not.
- Core React Native `Image` is acceptable for static local `require(...)` assets. Do not upscale raster/WebP icons or assets past their original logical dimensions.
- Prefer project CDN resize/format helpers when available so lists do not decode full-resolution images into thumbnail slots.
- Trace stale-image flashes when keys derive from array index, changing signed URLs, or empty fallback strings.

```bash
rg -n --glob '*.{ts,tsx}' 'from "react-native".*\bImage\b|from "expo-image"|recyclingKey|cachePolicy|contentFit' <review-files>
```

## Animation, Worklets, and Gestures

- Prefer project animation/timing tokens over ad hoc magic durations and uncalibrated springs. Avoid wrapping `Pressable` in `Animated.createAnimatedComponent` when project rules forbid it or when lightweight press feedback suffices.
- Worklets must not call JS functions, navigation, or stores directly; bridge discrete events via `scheduleOnRN` (Reanimated 4 / `react-native-worklets`) or `runOnJS` (Reanimated 3) and inspect call frequency.
- Avoid per-frame React state updates, logging, object allocations, or JS bridge hops inside gesture `onUpdate` or `onScroll` handlers.
- Verify animation cleanup (`cancelAnimation`), shared-value ownership, post-unmount callbacks, and layout cascades from dynamic sibling resizing.

## Async Lifecycle and Cleanup

- Clean up requests, timers, listeners, subscriptions, `AppState`, keyboard, and Android hardware `BackHandler` listeners in the owning lifecycle.
- Timers alone are not violations; inspect debounce, retry, or long-press intent and verify every clear/unmount path.
- Verify `AbortController`, request-ID, or revision guards against post-unmount updates and stale responses overwriting newer state.
- Check module caches, `Map`/`Set` registries, and query caches for size bounds, TTL, and logout/account-switch clearing.
- Flag high-frequency render/scroll/gesture `console.*` logs or large-payload logging for Android JS overhead and sensitive-data exposure.

```bash
rg -n --glob '*.{ts,tsx}' 'set(Timeout|Interval)|addListener|subscribe\(|AppState|BackHandler|runOnJS|scheduleOnRN|console\.' <review-files>
```

## Startup and Entry Waits

Trace native launch, JS bundle evaluation, auth/policy/OTA/font initialization, navigation mount, and content readiness without summing parallel requests as sequential latency. Never recommend removing maintenance, forced-update, or auth gates solely for speed without preserving their contracts. Verify eager vs deferred font loading and module side effects against actual bundler configuration (`inlineRequires`, config plugins).

## Layout and Touch

Avoid React-state-driven dynamic-height flex siblings next to `FlatList`/`FlashList`/`ScrollView`; prefer `absolute` overlays with Reanimated `SharedValue` transforms where appropriate. Inspect Android hit testing for transparent/absolute `zIndex` interception, `overflow: "hidden"` clipping with `elevation`/shadows, oversized `hitSlop`, and nested `Pressable` responders stealing parent scroll gestures.
