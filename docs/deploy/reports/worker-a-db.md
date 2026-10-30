# worker-a-db 배포 DB 작업 보고서

## 바꾼 것

- `DATABASE_URL`의 SQLite와 PostgreSQL을 분리 처리한다. `postgres://`, `postgresql://`는 `postgresql+psycopg://`로 정규화하며 URL 쿼리(SSL 등)를 유지한다.
- SQLite의 기존 파일 기본값·foreign_keys·busy_timeout을 유지한다. PostgreSQL은 pool_size=1, max_overflow=1, pool_pre_ping=True, 연결/풀 대기 제한시간 5초를 기본으로 한다. 각각 `DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `DB_CONNECT_TIMEOUT_S`, `DB_POOL_TIMEOUT_S` 환경변수로 조정한다.
- PgBouncer transaction 모드에서 서버 세션이 바뀌어도 안전하도록 `prepare_threshold=None`을 적용한다. [psycopg 공식 문서](https://www.psycopg.org/psycopg3/docs/advanced/prepare.html)의 pooler 조건을 확인했다.
- `create_app`의 자동 마이그레이션과 시작 시 DB 연결을 제거했다. 배포/로컬 실행 전에 `uv run python scripts/migrate.py`를 실행한다. 성공 시 현재/적용 리비전만, 실패 시 비밀값 없는 일반 오류만 출력한다.
- 앱 DB 세션은 트랜잭션 시작 시 Alembic head를 확인하고 불일치하면 기존 오류 응답 형식의 503 `DB 마이그레이션이 필요합니다.`를 반환한다. `AUTO_MIGRATE` 우회 설정은 추가하지 않았다.
- `DATABASE_URL`은 Settings repr에서 숨기고 SQLAlchemy의 파라미터 표시를 끈다. DB 연결 실패 로그의 URL/구성요소 가림은 C 담당 `main.py` 로그 경로와 연동 요청했다.
- 테스트의 마이그레이션은 `tests/conftest.py`에서 명시적으로 실행한다. `TEST_DATABASE_URL`이 있으면 앱 DB 및 AirKorea/demo DB fixture를 테스트별 무작위 PostgreSQL schema로 격리하며 종료 시 자신이 생성한 schema만 삭제한다. SQLite 전용 초기화/PRAGMA 테스트는 SQLite로 남긴다.
- README에 사전 마이그레이션, Neon `-pooler` 호스트 권장, DB 설정과 PostgreSQL 테스트 실행법을 추가했다.
- 필수 드라이버로 `uv add 'psycopg[binary]>=3.2,<4'`를 수행했다. psycopg/psycopg-binary 3.3.6 및 전이 의존성 tzdata가 lock에 반영됐다. 기존 pyproj 항목은 이번 작업 이전 변경이다.

## 파일 목록 (본 작업의 변경 부분만)

- `services/api/app/db/session.py`
- `services/api/app/settings.py`: DB 설정과 URL repr만
- `services/api/app/main.py`: 마이그레이션 import/자동 실행 제거, DB factory 호출만
- `migrations/env.py`
- `scripts/migrate.py` (신규)
- `tests/conftest.py`
- `tests/unit/test_airkorea.py`: DB fixture 선택 부분만
- `tests/unit/test_demo_wp4.py`: DB fixture 선택 부분만
- `tests/integration/test_participation_codes.py`: 코드 발급 CLI 테스트가 실제 선택한 DB engine URL을 사용하도록 변경
- `tests/unit/test_database.py` (신규)
- `pyproject.toml`, `uv.lock`
- `README.md`: DB 준비/연결/테스트 설명만
- `docs/deploy/reports/worker-a-db.md`

`scripts/reset_dev_db.py`는 기존 production 거부와 SQLite 전용 동작을 확인했으며 수정하지 않았다.
마이그레이션 0001~0004는 PostgreSQL에서 그대로 적용되어 수정하지 않았다. 신규 0006도 필요 없다.

## 테스트 결과

- DB/리셋 초기 회귀: **10 passed** (추가한 시작 시 무접속/UTC 왕복 테스트 이전).
- SQLite 전체 첫 실행: **287 passed, 14 failed**. 다른 작업자의 동시 편집 중 provider 캐시/재시도 기대치 13건, 로그 설정 SimpleNamespace 호환성 1건 실패를 코디네이터에게 전달했다.
- 빈 PostgreSQL 16 사전 마이그레이션: **base → 0005 성공**, 두 번째 실행 **0005 → 0005 성공**. 0005는 B 담당 추가분이다.
- SQLite 전체 재검증: **313 passed, 0 failed**, 208.96초. 이후 CLI fixture 변경의 SQLite 회귀도 **1 passed**.
- PostgreSQL 첫 전체 실행: **306 passed, 5 failed**, 320.69초. 동시 수정 중인 B/C 테스트 4건과 CLI DB 선택 1건이다. CLI fixture는 실제 engine URL을 사용하도록 수정했다.
- PostgreSQL 최종 전체 재검증: **317 passed, 0 failed**, 225.52초. 실행 사이 다른 작업자의 신규 테스트가 추가되어 SQLite 실행보다 4개 많다. 시작 시 무접속, 누락 스키마 503, UTC datetime 왕복, 코드 발급 CLI, provider 공유 캐시를 포함한다.
- 두 PostgreSQL 검증에 사용한 임시 `onjip-pg` 컨테이너는 각각 제거했다. 비밀번호는 실행 시 생성해 환경변수로만 전달했으며 보고서/파일에 저장하지 않았다.
- 마이그레이션 CLI의 잘못된 URL 실패 검증 **1건 통과**: 종료 코드 1, stdout 없음, stderr의 일반 오류에 원문 비밀값 없음.
- 변경 Python 파일 ruff check 통과. format은 소유 파일에만 실행했다.

## DECISIONS 초안

1. **자동 DDL 금지 및 배포 사전 마이그레이션:** 모든 플랫폼에서 동일하게 `scripts/migrate.py`를 배포 전 별도 실행한다. 서버리스 콜드 스타트의 DDL 경합을 없애고, 미적용 스키마는 DB 요청 시 명확한 503으로 진단한다. 앱 생성은 DB 연결 없이 성공한다.
2. **PostgreSQL 연결 정책:** psycopg 3, 소규모 풀(기본 1+1), pre-ping, 연결 및 풀 대기 제한시간, prepared statement 비활성화를 사용한다. Neon pooler 연결을 권장하되 앱은 특정 플랫폼 환경변수를 사용하지 않는다.
3. **검증 정책:** 기본 SQLite 테스트를 유지하고 `TEST_DATABASE_URL`을 명시하면 전용 PostgreSQL의 무작위 schema로 DB 사용 테스트를 격리한다. 외부 공급자 호출은 기존 respx mock을 유지한다.

## 계약 변경 요청

- 도메인 계약 파일과 `docs/openapi_p0.json` 변경 없음.
- `create_database(url)`의 기존 호출 호환성을 유지하면서 선택 키워드 `settings`, `require_schema`를 추가했다. 고정 도메인/provider/rules 계약에는 영향이 없다.

## 남은 문제 / TODO

- 운영자는 demo/live 각각에 독립 DB 주소를 설정하고 배포 전에 마이그레이션해야 한다. 테스트 전용 PostgreSQL에는 CREATE SCHEMA 권한이 필요하다.
- 스키마 확인은 각 DB 트랜잭션에 읽기 쿼리를 추가한다. 미마이그레이션 상태를 성공으로 캐시하지 않으므로 운영자가 마이그레이션하면 재시작 없이 회복한다.
- 전체 app grep 결과 SQLite 전용 SQL upsert/date 함수는 발견하지 않았다. `providers/cache.py`의 독립 adapter용 SQLite fallback과 timezone 정규화는 B 담당 영역으로 직접 수정하지 않았다. API 앱에는 공유 session_factory가 주입된다.
- 테스트 경고: 기존 Starlette httpx deprecation 및 Windows pytest cache 디렉터리 쓰기 권한 경고. DB 동작 실패와는 별개이다.
- DB 전환에 남은 실패 테스트는 없다. 첫 실행의 다른 작업자 변경 관련 실패는 최종 재검증에서 모두 해결됐다.
