# 11:122 07 하기 어려워요 · 이유 고르기 (바텀시트)
- 배경: 홈 화면 위에 scrim(bg-scrim). 스크린샷상 불투명도 약 40% (노드 opacity는 코드에 안 나옴 → 0.4로 추정).
- Sheet: bg surface, 위쪽 radius 14(lg), pt 8 pb 32 px 20, gap 12, 하단 고정 폭 전체.
  - 손잡이: 36×4 line-strong radius 2, 아래 pb 8.
  - Heading "어떤 점이 어려운가요?", Caption secondary "하나를 고르면 내 기록에 남아요."
  - 라디오 목록(02 화면과 같은 행: min-h 56, py 14, gap 14, 아래 line-default, radio 22):
    창문을 열기 어려워요 / 냉난방기가 없어요 / 요금이 걱정돼요(선택, Body Strong) / 다른 이유가 있어요
  - 8 빈 칸, Primary "저장", Text "닫기".
