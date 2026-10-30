# 작업자 B — DB provider 캐시·호출 한도

## 바꾼 것

- `provider_cache` 모델/0005 마이그레이션 추가(`down_revision="0004"`). provider·mode가 포함된 key, JSON payload, observed_at/fetched_at/expires_at, lock_owner/lock_expires_at을 저장한다.
- 기상청 격자+기준시각 캐시와 에어코리아 측정소 1시간 캐시를 DB로 옮겼다. JSON에서 원래 EnvValue 시각·품질을 복원하며 cache_hit=True를 반환한다. 오류와 값이 모두 missing인 대기질 응답은 캐시하지 않는다. 최신성 판정은 기존 context.builder가 담당한다.
- DB의 INSERT 유일성 + 조건부 UPDATE로 30초 lease를 획득한다. 같은 키 요청은 최대 2초 동안 대기하고 다시 캐시를 읽는다. 만료한 lease는 회수되며 과거 소유자는 새 소유자의 캐시/잠금을 덮어쓰지 못한다. 메모리 `_mapping_locks`를 없애고 행정동→측정소 매핑 조회/생성을 DB lease로 묶었다.
- KST 자정~다음 자정 범위의 provider_call_log를 센다. 호출 전에 짧은 provider 공통 lease 안에서 예약 로그를 커밋하므로 다른 측정소의 동시 요청도 한도를 넘겨 예약하지 못한다. HTTP 결과가 오면 같은 로그를 갱신한다. 중단된 요청의 예약도 보수적으로 한도에 남는다.
- `AIRKOREA_DAILY_CALL_LIMIT=400`, `KMA_DAILY_CALL_LIMIT=0`(KMA 한도 비활성), `HTTP_TIMEOUT_S=5`, `HTTP_MAX_RETRIES=1`, `PROVIDER_REQUEST_TIMEOUT_S=20`. AirKorea limit=0은 모든 새 호출 차단이며 유효한 캐시는 계속 제공한다. 설정 검증 상한은 각각 HTTP 5초, retry 1회, provider 전체 25초이다.
- HTTPX의 단계별 timeout 외에 asyncio의 실제 호출 시간 제한과 provider 전체 시간 제한을 적용했다. 에어코리아 매핑/페이지 탐색/재시도도 전체 제한 안에서 진행한다. 함수 코드에는 플랫폼 환경변수 분기가 없다.
- ko.ts의 `airCause.fetchFailed`에 이미 “미세먼지 정보를 불러오지 못했어요”가 있어 기존 QUOTA_EXCEEDED 계약을 사용한다. UI/오류 enum은 바꾸지 않았다.

## 파일 목록

- services/api/app/providers/cache.py
- services/api/app/providers/kma.py
- services/api/app/providers/airkorea.py
- services/api/app/db/models.py — 끝에 ProviderCache만 추가
- migrations/versions/0005_provider_cache.py
- services/api/app/settings.py — provider 설정만 추가/수정
- services/api/app/main.py — live_providers 생성 인자만 추가
- tests/unit/test_kma.py — retry 기본값 기대치
- tests/unit/test_airkorea.py — retry, UTC 캐시 clock, 앱 간 캐시 공유 기대치(다른 작업자의 DB fixture 변경 보존)
- tests/integration/test_provider_shared_cache.py — 신규 10개 테스트
- docs/deploy/reports/worker-b-cache.md

새 의존성 없음. 커밋/리셋/체크아웃/stash 없음. .env 열람 없음.

## 테스트 결과

