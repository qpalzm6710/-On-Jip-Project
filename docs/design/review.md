# 디자인·품질 점검 (review)

## 도구 사용 범위
- 프롬프트가 요구한 스킬 중 **UI UX Pro Max, emil-design, impeccable, taste는 이 환경에 설치되어 있지 않다**(`.claude/skills`에 orca-cli, orchestration만 있음). 단계 3·4·5는 frontend-prompt.md 2절·단계 3~5의 체크리스트와 Design Notes(12:95)를 기준으로 직접 점검했다. 스킬 기반 재점검이 필요하면 설치 후 다시 돌려야 한다.
- Playwright·axe-core는 프로젝트 의존성에 넣지 않고 세션 scratchpad에 설치해 실행했다(`apps/web/e2e/*.mjs`, 실행법은 apps/web/README.md).

## 단계 3. 디자인 판단 점검
- 타입 스케일: Type/* 8개를 `typography.css` 클래스로만 씀. 화면별 임의 글꼴 크기 없음.
- 간격: 섹션 padding·gap은 Figma 값(20/24/16, 띠 8px)과 같음. 대조 캡처에서 줄 위치가 맞음.
- 템플릿 느낌(2절 10항): 크림색 배경, 반복 카드, 그림자, 장식 그라데이션, 아이콘 네모, 페이드인 없음. 그림자는 헤더 메뉴(떠 있는 목록) 하나뿐.
- 폼·선택 컨트롤·시트·표: 라디오는 실제 `input[type=radio]`, Comfort는 `radiogroup`, 시트는 `dialog` + 포커스 가둠, 표는 `th[scope]`.

**디자인 검토 제안(적용 안 함)**
1. 03처럼 근거를 처음부터 펼칠지, 모든 화면에서 접을지 팀 결정 필요(현재 모두 접힘).
2. Caption·Label이 14px이다(Figma Type/Caption·Label). "본문 16px 이상"은 지키지만, 출처·시각 Caption을 고령 사용자 기준 16px로 올릴지 검토 제안.
3. "공기가 나아지면 다시 알려 드릴게요"는 알림(Push)이 없는 P0에서 약속이 될 수 있음. 문구 검토 제안.
4. 1° 차이에서 두 점(18px)이 겹쳐 보인다(라벨은 겹치지 않음). 점 크기를 줄이거나 차이선을 위로 빼는 안 검토 제안.
5. 담당자 화면 "나가기"는 세션을 끝내지 않는다. 세션 종료 API가 생기기 전까지 문구 검토.

## 단계 4. 인터랙션
- 움직임은 버튼 누름(scale .98), 체감 전환(배경색), 시트 열기(아래에서 24px, 200ms), 동네 메뉴·근거 화살표 회전에만. 160~200ms, ease-out. 페이지·섹션 등장 효과 없음.
- `prefers-reduced-motion: reduce`에서 transition·animation 모두 끔(측정: 0s / none).
- 저장 완료는 문구로 알림: "‘했어요’로 저장했어요", "저장했어요"(aria-live).
- 시트: 포커스 가둠, ESC·닫기·바깥 누름으로 닫힘, 닫으면 연 버튼으로 복귀(Playwright 확인).
- Comfort: 방향키는 포커스만 옮기고 Space·Enter·클릭으로 고른다. ARIA 라디오 표준(방향키=선택)과 다르다. 고를 때마다 서버에 저장되기 때문에 방향키만으로 저장이 여러 번 일어나지 않게 했다. 팀 검토 대상.

## 단계 5. 품질 점검에서 고친 것
- 접힌 근거 본문이 `hidden`인데 CSS `display:flex`가 덮어써 보이던 문제 → `[hidden]{display:none}`.
- 빈 저장 상태 줄이 flex 간격을 만들던 문제 → 내용이 없으면 같은 live 영역을 sr-only로.
- 버튼 실제 높이 50.8px → 48px.
- 동네 검색 입력의 실제 터치 높이 25px → 46px(입력 칸 전체).
- 200% 확대에서 "집 안 온도 모름"이 바깥 라벨과 겹침 → 양쪽 다 자리가 없으면 점 아래 줄로 내림.
- 글꼴이 늦게 로드되면 온도 자 라벨 폭이 바뀜 → `document.fonts.ready` 후 다시 잼.
- 담당자 기준 시각 Caption 대비 부족(axe color-contrast) → text-secondary.
- 시트가 열린 상태에서 Notice가 landmark 밖(axe region) → Notice를 `aside`(aria-label)로.

## 단계 6 결과 요약 (verify-report.json)
| 점검 | 결과 |
|---|---|
| 1. 3분 시연 흐름(mock, demo) | 14단계 통과, `screens/flow/` |
| 2. Figma 대조 9장 | `screens/figma-compare/`, 차이는 deviations.md |
| 3. 360·390·768·1280 × 9화면 | 가로 스크롤 0 / 36 |
| 4. 200% 확대·루트 20px × 8화면 | 말줄임·겹침·화면 밖 0 / 16 (1° 차이 fixture 포함) |
| 5. 수치 | 44px 미만 터치 대상 0, 주 버튼 최소 48px, body 16px. 16px 미만 글자는 Type/Caption·Label(14px)뿐 — Figma 텍스트 스타일 그대로, 예외로 기록 |
| 6. axe-core (wcag2a/aa, 21, 22aa) | 위반 0 (9화면 + 시트 열린 상태) |
| 온도 자 스크린리더 | "바깥 18도, 집 안 21도, 3도 차이" |
| 7. 키보드 | Tab으로 체감 도달, → 이동, Space 선택, 시트 가둠, ESC 후 포커스 복귀 |
| 8. 상태 | `screens/states/` 16장: missing, stale, 집 안 모름, 폭염 demo, 실내 없음 demo, KEEP_SETTING, 유효 시간 지남, 서버 오류, 저장 중, 저장 실패, 오프라인, 로딩, 행정동 모름, 담당자 비밀번호, 담당자 좁은 화면, 이어서 보기 |
| 9. 움직임 | reduce: 0s / none, 기본: 0.16s / sheet-in |

## QA 수정 후 단계 6 재실행 (2026-10-26)
- Playwright 1.64.1 + @axe-core/playwright, Chromium 1228. `node e2e/figma-compare.mjs`, `node e2e/verify.mjs`.
- 1 시연 흐름 14단계 통과. 2 Figma 대조 9장 다시 캡처(`screens/figma-compare/`). 06(10-207)은 QA X1·E2로 제목·원인 문구가 바뀜, 09(12-2)는 오늘 집계·실제 행으로 Figma와 거의 같아짐.
- 3 크기 360·390·768·1280, 4 200%·루트 20px: 가로 넘침·말줄임·바깥 넘침·온도 자 라벨 겹침 0.
- 5 수치: 44px 미만 대상 0, 주 버튼 48px 이상, 본문 16px. 6 axe 위반 0(11개 화면, 새로 등록 시트 포함). 7 키보드·시트 포커스 가둠·복귀 통과. 8 상태 16종 캡처. 9 reduced-motion에서 전환 0s.
- QA 항목: 시연 상황 값 180px에서 1줄, 온도 자 260px에서 눈금 2개·겹침 없음, 담당자 필터 6→2행, 보류 화면 응답 버튼 0.
