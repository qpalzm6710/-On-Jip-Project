# 디자인 구현 진행 (progress)

## v3 (Figma 페이지 "03 v3 주민 화면", 2026-10-26) — 완료

기준: `docs/design/frontend-prompt.md`(v3로 갱신), Figma `1jrbYkrOg4Z1P3DMhCrum2`. Figma MCP 세션 70725096-….
읽은 노드는 `docs/design/figma/v3/<nodeId>/`(screenshot.png, summary.md). 노드마다 `get_design_context` 1번(스크린샷 포함이라 `get_screenshot`은 부르지 않음) + `get_variable_defs` 1번(20:2). 다시 부르지 않는다.

- [x] Figma 읽기: 19:2, 19:22, 20:2, 20:96, 21:4, 21:116, 21:242, 변수 → `figma/v3/`
- [x] 토큰·글꼴: `tokens.css`(--v3-*), `typography.css`(v3 8개), `layout.css`, `@fontsource/noto-sans-kr@5.3.1`(400·500·700, 프롬프트 지시로 추가), Google Fonts 제거
- [x] 공통 컴포넌트: ModePill, SceneCard·FrostPanel, Chip·ChipGroup, Button(light 추가), IconButton, StatItem, CompareBar, BottomNav, Sheet, ListRow, Badge, Icon(Lucide 경로), logo.svg
- [x] 화면: 01 시작, 02 설정(+`?step=`), 03 홈, 04 상세 `/home/now`(새 라우트), 05 한파, 06 시트, 07 내 기록, `/settings` 우리 집(새 라우트), 담당자 v3 토큰
- [x] 테스트: 기존 58개 통과(위치·문구만 바뀐 단언 수정, `qa-mapping.md`), v3 시험 18개 추가 → 76개
- [x] Playwright: `e2e/v3-compare.mjs`, `e2e/v3-verify.mjs` → `screens/v3/`
- [x] 문서: deviations.md(v3 절), qa-mapping.md, frontend-prompt.md(v3 + 이전 버전), apps/web/README.md

### 남은 것
- 스킬 중 emil-design, impeccable, taste는 이 환경에 설치되어 있지 않다(frontend-design만 있음). 해당 점검은 수동으로 대체.
- 실제 백엔드(FastAPI)와 함께 띄운 확인은 하지 않았다. mock·fixture로만 확인.
- QA 전체 보고서(A1~F7 본문)가 저장소에 없어 qa-mapping의 A4·B1~B5·C7 설명은 프롬프트의 이름 기준.
- 팀 검토: `[v3 새 문구]` 표시 문구, 홈 체감 칩 추가 여부, 시연 상황 바꾸기 위치('우리 집').

---

## v2 (2026-10-26 완료, 기록 보존)

- [x] Design Notes `12:95`, 변수·텍스트 스타일, 컴포넌트 `9:8` `9:14` `9:43` `9:44`, ThermalRuler `10:253`
- [x] 화면 9장 `11:60`, `11:83`, `10:2`, `10:87`, `10:149`, `10:207`, `11:122`, `11:158`, `12:2` → `screens/figma-compare/`
- [x] Figma에 없는 상태, Playwright 검증(`screens/verify-report.json`), deviations.md(v2 절), review.md
- 남은 것(당시): 계약 변경 요청 1~5, 실제 백엔드 통합 확인.
