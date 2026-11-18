# 온집 WP5 프론트엔드

React + TypeScript + Vite. 이 디렉터리만 WP5 소유이며 서버 계약은 수정하지 않습니다.

## 실행

Node 22.18 이상(또는 Node 24 이상)에서 실행합니다. Node 25.4.0 / npm 11.7.0으로 검증했습니다.
Windows PowerShell에서 실행 정책 때문에 npm 실행이 막히면 `npm.cmd`를 사용합니다.

```powershell
cd apps/web
npm.cmd ci --cache .npm-cache
npm.cmd run dev
```

개발 서버의 `/api` 요청은 `http://127.0.0.1:8000`으로 전달합니다. 백엔드 서버는 별도로 실행합니다.
`/start`, `/setup`, `/home`, `/home/now`(안내 상세, `?tab=guide|evidence|history`), `/history`, `/settings`(우리 집), `/admin` 경로가 있습니다.
기존 가구는 ‘우리 집’(`/settings`)의 각 줄에서 `/setup?edit=1&step=N`으로 서버 값을 불러와 PATCH로 수정합니다.
처음 시작하기는 POST로 새 가구 세션을 만듭니다. 인증은 서버의 서명 쿠키를 사용합니다.

## 백엔드 없이 화면 개발

```powershell
$env:VITE_USE_MOCK='1'
npm.cmd run dev
```

처음 시작하기 → 지역 모름으로 등록 → 오늘 안내 → 응답 → 내 기록 → 담당자 순으로 확인합니다.
모의 지역 검색은 `행궁` 또는 `지동`을 입력합니다. 모의 관리자 화면은 비어 있지 않은 임의 입력을 받습니다.
이것은 실제 인증이 아니며 비밀번호를 저장하지 않습니다.
모의 기록은 메모리에만 있으므로 페이지 전체 새로고침 시 초기화됩니다. 같은 실행 중 화면 이동에서는 유지됩니다.
시연 시나리오는 계약의 6개 항목을 제공합니다. 시나리오마다 화면 확인용 시연 값(source=demo, mode=demo)을 둡니다.
규칙 엔진을 재구현하지 않으며 실제 외기 값이나 규칙 검증으로 사용할 수 없습니다.

`import.meta.env.DEV && VITE_USE_MOCK === '1'`일 때만 모의 API를 동적 로드합니다.
운영 빌드에서는 이 플래그를 켜도 모의 모듈이 포함되지 않습니다. 실제 API 실패 시 mock으로 대체하지 않습니다.
API 키나 비밀번호를 `.env`, `VITE_*`, 소스 코드에 넣지 마세요.

## 빌드·검증

```powershell
npm.cmd run build
npm.cmd test -- --run
npm.cmd run lint
npm.cmd audit
```

`build`는 TypeScript 검사 후 `dist/`를 만듭니다. WP1이 이 경로를 FastAPI에서 서빙하며,
`/home` 등 직접 진입은 `dist/index.html`로 연결하는 SPA fallback이 필요합니다.
샌드박스의 상위 경로 접근 제한을 피하기 위해 Vite/Vitest는 `--configLoader native`를 사용합니다.
테스트는 jsdom과 모의 fetch로 실행하며 실제 네트워크를 호출하지 않습니다.

`npm run types`는 `../../docs/openapi_p0.json`을 읽어 `src/contracts.ts`를 다시 생성합니다.
생성기는 고정 OpenAPI에 사용된 객체·배열·enum·nullable·필수/선택 필드를 변환하며 별도 의존성이 없습니다.

## 구조 (Figma v3 `1jrbYkrOg4Z1P3DMhCrum2`, 페이지 "03 v3 주민 화면")

