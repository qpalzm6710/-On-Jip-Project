// CompareBar (04 온도 비교 상자). 기존 ThermalRuler의 규칙을 옮겼다:
// - 범위: 기본 10~30°, 벗어나면 40° 폭. 그래도 벗어나는 값은 막대 끝에 붙인다.
// - 집 안 온도가 없으면 집 안 점을 그리지 않고 "집 안 온도 모름"을 쓴다.
// - 겹침 방지: 글자 줄은 낮은 값 → 차이 → 높은 값 순서로 양 끝 정렬하고, 자리가 모자라면 줄을 바꾼다
//   (320px 미만은 세로로 쌓음, app.css 컨테이너 쿼리). 두 점이 점 크기보다 가까우면 서로 밀어 겹치지 않게 한다.
// - 스크린리더 문장: "바깥 18도, 집 안 21도, 3도 차이".
// 색은 점에만 쓴다(바깥=속 빈 cool 점, 집 안=warm 채운 점). 글자는 진한 색.
import { useLayoutEffect, useRef, useState } from 'react';
import { ko } from '../copy/ko';
import { degrees } from '../format';

const DOT = 14;

/** 화면에 맞는 범위. 기본 10~30°, 벗어나면 40° 폭. */
export function rulerRange(values: number[]): [number, number] {
  const lo = Math.min(...values), hi = Math.max(...values);
  if (lo >= 10 && hi <= 30) return [10, 30];
  if (lo < 10) { const min = Math.floor(lo / 10) * 10 - 5; return [min, min + 40]; }
  const max = Math.ceil(hi / 10) * 10 + 5;
  return [max - 40, max];
}

/** 점 중심(px)을 막대 안에 두고, 두 점이 size보다 가까우면 가운데를 기준으로 벌린다. 순수 함수라 테스트한다. */
export function separateDots(a: number, b: number, width: number, size = DOT): [number, number] {
  const r = size / 2;
  const clampX = (x: number) => Math.min(width - r, Math.max(r, x));
  let x1 = clampX(a), x2 = clampX(b);
  const gap = Math.abs(x2 - x1);
  if (gap < size) {
    const mid = Math.min(width - size, Math.max(size, (x1 + x2) / 2));
    const left = mid - size / 2, right = mid + size / 2;
    [x1, x2] = a <= b ? [left, right] : [right, left];
  }
  return [x1, x2];
}

export function CompareBar({ outdoor, indoor }: { outdoor: number; indoor: number | null }) {
  const [min, max] = rulerRange(indoor === null ? [outdoor] : [outdoor, indoor]);
  const ratio = (v: number) => Math.min(1, Math.max(0, (v - min) / (max - min)));
  const track = useRef<HTMLDivElement>(null);
  const [px, setPx] = useState<[number, number] | null>(null);

  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const W = el.clientWidth;
      if (!W) return;
      setPx(indoor === null ? [separateDots(ratio(outdoor) * W, ratio(outdoor) * W, W)[0], 0] : separateDots(ratio(outdoor) * W, ratio(indoor) * W, W));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [outdoor, indoor, min, max]); // ratio는 이 값들에서만 나온다

  // 측정 전(또는 jsdom)에는 비율 위치로 둔다.
  const pos = (i: 0 | 1, v: number) => px ? `${px[i]}px` : `clamp(${DOT / 2}px, ${ratio(v) * 100}%, calc(100% - ${DOT / 2}px))`;
  const o = degrees(outdoor);
  const sr = ko.ruler.sr(o.replace('°', '도'), indoor === null ? null : degrees(indoor).replace('°', '도'), indoor === null ? null : degrees(Math.abs(indoor - outdoor)).replace('°', '도'));
  const outLabel = <span className="compare__value">{ko.ruler.outdoor} {o}</span>;

  let labels;
  if (indoor === null) labels = <>{outLabel}<span className="compare__unknown">{ko.ruler.indoorUnknown}</span></>;
  else {
    const inLabel = <span className="compare__value">{ko.ruler.indoor} {degrees(indoor)}</span>;
    const diff = <span className="compare__diff">{ko.ruler.diff(degrees(Math.abs(indoor - outdoor)))}</span>;
    labels = outdoor <= indoor ? <>{outLabel}{diff}{inLabel}</> : <>{inLabel}{diff}{outLabel}</>;
  }
  const lo = indoor === null ? null : (outdoor <= indoor ? { v: outdoor, i: 0 as const } : { v: indoor, i: 1 as const });
  const hi = indoor === null ? null : (outdoor <= indoor ? { v: indoor, i: 1 as const } : { v: outdoor, i: 0 as const });
  return <figure className="compare">
    <figcaption className="sr-only">{sr}</figcaption>
    <div className="compare__labels type-caption" aria-hidden="true">{labels}</div>
    <div className="compare__track" ref={track} aria-hidden="true">
      {lo && hi && <span className={`compare__range${lo.i === 1 ? " compare__range--warm-first" : ""}`} style={{ left: pos(lo.i, lo.v), width: `calc(${pos(hi.i, hi.v)} - ${pos(lo.i, lo.v)})` }}/>}
      <span className="compare__dot compare__dot--outdoor" style={{ left: pos(0, outdoor) }}/>
      {indoor !== null && <span className="compare__dot compare__dot--indoor" style={{ left: pos(1, indoor) }}/>}
    </div>
  </figure>;
}
