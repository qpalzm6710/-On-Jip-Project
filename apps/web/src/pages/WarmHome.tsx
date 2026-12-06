// 따뜻한 미니멀 디자인의 홈: 한 화면이 위에서 아래로 시간 순서대로 이어진다.
//  머리글 → 날짜·동네 → 두 줄 안내 → 큰 바깥 기온 → 지금 할 일 한 문장 → 오늘의 기온 변화(그래프) → 알약 한 줄 → 체감 응답 → 마지막 갱신·더보기.
// 값은 기존 홈과 같은 API·규칙에서 온다. 실내 온도는 숫자로 추정해 보이지 않고, 예보·예시가 없으면 그래프도 그리지 않는다.
// 자료가 없거나 오래됐을 때만 그 상태 문구를 보여 주고, 평소에는 상태 상자를 두지 않는다.
import { useEffect, useState } from 'react';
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
import { api } from '../api';
import type { HouseholdOut, TariffPlanOut } from '../contracts';
import { modeOf, SAMPLE_EXPECTED_WON, won } from '../onjip/Goal';
import { hasCoolingMargin, hoursPerDayRange, SAMPLE_PLAN } from '../onjip/Plan';
import { GoalGauge } from '../onjip/GoalGauge';
import { heatAlert } from '../onjip/heat';
import { activePredictor, hottestHour, usableHours } from '../onjip/predict';
import { reasonOf } from '../onjip/reason';
import { Sumsum } from '../onjip/Sumsum';
import { outfitAdvice } from '../onjip/outfit';
import { closetOn, untold } from '../onjip/closet/store';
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
  if (!home) return <div className="v3-page has-nav warm">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      {loading ? <p role="status" className="wm-loading">{oj.home.loading}</p>
        : <DataStatus title={ko.common.serverError} text={error || ko.common.serverErrorHint}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
    </main>
    <BottomNav current="home"/>
  </div>;
  return <WarmView key={home.recommendation.recommendation_id} home={home} error={error} loading={loading} refresh={refresh} onError={onError}/>;
}

