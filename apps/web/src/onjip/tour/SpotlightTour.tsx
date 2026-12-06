// 서비스 이용 가이드: 실제 앱 화면 위에서, 설명할 요소만 밝게 보여 주고 나머지는 어둡게 덮는다.
// 다음 단계로 가면 해당 화면으로 실제로 이동하고, 필요한 위치까지 스크롤한다. 화면 사진은 쓰지 않는다.
// 설명할 요소가 그 화면에 없으면(예: 아직 집 안 온도 안내가 없는 날) 그 단계는 건너뛴다.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { TOUR_GROUPS, TOUR_STEPS } from './steps';
import { endTour, goTour, startTour, tourPending, useTour } from './tourStore';

type Box = { top: number; left: number; width: number; height: number };
const PAD = 6;       // 강조 영역 둘레 여백(px)
const GAP = 12;      // 강조 영역과 말풍선 사이
const FIND_MS = 2500; // 이 시간 안에 요소가 안 나타나면 그 단계는 건너뛴다

const find = (targets: string[]): { el: HTMLElement; idx: number } | null => {
  for (let idx = 0; idx < targets.length; idx++) { const el = document.querySelector<HTMLElement>(targets[idx]!); if (el && el.getClientRects().length) return { el, idx }; }
  return null;
};

