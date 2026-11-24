// /start: 시작 흐름. 소개 → 1 개인정보 동의 → 2 알림 수신 선택 → 3 사용 모드 → 참여 코드 → 주거 정보(/setup).
// 동의·알림 선택은 이 기기에만 저장한다(onjip/store.ts).
// [QA X2] 유효한 가구 세션이 있고 동의를 마쳤으면 바로 /home으로 보낸다.
// 참여 코드(D-018~D-020): live 서버는 코드 없이 가구를 만들 수 없다(POST /households → 401). 그래서 주거 정보 앞에서 코드를 받는다.
// 코드가 맞으면 LoginSheet가 등록된 가구는 /home, 등록 전이면 /setup으로 보낸다. demo에서는 시트의 '코드 없이 시연 보기'로 넘어간다.
import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Button, Icon, IconButton, ModePill } from '../components/basics';
import { LoginSheet } from '../components/LoginSheet';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { Mascot } from '../onjip/Mascot';
import { useTheme } from '../onjip/theme';
import { WeatherIcon } from '../onjip/WeatherIcon';
import { ModeGoalForm, parseGoal, saveMode } from '../onjip/Goal';
import { hasConsent, readLocal, writeLocal, CONSENT_VERSION, type NotifyChoice, type UseMode } from '../onjip/store';

/** 사용 모드를 정했는가: 쾌적함 우선이면 끝, 비용 절감이면 목표 금액까지 있어야 한다. */
const modeDone = () => { const l = readLocal(); return l.useMode === 'comfort' || (l.useMode === 'saving' && l.savingGoalWon !== null); };

type Step = 'intro' | 'privacy' | 'declined' | 'notify' | 'mode' | 'code';

export function StartPage({ meta }: { meta: MetaOut }) {
  const navigate = useNavigate();
  const theme = useTheme();
  const expired = !!(useLocation().state as { expired?: boolean } | null)?.expired;
  const [session, setSession] = useState<'checking' | 'none' | 'valid'>(expired ? 'none' : 'checking');
  // 동의·알림은 마쳤는데 사용 모드(비용 절감이면 목표 금액까지)를 아직 안 정했다면 모드 단계부터 이어서 한다.
  const [step, setStep] = useState<Step>(() => (hasConsent() && !!readLocal().notify && !modeDone() ? 'mode' : 'intro'));
  useEffect(() => { window.scrollTo(0, 0); }, [step]); // 단계가 바뀌면 맨 위에서 시작
  useEffect(() => { if (!expired) api('/api/v1/households/current').then(() => setSession('valid'), () => setSession('none')); }, [expired]);

  function agree() { writeLocal({ consentVersion: CONSENT_VERSION, consentAt: new Date().toISOString() }); setStep('notify'); }
  function chooseNotify(choice: NotifyChoice) {
    writeLocal({ notify: choice, notifyAt: new Date().toISOString() });
    setStep('mode');
  }
  // 사용 모드. 비용 절감 모드일 때만 이번 달 목표(필수)와 지난달 요금(선택)을 받는다. 관심 정보는 홈의 안내에서 나중에 고른다.
  function chooseMode(mode: UseMode, goal: number | null, bill: number | null) {
    saveMode(mode, goal, bill);
    if (session === 'valid') navigate('/home', { replace: true }); else setStep('code'); // 세션이 없으면 참여 코드부터
  }
  const doneHere = step === 'intro' && hasConsent() && !!readLocal().notify && modeDone(); // 이 기기에서 동의·알림 선택을 이미 마쳤다
  if (session === 'valid' && doneHere) return <Navigate to="/home" replace/>;
  if (session === 'checking') return <div className="start start--ivory"><main id="main" tabIndex={-1} className="start__main"><p role="status" className="type-body text-sub">{ko.common.loading}</p></main></div>;

  // 세션만 사라진 기기(동의·알림·모드는 마침)도 동의를 다시 받지 않고 참여 코드부터 받는다.
  if (step === 'code' || (session === 'none' && doneHere)) return <div className="start">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="start__main">
      <div className="start__brand">
        {theme === 'dash' ? <WeatherIcon kind="part" size={120} className="start__mascot"/> : <Mascot mood="cool" size={120} className="start__mascot"/>}
        <h1 className="start__wordmark"><span className="logo" aria-hidden="true"/><span className="type-display">{ko.brand}</span></h1>
        <p className="type-caption start__slogan">{oj.slogan}</p>
      </div>
      <LoginSheet mode={meta.mode}/>
    </main>
  </div>;

  if (step === 'intro') return <div className="start">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="start__main">
      <div className="start__brand">
        {theme === 'dash' ? <WeatherIcon kind="part" size={200} className="start__mascot"/> : <Mascot mood="cool" size={188} className="start__mascot"/>}
        <h1 className="start__wordmark"><span className="logo" aria-hidden="true"/><span className="type-display">{ko.brand}</span></h1>
        <p className="type-heading start__headline">{oj.intro.title}</p>
        <p className="type-body start__intro">{oj.intro.text}</p>
        <ul className="start__points" aria-label="온집이 하는 일">
          {oj.intro.points.map(p => <li key={p} className="type-caption">{p}</li>)}
        </ul>
        <p className="type-caption start__slogan">{oj.slogan}</p>
      </div>
      <section className="start__cta"><Button onClick={() => setStep('privacy')}>{oj.intro.start}</Button></section>
    </main>
  </div>;

  const total = 3;
  const n = step === 'mode' ? 3 : step === 'notify' ? 2 : 1;
  return <div className="v3-page onb">
    <ModePill mode={meta.mode}/>
    <header className="setup__head">
      <IconButton icon="back" label={ko.common.back} onClick={() => setStep(step === 'mode' ? 'notify' : step === 'notify' ? 'privacy' : 'intro')}/>
      <p className="type-body-medium text-sub" aria-label={`${total}단계 중 ${n}단계`}>{oj.steps(n, total)}</p>
    </header>
    {step === 'mode' ? <ModeStep onDone={chooseMode}/> : step === 'notify' ? <NotifyStep onChoose={chooseNotify}/> : step === 'declined' ? <Declined onBack={() => setStep('privacy')}/> : <PrivacyStep onAgree={agree} onDecline={() => setStep('declined')}/>}
  </div>;
}

