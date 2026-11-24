// /mode: 사용 모드(비용 절감 / 쾌적함 우선)를 바꾼다. 비용 절감 모드를 고르면 이번 달 목표 금액(필수)과 지난달 요금(선택)을 정하거나 바꿀 수 있고,
// 쾌적함 우선 모드에서는 목표 영역이 나타나지 않는다. 모드를 바꿔도 정해 둔 목표 금액은 지우지 않고 보존한다. 이 기기에만 저장한다.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, IconButton, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { ModeGoalForm, modeOf, parseGoal, saveMode } from '../onjip/Goal';
import { readLocal, type UseMode } from '../onjip/store';

export function ModePage({ meta }: { meta: MetaOut }) {
  const t = oj.mode;
  const navigate = useNavigate();
  const saved = readLocal();
  const [mode, setMode] = useState<UseMode>(saved.useMode === null ? 'saving' : modeOf(saved));
  const [goal, setGoal] = useState(saved.savingGoalWon ? String(saved.savingGoalWon) : '');
  const [bill, setBill] = useState(saved.lastMonthBillWon ? String(saved.lastMonthBillWon) : '');
  const value = parseGoal(goal);
  const ready = mode === 'comfort' || value !== null;
  return <div className="v3-page setup">
    <ModePill mode={meta.mode}/>
    <header className="setup__head"><IconButton icon="back" label={ko.common.back} onClick={() => navigate(-1)}/></header>
    <main id="main" tabIndex={-1} className="setup__main">
      <div className="page-title"><h1 className="oj-title">{t.title}</h1><p className="oj-lead">{t.lead}</p></div>
      <ModeGoalForm mode={mode} goal={goal} bill={bill} onMode={setMode} onGoal={setGoal} onBill={setBill}/>
      <div className="setup__spacer"/>
      <Button disabled={!ready} onClick={() => { if (ready) { saveMode(mode, mode === 'saving' ? value : null, mode === 'saving' ? parseGoal(bill) : null); navigate(-1); } }}>{oj.goal.save}</Button>
    </main>
  </div>;
}
