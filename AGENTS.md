# 온집 P0 작업 에이전트 공통 지침

기준: `docs/On-Jip_전체프로젝트_설계서_v1.3.md` 19절(최우선), 4.2, 6.4~6.5, 13, 14, 24절.
마스터가 고정한 계약: `services/api/app/domain/*`, `services/api/app/providers/base.py`,
`services/api/app/rules/config.py`의 필드명, 각 stub 파일의 함수 시그니처, `docs/openapi_p0.json`.
계약은 수정하지 말고 필요하면 보고서에 "계약 변경 요청"으로 적는다.

## 절대 규칙
1. API 키는 서버 환경변수로만 읽는다. 키를 코드·로그·응답·프론트엔드 번들·테스트 fixture·커밋에 넣지 않는다. 오류 로그에서도 `serviceKey` 쿼리 값을 가린다.
2. `APP_MODE`(`demo`|`live`)는 서버 시작 시 환경변수로만 정한다. 값이 없거나 잘못되면 서버를 시작하지 않는다. 브라우저 요청으로 모드를 바꿀 수 없다. demo 시나리오 주입 API는 demo 모드에서만 존재한다.
3. live 호출 실패·빈 값·`-` 값은 `missing`, 관측 시각이 최신성 기준을 넘으면 `stale`이다. 가짜 값이나 demo 값으로 대체하지 않는다. 결측을 0이나 '좋음'으로 바꾸지 않는다.
4. 모든 환경값은 `value, unit, source, observed_at, fetched_at, quality, mode`를 가진다. 캐시에서 읽어도 원래 `observed_at`·`fetched_at`을 유지한다. 내부 시각은 UTC, 화면 표시는 Asia/Seoul.
5. 추천은 생성 당시 `environment_snapshots` ID를 참조하고, 이후 갱신이 과거 추천 근거를 덮어쓰지 않는다.
6. 규칙 v0의 기준값은 `config/rules_v0.yaml`에만 두고 코드에 숫자를 쓰지 않는다. 결과에 `rule_version`을 저장한다. 이 규칙은 개발용이며 건강 보호 정책이 아니다.
7. live 모드에서는 폭염·한파 판단을 하지 않고, 화면에 "폭염·한파 특보 정보는 아직 연결되지 않았습니다"와 "개발용 규칙" 표시를 유지한다.
8. 실내 정보가 없으면 실내 온도를 표시하지 않는다. 행정동 '모름'을 임의 지역으로 바꾸지 않는다.
9. 외부 API의 필드명·파라미터는 첨부 기술문서(`docs/vendor/*.txt`)와 실제 응답으로 확인한 것만 쓴다. 확인하지 못한 필드는 추측하지 말고 TODO와 함께 보고한다.
10. 다른 가구의 기록은 세션 없이 조회할 수 없다. 응답 저장은 idempotency key로 중복을 막는다.

## 개발 환경
- Python 3.12 + uv. 의존성은 `pyproject.toml`/`uv.lock`에 고정되어 있다. 새 의존성을 추가하지 말고 필요하면 요청한다.
- 테스트: `uv run pytest` (pythonpath=services/api). 린트: `uv run ruff check` / `uv run ruff format`.
- 외부 네트워크 호출을 테스트에서 하지 않는다(respx로 모킹). 실제 키는 이 환경에 없다.
- git 커밋은 하지 않는다. 마스터가 검토 후 커밋한다.