- `src/styles/tokens.css`: Figma 변수 `Onjip Theme v3` → `--v3-*`. `typography.css`: v3 텍스트 스타일 8개(+담당자용 label·stat). `layout.css`: 토큰에 없는 치수·움직임. `app.css`: 화면·컴포넌트 스타일.
- 글꼴 Noto Sans KR 400·500·700은 `@fontsource/noto-sans-kr`로 번들에 포함한다(`main.tsx`, 외부 글꼴 CDN 없음).
- `src/assets/logo.svg`: 파비콘·시작 화면·담당자 화면 공통 로고(CSS mask로 글자색을 칠함).
- `src/copy/ko.ts`: 모든 화면 문구(팀 검토 대상, 새 문구는 `[v3 새 문구]`).
- `src/components/`: `basics.tsx`(Button·IconButton·ModePill·ChoiceList·DataStatus·StatItem·ListRow·Badge·EvidenceRow), `Icon.tsx`(Lucide 경로), `Chip.tsx`, `ComfortControl.tsx`, `SceneCard.tsx`(직접 그린 그림 카드 + FrostPanel), `CompareBar.tsx`(온도 비교), `BottomNav.tsx`, `AppHeader.tsx`(상세 더보기 메뉴), `DifficultySheet.tsx`(Sheet·하기 어려워요·새로 등록), `ScenarioSelect.tsx`, `DongPicker.tsx`, `HistoryList.tsx`, `HomeBits.tsx`, `Admin.tsx`.
- `src/pages/`: Start, Setup(4단계), Home(03 홈 + 03·04 공통 상태), HomeDetail(04 상세), History, Settings, Admin. `src/home-model.ts`: 홈 응답 → 문구·근거 행·카드(순수 함수).
- Figma와의 차이: `docs/design/deviations.md`. QA 항목 위치: `docs/design/qa-mapping.md`. 진행: `docs/design/progress.md`.

## 화면 검증 (Playwright, 프로젝트 의존성 아님)

`e2e/`의 스크립트는 Playwright와 `@axe-core/playwright`를 프로젝트 밖 폴더에서 읽는다. API는 `e2e/fixtures.mjs` 값으로 가로챈다(실제 날씨 아님).

```powershell
# 한 번: 아무 폴더에 설치
npm.cmd install --prefix C:\tmp\pw playwright @axe-core/playwright
$env:PW_DIR='C:\tmp\pw'; $env:CHROME_PATH='<chromium 실행 파일, 선택>'
npx.cmd vite --configLoader native --port 5174
node e2e/v3-compare.mjs   # Figma v3 7장 대조 → docs/design/screens/v3/figma-compare/
node e2e/v3-verify.mjs    # 상태·화면 크기·확대·대비·axe·키보드·움직임·문구 → docs/design/screens/v3/states/, verify-report.json
```

v2 때의 `figma-compare.mjs`·`verify.mjs`는 v2 화면(접힘 근거, 동네 메뉴)을 찾으므로 지웠다. v2 결과 캡처는 `docs/design/screens/`에 남아 있다.

## 표시·저장 규칙

- 서버 mode만 표시하며 demo 및 `demo_scenarios_enabled`일 때만 시나리오 API를 호출합니다.
- 결측은 ‘자료 없음’, stale은 값과 ‘오래된 자료’, suspect는 ‘확인 필요’로 표시합니다.
- PTY는 기상청 가이드 `단기예보조회서비스_API활용가이드_261019.txt`의 코드표를 따릅니다.
- 시각은 Asia/Seoul, 외기 단위·출처·관측/수집 시각은 서버 값을 유지합니다.
- 실내 정보가 null이면 값은 표시하지 않고 선택 입력만 제공합니다.
- notices는 서버 문구 그대로 표시합니다. live 필수 공지가 누락되면 특보 미연결·개발용 규칙 안내를 보완합니다.
- 응답 키는 `추천ID:action:응답` 또는 `추천ID:comfort:체감`입니다. 실패 시 동일 본문을 보관해 재전송합니다.
- 저장 중 모든 응답 버튼을 막고, 실패한 요청은 재시도하여 확정한 뒤 다른 응답을 받습니다.
- 새로고침한 홈은 `my_responses`로 선택 상태를 복원합니다. 영속 저장·중복 방지는 서버 책임입니다.

## 남은 연동 확인

- 실제 가구 쿠키, DB 영속성, 관리자 집계, 서버 demo 시나리오와 SPA 서빙: WP1/WP4 통합 확인 필요.
- 기상청·에어코리아 live: 실제 키가 없어 외부 대기. 프론트엔드는 외부 API를 직접 호출하지 않습니다.
- 실제 외부 API 필드 추정 없음. PTY 코드표는 문서로 확인했으며 실제 응답 확인은 공급자 WP에서 수행합니다.
- 계약 변경 요청 없음. 모바일 실기기·스크린리더 사용자 검증은 별도 확인이 필요합니다.

## 백엔드 없이 화면만 보기

`npm run dev`는 `/api`를 `127.0.0.1:8000`(FastAPI)으로 넘깁니다. 백엔드를 켜지 않으면 화면에 "안내를 불러오지 못했어요"가 나옵니다.
백엔드 없이 화면만 볼 때는 모의 API로 실행하세요.

```bash
npm run dev:mock
```
