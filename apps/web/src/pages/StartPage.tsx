// /start: 시작 흐름. 소개 → 계정(가입·로그인) → 1 개인정보 동의 → 2 알림 수신 선택 → 3 사용 모드 → 주거 정보(/setup).
// 계정·동의·알림 선택은 서버에 기록한다(D-050, D-059, D-060). 이 기기의 저장소(onjip/store.ts)는 화면 전환을 빠르게 하려는 사본이다.
// 동의 화면의 내용은 서버의 동의 문서(GET /api/v1/consent-document)를 그대로 보여 준다. 화면이 항목을 따로 적지 않는다.
// 다른 기기에서 로그인하면 서버의 동의·알림 기록을 읽어 이미 마친 단계는 다시 묻지 않는다. 동의 문서가 바뀌었으면 다시 받는다.
// 참여 코드 단계는 없앴다(계정이 가구를 구분한다).
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, messageOf } from '../api';
import { Button, Icon, IconButton, ModePill } from '../components/basics';
import type { AccountOut, ConsentDocument, ConsentOut, HouseholdOut, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { AccountStep } from '../onjip/Account';
import { oc } from '../onjip/connect-copy';
import { oj } from '../onjip/copy';
import { Mascot } from '../onjip/Mascot';
import { useTheme } from '../onjip/theme';
import { WeatherIcon } from '../onjip/WeatherIcon';
import { ModeGoalForm, parseGoal, saveMode } from '../onjip/Goal';
import { hasConsent, readLocal, writeLocal, type NotifyChoice, type UseMode } from '../onjip/store';

/** 사용 모드를 정했는가: 쾌적함 우선이면 끝, 비용 절감이면 목표 금액까지 있어야 한다. */
const modeDone = () => { const l = readLocal(); return l.useMode === 'comfort' || (l.useMode === 'saving' && l.savingGoalWon !== null); };

type Step = 'intro' | 'account' | 'privacy' | 'declined' | 'notify' | 'mode';

/** 서버의 동의·알림 기록을 이 기기의 사본에 맞춘다. 동의 문서의 버전이 다르면 동의하지 않은 것으로 본다. */
function syncLocal(account: AccountOut, document: ConsentDocument | null) {
  const of = (kind: ConsentOut['kind']) => account.consents.find(c => c.kind === kind);
  const privacy = of('privacy'), notify = of('notify');
  const agreed = !!privacy && privacy.agreed && (!document || privacy.version === document.version);
  writeLocal({
    consentVersion: agreed ? privacy.version : null, consentAt: agreed ? privacy.created_at : null,
    notify: notify ? (notify.agreed ? 'yes' : 'no') : null, notifyAt: notify ? notify.created_at : null,
  });
}

export function StartPage({ meta }: { meta: MetaOut }) {
  const navigate = useNavigate();
  const theme = useTheme();
  const [account, setAccount] = useState<AccountOut | null | 'checking'>('checking');
  const [document, setDocument] = useState<ConsentDocument | null>(null);
  const [step, setStep] = useState<Step>('intro');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { window.scrollTo(0, 0); }, [step]); // 단계가 바뀌면 맨 위에서 시작

  /** 로그인한 계정이 다음에 갈 곳. 마친 단계는 건너뛴다. */
  async function advance(current: AccountOut) {
    if (!hasConsent()) { setStep('privacy'); return; }
    if (!readLocal().notify) { setStep('notify'); return; }
    if (!modeDone() && current.has_household) {
      // 다른 기기에서 정한 사용 모드를 서버의 목표 금액으로 되살린다(D-053). 목표가 있으면 비용 절감, 없으면 쾌적함 우선이다.
      const mine = await api<HouseholdOut>('/api/v1/households/current').catch(() => null);
      if (mine) saveMode(mine.monthly_budget_won ? 'saving' : 'comfort', mine.monthly_budget_won ?? null, mine.last_bill_won ?? null);
    }
    if (!modeDone()) { setStep('mode'); return; }
    navigate(current.has_household ? '/home' : '/setup', { replace: true });
  }
  async function loadDocument() {
    try { const d = await api<ConsentDocument>('/api/v1/consent-document'); setDocument(d); setError(''); return d; }
    catch (e) { setError(messageOf(e)); return null; }
  }
  useEffect(() => {
    let alive = true;
    void (async () => {
      const d = await loadDocument();
      const me = await api<AccountOut>('/api/v1/account').catch(() => null);
      if (!alive) return;
      setAccount(me);
      if (me) { syncLocal(me, d); await advance(me); }
    })();
    return () => { alive = false; };
  }, []); // 처음 한 번

  function signedIn(me: AccountOut) { setAccount(me); syncLocal(me, document); void advance(me); }
  async function record(kind: ConsentOut['kind'], agreed: boolean) {
    return api<ConsentOut>('/api/v1/consents', 'POST', { kind, version: document?.version ?? 'unknown', agreed });
  }
  async function agree() {
    if (!document || account === 'checking' || !account || busy) return;
    setBusy(true); setError('');
    try {
      const saved = await record('privacy', true);
      writeLocal({ consentVersion: saved.version, consentAt: saved.created_at });
      setStep('notify');
    } catch (e) { setError(messageOf(e) || oc.consent.saveFailed); }
    finally { setBusy(false); }
  }
  async function chooseNotify(choice: NotifyChoice) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const saved = await record('notify', choice === 'yes');
      writeLocal({ notify: choice, notifyAt: saved.created_at });
      setStep('mode');
    } catch (e) { setError(messageOf(e) || oc.consent.saveFailed); }
    finally { setBusy(false); }
  }
  // 사용 모드. 비용 절감 모드일 때만 이번 달 목표(필수)와 지난달 요금(선택)을 받는다. 가구가 이미 있으면 서버에도 저장한다(D-053).
  async function chooseMode(mode: UseMode, goal: number | null, bill: number | null) {
    saveMode(mode, goal, bill);
    const me = account === 'checking' ? null : account;
    if (me?.has_household) {
      if (mode === 'saving') await api('/api/v1/households/current', 'PATCH', { monthly_budget_won: goal, last_bill_won: bill }).catch(() => undefined);
      navigate('/home', { replace: true });
    } else navigate('/setup', { replace: true });
  }

  if (account === 'checking') return <div className="start start--ivory"><main id="main" tabIndex={-1} className="start__main"><p role="status" className="type-body text-sub">{ko.common.loading}</p></main></div>;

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
      <section className="start__cta"><Button onClick={() => (account ? void advance(account) : setStep('account'))}>{oj.intro.start}</Button></section>
    </main>
  </div>;

  if (step === 'account' || !account) return <div className="v3-page onb">
    <ModePill mode={meta.mode}/>
    <header className="setup__head"><IconButton icon="back" label={ko.common.back} onClick={() => setStep('intro')}/></header>
    <AccountStep onSignedIn={signedIn}/>
  </div>;

  const total = 3;
  const n = step === 'mode' ? 3 : step === 'notify' ? 2 : 1;
  return <div className="v3-page onb">
    <ModePill mode={meta.mode}/>
    <header className="setup__head">
      <IconButton icon="back" label={ko.common.back} onClick={() => setStep(step === 'mode' ? 'notify' : step === 'notify' ? 'privacy' : 'intro')}/>
      <p className="type-body-medium text-sub" aria-label={`${total}단계 중 ${n}단계`}>{oj.steps(n, total)}</p>
    </header>
    {step === 'mode' ? <ModeStep onDone={(m, g, b) => void chooseMode(m, g, b)}/>
      : step === 'notify' ? <NotifyStep busy={busy} error={error} onChoose={c => void chooseNotify(c)}/>
      : step === 'declined' ? <Declined onBack={() => setStep('privacy')}/>
      : <PrivacyStep document={document} busy={busy} error={error} onRetry={() => void loadDocument()} onAgree={() => void agree()} onDecline={() => setStep('declined')}/>}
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

