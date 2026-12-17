# rn-agent-skills

[English](README.md) | [한국어](README.ko.md)

**React Native**와 **Expo** 저장소에서 바로 쓸 수 있는 AI 에이전트 스킬과 의존성 없는 Node.js 보조 스크립트 모음입니다. **Claude Code**, **Codex**, **Gemini**, **Cursor**에서 같은 스킬과 스크립트를 사용합니다.

`expo/skills`(`expo-*`, `eas-*`)나 `callstackincubator/agent-skills`(`react-native-*`)가 주로 프레임워크·라이브러리 패턴을 다룬다면, `rn-agent-skills`는 **개발부터 리뷰, 검증, 업그레이드, 커밋까지 이어지는 운영 절차**를 맡습니다. 모든 스킬 이름에 `rn-` 접두사를 써서 공식 Expo·Callstack 스킬과 한 저장소에 함께 설치해도 이름이 겹치지 않습니다.

## 빠른 시작

### 1. 설치

```bash
# 범용 Agent Skills CLI (Claude Code, Cursor, Codex 등)
npx skills add Urusung/rn-agent-skills
```

직접 클론해서 저장소의 `.agents/skills/`에 두고 `.claude/skills/`에서 심볼릭 링크로 연결해도 됩니다.

### 2. 저장소마다 `rn-setup` 1회 실행

단일 앱·모노레포, Expo CNG·Bare RN 관계없이 저장소 루트에서 `rn-setup`을 먼저 실행합니다.

```bash
node .agents/skills/rn-setup/scripts/detect-rn-project.mjs --json
```

에이전트에서 `rn-setup`을 호출하면 저장소를 읽기 전용으로 스캔해 `.agents/rn-skills.json`을 생성합니다.

- 패키지 매니저(`pnpm`, `yarn`, `npm`, `bun`)와 구조(`single-app` / `monorepo`)
- 프레임워크(`expo-cng`, `expo-bare`, `bare-rn`), 주요 버전, New Architecture, React Compiler 활성화 여부(`rn-code-review`의 메모이제이션 규칙 자동 분기)
- 설치된 내비게이션, 애니메이션, 리스트, 이미지, 상태 관리, 키보드, 바텀시트, 스타일, i18n 라이브러리
- `package.json`에 실제로 존재하는 검증 명령(`typecheck`, `lint`, `test`, `boundaries`, `uiCheck`). 없는 스크립트는 가짜로 만들지 않고 누락으로 기록합니다.
- `managedNativeDirs`: Expo CNG가 생성하는 `ios/`·`android/`는 리뷰에서 빼고, Bare RN의 네이티브 폴더는 리뷰 범위에 남깁니다.

나머지 `rn-*` 스킬은 `.agents/rn-skills.json`을 자동으로 읽어 프로젝트에 맞춰 동작하며, 설정 파일이 없어도 기본 React Native 규칙으로 돌아갑니다. 전체 설정 예시는 [examples/rn-skills.example.json](examples/rn-skills.example.json)에서 확인할 수 있습니다.

### 3. 실사용 프롬프트 예시

- 저장소 초기 설정: *"이 저장소에 `rn-setup` 돌려서 `.agents/rn-skills.json` 만들어 줘."*
- 기능 구현·버그 수정: *"`rn-dev-loop`로 중복 결제 탭 버그 수정하고 회귀 테스트랑 자체 리뷰까지 진행해 줘."*
- 읽기 전용 PR·변경 리뷰: *"파일 수정 없이 PR #42만 `rn-code-review`로 리뷰해 줘."*
- 패키지·패치 감사: *"`rn-dependency-upgrade`로 outdated 점검해서 OTA 안전한 패키지만 먼저 추려 줘."*
- OTA 대상 점검·롤백: *"스토어 빌드 커밋 기준으로 `rn-ota` 스캔해서 EAS Update로 나갈 수 있는 변경만 확인해 줘."*

## 포함된 스킬 (8개)

| 스킬 | 역할 | 문서 |
|---|---|---|
| `rn-setup` | RN·Expo 저장소를 읽기 전용으로 분석해 `.agents/rn-skills.json`을 만들고, 기존 `AGENTS.md` 연동과 멀티 에이전트 링크를 점검합니다. | [skills/rn-setup/SKILL.md](skills/rn-setup/SKILL.md) |
| `rn-dev-loop` | 9개 플레이북(`feature`, `bugfix`, `refactor`, `spike-extract`, `subtract`, `review`, `commit`, `hotfix`, `release`)으로 작업을 라우팅합니다. 조건부 설계 대안 비교, 탐색 후 최소 PR 추출, 코드·테스트 감산, 자체 리뷰 전 diff 정리, `rn-code-review` 자체 리뷰, `PLAUSIBLE` 결함 실행 재현을 포함합니다. | [skills/rn-dev-loop/SKILL.md](skills/rn-dev-loop/SKILL.md) |
| `rn-code-review` | 8개 관점(`A–H`) 수집과 반박 우선 독립 판정을 분리한 읽기 전용 코드 리뷰입니다. PR 설명 없이 diff만 대조하는 Cold Read, 소규모 변경 경량 경로, 암묵적 상태 머신 점검, 결정론적 스코프·샤딩 스크립트를 제공합니다. | [skills/rn-code-review/SKILL.md](skills/rn-code-review/SKILL.md) |
| `rn-motion` | Reanimated 4(CSS 전환, `mass: 4` 함정, `scheduleOnRN`), Gesture Handler 3(Hook/Builder, SVG 제스처), 스크롤 연동 UI, `expo-haptics`, Reduce Motion 대응을 다룹니다. | [skills/rn-motion/SKILL.md](skills/rn-motion/SKILL.md) |
| `rn-performance` | 중저가 Android를 우선으로 두고 시작 지연, 스크롤·입력 버벅임, 스트리밍·리스트 렌더 비용, 네이티브·JS 메모리 누수를 실측 근거로 진단합니다. | [skills/rn-performance/SKILL.md](skills/rn-performance/SKILL.md) |
| `rn-dependency-upgrade` | `pnpm`·`npm`·`yarn`·`bun` 저장소의 Expo·RN 패키지를 4개 티어로 분류하고, `patches/*.patch` 대상 파일의 상류 버전 변경 여부와 OTA 런타임 지문 영향을 읽기 전용으로 점검합니다. | [skills/rn-dependency-upgrade/SKILL.md](skills/rn-dependency-upgrade/SKILL.md) |
| `rn-ota` | 라이브 스토어 빌드 커밋 대비 JS 전용·네이티브 변경과 패치 hunk를 분류하고, Expo SDK 정합성 검증과 안전한 EAS Update 롤백 계획을 제공합니다. | [skills/rn-ota/SKILL.md](skills/rn-ota/SKILL.md) |
| `rn-commit` | 기능 완결성 기준으로 커밋을 분할합니다. 세션 변경만 분리하고 범위 밖 staged 내용을 백업·복원하며, 민감 파일과 규칙 파일을 제외하고 RN 코드 리뷰를 먼저 거칩니다. | [skills/rn-commit/SKILL.md](skills/rn-commit/SKILL.md) |

