// /garden: 숨숨이네 집으로 가는 7일 출석 여정. 매일 도장을 하나씩 찍으며 길 끝의 숨숨이네 집에 다가간다.
// 출석 기록·연속/누적 계산·해금·선물 상자는 모두 closet/ 의 것을 그대로 쓴다. 이 화면은 그것을 '도장판'으로 보여 줄 뿐이다.
// 보상은 숨숨이에게 다는 소품이다. 도장이 찍힌 뒤 잠시 있다가 보상 상자가 나타나고, 열면 소품 이름·설명과 '숨숨이 꾸미기'로 가는 길이 보인다. 7번째 도장(집 도착)에는 특별 소품을 준다.
// 기록은 이 기기에만 남는다(서버에 이 기능이 아직 없다). 개발 중에는 ?days=4&done=0 처럼 도장판의 단계를 미리 볼 수 있다(운영 빌드에서는 무시).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BottomNav } from '../../components/BottomNav';
import { Button, IconButton, ModePill } from '../../components/basics';
import type { MetaOut } from '../../contracts';
import { ko } from '../../copy/ko';
import { GiftSheet } from '../closet/GiftSheet';
import { ITEMS, WIRED_ACTIVITIES, type Item } from '../closet/items';
import { Miniature } from '../closet/Miniature';
import { SumsumStage } from '../closet/SumsumStage';
import { checkIn, closetOn, dayKey, isOwned, markTold, propsFor, streaks, untold, type ClosetState } from '../closet/store';
import { useCloset } from '../closet/useCloset';
import { GiftIcon, StampPath } from './StampJourney';
import { WEEK, weekFilled } from './stages';

const CHEER = ['오늘도 와 줘서 고마워!', '한 걸음 더 가까워졌어.', '기다리고 있었어!', '내일도 놀러 와 줄 거지?'];
const WAIT = ['도장을 다 모으면 우리 집에서 만나!', '천천히 와도 괜찮아. 기다릴게.', '오늘은 어떤 도장일까?'];

/** 다음 선물: 아직 못 받은, 앱과 이어진 조건 중 가장 가까운 것. */
export function nextReward(s: ClosetState, total: number, current: number): { item: Item; left: number } | null {
  let best: { item: Item; left: number } | null = null;
  for (const it of ITEMS) {
    const c = it.cond;
    if (!c || isOwned(s, it)) continue;
    let left: number;
    if (c.type === 'streak') left = c.n - current;
    else if (c.type === 'total') left = c.n - total;
    else if (WIRED_ACTIVITIES.includes(c.key)) left = c.n - (s.activity[c.key] ?? 0);
    else continue;
    if (left > 0 && (!best || left < best.left)) best = { item: it, left };
  }
  return best;
}

/** 개발 중 미리보기: ?days=N(누적 출석일)&done=0|1. 운영 빌드에서는 항상 null. */
function usePreview(): { days: number; done: boolean } | null {
  const { search } = useLocation();
  return useMemo(() => {
    if (!import.meta.env.DEV) return null;
    const q = new URLSearchParams(search), d = Number(q.get('days'));
    return q.has('days') && Number.isFinite(d) && d >= 0 ? { days: Math.floor(d), done: q.get('done') !== '0' } : null;
  }, [search]);
}
const md = (k: string) => `${+k.slice(5, 7)}/${+k.slice(8, 10)}`;

