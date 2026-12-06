// /outfit: 오늘 옷차림 상세(참고용). 위는 최저·최고 때의 옷(그림+숫자)과 한 줄 안내, 가운데는 챙길 것, 아래는 시간대별(접힘)과 근거.
// 기온별 옷 기준은 공식 기준이 없어 시온이 정한 임시 기준이며, 화면에 '참고용'으로 밝힌다(outfit.ts).
import { Link, useNavigate } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { degrees } from '../format';
import { oj } from '../onjip/copy';
import { outfitAdvice } from '../onjip/outfit';
import { GARMENT, hourText, mascotKind, outfitView } from '../onjip/OutfitCard';
import { useHome } from '../onjip/useHome';
import rainImg from '../assets/sumsum/outfit-rain.webp?inline';
import windImg from '../assets/sumsum/outfit-jacket.webp?inline';
import teeImg from '../assets/sumsum/outfit-tee.webp?inline';
import tankImg from '../assets/sumsum/outfit-tank.webp?inline';
import ventImg from '../assets/sumsum/outfit-vent.webp?inline';
import stillImg from '../assets/sumsum/talk-still.webp?inline';

const MASCOT = { rain: rainImg, wind: windImg, veryHot: tankImg, vent: ventImg, tee: teeImg, base: stillImg };

export function OutfitPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const t = oj.outfit;
  const navigate = useNavigate();
  const { home, error, loading, refresh } = useHome(onError);
  const header = <header className="dash-top">
    <button type="button" className="dash-circle" aria-label={ko.common.back} onClick={() => navigate(-1)}><Icon name="back" size={20}/></button>
    <h1 className="dash-top__title">{t.pageTitle}</h1><span className="dash-circle dash-circle--ghost" aria-hidden="true"/>
  </header>;
  if (!home) return <div className="v3-page has-nav dash"><ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main">{header}
      {loading ? <p role="status" className="type-body text-sub">{oj.home.loading}</p>
        : <DataStatus title={ko.common.serverError} text={error || ko.common.serverErrorHint}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
    </main><BottomNav current="home"/></div>;
  const a = outfitAdvice(home);
  const v = a ? outfitView(a) : null;
  return <div className="v3-page has-nav dash">
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main hr">
      {header}
      <section className="dash-card" aria-labelledby="of-now">
        <div className="dash-card__head"><h2 id="of-now">{t.todayTitle}</h2><span className="dash-tag">{t.tag}</span></div>
        {a && v ? <>
          <div className="of-cols">
            <div className="of-col"><small>{t.colMin}</small><span className="of-big"><Icon name={GARMENT[a.lowLevel]} size={40}/></span><b>{t.label[a.lowLevel]}</b><span className="of-chip">{degrees(a.lowTemp)}</span></div>
            {a.highLevel !== null && a.high !== null && <div className="of-col"><small>{t.colMax}</small><span className="of-big"><Icon name={GARMENT[a.highLevel]} size={40}/></span><b>{t.label[a.highLevel]}</b><span className="of-chip of-chip--hot">{degrees(a.high)}</span></div>}
          </div>
          <p className="of-head">{v.head}</p>
          {v.feel && <p className="of-reason">{v.feel}</p>}
          {v.tips.length > 0 && <ul className="of-items">{v.tips.map(i => <li key={i.text}><span className="of-ic"><Icon name={i.icon} size={18}/></span><span>{i.text}</span></li>)}</ul>}
          <div className="of-foot">
          {a.hourly.length > 0 ? <details className="hr-more">
            <summary>{t.hourlyTitle}</summary>
            <ol className="of-hours">{a.hourly.map(h => <li key={h.at}><span className="of-hours__t">{hourText(h.at)}</span><span className="of-ic"><Icon name={GARMENT[h.level]} size={18}/></span><span className="of-hours__l">{t.label[h.level]}</span><span className="of-chip">{degrees(h.temp)}</span></li>)}</ol>
          </details> : <span/>}
          <img className="of-mascot" src={MASCOT[mascotKind(a, home.recommendation.action_code)]} alt="" width="83" height="83"/>
          </div>
        </> : <p className="dash-card__pending">{t.empty}</p>}
      </section>
      <section className="dash-card">
        <details className="hr-more of-why">
          <summary>{t.basisTitle}</summary>
          <ul className="of-basis">{t.basis.map(b => <li key={b}>{b}</li>)}</ul>
          <p className="gl-hint">{t.note}</p>
          <p className="gl-hint"><Link to="/notifications" className="dash-card__link">{t.alertLink}</Link></p>
        </details>
      </section>
    </main>
    <BottomNav current="home"/>
  </div>;
}
