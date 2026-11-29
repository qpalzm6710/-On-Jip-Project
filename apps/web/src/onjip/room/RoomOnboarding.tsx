// 숨숨이의 방: 가입·동의를 마친 새 사용자가 숨숨이와 대화하며 우리 집 정보·이용 모드·목표·알림 선택을 마치는 화면.
// 기존 우리 집 정보(/setup)와 같은 곳에 저장한다: 서버 가구(POST /api/v1/households) · 이 기기 저장(store.ts) · 이용 모드(saveMode) · 알림 수신(POST /api/v1/consents).
// 서버에 없는 값(고민·원하는 도움·냉방 습관·준공연도 구간·최상층)은 이 기기에만 저장하고 홈 추천에는 아직 연결하지 않는다.
// 대화는 scenario.ts 의 데이터를 순서대로 돌린다. 뒤로 가면 마지막 답을 지우고 그 질문부터 다시 묻는다. 건너뛰면 기존 입력 화면으로 간다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, messageOf } from '../../api';
import { DongPicker } from '../../components/DongPicker';
import type { HouseholdOut } from '../../contracts';
import { ko } from '../../copy/ko';
import { regionLabel } from '../../format';
import { clearDraft, DRAFT_RESTORED, readDraft, saveDraft } from '../draft';
import { parseGoal, saveMode, won } from '../Goal';
import { needsConfirm } from '../ModeSetup';
import { readLocal, writeLocal, type TopFloor } from '../store';
import { Actor } from './Actor';
import { Room } from './Room';
import { activeSteps, currentStep, DIRECTIONS, ERA_NAME, moodOf, objectsAt, resultOf, sayOf, STEPS, sunAt, type Answers, type ChoiceStep, type Mood, type Step } from './scenario';

const DONE_SAY = ['우와! 이제 네 집에 대해 조금 알게 됐어! 🏠', '앞으로 날씨에 맞는 냉방 방법과 환기 시간도 알려줄게.', '우리 함께 더 쾌적한 집을 만들어 보자! 🌿'];
const TYPE_MS = 26, AUTO_NEXT_MS = 1200; // 글자는 26ms마다 두 글자씩, 다 나온 뒤 1.2초가 지나면 다음 줄(누르면 바로)
const instantMode = () => import.meta.env.MODE === 'test' || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const digits = (v: string) => v.replace(/[^0-9]/g, '');
const fmt = (v: string) => (v ? Number(digits(v)).toLocaleString('ko-KR') : '');
const TOP_LABEL: Record<TopFloor, string> = { no: '중간층', yes: '최상층', unknown: '잘 모르겠어' };

/** 지금 단계에서 더 이상 맞지 않는 답은 지운다(앞의 답을 바꾸면 뒤의 단계가 달라지므로). */
function prune(a: Answers): Answers {
  const keep = new Set(activeSteps(a).map(s => s.id)); const out: Answers = {};
  for (const k of Object.keys(a) as (keyof Answers)[]) if (keep.has(k)) (out as Record<string, unknown>)[k] = a[k];
  return out;
}
const lastAnswered = (a: Answers): Step | undefined => activeSteps(a).filter(s => a[s.id] !== undefined).at(-1);

type Reply = { lines: string[]; mood?: Mood; said: string } | null;

