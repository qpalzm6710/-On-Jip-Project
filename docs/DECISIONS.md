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

## D-012 규칙 결과 3분류와 규칙 v0.1 (QA X1, 2026-10-26)
- 엔진 결과에 `outcome`(advice / hold / no_match)을 둔다. 응답 버튼(했어요·하기 어려워요·나중에)은 `advice`일 때만.
- 필요한 바깥 자료(기온·강수·풍속·PM10/PM2.5 등급)가 missing·stale이거나 동네 모름이면 새 행동
  `HOLD_DATA_MISSING`(hold). 어떤 자료인지 `WEATHER_DATA_MISSING|STALE`, `AIR_DATA_MISSING|STALE`, `REGION_UNKNOWN`
  으로 남긴다. 이전에는 같은 상황이 `KEEP_SETTING`("바꿀 것이 없어요")으로 나갔다(X1 원인).
- 집 안 온도를 모르는데 더워요·추워요가 있으면 hold("집 안 온도를 몰라…"), 체감도 없으면 기존 `CHECK_COMFORT`.
- 최근 체감(`comfort_recent_min`=180분 안의 마지막 응답)이 더워요·추워요이면 `KEEP_SETTING`을 쓰지 않는다. 맞는
  규칙이 없으면 `CHECK_COMFORT` + `NO_CONDITION_MATCHED` + `COMFORT_HOT|COLD`(no_match, "따로 권할 행동이 없어요").
- 규칙 v0.1(`comfort_based_hvac`, 개발용, 기본 켬, **켤지 여부 팀 결정**): 더워요+냉방기 있음 → `USE_COOLING`,
  추워요+난방 방식 확인 → `USE_HEATING`. 냉방기 없음·모름 / 난방 방식 모름은 같은 행동 코드에 `COOLING_UNAVAILABLE` /
  `HEATING_UNCONFIRMED`를 붙이고, 켜라는 대신 '하기 어려워요'로 이유를 남기도록 안내한다(응답 버튼이 필요해서 행동
  코드를 유지). 주택 정보에 '난방 없음' 선택지가 없어 '난방 방식 모름'을 그 경우로 본다.
- 우선순위: demo 특보 플래그 → 확인된 비·먼지·바람(`CLOSE_WINDOW`, v0.1 냉난방은 `secondary_action`으로 함께) →
  추워요 난방(환기보다 먼저) → 환기 → 더워요 냉방 → hold → no_match. 더워요이면서 환기 조건이면 환기를 권한다.
- 온도 숫자로 건강 기준을 정하지 않는다. 사용자의 답이 조건이다. rule_version `rules-v0.1-dev-2026-10-26`.
- 새 체감이 들어오면 다시 판단하되, 결과(행동·outcome·보조 행동·이유)가 같으면 기존 추천을 재사용한다. 새 추천의
  `my_responses.comfort`는 근거가 된 체감을 보여 준다(`recommendations.comfort_json`).
- 같은 시각 틱에 추천 두 개가 생기면 "최신"이 무작위 id 순서로 갈리던 문제를 막기 위해 새 추천의 `created_at`을
  이전 추천보다 1µs 늦게 둔다.

## D-013 에어코리아 근접 측정소 좌표계 (QA E2)
- 기술문서(측정소정보 v1.2): `getNearbyMsrstnList`는 ver 없이 "TM좌표(중부원점)". 원점 위도 38°·경도 127°,
  가산값 200000/500000. → **EPSG:5181**(Korea 2000 / Central Belt, GRS80)로 정한다.
- 실측 확인(2026-10-26): 측정소 3곳의 WGS84 좌표를 변환해 조회하면 자기 측정소까지 거리 EPSG:5181 0.3/0.3/0.3 km,
  EPSG:2097(Bessel) 0.5/0.2/0.5 km, EPSG:5186(가산 600000)은 연천으로 엇나감. 5181이 가장 일관.
- 행정동 위경도(`gyeonggi_dong_grid.csv`의 lon/lat)를 pyproj로 변환해 바로 근접 조회. `getTMStdrCrdnt` 이름 검색은
  위경도가 없는 지역의 보조 수단으로만 남김(행궁동은 이름 검색 결과가 비어 "TM region not found"였다).
- 근접 후보 중 거리순으로 PM10·PM2.5를 모두 재는 첫 측정소. 결과(측정소·거리·좌표계·TM 좌표·조회 시각)를
  `dong_station_mappings`에 저장하고 다시 조회하지 않는다.
- 오류 유형 `station_not_found` 추가(측정소 없음). 측정값 없음은 `no_data`, 키·호출 실패는 기존 유형.
  화면은 세 원인을 다른 문구로, 키 미활성은 로그·STATUS에서만 구분.
- 실제 매핑 점검 `scripts/map_stations.py`(행궁동 + 무작위 20곳): 21/21 성공(STATUS 참고).

## D-014 담당자 현황: 오늘 집계와 최근 기록 (QA D2)
- 통계는 Asia/Seoul 자정부터(고정 +09:00, Windows tzdata 없음). 참여 가구 = 오늘 추천(superseded 제외)이나 응답이
  있는 가구. 누적은 Caption "누적 n건"으로만. 응답 = 오늘 실행 응답, 하기 어려워요 사유별 수 포함.
- `GET /api/v1/admin/recent-records?limit=20[&only_difficult=true]`: 오늘 활동한 가구마다 마지막(superseded 아닌)
  추천 한 줄. 가구 ID는 같은 mode 안 등록 순서의 가명 `H-01`…(실제 id·세션·주소 없음). 필터는 서버에서.

## D-015 superseded 추천 (QA X4)
- 유효기간 안의 추천이 응답(실행·체감) 없이 새 추천으로 바뀌면 `status=superseded`. 지우지 않는다.
- 내 기록: 응답이 있는 추천, 또는 응답 없이 유효기간이 끝난 추천만. 담당자 안내 수는 superseded 제외.
- 마이그레이션 `0002`: recommendations에 outcome·secondary_action·status·comfort_json. 기존 행 outcome은 행동 코드로 채움.

## D-016 계약 추가 (QA X5·X6·X2)
- demo `/demo/scenarios`의 `current`는 아직 고르지 않았으면 홈 기본값 `ventilate_ok`(DB 값은 null 유지).
- `DifficultReason`에 `device_broken`(냉방기 고장), `heating_unavailable`(난방이 안 돼요), `other` 추가. '다른 이유'는
  이제 `other`로 저장(이전 null). 시트는 행동별 사유만 보인다.
- 새로 등록은 기존 `POST /households`(새 가구 + 새 세션 쿠키). 이전 가구 행은 지우지 않는다.

