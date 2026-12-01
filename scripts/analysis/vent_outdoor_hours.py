# ruff: noqa
"""분석용 일회성 스크립트 (docs/analysis/환기기준_근거와_효과_2026-11-24.md 의 표). 저장소 루트에서 실행한다."""
import csv, sys, collections, statistics as st
def load(path):
    rows=[]
    for i,r in enumerate(csv.reader(open(path,encoding='latin-1'))):
        if i<8: continue
        m,d,h=int(r[1]),int(r[2]),int(r[3])-1
        if m in (7,8): rows.append((m,d,h,float(r[6]),float(r[8])))
    return rows
files=dict(a.split('=') for a in sys.argv[1:])
print("### 표 A. 집 안 온도별 '바깥이 1.5℃ 이상 시원한' 시간 (7~8월, 기온만)")
for name,path in files.items():
    rows=load(path)
    days=collections.defaultdict(list)
    for r in rows: days[(r[0],r[1])].append(r)
    for tin in (25,26,27,28):
        per=[sum(1 for x in v if x[3]<=tin-1.5) for v in days.values()]
        perh=[sum(1 for x in v if x[3]<=tin-1.5 and x[4]<70) for v in days.values()]
        night=sum(1 for x in rows if x[3]<=tin-1.5 and (x[2]>=22 or x[2]<7)); tot=sum(per)
        print(f"{name} | {tin} | {sum(1 for p in per if p>0)}/{len(per)} | {st.median(per):g} | {100*night/max(tot,1):.0f}% | {sum(1 for p in perh if p>0)}/{len(per)} | {st.median(perh):g}")
