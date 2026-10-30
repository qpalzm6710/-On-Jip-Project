# 12:95 Design Notes v2 · 구현 규칙 (get_design_context 요약)

- 원칙: 색은 온도만 뜻한다. 흰색·회색·잉크, 파랑(시원)·주황(따뜻)은 온도 자 트랙과 온도 관련 표시에만. 주민·담당자 같은 토큰·글꼴.
- 기억할 요소: ThermalRuler. 바깥 속 빈 점, 집 안 채운 점, 사이 선과 "N° 차이". 라벨은 바깥쪽으로 펼침. 집 안 없으면 점 없이 "집 안 온도 모름". 범위 기본 10~30°, 눈금 5개.
- 구조: 카드 남발 금지. 섹션은 8px 회색 띠로 구분. 근거는 EvidenceRow 줄 목록 + 아래 출처 한 줄. 담당자는 통계 띠 하나 + 표 하나.
- 글꼴: IBM Plex Sans KR. Display 34, Title 26, Heading 18, Body 16, Label·Caption 14, Stat 32. tabular-nums, keep-all.
- 크기: 버튼·터치 48px 이상(아이콘 44px). 큰 글꼴에서 2열 버튼 세로로.
- 문구: 해요체. 메타는 가운뎃점 대신 쉼표/문장.
- 데이터: missing "자료 없음", stale "오래된 자료". 바깥 값은 집 안 온도가 아님을 근거 아래 명시. 표 빈 칸은 흐린 "–".
- 공지: live "개발 중 / 특보 미연결, 임시 안내 기준". demo "시연 데이터 / 실제 날씨가 아니에요". 맨 위 전체 폭, 닫기 없음.
- 프레임 스타일: bg-surface, border line-default, radius 10, padding 40, gap 12.
- 텍스트 스타일 확인: Type/Title 26/600/1.32/-1%, Type/Body Strong 16/600/1.55, Type/Body 16/400/1.55.
