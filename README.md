# 온집 (On-Jip)

**고령층과 에너지 취약 가구를 위한 기후 적응형 환기·냉난방 안내 서비스 — P0 시연 MVP**

온집은 실시간 기상·대기질 자료와 거주자의 체감 응답을 결합해 "지금 창문을 열어도 되는지, 냉난방을 켤 때인지"를
쉬운 말로 안내합니다. P0는 가구 등록부터 안내, 실행·체감 응답, 기록, 담당자 요약까지를 실제 DB와 실제 공공 API로 연결한
시연용 MVP입니다.

> **주의.** 안내 규칙 v0(`config/rules_v0.yaml`)은 **개발용 임시 규칙**이며 검토된 건강 보호 기준이 아닙니다.
> 폭염·한파 특보는 아직 연결되어 있지 않습니다. 정식 로그인·동의 관리(P3) 전에는 실제 주민에게 공개하지 않습니다.

## 주요 기능

- **가구 등록**: 행정동 검색(경기도 읍면동 602곳), 냉난방 기기와 주거 정보 4단계 입력
- **지금 안내**: 환기 / 창문 닫기 / 냉방 / 난방 / 설정 유지 / 체감 확인 / 자료 부족 보류
- **근거 표시**: 기온·습도·강수·풍속(기상청), PM10·PM2.5(에어코리아), 측정소와 관측 시각, 오래된 자료(stale)와 자료 없음(missing) 구분
- **응답 기록**: "했어요 / 하기 어려워요(사유)"와 "더워요 / 추워요 / 괜찮아요" 체감 응답, 중복 클릭 방지
- **내 기록 / 담당자 요약**: 가구별 기록, 담당자용 오늘 집계와 참여 코드 발급
- **두 가지 모드**: `demo`(시연 시나리오 6종, 외부 키 불필요) / `live`(실제 공공 API, 참여 코드 필요)

## 상태

| 항목 | 상태 |
| --- | --- |
| 기상청 초단기실황 | 실제 연동됨 |
| 에어코리아 대기오염·측정소 | 실제 연동됨 (행정동 → 근접 측정소 매핑) |
| 경기기후플랫폼 | 사용법 확인 완료, 연동 전 ([확인 내용](docs/vendor/경기기후플랫폼_OpenAPI_확인내용.txt)) |
| 폭염·한파 특보 | 미연결 |
| 배포 | Vercel `onjip-demo`(공개 시연) / `onjip-live`(팀 접근 비밀번호 + 참여 코드) |

자세한 체크리스트는 [docs/STATUS.md](docs/STATUS.md), 설계 판단은 [docs/DECISIONS.md](docs/DECISIONS.md)에 있습니다.

## 기술 구성

```text
apps/web/            React + TypeScript + Vite 화면 (/start /setup /home /history /settings /admin)
services/api/app/    FastAPI 백엔드
  domain/            API·환경값·추천 계약(Pydantic)
  providers/         기상청·에어코리아·경기기후 어댑터, DB 공유 캐시와 일일 호출 한도
  rules/             규칙 v0 엔진 (기준값은 config/rules_v0.yaml에만 있음)
  routers/           가구·홈·기록·담당자·참여 코드·접근 제한·demo 시나리오
migrations/          Alembic 마이그레이션 (SQLite / PostgreSQL)
config/              rules_v0.yaml
data/reference/      기상청 격자 자료, 경기도 행정동 격자·좌표 CSV
data/fixtures/       키 없이 시험할 응답 예시 (키 값 없음)
api/index.py         Vercel 진입점 (FastAPI 앱을 가져오기만 함)
scripts/             마이그레이션, 참여 코드 인쇄, 연동·배포 점검 도구
docs/                설계서, 결정 기록, 상태, API 계약, 디자인·QA 기록, 공공 API 기술문서
```

모든 환경값은 `value, unit, source, observed_at, fetched_at, quality, mode`를 가지고, 추천은 생성 당시의
환경 스냅샷 ID를 참조합니다. 내부 시각은 UTC, 화면 표시는 Asia/Seoul입니다.

