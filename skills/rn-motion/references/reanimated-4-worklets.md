# Reanimated 4 & Worklets Reference

Applies to `react-native-reanimated` 4.x and `react-native-worklets` on React Native New Architecture (verify exact installed versions in `package.json`).

## 1. Reanimated 4 CSS Transitions & CSS Animations

Default to CSS transitions and CSS animations for **state-driven** UI changes (toggles, badges, subtle reveals, pulse loaders) when no continuous gesture or per-frame math is involved—they avoid worklet serialization overhead.

### Key Capabilities (4.x)
- CSS transitions (`transitionProperty`, `transitionDuration`, `transitionTimingFunction`, `transitionDelay`, `transitionBehavior: "allow-discrete"`) and CSS animations (`animationName`, `animationDuration`, `animationTimingFunction`, `animationIterationCount`, `animationFillMode`).
- CSS on `react-native-svg` via `animatedProps` (4.4+).
- Lifecycle callbacks (4.6+): `onCSSTransitionRun`/`Start`/`End`/`Cancel`, `onCSSAnimationStart`/`Iteration`/`End`/`Cancel` (`elapsedTime` is in **seconds**; `End` = completed, `Cancel` = interrupted/unmounted).

### Critical Gotchas
1. **Timing function compatibility**:
   - CSS `transitionTimingFunction` / `animationTimingFunction` require named strings (`"ease-out"`, `"linear"`) or `cubicBezier(...)` / `steps(...)` / `linear()` imported from `react-native-reanimated`.
   - **Raw `"cubic-bezier(...)"` strings and `Easing.bezier(...)` objects throw in CSS styles.**
2. **Reduce Motion is NOT automatic on CSS transitions/animations**:
   - Unlike `withTiming`/`withSpring` (which respect `ReduceMotion.System`), CSS transitions/animations run unless handled explicitly.
   - Read OS reduced motion (`useReducedMotion()`) and shorten durations to **`1` (1ms), never `0`**, when end callbacks or `animationFillMode` matter (`0` skips the transition completely). Cap `animationIterationCount: reduced ? 1 : "infinite"`.
3. **Explicit properties & duration**:
   - Always declare `transitionProperty` explicitly (omitting it defaults to `"all"`).
   - Always set `transitionDuration` (default is `0`).
   - Both endpoints must share the same value type (`number` ↔ `"auto"` snaps rather than interpolating).

## 2. `withSpring` & `withTiming` Traps in Reanimated 4

- **The `mass: 4` trap**: In Reanimated 4, bare `withSpring(target)` is critically damped, and passing partial `{ damping, stiffness }` merges over a default **`mass: 4`** (significantly slower than Reanimated 3). Always pass a complete `{ damping, stiffness, mass }` spring config together with `reduceMotion: ReduceMotion.System`.
- **Never mix spring modes**: Choose either physics (`damping`/`stiffness`/`mass`) OR duration (`duration`/`dampingRatio`), never both—duration mode silently overrides physics parameters.
- **Color interpolation**: CSS transitions interpolate straight sRGB whereas `interpolateColor` / `withTiming` gamma-correct. Avoid mixing both across the same visual boundary.

## 3. Layout Animations (`entering`, `exiting`, `layout`)

- Use `LinearTransition` (not deprecated `Layout`) for non-virtualized container reflows.
- Hoist or memoize animation builders outside render (`const ROW_ENTER = FadeIn.duration(150)`).
- Never mix time modifiers (`.duration()`, `.easing()`) with spring modifiers (`.springify()`, `.damping()`, `.stiffness()`).
- **New Architecture gotchas**:
  - Do not set `nativeID` on views using `entering` animations (Reanimated uses `nativeID` internally).
  - Add `collapsable={false}` on a non-animated parent if unmounting it skips child `exiting` animations.
  - Never attach `entering` to virtualized list rows (`FlatList` / `FlashList`)—cell recycling triggers false entrance animations during scroll. Use `LayoutAnimationConfig skipEntering` or container-level transitions instead.
  - Shared Element Transitions (`sharedTransitionTag`) remain experimental in Reanimated 4—avoid in production flows unless verified.
- Keyframe rules: keyframe `0` must declare every animated property; place `easing` on destination keyframes (never on `0`); keep `transform` key order identical across all keyframes.

## 4. Worklets & Threading Hygiene (`react-native-worklets`)

- **Modern scheduling APIs** (Reanimated 4 / `react-native-worklets`):
  - RN → UI (fire-and-forget): `scheduleOnUI(workletFn, ...args)` (replaces deprecated `runOnUI`).
  - UI → RN (discrete events only—haptics on snap, commit, navigation): `scheduleOnRN(jsFn, ...args)` (replaces deprecated `runOnJS`). Never call `scheduleOnRN` per frame inside `onUpdate` or `onScroll`; trigger from `onEnd`/`onDeactivate` or a thresholded `useAnimatedReaction`.
- **Compiler-safe shared value access**: Prefer `sv.get()` / `sv.set(next)` over direct `.value` access in Reanimated 4+ code. Never read or write a shared value during React render.
- **Minimal worklet closures**: Worklets serialize captured variables. Extract primitives before entering `useAnimatedStyle` or gesture callbacks instead of capturing entire theme, styles, or store objects:
  ```tsx
  const accentColor = colors.accent;
  const animatedStyle = useAnimatedStyle(() => ({
    backgroundColor: accentColor,
  }));
  ```
- **Explicit `'worklet'` directive**: Helper functions defined outside a worklet hook/gesture config or wrapped in `useCallback` are not autoworkletized—add `"worklet";` as the first line and declare helper worklets before referencing them (worklets are not hoisted).

## 5. Migrating Legacy RN `Animated` → Reanimated 4

1. Decide if the animation is **state-driven** (prefer Reanimated 4 CSS transition + explicit reduced motion) or **gesture/scroll-driven** (prefer single `useSharedValue` + `useAnimatedStyle`).
2. Replace hardcoded durations/easings with project motion tokens.
3. Replace `Animated.Value` + `useEffect` `addListener` bridges with UI-thread `useDerivedValue` / `useAnimatedStyle`.
4. Preserve unmount cleanup (`cancelAnimation`) and verify `ReduceMotion.System`.
5. Keep simultaneously animated native views modest on low-end Android (well under ~100 active animated views).
