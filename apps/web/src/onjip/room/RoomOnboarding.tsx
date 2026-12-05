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
import { WalkActor } from './WalkActor';
import stillImg from '../../assets/sumsum/talk-still.webp?inline';
import { Room } from './Room';
import { activeSteps, chapterOf, CHAPTERS, currentStep, DIRECTIONS, ERA_NAME, ERA_OPTIONS, GREETING, AFTER_GREETING, HABIT_OPTIONS, HOUSING_OPTIONS, isDone, keysOf, lastDone, prune, resultOf, roomStage, sayOf, STEPS, sunAt, YNU_COOLING, YNU_ELEC, type Answers, type ChoiceStep, type Step } from './scenario';

const DONE_SAY = ['우와! 이제 우리 집에 맞는\n방법을 찾아볼 수 있겠어요!', '앞으로 날씨에 맞는 냉방 방법과\n환기 시간도 알려 드릴게요.', '우리 함께 더 쾌적한 집을\n만들어 봐요!'];
const TYPE_MS = 26, AUTO_NEXT_MS = 1200; // 글자는 26ms마다 두 글자씩, 다 나온 뒤 1.2초가 지나면 다음 줄(누르면 바로)
const instantMode = () => import.meta.env.MODE === 'test' || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const digits = (v: string) => v.replace(/[^0-9]/g, '');
const fmt = (v: string) => (v ? Number(digits(v)).toLocaleString('ko-KR') : '');
const TOP_LABEL: Record<TopFloor, string> = { no: '맨 위층 아님', yes: '맨 위층', unknown: '잘 모르겠어요' }; // 보낸 말과 정리표에 쓰는 짧은 말

