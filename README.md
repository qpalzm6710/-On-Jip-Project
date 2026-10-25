# 온집(On-Jip) P0

가구 등록 → 현재 안내 → 실행 응답 → 체감 응답 → 기록 → 담당자 요약을 DB까지 연결한 P0 시연 MVP입니다.
외기 정보는 기상청 초단기실황·에어코리아 실시간 측정값을 서버에서만 조회합니다.
기준 문서: `docs/On-Jip_전체프로젝트_설계서_v1.3.md` 19절. 현재 상태는 `docs/STATUS.md`, 결정 기록은 `docs/DECISIONS.md`.

> 규칙 v0(`config/rules_v0.yaml`)은 **개발용 임시 규칙**이며 검토된 건강 보호 정책이 아닙니다.
> 폭염·한파 특보는 연결되어 있지 않습니다.

## 준비물

- Python 3.12, [uv](https://docs.astral.sh/uv/)
- Node.js 20 이상, npm

## 설치

```bash
uv sync                      # 백엔드 의존성 (uv.lock 고정)
cd apps/web && npm ci && npm run build && cd ../..   # 프론트엔드 빌드 → apps/web/dist
```

Windows PowerShell에서 `npm` 실행 정책 오류가 나면 `npm.cmd`를 쓰세요.

## 환경변수

`.env.example`을 `.env`로 복사해 값을 채웁니다. `.env`는 git에 올라가지 않습니다. 키는 서버에서만 읽고 브라우저로 보내지 않습니다.

| 변수 | 필수 | 설명 |
| --- | --- | --- |
| `APP_MODE` | 예 | `demo` 또는 `live`. 비었거나 다른 값이면 서버가 시작되지 않습니다. |
| `SESSION_SECRET` | 예 | 가구·담당자 쿠키 서명용 임의의 긴 문자열 |
| `ADMIN_DEMO_PASSWORD` | 담당자 화면 사용 시 | 담당자 요약 비밀번호 (없으면 로그인 불가) |
| `KMA_SERVICE_KEY` | live | 공공데이터포털 기상청 단기예보 조회서비스 **일반 인증키(Decoding)** |
| `AIRKOREA_SERVICE_KEY` | live | 에어코리아 대기오염정보 + 측정소정보 **Decoding** 키 (두 서비스 모두 활용신청) |
| `GGCLIMATE_API_KEY` | 선택 | 경기기후플랫폼 (P0에서는 미사용 — STATUS 참고) |
| `DATABASE_URL` | 선택 | 기본 `sqlite:///./onjip.db` |
| `COOKIE_SECURE` | 선택 | HTTPS로 배포할 때 `true` |

## 실행

```bash
uv run uvicorn --app-dir services/api --factory app.main:create_app --host 127.0.0.1 --port 8000
```

브라우저에서 http://127.0.0.1:8000/start 를 엽니다. DB 스키마는 시작할 때 Alembic으로 자동 적용됩니다.

### demo / live 전환

모드는 **서버 설정으로만** 정합니다. 화면이나 요청으로 바꿀 수 없습니다. `.env`의 `APP_MODE`를 바꾸고 재시작하거나,
두 인스턴스를 서로 다른 포트로 띄웁니다(셸 환경변수가 `.env`보다 우선).

```bash
APP_MODE=live uv run uvicorn --app-dir services/api --factory app.main:create_app --port 8000
APP_MODE=demo uv run uvicorn --app-dir services/api --factory app.main:create_app --port 8001
```

PowerShell: `$env:APP_MODE="demo"; uv run uvicorn ...`

- **demo**: 화면에 '시연 데이터'가 표시되고 시나리오 6종(환기 가능 / 비로 보류 / 미세먼지로 보류 / 폭염 주의 / 한파 주의 /
  실내 정보 없음)을 고를 수 있습니다. 시나리오 API(`/api/v1/demo/*`)는 demo에서만 존재합니다.
- **live**: 실제 기상청·에어코리아 값을 표시합니다. 특보 미연결·개발용 규칙 안내가 항상 보입니다.
  같은 DB를 써도 기록과 담당자 집계는 모드별로 분리됩니다.

### 실제 연동 점검 (키가 있을 때)

```bash
uv run python scripts/live_smoke.py --dong 4111156000
```

기상청·에어코리아를 한 번씩 호출해 값·관측 시각·측정소명·오류 유형을 출력하고, 같은 동을 다시 조회해 캐시 적중(추가 호출 0회)을
확인합니다. 키 값은 출력하지 않습니다. 한글이 깨지면 `PYTHONIOENCODING=utf-8`을 붙이세요.

## 3분 시연 (설계서 19.12)

1. live 인스턴스(:8000)에서 가구 등록(행정동 검색) → 홈에서 실제 기온·습도·강수·풍속, PM10·PM2.5, 측정소명과 관측 시각 확인.
2. demo 인스턴스(:8001)로 이동해 가구 등록 → 시나리오 선택기에서 환기 가능 → 비 / 미세먼지 → 폭염 주의 순서로 안내 변화 확인.
3. '하기 어려워요'(사유 선택)와 '더워요' 입력 → 새로고침해도 선택 유지.
4. demo 인스턴스의 `/admin`에서 비밀번호 입력 → 가구 수·응답 수·하기 어려워요 건수 확인(demo 기록만 집계).
5. 실제 연동된 것 / 개발용 임시 규칙 / 이후 주차 기능을 `docs/STATUS.md` 기준으로 설명.

## 테스트

```bash
uv run pytest            # 백엔드 단위·통합 (실제 네트워크·실제 .env 사용 안 함)
uv run ruff check services tests scripts
cd apps/web && npm test -- --run && npm run lint && npm run build
```

## 구조

```text
apps/web/                 React + TypeScript + Vite 화면 (/start /setup /home /history /admin)
services/api/app/         FastAPI: settings, db, domain(계약), providers(kma·airkorea·fixtures·cache),
                          context(스냅샷), rules(규칙 v0), routers
migrations/               Alembic
config/rules_v0.yaml      개발용 규칙 기준값
data/reference/           기상청 격자 엑셀(원본), gyeonggi_dong_grid.csv(경기도 읍면동 602개)
data/fixtures/            키 없이 시험할 응답 예시(키 값 없음)
docs/                     설계서, DECISIONS, STATUS, openapi_p0.json
scripts/                  build_dong_grid.py, export_openapi.py, live_smoke.py
```

내부 API 계약은 `docs/openapi_p0.json`입니다(`uv run python scripts/export_openapi.py`로 재생성).
