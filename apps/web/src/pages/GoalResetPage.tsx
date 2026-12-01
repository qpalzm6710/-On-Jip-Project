// /goal-reset: 새 달이 시작되면 지난 목표와 실제 요금을 견줘 보여 주고, 이번 달 목표를 사용자가 직접 고르게 한다(자동으로 이어 붙이지 않는다).
//  선택지: 지난 목표 그대로 유지하기(기본·추천) / 조금 더 절약해 보기(실제 요금이 목표보다 낮을 때만) · 현실적으로 조정하기(실제 요금이 목표보다 높을 때만) / 직접 금액 수정하기.
//  실제 사용 금액은 사용자가 입력한 값만 쓴다. 입력하지 않으면 비교·절감액·절감률을 만들지 않고 지난 목표만 참고로 보여 준다.
//  확정하면 이번 달 목표만 새로 저장하고 이전 달 기록은 보존한다. 이미 이번 달 목표를 정한 사용자는 이 화면으로 보내지 않는다(App의 MonthlyGoalGate).
import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Button, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { oj } from '../onjip/copy';
import { parseGoal, won } from '../onjip/Goal';
import { compareResult, confirmMonthGoal, monthNumber, realisticSuggestion, saveActual, saveSuggestion, skipMonthlyReset, thisMonthKey } from '../onjip/monthly';
import { readLocal, type GoalSource } from '../onjip/store';

type Choice = 'keep' | 'suggest' | 'custom';
const digits = (v: string) => v.replace(/[^0-9]/g, '');
const fmt = (v: string) => (v ? Number(digits(v)).toLocaleString('ko-KR') : '');

