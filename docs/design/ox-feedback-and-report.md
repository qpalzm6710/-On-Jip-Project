# 체감 O/X 응답과 리포트: 구현 상태와 백엔드 필요 사항

따뜻한 미니멀 디자인(`html[data-theme="warm"]`)에서만 적용된다. 기존·대시보드 디자인의 체감(`FeedbackPage`)·리포트(`ReportPage`)는 그대로다.

## 지금 실제로 되는 것 (프런트 + 기존 API)
- `/feedback`: “지금 집 안이 덥게 느껴지나요?” → O(네, 더워요 = `hot`) / X(아니요 = `ok`). 누르면 `POST /api/v1/comfort-feedback` 로 바로 저장(같은 안내에는 한 번만 집계). API·DB 구조는 바꾸지 않았다.
- 딥링크: `/feedback?from=push&pick=hot|ok` 로 열리면 그 답을 한 번 기록한다. 서비스 워커(`public/sw.js`)는 알림 `actions`(hot/ok)를 답 버튼으로 보여 주고 `url`로 연다.
- 저장된 응답은 `/api/v1/history` 로 돌아오고, 기록 화면(달력)·리포트가 이 기기에서 세어 보여 준다.
- 리포트(전기요금 절감): `GET /api/v1/report`(최근 7일 절감 추정)와 이 기기에 입력한 월간 목표·지난달 요금, 서버 기록(`/api/v1/history`)에서 센 이번 달 환기·냉방 안내/응답 횟수만 실제 값으로 보여 준다. 절감 금액은 우리 집 값(`tariff_basis === 'household'`)으로 계산된 경우에만 보이고, 달성률은 그 금액 ÷ 월 목표(최근 7일 기준이라고 함께 표시).
- 체감 응답은 리포트에서 분석하지 않는다. 기록 화면에 자동으로 쌓인다.

## 아직 안 되는 것 (구현되지 않음)
1. **체감 묻기 알림 발송**: `services/api/app/notify.py` 에 체감 묻기 payload·정해진 시각 스케줄이 없다(현재 권고 알림 url=`/home`). 필요한 payload 예시는 `feedback-push-request.md` 참고. O/X 용으로는 actions 를 `hot`(“네, 더워요”) / `ok`(“아니요”) 두 개로 보내면 된다.
2. **응답 당시 값의 저장**: 응답 행(`comfort_feedback`)에는 시각·응답·`recommendation_id` 만 있다. 응답 당시 바깥 기온, 실내 추정값, 데이터 갱신 시각·추정 여부는 `recommendation_id` → 추천/환경 스냅샷을 조인하면 얻을 수 있으나, 지금은 API 가 그 값을 응답에 싣지 않는다. 리포트에서 쓰려면 `/api/v1/history` 의 comfort 항목에 `outdoor_temp_c`, `indoor_estimate`(있을 때), `snapshot_observed_at`, `is_estimate`(모델/예시/없음)를 더해야 한다.
3. **X 응답의 의미**: 지금은 `ok`(덥지 않아요)로 저장해 `cold` 와 구분하지 못한다. 필요하면 `not_hot` 값을 추가한다.
4. **행동 기록의 실제성**: ‘환기했어요’는 사용자가 앱에서 답한 것이다. 창문·에어컨 작동은 감지하지 않으며 화면에도 그렇게 적는다.
5. **리포트에 없는 서버 값**: 이번 달 전력 사용량(kWh), 지난달 사용량, 이번 달 예상 전기요금, 월별 전기요금 변화, 월별 절감 금액 추이, 이번 달 누적 절감. 지금 서버에는 없어서 live에서는 "서버 연동 필요"로 두고, demo(mode=demo)에서만 '예시 데이터'(실제 아님)로 모양을 보여 준다. 제안 필드는 `goal-report-backend-needs.md` 의 `month_spent_won`, `month_forecast_won`, `previous_period` 에 `monthly_kwh`, `monthly_bills[]`, `monthly_saved_won[]` 를 더한 것.
6. **월간 실천 횟수 집계 API**: 지금은 기록을 이 기기에서 모두 받아 세므로(최대 20쪽) 기록이 많아지면 서버 월별 집계가 낫다.
