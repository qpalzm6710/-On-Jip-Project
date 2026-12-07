// 따뜻한 미니멀 디자인의 홈: 한 화면이 위에서 아래로 시간 순서대로 이어진다.
//  머리글 → 날짜·동네 → 두 줄 안내 → 큰 바깥 기온 → 지금 할 일 한 문장 → 오늘의 기온 변화(그래프) → 알약 한 줄 → 체감 응답 → 마지막 갱신·더보기.
// 값은 기존 홈과 같은 API·규칙에서 온다. 실내 온도는 숫자로 추정해 보이지 않고, 예보·예시가 없으면 그래프도 그리지 않는다.
// 자료가 없거나 오래됐을 때만 그 상태 문구를 보여 주고, 평소에는 상태 상자를 두지 않는다.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { Button, DataStatus, ModePill } from '../components/basics';
import { PushSheet, usePush } from '../components/PushSheet';
import type { HomeResponse, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { clock, clockShort, degrees } from '../format';
import { headline, indoorTemp, outdoorTemp } from '../home-model';
import { oj } from '../onjip/copy';
import { actionSequence } from '../onjip/sequence';
import { WhySheet } from '../onjip/WhySheet';
import { modeOf, SAMPLE_EXPECTED_WON, won } from '../onjip/Goal';
import { Allowance } from '../onjip/Allowance';
import { heatAlert } from '../onjip/heat';
import { activePredictor, hottestHour, usableHours } from '../onjip/predict';
import { reasonOf } from '../onjip/reason';
import { Sumsum } from '../onjip/Sumsum';
import { outfitAdvice } from '../onjip/outfit';
import { closetOn, untold } from '../onjip/closet/store';
import { DemoDay, useDemoDay, type DemoDayState } from '../onjip/DemoDay';
import { useCloset } from '../onjip/closet/useCloset';
import { sumsumFor } from '../onjip/sumsumKind';
import { readLocal } from '../onjip/store';
import { thermalView } from '../onjip/thermal';
import { useHome } from '../onjip/useHome';
import { WarmChart } from '../onjip/WarmChart';
import { IndoorSheet } from './HomePage';
import { HeatSheet } from './OnjipHome';

// 시온의 핵심인 환기·냉방 안내는 더보기에 숨기지 않고 홈에 항상 보여 준다.
const GUIDES = [
  { to: '/info/ventilation', title: '환기', text: '창문을 언제 열면 좋은지' },
  { to: '/info/cooling', title: '냉방', text: '에어컨을 언제 켜고 끌지' },
];
const KST = 'Asia/Seoul';
const dateLine = (iso: string) => new Intl.DateTimeFormat('ko-KR', { timeZone: KST, month: 'long', day: 'numeric', weekday: 'short' }).format(new Date(iso));

export function WarmHome({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const { home, error, loading, refresh } = useHome(onError);
  const day = useDemoDay(meta, refresh, onError); // D-094: 권고가 바뀌면 WarmView 가 새로 그려지므로 여기서 들고 있는다
  if (!home) return <div className="v3-page has-nav warm">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      {loading ? <p role="status" className="wm-loading">{oj.home.loading}</p>
        : <DataStatus title={ko.common.serverError} text={error || ko.common.serverErrorHint}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
    </main>
    <BottomNav current="home"/>
  </div>;
  return <WarmView key={home.recommendation.recommendation_id} home={home} day={day} error={error} loading={loading} refresh={refresh} onError={onError}/>;
}

function WarmView({ home, day, error, loading, refresh, onError }: { home: HomeResponse; day: DemoDayState; error: string; loading: boolean; refresh: () => Promise<void>; onError: (e: unknown) => void }) {
  const w = oj.warm, h = oj.home;
  const push = usePush();
  const [pushOpen, setPushOpen] = useState(false);
  const [heatOpen, setHeatOpen] = useState(false);
  // 집 안 온도 입력(D-063). 직접 잰 온도가 있어야 냉방(28℃)·위험(30℃) 안내가 나간다. 추정으로는 판단하지 않는다.
  const [indoorOpen, setIndoorOpen] = useState(false);
  const indoor = indoorTemp(home);
  const measure = home.indoor_thermal?.measure_suggested === true;
  const estimated = home.indoor_thermal?.valid === true; // 서버의 추정 수준인가(재지 않은 값)
  const [why, setWhy] = useState(false); // 추천 이유 바텀시트
  const closet = useCloset();
  const gifts = untold(closet).length;
  const hours = usableHours(home).slice(0, 10);
  const hot = hottestHour(hours);
  const prediction = activePredictor({ home, hours: usableHours(home), mode: home.mode });
  const level = thermalView(home, prediction).current;
  const out = outdoorTemp(home);
  const tempQ = home.outdoor.values.temp_c?.quality;
  const alert = heatAlert(home);
  const local = readLocal();
  const mode = modeOf(local);
  const { title, body } = headline(home);
  const holding = home.recommendation.action_code === 'HOLD_DATA_MISSING';
  const reason = holding ? null : reasonOf(home);
  const dong = home.household.region?.eupmyeondong ?? null;
  const hotText = hot ? clockShort(hot.valid_at) : null;
  const updated = clock(home.generated_at);
  const stale = tempQ === 'stale';
  const observed = clockShort(home.outdoor.values.temp_c?.observed_at);
  // 행동의 종류 표시와 추천 근거(이미 화면에 있는 값만 2~3줄로 모은다. 없는 값은 줄을 만들지 않는다).
  const codes = home.recommendation.reason_codes, ac = home.recommendation.action_code;
  const tag = holding ? null : ac === 'VENTILATE' ? '환기' : ac === 'USE_COOLING' ? '냉방' : ac === 'BLOCK_HEAT' ? '열기 차단' : ac === 'CLOSE_WINDOW' ? (codes.includes('AIR_QUALITY_BAD') || codes.includes('PRECIPITATION') || codes.includes('STRONG_WIND') ? '창문 닫기' : '열기 차단') : null;
  const seq = actionSequence(home, tag, title); // 이어서 할 행동(없으면 비어 있다). 홈에는 '이어서'만, 전체 순서는 추천 이유 안에 보여 준다
  const outfitNow = alert ? null : outfitAdvice(home); // 안내 방식 아래에 작게 한 줄(폭염 주의 중에는 숨김)

  return <div className="v3-page has-nav warm" data-heat={alert ? 'on' : undefined}>
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      <header className="wm-top">
        <span className="wm-logo"><Logo size="sm"/></span>
        <span className="wm-date">{dateLine(home.generated_at)}{dong ? ` · ${dong}` : ''}</span>
      </header>

      <DemoDay day={day} current={home.demo_scenario ?? null} pushStatus={push.status} onPush={() => setPushOpen(true)}/>

      {error && <DataStatus kind="stale" title={ko.common.serverError} text={error}><Button variant="secondary" disabled={loading} onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}

      <section className="wm-hero" aria-labelledby="wm-h">
        <Sumsum kind={sumsumFor(home)}/>
        <p className="wm-temp"><span aria-label={out !== null ? degrees(out) : ko.common.missing}>{out !== null ? degrees(out) : '–'}</span><small>{w.outdoorNow}{observed ? ` · ${observed}` : ''}</small>{alert && <em className="wm-badge" aria-hidden="true">{h.alertBadge}</em>}</p>
        <h1 id="wm-h" className="wm-headline">{holding ? title : reason ? `${reason}.` : w.leadFallback}</h1>
        {stale && <p className="wm-state">{w.staleTemp}</p>}
        <div className="wm-action">{!holding && <span className="wm-action__k">{tag ? `${w.todoKicker} · ${tag}` : w.todoKicker}</span>}{holding ? body : title}
          {!holding && <button type="button" className="wm-why" aria-haspopup="dialog" onClick={() => setWhy(true)}>{w.whyOpen}<span aria-hidden="true"> ›</span></button>}
        </div>
        {!holding && (tag || seq.length > 1) && <div className="wm-seq"><p className="wm-seq__t">{w.seqTitle}</p>{seq.length > 1 ? <ol>{seq.slice(1).map(q => <li key={q.key}><span>{q.when}</span><b>{q.what}</b></li>)}</ol> : <p className="wm-seq__none">{w.seqNone}</p>}</div>}
        {alert && <button type="button" className="wm-link wm-link--alert" aria-haspopup="dialog" onClick={() => setHeatOpen(true)}><span className="wm-alert__title sr-only">{h.alertTitle}</span><span className="wm-alert__cta">{h.alertText}<span aria-hidden="true" className="wm-alert__arrow"><Icon name="chevronRight" size={13}/></span></span></button>}
      </section>

      {mode === 'saving' && !alert && <Allowance/>}
      {mode === 'saving' && !alert && local.savingGoalWon !== null && home.mode === 'demo' && (() => { const pct = Math.round(SAMPLE_EXPECTED_WON / local.savingGoalWon * 100); return <section className="wm-sec" aria-label="이번 달 목표">
        <p className="wm-goal-bar__row"><span>이번 달 목표 {won(local.savingGoalWon)}<span className="wm-tag">예시</span></span><b>예상 {won(SAMPLE_EXPECTED_WON)} · {pct}%</b></p>
        <div className="wm-progress" style={{ height: 6, borderRadius: 3, background: '#dde8d0', overflow: 'hidden' }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} aria-label="이번 달 목표 대비 예상 요금(예시)"><i style={{ display: 'block', height: '100%', borderRadius: 3, background: '#a9bf92', width: `${Math.min(100, pct)}%` }}/></div>
        <p className="wm-goal-hint"><span>{tag === '환기' ? w.savingHint.ventilate : tag === '열기 차단' ? w.savingHint.block : ''}</span><Link to="/report" className="wm-link">{w.reportLink}</Link></p>
      </section>; })()}

      {hours.length >= 2 ? <section className="wm-sec" aria-labelledby="wm-c">
        <h2 id="wm-c" className="wm-sec__title">{w.chartTitle}<span className="wm-tag">{w.forecastTag}</span></h2>
        <p className="wm-note wm-chartlead">{w.chartLead}</p>
        <WarmChart hours={hours} hot={hot} label={w.chartLabel(hotText, hot ? degrees(hot.temp_c as number) : null)} nowIso={home.generated_at} nowLabel={w.chartNow}/>
        {hotText && <p className="wm-hotline"><b>{w.recoHot(hotText)}</b><span>{w.hotHint}</span></p>}
        <p className="wm-note"><Link to="/hourly" className="wm-link">{w.recoHourly}</Link></p>
        {level && <p className="wm-note wm-est">{(estimated ? w.thermalNowEstimate : w.thermalNow)(oj.dash.thermal.levels[level] ?? '')}<br/>{prediction.kind === 'sample' ? w.estSample : prediction.kind === 'model' ? w.estModel : w.estServer}{updated ? <><br/>{w.updated(updated)}</> : ''}</p>}
      </section> : !holding && <p className="wm-state">{w.noForecast}</p>}

      <section className="wm-sec wm-guide" aria-labelledby="wm-g">
        <h2 id="wm-g" className="wm-sec__title">{w.guideTitle}</h2>
        <div className="wm-guide__grid">{GUIDES.map(g => <Link key={g.to} to={g.to} className="wm-guide__card"><b>{g.title}</b><small>{g.text}</small><span aria-hidden="true">›</span></Link>)}</div>
      </section>

      {measure && <section className="wm-sec wm-measure" aria-label={w.indoorRow}>
        <p className="wm-line">{w.measureAsk}</p>
        <p className="wm-note">{w.measureWhy} <button type="button" className="wm-link" aria-haspopup="dialog" onClick={() => setIndoorOpen(true)}>{w.indoorEnter}</button></p>
      </section>}

      <ul className="wm-list">
        <li data-tour="indoor"><button type="button" onClick={() => setIndoorOpen(true)} aria-haspopup="dialog"><span>{w.indoorRow}</span><b>{indoor !== null ? w.indoorEntered(degrees(indoor), clockShort(home.indoor?.entered_at)) : w.indoorEnter}</b></button></li>
        {closetOn() && <li><Link to="/closet"><span>숨숨이 꾸미기</span><b>{gifts ? '새 선물' : '꾸미기'}</b></Link></li>}
        <li><Link to="/mode"><span>{w.guideWay}</span><b>{mode === 'saving' ? (local.savingGoalWon !== null ? w.waySavingGoal(won(local.savingGoalWon)) : w.waySaving) : w.wayComfort}</b></Link></li>
        {(local.notify === 'yes' && (push.status === 'off' || push.status === 'needsInstall')) && <li><button type="button" onClick={() => setPushOpen(true)} aria-haspopup="dialog"><span>{h.pushCard}</span><b>{h.pushCardButton}</b></button></li>}
        {outfitNow && <li><Link to="/outfit"><span>{oj.outfit.title}<span className="wm-tag">{oj.outfit.tag}</span></span><b>{oj.outfit.rowValue[outfitNow.rain ? 'rain' : outfitNow.snow ? 'snow' : outfitNow.level] ?? ''}</b></Link></li>}
      </ul>

      <footer className="wm-foot">
        <span>{updated ? w.updated(updated) : w.updatedUnknown}</span>
      </footer>
    </main>
    {why && <WhySheet home={home} tag={tag} out={out} indoor={indoor} seq={seq} onClose={() => setWhy(false)}/>}
    {heatOpen && <HeatSheet home={home} hotText={hotText} onClose={() => setHeatOpen(false)}/>}
    {pushOpen && <PushSheet push={push} onClose={() => setPushOpen(false)}/>}
    {indoorOpen && <IndoorSheet home={home} disabled={false} refresh={refresh} onError={onError} onClose={() => setIndoorOpen(false)}/>}
    <BottomNav current="home"/>
  </div>;
}
