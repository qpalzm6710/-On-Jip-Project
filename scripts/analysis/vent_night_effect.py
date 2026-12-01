# ruff: noqa
"""분석용 일회성 스크립트 (docs/analysis/환기기준_근거와_효과_2026-11-24.md 의 표). 저장소 루트에서 실행한다."""
import csv, sys, collections, statistics as st
rows=list(csv.DictReader(open(sys.argv[1],encoding='utf-8-sig')))
P=collections.defaultdict(dict)
for r in rows:
    if r['weather']!='폭염연도평균': continue
    P[(r['era_code'],r['floor'],r['window_dir'],r['scenario_code'])][int(r['hour'])]=(float(r['outdoor_c']),float(r['indoor_air_c']))
print("### 표 C. 폭염일(상위 10일 평균) 밤새 창 열기(20~07시)의 효과: 닫아 둔 집과의 실내온도 차(℃)")
print("집 | 열어 둔 동안 평균(20~07) | 08시 | 10시 | 12시 | 15시 | 19시 | 차이가 1℃ 아래로 줄어드는 시각")
for era in 'BCE':
  for floor in ('middle','top'):
    for wd in 'SW N'.replace(' ',''):
        c=P[(era,floor,wd,'NOAC_CLOSED')]; v=P[(era,floor,wd,'NOAC_NIGHTVENT')]
        diff={h:c[h][1]-v[h][1] for h in range(24)}
        openh=[h for h in range(24) if h>=20 or h<7]
        first=next((h for h in range(7,20) if diff[h]<1.0),None)
        print(f"{era}/{floor}/{wd} | {st.mean(diff[h] for h in openh):.1f} | {diff[8]:.1f} | {diff[10]:.1f} | {diff[12]:.1f} | {diff[15]:.1f} | {diff[19]:.1f} | {first if first is not None else '저녁까지 유지'}")
print("### 표 D. 같은 날 실내 추정온도 수준(밤새 창 열기 기준): 28℃ 미만·30℃ 미만인 시간(하루 24시간 중), 최저·최고")
for era in 'BCE':
  for floor in ('middle','top'):
    for wd in 'SWN':
        v=P[(era,floor,wd,'NOAC_NIGHTVENT')]; t=[v[h][1] for h in range(24)]
        c=P[(era,floor,wd,'NOAC_CLOSED')]; tc=[c[h][1] for h in range(24)]
        print(f"{era}/{floor}/{wd} | {sum(x<28 for x in t)} | {sum(x<30 for x in t)} | {min(t):.1f}~{max(t):.1f} | 닫아 둠: 30℃ 미만 {sum(x<30 for x in tc)}시간, {min(tc):.1f}~{max(tc):.1f}")
o=P[('C','middle','S','NOAC_NIGHTVENT')]; print('외기(폭염일 평균):', ' '.join(f"{h}:{o[h][0]:.0f}" for h in range(0,24,3)))