- provider 관련 기존+신규 테스트: **146 passed**. pytest cache 쓰기 권한 경고 1건(테스트 실패 아님).
- 신규 통합 테스트 10개: 두 앱/서로 다른 엔진의 동일 동네 재조회 시 호출 로그 2건 유지(기상청/에어코리아 각 1건), 각각 동시 요청 1회 합치기, 캐시 유지 및 한도 초과 차단, KST 일자/동시 quota 예약, HTTP deadline/retry 상한, 전체 deadline/중단 호출 예약, lease 회수/소유자 보호, 설정 기본값.
- 소유 파일 및 공유 파일 수정 부분 관련 `ruff check`: **통과**.
- 전체 `uv run pytest -q` 최종 실행: **317 passed, 2 warnings / 141.73초**. 경고는 Starlette/httpx deprecation 및 pytest cache 디렉터리 쓰기 권한이다. 첫 실행의 다른 작업자 수정 중 실패(로그 마스킹 SimpleNamespace 호환)는 수정 후 개별 테스트 1개 및 전체 실행으로 통과를 확인했다.
- 최종 신규 테스트 재실행: **10 passed**. 최종 `ruff check` 통과, `ruff format --check` 대상 7개 파일 모두 통과.
- 외부 HTTP는 모두 respx 모킹. 실제 공급자 키/네트워크 호출 없음. PostgreSQL 실서버는 이 작업자 실행에서 검증하지 않았고, 신규 앱 테스트는 작업자 A의 `test_database_url` 헬퍼를 통해 PostgreSQL에서도 실행 가능하다.

## DECISIONS 초안

1. 외부 API 캐시는 provider·mode별 DB 공유 캐시로 운영하며 성공한 환경값의 원래 observed_at/fetched_at을 보존한다. TTL은 1시간, 기상청 key에는 격자와 기준시각도 포함한다.
2. 짧은 DB lease로 중복 로딩을 합친다. 강제 종료 후 최대 30초 동안 해당 키가 잠길 수 있으며, 다른 요청은 2초 대기 후 missing으로 끝난다. 동기 DB 자체의 장시간 지연/프로세스 일시정지가 lease보다 길면 완전한 exactly-once는 보장하지 않는다. 일반 HTTP 경로의 전체 deadline(최대 25초)은 lease(30초)보다 짧다.
3. AirKorea 한도는 관측 조회뿐 아니라 측정소 탐색·페이지·재시도도 모두 합산해 기본 400회/KST 일로 둔다. 외부 호출 전에 로그를 예약해 중단된 호출을 과소 계산하지 않는다. KMA도 같은 방식의 선택적 한도를 제공한다.
4. 제한시간 안에 끝내지 못하면 missing으로 반환하며 demo/이전 만료 캐시를 대신 주지 않는다. expired 캐시를 읽고 최신인 것처럼 시각을 갱신하지 않는다.

## 계약 변경 요청

- **없음**: domain/*, providers/base.py, docs/openapi_p0.json 및 get_current/aclose 시그니처 변경 없음. 생성자에는 설정 주입용 선택 키워드만 추가했다. OpenAPI 재생성 불필요.

## 남은 문제 / TODO

- PostgreSQL 실서버의 병렬 요청/마이그레이션 검증은 코디네이터 통합 검증에 포함할 것.
- 기존 KMA 직접 생성 호출과 테스트의 호환성을 위해 session_factory를 생략한 독립 adapter는 별도 SQLite 메모리 DB를 소유한다. 실제 앱의 live_providers는 반드시 공통 session_factory를 주입하며 메모리 cache를 사용하지 않는다.
- 동기 SQLAlchemy 연결/쿼리가 막히면 asyncio deadline이 DB 호출 중간을 선점할 수 없다. DB 연결/statement timeout은 배포 DB 설정과 작업자 A의 연결 설정에서 제한해야 한다.
- KMA의 시간별 만료 row 및 장기 provider_call_log 삭제 정책은 후속 보유기간 결정 대상이다. 이번에는 시작 시 정리/백그라운드/Cron을 추가하지 않았다.
- 서로 다른 DB에서 같은 공급자 API 키를 공유하면 quota는 합산되지 않는다. live 배포들에서 키를 공유한다면 같은 DATABASE_URL을 사용해야 한다.
