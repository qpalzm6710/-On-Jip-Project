# 온집(On-Jip) 인수인계 — 2026-11-14 세션

> 저장소: https://github.com/qpalzm6710/-On-Jip-Project
> 작업 브랜치: `feature/mvp-public-info` (이 문서가 있는 곳)
> 시험: 백엔드 602 passed, 프론트엔드 139 passed (2026-11-14, Windows에서는 `test_dong_grid` 1건 제외 — 아래 6절)
> 이전 인수인계(2026-11-10, D-024~D-028, 배포·Vercel 상세): `docs/handoff` 브랜치의 `docs/HANDOFF.md`

---

## 0. 새 세션에서 가장 먼저 할 일

1. `AGENTS.md`(절대 규칙 10개)와 이 문서를 읽는다.
2. `docs/DECISIONS.md`의 **D-029 ~ D-039**를 읽는다. 특히 D-035(공공 정보 서비스 전환)와 D-036(습도 없으면 창문 판단 보류).
3. 사용자에게 아래 2절 "남은 일" 1~3번이 끝났는지 묻는다. 끝났으면 PR·머지를 진행한다.

사용자는 **터미널·Vercel 경험이 거의 없다.** 명령은 복사해서 붙여넣을 수 있게 한 줄씩, 쉬운 한국어로 안내한다.
경로 자리표시자를 한글로 쓰면 그대로 타이핑하므로 실제 경로를 적어 준다.

---

## 1. 이번 세션에서 한 일

### 1.1 방향 전환 — 공공 정보 서비스 (팀 결정 2026-11-14)

팀 조사 ZIP(「온집_팀원추가의견_취합_20261111」, 「실현가능 대안 정리」 오서영·문준용)으로 보상 재원 세 가지가 모두
막힌 것이 확인됐다. 기회소득은 2026년 8월 지급 중단, 무인세탁소는 사장님들 거절 의견, 제습기 구독은 1인 가구에 불리
(LG 3~6년 계약, 6년 총액이 일시불의 1.9~2.9배). 리워드 광고는 사용자 수십만 명이 필요하다.

회의 안건 C1~C8에 대한 사용자 결정:

| 안건 | 결정 |
| --- | --- |
| C1·C2·C3·C8 보상·수익 | **공공 정보 서비스.** 포인트·쿠폰·구독 할인 없음. 기존 제도 안내 + 무료 정보 기능. 운영비는 공모·공공 협력 |
| C5 실내 데이터 | **혼합.** 온습도계 실측, 또는 룸콘·에어컨 표시 온도 + 끈적함 체감. 습도 없으면 창문 판단 보류 |
| C6 알림 | **바깥 날씨 기반만 자동.** 집 안 값이 필요한 알림은 입력 직후에만 |
| C7 경기기후플랫폼 | **수원 장안구 창 일조 넣기.** 건물 자료 + 층·창 방향 입력 |
| C4 타깃 서술 | 정하지 않음 (기획안 문구 문제, 코드 영향 없음) |

> 2026-11-10에 검토한 "광고 기반 리워드 모델"은 위 결정으로 **폐기**됐다(claude.ai 문서 상단에 폐기 표시).

### 1.2 코드 (커밋 `c6d816a`, 브랜치 `feature/mvp-public-info`)

| 결정 | 내용 | DB |
| --- | --- | --- |
| D-035 | 뽀송 캐시 삭제. 4단계 '했어요'는 `action_events`, 생활 카드 '했어요'는 새 표 `living_card_events`(카드별 하루 1회). 버튼은 `living_v1.yaml`의 `respondable_cards` | **0010** |
| D-036 | `IndoorIn.method`(thermometer/display), `stickiness`(dry/ok/sticky). 습도 모르면 `INDOOR_HUMIDITY_UNKNOWN`으로 환기 보류. `rules-v1.2-heat-2026-11-14` | **0011** |
| D-037 | `config/benefits_v1.yaml` 제도 6가지, `GET /api/v1/benefits`, 안전 안내 중 `HomeResponse.safety_benefit`(경기 기후보험 청구). 전기요금 제도는 "따로 낸다" 가구만 | 0011 |
| D-038 | `sunlight.py`(NOAA 태양 위치 + 건물 그림자), `data/reference/suwon_jangan_buildings.json.gz`(장안구 18,025동), `POST /buildings/lookup`, `GET /sunlight`. 높이 0은 미상 처리 | 0011 |
| D-039 | `notify_v1.yaml`의 `living_push_cards` — 생활 카드를 카드별 하루 1회 푸시, 상한·방해 금지 공유 | 없음 |

