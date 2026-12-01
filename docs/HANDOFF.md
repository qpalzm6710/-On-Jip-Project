# 시온(Si°n, 구 온집 On-Jip) 인수인계

> 저장소: https://github.com/qpalzm6710/-On-Jip-Project
> 갱신: 2026-11-29. 아래 "0. 지금 상태(2026-11-29)"가 최신이다. 그 아래 1~7절은 2026-11-15판 그대로이며 일부는 지난 내용이다.

---

## 0-1. 2026-12-01 발표·시연 고도화 및 미완성 항목 마무리

- **발표 시연: 같은 시각, 두 집의 판단과 알림 (D-076).** 비교 화면은 서비스에 넣지 않는다. 실제 서비스로 보인다.
  1. 시연 서버의 DB가 0018까지 올라가 있는지 먼저 확인한다(안 돼 있으면 가입이 500으로 실패한다, 2026-12-01 확인).
  2. 폰(또는 브라우저 창) 두 개에서 시연 모드로 각각 가입하고 가구를 등록한다.
     - A집: 아파트 · 15층 · 남향 · 준공 1990년 이전(구간 A) · 최상층 '예'
     - B집: 아파트 · 8층 · 북향 · 준공 2018년 이후(구간 E) · 최상층 '아니요'
  3. 두 가구 모두 시연 장면을 **'추정으로 환기 안내'**로 고른다.
  4. 홈: A집 '창문을 열어 환기해 보세요', B집 '덥거나 추운지 알려 주세요' + '집 안 온도를 한 번 재 주세요'.
  5. 알림(두 폰 모두 알림 켜기): A집은 판단이 환기로 바뀔 때 '[시연] 창문을 열어 환기해 보세요'를 받는다.
     B집은 행동 알림이 없고, 12~20시에는 '집 안 온도를 한 번 재 주세요'를 받는다. 알림은 15분마다 도는 tick 이 보낸다
     (GitHub Actions `notify-tick` 의 `ONJIP_DEMO_URL` 이 시연 서버를 가리켜야 한다). 22:30~07:00 은 방해 금지 시간이라 오지 않는다.
- **담당자용 익명 체감 집계 (`GET /api/v1/admin/thermal-insights`, D-077):**
  - 담당자 로그인 필수(화면은 아직 없고 API만 있다). 주거유형×준공연대로 묶어 체감 응답을 센다. 가구 식별자는 응답에 없다.
  - 가구가 `INSIGHT_MIN_HOUSEHOLDS`(기본 5)보다 적은 묶음은 숫자를 숨기고 숨긴 묶음 수만 알린다.
  - 준공연대는 추정과 같은 순서(연결 건물의 사용승인연도 → 직접 넣은 연도·구간)로 정한다.
  - 응답한 가구만 모은 값이라 지역 대표성은 없다(응답에 함께 적는다).
- **방해 금지 시간 (D-078):** 기본 22:30~다음 날 07:00. 마이 → 알림 설정에서 켜기·끄기와 시작·끝 시각(10분 단위)을 바꾸고
  '시간 저장'을 누르면 바뀐다. '기본 시간으로'로 되돌릴 수 있다. 위험 안내는 이 시간에도 간다. 새 DB 칸은 없다(0014에 이미 있음).
- **미완성·불일치 항목 수정:**
  - `MyView.tsx`·`SettingsPage.tsx`: D-068로 서버에 저장되는 `built_year`·`built_era`·`is_top_floor`가 여전히 `localStorage` 전용('이 기기에만 저장')으로 표시되던 불일치 수정.
  - `apps/web/src/onjip/copy.ts`: 잔존하던 구 마스코트명 `'온이'`를 `'숨숨이'`로 통일, 만료된 `deviceRows` 항목('건축 연도 구간') 정리, 제로-하드웨어·안전 우선 설계 원칙을 투어·안내서에 반영.
