// /start: 시작 흐름. 소개 → 앱 안내(한 장씩, 건너뛰기 가능) → 계정(가입·로그인) → 1 개인정보 동의 → 2 알림 수신 선택 → 우리 집 정보(/setup) → 이용 모드·목표(/start로 돌아와서) → 알림·개인화(/notifications?first=1) → 홈.
// 계정·동의·알림 선택은 서버에 기록한다(D-050, D-059, D-060). 이 기기의 저장소(onjip/store.ts)는 화면 전환을 빠르게 하려는 사본이다.
// 동의 화면의 내용은 서버의 동의 문서(GET /api/v1/consent-document)를 그대로 보여 준다. 화면이 항목을 따로 적지 않는다.
// 다른 기기에서 로그인하면 서버의 동의·알림 기록을 읽어 이미 마친 단계는 다시 묻지 않는다. 동의 문서가 바뀌었으면 다시 받는다.
// 참여 코드 단계는 없앴다(계정이 가구를 구분한다).
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, authRequired, messageOf } from '../api';
import { Button, Icon, IconButton, ModePill } from '../components/basics';
import { Logo } from '../components/Logo';
import type { AccountOut, ConsentDocument, ConsentOut, HouseholdOut, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { AccountStep } from '../onjip/Account';
import { GuideView } from './GuidePage';
import { oc } from '../onjip/connect-copy';
import { oj } from '../onjip/copy';
import { saveMode } from '../onjip/Goal';
import { ModeSetup, type ModeResult } from '../onjip/ModeSetup';
import { RoomOnboarding } from '../onjip/room/RoomOnboarding';
import { setDraftOwner } from '../onjip/draft';
import { hasConsent, readLocal, writeLocal } from '../onjip/store';

/** 사용 모드를 정했는가: 쾌적함 우선이면 끝, 비용 절감이면 목표 금액까지 있어야 한다. */
const modeDone = () => { const l = readLocal(); return l.useMode === 'comfort' || (l.useMode === 'saving' && l.savingGoalWon !== null); };

type Step = 'intro' | 'tour' | 'account' | 'privacy' | 'declined' | 'room' | 'mode';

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
  const [account, setAccount] = useState<AccountOut | null | 'checking'>('checking');
  const [document, setDocument] = useState<ConsentDocument | null>(null);
  const [step, setStep] = useState<Step>('intro');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { window.scrollTo(0, 0); }, [step]); // 단계가 바뀌면 맨 위에서 시작

  /** 로그인한 계정이 다음에 갈 곳. 마친 단계는 건너뛴다. */
  // 순서: 계정 → 개인정보 동의 → 알림 수신 동의 → 우리 집 정보(/setup) → 이용 모드·목표 → 알림·개인화 설정 → 홈.
  async function advance(current: AccountOut) {
    if (!hasConsent()) { setStep('privacy'); return; }
    if (!current.has_household) { setStep('room'); return; } // 주거 정보가 먼저다: 숨숨이의 방에서 대화로 받는다(건너뛰면 /setup 입력 화면)
    if (!modeDone()) {
      // 다른 기기에서 정한 사용 모드를 서버의 목표 금액으로 되살린다(D-053). 목표가 있으면 비용 절감, 없으면 쾌적함 우선이다.
      const mine = await api<HouseholdOut>('/api/v1/households/current').catch(() => null);
      // 가구에 목표 금액이 있으면 비용 절감 모드였던 것이다. 목표가 없으면 쾌적 모드인지 아직 안 고른 것인지 알 수 없으므로(주거 정보를 먼저 저장하는 흐름) 모드 단계를 보여 준다.
      if (mine?.monthly_budget_won) saveMode('saving', mine.monthly_budget_won, mine.last_bill_won ?? null);
    }
    if (!modeDone()) { setStep('mode'); return; }
    // 알림 설정(수신 동의 포함)은 마지막에 한 화면에서 한다. 아직 답하지 않았다면 거기로 보낸다.
    navigate(readLocal().notify === null ? '/notifications?first=1' : '/home', { replace: true });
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

  function signedIn(me: AccountOut) { setDraftOwner(me.login_id); setAccount(me); syncLocal(me, document); void advance(me); }
  async function record(kind: ConsentOut['kind'], agreed: boolean) {
    return api<ConsentOut>('/api/v1/consents', 'POST', { kind, version: document?.version ?? 'unknown', agreed });
  }
  async function agree() {
    if (!document || account === 'checking' || !account || busy) return;
    setBusy(true); setError('');
    try {
      const saved = await record('privacy', true);
      writeLocal({ consentVersion: saved.version, consentAt: saved.created_at });
      await advance(account); // 다음은 우리 집 정보
    } catch (e) { setError(messageOf(e) || oc.consent.saveFailed); }
    finally { setBusy(false); }
  }
  // 사용 모드. 비용 절감 모드일 때만 이번 달 목표(필수)와 지난달 요금(선택)을 받는다. 가구가 이미 있으면 서버에도 저장한다(D-053).
  async function chooseMode({ mode, goal, bill, kind }: ModeResult) {
    saveMode(mode, goal, bill);
    if (mode === 'saving') writeLocal({ goalKind: kind });
    // 가구는 이미 만들어져 있다(주거 정보가 먼저). 목표와 지난달 요금(모르면 null)을 서버 가구에도 저장한다. 실패해도 이 기기의 값은 남는다.
    if (mode === 'saving') await api('/api/v1/households/current', 'PATCH', { monthly_budget_won: goal, last_bill_won: bill }).catch(() => undefined);
    navigate('/notifications?first=1', { replace: true }); // 마지막 단계: 알림·개인화 설정 → 홈
  }

  if (account === 'checking') return <div className="start start--ivory"><main id="main" tabIndex={-1} className="start__main"><p role="status" className="type-body text-sub">{ko.common.loading}</p></main></div>;

  if (step === 'intro') return <div className="start">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="start__main">
      <div className="start__brand">
        <h1 className="start__wordmark"><Logo size="lg"/><span className="start__brandname" aria-hidden="true">{ko.brand}</span></h1>
        <p className="type-body start__meaning"><b>시원한 온도</b>이자,<br/>환기·냉난방을 켜야 할 가장 알맞은 <b>시</b>(時)간과 <b>온</b>(溫)도</p>
        <p className="type-caption start__slogan">{oj.slogan}</p>
      </div>
      <section className="start__cta"><Button onClick={() => (account ? void advance(account) : setStep('tour'))}>{oj.intro.start}</Button></section>
    </main>
  </div>;

  // 계정 만들기 전에 앱이 하는 일을 한 장씩 넘겨 보게 한다(건너뛰기 가능). 이미 로그인한 계정은 이 단계를 거치지 않는다.
  if (step === 'tour' && !account) return <GuideView steps={oj.tour.steps} finishLabel={oj.tour.finish} onClose={() => setStep('intro')} onSkip={() => setStep('account')} onFinish={() => setStep('account')}/>;

  if (step === 'room' && account) return <div className="rm-wrap">
    <ModePill mode={meta.mode} tone="start"/>
    <RoomOnboarding onError={e => { if (authRequired(e)) navigate('/start', { replace: true, state: { expired: true } }); }} onClassic={() => navigate('/setup', { replace: true })} onDone={() => void advance({ ...account, has_household: true })}/>
  </div>;

  if (step === 'account' || !account) return <div className="v3-page onb">
    <ModePill mode={meta.mode}/>
    <header className="setup__head"><IconButton icon="back" label={ko.common.back} onClick={() => setStep('intro')}/></header>
    <AccountStep onSignedIn={signedIn} resetAvailable={meta.password_reset_available ?? false}/>
  </div>;

  const total = 2;
  const n = step === 'mode' ? 2 : 1;
  return <div className="v3-page onb">
    <ModePill mode={meta.mode}/>
    <header className="setup__head">
      <IconButton icon="back" label={ko.common.back} onClick={() => setStep(step === 'mode' ? 'privacy' : 'intro')}/>
      <p className="type-body-medium text-sub" aria-label={`${total}단계 중 ${n}단계`}>{oj.steps(n, total)}</p>
    </header>
    {step === 'mode' ? <ModeStep onDone={r => void chooseMode(r)}/>
      : step === 'declined' ? <Declined onBack={() => setStep('privacy')}/>
      : <PrivacyStep document={document} busy={busy} error={error} onRetry={() => void loadDocument()} onAgree={() => void agree()} onDecline={() => setStep('declined')}/>}
  </div>;
}

