// 이번 달 전기요금 목표: 입력·표시 조각. 온집의 기준값이며 이 기기에만 저장한다(서버에 필드가 없다).
// 첫 화면에는 목표 카드(목표 금액 + 목표 관리 막대)와 오늘의 냉방 상태만 둔다. 문장 대신 숫자·아이콘·막대로 보여 준다.
// 입력하지 않은 값은 지어내지 않는다. 예상 전기요금은 서버가 집계해 주기 전까지 '집계 전'으로 비워 둔다.
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Icon } from '../components/basics';
import type { HomeResponse } from '../contracts';
import { headline } from '../home-model';
import { oj } from './copy';
import { heatAlert } from './heat';
import { Mascot } from './Mascot';
import { moodOf, type Mood } from './mood';
import { readLocal, writeLocal, type OnjipLocal, type UseMode } from './store';
import { useTheme } from './theme';
import { WeatherIcon, type WeatherKind } from './WeatherIcon';

export const GOAL_MAX = 10_000_000;
export const GOAL_CHIPS = [30_000, 50_000, 70_000, 100_000];
export const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
export const thisMonth = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
/** 입력 칸 문자열 → 금액. 비었거나 올바르지 않으면 null */
export function parseGoal(raw: string): number | null {
  const n = Number(raw.replace(/[^0-9]/g, ''));
  return Number.isFinite(n) && n > 0 && n <= GOAL_MAX ? Math.round(n) : null;
}
export const modeOf = (l: OnjipLocal): UseMode => l.useMode ?? 'comfort'; // 모드를 아직 안 골랐으면 목표 없이 쾌적함 중심으로 본다
/** 모드 저장. 비용 절감 모드는 목표 금액(필수)과 지난달 요금(선택)을 함께 저장한다. 쾌적함 우선 모드로 바꿔도 이미 정한 목표와 지난달 요금은 지우지 않고 그대로 보존한다. */
export function saveMode(mode: UseMode, goal: number | null, bill: number | null): OnjipLocal {
  if (mode === 'saving' && goal !== null) return saveGoal(goal, bill);
  return writeLocal({ useMode: 'comfort' });
}
/** 목표 저장(비용 절감 모드로 전환 포함). */
export function saveGoal(goal: number, bill: number | null): OnjipLocal {
  return writeLocal({ savingGoalWon: goal, goalMonth: thisMonth(), lastMonthBillWon: bill, useMode: 'saving' });
}

export type TagKind = 'input' | 'estimate' | 'pending' | 'server';
export function DataTag({ kind }: { kind: TagKind }) {
  const t = oj.goal;
  return <span className={`gl-tag gl-tag--${kind}`}>{kind === 'input' ? t.tagInput : kind === 'estimate' ? t.tagEstimate : kind === 'server' ? t.tagServer : t.tagPending}</span>;
}

/** 목표 금액 입력(큰 입력 칸 + 자주 고르는 금액 + 선택 입력인 지난달 요금). 값은 부모가 들고 있다. */
export function GoalPicker({ goal, bill, onGoal, onBill }: { goal: string; bill: string; onGoal: (v: string) => void; onBill: (v: string) => void }) {
  const t = oj.goal;
  const id = useId();
  const cur = parseGoal(goal);
  const digits = (v: string) => v.replace(/[^0-9]/g, '');
  return <div className="gl-picker">
    <div className="gl-field">
      <label htmlFor={`${id}-goal`} className="gl-field__label">{t.inputLabel}</label>
      <div className="gl-field__row gl-field__row--big">
        <input id={`${id}-goal`} type="text" inputMode="numeric" autoComplete="off" placeholder={t.inputPlaceholder} value={goal ? Number(digits(goal)).toLocaleString('ko-KR') : ''}
          aria-describedby={`${id}-hint`} onChange={e => onGoal(digits(e.target.value))}/>
        <span aria-hidden="true">{t.won}</span>
      </div>
    </div>
    <div className="gl-chips" role="group" aria-label={t.chipsLabel}>
      {GOAL_CHIPS.map(c => <button key={c} type="button" className={`gl-chip${cur === c ? ' is-on' : ''}`} aria-pressed={cur === c} onClick={() => onGoal(String(c))}>{won(c)}</button>)}
    </div>
    <p id={`${id}-hint`} className="gl-hint">{t.hint}</p>
    <details className="gl-more">
      <summary>{t.billSummary}</summary>
      <div className="gl-field">
        <label htmlFor={`${id}-bill`} className="gl-field__label">{t.billLabel}</label>
        <div className="gl-field__row">
          <input id={`${id}-bill`} type="text" inputMode="numeric" autoComplete="off" placeholder="예: 62000" value={bill ? Number(digits(bill)).toLocaleString('ko-KR') : ''} onChange={e => onBill(digits(e.target.value))}/>
          <span aria-hidden="true">{t.won}</span>
        </div>
      </div>
    </details>
  </div>;
}

