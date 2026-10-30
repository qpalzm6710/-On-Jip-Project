# 12:2 09 담당자 · 오늘 현황 (demo), /admin, 1280 기준(스크린샷은 1024 축소)
- 배경 bg-ground.
- 헤더: bg surface, 아래 line-default, min-h 64, px 40 py 12, gap 12: "온집" Heading + "담당자" Label secondary
  + 모드 칩(bg status-caution-soft, radius sm, px 8 py 4, Label status-caution "시연 데이터") + 여백 + "나가기" Label secondary(min-h 44).
- 본문 pt 32 pb 40 px 40 gap 20:
  - 제목 줄(items-end, gap 16): [Title "오늘 현황" + Caption secondary "확인 순서를 돕는 화면이에요. 건강 상태나 응급 여부를 판정하지 않아요."] / 오른쪽 Caption muted "10월 26일 오후 7:20 기준, 수원시 행궁동과 지동".
  - AdminStatStrip: bg surface, 1px line-default, radius md, 3칸(칸 사이 세로선). 칸 px 24 py 20 gap 6:
    Label secondary 이름 + Type/Stat 값 + Caption secondary 세부.
    참여 가구 12 / 행궁동 7, 지동 5 · 오늘 응답 27 / 했어요 15, 하기 어려워요 4, 나중에 8 · 하기 어려워요 4(값 색 status-caution) / 요금 걱정 2, 냉난방기 없음 1, 창문 열기 어려움 1
  - AdminTable 카드(bg surface, line-default, radius md):
    머리 px 24 py 16: Heading "최근 기록" + 세그먼트 필터(line-strong 테두리, radius md, 칸 min-h 40 px 16 py 8, Label; 선택 칸 action-primary + on-ink): 전체 / 하기 어려워요만
    표 머리: bg-ground, 위 line-default, min-h 40, px 24 py 10, gap 16, Label secondary. 열 폭 96/96/160/140/240/120/나머지: 가구, 행정동, 마지막 안내, 응답, 어려움 사유, 체감, 시각
    행: 위 line-default, min-h 52, px 24 py 14, Body ink. 빈 값 "–" muted. "하기 어려워요" 응답은 status-caution 색.
  - Caption secondary "가구 ID는 가명이에요. 이름, 연락처, 주소는 이 화면에 나오지 않아요. ‘–’는 응답이 없다는 뜻이며 이상이 있다는 뜻이 아니에요."
