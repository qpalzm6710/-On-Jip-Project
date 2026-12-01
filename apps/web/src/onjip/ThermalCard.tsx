// 우리 집 실내 열환경 카드. 추정한 실내 온도는 숫자로 보여 주지 않고 '낮음 / 보통 / 높음' 수준과 오전·오후·저녁 변화로 보여 준다(멘토 피드백).
//  home: 첫 화면용(큰 수준 단어 + 날씨 아이콘과 바깥 온도 + 시간대 칩)   detail: 상세용(설명·막대·시간대별·오늘의 안내)
// 바깥 온도는 실제 관측값이라 숫자로 보여 준다. 수준이 데모 예시이면 '예시 데이터', 예측이 없으면 '준비 중'으로 비운다.
import { Link } from 'react-router-dom';
import { Icon } from '../components/basics';
import { degrees } from '../format';
import { oc } from './connect-copy';
import { oj } from './copy';
import type { ThermalView } from './thermal';
import { WeatherIcon, type WeatherKind } from './WeatherIcon';

function Periods({ view, relative = false }: { view: ThermalView; relative?: boolean }) {
  const t = oj.dash.thermal;
  // relative: 그날 안에서의 상대 수준(D-058). 폭염일처럼 절대 수준이 종일 같을 때 시간대 차이를 보여 준다.
  return <ul className="tc-periods" aria-label={relative ? oc.thermal.relativeTitle : t.periodsTitle}>
    {view.periods.map(p => {
      const lv = relative ? p.relative ?? null : p.level;
      return <li key={p.key}><span>{t.periods[p.key]}</span><b className={`tc-lv tc-lv--${lv ?? 'none'}`}>{lv ? (relative ? oc.thermal.relative[lv] : t.levels[lv]) : '–'}</b></li>;
    })}
  </ul>;
}
/** 절대 수준이 시간대마다 같고 상대 수준이 있으면, 상대 수준으로 차이를 보여 준다. */
const showRelative = (view: ThermalView) => view.periods.some(p => p.relative) && new Set(view.periods.map(p => p.level)).size <= 1;

type Props = { view: ThermalView; outdoor: number | null; icon?: WeatherKind; variant?: 'home' | 'detail'; detailTo?: string };

export function ThermalCard({ view, outdoor, icon = 'cloud', variant = 'home', detailTo }: Props) {
  const t = oj.dash.thermal;
  const lv = view.current;
  const sample = view.source === 'sample';
  const hasPeriods = view.periods.some(p => p.level !== null);
  const tip = view.peak ? t.tipHigh(t.periods[view.peak]!) : lv === 'high' ? t.tipNowHigh : hasPeriods ? t.tipFlat : null; // 지금이 높은데 '크게 높아지지 않는다'고 말하지 않는다
  const head = <div className="tc__head"><h2 id="tc-title">{t.title}</h2>{sample ? <span className="dash-tag">{oj.dash.sample}</span> : view.source === 'model' && <span className="dash-tag">{oc.thermal.estimateTag}</span>}</div>;
  const level = <span className={`tc-level tc-level--${lv ?? 'none'}`} aria-label={lv ? `${t.current} ${t.levels[lv]}` : t.pending}>{lv ? t.levels[lv] : t.pending}</span>;
  if (variant === 'detail') {
    return <section className={`tc tc--detail tc--${lv ?? 'none'}`} aria-labelledby="tc-title">
      {head}
      <div className="tc__row"><span className="tc__cap">{t.current}</span>{level}</div>
      <p className="tc__desc">{lv ? t.desc[lv] : view.reason ? oc.thermal.reasons[view.reason] ?? t.pendingText : t.pendingText}</p>
      <div className="tc-scale" role="img" aria-label={lv ? `${t.scaleLabel} ${t.levels[lv]}` : t.pending}>
        <span className={`tc-scale__fill tc-scale__fill--${lv ?? 'none'}`}/>
        <ol><li>{t.levels.low}</li><li>{t.levels.mid}</li><li>{t.levels.high}</li></ol>
      </div>
      {hasPeriods && <><h3 className="tc__sub">{t.periodsTitle}</h3><Periods view={view}/></>}
      {view.periods.some(p => p.relative) && <><h3 className="tc__sub">{oc.thermal.relativeTitle}</h3><Periods view={view} relative/></>}
      {tip && <><h3 className="tc__sub">{t.tipTitle}</h3><p className="tc__tip">{tip}</p></>}
      <p className="gl-hint">{sample ? (view.fromServer ? oc.thermal.sampleNote : t.sampleNote) : view.source === 'model' ? oc.thermal.modelNote : view.reason ? oc.thermal.reasons[view.reason] ?? t.pendingText : view.source === 'server' ? t.serverNote : t.pendingText}</p>
    </section>;
  }
  return <section className={`tc tc--${lv ?? 'none'}`} aria-labelledby="tc-title">
    {head}
    <div className="tc__main">
      <div className="tc__lv"><span className="tc__cap">{t.current}</span>{level}</div>
      <div className="tc__wx"><WeatherIcon kind={icon} size={104}/><span className="tc__out"><small>{t.outdoor}</small><b>{outdoor !== null ? degrees(outdoor) : '–'}</b></span></div>
    </div>
    {hasPeriods && <Periods view={view} relative={showRelative(view)}/>}
    {detailTo && <Link to={detailTo} className="tc__link"><span><b>{t.detail}</b><small>{t.detailSub}</small></span><Icon name="chevronRight" size={18}/></Link>}
  </section>;
}
