# 배포 환경변수

Root Directory는 저장소 루트이며 프로젝트를 `onjip-demo`, `onjip-live`로 분리한다.
값 칸은 의도적으로 비워 두었다. 비밀값은 각 서비스의 환경변수 관리 화면에서만 입력하고
코드·이슈·로그·명령 인수에 붙이지 않는다. Preview도 실제 배포이므로 같은 접근 제한을 적용한다.

| 변수 | demo 설정 | live 설정 | 용도 / 기본값 | 값 |
| --- | --- | --- | --- | --- |
| APP_MODE | demo | live | 필수; 누락/오류면 시작 실패 | |
| APP_ENV | production | production | 기본 development; production의 Secure 쿠키 기본값 | |
| DATABASE_URL | 전용 Postgres | 별도 전용 Postgres | 두 프로젝트 DB를 공유하지 않음 | |
| SESSION_SECRET | 별도 무작위 비밀 | 다른 무작위 비밀 | 쿠키·참여 코드·잠금 키 서명; 교체하면 참여 코드도 무효 | |
| ADMIN_DEMO_PASSWORD | 시연 담당자용 | 팀 담당자용 | 담당자 기능 비밀번호 | |
| LIVE_ACCESS_PASSWORD | 미설정 | 팀 접근 비밀번호 | 설정 시 모든 화면·자산·API 앞에 팀 접근 확인; 모드와 독립 | |
| KMA_SERVICE_KEY | 미설정 | 승인 키 | 기상청 서버 호출 | |
| KMA_APIHUB_KEY | 미설정 | 선택 | 기상청 API허브 인증키(공공데이터포털 키와 다름). ASOS 일자료로 계절별 환기 시작 온도(D-048). 없으면 고정 기준 | |
| AIRKOREA_SERVICE_KEY | 미설정 | 승인 키 | 에어코리아 서버 호출 | |
| GGCLIMATE_API_KEY | 미설정 | **설정 필요** | 경기기후플랫폼 더위 등급 (D-025, 무더위쉼터는 D-046으로 뺌). 없으면 '지역 열환경 자료 준비 중' 유지 | |
| GGCLIMATE_ENABLED | 기본 true | 기본 true | false 로 두면 키가 있어도 붙이지 않는다 | |
| GGCLIMATE_SAMPLE_GRID | 기본 5 | 기본 5 | 행정동당 5x5=25 지점 샘플링. 줄이면 호출 수가 준다 | |
| GGCLIMATE_SAMPLE_DELTA_DEG | 기본 0.006 | 기본 0.006 | 대표점 주변 샘플링 반경(도) | |
| GGCLIMATE_CACHE_TTL_S | 기본 86400 | 기본 86400 | 래스터는 정적이라 하루 캐시 | |
| GGCLIMATE_DAILY_CALL_LIMIT | 기본 0 | 기본 0 | 0=상한 없음. 호출 한도는 [미확인] | |
| COOKIE_SECURE | true | true | APP_ENV=production이면 기본 true; 로컬 HTTP만 false | |
| SERVE_STATIC | true | true | 기본 true; dist가 없으면 화면 404, API는 정상 | |
| FORWARDED_HOPS | 확인된 프록시 단계 수 | 확인된 프록시 단계 수 | 기본 0; D-019, 한 단계면 1 | |
| ACCESS_SESSION_TTL_S | 필요 시 | 필요 시 | 팀 접근 쿠키 수명, 기본 28800초 | |
| SESSION_TTL_S | 필요 시 | 필요 시 | 가구 세션 기본 2592000초 | |
| ADMIN_SESSION_TTL_S | 필요 시 | 필요 시 | 담당자 세션 기본 1800초 | |
| CODE_PENDING_TTL_S | 필요 시 | 필요 시 | 등록 전 참여 코드 기본 3600초 | |
| LOGIN_MAX_FAILURES | 필요 시 | 필요 시 | 기기별 실패 기본 5회; 팀 접근도 별도 카운터로 사용 | |
| INSIGHT_MIN_HOUSEHOLDS | 필요 시 | 필요 시 | 담당자 익명 체감 집계에서 숫자를 보이는 최소 가구 수, 기본 5(최소 2) (D-077) | |
| LOGIN_IP_MAX_FAILURES | 필요 시 | 필요 시 | IP별 실패 기본 30회 | |
| LOGIN_LOCK_S | 필요 시 | 필요 시 | 잠금 기본 300초; DB에 영속 저장 | |
| DB_POOL_SIZE | 필요 시 | 필요 시 | 인스턴스별 연결 풀 기본 1 | |
| DB_MAX_OVERFLOW | 필요 시 | 필요 시 | 추가 연결 기본 1 | |
| DB_POOL_TIMEOUT_S | 필요 시 | 필요 시 | 연결 풀 대기 기본 5초 | |
| DB_CONNECT_TIMEOUT_S | 필요 시 | 필요 시 | DB 연결 제한 기본 5초 | |
| HTTP_TIMEOUT_S | 미설정 가능 | 필요 시 | 외부 HTTP 기본 5초, 최대 5초 | |
| HTTP_MAX_RETRIES | 미설정 가능 | 필요 시 | 기본/최대 1회 | |
| PROVIDER_REQUEST_TIMEOUT_S | 미설정 가능 | 필요 시 | 공급자 전체 작업 기본 20초, 최대 25초 | |
| AIRKOREA_DAILY_CALL_LIMIT | 미설정 가능 | 승인 한도에 맞춤 | 기본 400; 0은 신규 호출 중지 | |
| KMA_DAILY_CALL_LIMIT | 미설정 가능 | 필요 시 | 기본 0은 선택 한도 비활성 | |
| KMA_NCST_AVAILABLE_AFTER_MIN | 미설정 가능 | 필요 시 | 초단기실황 제공 지연 기본 10분 | |
| KMA_FORECAST_ENABLED | 해당 없음(합성 예보) | 기본 true | 초단기예보(D-032). false면 예보 없이 동작. 호출 한도는 실황과 함께 센다 | |
| KMA_FCST_AVAILABLE_AFTER_MIN | 미설정 가능 | 필요 시 | 초단기예보 제공 지연 기본 15분(HH30 발표분을 HH45부터) | |
| VAPID_PUBLIC_KEY | demo용 키 | live용 키(다른 값) | Web Push 공개 키(D-031). 브라우저에 내려간다 | |
| VAPID_PRIVATE_KEY | demo용 키 | live용 키(다른 값) | Web Push 비밀 키. 서버에만 둔다. 바꾸면 기존 구독이 모두 무효 | |
| VAPID_SUBJECT | mailto:팀 메일 | mailto:팀 메일 | 푸시 서비스가 문제를 알릴 연락처 | |
| TICK_SECRET | 무작위 비밀 | 다른 무작위 비밀 | 스케줄러가 `/api/v1/internal/tick`에 보내는 값. 없으면 tick은 닫힘 | |
| NOTIFY_PATH | 기본 사용 | 기본 사용 | config/notify_v1.yaml (알림 발송 기준) | |
| OUTFIT_PATH | 기본 사용 | 기본 사용 | config/outfit_v1.yaml (옷차림 안내 기준, 옷 단계는 가정값. D-080) | |
| LIVING_PATH | 기본 사용 | 기본 사용 | config/living_v1.yaml (생활 카드 기준, 전부 가정값. D-033) | |
| BENEFITS_PATH | 기본 사용 | 기본 사용 | config/benefits_v1.yaml (제도 안내, 확인일·출처 포함. D-037) | |
| SUNLIGHT_PATH | 기본 사용 | 기본 사용 | config/sunlight_v1.yaml (창 일조 계산 기준, 가정값. D-038) | |
| BUILDINGS_PATH | 기본 사용 | 기본 사용 | data/reference/suwon_jangan_buildings.json.gz (수원 장안구 건물). 빈 값은 무시되어 기본값을 쓴다. 기능을 끄려면 config/sunlight_v1.yaml의 enabled_modes에서 모드를 뺀다(D-038 정정) | |
| RULES_PATH | 기본 사용 | 기본 사용 | config/rules_v0.yaml (4단계 임계값) | |
| CONSENT_PATH | 기본 사용 | 기본 사용 | config/consent_v1.yaml (개인정보 수집·이용 동의 문서. D-060) | |
| INDOOR_MODEL_PATH | 기본 사용 | 기본 사용 | data/reference/indoor_model (실내온도 예측식 계수·일사 표·시연용 기상. D-051, D-055). 파일이 없으면 추정 기능만 꺼진다 | |
| REPORT_PATH | 기본 사용 | 기본 사용 | config/report_v1.yaml (안심·절약 기록 기준) | |
| REGION_CSV_PATH | 기본 사용 | 기본 사용 | data/reference/gyeonggi_dong_grid.csv | |
| WEB_DIST_PATH | 기본 사용 | 기본 사용 | apps/web/dist | |
| ONJIP_ENV_FILE | 빈 문자열 권장 | 빈 문자열 권장 | .env 로딩 비활성; 배포에는 .env를 넣지 않음 | |
| PORT | 일반 서버에서 지정 | 일반 서버에서 지정 | Procfile의 Uvicorn 포트; Vercel에는 불필요 | |
| TEST_DATABASE_URL | 배포에 미설정 | 배포에 미설정 | 테스트 전용 Postgres, 운영 DB 사용 금지 | |