## 빠른 시작

준비물: Python 3.12와 [uv](https://docs.astral.sh/uv/), Node.js 22 이상.

```bash
uv sync
cd apps/web && npm ci && npm run build && cd ../..
cp .env.example .env        # 값 채우기 (아래 표)
uv run python scripts/migrate.py
uv run uvicorn --app-dir services/api --factory app.main:create_app --host 127.0.0.1 --port 8000
```

브라우저에서 http://127.0.0.1:8000/start 를 엽니다. Windows PowerShell에서 `npm` 실행 정책 오류가 나면 `npm.cmd`를 쓰세요.
키 없이 보려면 `.env`에 `APP_MODE=demo`를 두고 "코드 없이 시연 보기"로 시작합니다.

### 환경변수

`.env`는 git에 올라가지 않습니다. 키는 서버에서만 읽고 브라우저·응답·로그로 내보내지 않습니다.
배포용 전체 목록은 [docs/deploy/env.md](docs/deploy/env.md)에 있습니다.

| 변수 | 필수 | 설명 |
| --- | --- | --- |
| `APP_MODE` | 예 | `demo` 또는 `live`. 없거나 잘못되면 서버가 시작되지 않고, 요청으로 바꿀 수 없습니다. |
| `SESSION_SECRET` | 예 | 쿠키 서명용 임의의 긴 문자열 |
| `ADMIN_DEMO_PASSWORD` | 담당자 화면 | 담당자 로그인 비밀번호 |
| `KMA_SERVICE_KEY` | live | 공공데이터포털 기상청 단기예보 조회서비스 일반 인증키(Decoding) |
| `AIRKOREA_SERVICE_KEY` | live | 에어코리아 대기오염정보 + 측정소정보 인증키(Decoding) |
| `GGCLIMATE_API_KEY` | 선택 | 경기기후플랫폼 Open API 키 (아직 미사용) |
| `DATABASE_URL` | 선택 | 기본 `sqlite:///./onjip.db`. PostgreSQL 주소도 받습니다. |
| `LIVE_ACCESS_PASSWORD` | 배포한 live | 팀 접근 비밀번호 화면 |

## 테스트

외부 네트워크는 호출하지 않습니다(respx 모킹). 실제 `.env`도 쓰지 않습니다.

```bash
uv run pytest
uv run ruff check services tests scripts api
cd apps/web && npm test -- --run && npm run lint && npm run build
```

내부 API 계약은 [docs/openapi_p0.json](docs/openapi_p0.json)입니다(`uv run python scripts/export_openapi.py`로 재생성).

## 배포와 운영

Vercel에 demo·live 두 프로젝트로 배포합니다. 코드는 한 벌이고 Vercel 전용 파일은 `vercel.json`, `api/index.py`,
`.vercelignore`뿐이라 `Procfile`로 일반 서버에서도 실행됩니다.
재배포·마이그레이션·롤백, 참여 코드 발급과 안내문 인쇄, 연동 점검은 [docs/deploy/operations.md](docs/deploy/operations.md)를 보세요.

## 문서

| 문서 | 내용 |
| --- | --- |
| [설계서 v1.3](docs/On-Jip_전체프로젝트_설계서_v1.3.md) | 전체 프로젝트 설계 (P0 범위는 19절) |
| [STATUS](docs/STATUS.md) | P0 완료 체크리스트와 근거 |
| [DECISIONS](docs/DECISIONS.md) | 구현 중 내린 결정 D-001~ |
| [docs/deploy/](docs/deploy) | 배포 환경변수, 운영 절차, Railway 이전 |
| [docs/design/](docs/design) | Figma 기준 화면, 구현 비교, 화면 캡처 |
| [docs/qa/](docs/qa) | QA 결과와 재점검 목록 |
| [docs/vendor/](docs/vendor) | 기상청·에어코리아 기술문서, 경기기후플랫폼 확인 내용 |
| [AGENTS.md](AGENTS.md) | 개발 에이전트 공통 규칙 (보안·데이터 품질 원칙) |