## D-017 개발 DB 분리와 초기화 (QA 7)
- 재시험은 live(:8000) `onjip_live.db`, demo(:8001) `onjip_demo.db`로 파일을 나눠 띄운다(README).
- `scripts/reset_dev_db.py`: `APP_ENV=development`일 때만, SQLite 파일만, mode별 삭제, 확인 질문(`--yes`로 생략).
  측정소 매핑 캐시는 `--include-mappings`일 때만 지운다.

## D-018 참여 코드 로그인 (live 필수, 2026-10-26)
- 기준: Aside "온집 참여 코드 로그인 디자인 v1". live는 참여 코드가 있어야 쓸 수 있다. demo는 코드도 받고 "코드 없이 시연 보기"도 둔다.
- 코드: 영문 대문자·숫자 6자리, 헷갈리는 글자(0/O, 1/I/L) 없음(31자). 입력은 소문자·공백·하이픈을 정리한다.
  DB에는 `HMAC-SHA256(SESSION_SECRET, "{mode}:{code}")`만 저장(`participation_codes`). 코드는 발급 응답에서 한 번만
  보이고(`Cache-Control: no-store`) 목록·로그에는 나오지 않는다. **SESSION_SECRET을 바꾸면 모든 코드가 무효가 된다.**
- `POST /api/v1/session {code}`: 맞으면 204(본문 없음). 등록된 가구면 가구 세션 쿠키, 등록 전이면 1시간짜리 서명 쿠키
  `onjip_code`(`CODE_PENDING_TTL_S`)를 주고, 이어지는 `POST /households`가 그 코드에 가구를 묶는다(코드 1개 = 가구 1곳).
  틀리면 401. 여러 번 틀리면 429 `RATE_LIMITED`(잠금 방식은 D-019에서 바꿈).
  잠금 횟수는 서버 메모리에만 있어 재시작하면 풀리고, 프록시 뒤에서는 모든 사용자가 같은 IP로 보인다(배포 전 결정 필요).
- live에서 `POST /households`는 등록 전 코드가 없으면 401. live 세션은 `sessions.code_id`가 있어야 유효하다.
  코드 도입 전에 만든 live 가구는 담당자 화면에서 "코드 발급"을 해야 다시 들어갈 수 있다.
- 담당자: `GET /api/v1/admin/codes`(가명 H-NN·행정동·상태 unused/active/none·발급/마지막 사용 시각),
  `POST /api/v1/admin/codes {household?|replaces?}`. 다시 발급하면 이전 코드는 바로 막고 기록은 유지한다.
  **이미 로그인한 기기의 세션은 끊지 않는다**(코드가 유출된 경우에도 유지됨 — 팀 결정 후보).
- live '우리 집'의 "새로 등록하기"는 숨긴다(QA X2의 중복 가구 문제가 코드로 해결됨). demo에서는 그대로.
- 세션이 만료되면 "이용 정보가 만료되었어요" 문구 대신 이 시트로 돌아온다. 같은 코드로 다시 들어가면 기록이 이어진다.
- 마이그레이션 `0003`: `participation_codes` 테이블, `sessions.code_id`.

## D-019 참여 코드 잠금·다시 발급·일괄 발급 (D-018 보완, 2026-10-26)
- **잠금은 DB에, 기기와 IP 두 기준으로.** 틀린 코드는 `login_failures`(마이그레이션 0004)에 한 줄씩 남긴다.
  서버를 다시 시작해도, 서버리스 인스턴스가 여러 개여도 잠금이 유지된다. 키는 기기 id·IP의 HMAC(SESSION_SECRET)이고 원래 값은 저장하지 않는다.
  - 기기: 서명된 쿠키 `onjip_device`(무작위 id, 1년). 5분 안에 5번 틀리면 그 기기만 마지막 실패부터 5분 잠금(`LOGIN_MAX_FAILURES`).
  - IP: 5분 안에 30번(`LOGIN_IP_MAX_FAILURES`). 같은 건물 Wi-Fi·프록시 뒤 이웃은 한 사람이 틀려도 막히지 않고,
    쿠키를 지우며 계속 시도하는 경우는 IP 기준에서 막힌다. 맞는 코드는 그 기기 기록만 지운다.
  - IP는 `FORWARDED_HOPS`(기본 0 = 접속 주소)로 정한다. 프록시 수만큼 X-Forwarded-For의 오른쪽에서 읽어, 클라이언트가 헤더를 꾸며도 무시된다.
    Vercel·Railway처럼 프록시 한 단계 뒤면 1. 플랫폼 환경변수로 분기하지 않는다.
  - 한계: 동시에 들어온 틀린 시도는 기록 전에 각각 통과할 수 있어 몇 번 더 시도될 수 있다(코드 31^6가지라 영향 없음).
    여러 IP에 걸친 분산 시도는 막지 않는다. 오래된 기록(10분 초과)은 새 실패 때 지운다.
- **다시 발급하면 그 가구의 기기를 모두 로그아웃한다.** 코드를 잃어버렸다는 건 다른 사람 손에 있을 수 있다는 뜻이라서다.
  기록은 그대로이고, 새 코드로 들어오면 이어진다. 응답 `AdminCodeIssued.sessions_ended`(끊은 기기 수)를 담당자 화면에 보여 준다.
  확인 문구도 "이 가구에 로그인한 기기는 모두 로그아웃돼요"로 바꿨다.
- **일괄 발급:** `scripts/issue_codes.py --count N [--url 주소]`가 서버와 같은 환경변수(APP_MODE, DATABASE_URL, SESSION_SECRET)로
  등록 전 코드 N개를 만들고 A4 안내문(한 장 4개, 점선 자르기 칸) HTML을 `notices/`(git 제외)에 쓴다. 코드는 화면·로그에 찍지 않고
  안내문 파일에만 있다. 파일을 다 쓴 뒤에만 DB에 반영한다. 인쇄 후 파일은 지운다. 한 번에 최대 500개.

## D-020 Vercel 배포 구조 (demo·live 두 프로젝트, 나중에 Railway로 이전, 2026-10-26)
- **코드 한 벌.** Vercel 전용 파일은 `vercel.json`과 `api/index.py`(기존 `create_app()`을 가져오기만 함) 둘뿐이다. 둘을 지워도 로컬 실행·테스트가 그대로 돈다.
  일반 서버는 `Procfile`(uvicorn)로 띄운다. 코드에서 플랫폼 환경변수(`VERCEL` 등)로 분기하지 않는다.
- **화면도 FastAPI가 준다(요청서의 `public/` 방식에서 바꿈).** `public/`에 둔 정적 파일은 Vercel CDN이 바로 주므로 live의 팀 접근 확인을 거치지 않는다.
  그래서 CDN 출력은 비우고(`outputDirectory: vercel-empty`) 모든 경로를 함수로 보내며, 함수에 `apps/web/dist`를 포함해 FastAPI가 제공한다(`SERVE_STATIC`).
  Railway로 옮길 때와 같은 방식이다. 대가: 정적 파일도 함수 호출이 된다(사용자 수가 적어 감수).
