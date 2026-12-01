// /feedback (따뜻한 미니멀): 알림에서 바로 열리는 한 가지 질문. "지금 집 안은 어때요?" → 더워요 / 괜찮아요 / 추워요.
//  더워요(hot) · 괜찮아요(ok) · 추워요(cold) 중 하나. 누르면 바로 저장하고(POST /api/v1/comfort-feedback, 같은 안내에는 한 번만 집계) 완료 메시지만 보여 준다.
//  알림의 답 버튼에서 /feedback?from=push&pick=hot|ok|cold 로 열리면 그 답을 한 번 기록한다. 그래프·카드·입력창은 두지 않는다.
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, DataStatus, ModePill } from '../components/basics';
import { BottomNav } from '../components/BottomNav';
import { SaveStatus } from '../components/HomeBits';
import type { ComfortFeeling, HomeResponse, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { useHome } from '../onjip/useHome';
import { useOnline, useResponses } from '../useResponses';

export function FeedbackOX({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const { home, error, loading, refresh } = useHome(onError);
  if (!home) return <div className="v3-page has-nav warm">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      {loading ? <p role="status" className="wm-loading">{oj.home.loading}</p>
        : <DataStatus title={ko.common.serverError} text={error || ko.common.serverErrorHint}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
    </main>
    <BottomNav current="home"/>
  </div>;
  return <OXView key={home.recommendation.recommendation_id} home={home} mode={home.mode} onError={onError}/>;
}

function OXView({ home, mode, onError }: { home: HomeResponse; mode: MetaOut['mode']; onError: (e: unknown) => void }) {
  const q = oj.ox;
  const online = useOnline();
  const res = useResponses(home.recommendation.recommendation_id, home.my_responses, onError);
  const chosen = res.saved.comfort ?? null;
  const st = res.status.comfort;
  const [params] = useSearchParams();
  const pick = params.get('from') === 'push' ? params.get('pick') as ComfortFeeling | null : null;
  const sent = useRef(false);
  useEffect(() => {
    if (pick && (pick === 'hot' || pick === 'ok' || pick === 'cold') && !sent.current && home.my_responses?.comfort == null) { sent.current = true; void res.comfort(pick); }
  }, [pick, home.my_responses, res]);
  const answer = (f: ComfortFeeling) => void res.comfort(f);
  return <div className="v3-page has-nav warm">
    <ModePill mode={mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main ox">
      {chosen === null ? <>
        <h1 className="ox__q">{q.question}</h1>
        <div className="ox__btns" role="group" aria-label={q.question}>
          <button type="button" className="ox__btn" disabled={res.busy || !online} onClick={() => answer('hot')}>{q.hot}</button>
          <button type="button" className="ox__btn" disabled={res.busy || !online} onClick={() => answer('ok')}>{q.ok}</button>
          <button type="button" className="ox__btn" disabled={res.busy || !online} onClick={() => answer('cold')}>{q.cold}</button>
        </div>
        <SaveStatus status={st} savedText={null} onRetry={() => void res.retry('comfort')}/>
        {!online && <p className="wm-state">{q.offline}</p>}
      </> : <section className="ox__done" aria-live="polite">
        <h1 className="ox__q">{q.thanks}</h1>
        <p className="wm-note">{q.saved(q[chosen])} {q.autoRecord}</p>
        <p className="wm-note"><Link to="/home" className="wm-link">{q.toHome}</Link> · <Link to="/feedback" className="wm-link">{q.toRecord}</Link></p>
      </section>}
      <p className="wm-note ox__foot">{q.foot}</p>
    </main>
    <BottomNav current="home"/>
  </div>;
}
