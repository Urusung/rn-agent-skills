# Data & Platform Review

Apply to API clients, authentication, state stores, React Query/SWR caches, mutations, payments/transactions, multi-app/white-label config, dependencies, native modules, config plugins, and patches.

## API and Network

- Use the repository's standard authenticated/public API clients and runtime base-URL resolvers rather than ad hoc `fetch()` calls with hardcoded environment or brand URLs.
- Preserve explicit timeouts, retry policies, and deduplication behavior. Never blindly retry `4xx` errors, non-idempotent mutations, or payment/publishing requests without an idempotency key honored by the backend.
- Separate transport status (`res.ok` / HTTP 2xx) from domain success; handle empty bodies, non-JSON error responses, partial payloads, and schema mismatches safely before parsing.

```bash
rg -n --glob '*.{ts,tsx}' '\bfetch\(|axios|AbortController|retry|timeout' <review-files>
```

## Auth, Session, and Identity

- Check protected API calls fired before auth/session hydration completes.
- Verify coordinated logout and account-switch cleanup across stores, query caches, module-level caches, callback registries, sockets, and native tokens/push registrations.
- Ensure user, tenant, brand, and locale identity appear in cache/query keys and async revision guards so responses from a previous account or session cannot overwrite the current user's state.
- Inspect token-refresh single-flight locking, refresh failure recovery, infinite retry prevention, and duplicate foreground/push listeners registered across re-logins.

## Mutations and Transactions

- Assume rapid double-taps and concurrent triggers on payments, IAPs, credits, rewards, likes, subscriptions, follows, and upload/publish completions.
- Disabled UI buttons alone are insufficient—verify synchronous single-flight or idempotency ownership in the handler/service layer.
- Require explicit domain success checks rather than trusting HTTP 2xx or truthy payloads.
- Verify request-ID / latest-wins guards for optimistic updates, navigation, and toasts; check invalidation/rollback order on failure; check duplicate completion paths across native event listeners, deep links, and retries.
- A timeout or dropped connection on a paid or publishing request is an **unknown outcome**, not a confirmed failure: retries must reuse a backend-verified idempotency key or reconcile server state first (see [Implicit State Machines](state-machines.md)).

## React Query / Server Cache

- Include all result-affecting inputs (user ID, app/brand, locale, filters, pagination params) in query keys.
- Gate queries requiring auth hydration or mandatory parameters with `enabled`.
- Check overbroad `invalidateQueries` calls that trigger refetch storms versus targeted invalidation; verify manual `setQueryData` patches preserve pagination, dedupe invariants, and immutability.
- Verify module-level or TTL caches never serve sensitive user data after logout or tenant/brand switch.

## Zustand / Client State

- Subscribe to granular slices (or use shallow equality) instead of subscribing components to the entire store or returning newly allocated objects on every selector run.
- Inspect async actions calling `get()` across `await` boundaries for stale state assumptions.
- Ensure account-scoped stores register with logout/reset flows.
- For persisted stores (`persist` / `AsyncStorage` / `MMKV` / `SecureStore`), inspect schema `version`, `migrate`, `partialize`, and missing-field fallbacks for existing installations and downgrades.
- Identify a single source of truth whenever both client stores and React Query hold server-derived data.

## Architecture & Multi-App / Monorepo Boundaries

- Enforce the repository's declared module dependency direction (for example `app -> features -> shared`); flag reverse imports or circular dependencies.
- In multi-app or white-label monorepos, keep shared product logic in shared packages and inject only overlays, brand tokens, or app-specific native bindings from app shells. Distinguish build-time brand configuration from runtime brand checks.
- When Babel, Metro, `tsconfig`, or config plugins change for one app, compare sibling apps for drift.

## Configuration, Dependencies, and Native Patches

- Verify `package.json`, workspace manifests, and lockfile consistency (`pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`, `bun.lock`).
- Check API and plugin compatibility with the repository's installed Expo SDK, React Native, React, TypeScript, New Architecture, Hermes, and minimum iOS/Android deployment targets.
- For Reanimated 4+, verify `react-native-worklets/plugin` (not legacy `react-native-reanimated/plugin`) and avoid removed FlashList v2 props.
- Exclude prebuild-generated native directories listed in `managedNativeDirs`, while reviewing bare native apps, custom native modules, Expo config plugins, and original native resources.
- Verify files in `patches/` match installed package versions, target paths, and lockfile entries.
- When removing a dependency, search imports, config plugins, patches, scripts, permissions, and native build files for leftovers.

```bash
rg -n 'react-native-reanimated/plugin|react-native-worklets/plugin|estimatedItemSize' .
```

## Errors, Security, and Trust Boundaries

- Never log tokens, session cookies, PII, payment details, or private message payloads in production logs, analytics, or crash breadcrumbs.
- Check swallowed `catch` blocks that proceed as success or leave loading flags permanently stuck.
- Distinguish user cancellation, offline state, timeout, permission denial, and server rejection so error toasts and retries behave accurately.
- Gate debug/mock shortcuts strictly out of production builds (`__DEV__`).
- Validate trust boundaries on deep links, external URLs (`Linking.openURL`), WebView URLs/injected JS, file paths, and rendered HTML/Markdown.
- Do not copy web-only globals (`window`, `document`, `localStorage`, `navigator.userAgent`, `position: "fixed"`) into shared native code paths unless properly platform-guarded.

```bash
rg -n --glob '*.{ts,tsx}' '\b(window|document|localStorage)\.|navigator\.userAgent|position:\s*.fixed.' <review-files>
```

## Validation Handoff

Review does not execute build/test suites itself. Hand off the minimum risk-appropriate checks from `.agents/rn-skills.json#scripts`: typechecks (root + affected apps), boundary checks, targeted unit/contract tests, frozen lockfile/patch verification for dependency edits, native prebuild/compile smoke tests for plugin/native edits, and device verification for auth, payments, notifications, and lifecycle transitions.
