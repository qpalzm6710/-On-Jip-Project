// /hourly: 시간대별 바깥 예보 기온 막대 그래프. 값은 서버 예보(forecast.quality === 'valid')만 쓴다. 가장 더운 시간이 강조된다.
// 맨 위는 우리 집 실내 열환경(낮음·보통·높음, 설명, 막대, 오전·오후·저녁, 오늘의 안내). 추정한 실내 온도는 숫자로 보여 주지 않는다(멘토 피드백). 데모 예시는 '예시 데이터'로 표시한다.
// 그 아래: 바깥 예보 기온 그래프(관측·예보 값이라 숫자), 추정에 쓰는 정보(입력 여부만 보여 주고 영향 정도를 지어내지 않는다).
import { Link } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { clockShort, halfOf, degrees } from '../format';
import { outdoorTemp, usable } from '../home-model';
import { oj } from '../onjip/copy';
import { thermalView } from '../onjip/thermal';
import { ThermalCard } from '../onjip/ThermalCard';
import { activePredictor, hottestHour, usableHours } from '../onjip/predict';
import { readLocal } from '../onjip/store';
import { useHome } from '../onjip/useHome';

const MAX_BARS = 10;
/** "오후 3시" → "3". 오전/오후 글자는 막대가 많을 때 좁은 화면에서 겹치므로 줄이고, 맨 위 제목 아래 날짜 기준은 위 칸에 있다. */
const hourNum = (t: string | null) => { const n = t?.match(/\d+/)?.[0]; return n ? `${n}시` : ''; };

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
  const view = thermalView(home, prediction);
  const out = outdoorTemp(home);
  const f = d.factors, local = readLocal();
  const hum = home.outdoor.values.humidity_pct, wind = home.outdoor.values.wind_ms, hh = home.household;
  const factors: { label: string; value: string; on: boolean }[] = [
    { label: f.outdoorTemp, value: out !== null ? degrees(out) : f.none, on: out !== null },
    { label: f.humidity, value: usable(hum) ? `${Math.round(hum.value)}%` : f.none, on: usable(hum) },
    { label: f.wind, value: usable(wind) ? `${wind.value}m/s` : f.none, on: usable(wind) },
    { label: f.housing, value: hh.housing_type !== 'unknown' ? ko.options.housing_type[hh.housing_type] : f.none, on: hh.housing_type !== 'unknown' },
    { label: f.cooling, value: hh.has_cooling !== 'unknown' ? ko.options.has_cooling[hh.has_cooling] : f.none, on: hh.has_cooling !== 'unknown' },
    { label: f.built, value: local.builtBand && local.builtBand !== 'unknown' ? oj.setup.built[local.builtBand] : f.none, on: !!local.builtBand && local.builtBand !== 'unknown' },
    { label: f.floor, value: local.floorBand && local.floorBand !== 'unknown' ? oj.setup.floor[local.floorBand] : f.none, on: !!local.floorBand && local.floorBand !== 'unknown' },
  ];
  const temps = hours.map(h => h.temp_c as number);
  const lo = Math.min(...temps), hi = Math.max(...temps);
  const height = (v: number) => (hi > lo ? 28 + ((v - lo) / (hi - lo)) * 72 : 64); // 막대 높이(%): 낮은 값도 보이게 하한을 둔다. 상대 비교만 한다.

  return <div className="v3-page has-nav dash">
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main">
      {header}
      <ThermalCard view={view} outdoor={out} variant="detail"/>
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
          <ol className="bars__x">{hours.map((h, i) => <li key={h.valid_at} className={hot !== null && h.valid_at === hot.valid_at ? 'is-on' : undefined}>{halfOf(h.valid_at) !== halfOf(hours[i - 1]?.valid_at) ? `${halfOf(h.valid_at)} ` : ''}{hourNum(clockShort(h.valid_at))}</li>)}</ol>
        </>}
      </section>
      <section className="dash-card" aria-labelledby="dash-factors">
        <div className="dash-card__head"><h2 id="dash-factors">{f.title}</h2></div>
        <ul className="hc-factors">{factors.map(x => <li key={x.label} className={x.on ? 'is-on' : undefined}><span>{x.label}</span><b>{x.value}</b></li>)}</ul>
        {prediction.kind === 'sample' && <p className="gl-hint">{f.sampleNote}</p>}
      </section>
    </main>
    <BottomNav current="home"/>
  </div>;
}
