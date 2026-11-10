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

### 마이그레이션 0006~0010 적용 절차 (2026-11-10 묶음 배포)

D-029~D-036을 한 번에 배포할 때의 순서다. 지금 배포된 코드의 스키마는 `0005`이고 새 코드는 `0010`이다.

**먼저 알아 둘 것 — 잠깐의 503은 피할 수 없다.** 서버는 "DB의 스키마 버전 = 코드의 스키마 버전"일 때만
DB 요청을 받는다. 그래서 마이그레이션을 먼저 돌리면 *옛 코드*가, 코드를 먼저 올리면 *새 코드*가
둘이 맞춰질 때까지 503 `DB 마이그레이션이 필요합니다.`를 낸다. 마이그레이션 직후 바로 병합·배포해서
이 구간을 몇 분으로 줄인다. PR을 여러 번에 나눠 병합하면 그때마다 버전이 어긋나므로 **한 번에 병합한다.**

1. **코드 받기.** 마이그레이션 파일은 브랜치에만 있다. `main`에서 실행하면 0005까지만 있어 아무 일도 안 한다.

   ```bash
   git fetch origin
   git checkout feature/demo-scenes
   git pull
   uv sync
   ls migrations/versions | grep -c "^00"   # 10 이 나와야 한다 (0001~0010)
   ```

2. **DB 주소 준비.** live와 demo는 서로 다른 Neon DB다. 각 Neon 프로젝트의 Connection Details에서
   **Connection pooling을 끈**(호스트에 `-pooler`가 없는) 주소를 복사한다. `sslmode=require`는 그대로 둔다.
   Vercel 환경변수의 `DATABASE_URL`은 보통 pooler 주소이므로 호스트의 `-pooler`만 지운 것과 같다.

3. **백업.** Neon 콘솔 → Branches → Create branch 로 지금 시점의 가지를 하나 만든다(live, demo 각각).
   되돌려야 할 때 이 가지로 복구한다.

4. **실행 — live.** 주소를 명령 이력에 남기지 않도록 변수로 받는다. `ONJIP_ENV_FILE=""`은 로컬 `.env`가
   끼어들지 못하게 한다(없으면 `.env`의 다른 DB에 실행될 수 있다).

   ```bash
   read -rs DB_URL          # 붙여 넣고 Enter (화면에 보이지 않는다)
   [[ "$DB_URL" == postgres* ]] && echo "주소 확인됨" || echo "주소가 비었거나 형식이 다름 — 멈출 것"
   ONJIP_ENV_FILE="" APP_MODE=live DATABASE_URL="$DB_URL" uv run python scripts/migrate.py
   unset DB_URL
   ```

   **"주소 확인됨"이 나오지 않았으면 실행하지 않는다.** 주소가 비면 스크립트는 오류 없이 저장소의
   로컬 `onjip.db`(SQLite)에 실행된다. 그 파일이 예전 개발용이면 출력마저 `0005 -> 0010`으로 똑같이 보인다.

   PowerShell (입력이 화면에 보이므로 주변을 확인하고, 끝나면 창을 닫는다):

   ```powershell
   $env:DATABASE_URL = Read-Host "live DB 주소"
   if ($env:DATABASE_URL -like "postgres*") { "주소 확인됨" } else { "주소가 비었거나 형식이 다름 — 멈출 것" }
   $env:APP_MODE = "live"; $env:ONJIP_ENV_FILE = ""
   uv run python scripts/migrate.py
   Remove-Item Env:DATABASE_URL
   ```

5. **출력 확인.** 아래 한 줄이 나와야 한다.

   ```
   revision: 0005 -> 0010
   ```

   | 출력 | 뜻 |
   | --- | --- |
   | `revision: 0005 -> 0010` | 정상 |
   | `revision: 0010 -> 0010` | 이미 적용됨. 다시 돌려도 안전하다 |
   | `revision: base -> 0010` | **운영 DB가 아니다.** 빈 DB에 실행됐다(주소가 비어 새 로컬 SQLite 파일이 만들어졌거나, 다른 DB). 주소를 확인한다 |
   | `Migration failed. …` | 연결·권한 문제. PostgreSQL은 실패 시 전체가 되돌려지므로 DB는 그대로다. **병합하지 않는다** |

6. **실행 — demo.** 4~5를 demo DB 주소와 `APP_MODE=demo`로 한 번 더 한다.

7. **바로 병합·배포.** 통합 PR(`feature/demo-scenes` → `main`) 하나를 병합한다. 방식은
   **Create a merge commit**(squash는 쓰지 않는다 — 쌓아 둔 PR들의 기록이 사라진다).
   Vercel이 GitHub에 연결돼 있으면 병합이 곧 배포다. CLI로 배포해 왔다면 `main`을 받아
   두 프로젝트에 각각 `npx vercel deploy --prod`.

8. **확인.** 두 배포 주소에서 각각:

   ```bash
   uv run python scripts/smoke_deploy.py https://demo-배포-주소
   SMOKE_ACCESS_PASSWORD=... SMOKE_ADMIN_PASSWORD=... uv run python scripts/smoke_deploy.py https://live-배포-주소
   ```

   `/api/v1/meta`만으로는 확인이 안 된다(DB를 읽지 않아 스키마가 어긋나도 200이다). 스크립트를 쓰기
   어려우면 화면에서 직접 본다: 시작 → 홈이 열리고, demo는 '우리 집 → 시연 상황 바꾸기'에 "생활: …"
   6종이 보이면 된다. 홈에서 "DB 마이그레이션이 필요합니다"(503)가 나오면 그 프로젝트의 DB에
   마이그레이션이 안 된 것이다(4~5를 그 DB 주소로 다시).

**되돌리기.** 새 배포에 문제가 있어 Vercel에서 이전 배포로 되돌리면, 옛 코드는 0010 스키마를 모르므로
503이 된다. 코드만 되돌릴 수는 없다. 3번의 백업 가지로 DB도 함께 되돌리거나(그 사이의 기록은 잃는다),
앞으로 고치는 쪽(새 PR)을 택한다.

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
