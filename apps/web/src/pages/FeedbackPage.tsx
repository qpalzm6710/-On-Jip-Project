// /feedback: 사용자 체감 응답(더워요·괜찮아요·추워요). 서버 POST /api/v1/comfort-feedback에 저장한다(useResponses).
// 같은 안내(recommendation_id)에 같은 응답을 다시 눌러도 한 번만 집계된다(idempotency key).
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, ModePill } from '../components/basics';
import { FeelFace } from '../components/FeelFace';
import { SaveStatus } from '../components/HomeBits';
import type { ComfortFeeling, HomeResponse, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { CoolingToday, modeOf } from '../onjip/Goal';
import { readLocal } from '../onjip/store';
import { Mascot } from '../onjip/Mascot';
import { moodOf } from '../onjip/mood';
import { useHome } from '../onjip/useHome';
import { useOnline, useResponses } from '../useResponses';

const ORDER: ComfortFeeling[] = ['hot', 'ok', 'cold'];

export function FeedbackPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const { home, error, loading, refresh } = useHome(onError);
  if (!home) return <div className="v3-page has-nav">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main">
      {loading ? <p role="status" className="type-body text-sub">{oj.home.loading}</p>
        : <DataStatus title={ko.common.serverError} text={error || ko.common.serverErrorHint}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
    </main>
    <BottomNav current="feedback"/>
  </div>;
  return <FeedbackView key={home.recommendation.recommendation_id} home={home} onError={onError}/>;
}

function FeedbackView({ home, onError }: { home: HomeResponse; onError: (e: unknown) => void }) {
  const f = oj.feedback;
  const online = useOnline();
  const res = useResponses(home.recommendation.recommendation_id, home.my_responses, onError);
  const chosen = res.saved.comfort ?? null;
  const st = res.status.comfort;
  // 알림에서 온 경우(?from=push): 알림의 답 버튼(?pick=hot|ok|cold)을 누른 것이면 그 답을 한 번만 기록한다. 같은 안내에는 중복 집계되지 않는다.
  const [params] = useSearchParams();
  const fromPush = params.get('from') === 'push';
  const pick = params.get('pick') as ComfortFeeling | null;
  const sent = useRef(false);
  useEffect(() => {
    if (fromPush && pick && ORDER.includes(pick) && !sent.current && home.my_responses?.comfort == null) { sent.current = true; void res.comfort(pick); }
  }, [fromPush, pick, home.my_responses, res]);
  const done = fromPush && chosen !== null;
  return <div className="v3-page has-nav">
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="page-main">
      {done && <section className="fb-thanks" aria-live="polite">
        <Mascot mood={moodOf(home)} size={132}/>
        <h2 className="type-heading">{f.thanks}</h2>
        <p className="type-body text-sub">{f.thanksText}</p>
        <Link to="/home" className="fb-thanks__link">{f.toHome}</Link>
      </section>}
      <div className="page-title"><h1 className="type-title">{f.title}</h1><p className="type-body text-sub">{f.lead}</p></div>
      <div className="fb" role="group" aria-label={f.title}>
        {ORDER.map(k => <button key={k} type="button" className={`fb__btn fb__btn--${k}`} aria-pressed={chosen === k} disabled={res.busy || !online} onClick={() => void res.comfort(k)}>
          <FeelFace f={k as ComfortFeeling} size={40}/><span className="type-heading">{f.options[k].label}</span>
        </button>)}
      </div>
      <SaveStatus status={st} savedText={st.saved ? f.saved(f.options[st.saved as ComfortFeeling].label) : null} onRetry={() => void res.retry('comfort')}/>
      {chosen && <section className="fb-next" aria-labelledby="fb-next">
        <h2 id="fb-next">{f.nextTitle}</h2>
        <CoolingToday home={home} mode={modeOf(readLocal())}/>
        <p className="type-caption text-sub">{f.recorded}</p>
      </section>}
      <section className="oj-card" aria-labelledby="fb-recent">
        <h2 id="fb-recent" className="type-caption text-sub">{f.recent}</h2>
        <p className="type-heading">{chosen ? f.options[chosen].label : f.none}</p>
      </section>
      <p className="type-caption text-sub">{f.note}</p>
    </main>
    <BottomNav current="feedback"/>
  </div>;
}
