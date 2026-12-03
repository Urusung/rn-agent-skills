# Specialist Skill Routing

`rn-dev-loop` coordinates the core workflow and routes specialized tasks to focused skills inside `rn-agent-skills`.

## Available Skills (v1 Core)

| Skill | When to route |
|---|---|
| [rn-setup](../../rn-setup/SKILL.md) | First-time repository configuration, generating/refreshing `.agents/rn-skills.json`, scaffolding starter `AGENTS.md`, or verifying multi-agent skill links |
| [rn-code-review](../../rn-code-review/SKILL.md) | Read-only standalone reviews (`changed`, `staged`, `branch`, PR, `all`, `path`) and mandatory post-implementation self-review (`session` / `changed`) |
| [rn-motion](../../rn-motion/SKILL.md) | Reanimated 4 / Worklets, Gesture Handler 3, scroll-driven animations, SVG motion, haptics, Reduce Motion, and migrating legacy RN `Animated` |
| [rn-performance](../../rn-performance/SKILL.md) | Startup latency, scroll/input/animation jank, streaming/list render costs, memory leak diagnosis, profiling, and before/after comparisons |
| [rn-dependency-upgrade](../../rn-dependency-upgrade/SKILL.md) | Read-only Expo/RN dependency and SDK upgrade auditing, local patch upstream diffing, OTA fingerprint impact analysis, and tiered upgrades |
| [rn-ota](../../rn-ota/SKILL.md) | Live-binary OTA eligibility scanning (`scan-native-changes.mjs`), native-path restoration, runtime fingerprint verification, and safe EAS Update rollbacks (`rollback-plan.mjs`) |
| [rn-commit](../../rn-commit/SKILL.md) | Grouping session/repository changes into atomic commits while preserving outside-group staging and excluding sensitive/governance files |

## Splitting New Specialist Skills

Avoid creating new skills for ordinary review checklist topics or one-off repo rules. Add a specialist skill only when a domain has:
- Distinct deterministic scripts or tool procedures,
- Recurring multi-step operational decisions not cleanly owned by `rn-dev-loop` or `rn-code-review`, and
- Clear boundaries that do not duplicate `AGENTS.md`.
