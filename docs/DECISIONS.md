# 결정 기록 (DECISIONS)

기준: `docs/On-Jip_전체프로젝트_설계서_v1.3.md`(이하 설계서) 19절. 판단이 필요한 사항의 결정과 이유를 기록한다.

## D-001 계약 고정 (마스터, 단계 A)
- 계약 파일: `services/api/app/domain/*`, `providers/base.py`, `db/models.py` 초안, `docs/openapi_p0.json`.
  변경은 마스터만 한다.
- 어댑터 시그니처: 프롬프트의 `get_current(dong_code)` 대신 `get_current(region: Region, now)`를 쓴다.
  이유: 기상청은 격자, 에어코리아는 시도·시군구·읍면동명이 필요하므로 매 호출마다 목록을 다시 찾지 않고,
  `now` 주입으로 기준 시각 계산·자정 경계를 결정적으로 시험하기 위함. 반환은 `WeatherResult`/`AirResult`
  (값 dict + 격자/측정소 + 분류된 오류).
- 외기 값 키는 공급자 필드명 대신 `EnvKey`(temp_c, humidity_pct, pty, wind_ms, pm10, pm25, pm10_grade,
  pm25_grade)로 통일한다. 공급자 원래 필드명 매핑은 각 어댑터 절에 기록한다.
- `EnvValue`는 `quality=missing`이면 `value=null`을 강제한다(결측을 0으로 바꾸는 것을 타입 수준에서 차단).

## D-002 모드와 세션
- `APP_MODE`는 필수 환경변수(demo|live). 누락·오류면 `SettingsError`로 기동 실패. `SESSION_SECRET`도 필수.
- 모든 행에 `mode` 칼럼을 둔다. 조회·집계는 서버 모드와 같은 행만 사용한다.
- demo 라우터(`/api/v1/demo/*`)는 APP_MODE=demo일 때만 마운트한다. live에서는 경로 자체가 없다(404).
- 가구 세션: 서명된 쿠키 `onjip_session`(세션 ID, itsdangerous) + `sessions` 테이블. 담당자: `onjip_admin` 서명 쿠키.

## D-003 홈 추천 재사용
- `GET /api/v1/home`은 최신 추천이 만료 전이고 입력(스냅샷의 관측 시각 집합, 유효 실내 입력, demo 시나리오)이
  같으면 그 추천을 재사용한다. 그 외에는 새 스냅샷·추천을 만든다. 이유: 새로고침마다 추천 ID가 바뀌면
  응답 상태 유지와 중복 집계 방지가 어려움.

## D-004 demo 실내값
- demo 시나리오는 합성 실내 온도(또는 없음)를 가진다. 시나리오 선택 시각 이후에 입력된 수동 실내값이 있으면
  그것을 우선한다. 화면에는 실내 출처(demo/manual)를 표시한다.

## D-005 응답 중복 방지
- `action_events`, `comfort_feedback`은 (household_id, idempotency_key) 유일 제약. 같은 키 재전송은
  저장된 행을 `duplicate=true`, HTTP 200으로 돌려준다. 프론트엔드는 추천 ID 기준으로 키를 만든다.

## D-006 경기기후플랫폼 (WP6)
- 착수 시점에 `GGCLIMATE_API_KEY`와 다운로드 파일이 모두 없으므로 WP6을 시작하지 않는다.
  `NullRegionProvider`가 상태 '자료 미확보'를 보고하고 화면에 '지역 열환경 자료 준비 중'을 표시한다.

## D-007 기상청 초단기실황 (WP2, 실응답 확인 2026-10-26 02:37 KST)
- 오퍼레이션: `VilageFcstInfoService_2.0/getUltraSrtNcst`, 파라미터 `serviceKey(Decoding 키, httpx params) pageNo numOfRows dataType=JSON base_date base_time nx ny`.
- 기준 시각: KST `now - 10분`을 정시로 내림(매시 정시 생성, 10분 이후 제공 — 활용가이드). 설정 `KMA_NCST_AVAILABLE_AFTER_MIN`.
- 사용 카테고리: T1H→temp_c(℃), REH→humidity_pct(%), PTY→pty(code 0~7), WSD→wind_ms(m/s).
  `observed_at` = 응답 `baseDate+baseTime`(KST)→UTC. 빈 값·`-`·|값|≥900(가이드 결측 표기)→missing, 범위 밖→suspect.
- 오류 분류: 공공데이터포털 XML(`cmmMsgHeader/returnReasonCode`)과 JSON `header.resultCode` 모두 해석.
  30/31/32(+21)→key_inactive, 20/33→access_denied, 22→quota_exceeded, 10/11/12→bad_request, 03→no_data,
  01/02/04/05·타임아웃·5xx→upstream_unavailable(이 경우만 재시도, 최대 2회), 해석 불가→parse_error.
