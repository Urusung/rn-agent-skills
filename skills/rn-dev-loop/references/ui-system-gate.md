# UI System Gate

Run this gate for any change touching screens, visual components, controls, dialogs, bottom sheets, forms, lists, empty/loading/error states, or user-visible copy.

## Before Implementing

1. **Check project rules & design tokens**: Read `DESIGN.md` / `AGENTS.md` (when present) and `.agents/rn-skills.json#designSystem` to locate theme color, typography, spacing, radius, and motion tokens.
2. **Trace user-visible copy**: Before editing text, trace every translation key to all screens, buttons, toasts, and accessibility labels that use it. Check placeholder variables, units, tone consistency, and native resources (permission prompts, widgets, push templates) when applicable.
3. **Reuse before creating**: Search existing shared UI primitives (buttons, chips, inputs, rows, dividers, empty states, dialogs, bottom sheets, toasts) and nearby screens. Do not reinvent generic controls inline, and do not bolt single-screen flags onto shared primitives.
4. **Compare all instances of a changed UI type**: Before changing the look or behavior of a recurring UI pattern (sheet, dialog, header, list row, card, button, empty state), locate sibling instances across features and apps (`rg` / `git grep`) so the change stays visually consistent or documents intentional differences.
5. **Motion & gestures**: For animations, gestures, scroll-linked UI, SVG motion, haptics, or migrating legacy RN `Animated`, load [rn-motion](../../rn-motion/SKILL.md).

## After Implementing

1. **Sync derived artifacts**: Regenerate compiled locale files or design-system registries if the repository uses them, and verify they pass clean checks.
2. **Static UI scan**: Run `.agents/rn-skills.json#scripts.uiCheck` if configured, and scan changed UI lines for hardcoded colors (`#hex`, `rgba(`), arbitrary typography overrides, forbidden touchables (`Touchable*`, `AnimatedPressable`), raw RN `<Modal>` where project sheets/dialogs are required, or core RN `KeyboardAvoidingView` where `react-native-keyboard-controller` is standard.
3. **Boundary check**: Confirm any new shared primitive truly serves multiple callers and any modified shared primitive did not absorb a single-screen hack.
4. **Runtime edge cases**: Check (or list for device verification) light/dark themes, long text / dynamic font scaling, Android keyboard + scroll interaction, safe areas on notched/edge-to-edge screens, accessibility labels/roles, and all cancel/dismiss/back paths.
