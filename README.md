# 온집 (On-Jip)

**폭염 속 냉방비 부담으로 '켤까 말까' 망설이는 실질적 에너지 취약계층을 위한,
실내 열 축적 추정 기반 창문 환기·필수 냉방 의사결정 알림 서비스**

누구에게나 유용한 앱이 아니라, **비용 때문에 냉방 결정이 막힌 사람에게** '지금은 창문만 열어도 되는 근거'와
'지금은 건강을 위해 꼭 켜야 하는 근거'를 알려주는 체감형 기후적응 서비스입니다.

온집은 고가의 실내 센서가 없는 집에서도 실시간 기상·대기질 자료와 건물 정보, 거주자의 3단계 체감 응답을 결합해
시간대별 실내 온도를 추정하고, **하절기 폭염 대응 4단계 행동 기준**으로 지금 할 일을 쉬운 말로 안내합니다.

> **운영 범위.** 안내 기준(`config/rules_v0.yaml`)은 2026-10-29 확정본의 4단계 기준입니다([D-024](docs/DECISIONS.md)).
> 다만 확정 기준이라는 것이 임상 검증을 마쳤다는 뜻은 아닙니다. 기상청 폭염·한파 **특보는 아직 연결되지 않았고**,
> 정식 로그인·동의 관리(P3) 전에는 실제 주민에게 공개하지 않습니다. 현재는 팀 내부·시범 동 운영용입니다.

## 핵심 대상 (이원화)

- **핵심 대상 (행동 기준)**: 여름철 냉방비가 부담되어 건강이 걱정될 만큼 더위를 참아본 경험이 있는 사람.
  행정 명단 등록 여부나 법적 수급 기준과 무관하게, 소득 기준 경계선에 걸려 지원받지 못하는
  **복지 사각지대 가구를 모두 포괄**합니다.
- **우선 접근 대상 (순서 기준)**: 고령층 전체를 막연히 타깃으로 잡는 것이 아니라, 경기연구원 폭염 데이터와
  경기도 민간데이터로 선정한 **시범 행정동 내 거주형 고령층** 중 냉방을 참는 가구부터 찾아갑니다.

## 4단계 행동 판단 기준

기준값은 모두 [`config/rules_v0.yaml`](config/rules_v0.yaml)에만 있습니다.

| 단계 | 판단 | 조건 | 안내 |
| --- | --- | --- | --- |
| 1 | 창문 환기 골든타임 | 실내 추정 ≥ 26℃ · 외기 ≤ 실내 − 1.5℃ · 외기 습도 < 70% · 강수 없음 · 미세먼지 좋음/보통 | "바깥이 집 안보다 ○℃ 시원해요. 창문을 열어 요금 걱정 없이 열기를 식혀 보세요" |
| 2 | 열기 유입 사전 차단 | 실내 추정 ≥ 26℃ · 외기가 실내보다 1℃ 이상 높음 | "창문을 닫고 커튼을 쳐서 열기를 막아 주세요" |
| 3 | 필수 냉방 가동 | 자연 환기 불가 · 실내 추정 ≥ 28℃ (주의 임계선) | "지금은 참지 말고 냉방을 켜 주세요" |
| 4 | 폭염 안전 가드레일 | 실내 추정 ≥ 30℃ (위험 임계선) | 절감보다 **생명 보호 최우선** 경고. 냉방이 어려우면 무더위쉼터 안내 |

4단계는 실내 온도만으로 위험이 성립하므로 **외기 자료가 없어도 판단**합니다. 나머지 단계는 확인된 관측만으로
조건을 성립시킵니다(결측을 '좋음'으로 바꾸지 않습니다).

## 주요 기능

