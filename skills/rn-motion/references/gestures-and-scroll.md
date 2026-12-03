# Gestures & Scroll-Driven Patterns

Production patterns for Gesture Handler 2/3, Reanimated 4, bottom sheets, and virtualized lists.

## 1. Single-Driver Fan-Out Architecture

Avoid coordinating N visual properties with N independent `withTiming` calls:

1. **One `SharedValue` drives the interaction** (normalized progress `0..1`, drag translation, or scroll offset).
2. **Every dependent style derives from that driver** via `interpolate(..., Extrapolation.CLAMP)`, `interpolateColor`, or `useDerivedValue`.
3. **Toggle on JS intent, not live shared value**: track target state in JS (`const nextOpen = !open`) instead of reading `progress.get() === 0` in a JS handler (avoids thread sync issues and rapid mid-flight tap bugs).
4. **Share input windows**: when multiple elements collapse or morph together (header, title, subtitle, divider), share a single named window constant (`[0, COLLAPSE_DISTANCE]`) so retuning stays synchronized.
5. **Clamp by default**: always pass `Extrapolation.CLAMP` unless bounded overshoot is intentional.

## 2. Gesture Handler 3 Guidelines

RNGH 3 supports both the **v3 hook API** (`usePanGesture`, `useTapGesture`, `useSimultaneousGestures`, `useCompetingGestures`, `useExclusiveGestures`) and the **builder API** (`Gesture.Pan()`).

- **Never mix hook and builder gestures** inside the same `GestureDetector` or composition. Match the surrounding file's style unless migrating cleanly.
- **v3 Hook API differences from v2 Builder**:
  - Renamed callbacks: `onStart` → `onActivate`, `onEnd` → `onDeactivate`, `onTouchesCancelled` → `onTouchesCancel`.
  - `onDeactivate` / `onFinalize` drop the second `success: boolean` arg; read **`!event.canceled`** instead.
  - `onChange` is removed; `changeX`/`changeY` live on `event` in `onUpdate`.
  - Cross-component relations use `simultaneousWith`, `requireToFail`, and `block`.
  - Imperative control uses `GestureStateManager.activate/deactivate/fail(event.handlerTag)`.
- **Gestures inside `react-native-svg`**: In RNGH 3, a direct `GestureDetector` breaks the SVG view hierarchy. Wrap the SVG root with `InterceptingGestureDetector` and attach `VirtualGestureDetector` inside the SVG subtree.
- **Memoize builder gestures**: Always wrap `Gesture.Pan()...` chains in `useMemo` with minimal deps so native gesture handlers are not recreated on every render.
- **Axis lock for horizontal drags inside vertical scrollers**: Configure `maxPointers(1)`, `activeOffsetX([-10, 10])`, and `failOffsetY([-10, 10])` so vertical scrolling wins immediately without accidental horizontal capture.

## 3. Gesture Lifecycle: Follow → Release → Guarded Commit

1. **Follow phase (`onUpdate`)**:
   - Drive position directly from `startOffset + event.translationX/Y` with zero timing lag under the finger.
   - Apply rubber-band resistance past hard bounds (`excess * 0.25` or asymptotic damping) rather than an abrupt wall.
   - Call `cancelAnimation` in `onStart`/`onActivate` so catching a moving element mid-flight feels seamless.
2. **Release phase (`onEnd` / `onDeactivate`)**:
   - Always pass incoming gesture velocity (`event.velocityX` / `event.velocityY`) to `withSpring`.
   - For corner/detent snapping (PiP, floating mini-player), project release position via `x + velocity * releaseProjection` (typically `~0.2s` projection) and use `overshootClamping: true` at screen edges.
3. **Guarded commits**:
   - **Low-stakes dismissal / carousel snap**: distance **OR** velocity threshold (`Math.abs(tx) > distThreshold || Math.abs(vx) > velocityThreshold`).
   - **Destructive action** (delete, irreversible cancel): require distance **AND** direction/velocity confirmation (or explicit follow-up confirm) so accidental flicks never commit.
   - Bridge back to JS/navigation/stores once on commit via `scheduleOnRN` (or `runOnJS` on Reanimated 3).

## 4. Scroll-Driven Animations & Virtualized Lists

- **Never trigger `withTiming` inside `onScroll`**: derive styles purely from the scroll offset `SharedValue` so scrubbing behaves symmetrically in both directions.
- **Items subscribe to the driver; the list never re-renders**:
  - Update `scrollOffset = useSharedValue(0)` inside `useAnimatedScrollHandler` (with `scrollEventThrottle={16}`).
  - Pass `scrollOffset` and item `index` into memoized cell components; compute per-item `inputRange = [(index - 1) * stride, index * stride, (index + 1) * stride]` inside each cell's `useAnimatedStyle`.
- **Avoid layout cascades**: Never resize a flex sibling of a `FlatList`/`FlashList`/`ScrollView` via React state during scroll or typing. Position headers, composers, or overlays `absolute` with `transform: [{ translateY }]` driven by a `SharedValue`.
- **Bottom sheets as drivers**: When `@gorhom/bottom-sheet` drives background scaling, dimming, or floating footers, consume its `animatedIndex` / `animatedPosition` shared values directly rather than syncing through React state.
- **Sticky / pin-then-release**: Keep layout static and translate by `Math.max(0, Math.min(scrollY - startY, maxPinTravel))` on the UI thread.
- **No unmeasured list tuning props**: Never add `windowSize`, `maxToRenderPerBatch`, `initialNumToRender`, `updateCellsBatchingPeriod`, `removeClippedSubviews`, or removed FlashList v2 `estimatedItemSize` without device measurements.