type Reply = { lines: string[]; said: string } | null;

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
  const [log, setLog] = useState<{ bot: string[]; me: string }[]>([]); // 지나간 대화(숨숨이 말과 내 답)가 위로 쌓인다
  const panel = useRef<HTMLElement>(null);
  const testMode = import.meta.env.MODE === 'test';
  const walkIn = useMemo(() => !testMode && !restored.current, [testMode]); // 처음 시작할 때는 늘 인사 장면부터 나온다(복원·테스트는 바로 대화). 움직임 줄이기 설정이면 걷지 않고 서서 인사한다
  const [arrived, setArrived] = useState(!walkIn); // 숨숨이가 방 안에 도착했는지
  const [chat, setChat] = useState(!walkIn); // 인사가 끝나 방이 사라지고 대화방으로 바뀌었는지
  const [fresh] = useState(answers_count_zero(restored.current)); // 처음 시작인지(처음이면 인사가 대화방 맨 위에 남는다)
  const [turn, setTurn] = useState(0); // 같은 질문을 다시 물을 때(뒤로 가기)도 대화가 처음부터 나오게

  const step = currentStep(answers);
  const steps = activeSteps(answers);
  const answeredCount = steps.filter(s => isDone(s, answers)).length;
  const lines = useMemo(() => [...(reply?.lines ?? []), ...(step ? sayOf(step, answers) : DONE_SAY)], [reply, step, answers]);
  const turnKey = `${step?.id ?? 'done'}:${turn}`;

  // 한 줄씩 나오는 대화. 화면을 누르면 그 줄을 바로 끝내고, 이미 끝났으면 다음 줄로 넘긴다.
  const [typing, setTyping] = useState({ key: '', li: 0, shown: 0 });
  const t = typing.key === turnKey ? typing : { key: turnKey, li: 0, shown: 0 };
  const li = instant ? lines.length - 1 : Math.min(t.li, lines.length - 1);
  const shown = instant ? (lines[li]?.length ?? 0) : t.shown;
  const finished = chat && li >= lines.length - 1 && shown >= (lines[lines.length - 1]?.length ?? 0);
  useEffect(() => {
    if (instant || !chat) return;
    const line = lines[li]; if (line === undefined) return;
    if (shown < line.length) { const id = window.setTimeout(() => setTyping({ key: turnKey, li, shown: shown + 2 }), TYPE_MS); return () => window.clearTimeout(id); }
    if (li < lines.length - 1) { const id = window.setTimeout(() => setTyping({ key: turnKey, li: li + 1, shown: 0 }), AUTO_NEXT_MS); return () => window.clearTimeout(id); }
  }, [instant, chat, li, shown, lines, turnKey]);
  // 도착해서 인사를 건넨 뒤 잠깐 있다가(또는 화면을 누르면) 방이 사라지고 카카오톡 같은 대화방이 된다.
  useEffect(() => { if (!arrived || chat) return; const id = window.setTimeout(() => setChat(true), GREET_MS); return () => window.clearTimeout(id); }, [arrived, chat]);
  function skipTyping() {
    if (!chat) { if (arrived) setChat(true); return; }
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

  /** 한 화면에서 정한 답들을 한꺼번에 담는다(묶은 질문). 한 가지만 묻는 단계는 commit 이 id 하나만 담는다. */
  function commitPatch(patch: Partial<Answers>, said: string, lines2: string[]) {
    setAnswers(a => prune({ ...a, ...patch } as Answers));
    setLog(l => [...l, { bot: lines, me: said }]);
    setReply({ lines: lines2, said }); setSelected(null); setBusy(false); setError(''); setTurn(n => n + 1);
  }
  function commit(s: Step, value: unknown, said: string, lines2: string[]) { commitPatch({ [s.id]: value } as Partial<Answers>, said, lines2); }
  function later(fn: () => void) { if (instant) fn(); else window.setTimeout(fn, 380); }

  function pickChoice(s: ChoiceStep, value: string) {
    if (busy) return;
    const o = s.options.find(x => x.value === value)!;
    const lines2 = typeof o.reply === 'function' ? o.reply(answers) : o.reply;
    const said = o.label;
    setBusy(true); setSelected(value); setError('');
    if (s.id === 'notify') { later(() => void saveNotify(s, value as 'yes' | 'no', said, lines2)); return; }
    later(() => commit(s, value, said, lines2));
  }
  /** 알림 수신 선택은 알림 설정 화면과 같은 서버 기록(POST /api/v1/consents)에 남긴다. 브라우저 알림 권한은 알림 설정에서 따로 요청한다. */
  async function saveNotify(s: Step, choice: 'yes' | 'no', said: string, lines2: string[]) {
    try {
      const saved = await api<{ created_at: string }>('/api/v1/consents', 'POST', { kind: 'notify', version: readLocal().consentVersion ?? 'unknown', agreed: choice === 'yes' });
      writeLocal({ notify: choice, notifyAt: saved.created_at });
      commit(s, choice, said, lines2);
    } catch (e) { onError(e); setError(messageOf(e) || ko.setup.saveFailed); setBusy(false); setSelected(null); }
  }

  function back() {
    if (busy || leaving) return;
    const last = lastDone(answers); if (!last) return;
    setAnswers(a => { const n = { ...a }; for (const k of keysOf(last)) delete n[k]; return prune(n); });
    setLog(l => l.slice(0, -1));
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

  // 새 말풍선이 생기면 아래로 따라 내려간다
  useEffect(() => { const el = panel.current; if (!el) return; const top = el.scrollHeight; if (typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: instant ? 'auto' : 'smooth' }); else el.scrollTop = top; }, [log.length, li, finished, turnKey, instant]);
  // 선택지가 고르는 대로 늘어나는 입력 칸(여러 항목)은 아래의 '보내기' 줄에 가려지지 않게, 칸이 자랄 때마다 새로 생긴 부분까지 내려간다
  useEffect(() => { const el = panel.current; if (!el || typeof MutationObserver === 'undefined') return; let last = el.scrollHeight; const mo = new MutationObserver(() => { const h = el.scrollHeight; if (h > last && el.scrollHeight - el.scrollTop - el.clientHeight < 240) el.scrollTop = h; last = h; }); mo.observe(el, { childList: true, subtree: true }); return () => mo.disconnect(); }, []);

  const sun = sunAt(answers);
  const stage = roomStage(answers); // 방이 꾸며진 정도: 구간이 끝날 때만 올라간다
  const total = steps.length;
  const chap = chapterOf(answers);
  const chapFill = (i: number) => { const mine = steps.filter(s => s.chapter === i); return mine.length ? (mine.filter(s => isDone(s, answers)).length / mine.length) * 100 : 0; };

  return <div className={`rm${leaving ? ' rm--leave' : ''}${chat ? ' rm--chat' : ''}`} data-sun={sun} data-step={step?.id ?? 'done'} data-multi={step?.keys ? 'true' : 'false'}>
    <header className="rm-top">
      <button type="button" className="rm-iconbtn" onClick={back} disabled={!lastDone(answers) || busy || leaving} aria-label="이전 질문으로 돌아가기">‹</button>
      <div className="rm-chap">
        <p className="rm-chap__t" aria-hidden="true">{chap + 1}/{CHAPTERS.length}장 · {CHAPTERS[chap]!.label}</p>
        <div className="rm-segs" role="progressbar" aria-label="진행" aria-valuemin={0} aria-valuemax={total} aria-valuenow={answeredCount} aria-valuetext={`${CHAPTERS.length}장 중 ${chap + 1}장 ${CHAPTERS[chap]!.label}`}>
          {CHAPTERS.map((c, i) => <span key={c.id} className="rm-seg"><i style={{ width: `${chapFill(i)}%` }}/></span>)}
        </div>
      </div>
      <button type="button" className="rm-skip" onClick={onClassic} disabled={busy || leaving}>건너뛰기</button>
    </header>
    <div className="rm-stage" onClick={skipTyping}>
      <div className="rm-box"><Room stage={stage}/>{walkIn ? (!chat && <WalkActor still={instant} onArrive={() => setArrived(true)}/>) : <Actor greeting={answeredCount === 0 && !reply}/>}
        {arrived && !chat && answeredCount === 0 && !reply && <div className="rm-greet">{GREETING.map(g => <p key={g}>{g}</p>)}</div>}</div>
    </div>
    <section className="rm-panel" ref={panel} aria-label="숨숨이와 대화">
      {note && <p className="rm-note" role="status">{DRAFT_RESTORED}</p>}
      <div className="rm-thread" onClick={skipTyping}>
        {chat && fresh && <div className="rm-frame" aria-hidden="true">
          {AFTER_GREETING.map((t, i) => <Bot key={t} first={i === 0} text={t}/>)}
        </div>}
        {chat && log.map((f, fi) => <div key={fi} className="rm-frame" aria-hidden="true">
          {f.bot.map((t, i) => <Bot key={i} first={i === 0 && (fi > 0 || !fresh)} text={t}/>)}
          <p className="rm-msg rm-msg--me">{f.me}</p>
        </div>)}
        <div className="rm-frame rm-frame--now" aria-hidden="true">
          {chat && lines.slice(0, li + 1).map((t, i) => <Bot key={`${turnKey}-${i}`} first={i === 0 && (log.length > 0 || !fresh)} text={i === li ? t.slice(0, shown) : t} typing={i === li && !finished}/>)}
          {chat && !finished && <span className="rm-next" aria-hidden="true">탭해서 계속</span>}
        </div>
        <p className="sr-only" role="status">{lines.join(' ')}</p>
      </div>
      {finished && <div className="rm-controls" key={turnKey}>
        {step?.hint && <p className="rm-hint rm-hint--q">{step.hint}</p>}
        {step === null
          ? <div className="rm-end">
            <button type="button" className="rm-go" disabled={busy || leaving} onClick={() => void finish()}>{busy ? ko.common.saving : '숨숨이와 함께 시작하기 →'}</button>
            <Summary a={answers}/>
          </div>
          : <Controls step={step} answers={answers} selected={selected} busy={busy} pickChoice={pickChoice} commit={commit} commitPatch={commitPatch} onError={onError}/>}
        {error && <p className="rm-error" role="alert">{error}</p>}
      </div>}
    </section>
  </div>;
}

