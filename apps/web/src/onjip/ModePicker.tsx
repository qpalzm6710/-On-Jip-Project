// 사용 모드 고르기: 편안하게 쓰기(기본) / 비용 절감 모드. 비용 절감 모드를 고르면 한 달 목표 금액을 정할 수 있다(선택).
// 모드와 목표 금액은 이 기기에만 저장한다(서버에 필드가 없다). 건강을 위한 냉방·폭염 안내는 어떤 모드에서도 그대로다.
import { useId } from 'react';
import { Icon } from '../components/basics';
import { oj } from './copy';
import type { UseMode } from './store';

export const GOAL_MAX = 10_000_000;
/** 입력 칸 문자열 → 목표 금액. 비었거나 올바르지 않으면 null */
export function parseGoal(raw: string): number | null {
  const n = Number(raw.replace(/[^0-9]/g, ''));
  return Number.isFinite(n) && n > 0 && n <= GOAL_MAX ? Math.round(n) : null;
}

export function ModePicker({ mode, goal, onMode, onGoal }: { mode: UseMode; goal: string; onMode: (m: UseMode) => void; onGoal: (v: string) => void }) {
  const t = oj.mode;
  const id = useId();
  const options: { value: UseMode; title: string; desc: string; icon: 'smile' | 'zap' }[] = [
    { value: 'comfort', title: t.comfort.title, desc: t.comfort.desc, icon: 'smile' },
    { value: 'saving', title: t.saving.title, desc: t.saving.desc, icon: 'zap' },
  ];
  return <div className="stack-lg">
    <fieldset className="picks">
      <legend className="sr-only">{t.legend}</legend>
      {options.map(o => <label key={o.value} className={`pick${mode === o.value ? ' is-on' : ''}`}>
        <input type="radio" name="use-mode" checked={mode === o.value} onChange={() => onMode(o.value)}/>
        <span className="pick__icon"><Icon name={o.icon} size={22}/></span>
        <span className="pick__text"><b>{o.title}</b><span>{o.desc}</span></span>
        <span className="pick__check" aria-hidden="true">{mode === o.value && <Icon name="check" size={16}/>}</span>
      </label>)}
    </fieldset>
    {mode === 'saving' && <div className="oj-goal-field">
      <label htmlFor={id} className="oj-goal-field__label">{t.goalLabel}</label>
      <div className="oj-goal-field__row">
        <input id={id} type="text" inputMode="numeric" autoComplete="off" placeholder={t.goalPlaceholder} value={goal}
          aria-describedby={`${id}-hint`} onChange={e => onGoal(e.target.value.replace(/[^0-9,]/g, ''))}/>
        <span aria-hidden="true">{t.won}</span>
      </div>
      <p id={`${id}-hint`} className="oj-foot">{t.goalHint}</p>
    </div>}
    <p className="oj-foot">{t.safetyNote}</p>
  </div>;
}