export function GardenPage({ meta }: { meta: MetaOut }) {
  const navigate = useNavigate();
  const s = useCloset();
  const preview = usePreview();
  const today = dayKey(new Date());
  const realTotal = new Set(s.days).size;
  const total = preview ? preview.days : realTotal;
  const done = preview ? preview.done : s.days.includes(today);
  const cur = preview ? preview.days : streaks(s.days, today).current;
  const filled = weekFilled(total, done);
  const arrived = filled === WEEK && done;
  const gifts = preview ? [] : untold(s);
  const next = preview || !closetOn() ? null : nextReward(s, realTotal, cur);
  const round = Math.floor((Math.max(0, total - (done ? 1 : 0))) / WEEK) + 1;
  // 이번 여정에서 찍힌 도장의 실제 출석 날짜(가장 최근 filled 개)
  const dates = useMemo(() => (preview || filled === 0 ? [] : [...new Set(s.days)].sort().slice(-filled).map(md)), [preview, filled, s.days]);

  const [fresh, setFresh] = useState<number | null>(null); // 방금 찍은 도장(애니메이션)
  const [arrive, setArrive] = useState(0); // 방금 집에 도착했다(연출 다시 재생용)
  const [note, setNote] = useState('');
  const [line, setLine] = useState(() => WAIT[total % WAIT.length]);
  const [sheet, setSheet] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);


  function visit() {
    if (done || preview) return;
    const { state, fresh } = checkIn(today);
    const got = closetOn() ? fresh : []; // 꾸미기를 꺼 둔 동안에는 보상 안내를 하지 않는다
    const f = weekFilled(new Set(state.days).size, true);
    setFresh(f - 1);
    if (f === WEEK) { setArrive(n => n + 1); setLine('어서 와! 드디어 만났다.'); setNote('도장 7개를 모두 모아 숨숨이네 집에 도착했어요'); }
    else { setLine(CHEER[f % CHEER.length]); setNote(got.length ? `${f}번째 도장을 찍었어요. 보상이 도착했어요` : `${f}번째 도장을 찍었어요`); }
    if (got.length) timer.current = window.setTimeout(() => setSheet(true), 1000); // 도장이 찍히는 모습을 먼저 보여 준 뒤 보상이 나타난다
  }
  function closeGift(_go: boolean, opened: boolean) { if (opened) markTold(gifts); setSheet(false); }

  const left = WEEK - filled;
  const hint = done ? (arrived ? '내일부터 새 여정이 시작돼요.' : '내일 또 도장을 찍으러 와요.') : '오늘의 출석 도장을 찍어주세요.';
  return <div className="v3-page has-nav warm sj">
    <ModePill mode={meta.mode}/>
    <header className="sj-top">
      <IconButton icon="back" label={ko.common.back} onClick={() => navigate('/home')}/>
      <h1 className="sj-top__h">숨숨이네 집</h1>
      {closetOn() ? <Link to="/closet" className="sj-top__link">숨숨이 꾸미기{gifts.length > 0 && <i aria-label="새 선물이 있어요"/>}</Link> : <span/>}
    </header>
    <main id="main" tabIndex={-1} className="sj-main">
      <section className="sj-card" aria-labelledby="sj-title">
        <div className="sj-head">
          <div>
            <p className="sj-kicker">숨숨이네 집으로 가는 길{round > 1 ? ` · ${round}번째 여정` : ''}</p>
            <h2 id="sj-title" className="sj-title">7일 출석 여정</h2>
            <p className="sj-sub">{cur > 1 ? `연속 ${cur}일째 · ` : ''}매일 한 걸음씩 숨숨이에게 가까워져요.</p>
          </div>
          <p className="sj-count" key={filled} aria-label={`7일 중 ${filled}일 출석`}><b>{filled}</b> / {WEEK}</p>
        </div>
        <div className="sj-bar" role="progressbar" aria-valuemin={0} aria-valuemax={WEEK} aria-valuenow={filled} aria-label="출석 진행률"><i style={{ width: `${(filled / WEEK) * 100}%` }}/></div>

        <StampPath filled={filled} doneToday={done} dates={dates} fresh={fresh}/>

        <div className={`sj-home${arrived ? ' is-arrived' : ''}`} key={arrive} data-testid="sj-home">
          <div className="sj-home__who">
            <SumsumStage situation="normal" set={propsFor(s, 'normal')} label="숨숨이네 집의 숨숨이"/>
          </div>
          <div className="sj-home__txt">
            <p className="sj-home__name">숨숨이네 집</p>
            <p className="sj-home__say" aria-hidden="true">“{line}”</p>
            <p className="sj-home__state">{arrived ? '도착했어요! 숨숨이가 반겨 줘요.' : left === 1 && !done ? '오늘 도장을 찍으면 만나요.' : `도장 ${left}개를 더 모으면 만나요.`}</p>
          </div>
          {arrived && <i className="sj-home__spark" aria-hidden="true"><b>✦</b><b>♥</b><b>✧</b><b>♥</b></i>}
        </div>

        {gifts.length > 0 && <button type="button" className="sj-gift" onClick={() => setSheet(true)} aria-label="선물 상자 열기">
          <GiftIcon/><span><b>보상이 도착했어요</b><small>눌러서 소품을 확인해요 ({gifts.length}개)</small></span>
        </button>}

        <div className="sj-foot">
          <div className="sj-foot__txt">
            <p className="sj-hint">{note || hint}</p>
            {next && <p className="sj-next" data-testid="sj-next"><Miniature slot={next.item.slot} id={next.item.id} className="sj-next__img"/><span>{next.left === 1 && !done ? '오늘 출석하면 받아요' : `선물까지 ${next.left}일`} · {next.item.name}</span></p>}
          </div>
          <Button onClick={visit} disabled={done || !!preview}>{done ? '출석 완료' : '출석하기'}</Button>
        </div>
      </section>
      <p className="sj-small">{closetOn() ? '쉬어도 괜찮아요. 받은 소품은 그대로 남아요. 기록은 이 기기에만 저장돼요.' : '쉬어도 괜찮아요. 기록은 이 기기에만 저장돼요.'}</p>
      <p className="sr-only" role="status">{note || line}</p>
    </main>
    {sheet && gifts.length > 0 && <GiftSheet items={gifts} onClose={closeGift}/>}
    <BottomNav current="home"/>
  </div>;
}
