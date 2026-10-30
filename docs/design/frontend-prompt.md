# 온집(On-Jip) P0 프론트엔드 프롬프트 (디자인 v3)

> 사용법: 프론트엔드 담당 에이전트에게 이 문서 전체를 전달한다. 소유 범위는 `apps/web/`와 `docs/design/`뿐이다.
> 기준 디자인은 Figma **v3**(페이지 "03 v3 주민 화면")다. v2 기준 내용은 맨 아래 "이전 버전 (v2)" 절에 그대로 남겼다. 담당자 화면만 v2 구조를 유지한다.
> 스킬·도구: Figma MCP(`figma-design-to-code`), frontend-design, emil-design, impeccable, taste, Playwright. 스킬 지시와 이 문서가 충돌하면 3절 규칙과 Figma 화면이 우선한다.

---

## 0. 역할과 범위

- Figma v3 화면을 코드로 옮긴다. 기능, API 계약, QA에서 고친 동작(X1~X7, C7, D2, E2, F5)은 그대로 두고 **겉모습과 화면 구성만** 바꾼다.
- 라우트: `/start`, `/setup`(`?edit=1&step=N`, `?new=1`), `/home`, `/home/now`(`?tab=guide|evidence|history`), `/history`, `/settings`, `/admin`.
- 백엔드는 고정된 OpenAPI 계약만 쓴다. 외부 API를 브라우저에서 직접 부르지 않는다. 서비스워커·Push, 정식 로그인, 작동하지 않는 메뉴는 만들지 않는다(아직 없는 기능은 demo에서만 "미리보기" 카드로).
- **응답 버튼은 권고가 있을 때만 보인다**(`outcome === 'advice'`). 보류(HOLD_DATA_MISSING)·체감 확인(CHECK_COMFORT)·상태 유지(KEEP_SETTING)에서는 "했어요 / 하기 어려워요 / 나중에"를 숨긴다(QA X1-6).

## 1. 기준 디자인 (Figma v3)

- 파일: https://www.figma.com/design/1jrbYkrOg4Z1P3DMhCrum2 (fileKey `1jrbYkrOg4Z1P3DMhCrum2`), 페이지 **"03 v3 주민 화면"**.
- 읽은 기록: `docs/design/figma/v3/<nodeId의 ':'를 '-'로>/`(screenshot.png, summary.md), 변수는 `figma/v3/variables/summary.md`. 같은 노드를 다시 부르지 않는다.
- 디자인 방향: 깊은 파랑 그라데이션 시작 화면, 흰 바탕 홈, 검은 알약 칩, 둥근 큰 그림 카드와 그 위 반투명 정보 상자, 검은 주 버튼, 하단 메뉴의 빨간 점.

| 화면 | nodeId | 라우트·상태 |
| --- | --- | --- |
| 01 시작 | `19:2` | `/start` |
| 02 동네 고르기 | `19:22` | `/setup` 1단계 (2~4단계는 같은 구조) |
| 03 홈 | `20:2` | `/home` VENTILATE (demo) |
| 04 안내 상세 | `20:96` | `/home/now` (홈 카드나 "판단 근거"에서 진입) |
| 05 홈 · 한파 시연 | `21:4` | `/home` USE_HEATING (demo 시나리오) |
| 06 하기 어려워요 시트 | `21:116` | 바텀시트 |
| 07 내 기록 | `21:242` | `/history` |
| (Figma 외) 우리 집 | — | `/settings`, 07과 같은 머리글·목록 |
| 담당자 | v2 `12:2` | `/admin`, v2 구조 + v3 글꼴·색·모서리·버튼 |

## 2. 토큰 (`src/styles/tokens.css`, `typography.css`, `layout.css`)

