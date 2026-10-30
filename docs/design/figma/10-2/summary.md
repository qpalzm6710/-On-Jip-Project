# 10:2 03 홈 · 환기 (live), /home VENTILATE, 근거 펼침
1. Notice Live.
2. AppHeader: min-h 56, px 20 py 12, space-between. "온집" Heading + 오른쪽 동네 버튼(min-h 44, gap 4): "행궁동" Type/Label secondary + chevron-down 18px.
3. 안내 섹션 px 20, pt 8, pb 24, gap 16:
   - Caption muted "오후 7:20 기준"
   - Title "창문을 열어 환기해 보세요"
   - Body secondary "바깥이 집 안보다 3° 낮고, 비 소식과 미세먼지 걱정이 없어요."
   - ThermalRuler (py 8) 10~30, 바깥 18, 집 안 21
   - Button Primary "했어요"
   - 2열(gap 8): Secondary "하기 어려워요", Secondary "나중에"
   - Caption muted "오후 8:20까지 유효한 안내예요"
4. Band 8px bg-ground
5. 섹션 pt 20 pb 24 gap 16: Heading "집 안은 지금 어떤가요?" + Comfort(None)
6. Band 8px
7. 섹션 pt 20 pb 32 gap 16: Heading "판단 근거"
   - 묶음 1 (pb 4): EvidenceRow 바깥 기온 18° / 습도 62% / 강수 없음 / 바람 2.1 m/s, 4px, Caption muted "기상청 초단기실황, 오후 7시 관측"
   - 묶음 2: 미세먼지 보통 / 초미세먼지 보통, Caption "에어코리아 행궁동 인근 측정소, 오후 7시 측정"
   - 묶음 3: 집 안 온도 21°, 동네 열환경 "준비 중"(값 색 muted), Caption "집 안 온도는 오후 7:05에 직접 입력. 동네 열환경은 경기기후플랫폼 자료를 확인하고 있어요."
   - Caption secondary "바깥 값은 집 안 온도가 아니에요. 집 안 상태는 직접 입력한 값만 써요."
- 아이콘: chevron-down.svg (18px)
