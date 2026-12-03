---
name: rn-motion
description: Design, implement, refine, and migrate React Native animations, gestures, scroll-driven UI, SVG motion, and haptics using Reanimated 4, react-native-worklets, Gesture Handler 3, and expo-haptics with midrange/low-end Android performance and Reduce Motion first. Use when adding or tuning UI motion, drag/swipe/snap gestures, scroll headers or carousels, celebratory effects, haptics, or migrating legacy React Native Animated code. Use rn-code-review for general reviews and rn-performance for FPS/memory profiling.
---

# RN Motion

Build and refine React Native UI motion with midrange and low-end Android performance, interruptibility, and OS Reduce Motion support built in from the start.

Respond in the user's language while keeping code identifiers, file paths, and commands verbatim.

## Source Precedence & Boundaries

1. User's latest explicit request.
2. Repository rule and design docs (`AGENTS.md`, `DESIGN.md`) and `.agents/rn-skills.json` (`designSystem.motionTokensPath`, `stack.animation`, `stack.navigation`, `stack.keyboard`).
3. Project motion/timing token files when present.
4. This skill and its loaded references.

- Use [rn-dev-loop](../rn-dev-loop/SKILL.md) for feature/refactor workflow, [rn-code-review](../rn-code-review/SKILL.md) for post-change review, and [rn-performance](../rn-performance/SKILL.md) for profiling and before/after frame measurements.
- Verify installed versions of `react-native-reanimated`, `react-native-worklets`, `react-native-gesture-handler`, and `expo-haptics` before choosing version-specific APIs; never assume uninstalled native packages (such as Skia or Lottie) without user approval.

## Decision Sequence (Run in Order)

### 1. Should It Animate?

| Interaction Frequency | Default Decision |
|---|---|
| 100+ times/day (tab switch, keyboard open/close, ordinary scroll, settings toggle) | Platform default or no custom animation. Avoid sliding tab switches. |
| Tens of times/day (press feedback, row select, compact toggle) | Lightweight press opacity/background feedback or `<= 150ms` timing. |
| Occasional (bottom sheets, modals, toasts, banners, expandable panels) | Standard design-system timing/spring tokens. |
| Rare / celebratory (like burst, milestone unlock, completion) | Expressive motion budget allowed; must degrade cleanly under Reduce Motion. |

Name one concrete purpose (**feedback**, **spatial continuity**, **state indication**, **preventing a jarring jump**, or **delight**). If none applies, skip adding animation.

### 2. Pick the Cheapest Tool That Works

Walk down and stop at the first tool that satisfies the requirement:

| Need | Preferred Tool |
|---|---|
| Screen push/pop or modal transitions | Native navigator transitions (`@react-navigation/native-stack` or `expo-router` native options). Never rebuild screen transitions in JS. |
| Keyboard-following composer or layout | `react-native-keyboard-controller` (`KeyboardAvoidingView behavior="padding"` or keyboard hooks) when installed. |
| Pull-to-refresh | Native `RefreshControl` (or project wrapper) + platform haptics. |
| State-driven A→B style change (no continuous finger/scroll tracking) | Reanimated 4 CSS Transition (`transitionProperty`, `transitionDuration`, `cubicBezier(...)`) with explicit Reduce Motion handling. |
| Loop or multi-stage mount animation (no gesture) | Reanimated 4 CSS Animation (`animationName`) or `withRepeat`/`withSequence` with `ReduceMotion.System`. |
| Mount/unmount or non-virtualized container reflow | Reanimated layout animations (`entering` / `exiting` / `LinearTransition`). Never put `entering` on virtualized list rows (`FlatList` / `FlashList`). |
| Continuous finger tracking, scroll-linked UI, per-frame math, SVG paths | Single-driver `useSharedValue` + Gesture Handler + `useAnimatedStyle` / `useAnimatedProps`. |

### 3. Pick Properties, Timing, and Physics

- **GPU-fast properties first**: `transform` (`translateX`/`translateY`/`scale`/`rotate`) and `opacity`, plus `backgroundColor`/`borderRadius` when needed. Avoid animating layout properties (`width`/`height`/`top`/`left`/`margin`/`padding`/`flex`) on in-flow elements (exception: an `absolute`, childless progress bar/indicator where `scaleX` would distort corner radius).
- **Never `scale(0)` for UI entrances**: start near `0.9–0.97` paired with `opacity: 0`. Keep `translate` before `scale` in `transform` arrays unless scaled translation is deliberate.
- **Never animate blur intensity or Android `elevation`**: crossfade `opacity` on a static pre-blurred or pre-shadowed layer instead.
- **Timing vs Spring**:
  - Non-gesture state transition → `withTiming` with ease-out (enter/exit/state), ease-in-out (on-screen travel), or linear (continuous loops/marquees). Avoid ease-in for interactive UI.
  - Gesture-driven drag/flick/snap → `withSpring` with explicit `{ damping, stiffness, mass }`, incoming gesture `velocity`, and `reduceMotion: ReduceMotion.System`. Set `overshootClamping: true` at hard screen edges (PiP, mini-players, drawers).
  - Prefer project tokens over inline magic numbers; if a reusable timing/spring role is missing, add it to the motion token module first.
- **Reduced motion ships with the feature**: Always pass `ReduceMotion.System` on timing/spring animations and explicitly read OS reduced-motion preference (`useReducedMotion()`) for Reanimated 4 CSS transitions/animations (shorten duration to `1`ms, cap repeats to `1`) and decorative/celebratory loops.
- **Cleanup**: Call `cancelAnimation(sv)` on unmount and before retargeting an interrupted gesture or animation.

## Common Conflict Guards

- Respect project rules in `AGENTS.md` / `DESIGN.md` (for example banning `Animated.createAnimatedComponent(Pressable)` or disallowing button scale effects on standard buttons).
- In Reanimated 4 + `react-native-worklets`, prefer `scheduleOnRN` / `scheduleOnUI` over deprecated `runOnJS` / `runOnUI`, and prefer compiler-safe `sv.get()` / `sv.set()` inside worklets, handlers, and effects (never during React render).
- Do not replace design-system buttons with Gesture Handler's `Touchable`.

## References

Load only what the current task requires:

| Reference | When to load |
|---|---|
| [reanimated-4-worklets.md](references/reanimated-4-worklets.md) | Reanimated 4 CSS transitions/animations, `cubicBezier()` vs `Easing`, the `withSpring` `mass: 4` trap, layout animations, worklet closures & scheduling, migrating legacy RN `Animated` |
| [gestures-and-scroll.md](references/gestures-and-scroll.md) | Single-driver fan-out architecture, Gesture Handler 3 hook vs builder API & SVG detectors, follow→release→guarded commit, scroll-driven lists/carousels/headers without re-renders |
| [haptics-and-effects.md](references/haptics-and-effects.md) | `expo-haptics` iOS/Android patterns & firing discipline, SVG `useAnimatedProps`, radial bursts/marquees/single-clock loops, Reduce Motion matrix, 120Hz frame budgets |

## Validation & Feel Check

After implementing motion changes:
1. Run project gates via `rn-dev-loop` (`rn-code-review`, typecheck, configured UI/worklets checks).
2. Verify concrete runtime feel-checks on a release build or slowest Android test device: mid-flight interruption, fast flick velocity handoff, vertical-scroll vs horizontal-drag axis lock, and OS Reduce Motion enabled.
