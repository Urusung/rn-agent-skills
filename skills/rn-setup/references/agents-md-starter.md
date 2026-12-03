# Starter `AGENTS.md` for React Native / Expo

Use this template only when the repository does not already have an `AGENTS.md` (and the user approves creating one). Replace bracketed placeholders with values detected by `detect-rn-project.mjs`.

```markdown
# AGENTS.md — <project-name>

> Stack: <Expo SDK X / Bare RN> + React Native <version> + React <version> + TypeScript <version> (<packageManager>)
> Project profile: `.agents/rn-skills.json`

## Workflow & Skills

- Use `rn-dev-loop` for new features, bug fixes, refactors, and release readiness.
- Use `rn-code-review` for read-only change/PR reviews and mandatory post-implementation self-reviews.
- Use `rn-motion` for Reanimated / Gesture Handler / haptics work, `rn-performance` for profiling and before/after measurements, `rn-dependency-upgrade` for dependency/SDK audits, and `rn-commit` for grouped commits.
- Run `rn-setup` again whenever workspace apps, validation scripts, or native architecture settings change.

## Core React Native Rules

- **Low-end Android first**: Treat midrange and low-end Android frame drops, layout cost, and memory budgets as the default UI constraint.
- **No unmeasured list tuning props**: Do not add `windowSize`, `maxToRenderPerBatch`, `initialNumToRender`, `updateCellsBatchingPeriod`, or `removeClippedSubviews` without device measurements.
- **No layout cascades**: Do not resize a flex sibling of a `FlatList`/`FlashList`/`ScrollView` via React state during scroll or typing. Use `absolute` positioning with Reanimated `SharedValue` transforms where applicable.
- **Memoization discipline**: Wrap props-free Navigator/Screen wrappers in `React.memo`. Do not pass inline functions, objects, or arrays to memoized children. Do not wrap components whose props change every render.
- **Touch targets**: Prefer `Pressable` over legacy `Touchable*` components. Keep press feedback lightweight unless measured.
- **Images**: Prefer `expo-image` (or the project's configured image library) for network images with stable `recyclingKey` inside virtualized lists. Do not upscale raster assets beyond their logical dimensions.
- **Keyboard handling**: Use the project's configured keyboard library (e.g., `react-native-keyboard-controller`) consistently rather than mixing core `KeyboardAvoidingView` behavior across screens.
- **Async & state safety**: Guard mutations and paid/publishing actions against rapid taps and unknown outcomes (timeouts are unknown outcomes, not confirmed failures). Clean up timers, listeners, modal callbacks, and store subscriptions on cancel, dismiss, unmount, back press, and logout.
- **Shared component protection**: Do not modify shared primitives for a single screen's edge case; wrap or create a dedicated component instead.

## Verification

Run the real commands recorded in `.agents/rn-skills.json#scripts`:

- Typecheck: `<scripts.typecheck>`
- Tests: `<scripts.test or "not configured">`
- Lint: `<scripts.lint or "not configured">`
- Boundaries: `<scripts.boundaries or "not configured">`
```
