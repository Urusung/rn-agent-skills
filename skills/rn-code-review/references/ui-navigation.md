# UI & Navigation Review

Apply to screens, components, styling, design tokens, navigation, modals/sheets, keyboards, safe areas, i18n/copy, and accessibility. The repository's current `AGENTS.md` and `DESIGN.md` (if present) override generic defaults here.

## Design System & Token Discipline

If `.agents/rn-skills.json` defines `scripts.uiCheck`, inspect its output on the matching scope first, then review behavior and specifications static checkers cannot judge:

- Prefer theme color hooks/tokens over hardcoded `#hex` or `rgba(...)` literals (respecting documented project exceptions such as scrims or brand-mandated assets).
- Prefer typography tokens and consistent scale rules over arbitrary inline `fontSize`, `fontWeight`, `fontFamily`, or `lineHeight` overrides.
- Prefer spacing, radius, animation, and `zIndex` tokens over magic numbers. Prefer responsive layout (`flex`, window dimensions, `aspectRatio`) over repeated fixed pixel dimensions.
- In multi-app or white-label codebases, avoid hardcoding brand/app-specific colors, logos, or copy directly in shared components.

```bash
rg -n --glob '*.{ts,tsx}' '#[0-9A-Fa-f]{3,8}|rgba?\(' <review-files>
rg -n --glob '*.{ts,tsx}' 'font(Size|Weight|Family)|lineHeight' <review-files>
rg -n --glob '*.{ts,tsx}' 'zIndex:|with(Timing|Spring)\(' <review-files>
```

Always read surrounding token definitions, constants, and documented exceptions before submitting a candidate.

## Shared Primitives & Component Boundaries

- Before introducing a new button, chip, badge, text input, row, divider, empty state, toast, dialog, or bottom sheet, check existing shared primitives in the repository.
- Protect shared primitives: a single screen's special case belongs in a feature wrapper or dedicated component, not a boolean flag bolted onto a shared primitive. Conversely, repeated UI duplicated across screens should converge on shared primitives with official props.
- Prefer React Native `Pressable` over legacy `TouchableOpacity`, `TouchableHighlight`, or `TouchableWithoutFeedback` (and check project `review.forbiddenPatterns`).
- Verify accessibility forwarding: `accessibilityRole`, `accessibilityLabel`, `accessibilityState` (`disabled`, `selected`, `checked`, `busy`), and practical touch-target size (`>= 44x44` pt or `hitSlop`).

```bash
rg -n --glob '*.{ts,tsx}' 'Touchable(Opacity|Highlight|WithoutFeedback)|AnimatedPressable' <review-files>
rg -n --glob '*.{ts,tsx}' '<Pressable|accessibility(Role|Label|State)' <review-files>
```

## Navigation

- Props-free Navigator and Screen wrappers should use `React.memo` (unless React Compiler is active).
- Verify typed route params, optional/missing param fallbacks (especially from deep links or push notifications), navigation listener cleanup, and protection against duplicate pushes or navigating from unmounted/blurred screens.
- Respect layer boundaries between app shells, feature modules, and shared code.
- **When `expo-router` is used**:
  - Check `_layout.tsx` `unstable_settings` (`initialRouteName`) so deep links into nested routes still have a valid back stack.
  - Check `router.back()` vs `router.canGoBack()` / fallback route when a screen can open directly from a deep link or cold-start notification.
  - Distinguish `router.replace`, `router.dismiss`, and `router.dismissAll` across modal/formSheet stacks so closing does not leave orphaned screens or wipe unintended history.
  - Normalize `useLocalSearchParams` values (`string | string[] | undefined`) before parsing numbers/IDs or passing them into API calls.

## Modals and Bottom Sheets

- Follow the repository's modal/sheet architecture (for example navigation-hosted sheets, `@gorhom/bottom-sheet`, or Expo Router form sheets) rather than mixing raw React Native `<Modal>` overlays that break stacking, hardware back, or gesture handling on Android.
- Verify route/dismiss/hardware-back ownership so closing cannot leave orphaned routes, dismiss the wrong screen, or fire duplicate pushes.
- If a callback registry or event bridge is used for modal/sheet results, verify cleanup (`remove`/`run`) on every exit path: confirm, cancel, swipe dismiss, backdrop tap, hardware back, and unmount.
- Confirm shared sheet forms preserve keyboard avoidance, safe-area bottom insets, and inner scroll ownership.

```bash
rg -n --glob '*.{ts,tsx}' '\bModal\b|BackHandler|goBack\(\)|dismiss\(' <review-files>
```

## Keyboard, Safe Area, and Edge-to-Edge Layout

- When `react-native-keyboard-controller` is installed, prefer its `KeyboardAvoidingView` (`behavior="padding"`) or keyboard hooks consistently instead of mixing core RN `KeyboardAvoidingView`.
- **Android 15+ Edge-to-Edge**: Assume translucent edge-to-edge status and navigation bars on Android. Verify bottom CTAs, sticky footers, tab bars, and bottom-sheet actions apply bottom safe-area insets (`useSafeAreaInsets().bottom`) without overlapping the 3-button or gesture navigation bar, and avoid double top insets when a native header already accounts for the status bar.
- Check dynamic-height inputs or expandable panels placed as flex siblings of scrollable lists for Android layout cascades.
- Ensure keyboard dismiss, focus transitions, and Android hardware back presses preserve modal and navigation state.

```bash
rg -n --glob '*.{ts,tsx}' 'KeyboardAvoidingView|useSafeAreaInsets|paddingTop|paddingBottom' <review-files>
```

## i18n, Copy, and Accessibility

- When i18n is configured, ensure user-visible strings use translation keys rather than hardcoded prose. Do not flag internal API enums, route names, analytics keys, or test IDs as missing translations.
- If `useMemo` computes translated strings, verify the active `locale` is in the dependency array.
- Check interpolation placeholders, pluralization, units, long translations, multiline wrapping, and RTL layouts proportionally to screen impact.
- Verify consistency between button labels, titles, error guidance, destructive confirmations, and accessibility labels. For platform-owned permission prompts, widgets, or push templates, trace the native resource file (`Info.plist`, `strings.xml`, config plugin).

## SVG and Local Assets

- `react-native-svg` and vector icon libraries are valid; pass theme colors and standard sizes/strokes rather than hardcoded hex colors.
- For local raster assets (`require(...)`), verify logical size matches rendered dimensions under [Android Performance](android-performance.md).