export function RoomOnboarding({ onError, onDone, onClassic }: { onError: (e: unknown) => void; onDone: () => void; onClassic: () => void }) {
  const instant = useMemo(instantMode, []);
  const restored = useRef<Answers | null | undefined>(undefined);
  if (restored.current === undefined) restored.current = readDraft<Answers>('room');
  const [answers, setAnswers] = useState<Answers>(restored.current ?? {});
  const [reply, setReply] = useState<Reply>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); // 선택 직후·저장 중에는 다른 버튼을 누를 수 없다
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [note, setNote] = useState(!!restored.current && Object.keys(restored.current).length > 0);
  const [turn, setTurn] = useState(0); // 같은 질문을 다시 물을 때(뒤로 가기)도 대화가 처음부터 나오게

  const step = currentStep(answers);
  const steps = activeSteps(answers);
  const answeredCount = steps.filter(s => answers[s.id] !== undefined).length;
  const lines = useMemo(() => [...(reply?.lines ?? []), ...(step ? sayOf(step, answers) : DONE_SAY)], [reply, step, answers]);
  const turnKey = `${step?.id ?? 'done'}:${turn}`;

  // 한 줄씩 나오는 대화. 화면을 누르면 그 줄을 바로 끝내고, 이미 끝났으면 다음 줄로 넘긴다.
  const [typing, setTyping] = useState({ key: '', li: 0, shown: 0 });
  const t = typing.key === turnKey ? typing : { key: turnKey, li: 0, shown: 0 };
  const li = instant ? lines.length - 1 : Math.min(t.li, lines.length - 1);
  const shown = instant ? (lines[li]?.length ?? 0) : t.shown;
  const finished = li >= lines.length - 1 && shown >= (lines[lines.length - 1]?.length ?? 0);
  useEffect(() => {
    if (instant) return;
    const line = lines[li]; if (line === undefined) return;
    if (shown < line.length) { const id = window.setTimeout(() => setTyping({ key: turnKey, li, shown: shown + 2 }), TYPE_MS); return () => window.clearTimeout(id); }
    if (li < lines.length - 1) { const id = window.setTimeout(() => setTyping({ key: turnKey, li: li + 1, shown: 0 }), AUTO_NEXT_MS); return () => window.clearTimeout(id); }
  }, [instant, li, shown, lines, turnKey]);
  function skipTyping() {
    if (instant || finished) return;
    if (shown < (lines[li]?.length ?? 0)) setTyping({ key: turnKey, li, shown: lines[li]!.length });
    else setTyping({ key: turnKey, li: li + 1, shown: 0 });
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && !finished && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); skipTyping(); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });

  // 로그인이 만료돼 나갔다 와도 답이 남도록 임시 보관한다(draft.ts). 끝나면 지운다.
  useEffect(() => { if (Object.keys(answers).length) saveDraft('room', answers); }, [answers]);
  useEffect(() => { if (!note) return; const id = window.setTimeout(() => setNote(false), 6000); return () => window.clearTimeout(id); }, [note]);

  function commit(s: Step, value: unknown, said: string, lines2: string[], moodNext?: Mood) {
    setAnswers(a => prune({ ...a, [s.id]: value } as Answers));
    setReply({ lines: lines2, mood: moodNext ?? s.mood, said }); setSelected(null); setBusy(false); setError(''); setTurn(n => n + 1);
  }
  function later(fn: () => void) { if (instant) fn(); else window.setTimeout(fn, 380); }

  function pickChoice(s: ChoiceStep, value: string) {
    if (busy) return;
    const o = s.options.find(x => x.value === value)!;
    const lines2 = typeof o.reply === 'function' ? o.reply(answers) : o.reply;
    const said = o.label;
    setBusy(true); setSelected(value); setError('');
    if (s.id === 'notify') { later(() => void saveNotify(s, value as 'yes' | 'no', said, lines2, o.mood)); return; }
    later(() => commit(s, value, said, lines2, o.mood));
  }
  /** 알림 수신 선택은 알림 설정 화면과 같은 서버 기록(POST /api/v1/consents)에 남긴다. 브라우저 알림 권한은 알림 설정에서 따로 요청한다. */
  async function saveNotify(s: Step, choice: 'yes' | 'no', said: string, lines2: string[], moodNext?: Mood) {
    try {
      const saved = await api<{ created_at: string }>('/api/v1/consents', 'POST', { kind: 'notify', version: readLocal().consentVersion ?? 'unknown', agreed: choice === 'yes' });
      writeLocal({ notify: choice, notifyAt: saved.created_at });
      commit(s, choice, said, lines2, moodNext);
    } catch (e) { onError(e); setError(messageOf(e) || ko.setup.saveFailed); setBusy(false); setSelected(null); }
  }

  function back() {
    if (busy || leaving) return;
    const last = lastAnswered(answers); if (!last) return;
    setAnswers(a => { const n = { ...a }; delete n[last.id]; return prune(n); });
    setReply(null); setSelected(null); setError(''); setTurn(n => n + 1);
  }

  async function finish() {
    if (busy || leaving) return;
    const r = resultOf(answers);
    setBusy(true); setError('');
    try {
      await api<HouseholdOut>('/api/v1/households', 'POST', r.household);
      // 이 기기에만 저장하는 값(서버 필드 없음). 준공연도는 구간만 받았으므로 연도는 비워 둔다.
      writeLocal({ eraCode: r.era, builtYear: null, topFloor: r.top, onboard: r.onboard });
      saveMode(r.mode, r.goal, r.bill);
      if (r.mode === 'saving') { writeLocal({ goalKind: r.kind }); await api('/api/v1/households/current', 'PATCH', { monthly_budget_won: r.goal, last_bill_won: r.bill }).catch(() => undefined); }
      clearDraft('room');
      setLeaving(true); window.setTimeout(onDone, instant ? 0 : 700);
    } catch (e) { onError(e); setError(ko.setup.saveFailed); setBusy(false); }
  }

  const sun = sunAt(answers);
  const shownMood = moodOf(answers, reply?.mood && !finished ? { mood: reply.mood } : null);
  const objects = useMemo(() => objectsAt(answers), [answers]);
  const total = steps.length;

  return <div className={`rm${leaving ? ' rm--leave' : ''}`} data-sun={sun} data-step={step?.id ?? 'done'}>
    <header className="rm-top">
      <button type="button" className="rm-iconbtn" onClick={back} disabled={!lastAnswered(answers) || busy || leaving} aria-label="이전 질문으로 돌아가기">‹</button>
      <div className="rm-progress" role="progressbar" aria-label="진행" aria-valuemin={0} aria-valuemax={total} aria-valuenow={answeredCount} aria-valuetext={`${total}단계 중 ${Math.min(answeredCount + 1, total)}단계`}><i style={{ width: `${(answeredCount / Math.max(1, total)) * 100}%` }}/></div>
      <button type="button" className="rm-skip" onClick={onClassic} disabled={busy || leaving}>건너뛰기</button>
    </header>
    <div className="rm-stage" onClick={skipTyping}>
      <div className="rm-scene"><Room objects={objects}/></div>
      <Actor mood={shownMood} entering={answeredCount === 0 && !reply} greeting={answeredCount === 0 && !reply}/>
    </div>
    <section className="rm-panel" aria-label="숨숨이와 대화">
      {note && <p className="rm-note" role="status">{DRAFT_RESTORED}</p>}
      {reply && !finished && <p className="rm-said" aria-hidden="true">{reply.said}</p>}
      <div className="rm-dialog" onClick={skipTyping}>
        <span className="rm-name">숨숨이</span>
        <p className="rm-line" aria-hidden="true" key={`${turnKey}-${li}`}>{(lines[li] ?? '').slice(0, shown)}</p>
        <p className="sr-only" role="status">{lines.join(' ')}</p>
        {!finished && <span className="rm-next" aria-hidden="true">탭해서 계속</span>}
      </div>
      {finished && <div className="rm-controls" key={turnKey}>
        {step?.hint && <p className="rm-hint rm-hint--q">{step.hint}</p>}
        {step === null
          ? <div className="rm-end">
            <button type="button" className="rm-go" disabled={busy || leaving} onClick={() => void finish()}>{busy ? ko.common.saving : '숨숨이와 함께 시작하기 →'}</button>
            <Summary a={answers}/>
          </div>
          : <Controls step={step} answers={answers} selected={selected} busy={busy} pickChoice={pickChoice} commit={commit} onError={onError}/>}
        {error && <p className="rm-error" role="alert">{error}</p>}
      </div>}
    </section>
  </div>;
}