- **로컬 검증 및 OpenAPI 동기화 명령 (팀원 PC에서 실행):**
  ```bash
  uv run pytest -q
  uv run python scripts/export_openapi.py
  cd apps/web && npm run types && npx vitest run && npm run lint && npm run build
  ```

---

## 0. 지금 상태 (2026-11-29)

**한 줄:** 화면 개편 줄기 `frontend-seoyoung`(서버 작업 D-050~D-061 포함) 위에 멘토 답변과 정책 통합본을 반영한
`feature/sion-final`(D-062~D-071)을 올렸다. 시험은 모두 통과했고, **운영 DB 마이그레이션과 실제 기기 알림 확인이 남았다.**

### 줄기

| 줄기 | 내용 | 상태 |
| --- | --- | --- |
| `main` | 2026-11-17(D-049)까지 | 운영 배포 기준. 계정·동의·추정 실내온도·시온 화면이 **아직 없다** |
| `frontend-seoyoung` | 화면 개편(시온, 글래스 디자인, 숨숨이의 방 대화형 온보딩) + 서버 D-050~D-061 | PR #28(→`main`). PR #27 의 커밋을 모두 포함하므로 #27 은 따로 머지하지 않고 닫는다 |
| `feature/sion-final` | 위 + D-062~D-071 | 이번 작업. `frontend-seoyoung`(`c11374b`) 위에 올라가 있다 |

### `main` 에 넣는 순서 (운영 반영)

1. **운영 DB 확인.** Neon SQL Editor 에서 `select version_num from alembic_version;` → 지금 번호를 본다(`0011` 로 예상).
2. **마이그레이션.** `feature/sion-final` 을 받은 폴더에서 `uv run python scripts/migrate.py` → `0011 -> 0018`.
   0012~0018 은 모두 새 표·새 열 추가라 기존 자료를 지우지 않는다. PostgreSQL 에서는 아직 돌려 보지 못했다.
