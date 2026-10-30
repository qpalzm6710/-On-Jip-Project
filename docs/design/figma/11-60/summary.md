# 11:60 01 시작 (/start), 390 폭
1. Notice Live 전체 폭.
2. AppHeader: min-h 56, padding 12/20, "온집" Type/Heading ink (뒤로 없음).
3. 본문: padding 40(top)/20/24(bottom), 세로 gap 20.
   - Display 2줄: "덥거나 추운 날," / "지금 할 일을 알려 드려요"
   - Body secondary: "바깥 날씨와 집 안 온도를 비교해서, 창문을 열지 냉난방을 켤지 한 가지씩 안내해요."
   - 예시 묶음(세로 gap 6, py 8): ThermalRuler(10~30, 바깥 18, 집 안 21) + Caption muted "예시: 바깥이 집 안보다 시원하면 환기를 권해요."
   - 기능 목록: 위 1px line-default 테두리. 항목마다 py 14, gap 2, 아래 1px line-default. 제목 Body Strong ink + 설명 Caption secondary.
     · 실시간 날씨와 미세먼지 / 기상청과 에어코리아 자료를 써요
     · 집 안 느낌 기록 / 더운지, 추운지 알려 주면 기록으로 남아요
     · 어려운 점 남기기 / 안내대로 하기 어려우면 이유를 남길 수 있어요
   - 8px 빈 칸
   - Button Primary FILL "시작하기"
   - Caption muted "경기연구원 협력 프로젝트로 개발 중인 서비스예요."