/** 마무리 화면에서 지금까지 알려 준 것을 한눈에(고치려면 위의 뒤로 가기). */
function Summary({ a }: { a: Answers }) {
  const r = resultOf(a);
  const rows: [string, string][] = [
    ['동네', a.dong && a.dong !== 'unknown' ? regionLabel(a.dong) : '잘 모르겠어요'],
    ['집', a.housing ? ko.options.housing_type[a.housing] : '-'],
    ['준공연도', r.era ? ERA_NAME[r.era] : '잘 모르겠어요'],
    ['층', a.floor ? `${TOP_LABEL[a.floor.top]}${a.floor.n !== null ? ` · ${a.floor.n}층` : ''}` : '-'],
    ['창문', a.dir && a.dir !== 'unknown' ? `${DIRECTIONS.find(d => d.value === a.dir)!.label}` : '잘 모르겠어요'],
    ['이번 달 목표', r.goal !== null ? won(r.goal) : '정하지 않았어요'],
  ];
  return <dl className="rm-sum" aria-label="알려 준 내용">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

type CommitFn = (s: Step, value: unknown, said: string, lines: string[], mood?: Mood) => void;
function Controls({ step, answers, selected, busy, pickChoice, commit, onError }: { step: Step; answers: Answers; selected: string | null; busy: boolean; pickChoice: (s: ChoiceStep, v: string) => void; commit: CommitFn; onError: (e: unknown) => void }) {
  if (step.kind === 'choice') return <ChoiceControl step={step} selected={selected} busy={busy} pickChoice={pickChoice} commit={commit}/>;
  if (step.kind === 'dong') return <DongControl step={step} commit={commit} onError={onError}/>;
  if (step.kind === 'floor') return <FloorControl step={step} commit={commit}/>;
  if (step.kind === 'dir') return <div className="rm-dirs" role="group" aria-label={step.label}>
    {DIRECTIONS.map(d => <button key={d.value} type="button" className="rm-choice rm-choice--dir" aria-pressed={answers.dir === d.value} onClick={() => commit(step, d.value, d.label, step.reply(d.value))}><span>{d.label}</span></button>)}
    <button type="button" className="rm-choice rm-choice--wide" onClick={() => commit(step, 'unknown', '모르겠어', step.reply('unknown'))}><span>모르겠어</span></button>
  </div>;
  return <MoneyControl step={step} answers={answers} commit={commit}/>;
}

/** 선택지 + (있으면) 직접 입력하기. 직접 쓴 글은 이 기기에만 저장하고 안내에는 아직 쓰지 않는다. */
function ChoiceControl({ step, selected, busy, pickChoice, commit }: { step: ChoiceStep; selected: string | null; busy: boolean; pickChoice: (s: ChoiceStep, v: string) => void; commit: CommitFn }) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  if (typing && step.free) {
    const t = text.trim();
    return <form className="rm-form" onSubmit={e => { e.preventDefault(); if (t) commit(step, { custom: t }, t, step.free!.reply); }}>
      <label className="rm-input"><span className="sr-only">{step.free.placeholder}</span>
        <input type="text" autoComplete="off" autoFocus maxLength={80} placeholder={step.free.placeholder} value={text} onChange={e => setText(e.target.value)}/></label>
      <p className="rm-hint">쓴 내용은 이 기기에만 저장돼요.</p>
      <button type="submit" className="rm-go" disabled={!t}>알려 줄게</button>
      <button type="button" className="rm-textbtn" onClick={() => setTyping(false)}>버튼으로 고르기</button>
    </form>;
  }
  const n = step.options.length;
  return <div className="rm-choicebox">
    <div className={`rm-choices rm-choices--n${n}`} role="group" aria-label={step.label}>
      {step.options.map(o => <button key={o.value} type="button" className="rm-choice" aria-pressed={selected === o.value} disabled={busy && selected !== o.value} onClick={() => pickChoice(step, o.value)}>
        <span className="rm-choice__label">{o.label}</span></button>)}
    </div>
    {step.free && <button type="button" className="rm-textbtn" disabled={busy} onClick={() => setTyping(true)}>직접 입력하기</button>}
  </div>;
}