3. **PR 머지 → Vercel 배포 확인.** 머지는 Vercel 프로젝트 권한이 있는 계정(저장소 주인)이 'Create a merge commit' 으로 한다
   (PR #28 미리보기가 "Git author rlsl-sys must have access to the project" 로 막혀 있다. 맨 위 커밋의 작성자가 권한 없는 계정이면 운영 배포도 막힐 수 있다). `main` 푸시가 곧 운영 배포다. 1·2번보다 먼저 머지하면 서버가 없는 열을 읽어 오류가 난다.
4. **환경변수.** 알림을 쓰려면 `VAPID_PUBLIC_KEY`·`VAPID_PRIVATE_KEY`·`VAPID_SUBJECT`·`TICK_SECRET` 과 GitHub Secret 이 있어야 한다
   (`docs/deploy/env.md`). 없으면 알림 없이 정상 동작한다.
5. **실제 폰으로 확인.** 안드로이드 크롬: 알림 받기 → 시험 알림 → 답 버튼 2개. 아이폰: 사파리에서 '홈 화면에 추가'한 뒤 그 아이콘으로 열어야 알림이 온다(버튼은 없다).

### 팀이 정해야 하는 것

- 처리 책임자와 개인정보 보호책임자(`config/consent_v1.yaml` 의 `controller`·`privacy_officer`). 정하면 넣고 `version` 을 올린다.
- 비밀번호 재설정: 지금은 화면이 "준비 중"이라고 알린다(D-069). 실제 주민에게 열기 전에 메일 발송 서비스를 정해 연결한다(운영자 대리 재설정은 만들지 않는다).
- 가입 제한: 가입에 횟수 제한·참여 코드가 없다(D-069). 실제 주민에게 열기 전에 정한다.
- 알림 되풀이 간격 120분·하루 상한 4회(제안값)를 그대로 쓸지.
- 기상청 폭염특보 기준 기본 안내를 넣을지(넣으려면 특보 API 명세와 실제 응답 확인이 먼저다).
- 참여 코드 화면·서버 코드를 지울지(시작 흐름에서는 이미 빠져 있다. 지금은 배포 주소를 아는 사람은 누구나 가입할 수 있다).

### 남은 개발 (우선순위 순)

1. ~~숨숨이가 말을 거는 대화형 시작 화면·튜토리얼~~ → 화면 줄기에서 완료(숨숨이의 방). 서버 연결은 D-070.
2. 실제 기기 알림 확인과 그 결과에 따른 문구 조정.
3. 실측 검증 계획 실행 준비(내년 7~8월, 20~30가구, 기록식 온도계).
4. 이번 달 사용 요금 추정·월별 집계(리포트의 "서버 연동 필요" 항목). 검침값을 받지 않으므로 지금은 값을 만들지 않는다.

---

## (2026-11-15판) 0. 새 세션에서 먼저 할 일

1. `AGENTS.md`(절대 규칙 10개), 이 문서, `docs/DECISIONS.md`의 D-029~D-040을 읽는다.
2. `main` 푸시는 곧 Vercel `onjip-live` 운영 배포다. **운영 DB 마이그레이션 → `main` 머지** 순서를 지킨다(2절).
3. 사용자는 터미널·Vercel 경험이 적다. 명령은 실제 경로로, 한 줄씩, 쉬운 한국어로 안내한다.
   DB 주소·비밀번호·API 키는 대화창·문서·커밋에 적지 않는다.
4. 사용자 PC에는 GitHub CLI(`gh`)가 설치·로그인되어 있다(2026-11-15). PR 조회·생성은 `gh`로 한다.

---

## 1. 지금 상태

### 1.1 서비스 방향 (2026-11-14 팀 결정, D-035~D-039)

- **공공 정보 서비스.** 포인트·쿠폰·구독 할인·광고 없음. 경기도민이 이미 받을 수 있는 제도(경기 기후보험 등 6가지)로 연결하고,
  판단 정보를 무료로 준다. 운영비는 공모·공공 협력.
- **실내 데이터 혼합.** 온습도계 실측, 또는 룸콘·에어컨 표시 온도 + 끈적함 체감. 습도를 모르면 창문 판단을 보류한다.
- **알림은 바깥 날씨 기반만 자동.** 집 안 값이 필요한 알림은 입력 직후에만.
- **경기기후플랫폼은 수원 장안구 창 일조**(건물 그림자)로 쓴다.
- 4단계 폭염 판단 기준(D-024)과 한전 누진 한계비용 요금 환산(D-028)은 그대로다.

### 1.2 브랜치 통합 기준 (2026-11-15 사용자 결정, D-040)

| 항목 | 결정 |
| --- | --- |
| 기준 줄기 | [가] `feature/mvp-public-info` (PR #14) |
| [나] 가구 위치·집 주변 더위 강도 | 가져오지 않음. 위치는 저장하지 않는다 |
| 뽀송 캐시 | 폐지 확정 |
| 습도 모를 때 창문 판단 | 보류 유지 |
| [나] demo 생활 카드 장면 6종 | [가] 머지 뒤 별도 PR로 옮긴다 |
| 번호 | 새 결정 D-041~, 새 마이그레이션 0012~ |

### 1.3 브랜치와 PR (2026-11-15 `gh`로 확인)

| PR | 내용 | 상태 |
| --- | --- | --- |
| #14 | `feature/mvp-public-info` → `main` (D-029~D-040, 마이그레이션 0006~0011) | 열림. 충돌 없음, Vercel 빌드 성공. **운영 DB 확인 뒤 머지** |
| #4 | `docs/handoff` → `main` (2026-11-10 인수인계) | 열림. 내용은 `docs/archive/HANDOFF_2026-11-10.md`로 옮겼다. #14 머지 뒤 닫는다 |
| #5~#13 | D-029~D-034 단계별 PR, [나] 줄기 PR | 닫힘 |
| #1~#3 | D-024~D-028 | 머지됨 |

---

## 2. `main`에 넣는 순서

1. **운영 DB 확인** (사용자). Vercel → Storage → `onjip-live-db` → Open in Neon → SQL Editor.
   편집 칸의 예제 SQL을 모두 지우고 아래만 붙여넣어 Run(읽기 전용).

   ```sql
   select
     (select string_agg(version_num, ',') from alembic_version) as revision,
     to_regclass('public.living_card_events') is not null as living_card_events,
     to_regclass('public.point_ledger') is not null as point_ledger,
     exists (select 1 from information_schema.columns
             where table_name = 'households' and column_name = 'loc_lat') as loc_lat;
   ```

   | 결과 | 뜻 | 다음 |
   | --- | --- | --- |
   | `0011`, true, false, false | [가] 기준으로 이미 올라감 | 3번으로 |
   | `0005`, false, false, false | 아직 안 올라감 | 2번 마이그레이션 실행 |
   | `0010`/`0011`, false, true, true | [나]의 0010이 먼저 들어감 | 보정 마이그레이션 `0012`를 만든 뒤 2번 |
   | 그 밖 / 오류 | 예상 밖 | 결과를 보고 판단 |

   주의: 2026-11-15에 SQL Editor의 Neon 기본 예제가 한 번 실행되어 운영 DB에 서비스와 무관한 `playing_with_neon` 표가 생겼다.
   앱에는 영향이 없다. 지울지는 사용자와 정한다.

2. **마이그레이션** (사용자, PowerShell, 한 줄씩. 머지할 브랜치에서 실행한다)

   ```
   cd "C:\Users\qpalz\Desktop\고려대 2026\AI 소비자행동 사회혁신 프로젝트\프로젝트\확정 아이디어\on-jip"
   git checkout feature/mvp-public-info
   git pull
   $env:APP_MODE='live'; $env:DATABASE_URL='여기에_Neon_주소'
   uv run python scripts/migrate.py
   ```

   기대 결과: `0005 -> 0011`(또는 보정 시 `-> 0012`). `migrate.py`를 다시 실행하는 것만으로는 [가]·[나]를 구분할 수 없으므로
   반드시 1번 SQL을 먼저 본다.

3. **PR #14 머지** — Create a merge commit. 그 뒤 Vercel 배포 완료와 접속을 사용자가 확인한다.
4. **머지 직후 정리**
   - PR #4 닫기.
   - [나] 보존 태그: `archive/na-household-sampling`, `archive/na-demo-scenes`.
   - 삭제: D-029~D-034 브랜치 6개(내용은 모두 `main`에 있음), `feat/*` 3개(이미 머지), `docs/handoff`, `feature/mvp-public-info`.
     삭제한 브랜치는 닫힌 PR 화면의 Restore branch로 되살릴 수 있다.
5. Vercel `onjip-live`의 `DATABASE_URL` 값 확인(2026-11-10판 7.4절, 500 오류 이력), `POINTS_PATH`가 있으면 삭제.
   `onjip-demo` 프로젝트를 만들었다면 demo DB에도 같은 마이그레이션.

---

## 3. 머지 뒤 작업 (`main`에서 새 브랜치 → PR 하나씩)

| 순서 | 브랜치(안) | 내용 |
| --- | --- | --- |
| 1 | `feature/demo-scenes-v2` | [나]의 demo 생활 카드 장면 6종을 `main` 기준으로 옮김(D-040 5항, 새 결정 번호) |
| 2 | `docs/spec-v2` | 기획·기능 명세서 재정리 |
| 3 | `feature/daily-timeline` | 「오늘 우리 집 시간표」 — **구현 여부 미정**. 기상청 단기예보(`getVilageFcst`, 이미 쓰는 `VilageFcstInfoService_2.0`의 같은 서비스, 명세는 `docs/vendor/단기예보조회서비스_API활용가이드_261019.txt`) 연동 필요 |

정하지 않은 것: 타깃 서술(C4), 시간표 구현 여부, 시범 동(장안구 권장 — 건물 자료가 장안구만 있음), 서비스·모드 이름.

---

## 4. 꼭 지킬 원칙

- `AGENTS.md` 3·6·7·9: 결측을 '좋음'·0·추정으로 채우지 않는다 / 기준값은 `config/*.yaml`에만 / 특보 미연결 표시 / 확인한 API 필드만.
- 습도를 추정하지 않는다(끈적함은 기록용). 제도 대상 여부를 판정하지 않는다(문의처만). 위치를 저장하지 않는다(건물 ID만).
- 위험 구간(4단계)에서는 생활 카드·절약 이야기를 하지 않는다(경기 기후보험 청구 안내만 붙는다).
- 커밋·푸시는 사용자가 요청할 때만, 브랜치 → 커밋 → PR → 머지. `main`에 직접 푸시하지 않는다.
- 이 브랜치에는 여러 세션이 올린다. 푸시가 거절되면 강제로 덮지 말고 원격을 받아 그 위에 얹는다.

---

## 5. 확인하지 못한 것 (TODO)

- 운영 DB 상태(2절 1번). PostgreSQL에서 `0005 -> 0011`은 돌려 보지 못했다(SQLite에서만 확인).
- 탄소중립포인트 누리집 주소 `cpoint.or.kr`, 경기 기후보험 2027-04 이후 유지(02-2078-4548), 2027 에너지효율개선사업 접수(1670-7653).
- 룸콘·에어컨 표시 온도 오차와 입력 유효 시간(180분), 결로 표면온도 계수 0.6, 일조 계산 정확도, 빨래 기준 80%.
- 실제 기기 Web Push 도착, 기상청 초단기예보 실제 응답(D-032).
- 경기연구원 문의: 건물 높이 0의 의미, 일사·복사 레이어 단위 등(판단 근거표의 요청안 7건).
- 에너지바우처·에너지캐시백은 `show_until` 2026-12-31 — 2027 기준 확인 뒤 `benefits_v1.yaml` 갱신.

---

## 6. 자주 쓰는 명령

```
uv run pytest -q                       # 백엔드
uv run ruff check ; uv run ruff format # 린트
cd apps/web ; npx vitest run ; npm run lint ; npx tsc --noEmit   # 프론트
uv run python scripts/export_openapi.py ; cd apps/web ; npm run types   # domain/api.py 바꾸면 필수
uv run alembic heads                   # 한 줄("0011 (head)")이어야 한다
```

Windows에서는 `tests/unit/test_dong_grid.py`의 1건이 줄바꿈(CRLF) 때문에 실패한다(`main`에서도 같음, Linux에서는 통과).

---

## 7. 이전 인수인계 (원문 보존)

| 파일 | 내용 |
| --- | --- |
| `docs/archive/HANDOFF_2026-11-15_cloud.md` | 클라우드 세션 2026-11-15판. 두 줄기 차이, PR 정리 경위, **팀 자료(2026-11-11) 부록 1~12** |
| `docs/archive/HANDOFF_SESSION_B_2026-11-15.md` | 세션 B(사용자 PC) 전체 기록. D-035~D-039를 만든 경위, 폐기된 광고 리워드 모델, 판단 근거표 |
| `docs/archive/HANDOFF_2026-11-10.md` | 2026-11-10판(`docs/handoff` 브랜치, PR #4). D-024~D-028, 배포·Vercel 상세(7.4~7.5절), Neon 비밀번호 교체(8.1절) |

claude.ai 문서: 온집 판단 근거표 https://claude.ai/artifact/TzZvt4YYELd9ZMJvugtZD2 /
광고 리워드 사업 모델(폐기) https://claude.ai/artifact/9gP3bzqeo5Xh2cTiGzKaWN