- **live 팀 접근 확인:** `LIVE_ACCESS_PASSWORD`가 있으면 모든 화면과 API 앞에 비밀번호 화면(`/access`, 서버가 주는 최소 HTML)을 둔다.
  맞으면 SESSION_SECRET으로 서명한 쿠키(기본 8시간, 비밀번호를 바꾸면 무효). 틀린 시도는 D-019와 같은 DB 잠금. 담당자 비밀번호·참여 코드와 별개다.
  Hobby 요금제라 Vercel 자체 비밀번호 보호는 쓸 수 없어 앱 수준 제한만 둔다.
- **검색 차단:** `X-Robots-Tag: noindex, nofollow`, `/robots.txt` Disallow, index.html meta 세 곳. **보안 헤더:** nosniff, Referrer-Policy, frame 차단,
  CSP(React 동적 스타일 때문에 style-src만 'unsafe-inline', 인라인 스크립트는 금지).
- **프록시 IP:** uvicorn의 proxy header 자동 해석은 끄고 `FORWARDED_HOPS`(D-019)로만 해석한다. Vercel·Railway 모두 1.
- **함수 지역:** `icn1`(서울).

## D-021 Postgres 전환과 배포 전 마이그레이션 (2026-10-26)
- `DATABASE_URL` 하나로 SQLite(로컬 기본값)와 Postgres를 받는다. `postgres://`·`postgresql://`는 psycopg 3 드라이버 주소로 정규화한다.
  **새 의존성 `psycopg[binary]`** (배포 요청에 따른 추가).
- 서버리스 연결: 작은 풀(기본 1+1), `pool_pre_ping`, 연결·풀 대기 제한시간, prepared statement 비활성(PgBouncer/Neon pooler 호환). Neon은 `-pooler` 주소를 쓴다.
- **서버 시작 시 자동 마이그레이션을 없앴다.** 배포 전에 `scripts/migrate.py`를 실행한다(콜드 스타트마다 DDL이 경합하지 않게).
  스키마가 head가 아니면 DB를 쓰는 요청이 503 "DB 마이그레이션이 필요합니다"로 끝난다. 앱 생성 자체는 DB 연결 없이 성공한다.
- 시험: 기본은 SQLite. `TEST_DATABASE_URL`이 있으면 Postgres의 무작위 schema로 격리해 돈다. Postgres 16에서 전체 317 통과, 빈 DB base→0005, 재실행 무변경.
- DB 주소는 설정 출력·SQL 오류(hide_parameters)·로그에서 가린다(`postgres://` 형태 포함).

## D-022 외부 API 캐시·호출 한도를 DB로 (2026-10-26)
- 서버리스는 인스턴스마다 메모리가 따로라 캐시를 `provider_cache`(마이그레이션 0005)로 옮겼다. provider·mode별, TTL 1시간, 기상청 키에는 격자·기준시각 포함.
  캐시에서 읽어도 원래 `observed_at`·`fetched_at`을 유지하고, 실패·만료 값은 쓰지 않는다(만료 캐시를 최신처럼 주지 않음).
- 같은 키 동시 요청은 짧은 DB lease(30초)로 합친다. 기다리는 요청은 2초 뒤 missing으로 끝난다. 한계: lease를 잡은 함수가 강제 종료되면 그 키가 최대 30초 잠기고,
  DB가 lease보다 오래 멈추면 중복 호출이 날 수 있다(exactly-once 보장 아님). 한 요청의 전체 제한시간(최대 25초)은 lease보다 짧다.
- **에어코리아 하루 호출 한도:** 측정소 탐색·페이지·재시도까지 모두 합쳐 KST 하루 400회(`AIRKOREA_DAILY_CALL_LIMIT`)를 넘으면 새 호출을 멈추고 캐시만 쓴다.
  캐시가 없으면 missing → "미세먼지 정보를 불러오지 못했어요". 호출 **전에** 로그를 예약해 중간에 끊긴 호출도 센다. 기상청도 같은 방식의 선택적 한도가 있다.
- 외부 호출은 `HTTP_TIMEOUT_S`(5초)와 재시도 상한(1회)으로 함수 제한 안에서 끝낸다. 시간 안에 못 끝내면 missing이고 demo 값으로 대체하지 않는다.
- 행정동→측정소 매핑은 기존 `dong_station_mappings` 테이블을 그대로 재사용한다.

## D-023 업로드 필터와 경기기후플랫폼 확인 (2026-10-30)
- **`.vercelignore`(Vercel 관련 세 번째 파일):** Vercel CLI는 `.gitignore`를 따르지 않아 이 파일이 없으면 `.env`를 올린다.
  비밀·로컬 상태(`.env*`, `.vercel/*` 중 `project.json` 제외, DB, `notices/`), 도구 폴더, 테스트·문서를 뺀다.
- **복사본 배포:** 저장소의 권한이 깨진 `.pytest_cache` 때문에 CLI가 EPERM으로 멈춰, `.vercelignore`를 지킨 깨끗한 복사본에서 배포했다.
  폴더를 지우면 저장소에서 바로 배포할 수 있다(docs/deploy/operations.md).
- **경기기후플랫폼:** 키 확보, 사용법은 `docs/vendor/경기기후플랫폼_OpenAPI_확인내용.txt`(공식 기술문서 없음, 실응답으로 확인).
  더위 강도 등급(`rst_thrcf_evl_41`)은 시군별 10단계 상대 등급이고 건물 단위 고해상도라 한 지점 값은 행정동을 대표하지 않는다.
  연동 범위(동 단위 요약 / 무더위쉼터)는 미결정. 그때까지 `NullRegionProvider`를 유지한다.

## D-024 하절기 폭염 대응 4단계 판단 기준 확정 및 live 폭염 판단 금지 해제 (2026-11-02)

근거: 『온집 기획 워크시트 최종본 · Google Sites 디테일 수정안 · 발표자료 재구성 가이드라인』(2026-10-29 확정본,
PM 이현지) 2.1절 및 『온집(On-Jip) 워크시트』 1·2·3 최종본. 경기연구원·교수님·카카오 멘토진 피드백 반영본이다.

### 무엇이 바뀌었나
- **종전:** `config/rules_v0.yaml`은 "개발용 임시 기준값, 검토된 건강 보호 기준이 아님"이었고, AGENTS.md 7항이
  **live에서 폭염·한파 판단을 금지**했다. 냉방 안내는 온도와 무관하게 거주자의 '더워요' 응답으로만 나갔다.
- **확정:** 확정본이 4단계 기준을 숫자로 확정했다. 그 금지를 해제하고 기준을 적용한다
  (`rule_version: rules-v1.0-heat-2026-11-02`).