function ModeStep({ onDone }: { onDone: (r: ModeResult) => void }) {
  const t = oj.mode;
  return <main id="main" tabIndex={-1} className="setup__main">
    <div className="page-title"><h1 className="oj-title">{t.title}</h1><p className="oj-lead">{t.lead}</p></div>
    <ModeSetup initialMode="saving" submitLabel={t.next} onSubmit={onDone}/>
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
    <dl className="cs-sum">
      <div><dt>{p.sumGet}</dt><dd>{(() => { const n = document.required_items.map(r => r.name); return n.slice(0, 3).join(', ') + (n.length > 3 ? ` 외 ${n.length - 3}가지` : ''); })()}</dd></div>
      {document.purposes[0] && <div><dt>{p.sumUse}</dt><dd>{document.purposes[0]}</dd></div>}
      {(document.not_collected ?? []).length > 0 && <div><dt>{p.sumNever}</dt><dd>{(document.not_collected ?? []).join(', ')}</dd></div>}
    </dl>
    {document.status === 'draft' && <details className="draft-note draft-note--fold"><summary className="type-body-medium">{c.draftTitle}</summary><p className="type-caption">{c.draftText}</p></details>}
    <p className="cs-more type-caption text-sub">{p.more}</p>
    <div className="acc">
      <details className="acc__item">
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
      {(document.optional_effects ?? []).length > 0 && <details className="acc__item"><summary className="type-body-medium">{c.effects}<Icon name="chevronDown" size={20}/></summary>
        <ul className="acc__rows">{(document.optional_effects ?? []).map(e => <li key={e.item}><span className="tag tag--optional">{c.optional}</span><span className="type-body-medium">{e.item}</span><span className="type-caption text-sub">{c.effectStill}: {e.still}</span><span className="type-caption text-sub">{c.effectLose}: {e.lose}</span></li>)}</ul></details>}
      {document.age_requirement && <details className="acc__item"><summary className="type-body-medium">{c.age}<Icon name="chevronDown" size={20}/></summary><p className="type-body text-body">{document.age_requirement}</p></details>}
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

