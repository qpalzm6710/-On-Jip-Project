// 모드 선택 + 이번 달 목표 설정(가입 흐름의 '모드' 단계와 /mode 화면이 함께 쓴다).
//  ① 두 모드를 카드로: 비용 절감(목표 금액 필수) / 쾌적(금액 입력 없음).
//  ② 비용 절감: '지난달 전기요금을 알고 있나요?' → 알면 지난달 요금 입력(선택 정보), 모르면 입력칸 없이 안내 → 이번 달 목표 금액(필수) → 목표 방식(지난달보다 아끼기 / 정해둔 금액 넘지 않기).
//  ③ 지난달 요금을 적었는데 목표가 그보다 높으면 막지 않고 확인을 받는다(다시 설정하기 / 이대로 설정하기).
// 지난달 요금과 목표 금액은 서로 다른 값이다. 요금을 모르면 null로 둔다(0원으로 저장하지 않는다). 모르는 사용자에게 지난달 대비 절감액·절감률을 만들어 보이지 않는다.
// 입력한 금액은 내가 정한 값이다. 예상 요금이 있더라도 모델 기반 참고값이고 실제 청구 요금이 아니다.
import { useEffect, useId, useRef, useState } from 'react';
import { Button, Icon } from '../components/basics';
import { oj } from './copy';
import { clearDraft, DRAFT_RESTORED, readDraft, saveDraft } from './draft';
import { parseGoal, won } from './Goal';
import { readLocal, type GoalKind, type UseMode } from './store';

export type ModeResult = { mode: UseMode; goal: number | null; bill: number | null; kind: GoalKind | null };
const digits = (v: string) => v.replace(/[^0-9]/g, '');
const fmt = (v: string) => (v ? Number(digits(v)).toLocaleString('ko-KR') : '');

/** 지난달 요금보다 목표가 높은가(확인이 필요한가). '아끼기'는 같은 금액도 아끼는 것이 아니므로 확인한다. */
export function needsConfirm(bill: number | null, goal: number | null, kind: GoalKind): boolean {
  if (bill === null || goal === null) return false;
  return kind === 'save' ? goal >= bill : goal > bill;
}

