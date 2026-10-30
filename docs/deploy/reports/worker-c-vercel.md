# worker-c-vercel 작업 보고서

## 바꾼 것

- 루트 `vercel.json`, `api/index.py`를 추가했다. Python 진입점은 경로 추가와 기존 create_app 호출만 수행한다. 앱에는 플랫폼 환경변수 분기가 없다.
- 정적 파일을 공개 CDN 폴더에 내보내지 않는다. buildCommand가 npm ci/build 후 빈 outputDirectory를 만들고, apps/web/dist를 Python 함수에 includeFiles로 포함한다. 모든 요청은 /api/index로 rewrite되어 FastAPI의 팀 접근 확인을 거친다. region은 icn1이며 tests/docs/raw 엑셀/node_modules/로컬 DB/.env/안내문 등은 함수에서 제외한다.
- SERVE_STATIC 기본 true로 기존 로컬 동작을 유지했다. false면 SPA만 404이고 API는 계속 동작한다. SPA 경로는 index.html로, /api/* 미등록 경로는 JSON 404로 간다.
- LIVE_ACCESS_PASSWORD 설정 여부만으로 화면·API·JS·폰트·문서 접근을 제한한다. 화면은 서버 최소 HTML 비밀번호 폼, API는 401 JSON이다. /robots.txt와 /access만 예외이며 기존 헬스체크 경로는 없다.
- POST /access는 상수 시간 비밀번호 비교, SESSION_SECRET 서명, 목적/모드 분리, 만료, HttpOnly/SameSite=Lax/설정된 Secure 쿠키를 사용한다. 비밀번호 교체도 기존 접근 쿠키를 무효화한다. 외부 Origin과 과대 폼을 거부한다. 폼 파서는 표준 라이브러리여서 새 의존성이 없다.
- 기존 LoginLimiter와 login_failures를 재사용하고 access-device/access-ip라는 별도 HMAC 목적을 쓴다. 팀 비밀번호 실패는 참여 코드 실패 카운터와 분리되고 재시작 뒤에도 잠금이 유지된다.
- 모든 응답에 noindex/nofollow, nosniff, Referrer-Policy, X-Frame-Options, CSP, no-store를 설정했다. React의 기존 동적 인라인 스타일 때문에 style-src에만 unsafe-inline을 허용하고 script/font/connect는 self로 제한했다. 서버 오류 응답에도 헤더를 적용한다.
- APP_ENV는 development/production이며 production의 쿠키 기본값은 Secure=true다. COOKIE_SECURE로 명시적 재정의할 수 있다. 기존 reset_dev_db.py의 production 거부를 확인했다.
- SESSION_SECRET/담당자·팀 비밀번호와 DATABASE_URL 및 PostgreSQL 사용자/비밀번호/호스트/DB 이름을 로그에서 가린다. postgres, postgresql, postgresql+psycopg URL을 모두 검증했다.
- 일반 서버 Procfile, 배포 환경변수, 재배포/마이그레이션/롤백, Railway 이전 문서를 추가했다. A/B 최종 코드와 보고서를 대조해 DB/provider 새 환경변수를 반영했다. AUTO_MIGRATE는 A 결정에 따라 제공하지 않는다.

## 정적 제공 방식의 근거

[Vercel 공식 Python runtime 문서](https://vercel.com/docs/functions/runtimes/python)는 빌드 시 접근 가능한 프로젝트 파일을 Python 함수에 포함하며 excludeFiles로 제외하도록 설명한다.
[공식 함수 번들 크기 안내](https://vercel.com/kb/guide/troubleshooting-function-250mb-limit)는 includeFiles/excludeFiles 설정을 설명한다.
이를 근거로 빌드된 dist를 함수에 넣고 빈 CDN 출력 폴더만 지정하는 선호안을 선택했다. Python ASGI app 진입점도 공식 runtime 규칙에 맞는다.
원격 로그인/link/pull/deploy/env 명령은 실행하지 않았다. npx vercel build 대신 허용된 공식 문서 확인 경로를 사용했다.
따라서 원격 프로젝트의 실제 번들 크기·생성 파일 포함 여부는 첫 배포에서 확인해야 한다. 공개 셸 대안은 선택하지 않았다.

## 파일 목록 (C 담당 변경만)

- vercel.json (신규)
- api/index.py (신규)
- Procfile (신규)
- services/api/app/main.py: 접근 미들웨어 설치·정적 스위치·로그 가림·500 헤더
- services/api/app/settings.py: APP_ENV, SERVE_STATIC, LIVE_ACCESS_PASSWORD, ACCESS_SESSION_TTL_S, cookie_secure 기본값
- services/api/app/routers/access.py (신규)
- apps/web/index.html: robots meta
- apps/web/public/robots.txt (신규)
- tests/integration/test_deploy_access.py (신규)
- docs/deploy/env.md (신규)
- docs/deploy/railway-later.md (신규)
- README.md: 배포 절만
- docs/deploy/reports/worker-c-vercel.md (이 보고서)

## 테스트 결과

- 전체 `uv run pytest -q -p no:cacheprovider`: **314 passed, 0 failed**, 203.72초. 동시 작업 도중 최초 실행의 실패는 A/B 변경 및 C SimpleNamespace 호환 수정 후 해소됐다.
- 마지막 C 접근 제한 테스트: **13 passed, 0 failed**, 10.31초. 전체 실행 이후 추가한 postgres 별칭 2종 및 live Secure 쿠키 검증을 포함한다.
- C+기존 로그 회귀 중간 실행: **16 passed, 0 failed**.
- api/index.py 직접 import: APP_MODE 누락/잘못된 값은 각각 SettingsError, demo는 정상 app 생성 확인.
- `npx.cmd vitest run`: **4 files / 88 tests passed**.
- `npm.cmd run lint`: **통과**. `npm.cmd run build`: **통과**.
- 수정 Python 파일 ruff check 통과, ruff format 적용. 공유 main/settings는 다른 작업자의 변경을 보존했다.
- SERVE_STATIC=true, 키 없는 demo, 임시 DB, 단일 Uvicorn에서 /start, /home, /api/v1/meta 모두 **200**, 세 응답 noindex 헤더 확인.
- Orca 내장 브라우저에서 /start 렌더, demo 가구 생성 **201**, /home 실제 추천·시연 표시 렌더 확인. 콘솔 메시지 **0**, CSP 오류 **0**. 테스트 후 임시 서버를 종료한다.
- 새 테스트는 화면/자산 차단, API 401, 오답/정답, 변조/만료/비밀번호 변경, 재시작 후 잠금, robots/보안 헤더, 접근 제한 미설정, 키 없는 demo, SERVE_STATIC false, production Secure 기본값, live Secure 쿠키, 외부 Origin/과대 폼, DB 정보 로그 가림을 포함한다.
- 외부 공급자 호출은 하지 않았다. 실제 .env는 열지 않았다. 테스트 비밀값은 런타임 무작위 생성만 사용했다.
- 기존 Starlette httpx deprecation 경고 1건은 남아 있다. Windows pytest cache 쓰기 경고를 피하려고 cacheprovider만 비활성화했다.

## DECISIONS 초안

1. **단일 정적 제공 경로:** 모든 플랫폼에서 FastAPI가 React dist를 제공한다. Vercel CDN 출력은 비워 팀 접근 확인을 우회하는 공개 자산 경로를 만들지 않는다. Vercel 전용 파일 2개를 삭제해도 일반 서버는 그대로 동작한다.
2. **팀 접근 계층:** LIVE_ACCESS_PASSWORD 유무로만 켜고, 가구 참여 코드·담당자 인증과 별개로 앞단에서 검증한다. 8시간 기본 서명 쿠키, 비밀번호 교체 시 무효화, 기존 DB 잠금 정책을 적용한다.
3. **정적/CSP 정책:** SERVE_STATIC 기본 true는 로컬 호환을 유지한다. 검색 차단은 헤더·robots·meta 3곳에 둔다. React 동적 style 호환을 위해 style-src만 unsafe-inline이며 inline script는 허용하지 않는다.
4. **프록시/IP:** 일반 서버에서 Uvicorn proxy header 자동 해석을 끄고 FORWARDED_HOPS의 오른쪽 기준 해석으로 통일한다. 실제 프록시 체인을 배포자가 확인한다.

## 계약 변경 요청

없음. domain/*, providers/base.py, rules/config.py, docs/openapi_p0.json은 수정하지 않았다.
접근 라우트는 내부 배포 게이트이며 include_in_schema=False이므로 OpenAPI/프론트 타입 재생성은 필요하지 않다.

## 남은 문제 / TODO

- 코디네이터가 실제 Vercel 프로젝트 설정·로그인·환경변수 등록·배포를 수행해야 한다. 첫 배포에서 빈 CDN 출력과 함수 dist 포함, icn1, 함수 크기/런타임 의존성, live 비로그인 자산 접근 차단을 확인한다.
- 두 프로젝트의 DB/SESSION_SECRET을 분리하고 사전 마이그레이션을 실행한다. live의 LIVE_ACCESS_PASSWORD 누락은 앱에서 자동 추측하지 않으므로 배포 체크가 필요하다.
- DB 잠금은 기존 D-019처럼 동시 오답 경쟁 시 일부 추가 시도가 가능하며 여러 IP의 분산 시도를 막지 않는다.
- 실제 도메인 HTTPS 및 Secure 쿠키·FORWARDED_HOPS 값은 배포 후 검증한다. noindex는 접근 통제의 대체가 아니다.
