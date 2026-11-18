// /mode: 우리 집 설정에서 사용 모드와 목표 금액을 바꾼다. 이 기기에만 저장한다.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, IconButton, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { ModePicker, parseGoal } from '../onjip/ModePicker';
import { readLocal, writeLocal } from '../onjip/store';

export function ModePage({ meta }: { meta: MetaOut }) {
  const navigate = useNavigate();
  const saved = readLocal();
  const [mode, setMode] = useState(saved.useMode ?? 'comfort');
  const [goal, setGoal] = useState(saved.savingGoalWon ? String(saved.savingGoalWon) : '');
  return <div className="v3-page setup">
    <ModePill mode={meta.mode}/>
    <header className="setup__head"><IconButton icon="back" label={ko.common.back} onClick={() => navigate('/settings')}/></header>
    <main id="main" tabIndex={-1} className="setup__main">
      <div className="page-title"><h1 className="oj-title">{oj.mode.title}</h1><p className="oj-lead">{oj.mode.lead}</p></div>
      <ModePicker mode={mode} goal={goal} onMode={setMode} onGoal={setGoal}/>
      <div className="setup__spacer"/>
      <Button onClick={() => { writeLocal({ useMode: mode, savingGoalWon: mode === 'saving' ? parseGoal(goal) : null }); navigate('/settings'); }}>{oj.interests.save}</Button>
    </main>
  </div>;
}