export function SpotlightTour() {
  const { active, index, replay, sample } = useTour();
  const loc = useLocation();
  const navigate = useNavigate();
  const step = TOUR_STEPS[index];
  const [box, setBox] = useState<Box | null>(null);
  const [tip, setTip] = useState<{ top: number; left: number; width: number } | null>(null);
  const dir = useRef<1 | -1>(1);
  const tipRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => { endTour(); navigate(sample ? '/start' : replay ? '/settings' : '/home', { replace: true }); }, [navigate, replay, sample]); // 예시 투어는 끝나면 가입 흐름(숨숨이 튜토리얼)으로 돌아간다
  const move = useCallback((to: number) => {
    if (to < 0) return;
    if (to >= TOUR_STEPS.length) { close(); return; }
    dir.current = to > index ? 1 : -1; setBox(null); setTip(null); goTour(to);
  }, [index, close]);

  // 가입 직후 첫 투어를 끝내기 전에 새로고침했다면 홈에서 이어서 보여 준다.
  useEffect(() => { if (!active && tourPending() && loc.pathname === '/home') startTour(); }, [active, loc.pathname]);

  // 단계의 화면으로 이동
  useEffect(() => { if (active && step && loc.pathname !== step.route) navigate(step.route, { replace: true }); }, [active, step, loc.pathname, navigate]);

  // 요소를 찾아(나타날 때까지 기다림) 보이는 위치로 스크롤하고, 위치를 계속 따라간다.
  useEffect(() => {
    if (!active || !step || loc.pathname !== step.route) return;
    let alive = true, scrolled = false;
    const t0 = Date.now();
    const measure = () => {
      if (!alive) return;
      const hit = find(step.targets);
      const el = hit?.el;
      if (!el) { if (Date.now() - t0 > FIND_MS) move(index + dir.current); return; }
      if (!scrolled) {
        scrolled = true;
        const r = el.getBoundingClientRect(), vh = window.innerHeight;
        const want = r.height < vh * 0.45 ? vh * 0.14 : 72; // 작은 요소는 위쪽에 두어 아래에 말풍선 자리를 만든다
        window.scrollBy({ top: r.top - want, behavior: 'auto' });
      }
      // 같이 강조할 이웃 요소가 있으면 모두 감싼다.
      const rs = [el, ...(step.also ?? []).map(q => document.querySelector<HTMLElement>(q)).filter((x): x is HTMLElement => !!x && x.getClientRects().length > 0)].map(x => x.getBoundingClientRect());
      const r = { top: Math.min(...rs.map(x => x.top)), bottom: Math.max(...rs.map(x => x.bottom)), left: Math.min(...rs.map(x => x.left)), right: Math.max(...rs.map(x => x.right)) };
      const top = Math.max(r.top - PAD, 0), bottom = Math.min(r.bottom + PAD, window.innerHeight);
      const next = { top, left: Math.max(r.left - PAD, 0), width: Math.min(r.right - r.left + PAD * 2, window.innerWidth), height: Math.max(bottom - top, 0) };
      setBox(prev => prev && prev.top === next.top && prev.left === next.left && prev.width === next.width && prev.height === next.height ? prev : next);
    };
    measure();
    const id = window.setInterval(measure, 120);
    window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true);
    return () => { alive = false; window.clearInterval(id); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [active, step, index, loc.pathname, move]);

  // 말풍선: 앱 화면(가운데 열) 안에서, 강조 영역과 겹치지 않게 위나 아래에 둔다.
  useLayoutEffect(() => {
    if (!box || !tipRef.current) return;
    const col = document.querySelector('.resident__column')?.getBoundingClientRect();
    const left0 = Math.max(col?.left ?? 0, 0), width0 = Math.min(col?.width ?? window.innerWidth, window.innerWidth);
    const width = Math.min(width0 - 24, 340), left = left0 + (width0 - width) / 2;
    const h = tipRef.current.offsetHeight, vh = window.innerHeight;
    const nav = (document.querySelector('.bottom-nav') as HTMLElement | null)?.offsetHeight ?? 0;
    const room = { below: vh - nav - (box.top + box.height) - GAP, above: box.top - GAP };
    let top: number;
    if (room.below >= h + 8) top = box.top + box.height + GAP;
    else if (room.above >= h + 8) top = box.top - GAP - h;
    else top = Math.max(vh - nav - h - 12, 12); // 강조 영역이 너무 크면 아래쪽에 고정
    setTip(prev => prev && prev.top === top && prev.left === left && prev.width === width ? prev : { top, left, width });
  }, [box, step?.title]);

  useEffect(() => { if (tip) nextRef.current?.focus({ preventScroll: true }); }, [index, !!tip]);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [active, close]);

  if (!active || !step) return null;
  const last = index === TOUR_STEPS.length - 1;
  return <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-t" aria-describedby="tour-d">
    <div className="tour__shield"/>
    {box && <div className="tour__hole" style={{ top: box.top, left: box.left, width: box.width, height: box.height }}/>}
    <div ref={tipRef} className="tour__tip" style={tip ? { top: tip.top, left: tip.left, width: tip.width } : { visibility: 'hidden', top: 0, left: 0 }}>
      <p className="tour__count" aria-live="polite">{step.kicker} · {step.group + 1} / {TOUR_GROUPS}</p>
      <h2 id="tour-t" className="tour__title">{step.title}</h2>
      <p className="tour__lead">{step.lead}</p>
      <p id="tour-d" className="tour__text">{step.text}</p>
      {step.note && <p className="tour__note">{step.note}</p>}
      {/* 예시 투어의 모든 단계에 붙인다: 뒤 단계의 숫자도 예시 자료라서, 실제 우리 집 값으로 보이면 안 된다(AGENTS.md 3, D-092). */}
      {sample && <p className="tour__sample">{index === 0 ? '예시 화면이에요. 우리 집 정보는 곧 직접 입력해요.' : '예시 화면이에요. 실제 우리 집 값이 아니에요.'}</p>}
      <div className="tour__nav">
        {!last && <button type="button" className="tour__skip" onClick={close}>건너뛰기</button>}
        <span className="tour__sp"/>
        {index > 0 && <button type="button" className="tour__prev" onClick={() => move(index - 1)}>이전</button>}
        <button type="button" ref={nextRef} className="tour__next" onClick={() => move(index + 1)}>{last ? '완료' : '다음'}</button>
      </div>
    </div>
  </div>;
}
