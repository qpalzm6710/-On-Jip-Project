// /hourly: 시간대별 온도 한 화면. 위는 우리 집 예상 열환경(수준 → 한 문장 → 오전·오후·저녁 단계), 아래는 오늘 바깥 기온(현재·최고 한 줄, 시간대별 숫자 막대는 접어 둠). 홈의 '오늘의 기온 흐름'과 같은 예보라 여기서는 우리 집 열환경이 주인공이다.
// 값은 서버 예보(forecast.quality === 'valid')만 쓴다. 추정한 실내 온도는 숫자로 보여 주지 않는다(멘토 피드백). 데모 예시는 '예시 데이터'로 표시한다.
// 입력한 집 정보 목록은 여기서 반복해 보여 주지 않는다(설정에서 확인).
import { Link } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { clockShort, halfOf, degrees } from '../format';
import { outdoorTemp } from '../home-model';
import { oc } from '../onjip/connect-copy';
import { oj } from '../onjip/copy';
import { periodPassed, thermalView } from '../onjip/thermal';
import { activePredictor, hottestHour, usableHours } from '../onjip/predict';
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
  const temps = hours.map(h => h.temp_c as number);
  const lo = Math.min(...temps), hi = Math.max(...temps);
  const height = (v: number) => (hi > lo ? 30 + ((v - lo) / (hi - lo)) * 70 : 65); // 막대 높이(%): 낮은 값도 보이게 하한을 둔다. 상대 비교만 한다.

  const t = d.thermal, lv = view.current, sample = view.source === 'sample';
  const hasPeriods = view.periods.some(p => p.level !== null);
  const tip = view.peak ? t.tipHigh(t.periods[view.peak]!) : lv === 'high' ? t.tipNowHigh : hasPeriods ? t.tipFlat : null;
  const pendingText = view.reason ? oc.thermal.reasons[view.reason] ?? t.pendingText : t.pendingText;
  const sentence = lv ? (lv === 'low' && !view.peak ? t.desc.low : tip ?? t.desc[lv]) : pendingText;
  const inputsUsed = home.indoor_thermal?.inputs_used ?? [];
  const basisInputs = view.fromServer && inputsUsed.length > 0 ? inputsUsed.map(k => t.basisInputs[k] ?? k).join(' · ') : d.factors.sampleNote;
  const relative = view.periods.some(p => p.relative) && new Set(view.periods.map(p => p.level)).size <= 1; // 종일 같은 수준이면 그날 안의 상대 수준으로 차이를 보여 준다
  const hint = sample ? (view.fromServer ? oc.thermal.sampleNote : t.sampleNote) : view.source === 'model' ? oc.thermal.modelNote : view.source === 'server' ? t.serverNote : null;

  return <div className="v3-page has-nav dash">
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main hr">
      {header}
      <section className={`dash-card tc tc--detail tc--${lv ?? 'none'}`} aria-labelledby="tc-title">
        <div className="dash-card__head"><h2 id="tc-title">{t.title}</h2>{sample ? <span className="dash-tag">{d.sample}</span> : view.source === 'model' && <span className="dash-tag">{oc.thermal.estimateTag}</span>}</div>
        <div className="hr-lv">
          <span className={`tc-level tc-level--${lv ?? 'none'}`} aria-label={lv ? `${t.current} ${t.levels[lv]}` : t.pending}>{lv ? t.levels[lv] : t.pending}</span>
          <p className="hr-lv__text">{sentence}</p>
        </div>
        {hasPeriods && <ol className="hr-steps" aria-label={relative ? oc.thermal.relativeTitle : t.periodsTitle}>
          {view.periods.map(p => {
            const l = relative ? p.relative ?? null : p.level;
            const gone = l === null && periodPassed(p.key, home.generated_at);
            return <li key={p.key}><span>{t.periods[p.key]}</span><small>{t.periodHours[p.key]}</small><b className={`tc-lv tc-lv--${l ?? 'none'}`}>{l ? (relative ? oc.thermal.relative[l] : t.levels[l]) : gone ? t.past : '–'}</b></li>;
          })}
        </ol>}
        {lv && (view.source === 'sample' || view.source === 'model') && <details className="hr-basis">
          <summary>{t.basisTitle}</summary>
          <h3 className="hr-basis__h">{t.basisLevelsTitle}</h3>
          <ul className="hr-basis__lv">{(['low', 'mid', 'high'] as const).map(k => <li key={k}><b className={`tc-lv tc-lv--${k}`}>{t.levels[k]}</b><span>{t.basisLevels[k]}</span></li>)}</ul>
          <h3 className="hr-basis__h">{t.basisInputsTitle}</h3>
          <p className="hr-basis__p">{basisInputs}</p>
          <p className="hr-basis__p">{t.basisRef}</p>
          <p className="hr-basis__note">{t.basisCaveat}</p>
        </details>}
        {hint && <p className="gl-hint">{hint}</p>}
      </section>
      <section className="dash-card" aria-labelledby="dash-chart">
        <div className="dash-card__head"><h2 id="dash-chart">{d.hourlyChart}</h2><span className="dash-tag">{d.forecastTag}</span></div>
        {hours.length === 0 ? <p className="dash-card__pending">{d.hourlyEmpty}</p> : <>
          <div className="hr-now">
            <p><small>{d.hourlyNow}</small><b>{out !== null ? degrees(out) : '–'}</b></p>
            {hot !== null && <p className="hr-now__max"><small>{d.hourlyMax} · {clockShort(hot.valid_at)}</small><b>{degrees(hot.temp_c as number)}</b></p>}
          </div>
          <details className="hr-more">
          <summary>{d.hourlyMore}</summary>
          <div className="bars" role="img" aria-label={d.chartLabel}>
            {hours.map(h => {
              const on = hot !== null && h.valid_at === hot.valid_at;
              return <div key={h.valid_at} className={`bars__col${on ? ' is-on' : ''}`}>
                <span className={on ? 'bars__n bars__bub' : 'bars__n'}>{degrees(h.temp_c as number)}</span>
                <span className="bars__bar"><i style={{ height: `${height(h.temp_c as number)}%` }}/></span>
              </div>;
            })}
          </div>
          <ol className="bars__x">{hours.map((h, i) => <li key={h.valid_at} className={hot !== null && h.valid_at === hot.valid_at ? 'is-on' : undefined}>{halfOf(h.valid_at) !== halfOf(hours[i - 1]?.valid_at) ? `${halfOf(h.valid_at)} ` : ''}{hourNum(clockShort(h.valid_at))}</li>)}</ol>
          </details>
        </>}
      </section>
    </main>
    <BottomNav current="home"/>
  </div>;
}