export function GoalResetPage({ meta }: { meta: MetaOut }) {
  const t = oj.monthly;
  const id = useId();
  const navigate = useNavigate();
  const l = readLocal();
  const prevKey = l.goalMonth, prevGoal = l.savingGoalWon;
  const hasPrev = prevKey !== null && prevGoal !== null && prevKey < thisMonthKey();
  const pm = prevKey ? monthNumber(prevKey) : 0, cm = monthNumber(thisMonthKey());
  const [actualRaw, setActualRaw] = useState(prevKey && l.goalHistory[prevKey]?.actualWon ? String(l.goalHistory[prevKey]!.actualWon) : '');
  const actual = parseGoal(actualRaw);
  const cmp = hasPrev && prevGoal !== null ? compareResult(prevGoal, actual) : { outcome: 'none' as const, diffWon: 0 };
  const suggested = cmp.outcome === 'lower' && actual !== null && prevGoal !== null ? saveSuggestion(prevGoal, actual)
    : cmp.outcome === 'higher' && actual !== null ? realisticSuggestion(actual) : null;
  const [choice, setChoice] = useState<Choice>(hasPrev ? 'keep' : 'custom');
  const [edited, setEdited] = useState<string | null>(null); // 추천 금액을 사용자가 고친 값
  const [custom, setCustom] = useState('');
  const suggestValue = edited !== null ? edited : suggested !== null ? String(suggested) : '';
  const amount = choice === 'keep' ? prevGoal : choice === 'suggest' ? parseGoal(suggestValue) : parseGoal(custom);
  const source: GoalSource = choice === 'keep' ? 'keep' : choice === 'suggest' ? (cmp.outcome === 'higher' ? 'adjust' : 'save') : 'custom';

  function confirm() {
    if (amount === null) return;
    if (hasPrev && prevKey && prevGoal !== null) saveActual(prevKey, prevGoal, actual); // 지난 달 기록 보존(실제 요금은 입력했을 때만)
    confirmMonthGoal(amount, source);
    void api('/api/v1/households/current', 'PATCH', { monthly_budget_won: amount }).catch(() => undefined); // 서버 가구에도 저장(실패해도 이 기기 값은 남는다)
    navigate('/home', { replace: true });
  }
  const head = !hasPrev ? t.noPrev : cmp.outcome === 'lower' ? t.lower(pm, cm) : cmp.outcome === 'similar' ? t.similar(pm, cm) : cmp.outcome === 'higher' ? t.higher(pm) : t.none;

  const card = (value: Choice, title: string, amountText: string | null, desc: string, badge?: string, editor?: React.ReactNode) => <label className={`mr-opt${choice === value ? ' is-on' : ''}${badge ? ' is-rec' : ''}`}>
    <input type="radio" name={`${id}-c`} checked={choice === value} onChange={() => setChoice(value)}/>
    {badge && <span className="ms-badge">{badge}</span>}
    <b>{title}</b>
    {amountText && <span className="mr-opt__amt">{amountText}</span>}
    <small>{desc}</small>
    {choice === value && editor}
  </label>;

  return <div className="v3-page setup">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="setup__main mr">
      <div className="page-title"><h1 className="oj-title">{t.title(cm)}</h1><p className="oj-lead">{head}</p></div>

      {hasPrev && prevGoal !== null && <section className="mr-result" aria-labelledby={`${id}-r`}>
        <h2 id={`${id}-r`}>{t.resultTitle(pm)}</h2>
        <dl>
          <div><dt>{t.prevGoal}</dt><dd>{won(prevGoal)}</dd></div>
          {actual !== null && <div><dt>{t.actual}<span className="gl-tag gl-tag--input">{oj.goal.tagInput}</span></dt><dd className={cmp.outcome === 'lower' ? 'is-good' : undefined}>{won(actual)}</dd></div>}
        </dl>
        {cmp.outcome === 'lower' && <p className="mr-result__line is-good"><span>{t.lowerLine}</span><b>{won(cmp.diffWon)}</b></p>}
        {cmp.outcome === 'similar' && <p className="mr-result__line"><span>{t.similarLine}</span></p>}
        {cmp.outcome === 'higher' && <p className="mr-result__line"><span>{t.higherLine}</span><b>{won(cmp.diffWon)}</b></p>}
        <div className="ms-field">
          <label htmlFor={`${id}-a`}>{t.actualAsk(pm)}</label>
          <div className="ms-input"><input id={`${id}-a`} type="text" inputMode="numeric" autoComplete="off" placeholder="예: 43000" value={fmt(actualRaw)} onChange={e => { setActualRaw(digits(e.target.value)); setEdited(null); }}/><span aria-hidden="true">{oj.goal.won}</span></div>
          <p className="ms-hint">{actual === null ? t.actualNone : t.actualNote}</p>
        </div>
      </section>}

      <fieldset className="mr-opts">
        <legend>{t.question}</legend>
        {hasPrev && prevGoal !== null && card('keep', t.keep, won(prevGoal), t.keepDesc, t.recommended)}
        {suggested !== null && card('suggest', cmp.outcome === 'higher' ? t.adjust : t.save, suggestValue ? won(Number(suggestValue)) : null, cmp.outcome === 'higher' ? t.adjustDesc : t.saveDesc, undefined,
          <div className="ms-input mr-edit"><input aria-label={t.editLabel} type="text" inputMode="numeric" autoComplete="off" value={fmt(suggestValue)} onChange={e => setEdited(digits(e.target.value))}/><span aria-hidden="true">{oj.goal.won}</span></div>)}
        {card('custom', t.custom, null, t.customDesc, undefined,
          <div className="ms-input mr-edit"><input aria-label={t.customLabel} type="text" inputMode="numeric" autoComplete="off" placeholder={oj.goal.inputPlaceholder} value={fmt(custom)} onChange={e => setCustom(digits(e.target.value))}/><span aria-hidden="true">{oj.goal.won}</span></div>)}
      </fieldset>
      <p className="ms-hint">{t.seasonNote}</p>
      <Button disabled={amount === null} onClick={confirm}>{t.confirm}</Button>
      {hasPrev && <button type="button" className="mr-later" onClick={() => { skipMonthlyReset(); navigate('/home', { replace: true }); }}>{t.later}</button>}
    </main>
  </div>;
}