const GREET_MS = 3000; // 도착 뒤 인사 말풍선을 보여 주는 시간(ms)
const answers_count_zero = (d: unknown) => !d || Object.keys(d as object).length === 0;

/** 대화방의 숨숨이 말풍선. 묶음의 첫 말풍선에는 얼굴 사진(프로필)과 이름이 붙는다. */
function Bot({ first, text, typing = false }: { first: boolean; text: string; typing?: boolean }) {
  return <div className={`rm-bot${first ? ' is-first' : ''}`}>
    {first ? <span className="rm-av" aria-hidden="true"><img src={stillImg} alt=""/></span> : <span className="rm-av rm-av--gap" aria-hidden="true"/>}
    <div className="rm-bot__col">{first && <span className="rm-who">숨숨이</span>}<p className={`rm-msg rm-msg--bot${typing ? ' rm-line' : ''}`}>{text}</p></div>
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

type CommitFn = (s: Step, value: unknown, said: string, lines: string[]) => void;
type PatchFn = (patch: Partial<Answers>, said: string, lines: string[]) => void;
function Controls({ step, answers, selected, busy, pickChoice, commit, commitPatch, onError }: { step: Step; answers: Answers; selected: string | null; busy: boolean; pickChoice: (s: ChoiceStep, v: string) => void; commit: CommitFn; commitPatch: PatchFn; onError: (e: unknown) => void }) {
  if (step.kind === 'choice') return <ChoiceControl step={step} selected={selected} busy={busy} pickChoice={pickChoice} commit={commit}/>;
  if (step.kind === 'dong') return <DongControl step={step} commit={commit} onError={onError}/>;
  if (step.kind === 'house') return <HouseControl step={step} commitPatch={commitPatch}/>;
  if (step.kind === 'place') return <PlaceControl step={step} answers={answers} commitPatch={commitPatch}/>;
  if (step.kind === 'life') return <LifeControl step={step} commitPatch={commitPatch}/>;
  return <GoalControl step={step} commitPatch={commitPatch}/>;
}

/** 묶은 질문 하나: 제목 + 같은 모양의 선택 칩들. */
function Chips<T extends string>({ title, value, options, onPick, cols = 2 }: { title: string; value: T | null | undefined; options: { value: T; label: string }[]; onPick: (v: T) => void; cols?: 2 | 3 | 4 }) {
  return <div className="rm-q">
    <p className="rm-q__t">{title}</p>
    <div className={`rm-chips rm-chips--${cols}`} role="radiogroup" aria-label={title}>
      {options.map(o => <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className="rm-choice rm-choice--sm" onClick={() => onPick(o.value)}><span>{o.label}</span></button>)}
    </div>
  </div>;
}

/** 집 유형 + 준공연도(1장 '우리 집'). */
function HouseControl({ step, commitPatch }: { step: Extract<Step, { kind: 'house' }>; commitPatch: PatchFn }) {
  const [housing, setHousing] = useState<Answers['housing'] | null>(null);
  const [era, setEra] = useState<Answers['era'] | null>(null);
  const ready = housing != null && era != null;
  const said = () => `${HOUSING_OPTIONS.find(o => o.value === housing)!.label} · ${ERA_OPTIONS.find(o => o.value === era)!.label}`;
  return <div className="rm-form rm-form--multi">
    <Chips title="집 유형" cols={3} value={housing} options={HOUSING_OPTIONS} onPick={setHousing}/>
    <Chips title="지어진 시기" cols={3} value={era} options={ERA_OPTIONS} onPick={setEra}/>
    <button type="button" className="rm-go" disabled={!ready} onClick={() => ready && commitPatch({ housing, era }, said(), step.reply)}>보내기</button>
  </div>;
}

/** 층 + 창문 방향. */
function PlaceControl({ step, answers, commitPatch }: { step: Extract<Step, { kind: 'place' }>; answers: Answers; commitPatch: PatchFn }) {
  const [text, setText] = useState('');
  const [totalText, setTotalText] = useState('');
  const [dir, setDir] = useState<Answers['dir'] | null>(null);
  const n = text.trim() === '' ? null : Number(text);
  const total = totalText.trim() === '' ? null : Number(totalText);
  const validN = n === null || (Number.isInteger(n) && n >= 0 && n <= 80);
  const validTotal = total === null || (Number.isInteger(total) && total >= 1 && total <= 80);
  const tooLow = validN && validTotal && n !== null && total !== null && total < n; // 건물이 내 층보다 낮을 수는 없다
  const valid = validN && validTotal && !tooLow;
  // 맨 위층(서버의 최상층)은 내 층과 건물 전체 층수를 비교해서 앱이 정한다. 둘 중 하나라도 비면 모름이다
  const top: TopFloor = n !== null && total !== null && valid ? (n === total ? 'yes' : 'no') : 'unknown';
  const ready = dir !== null && valid;
  const dirLabel = dir === 'unknown' ? '창문 방향 모름' : DIRECTIONS.find(d => d.value === dir)?.label ?? '';
  return <div className="rm-form rm-form--multi">
    <div className="rm-q">
      <p className="rm-q__t">몇 층에 사세요?</p>
      <p className="rm-q__s">우리 집 층</p>
      <label className="rm-input"><span className="sr-only">거주 층</span>
        <input type="text" inputMode="numeric" autoComplete="off" placeholder="예: 8" value={text} maxLength={2} onChange={e => setText(digits(e.target.value))}/><em aria-hidden="true">층</em></label>
      <p className="rm-q__s">건물 전체 층수 <small>(모르면 비워 두세요)</small></p>
      <label className="rm-input"><span className="sr-only">건물 전체 층수</span>
        <input type="text" inputMode="numeric" autoComplete="off" placeholder="예: 15" value={totalText} maxLength={2} onChange={e => setTotalText(digits(e.target.value))}/><em aria-hidden="true">층</em></label>
      {!validN && <p className="rm-error" role="alert">거주 층은 0~80 사이의 숫자로 적어 주세요. 반지하는 0이에요.</p>}
      {validN && !validTotal && <p className="rm-error" role="alert">건물 층수는 1~80 사이의 숫자로 적어 주세요.</p>}
      {tooLow && <p className="rm-error" role="alert">건물 층수가 우리 집 층보다 낮을 수 없어요. 다시 확인해 주세요.</p>}
    </div>
    <div className="rm-q">
      <p className="rm-q__t">창문은 어느 방향이에요?</p>
      <div className="rm-chips rm-chips--4" role="radiogroup" aria-label="창문 방향">
        {DIRECTIONS.map(d => <button key={d.value} type="button" role="radio" aria-checked={dir === d.value} className="rm-choice rm-choice--sm" onClick={() => setDir(d.value)}><span>{d.label}</span></button>)}
        <button type="button" role="radio" aria-checked={dir === 'unknown'} className="rm-choice rm-choice--sm rm-choice--wide" onClick={() => setDir('unknown')}><span>모르겠어요</span></button>
      </div>
    </div>
    <button type="button" className="rm-go" disabled={!ready} onClick={() => ready && commitPatch({ floor: { top, n }, dir }, `${TOP_LABEL[top]}${n !== null ? ` · ${n}층` : ''} · ${dirLabel}`, step.reply({ ...answers, floor: { top, n }, dir }))}>보내기</button>
  </div>;
}

/** 냉방 습관 + 에어컨 유무 + 전기요금 납부(3장 '생활과 요금'). 에어컨을 쓴다고 하면 에어컨 유무는 묻지 않는다. 습관은 직접 쓸 수도 있다(이 기기에만 저장). */
function LifeControl({ step, commitPatch }: { step: Extract<Step, { kind: 'life' }>; commitPatch: PatchFn }) {
  const [habit, setHabit] = useState<string | null>(null); // 'ac' 같은 선택지 값 또는 'custom'
  const [custom, setCustom] = useState('');
  const [cooling, setCooling] = useState<Answers['cooling'] | null>(null);
  const [elec, setElec] = useState<Answers['elec'] | null>(null);
  const t = custom.trim();
  const needCooling = habit !== 'ac';
  const ready = habit !== null && (habit !== 'custom' || t !== '') && elec !== null && (!needCooling || cooling !== null);
  const habitLabel = habit === 'custom' ? t : HABIT_OPTIONS.find(o => o.value === habit)?.label ?? '';
  const submit = () => {
    if (!ready || habit === null || elec === null) return;
    const value = (habit === 'custom' ? { custom: t } : habit) as Answers['habit'];
    commitPatch({ habit: value, ...(needCooling && cooling ? { cooling } : {}), elec }, `${habitLabel} · ${YNU_ELEC.find(o => o.value === elec)!.label}`, step.reply);
  };
  return <div className="rm-form rm-form--multi">
    <Chips title="평소 더위를 식히는 방법" cols={3} value={habit} options={[...HABIT_OPTIONS, { value: 'custom', label: '직접 쓰기' }]} onPick={setHabit}/>
    {habit === 'custom' && <label className="rm-input"><span className="sr-only">평소 어떻게 지내시는지 적어 주세요</span>
      <input type="text" autoComplete="off" autoFocus maxLength={80} placeholder="평소 어떻게 지내시는지 적어 주세요" value={custom} onChange={e => setCustom(e.target.value)}/></label>}
    {habit === 'custom' && <p className="rm-hint">쓴 내용은 이 기기에만 저장돼요.</p>}
    {needCooling && habit !== null && <Chips title="집에 에어컨이 있나요?" cols={3} value={cooling} options={YNU_COOLING} onPick={setCooling}/>}
    <Chips title="전기요금은 따로 내시나요?" cols={3} value={elec} options={YNU_ELEC} onPick={setElec}/>
    <button type="button" className="rm-go" disabled={!ready} onClick={submit}>보내기</button>
  </div>;
}

/** 전기요금 목표(정할지 → 지난달 요금(알면, 선택) → 이번 달 목표). 지난달보다 같거나 높은 목표는 막지 않고 한 번 더 확인한다. */
function GoalControl({ step, commitPatch }: { step: Extract<Step, { kind: 'goal' }>; commitPatch: PatchFn }) {
  const [ask, setAsk] = useState<'set' | 'none' | null>(null);
  const [billText, setBillText] = useState('');
  const [goalText, setGoalText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const bill = billText === '' ? null : parseGoal(billText);
  const billBad = billText !== '' && bill === null;
  const goal = parseGoal(goalText);
  const high = ask === 'set' && goal !== null && needsConfirm(bill, goal, bill !== null ? 'save' : 'limit');
  const ready = ask === 'none' || (ask === 'set' && goal !== null && !billBad);
  function submit() {
    if (ask === 'none') { commitPatch({ goalAsk: 'none' }, '일단 목표 없이 시작하기', step.reply({ goalAsk: 'none' })); return; }
    if (goal === null) return;
    const patch: Partial<Answers> = { goalAsk: 'set', goal, knowsBill: bill !== null ? 'yes' : 'no', ...(bill !== null ? { bill } : {}) };
    commitPatch(patch, `${won(goal)} 이하`, step.reply(patch as Answers));
  }
  return <div className="rm-form rm-form--multi">
    <Chips title="이번 달 전기요금 목표" value={ask} options={[{ value: 'set' as const, label: '목표 금액 정하기' }, { value: 'none' as const, label: '일단 목표 없이 시작하기' }]} onPick={v => { setAsk(v); setConfirming(false); }}/>
    {ask === 'set' && <>
      <label className="rm-input rm-input--money"><span className="rm-input__label">지난달 전기요금 (아시면 적어 주세요, 선택)</span>
        <input type="text" inputMode="numeric" autoComplete="off" placeholder="예: 52000" value={fmt(billText)} maxLength={11} onChange={e => { setBillText(digits(e.target.value)); setConfirming(false); }}/><em aria-hidden="true">원</em></label>
      {billBad && <p className="rm-error" role="alert">1원 이상 1,000만 원 이하의 숫자로 적어 주세요.</p>}
      <label className="rm-input rm-input--money"><span className="rm-input__label">이번 달 목표 금액</span>
        <input type="text" inputMode="numeric" autoComplete="off" autoFocus placeholder="예: 40000" value={fmt(goalText)} maxLength={11} onChange={e => { setGoalText(digits(e.target.value)); setConfirming(false); }}/><em aria-hidden="true">원</em></label>
      {goalText !== '' && goal === null && <p className="rm-error" role="alert">1원 이상 1,000만 원 이하의 숫자로 적어 주세요.</p>}
    </>}
    {confirming && high
      ? <div className="rm-confirm" role="alert"><p>지난달({won(bill!)})과 같거나 더 높은 목표예요. 이대로 정할까요?</p>
        <div className="rm-row"><button type="button" className="rm-choice" onClick={() => setConfirming(false)}>다시 정하기</button><button type="button" className="rm-choice" onClick={submit}>이대로 할게</button></div></div>
      : <button type="button" className="rm-go" disabled={!ready} onClick={() => (high ? setConfirming(true) : submit())}>보내기</button>}
  </div>;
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
      <button type="submit" className="rm-go" disabled={!t}>보내기</button>
      <button type="button" className="rm-textbtn" onClick={() => setTyping(false)}>버튼으로 고르기</button>
    </form>;
  }
  const n = step.options.length;
  return <div className="rm-choicebox">
    <div className={`rm-choices rm-choices--n${n}${step.options.some(o => o.label.length > 14) ? " rm-choices--desc" : ""}`} role="group" aria-label={step.label}>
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
    <button type="button" className="rm-go" disabled={!dong} onClick={() => dong && commit(step, dong, dong === 'unknown' ? '잘 모르겠어요' : regionLabel(dong), step.reply(dong))}>보내기</button>
  </div>;
}

// 시나리오가 바뀌어도 화면이 쓰는 단계 수가 맞는지 개발 중에 바로 알아채도록 내보낸다.
export const ROOM_STEP_COUNT = STEPS.length;
