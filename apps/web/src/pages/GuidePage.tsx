// 앱 안내서: 한 번에 한 장씩 넘기며 시온 쓰는 법을 따라가는 안내. 설정(우리 집)의 '앱 안내서'와, 시작 흐름의 가입 전 소개(StartPage)가 같은 화면(GuideView)을 쓴다.
// 글자·얇은 선·작은 점으로만 구성한다. 각 장에는 해당 화면으로 바로 가는 링크를 둘 수 있고(시작 흐름에서는 두지 않는다), 건너뛰거나 언제든 닫을 수 있다.
// 안내 내용은 실제로 있는 기능만 말한다(창문·에어컨 작동 감지, 실내 온도 추정 숫자 같은 것은 말하지 않는다).
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/basics';
import { oj } from '../onjip/copy';

// 문구 안의 [[핵심 단어]]는 색과 굵기로 눈에 띄게 한다(안내를 훑어 넘겨도 핵심이 보이도록).
const emphasize = (text: string) => text.split(/\[\[(.+?)\]\]/).map((part, k) => k % 2 === 1 ? <strong key={k} className="guide__em">{part}</strong> : part);

export type GuideScreen = 'home1' | 'home2' | 'feel1' | 'feel2' | 'report1' | 'report2';
export type GuideStep = { kicker: string; title: string; body: string[]; to?: string; toLabel?: string; screen?: GuideScreen };

// 가입 전 소개에서 쓰는 '예시 화면' 그림. 실제 화면과 값이 아니라 모양만 보여 주고, 설명하는 부분만 노란 테두리로 강조한다.
const CAL = [0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 1];
function ExampleScreen({ kind }: { kind: GuideScreen }) {
  const act = (hl: boolean) => <div className={`gx__act${hl ? ' gx__hl' : ' gx__dim'}`}><small>지금 할 일 · 열기 차단</small><b>창문을 닫고 햇빛을 가려 주세요</b><span>추천 이유 보기 ›</span></div>;
  return <figure className="gx" aria-label="화면 예시">
    <figcaption>예시 화면</figcaption>
    {kind === 'home1' && <>{act(true)}<div className="gx__ghost"/></>}
    {kind === 'home2' && <>{act(false)}<div className="gx__card gx__hl"><b>오늘의 바깥 기온 변화</b>
      <svg viewBox="0 0 220 70" aria-hidden="true"><path d="M10 56 C60 40 80 22 120 18 C160 14 180 34 210 52" fill="none" stroke="#a9bf92" strokeWidth="3.4" strokeLinecap="round"/><circle cx="10" cy="56" r="5" fill="#3b82c4"/><circle cx="120" cy="18" r="5" fill="#d9534f"/></svg>
      <span className="gx__row"><i style={{ color: '#3b82c4' }}>● 현재</i><i style={{ color: '#d9534f' }}>● 가장 더운 때</i></span></div></>}
    {kind === 'feel1' && <div className="gx__card"><b>지금 집 안은 어떤가요?</b><div className="gx__chips gx__hl"><span>더워요</span><span>좋아요</span><span>추워요</span></div></div>}
    {kind === 'feel2' && <><div className="gx__card gx__hl"><b>월별 체감 기록</b><div className="gx__cal" aria-hidden="true">{CAL.map((d, k) => <span key={k}>{d ? <i/> : null}</span>)}</div></div><div className="gx__card gx__hl"><b>나는 주로 언제 더위를 느낄까요?</b><small>응답이 쌓이면 알려 드려요</small></div></>}
    {kind === 'report1' && <div className="gx__card gx__hl"><small>이번 달 시온 안내로</small><b className="gx__big">에어컨 없이 지낸 시간 약 12시간</b><small>창문 열어 환기했어요 · 커튼으로 열기를 막았어요</small></div>}
    {kind === 'report2' && <div className="gx__card gx__hl"><small>이번 달 전기요금</small><b className="gx__big">28,600원 <small>목표 40,000원</small></b><div className="gx__bar" aria-hidden="true"><i style={{ width: '72%' }}/></div></div>}
  </figure>;
}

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
        {step.body.map(p => <p key={p} className="guide__body">{emphasize(p)}</p>)}
        {step.screen && <ExampleScreen kind={step.screen}/>}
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