function PrivacyStep({ document, busy, error, onRetry, onAgree, onDecline }: { document: ConsentDocument | null; busy: boolean; error: string; onRetry: () => void; onAgree: () => void; onDecline: () => void }) {
  const p = oj.privacy, c = oc.consent;
  if (!document) return <main id="main" tabIndex={-1} className="setup__main">
    <div className="page-title"><h1 className="type-title">{p.title}</h1><p role="alert" className="type-body text-sub">{error || c.loadFailed}</p></div>
    <div className="setup__spacer"/>
    <Button variant="secondary" onClick={onRetry}>{ko.common.retry}</Button>
  </main>;
  const pending = <span className="tag tag--pending">{c.pending}</span>;
  return <main id="main" tabIndex={-1} className="setup__main">
    <div className="page-title"><h1 className="type-title">{p.title}</h1><p className="type-body text-sub">{p.lead}</p></div>
    {document.status === 'draft' && <aside className="draft-note"><p className="type-body-medium">{c.draftTitle}</p><p className="type-caption">{c.draftText}</p></aside>}
    <div className="acc">
      <details className="acc__item" open>
        <summary className="type-body-medium">{c.items}<Icon name="chevronDown" size={20}/></summary>
        <ul className="acc__rows">
          {document.required_items.map(r => <li key={r.name}><span className="tag tag--required">{c.required}</span><span className="type-body-medium">{r.name}</span><span className="type-caption text-sub">{r.note}</span></li>)}
          {(document.optional_items ?? []).map(r => <li key={r.name}><span className="tag tag--optional">{c.optional}</span><span className="type-body-medium">{r.name}</span><span className="type-caption text-sub">{r.note}</span></li>)}
        </ul>
        {(document.not_collected ?? []).length > 0 && <p className="type-caption text-body"><b>{c.notCollected}</b> · {(document.not_collected ?? []).join(' · ')}</p>}
        {document.location_use && <p className="type-caption text-sub"><b>{c.location}</b> · {document.location_use.description}</p>}
      </details>
      <details className="acc__item"><summary className="type-body-medium">{c.purposes}<Icon name="chevronDown" size={20}/></summary>
        <ul className="acc__rows">{document.purposes.map(x => <li key={x}><span className="type-body text-body">{x}</span></li>)}</ul></details>
      <details className="acc__item"><summary className="type-body-medium">{c.retention}<Icon name="chevronDown" size={20}/></summary><p className="type-body text-body">{document.retention}</p></details>
      <details className="acc__item"><summary className="type-body-medium">{c.refusal}<Icon name="chevronDown" size={20}/></summary><p className="type-body text-body">{document.refusal}</p></details>
      <details className="acc__item"><summary className="type-body-medium">{c.controller}<Icon name="chevronDown" size={20}/></summary>
        <ul className="acc__rows">
          <li><span className="type-caption text-body">{c.controller}</span>{document.controller ? <span className="type-body">{document.controller}</span> : pending}</li>
          <li><span className="type-caption text-body">{c.officer}</span>{document.privacy_officer ? <span className="type-body">{document.privacy_officer}</span> : pending}</li>
        </ul></details>
    </div>
    <div className="setup__spacer"/>
    {error && <p role="alert" className="status-error">{error}</p>}
    <div className="stack"><Button disabled={busy} onClick={onAgree}>{p.agree}</Button><Button variant="secondary" disabled={busy} onClick={onDecline}>{p.decline}</Button></div>
  </main>;
}

function NotifyStep({ busy, error, onChoose }: { busy: boolean; error: string; onChoose: (c: NotifyChoice) => void }) {
  const n = oj.notify;
  return <main id="main" tabIndex={-1} className="setup__main">
    <div className="page-title"><h1 className="type-title">{n.title}</h1><p className="type-body text-sub">{n.lead}</p></div>
    <ul className="notify-list">
      {n.examples.map(e => <li key={e.title} className="notify-list__item"><span className="stat-item__icon"><Icon name={e.icon} size={22}/></span><span><span className="type-body-medium">{e.title}</span><br/><span className="type-caption text-sub">{e.text}</span></span></li>)}
    </ul>
    <p className="type-caption text-sub">{n.soon}</p>
    <p className="type-caption text-sub">{n.permissionNote}</p>
    <div className="setup__spacer"/>
    {error && <p role="alert" className="status-error">{error}</p>}
    <div className="stack"><Button disabled={busy} onClick={() => onChoose('yes')}>{n.yes}</Button><Button variant="secondary" disabled={busy} onClick={() => onChoose('no')}>{n.no}</Button><p className="type-caption text-sub" style={{ textAlign: 'center' }}>{n.nextHint}</p></div>
  </main>;
}
