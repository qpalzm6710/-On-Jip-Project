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