- **가구 등록**: 행정동 검색(경기도 읍면동 602곳), 냉난방 기기와 주거 정보 4단계 입력
- **지금 안내**: 환기 / 열기 차단 / 창문 닫기 / 냉방 / 무더위쉼터 / 난방 / 설정 유지 / 체감 확인 / 자료 부족 보류
- **근거 표시**: 기온·습도·강수·풍속(기상청), PM10·PM2.5(에어코리아), 측정소와 관측 시각, 오래된 자료(stale)와 자료 없음(missing) 구분
- **무센서 열응답 학습**: "했어요 / 하기 어려워요(사유)"와 "더워요 / 딱 좋아요 / 추워요" 원터치 응답으로 집별 열응답을 보정
- **체감형 '안심·절약 기록'**: 환기로 아낀 시간·건강 보호 시간·쾌적 전환을 '내 기록' 탭에서 확인
- **우리 동네 더위 강도**: 경기기후플랫폼 등급을 여러 지점 중앙값으로 요약 (실외 기준, '기준 확인 중' 배지 병기)
- **내 기록 / 담당자 요약**: 가구별 기록, 담당자용 오늘 집계와 참여 코드 발급
- **두 가지 모드**: `demo`(시연 시나리오 10종 — 4단계 전부 시연 가능, 외부 키 불필요) / `live`(실제 공공 API, 참여 코드 필요)

## 상태

| 항목 | 상태 |
| --- | --- |
| 하절기 4단계 판단 기준 | **확정 적용됨** (D-024, 환기 습도 조건은 D-029로 이슬점 비교. `rules-v1.1-heat-2026-11-10`) |
| 기상청 초단기실황 | 실제 연동됨 |
| 기상청 초단기예보 | **구현됨**, 실제 응답 대조 전 (D-032). 앞으로 6시간 예보 — 4단계 판단에는 쓰지 않음 |
| 에어코리아 대기오염·측정소 | 실제 연동됨 (행정동 → 근접 측정소 매핑) |
| 경기기후플랫폼 | **구현됨**, 배포 환경변수 등록 전 (D-025). 더위 등급 25지점 샘플링 요약 + 무더위쉼터 ([확인 내용](docs/vendor/경기기후플랫폼_OpenAPI_확인내용.txt)) |
| 무더위쉼터 안내 | **구현됨** — `GO_SHELTER` 권고 시 인근 쉼터(에어컨 수·야간/휴일 개방·전화) 안내 |
| 기상청 폭염·한파 특보 | 미연결 |
| 체감형 '안심·절약 기록' 리포트 | **구현됨** (D-026). 요금은 한전 누진 한계비용으로 환산 (D-028) |
| 알림(Web Push) | **구현됨**, 배포 환경변수·GitHub Secret 등록 전 (D-031). 할 일이 바뀔 때만 발송. 실제 기기 도착은 배포 후 확인 필요 ([설정 방법](docs/deploy/env.md)) |
| 배포 | Vercel `onjip-demo`(공개 시연) / `onjip-live`(팀 접근 비밀번호 + 참여 코드) |

## 범위 밖 (확장 기능 / Phase 2)

MVP는 **하절기 폭염 대응(창문 환기·필수 냉방 알림 + 체감형 리포트)에 집중**합니다. 아래는 검증 후 추진합니다.

1. 동의 기반 '명단 밖 사각지대' 발굴 및 주민센터·복지관 안부 확인 연계
2. 인버터/정속형 기기별 세부 전력 비교(외출 30분 vs 90분)
3. 동절기 한파·난방 확장(개별/지역난방 1~2℃ 조절, 18℃ 안전 가드레일)
4. SmartThings 스마트 가전 자동 제어 연동

자세한 체크리스트는 [docs/STATUS.md](docs/STATUS.md), 설계 판단은 [docs/DECISIONS.md](docs/DECISIONS.md)에 있습니다.

## 기술 구성

```text
apps/web/            React + TypeScript + Vite 화면 (/start /setup /home /history /settings /admin)
services/api/app/    FastAPI 백엔드
  domain/            API·환경값·추천 계약(Pydantic)
  providers/         기상청·에어코리아·경기기후 어댑터, DB 공유 캐시와 일일 호출 한도
  rules/             4단계 행동 판단 엔진 v1.0 (기준값은 config/rules_v0.yaml에만 있음)
  routers/           가구·홈·기록·담당자·참여 코드·접근 제한·demo 시나리오
migrations/          Alembic 마이그레이션 (SQLite / PostgreSQL)
config/              rules_v0.yaml (4단계 임계값), report_v1.yaml (안심·절약 기록 기준)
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
| `GGCLIMATE_API_KEY` | live 선택 | 경기기후플랫폼 Open API 키. 없으면 '지역 열환경 자료 준비 중' 유지 |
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