function DongControl({ step, commit, onError }: { step: Extract<Step, { kind: 'dong' }>; commit: CommitFn; onError: (e: unknown) => void }) {
  const [dong, setDong] = useState<Answers['dong'] | null>(null);
  return <div className="rm-form rm-form--dong">
    <DongPicker value={dong ?? null} onChange={setDong} onError={onError}/>
    <button type="button" className="rm-go" disabled={!dong} onClick={() => dong && commit(step, dong, dong === 'unknown' ? '잘 모르겠어요' : regionLabel(dong), step.reply)}>알려 줄게</button>
  </div>;
}

function FloorControl({ step, commit }: { step: Extract<Step, { kind: 'floor' }>; commit: CommitFn }) {
  const [top, setTop] = useState<TopFloor | null>(null);
  const [text, setText] = useState('');
  const n = text.trim() === '' ? null : Number(text);
  const valid = n === null || (Number.isInteger(n) && n >= 0 && n <= 80);
  return <div className="rm-form">
    <div className="rm-choices rm-choices--3" role="radiogroup" aria-label="최상층 여부">
      {(['no', 'yes', 'unknown'] as TopFloor[]).map(k => <button key={k} type="button" role="radio" aria-checked={top === k} className="rm-choice" onClick={() => setTop(k)}>
        <span>{TOP_LABEL[k]}</span></button>)}
    </div>
    <label className="rm-input"><span className="sr-only">몇 층에 살아요(선택)</span>
      <input type="text" inputMode="numeric" autoComplete="off" placeholder="몇 층인지도 알려 주면 좋아 (선택)" value={text} maxLength={2} onChange={e => setText(digits(e.target.value))}/><em aria-hidden="true">층</em></label>
    {!valid && <p className="rm-error" role="alert">0~80 사이의 숫자로 적어 줘. 반지하는 0이야.</p>}
    <button type="button" className="rm-go" disabled={!top || !valid} onClick={() => top && commit(step, { top, n }, `${TOP_LABEL[top]}${n !== null ? ` · ${n}층` : ''}`, step.reply(top))}>알려 줄게</button>
  </div>;
}