function WarmView({ home, error, loading, refresh, onError }: { home: HomeResponse; error: string; loading: boolean; refresh: () => Promise<void>; onError: (e: unknown) => void }) {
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
  // 목표 안에서 남는 하루 냉방 시간: 서버가 요금표로 계산한 추정(데모는 화면 모양용 예시). 비용 절감 모드에서만 불러온다.
  const [plan, setPlan] = useState<TariffPlanOut>();
  const [coolingW, setCoolingW] = useState<number | null>(null);
  const demoHome = home.mode === 'demo', savingOn = mode === 'saving';
  useEffect(() => {
    if (demoHome || !savingOn) return;
    api<TariffPlanOut>('/api/v1/tariff/plan').then(setPlan, () => setPlan(undefined));
    api<HouseholdOut>('/api/v1/households/current').then(h => setCoolingW(h.cooling_power_w ?? null), () => setCoolingW(null));
  }, [demoHome, savingOn]);
  const planShown = demoHome ? SAMPLE_PLAN : plan;
  const planCoolingW = demoHome ? 600 : coolingW;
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
  const seq = actionSequence(home, usableHours(home), tag, hot, title); // 이어서 할 행동(없으면 비어 있다). 홈에는 '이어서'만, 전체 순서는 추천 이유 안에 보여 준다
  const outfitNow = alert ? null : outfitAdvice(home); // 안내 방식 아래에 작게 한 줄(폭염 주의 중에는 숨김)

  return <div className="v3-page has-nav warm" data-heat={alert ? 'on' : undefined}>
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      <header className="wm-top">
        <span className="wm-logo"><Logo size="sm"/></span>
        <span className="wm-date">{dateLine(home.generated_at)}{dong ? ` · ${dong}` : ''}</span>
      </header>

      {error && <DataStatus kind="stale" title={ko.common.serverError} text={error}><Button variant="secondary" disabled={loading} onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}

      <section className="wm-hero" aria-labelledby="wm-h">
        <Sumsum kind={sumsumFor(home)}/>
        <p className="wm-temp"><span aria-label={out !== null ? degrees(out) : ko.common.missing}>{out !== null ? degrees(out) : '–'}</span><small>{w.outdoorNow}{observed ? ` · ${observed}` : ''}</small>{alert && <em className="wm-badge" aria-hidden="true">{h.alertBadge}</em>}</p>
        <h1 id="wm-h" className="wm-headline">{holding ? title : reason ? `${reason}.` : w.leadFallback}</h1>
        {stale && <p className="wm-state">{w.staleTemp}</p>}
        <div className="wm-action">{!holding && <span className="wm-action__k">{tag ? `${w.todoKicker} · ${tag}` : w.todoKicker}</span>}{holding ? body : title}
          {!holding && <button type="button" className="wm-why" aria-haspopup="dialog" onClick={() => setWhy(true)}>{w.whyOpen}<span aria-hidden="true"> ›</span></button>}
        </div>
        {!holding && tag && <div className="wm-seq"><p className="wm-seq__t">{w.seqTitle}</p>{seq.length > 1 ? <ol>{seq.slice(1).map(q => <li key={q.key}><span>{q.when}</span><b>{q.what}</b></li>)}</ol> : <p className="wm-seq__none">{w.seqNone}</p>}</div>}
        {alert && <button type="button" className="wm-link wm-link--alert" aria-haspopup="dialog" onClick={() => setHeatOpen(true)}><span className="wm-alert__title sr-only">{h.alertTitle}</span><span className="wm-alert__cta">{h.alertText}<span aria-hidden="true" className="wm-alert__arrow"><Icon name="chevronRight" size={13}/></span></span></button>}
      </section>

      {mode === 'saving' && !alert && local.savingGoalWon !== null && hasCoolingMargin(planShown) && (() => {
        const goal = local.savingGoalWon, demo = home.mode === 'demo', room = (planShown.delta_kwh ?? 0) >= 0;
        const span = hoursPerDayRange(planShown.delta_cooling_hours_per_day);
        const pct = Math.round(SAMPLE_EXPECTED_WON / goal * 100); // 이번 달 쓴 금액은 서버에 없어 시연에서만 예시로 그린다
        const monthLabel = new Intl.DateTimeFormat('ko-KR', { timeZone: KST, month: 'long' }).format(new Date(home.generated_at));
        return <section className="wm-sec wm-cg" aria-labelledby="wm-cg-t">
          <div className="wm-cg__head"><h2 id="wm-cg-t" className="wm-sec__title">오늘의 냉방 가이드</h2><span className="wm-cg__pill">절약 모드</span></div>
          <div className="wm-cg__panel">
            <p className="wm-cg__big">{room ? `하루 ${span} 더 사용해도 이번 달 목표 안에 있어요` : `하루 ${span}만 덜 사용하면 이번 달 목표에 맞아요`}</p>
            {!room && <p className="wm-cg__sub">더운 날은 참지 말고 켜세요. 건강이 먼저예요.</p>}
            <hr className="wm-cg__rule"/>
            <p className="wm-cg__row"><span>이번 달 목표</span><b>{won(goal)}</b></p>
            {demo && <>
              <p className="wm-cg__row"><span>현재 사용 금액</span><b>{won(SAMPLE_EXPECTED_WON)} ({pct}%)</b></p>
              <GoalGauge used={SAMPLE_EXPECTED_WON} goal={goal} label="이번 달 목표 대비 현재 사용 금액(예시)"/>
            </>}
          </div>
          <p className="wm-cg__foot wm-cg__foot--note">지난달 사용 패턴과 이번 달 목표를 바탕으로 계산한 예상이에요.</p>
          <p className="wm-cg__foot"><span>{planCoolingW ? `에어컨 ${planCoolingW.toLocaleString('ko-KR')}W 기준` : '에어컨 소비전력은 일반 값으로 어림했어요'}</span>{demo && <span>{monthLabel} 기준 예시</span>}</p>
          <p className="wm-goal-hint"><span>{tag === '환기' ? w.savingHint.ventilate : tag === '열기 차단' ? w.savingHint.block : ''}</span><Link to="/report" className="wm-link">{w.reportLink}</Link></p>
        </section>;
      })()}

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