화면: 제도 안내 탭(하단 4번째), 가입 5단계 "전기요금을 따로 내나요?", 설정의 '우리 집 창 일조' 시트(위치로 건물 찾기 —
위치는 저장하지 않음), 집 안 입력 시트의 온습도계/표시값 선택과 끈적함 칩, 습도 보류 안내 줄.

### 1.3 문서 (claude.ai, 팀 공유용)

| 문서 | 링크 | 상태 |
| --- | --- | --- |
| 온집 판단 근거표 (멘토 중간 피드백 대응) | https://claude.ai/artifact/TzZvt4YYELd9ZMJvugtZD2 | 완성. 판단 13가지 × 데이터·기준·성격, 경기연구원 요청안, 매일 열 이유, 검증 계획 |
| 온집 광고 기반 리워드 사업 모델 | https://claude.ai/artifact/9gP3bzqeo5Xh2cTiGzKaWN | **폐기** (참고용) |

멘토 중간 피드백(2026-11-14): 기능 추가보다 지금 기능을 근거 있게 구체화할 것 / 매일 쓰게 할 유익·흥미 기능 필요 /
목적은 실내 온도 추정이 아니라 **판단 제공** — "어떤 판단을, 어떤 근거(기상청·경기연구원·경기기후플랫폼)로" 주는지 구체화.
경기연구원 실장님은 필요한 데이터를 가공해 주실 수 있다고 하셨다.

---

## 2. 남은 일 (순서대로)

| # | 할 일 | 누가 | 비고 |
| --- | --- | --- | --- |
| 1 | GitHub CLI 설치·로그인 (`winget install GitHub.cli` → 새 창 → `gh auth login --web -h github.com -p https`) | 사용자 | 이 PC에 `gh`가 없다. Claude가 git 자격 증명에서 토큰을 꺼내 쓰는 것은 보안 정책상 막혀 있다 |
| 2 | **운영 DB 마이그레이션** — 성공 시 `revision: 0005 -> 0011` | 사용자 | 아래 명령. DB 주소는 비밀이므로 대화창에 붙여넣지 않게 안내 |
| 3 | PR 생성·머지 | Claude | 아래 2.1 순서. **반드시 2번 다음에** (main 푸시 = Vercel 자동 배포, DB가 먼저 올라가 있어야 503이 안 난다) |
| 4 | Vercel `onjip-live`의 `DATABASE_URL` 값 수정 → Redeploy | 사용자 | 이전 인수인계 7.4절. 아직 500 에러 상태일 수 있다 |
| 5 | Vercel 환경변수 확인: `POINTS_PATH` 있으면 지워도 됨(무시됨). 새 변수는 모두 기본값이라 추가 불필요 | 사용자 | `docs/deploy/env.md` |
| 6 | 「오늘 우리 집 시간표」 구현 여부 결정 | 팀 | 근거표 "매일 열 이유" 절. 기상청 단기예보(getVilageFcst) 연동이 필요 |
| 7 | 경기연구원 실장님께 가공 데이터 요청 발송 | PM | 근거표 "경기연구원 요청안" 7건, 1순위 = 건물별 단열 수준 |
| 8 | 11~12월 실측 검증 6건 | 팀 | 근거표 "근거 검증 계획" |
| 9 | Neon DB 비밀번호 교체 (P3 전) | 사용자 | 이전 인수인계 8.1절 |

마이그레이션 명령 (PowerShell, 한 줄씩):

```
cd "C:\Users\qpalz\Desktop\고려대 2026\AI 소비자행동 사회혁신 프로젝트\프로젝트\확정 아이디어\on-jip"
git checkout feature/mvp-public-info
$env:APP_MODE='live'; $env:DATABASE_URL='여기에_Neon_주소'
uv run python scripts/migrate.py
```

`APP_MODE`가 없으면 실패한다. 실패 메시지는 일부러 자세한 내용을 숨긴다(주소·비밀번호 노출 방지).

### 2.1 PR·머지 순서

브랜치가 아래처럼 **차례로 쌓여 있다.** 각 브랜치는 앞 브랜치를 포함한다. main 기준 아직 머지되지 않았다.

```
main(ee1719c)
 └ feature/dewpoint-vent-gate       D-029  (마이그레이션 0006)
    └ feature/household-tariff-inputs D-030 (0007)
       └ feature/web-push            D-031  (0008)
          └ feature/kma-forecast     D-032
             └ feature/living-cards  D-033
                └ feature/points     D-034  (0009)
                   └ feature/mvp-public-info D-035~D-039 (0010, 0011)  ← 최종
docs/handoff (별도, 문서만)
```

