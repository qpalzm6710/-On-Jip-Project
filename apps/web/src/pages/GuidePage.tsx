// 앱 안내서: 한 번에 한 장씩 넘기며 시온 쓰는 법을 따라가는 안내. 설정(우리 집)의 '앱 안내서'와, 시작 흐름의 가입 전 소개(StartPage)가 같은 화면(GuideView)을 쓴다.
// 글자·얇은 선·작은 점으로만 구성한다. 각 장에는 해당 화면으로 바로 가는 링크를 둘 수 있고(시작 흐름에서는 두지 않는다), 건너뛰거나 언제든 닫을 수 있다.
// 안내 내용은 실제로 있는 기능만 말한다(창문·에어컨 작동 감지, 실내 온도 추정 숫자 같은 것은 말하지 않는다).
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/basics';
import { oj } from '../onjip/copy';

export type GuideStep = { kicker: string; title: string; body: string[]; to?: string; toLabel?: string };

export function GuideView({ steps, onClose, onSkip, onFinish, finishLabel }: { steps: GuideStep[]; onClose: () => void; onSkip: () => void; onFinish: () => void; finishLabel: string }) {
  const g = oj.guide;
  const [i, setI] = useState(0);
  const step = steps[i]!;
  const last = i === steps.length - 1;
  return <div className="v3-page guide">
    <main id="main" tabIndex={-1} className="home__main guide__main">
      <header className="guide__top">
        <button type="button" className="guide__x" onClick={onClose} aria-label={g.close}><Icon name="clear" size={22}/></button>
        <span className="guide__count" aria-live="polite">{i + 1} / {steps.length}</span>
        {!last ? <button type="button" className="guide__skip" onClick={onSkip}>{g.skip}</button> : <span/>}
      </header>
      <section className="guide__step" key={i} aria-labelledby="guide-t">
        <p className="guide__kicker">{step.kicker}</p>
        <h1 id="guide-t" className="guide__title">{step.title}</h1>
        {step.body.map(p => <p key={p} className="guide__body">{p}</p>)}
        {step.to && <Link to={step.to} className="guide__go">{step.toLabel} ›</Link>}
      </section>
      <div className="guide__dots" role="group" aria-label={g.progress}>
        {steps.map((s, k) => <button key={s.title} type="button" aria-label={`${k + 1}. ${s.kicker}`} aria-current={k === i ? 'step' : undefined} onClick={() => setI(k)}/>)}
      </div>
      <footer className="guide__nav">
        <button type="button" className="guide__prev" disabled={i === 0} onClick={() => setI(i - 1)}>{g.prev}</button>
        <button type="button" className="guide__next" onClick={() => last ? onFinish() : setI(i + 1)}>{last ? finishLabel : g.next}</button>
      </footer>
    </main>
  </div>;
}

export function GuidePage() {
  const g = oj.guide;
  const navigate = useNavigate();
  const close = () => navigate('/settings');
  return <GuideView steps={g.steps} onClose={close} onSkip={close} onFinish={close} finishLabel={g.done}/>;
}