AUTO_MIGRATE는 사용하지 않는다. 앱 시작은 마이그레이션을 수행하지 않으며 배포 전에
`uv run python scripts/migrate.py`를 별도 실행한다. 이 변수는 설정 목록에 추가하지 않았다.

FORWARDED_HOPS는 플랫폼 이름으로 자동 설정하지 않는다. 배포 후 실제 프록시 체인에서
신뢰 프록시가 추가/덮어쓰는 X-Forwarded-For 위치를 확인한다. Procfile은 `--no-proxy-headers`로
Uvicorn의 추가 주소 해석을 끄고 앱의 명시적인 오른쪽 기준 해석만 사용한다.

팀 접근 쿠키는 HttpOnly, SameSite=Lax이며 비밀번호 변경 또는 SESSION_SECRET 변경 시 무효화된다.
잠금은 D-019와 같은 동시 요청 경쟁 한계를 가진다. 두 프로젝트 모두 robots와 noindex 헤더로
검색 노출을 요청 차단하지만 이는 인증의 대체 수단이 아니다.

## 알림(Web Push) 켜기 (D-031)

VAPID 세 값이 모두 없으면 알림 기능만 꺼진 채로 정상 동작한다('우리 집'의 알림 줄이 "준비 중").

1. 키 만들기: `uv run python scripts/generate_vapid_keys.py` (demo·live 각각 한 번씩 실행).
   출력은 환경변수 화면에만 붙여 넣고 파일·채팅에 남기지 않는다.
