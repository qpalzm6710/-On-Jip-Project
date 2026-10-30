# 10:253 ThermalRuler (03 화면 안, 350 폭)
- 범위 10~30°, 폭 350. 위치 x = (v-min)/(max-min)*350.
- Track: top 56, 높이 6, radius 3, 가로 그라데이션 #c9dbf6 → #eceef1(50%) → #f6d2bc. (토큰 외 색 → color-mix로 근사, deviations 참고)
- 점: 18px, 중심 y 59. 바깥(18°) 속 빈 점(흰 채움 + 3px ink 테두리), 집 안(21°) 채운 ink 점. (ellipse-*.svg 참고 저장)
- 라벨(top 0, 세로 배치): 이름 Type/Label secondary + 값 Type/Heading ink. 바깥 라벨은 오른쪽 정렬로 바깥 점 오른쪽 끝에 맞춤(왼쪽으로 펼침), 집 안 라벨은 왼쪽 정렬로 집 안 점 왼쪽 끝에 맞춤.
- 차이선: 두 점 중심 사이 2px ink 선 top 74, 양끝 2×8 세로선 top 70. 그 아래 "3° 차이" Type/Label ink, top 80, 선 중앙.
- 눈금 5개: top 106, Type/Caption muted. 10° 왼쪽 정렬, 30° 오른쪽 끝, 나머지 가운데.
- 전체 높이 약 126.
- 주의: get_design_context는 10:270(바깥 위치)에 채운 원 asset을 매핑했지만 스크린샷과 Design Notes는 바깥=속 빈 점. 스크린샷을 따름.
