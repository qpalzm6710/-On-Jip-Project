# 운영 절차

README에서 옮긴 운영·점검 절차입니다. 비밀값(API 키, 비밀번호, DB 주소, `SESSION_SECRET`)은
서버 환경변수로만 전달하고 문서·명령 이력·채팅에 붙여 넣지 않습니다. 변수 목록은 [env.md](env.md)를 보세요.

## 로컬에서 demo와 live를 동시에 띄우기

모드는 서버 설정으로만 정합니다. 셸 환경변수가 `.env`보다 우선합니다. DB 파일을 나누면 기록과 담당자 집계가
파일 단위로도 섞이지 않습니다.

```bash
APP_MODE=live DATABASE_URL=sqlite:///./onjip_live.db uv run python scripts/migrate.py
APP_MODE=live DATABASE_URL=sqlite:///./onjip_live.db uv run uvicorn --app-dir services/api --factory app.main:create_app --port 8000
APP_MODE=demo DATABASE_URL=sqlite:///./onjip_demo.db uv run python scripts/migrate.py
APP_MODE=demo DATABASE_URL=sqlite:///./onjip_demo.db uv run uvicorn --app-dir services/api --factory app.main:create_app --port 8001
```

PowerShell은 `$env:APP_MODE="live"; $env:DATABASE_URL="sqlite:///./onjip_live.db"; uv run ...` 형식입니다.

시험 가구 정리(개발 전용, 서버를 멈춘 뒤. 실행 전 확인 질문을 하며 `APP_ENV=development`에서만 동작):

```bash
APP_ENV=development uv run python scripts/reset_dev_db.py --db sqlite:///./onjip_live.db --mode live
```

측정소 매핑 캐시는 `--include-mappings`를 줄 때만 지웁니다.

## DB와 마이그레이션

- 앱은 시작할 때 마이그레이션하지 않습니다. 배포 전에 대상 환경에서 `uv run python scripts/migrate.py`를 실행합니다.
  스키마가 최신이 아니면 DB를 쓰는 요청은 503 `DB 마이그레이션이 필요합니다.`를 받습니다.
- `postgres://`, `postgresql://` 주소는 psycopg 3 드라이버로 정규화합니다. Neon은 `-pooler` 호스트와
  `sslmode=require`를 유지합니다. 마이그레이션은 pooler가 아닌 직접 연결 주소로 실행하는 것을 권장합니다.
- 기본 풀 1 + 추가 1(`DB_POOL_SIZE`, `DB_MAX_OVERFLOW`), 타임아웃 5초(`DB_POOL_TIMEOUT_S`, `DB_CONNECT_TIMEOUT_S`).
  PgBouncer transaction 모드와 맞추기 위해 prepared statement를 끕니다.
- PostgreSQL 테스트: 전용 테스트 DB를 `TEST_DATABASE_URL`로 주고 `uv run pytest -q`. 테스트마다 무작위 스키마를 만들고
  끝나면 그 스키마만 지웁니다(CREATE SCHEMA 권한 필요). 운영 DB를 테스트 대상으로 쓰지 마세요.

## 참여 코드 (live)

- 담당자 화면 `/admin` → "참여 코드" → **새 참여 코드 발급**. 6자리 코드는 발급할 때 한 번만 보입니다.
- 주민이 첫 화면에 코드를 넣고 설정 4단계를 마치면 코드가 그 가구에 묶입니다. 같은 코드를 다른 기기에 넣으면 같은 가구로 이어집니다.
- 잃어버리면 같은 줄의 **다시 발급**: 이전 코드는 바로 막히고, 그 가구에 로그인해 있던 기기는 모두 로그아웃됩니다. 기록은 유지됩니다.
- 잘못된 코드: 기기별 5번(`LOGIN_MAX_FAILURES`) 틀리면 `LOGIN_LOCK_S` 동안 막힙니다. 같은 IP 전체는 30번(`LOGIN_IP_MAX_FAILURES`).
  프록시 뒤에서는 `FORWARDED_HOPS`(프록시 단계 수, Vercel은 1)를 맞춰야 실제 IP로 셉니다.

