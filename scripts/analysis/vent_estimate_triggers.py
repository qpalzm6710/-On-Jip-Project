# ruff: noqa
"""분석용 일회성 스크립트 (docs/analysis/환기기준_근거와_효과_2026-11-24.md 의 표). 저장소 루트에서 실행한다."""
import csv, sys, collections, statistics as st
sys.path.insert(0,'services/api')
from pathlib import Path
from app.indoor_model import IndoorModel, HourInput
d=Path('data/reference/indoor_model'); model=IndoorModel(d/'model.json', d/'solar_table.json')
rows=[]
for i,r in enumerate(csv.reader(open(sys.argv[1],encoding='latin-1'))):
    if i<8: continue
    m,dd,h=int(r[1]),int(r[2]),int(r[3])-1
    if 6<=m<=9: rows.append((m,dd,h,float(r[6]),float(r[22]),float(r[8]),float(r[33])))
hist=[HourInput(*r[:5]) for r in rows]
print("### 표 B. 추정 실내온도 규칙(D-051)이 환기를 권하는 시간 — 2025년 7~8월 수원(ASOS), 남향")
print("집 | 시작온도 | 습도조건 없음: 날/62, 시간 | 습도<70%: 날/62, 시간 | 그중 22~07시")
for era,floor in (('B','middle'),('C','middle'),('C','top')):
    s=model.predict_series(era,floor,'S','NOAC_NIGHTVENT',hist)
    pm=1.96*s.rmse_c+1.0
    for start in (25.0,26.0,27.0):
        dn=set(); dh=set(); n=nh=night=0
        for r,v in zip(rows,s.indoor_c):
            if v is None or r[0] not in (7,8): continue
            low=v-pm
            rain = 0 < r[6] < 900
            if low>=start and r[3]<=low-1.5 and not rain:
                n+=1; dn.add((r[0],r[1]))
                if r[2]>=22 or r[2]<7: night+=1
                if r[5]<70: nh+=1; dh.add((r[0],r[1]))
        print(f"{era}/{floor} | {start:g} | {len(dn)}, {n} | {len(dh)}, {nh} | {100*night/max(n,1):.0f}%")
    vals=[v for r,v in zip(rows,s.indoor_c) if v is not None and r[0] in (7,8)]
    print(f"  ({era}/{floor} 추정 7~8월 평균 {st.mean(vals):.1f}℃, 26℃ 이상 {100*sum(v>=26 for v in vals)/len(vals):.0f}%, 28℃ 이상 {100*sum(v>=28 for v in vals)/len(vals):.0f}%, 30℃ 이상 {100*sum(v>=30 for v in vals)/len(vals):.0f}%, 여유 ±{pm:.1f})")
