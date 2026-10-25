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
`/start`, `/setup`, `/home`, `/history`, `/admin` 경로가 있습니다.
기존 가구는 메뉴의 ‘우리 집 정보’(`/setup?edit=1`)에서 서버 값을 불러와 PATCH로 수정합니다.
처음 시작하기는 POST로 새 가구 세션을 만듭니다. 인증은 서버의 서명 쿠키를 사용합니다.

## 백엔드 없이 화면 개발

```powershell
$env:VITE_USE_MOCK='1'
npm.cmd run dev
```

처음 시작하기 → 지역 모름으로 등록 → 오늘 안내 → 응답 → 내 기록 → 담당자 순으로 확인합니다.
모의 지역 검색은 `모의`를 입력합니다. 모의 관리자 화면은 비어 있지 않은 임의 입력을 받습니다.
이것은 실제 인증이 아니며 비밀번호를 저장하지 않습니다.
모의 기록은 메모리에만 있으므로 페이지 전체 새로고침 시 초기화됩니다. 같은 실행 중 화면 이동에서는 유지됩니다.
시연 시나리오는 계약의 6개 항목을 제공합니다. 모의 안내는 UI 확인용 고정 문구이며 규칙 엔진을 재구현하지 않습니다.
실제 외기 값이나 규칙 검증으로 사용할 수 없습니다. 기본 외기 값은 전부 결측입니다.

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