| 단계 | 조건 | 행동 코드 |
| --- | --- | --- |
| 1 창문 환기 골든타임 | 실내 ≥ `ventilate_indoor_min_c`(26℃) & 외기 ≤ 실내 − `ventilate_temp_margin_c`(1.5℃) & 외기 습도 < `ventilate_humidity_max_pct`(70%) & 강수 없음 & 미세먼지 좋음/보통 | `VENTILATE` |
| 2 열기 유입 사전 차단 | 실내 ≥ 26℃ & 외기 ≥ 실내 + `heat_ingress_margin_c`(1℃) | `BLOCK_HEAT` (신규) |
| 3 필수 냉방 가동 | 자연 환기 불가 & 실내 ≥ `cooling_required_indoor_c`(28℃) | `USE_COOLING` |
| 4 폭염 안전 가드레일 | 실내 ≥ `heat_guardrail_indoor_c`(30℃) | `USE_COOLING`, 냉방 불가 시 `GO_SHELTER` (신규) |

- 환기 임계값은 종전 2.0℃ → **1.5℃**로 좁혔고, 실내 하한 26℃와 외기 습도 70% 조건을 새로 넣었다.

### 우선순위
생명 보호 > 환기 차단 사유(비·먼지·강풍) > 자연 환기 > 필수 냉방 > 열기 차단 순이다.
- **[4단계]는 모든 단계보다 앞선다.** 비가 와도, 외기 자료가 없어도 실내 30℃면 먼저 경고한다.
  실내 온도만으로 위험이 성립하므로 외기 자료 완결성을 요구하지 않는다. 이 단계만 AGENTS.md 3항의
  "확인된 관측만으로 조건 성립" 원칙에서 예외를 둔다(안전 측 예외).
- **[3단계]는 외기 자료가 있어야 한다.** '자연 환기 불가'를 확인해야 성립하므로, 외기 자료가 없으면
  `HOLD_DATA_MISSING`으로 보류한다. 환기가 가능하면 환기가 우선한다(D-012 유지).