2. 각 Vercel 프로젝트에 `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `TICK_SECRET` 입력.
3. 배포 전 마이그레이션 0008 적용(`uv run python scripts/migrate.py`).
4. GitHub 저장소 Settings → Secrets and variables → Actions 에
   `ONJIP_LIVE_URL`·`ONJIP_LIVE_TICK_SECRET`, `ONJIP_DEMO_URL`·`ONJIP_DEMO_TICK_SECRET` 입력.
   URL은 배포 주소(예: `https://…vercel.app`), 비밀값은 2번의 `TICK_SECRET`과 같은 값.
   넣지 않은 쪽은 워크플로가 건너뛴다.
5. 확인: Actions 탭에서 `notify-tick`을 수동 실행(Run workflow)해 `HTTP 200`과 건수 응답을 본다.
   그다음 휴대전화에서 '우리 집 → 알림 → 알림 켜기 → 시험 알림 보내기'.
   아이폰은 Safari 공유 버튼의 "홈 화면에 추가"로 설치한 뒤 그 아이콘으로 열어야 켤 수 있다.

6. (D-087, D-092) Vercel 예약: 각 Vercel 프로젝트에 `CRON_SECRET` 을 **`TICK_SECRET` 과 같은 값**으로 넣고 다시 배포한다.
   `vercel.json` 에 예약이 두 개 있다. 둘 다 `/api/v1/internal/tick` 을 GET 으로 부르고, 이 값을 `Authorization: Bearer` 로 보낸다.
   - `crons`: 하루 한 번, 한국 시간 08시대. 옷차림 아침 알림은 이 호출만으로도 간다.
   - `schedules`(Vercel Schedules, 베타): 15분 간격, 한국 시간 09시~다음 날 07:45. 권고·생활·저녁 예고 알림에 필요하다.
   넣지 않으면 두 호출 모두 404로 끝난다(해는 없다).
   확인: 배포 뒤 Vercel 프로젝트 화면에서 두 예약이 보이는지, 실행 기록의 응답이 200인지 본다. 15분 예약이 보이지 않거나 돌지 않으면 4·5번(GitHub Actions)으로 대신한다.
   **Vercel 15분 예약이 도는 것을 확인했다면 4번의 GitHub Secret 은 넣지 않는다.** 같은 tick 을 두 곳에서 부르게 된다.
   2026-12-06 확인: 4번의 GitHub Secret 이 비어 있어 `notify-tick` 이 매번 건너뛰고 있었다.

tick은 팀 접근 비밀번호(LIVE_ACCESS_PASSWORD)가 켜져 있어도 `X-Tick-Secret`(또는 Vercel cron 의 Bearer)만으로 호출된다.
그 밖의 경로는 종전대로 팀 접근 확인을 거친다.