export function ModeSetup({ initialMode, submitLabel, onSubmit }: { initialMode: UseMode; submitLabel: string; onSubmit: (r: ModeResult) => void }) {
  const t = oj.mode, m = oj.modeSetup;
  const saved = readLocal();
  const id = useId();
  type Draft = { mode: UseMode; knows: boolean; bill: string; goal: string; kind: GoalKind };
  const restored = useRef<Draft | null | undefined>(undefined); // 로그인이 만료돼 나갔다 온 경우 작성하던 값
  if (restored.current === undefined) restored.current = readDraft<Draft>('mode');
  const r = restored.current;
  const [mode, setMode] = useState<UseMode>(r?.mode ?? initialMode);
  const [knows, setKnows] = useState(r?.knows ?? saved.lastMonthBillWon !== null);
  const [bill, setBill] = useState(r?.bill ?? (saved.lastMonthBillWon ? String(saved.lastMonthBillWon) : ''));
  const [goal, setGoal] = useState(r?.goal ?? (saved.savingGoalWon ? String(saved.savingGoalWon) : ''));
  const [kind, setKind] = useState<GoalKind>(r?.kind ?? saved.goalKind ?? (saved.lastMonthBillWon !== null ? 'save' : 'limit'));
  const [confirming, setConfirming] = useState(false);
  const initialJson = useRef(JSON.stringify({ mode, knows, bill, goal, kind }));
  const [restoredNote, setRestoredNote] = useState(!!r);
  useEffect(() => { const cur = { mode, knows, bill, goal, kind }; if (!r && JSON.stringify(cur) === initialJson.current) return; saveDraft('mode', cur); }, [mode, knows, bill, goal, kind, r]);
  useEffect(() => { if (!restoredNote) return; const id = window.setTimeout(() => setRestoredNote(false), 6000); return () => window.clearTimeout(id); }, [restoredNote]);
  const goalValue = parseGoal(goal), billValue = knows ? parseGoal(bill) : null;
  const effKind: GoalKind = knows && billValue !== null ? kind : 'limit'; // 지난달 요금이 없으면 '정해둔 금액 넘지 않기'뿐이다
  const ready = mode === 'comfort' || (goalValue !== null && (!knows || billValue !== null));

  function submit(force = false) {
    if (!ready) return;
    if (mode === 'comfort') { clearDraft('mode'); return onSubmit({ mode, goal: null, bill: null, kind: null }); }
    if (!force && needsConfirm(billValue, goalValue, effKind)) return setConfirming(true);
    clearDraft('mode');
    onSubmit({ mode, goal: goalValue, bill: billValue, kind: effKind });
  }
  const options: { value: UseMode; card: typeof m.saving; badge?: string }[] = [{ value: 'saving', card: m.saving }, { value: 'comfort', card: m.comfort }];

  return <div className="ms">
    {restoredNote && <p role="status" className="type-caption oj-draft-note">{DRAFT_RESTORED}</p>}
    <fieldset className="ms-cards">
      <legend className="sr-only">{t.legend}</legend>
      {options.map(o => <label key={o.value} className={`ms-card${mode === o.value ? ' is-on' : ''}`}>
        <input type="radio" name="use-mode" checked={mode === o.value} onChange={() => { setMode(o.value); setConfirming(false); }}/>
        <span className="ms-card__top"><b>{t[o.value].title}</b>{o.badge && <span className="ms-badge">{o.badge}</span>}<span className="ms-card__check" aria-hidden="true">{mode === o.value && <Icon name="check" size={16}/>}</span></span>
        <span className="ms-card__row"><span className="ms-card__icon" aria-hidden="true">{o.value === 'saving' ? '₩' : <Icon name="house" size={20}/>}</span><span className="ms-card__head">{o.card.head}</span></span>
        <span className="ms-card__desc">{o.card.desc}</span>
        <span className="ms-card__feat">{o.card.features.join(' · ')}</span>
      </label>)}
    </fieldset>

    {mode === 'comfort' && <p className="ms-note">{m.comfortNote}</p>}

    {mode === 'saving' && <div className="ms-goal">
      <fieldset className="ms-q">
        <legend>{m.knowsQ}</legend>
        <label className="ms-radio"><input type="radio" name={`${id}-knows`} checked={knows} onChange={() => { setKnows(true); setKind('save'); setConfirming(false); }}/><span>{m.knowsYes}</span></label>
        <label className="ms-radio"><input type="radio" name={`${id}-knows`} checked={!knows} onChange={() => { setKnows(false); setKind('limit'); setConfirming(false); }}/><span>{m.knowsNo}</span></label>
      </fieldset>
      {knows
        ? <div className="ms-field">
          <label htmlFor={`${id}-bill`}>{oj.goal.billLabel}</label>
          <div className="ms-input"><input id={`${id}-bill`} type="text" inputMode="numeric" autoComplete="off" placeholder="예: 45000" value={fmt(bill)} onChange={e => { setBill(digits(e.target.value)); setConfirming(false); }}/><span aria-hidden="true">{oj.goal.won}</span></div>
        </div>
        : <p className="ms-info"><Icon name="clock" size={16}/>{m.unknownNote}</p>}

      <div className="ms-field">
        <label htmlFor={`${id}-goal`}>{oj.goal.inputLabel}</label>
        <p className="ms-amount" aria-live="polite">{goalValue !== null ? won(goalValue) : '0원'}</p>
        <div className="ms-input"><input id={`${id}-goal`} type="text" inputMode="numeric" autoComplete="off" placeholder={oj.goal.inputPlaceholder} value={fmt(goal)} aria-describedby={`${id}-gh`} onChange={e => { setGoal(digits(e.target.value)); setConfirming(false); }}/><span aria-hidden="true">{oj.goal.won}</span></div>
        <p id={`${id}-gh`} className="ms-hint">{m.goalHint}</p>
      </div>

      <fieldset className="ms-q">
        <legend>{m.kindQ}</legend>
        <label className={`ms-radio${knows && billValue !== null ? '' : ' is-off'}`}><input type="radio" name={`${id}-kind`} disabled={!(knows && billValue !== null)} checked={effKind === 'save'} onChange={() => { setKind('save'); setConfirming(false); }}/><span><b>{m.kindSave}</b><small>{m.kindSaveDesc}</small></span></label>
        <label className="ms-radio"><input type="radio" name={`${id}-kind`} checked={effKind === 'limit'} onChange={() => { setKind('limit'); setConfirming(false); }}/><span><b>{m.kindLimit}</b><small>{m.kindLimitDesc}</small></span></label>
        {!(knows && billValue !== null) && <p className="ms-hint">{m.kindNeedBill}</p>}
      </fieldset>
      <p className="ms-hint">{m.estimateNote}</p>
    </div>}

    {confirming && billValue !== null && goalValue !== null
      ? <section className="ms-confirm" role="alertdialog" aria-labelledby={`${id}-ct`} aria-describedby={`${id}-cd`}>
        <h2 id={`${id}-ct`}><Icon name="clock" size={18}/>{m.confirmTitle}</h2>
        <p id={`${id}-cd`}>{goalValue === billValue ? m.confirmSame : m.confirmHigher}</p>
        <dl><div><dt>{m.lastBill}</dt><dd>{won(billValue)}</dd></div><div><dt>{m.thisGoal}</dt><dd>{won(goalValue)}</dd></div></dl>
        <p className="ms-confirm__limit">{m.confirmLimit(won(goalValue))}</p>
        <p className="ms-confirm__q">{m.confirmAsk}</p>
        <div className="ms-confirm__btns">
          <Button variant="secondary" onClick={() => setConfirming(false)}>{m.redo}</Button>
          <Button onClick={() => submit(true)}>{m.keep}</Button>
        </div>
      </section>
      : <Button disabled={!ready} onClick={() => submit()}>{submitLabel}</Button>}
  </div>;
}