- Figma 변수 컬렉션 `Onjip Theme v3` → CSS 변수 `--v3-*`(Figma 이름의 `/`를 `-`로). 예: `v3/text/strong` → `--v3-text-strong`.
- 색: brand(sky-top #4A78BC, sky-bottom #0D1A4A, navy #13235E), bg(surface #FFF, muted #F4F5F7, frost #141A33), text(strong #1C1C1E, body #3C3F45, sub #646973, on-dark #FFF), line(default #E6E8EC, strong #D3D6DC), action/primary #1C1C1E, accent/dot #E5484D(하단 메뉴 현재 탭 점 **한 곳에만**), thermal(cool #5B8DEF, warm #F08A4B — 온도 비교에만), status(caution #B45309, caution-soft #FEF3E2, missing-soft #F1F2F4).
- 모서리 sm·md·lg·xl·full = 12·16·24·28·999px.
- 글꼴: **Noto Sans KR** 400·500·700만 `@fontsource/noto-sans-kr`로 번들에 포함(외부 글꼴 CDN 없음). 텍스트 스타일 `.type-display/title/heading/subhead/body/body-medium/caption/button`(크기는 rem).
- `layout.css`: Figma 변수에 없는 치수(터치 56·54·44, 카드 262×316, 큰 카드 380, 하단 메뉴 80, frost 0.55/0.85, 움직임 180ms ease-out).
- v2 토큰(`--color-*`)은 담당자 화면까지 옮겨 지웠다.

## 3. 지켜야 할 규칙

1. **기능 유지:** API 호출, 상태 관리, 저장·중복 방지(idempotency key), 세션 처리, QA 수정 사항을 그대로 둔다. 화면 위치만 바뀔 수 있다(`docs/design/qa-mapping.md`).
2. **데이터 정직성:** missing → "자료 없음", stale → "오래된 자료". 숫자를 지어내지 않는다. 집 안 온도가 없으면 비교 막대에 집 안 점을 그리지 않고 "집 안 온도 모름". Figma의 숫자·시각·측정소 이름은 예시다.
3. **모드 공지:** 모든 주민 화면 맨 위에 공지 알약 하나(시작 화면은 반투명, 상세는 그림 카드 위). 문구는 서버 응답 `mode`로만 정한다. demo "시연 데이터 · 실제 날씨가 아니에요"(시연 상황 이름을 알면 "시연 상황: 한파 주의 · 실제 날씨가 아니에요"), live "개발 중 · 특보 미연결, 임시 안내 기준". 닫기 없음. live 홈·상세 근거 탭에는 서버 공지 원문("폭염·한파 특보 정보는 아직 연결되지 않았습니다", "개발용 규칙")과 규칙 버전도 둔다(AGENTS 7항).
4. **금지 표현:** "안전합니다", "정확히 ○도", "최적", 건강 상태로 읽히는 "괜찮아요".
5. **접근성:** 본문 16px 이상(시각·출처 같은 보조 정보만 14px Caption), 버튼 54~56px, 아이콘 버튼 44px(보이는 원이 40px여도 누르는 영역 44px), 대비 4.5:1, 포커스 테두리 항상 보임(흰 틈 + 진한 테두리), 색만으로 상태 구분 금지. 360px 가로 스크롤 없음(카드 줄 안쪽 제외). 200% 확대·루트 20px에서 말줄임 금지, 나란한 버튼은 세로로. `word-break: keep-all; overflow-wrap: anywhere;`, 숫자 `tabular-nums`.
6. **반투명 정보 상자:** `rgb(20 26 51 / 0.55)` + `backdrop-filter: blur(20px)`. 흐림 미지원·`prefers-reduced-transparency`이면 `0.85`. 그림 위 아이콘 버튼·공지 알약도 같은 바탕(밝은 하늘에서 대비 때문).
7. **그림 카드는 직접 그린다:** 사진·외부 이미지·스톡 일러스트 금지. `SceneCard` 하나(하늘 그라데이션 + 인라인 SVG 실루엣 `viewBox="0 0 300 120"` + 해·달·구름 원 + 창문 불빛). 그라데이션은 그림 카드와 시작 화면에만.
8. **색의 의미:** 파랑·주황은 온도 비교에만, 빨간 점은 하단 메뉴 현재 탭에만.
9. **문구:** 모두 `src/copy/ko.ts`. Figma 문구를 옮기고 새 문구는 `[v3 새 문구]`(팀 검토 대상)로 표시. 해요체, 짧은 문장.
10. **사칭 금지:** 정부 상징·공식 배너·다른 서비스 로고·전용 글꼴 금지.
11. **디자인 이탈:** `docs/design/deviations.md`에 "v3" 표시와 이유.

## 4. 화면 구성 (구현 요약)

- **01 시작:** 그라데이션 전체, 아래 실루엣·불빛, 가운데 로고(`assets/logo.svg`) + "온집" + 소개 두 줄, 아래 흰 "시작하기" + "경기연구원 협력 프로젝트". 유효한 세션이면 `/home`(X2).
- **02 설정:** 44px 뒤로 + "1 / 4", 제목·설명, 검색칸(돋보기·지우기), 줄 목록(고른 줄 검정 + 위치·체크), "잘 모르겠어요" + "나중에 바꿀 수 있어요", 검은 "다음". 2~4단계 같은 구조.
- **03 홈:** 공지 알약 → "○○ 기준" + "{동}의 지금" + 사람 버튼(`/settings`) → 집 안 온도 알약(연필: 고치기/입력하기, 새 관측으로 저장, X3) → "지금 할 일" + "판단 근거"(`/home/now?tab=evidence`) → 칩(전체/환기/냉난방/공기, 카드가 없는 칩은 숨김) → 카드 줄(첫 카드 주 안내, 다음 근거 요약 카드, demo에서만 미리보기 카드) → 응답 버튼(권고일 때만) → 체감 칩 → 확인 시각·서버 공지 → 하단 메뉴.
- **04 상세:** 큰 그림 카드(뒤로·더보기 메뉴·공지 알약·정보 상자) → 탭 안내/판단 근거/기록(`?tab=`) → 안내: 숫자 줄, 이유 문단(서버 맥락 이유 X6), 온도 비교 상자(CompareBar), 체감 칩 → 아래 고정 "어려워요" + "했어요 →" + "나중에 할게요".
- **06 시트:** 뒤 sky-bottom 45%, 위 모서리 28, 손잡이, 행동별 사유(X6), "닫기" + "저장하기". 포커스 가둠·ESC·복귀.
- **07 내 기록:** 머리글, 요약 3칸(오늘 안내·했어요·어려워요, 서버 기록으로 계산), 칩(전체/응답/체감), 날짜별 목록(아이콘·제목·시각과 이유·배지).
- **우리 집:** 동네·냉난방기·난방 방식·주택 유형(각 단계로), demo의 시연 상황 바꾸기(시트), 새로 등록하기(X2 확인 시트).

## 5. 공통 컴포넌트

| 컴포넌트 | 파일 | 비고 |
| --- | --- | --- |
| `ModePill` | `components/basics.tsx` | light(muted + caution 점) / glass(그림 위) / start |
| `SceneCard`, `FrostPanel`, `SceneArt` | `components/SceneCard.tsx` | variant: ventilate·close·heating·cooling·hold·keep·preview, size: card/hero |
| `Chip`·`ChipGroup` | `components/Chip.tsx` | radiogroup, 방향키. 체감은 `selectOnArrow=false`(포커스만) |
| `Button` | `components/basics.tsx` | primary / secondary / light / text |
| `IconButton`, `IconLink` | `components/basics.tsx` | muted / glass / dark, `aria-label` 필수 |
| `StatItem`, `ListRow`, `Badge`, `ChoiceList` | `components/basics.tsx` | ChoiceList look: muted(02) / outline(06) |
| `CompareBar` | `components/CompareBar.tsx` | 기존 ThermalRuler 규칙(범위, 끝에 붙임, 집 안 없음, 겹침 방지, 스크린리더 문장) |
| `BottomNav` | `components/BottomNav.tsx` | 홈/기록/우리 집, `aria-current="page"`, 빨간 점 |
| `Sheet`, `DifficultySheet`, `NewRegistrationSheet` | `components/DifficultySheet.tsx` | 포커스 가둠·복귀 |
| `MoreMenu` | `components/AppHeader.tsx` | 상세 더보기, 열리면 "메뉴 닫기"(X7) |
| `Icon` | `components/Icon.tsx` | Lucide 선 아이콘 경로(24, 2px, 둥근 끝) |

## 6. 확인 (Playwright, `apps/web/e2e/v3-*.mjs`, 결과 `docs/design/screens/v3/`)

1. Figma 대조 7장(390×844) → `screens/v3/figma-compare/`. 2. 상태 캡처 → `screens/v3/states/`. 3. 360·390·768·1280 가로 스크롤. 4. 200% 확대(180px)·루트 20px 말줄임·겹침·글자 단위 줄바꿈·정보 상자 넘침. 5. 정보 상자 흰 글자 대비(7가지 그림 + 큰 카드, 대체 바탕 포함). 6. axe-core, 칩·체감·탭 키보드, 시트 가둠·복귀, 하단 메뉴 `aria-current`. 7. 움직임(카드·칩·시트·탭만 150~220ms, 로드 애니메이션 없음, reduced-motion 끔). 8. 단위 테스트 전부. 9. 금지 표현 0, 주민 화면마다 공지 알약 1개.

---

## 이전 버전 (v2)

아래는 v2 기준으로 쓴 원문이다(2026-10-26 v3 작업 전). 담당자 화면 구조는 여전히 이 내용을 따른다.

> 사용법: 오케스트레이션 프롬프트의 **WP5(프론트엔드)를 이 문서로 대체**한다. 마스터가 이 문서 전체를 프론트엔드 담당 에이전트에게 전달한다. 소유 범위는 `apps/web/`와 `docs/design/`뿐이다.
> 사용할 도구·스킬: **Figma MCP**(기준 디자인), **frontend-design**·**UI UX Pro Max**(디자인 판단 기준), **emil-design**(인터랙션·모션), **impeccable**(품질 점검·다듬기), **taste**(템플릿 느낌 점검), **Playwright**(화면 검증). 각 스킬의 SKILL.md를 먼저 읽는다. 스킬 지시와 이 문서가 충돌하면 2절 절대 규칙과 Figma 디자인이 우선한다.

---

### 0. 역할과 범위

너는 온집 P0의 프론트엔드 담당이다. **완성된 Figma 디자인(v2)을 코드로 정확히 옮기고**, 디자인에 없는 상태를 같은 언어로 채운 뒤, 인터랙션과 품질을 다듬는다. 새 디자인 방향을 만들지 않는다.

- 화면: `/start`, `/setup`, `/home`, `/history`, `/admin`, demo 전용 시나리오 선택.
- 백엔드는 마스터가 고정한 OpenAPI 계약만 사용한다. 통합 전에는 계약 기반 mock으로 개발한다. 외부 API를 브라우저에서 직접 호출하지 않는다.
- 오늘 만들지 않는 것: 서비스워커·Push, SmartThings 화면, 정식 로그인, 외출·귀가 화면. 작동하지 않는 메뉴를 노출하지 않는다.

### 1. 기준 디자인 (Figma v2)

- 파일: https://www.figma.com/design/1jrbYkrOg4Z1P3DMhCrum2 (fileKey `1jrbYkrOg4Z1P3DMhCrum2`)
- 변수 컬렉션 `Onjip Tokens`: 색 22개, 간격 8개, 모서리 4개. 각 변수에 웹 코드 이름(`var(--color-text-ink)` 등)이 들어 있다.
- 텍스트 스타일 8개 `Type/*`. 글꼴은 **IBM Plex Sans KR** 한 가지.
- **디자인 원칙:** 색은 온도만 뜻한다. 화면은 흰색·회색·잉크로 조용하게 두고, 파랑(시원함)·주황(따뜻함)은 온도 자와 온도 관련 표시에만 쓴다. 기억에 남는 요소는 **온도 자(ThermalRuler)** 하나이고 나머지는 절제한다.

| 페이지 | 노드 | nodeId | 라우트·상태 |
| --- | --- | --- | --- |
| 00 Foundations | Design Notes v2 · 구현 규칙 | `12:95` | **반드시 먼저 읽기** |
| 00 Foundations | Button 컴포넌트 세트 | `9:8` | Primary(잉크) / Secondary(테두리) / Text |
| 00 Foundations | Notice 컴포넌트 세트 | `9:14` | Live / Demo, 화면 맨 위 전체 폭 |
| 00 Foundations | Comfort 컴포넌트 세트 | `9:43` | 체감 3단계 선택 컨트롤(None/Hot/Ok/Cold) |
| 00 Foundations | EvidenceRow 컴포넌트 | `9:44` | 판단 근거 한 줄 |
| 01 주민 화면 | 01 시작 | `11:60` | `/start` |
| 01 주민 화면 | 02 설정 · 동네 고르기 | `11:83` | `/setup` 1단계 |
| 01 주민 화면 | 03 홈 · 환기 (live) | `10:2` | `/home` VENTILATE, 근거 목록 펼침 |
| 01 주민 화면 | 04 홈 · 창문 닫기 (demo) | `10:87` | `/home` CLOSE_WINDOW + 시연 상황 선택 |
| 01 주민 화면 | 05 홈 · 한파 주의 (demo) | `10:149` | `/home` USE_HEATING, 집 안 온도 모름 |
| 01 주민 화면 | 06 홈 · 실내 정보 없음 + 자료 없음 (live) | `10:207` | `/home` CHECK_COMFORT + missing |
| 01 주민 화면 | 07 하기 어려워요 · 이유 고르기 | `11:122` | 바텀시트 |
| 01 주민 화면 | 08 내 기록 | `11:158` | `/history` |
| 02 담당자 화면 | 09 담당자 · 오늘 현황 (demo) | `12:2` | `/admin` |

각 홈 화면 안의 `ThermalRuler` 프레임이 온도 자의 기준이다(예: 03 화면 안 `10:253`).

### 2. 절대 규칙

1. **접근성 하한:** 본문 16px 이상, 버튼·터치 영역 48px 이상(아이콘 버튼 44px), 본문 대비 4.5:1 이상, 포커스 표시 항상 보임, 색만으로 상태 구분 금지.
2. **반응형·확대:** 360px 폭에서 가로 스크롤 없음. 200% 확대와 큰 글꼴에서 말줄임 금지, 2열 버튼은 세로로 쌓기. 한글은 `word-break: keep-all; overflow-wrap: anywhere;`. 숫자는 `font-variant-numeric: tabular-nums`.
3. **데이터 정직성:** missing → "자료 없음", stale → "오래된 자료". 숫자를 지어내지 않는다. 집 안 값이 없으면 온도 자에 집 안 점을 그리지 않고 "집 안 온도 모름"을 쓴다. 외기 값 묶음마다 출처·관측 시각 한 줄.
4. **필수 공지:** Notice를 모든 주민 화면 맨 위에 둔다. live/demo는 서버 응답 `mode`로만 결정하며 닫을 수 없다.
5. **금지 표현:** "안전합니다", "정확히 ○도", "최적", 건강 상태로 읽히는 "괜찮아요".
6. **사칭 금지:** 정부 상징·공식 배너, 다른 서비스 로고·전용 글꼴·고유 일러스트 사용 금지.
7. **모드:** 프론트엔드에 모드 전환 기능을 만들지 않는다. 시연 상황 선택은 `mode=demo`일 때만 렌더링한다.
8. **문구:** 모든 문구는 `apps/web/src/copy/ko.ts` 한 파일에서 관리한다. Figma 화면 문구를 그대로 옮기고 "팀 검토 대상"으로 표시한다. 해요체, 짧은 문장. 메타 정보를 가운뎃점으로 잇지 않는다. 대문자 라벨, 화살표 붙인 버튼, 한 단어만 색 바꾸는 강조를 쓰지 않는다.
9. **디자인 이탈:** Figma와 다르게 구현해야 하는 부분은 `docs/design/deviations.md`에 이유와 함께 기록한다. 기록 없이 바꾸지 않는다.
10. **AI 템플릿 느낌 금지:** 크림색 배경, 같은 모양 카드의 반복, 모든 카드에 같은 그림자, 장식용 그라데이션, 옅은 색 네모 안 아이콘 장식, 섹션마다 페이드인을 넣지 않는다. Figma에 없는 장식을 더하지 않는다.

### 3. 단계별 작업

#### 단계 1. Figma에서 기준 가져오기 — Figma MCP

1. Figma MCP의 `figma-design-to-code` 스킬을 먼저 읽는다.
2. `get_variable_defs`로 변수를 읽어 `apps/web/src/styles/tokens.css`를 만든다. CSS 변수 이름은 Figma 변수의 웹 코드 이름과 **똑같이** 쓴다.
3. 텍스트 스타일 8개를 `typography.css`로 옮긴다(크기·굵기·줄간격·자간).
4. Design Notes(`12:95`)와 컴포넌트 4개를 `get_design_context`로 읽는다.
5. 화면 9장을 하나씩 `get_design_context`와 `get_screenshot`으로 읽는다. 스크린샷은 `docs/design/figma/`에 저장해 단계 6의 비교 기준으로 쓴다.
6. `get_design_context` 결과는 참고용 코드다. 그대로 붙이지 말고 아래 구조에 맞게 다시 쓴다.

#### 단계 2. 구현

React + TypeScript + Vite. 컴포넌트 라이브러리 없이 토큰 기반으로 직접 만든다. 아이콘은 Figma와 같은 형태의 선 아이콘(24px 그리드, 2px 선, 둥근 끝, 예: Lucide)만 쓰고, 꼭 필요한 곳(뒤로, 펼치기, 검색)에만 둔다.

| 코드 컴포넌트 | Figma 기준 |
| --- | --- |
| `Button` | `9:8` |
| `NoticeBar` | `9:14` |
| `ComfortControl` | `9:43` (`role="radiogroup"`, 방향키 이동) |
| `EvidenceRow`, `EvidenceGroup` | `9:44` + 묶음 아래 출처 Caption |
| `ThermalRuler` | 03~06 화면 안 `ThermalRuler` |
| `AppHeader`, `ScenarioSelect`, `DataStatus`, `DifficultySheet`, `HistoryList`, `DongPicker`, `AdminStatStrip`, `AdminTable` | 해당 화면의 부분 |

**ThermalRuler 구현 규칙** (SVG 또는 CSS):
- 입력: `min`, `max`, `outdoor`(필수), `indoor`(없을 수 있음). 범위 밖 값은 양 끝에 붙인다.
- 트랙은 6px, 시원함→중립→따뜻함의 옅은 그라데이션. 눈금 5개는 아래쪽 Caption.
- 바깥은 속 빈 점(3px 잉크 테두리), 집 안은 채운 잉크 점. 두 점 사이 2px 선과 양끝 짧은 세로선, 그 아래 "N° 차이".
- 두 라벨(이름 + 값)은 서로 바깥쪽으로 펼쳐 겹치지 않게 한다. 바깥이 더 낮으면 바깥 라벨은 점 왼쪽으로, 집 안 라벨은 오른쪽으로.
- `indoor`가 없으면 점·선·차이를 그리지 않고 오른쪽 위에 "집 안 온도 모름".
- 스크린리더용 텍스트를 함께 둔다: "바깥 18도, 집 안 21도, 3도 차이".

**Figma에 없는 상태도 같은 디자인 언어로 만든다.**
- 설정 2~4단계(냉난방기, 난방 방식, 주택 유형): 02 화면 구조 그대로, 선택지만 바꾼다. 모든 단계에 '잘 모르겠어요'.
- 폭염 주의(demo), 실내 정보 없음(demo): 05·06 화면 구조.
- 오래된 자료: 06의 `DataStatus`를 "오래된 자료"로. 저장 중·저장 실패(다시 시도), 오프라인("지난 안내"로 흐리게, 응답 버튼 비활성), 처음 로딩(스켈레톤 대신 짧은 문구), 서버 오류.
- 근거 접힘/펼침: 03은 펼친 상태, 04~06은 접힌 행. 같은 컴포넌트로 전환.
- 담당자 비밀번호 입력 화면: 09의 톤. 좁은 화면(768px 미만)에서는 표를 줄 단위 목록으로.
- `KEEP_SETTING` 문구: "지금은 특별히 바꿀 것이 없어요".

#### 단계 3. 디자인 판단 점검 — frontend-design, UI UX Pro Max

구현을 마친 뒤 두 스킬의 기준으로 결과를 점검한다. 목적은 **Figma 방향 안에서의 완성도**다.
- 타입 스케일, 줄 길이, 정렬, 간격 리듬이 Design Notes와 맞는지.
- 템플릿처럼 보이는 요소(2절 10항)가 끼어들지 않았는지.
- UI UX Pro Max의 접근성·사용성 체크리스트로 폼, 선택 컨트롤, 시트, 표를 점검.
- 방향을 바꾸는 제안은 적용하지 않고 `review.md`에 "디자인 검토 제안"으로 남긴다.

#### 단계 4. 인터랙션 다듬기 — emil-design

- 움직임은 사용자의 행동에 답할 때만: 버튼 누름, 체감 선택 전환, 시트 열고 닫기, 근거 펼침. 페이지 로드 애니메이션과 섹션별 등장 효과는 넣지 않는다.
- 150~220ms, ease-out. 튀는 효과 금지. `prefers-reduced-motion`이면 끈다.
- 저장 완료는 문구로도 알린다("저장했어요").
- 응답 버튼("했어요 / 하기 어려워요 / 나중에")은 권고가 있을 때(`recommendation.outcome === "advice"`)만 보여 준다. 보류·체감 확인·상태 유지에서는 숨긴다(QA X1-6).
- 시트는 포커스를 가두고 닫으면 연 버튼으로 돌려준다. ESC로 닫힌다.

#### 단계 5. 품질 점검·다듬기 — impeccable, taste

1. impeccable로 간격, 정렬, 위계, 대비, 빈 화면·오류 화면, 반응형을 점검하고 고친다. Figma와 달라지면 `deviations.md`에 기록.
2. taste로 마지막 템플릿 느낌 점검. **미세 조정만** 하고, 색·글꼴·레이아웃 방향을 바꾸는 제안은 `review.md`에 남긴다.

#### 단계 6. 화면 검증 — Playwright

`docs/design/screens/`에 결과를 저장한다.
1. **3분 시연 흐름:** 가구 등록 → 홈 → 시연 상황 전환(환기 → 비·미세먼지 → 한파 주의) → '하기 어려워요' 시트 → 체감 → 담당자 현황.
2. **Figma 대조:** 9장을 390×844(담당자 1280×800)로 캡처해 Figma 스크린샷과 나란히 저장. 차이는 고치거나 `deviations.md`에 기록.
3. **화면 크기:** 360×800, 390×844, 768×1024, 1280×800. 가로 스크롤 없음.
4. **확대:** 200% 확대와 루트 글꼴 20px에서 말줄임·겹침 없음. 온도 자 라벨 겹침 없음(바깥·집 안 값이 1° 차이인 경우 포함).
5. **수치 측정:** 버튼·링크 높이 44px 이상(주 버튼 48px), 본문 계산 글꼴 16px 이상.
6. **접근성:** axe-core 위반 0건(예외는 사유 기록). 온도 자 스크린리더 텍스트 확인.
7. **키보드:** Tab과 방향키로 체감 컨트롤 조작, 시트 포커스 가둠·복귀.
8. **상태:** missing, stale, 집 안 온도 모름, 오프라인, 저장 실패, 로딩.
9. **움직임:** `prefers-reduced-motion: reduce`에서 전환 효과 꺼짐.

### 4. 완료 기준

- [ ] `tokens.css` 변수 이름이 Figma 웹 코드 이름과 일치한다.
- [ ] 화면 9장이 Figma와 대조 캡처로 확인되었고, 차이는 고쳤거나 `deviations.md`에 있다.
- [ ] ThermalRuler가 규칙대로 동작한다(집 안 없음, 범위 밖, 1° 차이 포함).
- [ ] Figma에 없는 상태가 같은 디자인 언어로 구현되었다.
- [ ] 2절 절대 규칙 10개를 모두 지킨다.
- [ ] 단계 6의 1~9 점검이 통과했다.
- [ ] `docs/design/review.md`, `deviations.md`, 캡처 묶음이 있다.

### 5. 마스터에게 보고할 내용

- 변경 파일 목록과 Figma 대조 캡처 경로.
- 단계 3·5·6 결과(위반 건수, 고친 것, 남긴 것과 이유).
- `deviations.md` 요약.
- 각 화면 상태: 구현됨 / mock으로만 확인 / 실제 API로 확인.
- 계약 변경 요청(예: 온도 자 범위 계산에 필요한 필드, 문구용 reason_code).
- 팀 검토가 필요한 문구 목록.
