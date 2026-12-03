# Haptics, SVG Motion & Celebratory Effects

Production guidelines for `expo-haptics`, `react-native-svg` + Reanimated 4, multi-element loops, Reduce Motion degradation, and 120Hz displays.

## 1. Haptics Discipline (`expo-haptics`)

- Always guard haptic calls with `.catch(() => {})` so hardware or OS haptic restrictions never interrupt interactions.
- On Android, prefer `Haptics.performAndroidHapticsAsync(...)` for crisp tactile ticks over generic vibration where supported.

| Interaction Moment | iOS | Android |
|---|---|---|
| Step / detent / slider tick / segment snap | `Haptics.selectionAsync()` | `Haptics.performAndroidHapticsAsync(API >= 34 ? AndroidHaptics.Segment_Tick : AndroidHaptics.Clock_Tick)` |
| Pull-to-refresh trigger / subtle snap / drag commit | `Haptics.impactAsync(ImpactFeedbackStyle.Light)` | `Haptics.performAndroidHapticsAsync(AndroidHaptics.Context_Click)` |
| Heavy snap / primary action / destructive trigger | `Haptics.impactAsync(ImpactFeedbackStyle.Medium)` | `Haptics.performAndroidHapticsAsync(AndroidHaptics.Confirm)` or `impactAsync(Medium)` |
| Operation success / error (rare) | `Haptics.notificationAsync(Success / Error)` | `Haptics.performAndroidHapticsAsync(Confirm / Reject)` |

### Three Non-Negotiable Rules
1. **Fire on the exact causal frame**: trigger when the detent catches, threshold crosses, or commit occurs—never after a 300ms settling animation completes.
2. **At most once per user action**: never per frame, never continuously while scrolling, and never on automatic mount animations the user did not trigger.
3. **Never the sole feedback**: many users disable haptics or use Android devices with weak actuators. Visual feedback must stand on its own.

From inside a worklet (`useAnimatedReaction` on rounded index change or gesture `onEnd`/`onDeactivate`), bridge once with `scheduleOnRN(triggerHaptic)`.

## 2. SVG Animations (`react-native-svg` + Reanimated 4)

- Create animated SVG wrappers (`Animated.createAnimatedComponent(Circle | Path | Rect | G)`) at **module scope**, never inside render.
- Compute `strokeDashoffset`, `r`, `d`, or transform strings directly inside `useAnimatedProps` (avoid legacy `SVGAdapter`).
- On Reanimated 4.4+, simple state-driven SVG transitions can declare CSS transitions in `animatedProps` (remember explicit `1`ms Reduce Motion handling).
- Keep SVG node counts modest because each SVG node mounts a native view. For multi-particle bursts, precompute polar coordinates (`angle`, `distance`) at module scope and animate `transform` + `opacity` from a single progress shared value.

## 3. Single-Clock Loops & Time-Integrated Marquees

- **Single clock for multi-element loops**: drive pulsing, shimmer, or sparkle effects from **one** `withRepeat(withTiming(1, ...), -1)` shared value and derive each child's phase via `(clock.get() * mult + phase) % 1` instead of allocating separate loops per child.
- **Time-integrated marquees**: derive marquee duration from measured pixel distance and constant velocity (`distance / pixelsPerSecond` with a minimum duration floor) using linear easing. Never advance by fixed pixels-per-frame (breaks between 60Hz and 120Hz displays).
- **Avoid animating live blur/elevation**: keep blur/shadow views static and crossfade `opacity`.

## 4. Reduced Motion Degradation Matrix

Reduced motion means **clear state indication without spatial travel, spin, or overshoot**, never broken UI:

| Pattern | When Reduced Motion Is Enabled |
|---|---|
| `withTiming` / `withSpring` | `ReduceMotion.System` snaps cleanly to end value |
| Reanimated 4 CSS transition / animation | Set duration to `1` (1ms) and `animationIterationCount` to `1` |
| Ambient / decorative loops | Do not start; render the clean resting state |
| Celebratory particle bursts | Skip particle travel; display final confirmed state |
| Screen transitions | Prefer fade or instant cut where configurable |

## 5. Display Refresh Rate Budget (iOS ProMotion / Android 120Hz)

High-refresh phones run at **120Hz (8.3ms frame budget, not 16.6ms)** when `CADisableMinimumFrameDurationOnPhone` (iOS) or high refresh mode (Android) is active. Keep all continuous per-frame work on the UI thread with minimal allocations.