### 유지되는 제약
- 기상청 폭염·한파 **특보**는 여전히 미연결이다. 특보를 받은 것처럼 안내하지 않고 화면 문구를 유지한다.
- 화면 공지는 `DEV_RULES`("개발용 규칙") → `HEAT_RULES_V1`("하절기 폭염 대응 4단계 기준으로 안내해요.
  시범 운영 중이에요.")로 바꿨다.
- 정식 로그인·동의 관리(P3) 전에는 실제 주민에게 공개하지 않는다. 확정 기준이라는 것이 임상 검증을
  마쳤다는 뜻은 아니다.

### 확정본대로 하지 못한 것 (근거 데이터 부족)
1. **[2단계]의 '1~2시간 내 고열 도달 예측'**: 기상청 초단기예보(`getUltraSrtFcst`)가 아직 미구현이다.
   지금은 관측된 **현재** 외기가 실내보다 `heat_ingress_margin_c` 이상 높은 경우로만 판단한다.
   일사량도 쓰지 않는다. 예보 연동 후 확정본대로 고도화한다.
2. **[4단계]의 '체감 31℃'**: 체감온도는 실내 습도가 있어야 계산되는데 실내 습도를 측정하지 않는다.
   결측을 추정으로 메우지 않는다(AGENTS.md 3). 실내 30℃만 판단에 쓰고, `heat_guardrail_apparent_c`는
   기준의 근거를 설명할 때 참고값으로만 둔다.
3. **[3단계]의 "오후 ○시까지는 안심하고"**: 종료 시각 예측도 예보가 있어야 한다. 문구에서 뺐다.
4. **무더위쉼터 목록**: `GO_SHELTER` 행동 코드와 안내 문구는 넣었으나 쉼터 위치·에어컨 수·야간/휴일
   개방 정보는 경기기후플랫폼 연동(D-025) 후에 붙는다. 그때까지 `SHELTER_DATA_PENDING` 사유로
   "가까운 쉼터 안내는 준비 중이에요"라고만 말한다.

### 동절기 난방의 지위
확정본은 동절기 한파·난방을 **확장 기능(Could / Phase 2)**으로 내렸다. `heating_is_phase2: true`로 표시하고,
온도만으로 난방을 권하지 않는다. 거주자가 '추워요'를 남기면 종전 체감 기반 보조 규칙으로만 `USE_HEATING`을
안내한다. 행동 코드와 demo `cold_alert` 시나리오는 지우지 않고 남긴다(되돌리기 비용이 크고, 시연에서
계절 확장 로드맵을 보여 주는 데 쓴다).

### 시험
백엔드 317 → 319 통과. 바뀐 시험:
- `test_live_never_infers_alerts` → `test_live_applies_confirmed_heat_rules`로 교체(금지 해제가 의도대로 동작하는지).
- `test_four_stage_thresholds`, `test_humidity_blocks_golden_time`, `test_guardrail_without_cooling_offers_shelter` 신설.
- `test_keep_and_unknown_region`: 실내 28℃·바깥이 더 시원하지 않음은 이제 `KEEP_SETTING`이 아니라 `USE_COOLING`이다.
- `test_rules_v01.py`의 실내 30℃ 사례는 27℃로 내렸다(30℃는 이제 [4단계]가 먼저 잡는다).
- `test_rules_v01.py`의 실내 24℃ 환기 사례는 27℃로 올렸다(24℃는 환기 하한 26℃ 아래라 더 이상 환기를 권하지 않는다).
프론트엔드 88 통과, ruff·eslint·빌드 통과.

## D-025 경기기후플랫폼 연동 범위 확정 (2026-11-02)

D-023에서 미결로 둔 연동 범위를 확정본(2.1절 및 개발 현황 2절)에 따라 **(c) 둘 다**로 결정한다.

1. **더위 강도 등급 레이어** (`rst_thrcf_evl_41`, 시군별 10단계): 건물 단위 고해상도라 한 지점 값이 행정동을
   대표하지 못한다(D-023). **다중 지점 샘플링 후 행정동 단위 요약값**으로 제공한다.
   공식 등급 방향(10이 가장 더움인지)을 경기연구원에 확인하기 전까지 화면에 **'기준 확인 중(참고용)' 배지**를 병기한다.
2. **무더위쉼터 레이어**: 이름, 주소, 에어컨 보유 대수, 야간·휴일 개방 여부. [4단계] 가드레일에서 냉방 가동이
   어려운 가구('하기 어려워요')에 즉시 안내한다.

**구현 상태: 완료 (2026-11-02).** `GgClimateRegionProvider`가 두 레이어를 모두 읽는다.
- 더위 등급: WMS `GetFeatureInfo`로 `GRAY_INDEX`를 읽고, 행정동 대표점 주변 5x5=25 지점을
  샘플링해 **중앙값**으로 요약한다. 등급 범위(1~10) 밖 값과 0은 '값 없음'으로 따로 센다
  (0의 의미가 [미확인]이라 등급으로 쓰지 않는다). 화면은 '기준 확인 중' 배지와 함께
  "주변 25곳 중 N곳 중앙값 (자료 없음 M곳)", "실외 더위 강도예요. 집 안 온도와는 달라요."를 보여 준다.
- 무더위쉼터: WFS `GetFeature`로 확인된 속성만 읽는다(이름·주소·시설 유형·에어컨 수·수용인원·
  야간/휴일 개방·관리기관·전화·좌표·기준일자). Y/N이 아닌 값은 '아니오'로 단정하지 않고 null로 둔다.
  거리순 정렬 후 기본 3곳. `GO_SHELTER` 권고일 때만 홈 화면에 붙인다.
- 래스터는 정적이라 캐시 TTL이 24시간이다(`GGCLIMATE_CACHE_TTL_S`). 호출 한도는 [미확인]이라
  `GGCLIMATE_DAILY_CALL_LIMIT`(기본 0=상한 없음)로 열어 두었다. 시범 동 1~2곳이면 하루 50회 수준이다.
- **지역 열환경은 4단계 판단에 넣지 않는다.** 실외 더위 강도라 세대 실내 상태로 쓸 수 없다(설계서 2.3절).
  화면 참고 정보로만 쓰고, 실패해도 보류를 유발하지 않는다.

**계약 변경 3건** (AGENTS.md "계약 변경 요청"):
1. `RegionProvider.get_context(region: Region)` — dong_code 대신 Region. 샘플링에 좌표가 필요하다.
2. `RegionProvider.get_shelters(region, limit)` 신설.
3. `RegionContext`에 `sample_count` `nodata_count` `summary_method` `value_min` `value_max` 추가,
   `Shelter` 모델 신설. `RegionContextOut`·`HomeResponse.shelters`도 함께 넓혔다.
   `providers/cache.py`의 `set`은 `.values`가 없는 모델도 캐시할 수 있게 일반화했다.

**남은 것:** 키는 로컬 `.env`에만 있고 **Vercel 환경변수에 아직 등록하지 않았다.** 등록 전까지
배포 환경에서는 `NullRegionProvider`가 동작해 "지역 열환경 자료 준비 중"이 그대로 보인다.
실제 응답으로 동작을 확인한 적은 없다(이 환경에 키가 없어 respx 모킹으로만 검증).

경기연구원에 확인할 것: 등급 방향, 기준 시점, 평균복사온도 단위, 값 0의 의미, 호출 한도.

## D-026 체감형 '안심·절약 기록' 리포트와 요금 환산 보류 (2026-11-02)

확정본 0.7절의 세 가지 체감 지표를 `GET /api/v1/report`로 제공하고 '내 기록' 탭 상단에 보여 준다.
교수님 피드백("왜 굳이 이 서비스를 선택하나?")과 카카오 멘토 피드백('체감형 혜택')에 대한 답이다.

기준값은 `config/report_v1.yaml`에만 둔다(`report_version: report-v1.0-2026-11-02`).
새 테이블을 만들지 않고 `recommendations` / `action_events` / `comfort_feedback`에서 계산한다.
마이그레이션이 없다.

| 지표 | 계산 |
| --- | --- |
| [1] 비용 체감 | `VENTILATE` 권고에 '했어요'로 답한 횟수 × `saved_minutes_per_ventilation`(60분) |
| [2] 건강 체감 | `USE_COOLING`·`GO_SHELTER` 권고에 '했어요'로 답한 횟수 × `protected_minutes_per_action`(60분) |
| [3] 쾌적 체감 | 기간 내 '딱 좋아요' 비율과 '더워요 → 딱 좋아요' 전환 횟수 |

집계 범위는 최근 `period_days`(30일), 해당 가구·해당 모드의 기록만이다(AGENTS.md 10).

### 요금 환산은 근거가 확정될 때까지 보여 주지 않는다

확정본은 '예상 절감 전기요금(원)'을 Must로 두었지만, 냉방기 소비전력과 전기요금 단가는 가구·기기·
누진 구간에 따라 크게 달라진다. 검증하지 않은 값으로 "○○원 아꼈어요"를 보여 주면 근거 없는 숫자가
된다. 설계서 2.1절이 인버터 '5%' 주장을 다룬 방식과 같은 판단이다(AGENTS.md 9).

그래서 `tariff_confirmed: false`가 기본이다. 이 상태에서 `saved_won`은 **0이 아니라 null**이고
화면은 '아낀 시간'과 '실천 횟수'까지만 보여 주며 금액 자리에 **'요금 환산 기준 확인 중'**을 띄운다.
더위 강도 등급의 '기준 확인 중' 배지와 같은 방식이다.

팀이 근거를 확정하면 `cooling_power_kw`와 `tariff_won_per_kwh`를 채우고 `tariff_confirmed: true`로
바꾼다. 둘 중 하나라도 비어 있으면 설정 검증이 실패한다. **출처는 이 문서에 적는다.**

### 수치의 성격 (화면에 밝힌다)
모든 값은 거주자의 자기보고('했어요')에 기반한 **추정**이다. 실제로 그 시간 내내 냉방을 껐는지,
실내 온도가 어떻게 변했는지는 측정하지 않는다. 화면에 "남겨 주신 응답으로 계산한 예상값이에요"를
함께 보여 준다. 체감 응답이 없으면 쾌적도를 0%로 단정하지 않고 `comfort_ok_rate`를 null로 둔다.

### 시험
백엔드 `tests/unit/test_report.py` 14건(요금 보류·확정, 지표별 분리, 기간·모드·가구 격리,
응답 없음은 0%가 아님). 프론트엔드 6건(금액 보류 표시, 확정 시 금액, 빈 상태).

## D-027 4단계 시연 시나리오와 demo 지역 열환경 (2026-11-02)

4단계 판단 기준(D-024)을 적용했으나 **demo 모드에서 그 기준을 보여 줄 방법이 없었다.** 기존 시나리오
6종은 [1단계]와 비·미세먼지 차단까지만 닿았고, `heat_alert`는 demo 플래그로 엔진을 우회해 조기
반환한다. 핵심 주장인 4단계가 `onjip-demo.vercel.app`에서 보이지 않는 상태였다.

### 시나리오 4종 추가 (플래그 없이 실제 엔진을 거친다)

| 시나리오 | 실내 / 외기 | 걸리는 단계 | 행동 코드 |
| --- | --- | --- | --- |
| `block_heat` | 27℃ / 31℃ | [2단계] 열기 유입 차단 | `BLOCK_HEAT` |
| `cooling_required` | 28.5℃ / 31℃ | [3단계] 필수 냉방 | `USE_COOLING` |
| `heat_guardrail` | 30.5℃ / 33℃ | [4단계] 가드레일 | `USE_COOLING` |
| `shelter_needed` | 31℃ / 33℃ | [4단계] 쉼터 | `GO_SHELTER` |

위 네 시나리오는 **합성 입력만 주고 판단은 엔진이 한다.** 어느 단계에 걸릴지 시나리오가 정하지 않는다.
기존 `heat_alert`·`cold_alert`의 플래그 경로는 그대로 두되, `heat_alert` 라벨을 "폭염 특보(플래그 시연)"로
바꾸고 설명에 "4단계 판단 기준을 거치지 않습니다"를 명시해 시연에서 혼동하지 않게 했다.

**`DemoFlags.cooling_unavailable` 추가**: [4단계]는 가구의 냉방기 보유 여부로 냉방 권고와 쉼터 안내가
갈린다. `shelter_needed`는 등록 내용과 무관하게 쉼터 분기를 보여 주어야 해서 플래그를 두었다.
`heat_guardrail`은 플래그를 쓰지 않으므로 **냉방기를 '있어요'로 등록한 가구에서만** 냉방 권고가 보인다
(그 분기 자체가 실제 동작이므로 시나리오 설명에 적었다).

### `DemoRegionProvider` 추가

demo는 외부 키 없이 돌아야 하므로 경기기후플랫폼을 호출하지 않는다. 대신 합성 더위 등급과 무더위쉼터
2곳을 준다(`source: "demo"`). 종전에는 demo에서도 "지역 열환경 자료 준비 중"만 나와 완성된 화면을
시연할 수 없었다. **등급 방향은 live와 똑같이 `unconfirmed`로 두어 시연에서도 '기준 확인 중' 배지를
그대로 보여 준다** — 확인되지 않은 기준을 시연에서 확정된 것처럼 설명하지 않기 위해서다.

### `SHELTER_DATA_PENDING` 사유 코드 제거

엔진은 쉼터 목록이 실제로 붙는지 알 수 없다(목록은 라우터가 권고 생성 뒤에 가져온다). 그런데 종전
메시지는 "가까운 쉼터 안내는 준비 중이에요"를 항상 붙여, D-025 연동 후에는 **쉼터 목록이 화면에 떠
있는데 '준비 중'이라고 말하는 모순**이 생겼다. 엔진 메시지와 사유 코드에서 그 단정을 빼고,
목록이 비었을 때만 화면이 '준비 중'을 말하도록 옮겼다(`ShelterList`). 조용히 숨기지는 않는다.

### 시험
백엔드 369 → **374**, 프론트엔드 99 → **101**. `test_six_scenarios` →
`test_demo_scenarios_reach_each_stage`로 바꾸고 새 시나리오 4종을 표에 넣었다.
`test_demo_shows_region_context_and_shelters` 신설(demo가 키 없이도 등급·쉼터 화면을 보여 주는지,
좌표를 화면에 내보내지 않는지).

## D-028 요금 환산을 누진 한계비용으로 (2026-11-03)

D-026에서 보류한 요금 환산을 구현한다. 근거는 팀이 제공한 『에어컨 체감 온도 및 소비 절감 알림
서비스 개발용 환산 알고리즘』 명세다.

### 단순 단가 곱셈을 쓰지 않는 이유

주택용 전기요금은 누진 구조다. **같은 1kWh를 아껴도 가구가 몇 단계에 있느냐에 따라 절감액이
크게 달라진다** (하계 저압 2단계 214.6원 vs 3단계 307.3원, 1.4배). 여기에 기후환경요금·
연료비조정요금·부가세·전력기금이 더해져 실제 체감액은 단가 곱셈보다 약 20% 높다.

온집의 출발점이 "냉방비가 부담되어 참는 가구"이므로, 이 차이를 뭉개면 서비스의 핵심 메시지가
약해진다. 그래서 **한계비용**으로 계산한다.

    절감액 = 요금(실제 사용량 + 아낀 사용량) − 요금(실제 사용량)
    아낀 사용량(kWh) = 평균 소비전력(W) × 아낀 시간(h) ÷ 1000

검산: 하계 저압, 월 320kWh 가구가 50kWh를 더 쓰면 **13,000원**. 단순 계산(50 × 214.6 =
10,730원)보다 21% 높다. `test_kepco.py::test_matches_worked_example` 로 고정했다.

### 요금표는 설정에만 둔다

요금표·세율은 `config/report_v1.yaml` 의 `kepco:` 아래에만 두고 코드에 숫자를 쓰지 않는다
(AGENTS.md 6). 해마다 바뀌므로 `source` 와 `effective_from` 을 **필수 필드**로 두어, 출처 없이는
설정이 통과하지 않게 했다.

### 제공 명세에서 고치거나 확인이 필요한 것

1. **고압 기본요금** — 명세의 참조 코드는 `is_low_voltage` 를 단가에만 적용하고 기본요금은
   저압 값(910/1,600/7,300)을 공유한다. 주택용 고압 기본요금은 저압과 다르다. 설정에서
   `base_fee_low_voltage` / `base_fee_high_voltage` 로 분리하되, **확인 전까지 같은 값을 넣고
   주석으로 표시**했다. 구간을 넘나드는 한계비용에서는 기본요금 점프가 그대로 금액에 들어가므로
   확인이 필요하다.
2. **절사 단위** — 명세 본문은 "원 단위 절사"라 적었으나 참조 코드는 `int(x/10)*10` 으로 10원
   단위 절사를 한다. 한전 청구 관행에 맞는 코드 쪽을 따랐다.
3. **시점 의존 값 3개** — 기후환경요금 9.0원/kWh, 연료비조정 +5.0원/kWh, 전력기금률 3.7%는
   모두 시점에 따라 바뀐다. 설정에 넣고 `source` 에 "한전 공식 요금표 대조 필요"로 적었다.
   연료비조정단가는 음수가 될 수 있어 검증에서 음수를 허용한다.

### 채택한 세 값 (2026-11-03 확정, `tariff_confirmed: true`)

| 값 | 채택 | 성격 |
| --- | --- | --- |
| `contract_type` | `low_voltage` (주택용 저압) | **근거 있음** |
| `cooling_power_w` | 600 | 가정값 — 시범 동 실측으로 교체 |
| `monthly_baseline_kwh` | 280 | 가정값 — 시범 동 실측으로 교체 |

**계약 종류는 추측이 아니다.** 확정본의 시범 동 선정 기준이 비아파트(`NAPT_CNT`)·
비자가(`NOWN_HOUS_CNT`)·20평 미만 소형평형(`PYN_U20_CNT`)이다. 아파트 단일계약(고압)이 아닌
단독·다세대 밀집 지역을 고르겠다는 뜻이므로 저압이 맞다. 시범 동 확정 후 재확인한다.

**나머지 둘은 가정값이며, 의도적으로 보수적인 쪽으로 잡았다.** 절감액을 부풀렸다가 실제 고지서가
다르면 복지 서비스에서 신뢰를 잃는 손해가 훨씬 크다. 그래서 두 값 모두 **과소 계산되는 방향**을
택했다.

- `cooling_power_w: 600` — 20평 미만 소형평형 가구의 벽걸이형 에어컨 기준. 구형 정속형이나
  스탠드형을 쓰는 가구는 이보다 크므로 실제 절감액이 더 크다.
- `monthly_baseline_kwh: 280` — 저소득·소형평형·고령 1~2인 가구 기준으로 하계 1단계 상한
  (300kWh) 바로 아래. 실제 가구가 2단계에 있으면 절감액이 1.7배 과소 계산된다.

온집은 검침값을 수집하지 않아 가구별 실제 사용량을 알 수 없다. 가구에 직접 묻는 것은 고령층
등록 단계를 늘리고 정확한 답을 기대하기도 어렵다. 11주차 현장 실증에서 시범 동 실측값으로
교체한다.

### 이 가정으로 나오는 금액 (하계 저압, 8월)

| 환기 실천 | 아낀 시간 | 아낀 전력 | 절감액 | 누진 단계 |
| --- | --- | --- | --- | --- |
| 5회 | 5시간 | 3.0 kWh | 450원 | 1단계 |
| 10회 | 10시간 | 6.0 kWh | 910원 | 1단계 |
| 20회 | 20시간 | 12.0 kWh | 1,830원 | 1단계 |
| 40회 | 40시간 | 24.0 kWh | 4,870원 | **2단계** |

마지막 줄에서 금액이 뛰는 이유는 누적 사용량이 300kWh를 넘어 2단계로 올라가며 단가(120 →
214.6원)와 기본요금(910 → 1,600원)이 함께 오르기 때문이다. 누진 구조를 한계비용으로 계산해야
하는 이유가 여기서 드러난다.

### 화면에 가정임을 밝힌다
금액을 보여 줄 때 "평균적인 가구 기준으로 계산했어요. 실제 요금은 집마다 달라요."를 함께 띄운다.
`tariff_confirmed: false` 로 되돌리면 금액 자리에 '요금 환산 기준 확인 중'이 다시 나온다.
두 값이 비었는데 `tariff_confirmed: true` 면 설정 검증이 실패한다.

### 함께 넣은 것
`step_index` / `next_step_kwh` — 가구가 지금 몇 단계인지, 다음 구간까지 몇 kWh 남았는지.
명세 4절의 '누진 변곡점 직전 알림'(290kWh 등)에 쓸 수 있으나 **이번 범위에는 화면을 넣지
않았다**. MVP는 하절기 환기·냉방 알림에 집중한다(D-024).

### 시험
`tests/unit/test_kepco.py` 24건(명세 검산, 구간 배분, 하계/비하계 구간 차이, 경계값, 한계비용이
단계에 따라 커지는지, 기본요금 점프 반영, 설정 검증). 백엔드 374 → **399**.

## D-029 환기 습도 조건을 이슬점 비교로 (2026-11-10)

### 무엇이 문제였나

[1단계] 환기 조건은 `외기 상대습도 < 70%`를 봤다. **상대습도는 온도의 함수라 실내와 실외를 직접
비교할 수 없다.** 수증기량이 같아도 공기가 식으면 상대습도는 올라간다. 밤에 외기 습도가 높게
나오는 것은 수증기가 늘어서가 아니라 식어서인 경우가 많다. 그 결과 두 가지가 어긋났다.

| 상황 | 종전 판단 | 실제 |
| --- | --- | --- |
| 외기 20℃/75%, 실내 27℃/60% | 75% ≥ 70%라 환기를 **막음** | 외기 이슬점 15.4℃ < 실내 18.6℃. 열면 시원하고 보송해지는 **골든타임** |
| 외기 26℃/65%, 실내 28℃/40% | 65% < 70%라 환기를 **권함** | 외기 이슬점 18.9℃ > 실내 13.1℃. 열면 **더 끈적해진다** |

### 결정

실내·실외 공기의 수증기량을 **이슬점**으로 바꿔 비교한다. 이슬점은 Magnus 근사식으로 구하고
(`app/psychro.py`), 외기 이슬점이 실내 이슬점보다 `ventilate_dewpoint_margin_c`(℃) 이상 낮을 때만
"바깥 공기가 더 건조하다"고 본다. 외기 값은 기상청 초단기실황의 기온(T1H)·습도(REH)라 **추가 API가
필요 없다.**

**실내 습도를 모르는 가구는 종전 기준을 그대로 쓴다.** 이슬점 비교에는 실내 습도가 필요한데, 지금
대부분의 가구는 온도만 입력한다. 실내 습도를 추정해 채우면 AGENTS.md 3항(결측을 가짜 값으로 바꾸지
않는다)에 어긋나므로, 모르는 가구에는 확정본의 `외기 습도 < 70%`를 유지한다. 즉 이번 변경은
**실내 습도를 입력한 가구에서만 판단이 달라진다.**

| 실내 습도 | 환기 습도 조건 |
| --- | --- |
| 앎 (온습도계 입력) | 외기 이슬점 ≤ 실내 이슬점 − `ventilate_dewpoint_margin_c` |
| 모름 | 외기 습도 < `ventilate_humidity_max_pct` (확정본, 종전과 동일) |

바뀌지 않는 것: 실내 하한(26℃), 온도차(1.5℃), 비·먼지·강풍 차단, 외기 습도 결측 시 환기 미권고,
[4단계] 가드레일의 우선순위. 환기 문구에는 이슬점 비교로 확인된 경우에만 "공기도 더 보송해요"를 붙인다.

### 계약 변경 (AGENTS.md "계약 변경 요청")

1. `IndoorReading.humidity_pct: float | None` 추가 (기본 None).
2. `IndoorIn.humidity_pct` 추가 — 선택, 0 초과 100 이하. `IndoorCreated`·`IndoorOut`에도 같은 필드.
3. `RulesConfig.ventilate_dewpoint_margin_c: float` 추가 (0 이상).
4. `indoor_observations.humidity_pct` 컬럼 추가 — 마이그레이션 **0006**, nullable.
   기존 관측은 NULL로 남는다(0이나 임의 값으로 채우지 않는다).

`rule_version`은 `rules-v1.1-heat-2026-11-10`으로 올린다. 판단 결과가 달라질 수 있으므로 종전 권고와
구분되어야 한다(AGENTS.md 6).

### 가정값 — 팀이 확인해야 할 것

- **`ventilate_dewpoint_margin_c: 1.0`은 근거 있는 확정 기준이 아니라 출발값이다.** 가정용 온습도계의
  오차(상대습도 ±3~5% ≒ 이슬점 약 ±1℃)를 덮도록 잡았다. 오차 범위 안의 차이로 창문을 열라고 했다가
  더 끈적해지는 쪽이, 골든타임을 조금 놓치는 쪽보다 손해가 크다고 보았다(불리한 쪽으로 가정).
  시범 가구 실측으로 조정한다.
- 실내 습도는 아직 **직접 입력**뿐이다. 센서 자동 수집(`source="sensor"`)은 이번 범위가 아니다.

### 화면

집 안 온도 입력 시트에 '습도(%) · 온습도계가 있을 때만' 칸을 추가했다. 선택 입력이며, 비워 두면
요청에 넣지 않는다.

### 시험

`tests/unit/test_dewpoint_gate.py` 16건(이슬점 검산 4, 포화·불가능 값, 위 표의 두 상황, 실내 습도
모를 때 종전 기준 유지, margin 경계, 온도차 조건 유지, 외기 습도 결측, 가드레일 우선),
`tests/integration/test_indoor_humidity.py` 4건(입력·조회 왕복, 불가능 값 422, live 권고 변화,
마이그레이션 0006 승·강). 백엔드 400 → **420**, 프론트 101 → **102**.

## D-030 요금 환산 입력을 가구별로 (2026-11-10)

### 무엇이 문제였나

D-028의 한계비용 산식은 가구마다 다른 답을 낼 수 있는 구조인데, 입력 세 개
(`cooling_power_w` 600 · `monthly_baseline_kwh` 280 · `contract_type` low_voltage)가
`config/report_v1.yaml`에 **전 가구 공통 상수**로 들어 있었다. 그래서 모든 가구가 같은 금액을 봤다.
같은 2시간 냉방도 월 사용량과 기기에 따라 170원에서 1,460원까지 약 8배 벌어지므로, 가구별로
다른 척하는 단일 숫자였다.

### 결정

세 값을 가구가 **선택 입력**할 수 있게 하고, 입력한 가구는 그 값으로 계산한다. 입력하지 않은
값은 종전 가정값을 그대로 쓴다. 그리고 **금액이 무엇을 기준으로 계산됐는지 화면에 밝힌다.**

| `tariff_basis` | 뜻 | 화면 문구 |
| --- | --- | --- |
| `household` | 월 사용량·소비전력 모두 가구 입력 | "입력하신 지난달 사용량과 에어컨 소비전력으로 계산했어요" |
| `partial` | 둘 중 하나만 입력 | "입력하신 값과 평균적인 가구 기준을 함께 써서 계산했어요" |
| `assumed` | 둘 다 가정값 | "평균적인 가구 기준으로 계산했어요" (종전과 동일) |

- 계약 종류만 입력한 것은 `household`로 치지 않는다. 금액을 크게 좌우하는 두 값이 기준이다.
- `tariff_confirmed: false`면 가구가 값을 입력해도 금액을 내지 않는다. 요금표 자체의 확인 여부는
  가구 입력과 별개다.
- 가정값이 섞인 금액 아래에는 '우리 집 값으로 계산하기' 버튼을 두어 입력 화면으로 잇는다.

### 값의 의미가 달라지는 점

가정값 `monthly_baseline_kwh`는 "냉방을 **제외한** 월 사용량"이었다. 가구가 입력하는 값은 고지서의
"지난달 **전체** 사용량"이다. 한계비용은 '지금 사용량 위치에서 조금 더 썼을 때의 추가 요금'이므로
전체 사용량이 산식(D-028 `요금(실제 사용량 + 아낀 사용량) − 요금(실제 사용량)`)에 더 맞다.
다만 **지난달 값으로 이번 달을 계산하는 것**이므로 계절이 바뀌는 달에는 어긋날 수 있다. 화면
문구에 "실제 요금과는 다를 수 있어요"를 유지한다.

### AGENTS.md 6항과의 관계

6항("기준값은 config에만")은 **판단 임계값**에 대한 규칙이다. 26·28·30℃ 같은 값은 계속
config에만 둔다. "이 집 에어컨이 몇 W인가"는 가구마다 다른 **가구 속성**이므로 DB가 맞는 자리다.
config의 세 값은 지우지 않고 '입력이 없을 때의 가정값'으로 남긴다.

### 계약 변경 (AGENTS.md "계약 변경 요청")

1. `HouseholdIn` / `HouseholdPatch` / `HouseholdOut` 에 `monthly_usage_kwh`, `cooling_power_w`,
   `contract_type` 추가. 모두 선택이며 null = 모름.
2. `HouseholdPatch`에서 이 세 필드는 **explicit null이 '모름으로 되돌리기'**다. 다른 항목의 모름은
   종전대로 `"unknown"`만 받는다.
3. `ReportOut.tariff_basis` 추가 (금액이 없으면 null).
4. `households` 테이블에 컬럼 3개 — 마이그레이션 **0007**, 전부 nullable. 기존 가구에 가정값을
   써 넣지 않는다(모름과 입력을 구분해야 하므로).

입력 범위(`monthly_usage_kwh` 0 초과 3000 이하, `cooling_power_w` 0 초과 10000 이하)는 판단 기준이
아니라 오입력을 거르는 검증이다. 예를 들어 요금(원)을 kWh 칸에 넣는 실수를 막는다.

### 화면

'우리 집'에 '전기요금 계산 기준' 줄을 추가했다. 누르면 세 칸짜리 시트가 열린다. 가입 단계에는
넣지 않았다 — 가입 문항이 4개에서 7개로 늘면 처음 들어오는 사람에게 부담이고, 이 값들은 기록
화면에서 금액을 본 뒤에 입력할 이유가 생기기 때문이다. **가입 문항에는 넣지 않고 가입 이후에
입력받는 것으로 확정했다**(2026-11-10, PM 결정).

### 이번에 하지 않은 것

- **요금(원)으로 입력해 kWh를 역산하는 기능.** 청구액 함수가 사용량에 대해 단조증가라 이분탐색으로
  역산할 수 있지만, 어느 달 요금표를 적용할지(하계/비하계)를 함께 물어야 해서 이번 범위에서 뺐다.
- 냉방기 **유형별 기본 소비전력**(벽걸이·스탠드 등). 유형별 값의 출처가 없어 직접 입력만 받는다.
- `tariff_confirmed`를 false로 되돌릴지는 결정하지 않았다(팀 미결 사항).

### 시험

`tests/unit/test_report.py` +7건(가정값 기준, 가구 입력 반영, 하나만 입력, 계약 종류, 미확정 요금표),
`tests/integration/test_household_tariff_inputs.py` 12건(선택 입력, 등록 시 입력, 부분 수정,
null 되돌리기, 불가능 값 422, 리포트 반영, 마이그레이션 0007 승·강).
백엔드 420 → **438**, 프론트 102 → **107**.