function ModeStep({ onDone }: { onDone: (mode: UseMode, goal: number | null, bill: number | null) => void }) {
  const t = oj.mode;
  const [mode, setMode] = useState<UseMode>('saving');
  const [goal, setGoal] = useState('');
  const [bill, setBill] = useState('');
  const value = parseGoal(goal);
  const ready = mode === 'comfort' || value !== null; // 비용 절감 모드는 목표 금액이 있어야 넘어간다
  return <main id="main" tabIndex={-1} className="setup__main">
    <div className="page-title"><h1 className="oj-title">{t.title}</h1><p className="oj-lead">{t.lead}</p></div>
    <ModeGoalForm mode={mode} goal={goal} bill={bill} onMode={setMode} onGoal={setGoal} onBill={setBill}/>
    <div className="setup__spacer"/>
    <Button disabled={!ready} onClick={() => ready && onDone(mode, mode === 'saving' ? value : null, mode === 'saving' ? parseGoal(bill) : null)}>{t.next}</Button>
  </main>;
}

function Declined({ onBack }: { onBack: () => void }) {
  return <main id="main" tabIndex={-1} className="setup__main">
    <div className="page-title"><h1 className="type-title">{oj.privacy.declinedTitle}</h1><p className="type-body text-sub">{oj.privacy.declinedText}</p></div>
    <div className="setup__spacer"/>
    <Button onClick={onBack}>{oj.privacy.again}</Button>
  </main>;
}

function PrivacyStep({ onAgree, onDecline }: { onAgree: () => void; onDecline: () => void }) {
  const p = oj.privacy, s = p.sections;
  return <main id="main" tabIndex={-1} className="setup__main">
    <div className="page-title"><h1 className="type-title">{p.title}</h1><p className="type-body text-sub">{p.lead}</p></div>
    <aside className="draft-note"><p className="type-body-medium">{p.draftTitle}</p><p className="type-caption">{p.draftText}</p></aside>
    <div className="acc">
      <details className="acc__item" open>
        <summary className="type-body-medium">{s.items.title}<Icon name="chevronDown" size={20}/></summary>
        <ul className="acc__rows">
          {s.items.rows.map(r => <li key={r.name}><span className={`tag tag--${r.kind}`}>{r.kind === 'required' ? s.items.required : s.items.optional}</span><span className="type-body-medium">{r.name}</span><span className="type-caption text-sub">{r.note}</span></li>)}
        </ul>
        <div className="acc__device"><p className="type-body-medium">{s.items.deviceOnly}</p><p className="type-caption text-body">{s.items.deviceRows.join(' · ')}</p><p className="type-caption text-sub">{s.items.deviceNote}</p></div>
        <p className="type-caption text-body"><b>{s.items.never}</b> · {s.items.neverText}</p>
        <p className="type-caption text-sub">{s.items.locationNote}</p>
      </details>
      <details className="acc__item"><summary className="type-body-medium">{s.purpose.title}<Icon name="chevronDown" size={20}/></summary><p className="type-body text-body">{s.purpose.text}</p></details>
      <details className="acc__item"><summary className="type-body-medium">{s.period.title}<Icon name="chevronDown" size={20}/></summary>
        <p className="type-body text-body">{s.period.text}</p><p className="type-caption"><span className="tag tag--pending">{p.pending}</span> {s.period.pending}</p></details>
      <details className="acc__item"><summary className="type-body-medium">{s.refuse.title}<Icon name="chevronDown" size={20}/></summary><p className="type-body text-body">{s.refuse.text}</p></details>
      <details className="acc__item"><summary className="type-body-medium">{s.todo.title}<Icon name="chevronDown" size={20}/></summary>
        <ul className="acc__rows">{s.todo.rows.map(r => <li key={r}><span className="tag tag--pending">{p.pending}</span><span className="type-caption text-body">{r}</span></li>)}</ul></details>
    </div>
    <div className="setup__spacer"/>
    <div className="stack"><Button onClick={onAgree}>{p.agree}</Button><Button variant="secondary" onClick={onDecline}>{p.decline}</Button></div>
  </main>;
}

function NotifyStep({ onChoose }: { onChoose: (c: NotifyChoice) => void }) {
  const n = oj.notify;
  return <main id="main" tabIndex={-1} className="setup__main">
    <div className="page-title"><h1 className="type-title">{n.title}</h1><p className="type-body text-sub">{n.lead}</p></div>
    <ul className="notify-list">
      {n.examples.map(e => <li key={e.title} className="notify-list__item"><span className="stat-item__icon"><Icon name={e.icon} size={22}/></span><span><span className="type-body-medium">{e.title}</span><br/><span className="type-caption text-sub">{e.text}</span></span></li>)}
    </ul>
    <p className="type-caption text-sub">{n.soon}</p>
    <p className="type-caption text-sub">{n.permissionNote}</p>
    <div className="setup__spacer"/>
    <div className="stack"><Button onClick={() => onChoose('yes')}>{n.yes}</Button><Button variant="secondary" onClick={() => onChoose('no')}>{n.no}</Button><p className="type-caption text-sub" style={{ textAlign: 'center' }}>{n.nextHint}</p></div>
  </main>;
}