/** 사용 모드 카드 두 장 + (비용 절감 모드일 때만) 목표 설정 영역. 쾌적함 우선 모드에서는 목표 입력 영역이 아예 나타나지 않는다. */
export function ModeGoalForm({ mode, goal, bill, onMode, onGoal, onBill }: { mode: UseMode; goal: string; bill: string; onMode: (m: UseMode) => void; onGoal: (v: string) => void; onBill: (v: string) => void }) {
  const t = oj.mode;
  const options: { value: UseMode; title: string; desc: string; icon: 'zap' | 'smile' }[] = [
    { value: 'saving', title: t.saving.title, desc: t.saving.desc, icon: 'zap' },
    { value: 'comfort', title: t.comfort.title, desc: t.comfort.desc, icon: 'smile' },
  ];
  return <div className="gl-modeform">
    <fieldset className="picks">
      <legend className="sr-only">{t.legend}</legend>
      {options.map(o => <label key={o.value} className={`pick${mode === o.value ? ' is-on' : ''}`}>
        <input type="radio" name="use-mode" checked={mode === o.value} onChange={() => onMode(o.value)}/>
        <span className="pick__icon"><Icon name={o.icon} size={22}/></span>
        <span className="pick__text"><b>{o.title}</b><span>{o.desc}</span></span>
        <span className="pick__check" aria-hidden="true">{mode === o.value && <Icon name="check" size={16}/>}</span>
      </label>)}
    </fieldset>
    {mode === 'saving' ? <GoalPicker goal={goal} bill={bill} onGoal={onGoal} onBill={onBill}/> : <p className="gl-hint">{t.comfortNote}</p>}
  </div>;
}

function useGoalForm() {
  const saved = readLocal();
  const [goal, setGoal] = useState(saved.savingGoalWon ? String(saved.savingGoalWon) : '');
  const [bill, setBill] = useState(saved.lastMonthBillWon ? String(saved.lastMonthBillWon) : '');
  return { goal, bill, setGoal, setBill, goalValue: parseGoal(goal), billValue: parseGoal(bill) };
}

function GoalArt() {
  const theme = useTheme();
  return <span className="gl-hero__art" aria-hidden="true">{theme === 'dash' ? <WeatherIcon kind="part" size={84}/> : <Mascot mood="cool" size={84} decorative/>}</span>;
}

/** 홈의 목표 설정 카드(목표가 아직 없을 때). 첫 화면에서 목표가 가장 눈에 띈다. */
export function GoalSetup({ onSaved }: { onSaved: (l: OnjipLocal) => void }) {
  const t = oj.goal;
  const f = useGoalForm();
  return <section className="gl-hero gl-hero--setup" aria-labelledby="gl-setup-title">
    <GoalArt/>
    <h2 id="gl-setup-title" className="gl-hero__title">{t.title}</h2>
    <p className="gl-hero__lead">{t.lead}</p>
    <GoalPicker goal={f.goal} bill={f.bill} onGoal={f.setGoal} onBill={f.setBill}/>
    <Button disabled={f.goalValue === null} onClick={() => f.goalValue !== null && onSaved(saveGoal(f.goalValue, f.billValue))}>{t.start}</Button>
  </section>;
}

