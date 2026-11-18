// /hourly: 시간대별 바깥 예보 기온 막대 그래프. 값은 서버 예보(forecast.quality === 'valid')만 쓴다. 가장 더운 시간이 강조된다.
// 집 안 예상 온도는 예측이 있을 때만(데모 예시는 '예시 데이터') 위 알약에 보인다.
import { Link } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { clockShort, degrees } from '../format';
import { outdoorTemp } from '../home-model';
import { oj } from '../onjip/copy';
import { CompareBar, Dial } from '../onjip/DashParts';
import { activePredictor, hottestHour, usableHours } from '../onjip/predict';
import { useHome } from '../onjip/useHome';

const MAX_BARS = 10;
/** "오후 3시" → "3". 오전/오후 글자는 막대가 많을 때 좁은 화면에서 겹치므로 줄이고, 맨 위 제목 아래 날짜 기준은 위 칸에 있다. */
const hourNum = (t: string | null) => t?.match(/\d+/)?.[0] ?? '';

export function HourlyPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const d = oj.dash;
  const { home, error, loading, refresh } = useHome(onError);
  const header = <header className="dash-top">
    <Link to="/home" className="dash-circle" aria-label={ko.common.back}><Icon name="back" size={20}/></Link>
    <h1 className="dash-top__title">{d.hourlyTitle}</h1><span className="dash-circle dash-circle--ghost" aria-hidden="true"/>
  </header>;
  if (!home) return <div className="v3-page has-nav dash"><ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main">{header}
      {loading ? <p role="status" className="type-body text-sub">{oj.home.loading}</p>
        : <DataStatus title={ko.common.serverError} text={error || ko.common.serverErrorHint}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
    </main><BottomNav current="home"/></div>;

  const hours = usableHours(home).slice(0, MAX_BARS);
  const hot = hottestHour(hours);
  const prediction = activePredictor({ home, hours: usableHours(home), mode: home.mode });
  const indoor = prediction.kind === 'unavailable' ? null : prediction.points[0]?.tempC ?? null;
  const out = outdoorTemp(home);
  const predTemps = prediction.kind === 'unavailable' ? [] : prediction.points.map(p => p.tempC);
  const pMin = predTemps.length ? Math.min(...predTemps) : null, pMax = predTemps.length ? Math.max(...predTemps) : null;
  const temps = hours.map(h => h.temp_c as number);
  const lo = Math.min(...temps), hi = Math.max(...temps);
  const height = (v: number) => (hi > lo ? 28 + ((v - lo) / (hi - lo)) * 72 : 64); // 막대 높이(%): 낮은 값도 보이게 하한을 둔다. 상대 비교만 한다.

  return <div className="v3-page has-nav dash">
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main">
      {header}
      <div className="dash-pills">
        <div className="dash-pill dash-pill--dark"><b>{indoor !== null ? degrees(indoor) : '–'}</b><span>{indoor !== null ? d.pillIndoor : d.pillOutdoorOnly}</span></div>
        <div className="dash-pill dash-pill--tan"><b>{out !== null ? degrees(out) : '–'}</b><span>{d.pillOutdoor}</span></div>
      </div>
      <section className="dash-card" aria-labelledby="dash-dial">
        <div className="dash-card__head"><h2 id="dash-dial">{d.dialTitle}</h2>{prediction.kind === 'sample' && <span className="dash-tag">{d.sample}</span>}</div>
        <Dial value={indoor} min={pMin} max={pMax} hint={indoor !== null ? (prediction.kind === 'sample' ? d.sample : '') : d.pendingSub}/>
        {indoor === null && <p className="dash-card__pending">{d.pending}</p>}
        {indoor !== null && out !== null && <CompareBar outdoor={out} indoor={indoor}/>}
      </section>
      <section className="dash-card" aria-labelledby="dash-chart">
        <div className="dash-card__head"><h2 id="dash-chart">{d.hourlyChart}</h2></div>
        {hours.length === 0 ? <p className="dash-card__pending">{d.hourlyEmpty}</p> : <>
          <div className="bars" role="img" aria-label={d.chartLabel}>
            {hours.map(h => {
              const on = hot !== null && h.valid_at === hot.valid_at;
              return <div key={h.valid_at} className={`bars__col${on ? ' is-on' : ''}`}>
                {on && <span className="bars__bub">{degrees(h.temp_c as number)}</span>}
                <i style={{ height: `${height(h.temp_c as number)}%` }}/>
              </div>;
            })}
          </div>
          <ol className="bars__x">{hours.map(h => <li key={h.valid_at} className={hot !== null && h.valid_at === hot.valid_at ? 'is-on' : undefined}>{hourNum(clockShort(h.valid_at))}</li>)}</ol>
        </>}
      </section>
    </main>
    <BottomNav current="home"/>
  </div>;
}