열린 PR 목록은 확인하지 못했다(`gh` 없음, 저장소 비공개). 진행 방법은 둘 중 하나로 사용자와 정한다.

- **A. 한 번에:** `feature/mvp-public-info` → `main` PR 하나로 머지 (커밋 9개가 같이 들어감 — 이 문서 커밋 포함, 가장 단순)
- **B. 차례로:** 위 순서대로 PR을 만들고 하나씩 머지

`gh pr create`는 GraphQL이 막혀 실패한 적이 있다. REST로 만든다:
`gh api --method POST repos/qpalzm6710/-on-jip-project/pulls --input <json파일>`

---

## 3. 꼭 지킬 원칙 (이번 세션에서 더한 것 포함)

- `AGENTS.md` 3·6·7·9 (결측을 좋음으로 바꾸지 않기, 기준값은 config에만, 특보 미연결 표시, 확인한 필드만).
- **커밋 정책:** `AGENTS.md`는 "커밋하지 않는다"이지만 사용자가 요청하면 브랜치 → 커밋 → PR → 머지로 진행해 왔다.
  요청 없이 임의로 커밋하지 않는다. 이 저장소의 git 작성자는 로컬 설정 `qpalzm6710`.
- **습도를 추정하지 않는다.** 끈적함은 기록·표시용이지 습도가 아니다.
- **대상 여부를 판정하지 않는다.** 제도 안내는 문의처를 알려 줄 뿐, 소득·수급 여부를 묻지 않는다.
- **위치를 저장하지 않는다.** 건물 찾기는 POST 본문으로 받고 건물 ID만 저장한다.
- 위험 구간(4단계)에서는 생활 카드·절약 이야기를 하지 않는다(경기 기후보험 청구 안내만 붙는다).

---

## 4. 확인하지 못한 것 (TODO)

- 탄소중립포인트 누리집 주소 `cpoint.or.kr` — 팀 조사 문서에 없던 값. 공식 확인 필요.
- 경기 기후보험 2027년 4월 이후 보장 유지 여부(콜센터 02-2078-4548), 2027 에너지효율개선사업 접수 시기(1670-7653).
- 룸콘·에어컨 표시 온도의 오차, 입력 1회의 유효 시간(지금은 온습도계와 같은 180분).
- 일조 계산의 정확도(장안구 10곳 사진 대조), 결로 표면온도 계수 0.6.
- 실제 기기 Web Push 도착(배포 후), 기상청 초단기예보 실제 응답(D-032는 명세 기준 구현).
- 「설명력 30%」 논문 원문, 「40시간 4,000원」 원본 자료.

---

## 5. 자주 쓰는 명령

```
uv run pytest -q                       # 백엔드
uv run ruff check ; uv run ruff format # 린트
cd apps/web ; npx vitest run ; npm run lint ; npx tsc --noEmit   # 프론트
uv run python scripts/export_openapi.py ; cd apps/web ; npm run types   # domain/api.py 바꾸면 필수
uv run python scripts/build_suwon_buildings.py <suwon_buildings.geojson>  # 건물 자료 다시 만들기
```

---

## 6. 알아 둘 것

- Windows에서 `tests/unit/test_dong_grid.py::test_full_workbook_matches_csv_and_preserves_source` 1건은 git의 줄바꿈(CRLF)
  변환 때문에 실패한다. `main`에서도 같다. 코드 문제가 아니다.
- `apps/web/src/contracts.ts`를 다시 생성하면 `TariffContract`·`TariffBasis` 별칭이 사라지고 `ReportOut` 일부 필드가
  선택값이 된다. 생성기 출력 방식 때문이며(이번 변경과 무관, `main` 코드로 재생성해도 OpenAPI는 같다) 프론트에서 보정해 두었다.
- 수원 공간자료 원본(116MB GeoJSON)은 저장소에 넣지 않았다. 팀 ZIP의 `02_팀원별_의견·자료/류한서/수원_장안구_공간자료.zip`에 있다.

---

## 7. 새 세션 첫 메시지 예시

```
저장소 github.com/qpalzm6710/-On-Jip-Project 의 feature/mvp-public-info 브랜치를 받아서
docs/HANDOFF.md 를 읽고 이어서 작업해줘.
gh 로그인과 운영 DB 마이그레이션(0005 -> 0011)은 끝냈어. PR 머지부터 진행해줘.
```
