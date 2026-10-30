# 11:83 02 설정 · 동네 고르기 (/setup 1단계)
- (Notice 없음 — 프롬프트 2절 4항에 따라 코드에는 넣음, deviations)
- 헤더: min-h 56, pl 8 pr 20 py 8, gap 4. 뒤로 버튼 44×44(아이콘 24, back.svg) + 빈 제목(flex 1) + "1 / 4" Type/Label secondary.
- 진행 막대: 높이 2, 완료 부분 ink(1/4 폭 97/390), 나머지 line-default.
- 본문 px 20 py 24 gap 16:
  - Title "어느 동네에 사세요?"
  - Body secondary "가까운 곳의 날씨와 미세먼지를 찾는 데만 써요."
  - 검색 입력: 1.5px ink 테두리(포커스 상태), radius md, min-h 48, px 14 py 12, gap 10, search.svg 20px + Body ink 텍스트 "행궁".
  - 선택 목록: 행마다 min-h 56, py 14, gap 14, 아래 1px line-default. 라디오 22px(radio-on/off.svg).
    · 선택: "수원시 팔달구 행궁동" Body Strong ink
    · "잘 모르겠어요" Body ink + Caption muted "나중에 설정에서 바꿀 수 있어요"
  - 120 빈 칸, Button Primary "다음".
- 아이콘 asset: apps/web/src/assets/icons/{back,search,radio-on,radio-off}.svg