function MoneyControl({ step, answers, commit }: { step: Extract<Step, { kind: 'money' }>; answers: Answers; commit: CommitFn }) {
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const value = parseGoal(text);
  const bill = answers.knowsBill === 'yes' ? answers.bill ?? null : null;
  const high = step.field === 'goal' && needsConfirm(bill, value, bill !== null ? 'save' : 'limit');
  const submit = () => { if (value !== null) commit(step, value, `${won(value)}${step.field === 'goal' ? ' 이하' : ''}`, step.reply(answers)); };
  return <div className="rm-form">
    <label className="rm-input rm-input--money"><span className="rm-input__label">{step.fieldLabel}</span>
      <input type="text" inputMode="numeric" autoComplete="off" autoFocus placeholder={step.placeholder} value={fmt(text)} maxLength={11} onChange={e => { setText(digits(e.target.value)); setConfirming(false); }}/><em aria-hidden="true">{step.unit}</em></label>
    {text !== '' && value === null && <p className="rm-error" role="alert">1원 이상 1,000만 원 이하의 숫자로 적어 줘.</p>}
    {confirming && high
      ? <div className="rm-confirm" role="alert"><p>지난달({won(bill!)})과 같거나 더 높은 목표예요. 이대로 정할까?</p>
        <div className="rm-row"><button type="button" className="rm-choice" onClick={() => setConfirming(false)}>다시 정하기</button><button type="button" className="rm-choice" onClick={submit}>이대로 할게</button></div></div>
      : <button type="button" className="rm-go" disabled={value === null} onClick={() => (high ? setConfirming(true) : submit())}>알려 줄게</button>}
  </div>;
}

// 시나리오가 바뀌어도 화면이 쓰는 단계 수가 맞는지 개발 중에 바로 알아채도록 내보낸다.
export const ROOM_STEP_COUNT = STEPS.length;