/** 목표 카드: 큰 목표 금액 + 목표 관리(막대). spent가 있을 때만 예상 요금과 진행률을 그린다(지금은 서버가 주지 않아 '집계 전'). */
export function GoalCard({ goal, month, bill, spent = null, onKeep }: { goal: number; month: string | null; bill: number | null; spent?: number | null; onKeep: (l: OnjipLocal) => void }) {
  const t = oj.goal, m = t.meter;
  const stale = month !== thisMonth();
  const pct = spent !== null ? Math.min(100, Math.round((spent / goal) * 100)) : null;
  const diff = bill ? bill - goal : null; // 입력한 두 값의 차이만 계산한다
  return <section className="gl-hero" aria-labelledby="gl-hero-title">
    <GoalArt/>
    <p id="gl-hero-title" className="gl-hero__eyebrow">{t.monthTitle(new Date().getMonth() + 1)}</p>
    <p className="gl-hero__goal">{won(goal)}</p>
    <div className="gl-meter">
      <div className="gl-meter__head"><b>{m.title}</b>{spent === null ? <DataTag kind="pending"/> : <DataTag kind="estimate"/>}</div>
      <div className="gl-meter__bar" role="img" aria-label={pct !== null ? m.vsGoal(pct) : m.pending}><span style={{ width: `${pct ?? 0}%` }}/></div>
      <div className="gl-meter__nums">
        <span>{spent !== null ? <><b>{won(spent)}</b> {m.expected}</> : <>{m.expected} <b className="gl-muted">{m.pending}</b></>}</span>
        <span>{pct !== null ? m.vsGoal(pct) : m.goalOf(won(goal))}</span>
      </div>
      {diff !== null && <p className="gl-meter__note">{diff === 0 ? m.same : diff > 0 ? m.lower(won(diff)) : m.higher(won(-diff))}</p>}
      {stale
        ? <div className="gl-meter__row"><span>{t.newMonth}</span><button type="button" className="gl-link" onClick={() => onKeep(writeLocal({ goalMonth: thisMonth() }))}>{t.keep(won(goal))}</button></div>
        : <div className="gl-meter__row"><span>{m.changeRow}</span><Link to="/mode" className="gl-link">{m.changeLink}<Icon name="arrow" size={14}/></Link></div>}
    </div>
  </section>;
}

const KIND: Record<Mood, WeatherKind> = { cool: 'cloud', warm: 'part', warning: 'sun', breeze: 'wind', night: 'moon', wait: 'cloud' };

/** 오늘의 냉방 상태: 상태 그림 + 한 줄 제목 + 짧은 행동 칩. 서버 권고(action_code)를 그대로 풀어 주고 새 기준 숫자는 만들지 않는다. */
export function CoolingToday({ home, mode = 'saving' }: { home: HomeResponse; mode?: UseMode }) {
  const t = mode === 'comfort' ? oj.goal.comfortToday : oj.goal.today;
  const theme = useTheme();
  const code = home.recommendation.action_code ?? 'KEEP_SETTING';
  const tips = t.byAction[code] ?? t.byAction.KEEP_SETTING!;
  const mood = moodOf(home);
  return <section className="gl-today" aria-labelledby="gl-today-title">
    <span className="gl-today__art" aria-hidden="true">{theme === 'dash' ? <WeatherIcon kind={KIND[mood]} size={68}/> : <Mascot mood={mood} size={68} decorative/>}</span>
    <div className="gl-today__body">
      <p id="gl-today-title" className="gl-today__cap">{t.title}</p>
      <p className="gl-today__now">{headline(home).title}</p>
      <ul className="gl-chipsrow">{tips.map(x => <li key={x}><Icon name="check" size={14}/>{x}</li>)}</ul>
    </div>
    {heatAlert(home) && <p className="gl-health" role="note"><Icon name="flame" size={18}/>{oj.goal.healthFirst}</p>}
  </section>;
}

/** 홈 맨 위 모드 전환. 비용 절감을 누르면 목표 영역이 나타나고(목표가 없으면 바로 정하게), 쾌적함 우선을 누르면 사라진다. 바꿔도 정해 둔 목표는 지우지 않는다. */
export function ModeToggle({ mode, onChange }: { mode: UseMode; onChange: (m: UseMode) => void }) {
  const t = oj.mode.toggle;
  const items: { value: UseMode; label: string; icon: 'zap' | 'smile' }[] = [{ value: 'saving', label: t.saving, icon: 'zap' }, { value: 'comfort', label: t.comfort, icon: 'smile' }];
  return <div className="gl-toggle" role="group" aria-label={t.label}>
    {items.map(i => <button key={i.value} type="button" className={`gl-toggle__btn${mode === i.value ? ' is-on' : ''}`} aria-pressed={mode === i.value} onClick={() => mode !== i.value && onChange(i.value)}><Icon name={i.icon} size={16}/>{i.label}</button>)}
  </div>;
}

/** 홈 맨 위 묶음. 비용 절감 모드: 목표 카드(없으면 목표 설정) → 오늘의 냉방 상태. 쾌적함 우선 모드: 목표 영역 없이 오늘의 실내 쾌적함만. */
export function GoalSection({ home }: { home: HomeResponse }) {
  const [local, setLocal] = useState(readLocal);
  const goal = local.savingGoalWon;
  const mode = modeOf(local);
  return <div className="gl-section">
    <ModeToggle mode={mode} onChange={m => setLocal(writeLocal({ useMode: m }))}/>
    {mode === 'saving' && (goal === null ? <GoalSetup onSaved={setLocal}/> : <GoalCard goal={goal} month={local.goalMonth} bill={local.lastMonthBillWon} onKeep={setLocal}/>)}
    <CoolingToday home={home} mode={mode}/>
  </div>;
}