## 내장 Node.js 보조 스크립트

모든 스크립트는 외부 패키지 의존성이 없는 순수 Node.js ESM(`>= 20`)이며 단위 테스트를 함께 포함합니다.

| 스크립트 | 기능 |
|---|---|
| [detect-rn-project.mjs](skills/rn-setup/scripts/detect-rn-project.mjs) | 단일 앱·모노레포 RN/Expo 프로젝트를 읽기 전용으로 스캔하고 `.agents/rn-skills.json`을 생성합니다. |
| [collect-review-scope.mjs](skills/rn-code-review/scripts/collect-review-scope.mjs) | `changed`, `session`, `staged`, `branch`, `all`, `path` 범위의 파일과 hunk를 수집하고 `--materialize`로 저장소 밖에 추출합니다. |
| [filter-changed-lines.mjs](skills/rn-code-review/scripts/filter-changed-lines.mjs) | `rg`·`git grep` 결과에서 `scope.json`의 변경 hunk 안쪽 매치만 남깁니다. |
| [review-ledger.mjs](skills/rn-code-review/scripts/review-ledger.mjs) | 대규모 변경을 기능 단위 샤드로 분할하고, 소규모 변경 경로 대상 여부와 전 파일 리뷰 커버리지를 검증합니다. |
| [score-state-signals.mjs](skills/rn-code-review/scripts/score-state-signals.mjs) | 암묵적 상태 머신 신호 밀도로 TS/TSX 파일의 점검 우선순위를 정렬합니다. |
| [prepare-cold-read.mjs](skills/rn-code-review/scripts/prepare-cold-read.mjs) | PR 설명·브랜치명·커밋 메시지를 뺀 순수 diff와 경계 태그 번들을 만들어 독립 Cold Read 검증에 넘깁니다. |
| [audit-test-suite.mjs](skills/rn-dev-loop/scripts/audit-test-suite.mjs) | 저장소 테스트 파일을 동작 검증·하네스·정적 문자열 검사로 분류하고 정리·감산 후보를 집계합니다. |
| [audit-dependencies.mjs](skills/rn-dependency-upgrade/scripts/audit-dependencies.mjs) | outdated RN·Expo 패키지를 Tier 1~4로 분류하고 로컬 `patches/*.patch` 파일의 상류 diff를 확인합니다. |
| [scan-native-changes.mjs](skills/rn-ota/scripts/scan-native-changes.mjs) | 스토어 빌드 기준선과 소스의 차이를 JS 전용·네이티브·패치 hunk 단위로 분류하고 Expo SDK 불일치를 차단합니다. |
| [rollback-plan.mjs](skills/rn-ota/scripts/rollback-plan.mjs) | EAS Update 채널·런타임 이력을 읽기 전용으로 조회해 `update:republish` 또는 `update:roll-back-to-embedded` 명령을 생성합니다. |

## 에이전트 호환성

| 에이전트 | 지원 방식 |
|---|---|
| Claude Code | `.claude-plugin/plugin.json`, `Skill` 도구 호출, 세션 트랜스크립트 자동 탐색(`CLAUDE_CODE_SESSION_ID`), 서브에이전트 판정, `ReportFindings` |
| Codex | 스킬별 `agents/openai.yaml` 메타데이터, `--no-transcript --files-from` 세션 범위, `::code-comment` |
| Gemini / Antigravity / Cursor | `.agents/skills/`의 `SKILL.md` 직접 로드, 동일한 보조 스크립트 실행, 텍스트 형식 리뷰 출력 |

## 저장소 자체 검증

단위 테스트, 모든 Markdown 상대 링크·앵커·frontmatter 검사, 민감 정보 유출 방지 검사를 한 번에 실행합니다.

```bash
npm run check
```

## 로드맵 (v2 선택 모듈)

`.agents/rn-skills.json` 위에서 동작하는 환경 의존형 모듈을 순차적으로 추가할 예정입니다.

- `rn-device-qa` — 시뮬레이터·에뮬레이터·실기기 검증 워크플로우
- `rn-release` — 스토어 빌드·제출·릴리스 노트 어댑터
- `rn-wiki` — 저장소 로컬 지식 베이스 관리

## 라이선스

[MIT](LICENSE)
