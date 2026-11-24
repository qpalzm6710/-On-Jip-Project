// /guide 앱 안내서: 한 번에 한 장씩 넘기며 온집 쓰는 법을 따라가는 안내. 설정(우리 집)에서 들어온다.
// 글자·얇은 선·작은 점으로만 구성한다. 각 장에는 해당 화면으로 바로 가는 링크가 있고, 건너뛰거나 언제든 닫을 수 있다.
// 안내 내용은 실제로 있는 기능만 말한다(창문·에어컨 작동 감지, 실내 온도 추정 숫자 같은 것은 말하지 않는다).
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/basics';
import { oj } from '../onjip/copy';

export function GuidePage() {
  const g = oj.guide;
  const navigate = useNavigate();
  const [i, setI] = useState(0);
  const step = g.steps[i]!;
  const last = i === g.steps.length - 1;
  const close = () => navigate('/settings');
  return <div className="v3-page guide">
    <main id="main" tabIndex={-1} className="home__main guide__main">
      <header className="guide__top">
        <button type="button" className="guide__x" onClick={close} aria-label={g.close}><Icon name="clear" size={22}/></button>
        <span className="guide__count" aria-live="polite">{i + 1} / {g.steps.length}</span>
        {!last ? <button type="button" className="guide__skip" onClick={close}>{g.skip}</button> : <span/>}
      </header>
      <section className="guide__step" key={i} aria-labelledby="guide-t">
        <p className="guide__kicker">{step.kicker}</p>
        <h1 id="guide-t" className="guide__title">{step.title}</h1>
        {step.body.map(p => <p key={p} className="guide__body">{p}</p>)}
        {step.to && <Link to={step.to} className="guide__go">{step.toLabel} ›</Link>}
      </section>
      <div className="guide__dots" role="group" aria-label={g.progress}>
        {g.steps.map((s, k) => <button key={s.title} type="button" aria-label={`${k + 1}. ${s.kicker}`} aria-current={k === i ? 'step' : undefined} onClick={() => setI(k)}/>)}
      </div>
      <footer className="guide__nav">
        <button type="button" className="guide__prev" disabled={i === 0} onClick={() => setI(i - 1)}>{g.prev}</button>
        <button type="button" className="guide__next" onClick={() => last ? close() : setI(i + 1)}>{last ? g.done : g.next}</button>
      </footer>
    </main>
  </div>;
}