- 캐시: (nx, ny, base_date, base_time) 단위, 같은 키 동시 요청은 asyncio.Lock으로 합침. 실패는 캐시하지 않음.
- 실응답 확인: 파장동(nx=60, ny=121) 1회 호출 성공, 같은 동 재조회 시 HTTP 0회(cache_hit).

## D-008 행정동·격자 목록 (WP2)
- 원본 `data/reference/기상청41_…격자_위경도(2610).xlsx`(수정하지 않음) → `scripts/build_dong_grid.py` →
  `data/reference/gyeonggi_dong_grid.csv`: 1단계 '경기도', 코드 41로 시작, 3단계(읍면동) 값이 있는 행 602개, 중복 0.
  lon/lat은 엑셀의 '/100' 십진 열. 가구 등록은 이 목록의 코드만 허용(그 외 422), '모름'은 null로 저장.

## D-009 에어코리아 (WP3, 실응답 확인 2026-10-26 02:37 KST)
- 측정소 매핑: `MsrstnInfoInqireSvc/getTMStdrCrdnt(umdName)` → 시도·시군구명을 공백 제거 후 비교해 일치 행만 사용
  (불일치·모호하면 측정소를 정하지 않고 missing) → `getNearbyMsrstnList(tmX, tmY)` → 가까운 순으로 `getMsrstnList`의
  측정항목에 PM10·PM2.5가 모두 있는 첫 측정소. 기상청 nx·ny는 사용하지 않음.
  결과는 `dong_station_mappings`에 출처(`airkorea.getTMStdrCrdnt/getNearbyMsrstnList/getMsrstnList`)·좌표계
  `TM (AirKorea getTMStdrCrdnt)`·tm_x/tm_y·거리와 함께 저장하고 이후 재조회하지 않음.
  실응답: 수원시장안구 파장동 → 고천동(의왕시청 민원실, 3.9 km).
- 측정값: `ArpltnInforInqireSvc/getMsrstnAcctoRltmMesureDnsty(stationName, dataTerm=DAILY, ver=1.3)`. `ver=1.3`은
  1시간 등급 필드를 제공하므로 **`pm10Grade1h`·`pm25Grade1h`**(1시간 등급)를 사용한다(현재 상태 판단에 맞춤; 24시간
  등급 `pm10Grade`는 사용하지 않음). 농도 `pm10Value`·`pm25Value`(㎍/㎥), 측정 시각 `dataTime`(KST, `24:00`은 다음날
  00:00으로 해석)→UTC. `-`·null·빈 값·빈 등급→missing(등급을 농도로 계산해 채우지 않음), `pm10Flag`/`pm25Flag` 값이
  있으면 suspect.
- 캐시: 측정소 단위 TTL 1시간, 키별 asyncio.Lock 요청 합치기, 재시도 상한 2회, 실제 HTTP 호출마다 `provider_call_log`.
  실응답: 첫 조회 5회 호출(매핑 3 + 측정값 1 + 기상청 1), 같은 동 재조회 0회.
- 매핑 키: WP3이 `(dong_code, mode)` 복합키를 제안했으나 유지한다. demo는 fixture 공급자를 쓰고 매핑을 기록하지
  않으므로 충돌이 없다. 매핑은 지리 정보이며 mode 칼럼은 출처 기록용.

## D-010 규칙 v0 판단 세부 (WP4)
- `config/rules_v0.yaml` 값(모두 개발용 임시값): ventilate_temp_margin_c 2.0, wind_limit_ms 9.0, air_grade_block_at 3,
  stale_after_min {kma 90, airkorea 120, indoor_manual 180}, recommendation_valid_min 60, rule_version
  `rules-v0-dev-2026-10-26`.
- stale 값은 위험(강수·대기질·강풍) 확인 근거로도 쓰지 않는다(보수적). 그 경우 환기는 보류(withheld)되고
  `REQUIRED_DATA_STALE`이 표시된다. suspect도 확인 근거로 쓰지 않는다.
- 행정동 모름이면 공급자를 호출하지 않고 모든 값 missing(source `unavailable`), data_status `insufficient`.

## D-011 통합 중 마스터 수정
- 테스트는 실제 `.env`를 읽지 않는다: `ONJIP_ENV_FILE=""`(tests/conftest.py)로 .env 로딩 차단, 키 환경변수 제거.
- `.env`의 빈 값(`DATABASE_URL=` 등)은 기본값을 유지한다(`env_ignore_empty`). `APP_MODE`가 비면 여전히 기동 실패.
- demo 합성 관측·실내값의 시각은 현재 시각의 정시로 둔다. 같은 시간대 새로고침에서 입력이 같아 추천이 재사용되고
  (응답 상태 유지) demo 실내값이 stale로 바뀌지 않게 하기 위함. 폭염 시연 외기 34℃/실내 31℃, 한파 −8℃/15℃.
- live에서 행정동 미선택 가구는 지역 선택 요청 안내(REGION_UNKNOWN)만 표시한다.