안내문 한꺼번에 인쇄(서버와 같은 `APP_MODE`·`DATABASE_URL`·`SESSION_SECRET` 환경에서, 먼저 `scripts/migrate.py`):

```bash
APP_MODE=live uv run python scripts/issue_codes.py --count 20 --url https://배포-주소
```

`notices/onjip-codes-live-*.html`(git 제외)이 생기고 A4 한 장에 4명분이 들어갑니다. 코드는 이 파일에만 있으니
인쇄한 뒤 파일을 지우세요.

## 연동 점검

```bash
uv run python scripts/live_smoke.py --dong 4111156000          # 기상청·에어코리아 1회 호출 + 캐시 재사용 확인
uv run python scripts/map_stations.py --sample 20 --seed 20261026   # 행정동 → 에어코리아 측정소 매핑
uv run python scripts/smoke_deploy.py https://배포-주소           # 배포된 사이트 점검
```

`smoke_deploy.py`는 `SMOKE_ACCESS_PASSWORD`, `SMOKE_ADMIN_PASSWORD`, `SMOKE_LIVE_CODE`를 환경변수로 받고 값을 출력하지 않습니다.
live에서 `SMOKE_LIVE_CODE` 없이 돌리면 코드를 새로 발급해 시험 가구를 하나 만듭니다. 한글이 깨지면 `PYTHONIOENCODING=utf-8`.

## Vercel 배포

구조는 [DECISIONS.md](../DECISIONS.md) D-020~D-022에 있습니다. 요약:

- 프로젝트 2개(`onjip-demo`, `onjip-live`), 리전 `icn1`, Root Directory는 저장소 루트.
- `vercel.json`이 React를 빌드해 함수에 포함하고 모든 경로를 FastAPI(`api/index.py`)로 보냅니다.
  CDN 출력 폴더는 비워 두므로 live의 화면 파일도 팀 접근 확인을 거칩니다.
- `.vercelignore`가 `.env`, `.vercel/`, DB 파일, 테스트·문서를 업로드에서 뺍니다. **이 파일이 없으면 CLI가 `.env`를 올립니다.**
- 플랫폼 전용 기능(KV, Blob, Cron 등)은 쓰지 않습니다. 일반 서버는 `Procfile`로 실행합니다([Railway 이전](railway-later.md)).

재배포 순서:

1. `uv run pytest -q`, `uv run ruff check services tests scripts api`, `apps/web`에서 `npm test -- --run && npm run lint && npm run build`.
2. 대상 DB를 백업하고 그 프로젝트의 DB 주소로 `uv run python scripts/migrate.py`.
3. `npx vercel deploy --prod` (프로젝트가 연결된 폴더에서). 로컬에 권한이 깨진 캐시 폴더(예: `.pytest_cache`)가 있으면
   CLI가 EPERM으로 멈춥니다. 그 폴더를 지우거나, `.vercelignore`를 지키는 깨끗한 복사본 폴더에 `.vercel/project.json`만
   복사해 거기서 배포합니다. 복사본의 `.vercel/`에 다른 파일(환경변수 파일 등)이 없는지 확인하세요.
4. `scripts/smoke_deploy.py`로 점검합니다. live는 접근 쿠키 없이 화면은 비밀번호 폼, API는 401이어야 합니다.

롤백은 Vercel에서 이전 정상 배포를 다시 승격하는 것을 우선합니다. 현재 DB 스키마와 이전 코드가 호환되는지 확인하고,
DB downgrade는 데이터 손실 검토와 백업 복원 시험 뒤에만 별도로 결정합니다. 마이그레이션이 실패하면 새 배포를 진행하지 않습니다.
