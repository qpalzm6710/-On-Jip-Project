# QA 수정 진행 (fix-progress)

기준: `docs/qa/2026-10-26-aside-final.md`(수정 프롬프트 원문). 상태: ☐ 시작 전 / ◐ 진행 중 / ☑ 완료(테스트 포함).
마지막 갱신: 2026-10-26 05:55 KST. 모든 항목 완료.

| ID | 우선순위 | 항목 | 상태 | 메모 |
| --- | --- | --- | --- | --- |
| X1 | 높음 | 보류·조건 없음 구분, HOLD_DATA_MISSING, 규칙 v0.1 | ☑ | engine·home·migration 0002, `test_rules_v01.py`(17), `test_qa_fixes.py` X1(3), `qa.test.tsx` X1(6) |
| E2 | 중간 | 위경도→TM(EPSG:5181) 근접 측정소, 원인별 문구 | ☑ | pyproj, `station_not_found`, `test_airkorea.py`(+5), `qa.test.tsx` E2(2). 실제 매핑 21/21 |
| D2 | 중간 | 담당자 최근 기록 API·표, 오늘 집계 | ☑ | `recent-records`, `today`, `test_qa_fixes.py` D2(3), `qa.test.tsx` D2(1), Playwright 필터 6→2 |
| X2 | 중간 | 세션 있으면 /start→/home, 새로 등록 확인 시트 | ☑ | `test_qa_fixes.py` X2(1), `qa.test.tsx` X2(4) |
| X3·C7 | 중간 | 온도 자 아래 집 안 온도 한 줄 + 고치기 | ☑ | `qa.test.tsx`(3), deviations "QA X3·C7 반영" |
| X4 | 낮음 | superseded 안내 | ☑ | `test_qa_fixes.py`(3) |
| X5 | 낮음 | 시연 상황 초기값 | ☑ | 서버 기본값 + 화면이 home.demo_scenario 사용, 테스트 2 |
| X6 | 낮음 | 행동별 사유, 응답 한 줄, 저장 확인 분리 | ☑ | `qa.test.tsx` X6(3), DifficultReason +3 |
| F5·X7 | 낮음 | 좁은 폭 줄바꿈(시연 칸, 온도 자) | ☑ | Playwright 180px 1줄, 300px 눈금 2개·겹침 없음, `needsDrop` 시험 |
| X7 | 낮음 | 문구 6종 | ☑ | `qa.test.tsx` X7(5) |
| R7 | — | README, reset_dev_db, STATUS, retest-checklist, 전체 테스트·Playwright | ☑ | 백엔드 271, 프론트 58, Playwright 단계 6 통과 |
