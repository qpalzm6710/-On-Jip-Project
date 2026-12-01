// /mode: 사용 모드(비용 절감 / 쾌적)를 바꾼다. 비용 절감 모드를 고르면 이번 달 목표 금액(필수)을 정하고 지난달 요금(선택)을 적을 수 있다.
// 쾌적 모드에서는 금액 입력이 나타나지 않는다. 모드를 바꿔도 정해 둔 목표 금액은 지우지 않고 보존한다. 목표와 지난달 요금은 서버 가구에도 저장한다(D-053).
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { IconButton, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { modeOf, saveMode } from '../onjip/Goal';
import { ModeSetup, type ModeResult } from '../onjip/ModeSetup';
import { readLocal, writeLocal } from '../onjip/store';

export function ModePage({ meta }: { meta: MetaOut }) {
  const t = oj.mode;
  const navigate = useNavigate();
  const saved = readLocal();
  function save({ mode, goal, bill, kind }: ModeResult) {
    saveMode(mode, goal, bill);
    if (mode === 'saving') {
      writeLocal({ goalKind: kind });
      // 목표와 지난달 요금은 서버 가구에도 저장한다. 요금을 모르면 null(0원이 아님). 실패해도 이 기기의 값은 남는다.
      void api('/api/v1/households/current', 'PATCH', { monthly_budget_won: goal, last_bill_won: bill }).catch(() => undefined);
    }
    navigate(-1);
  }
  return <div className="v3-page setup">
    <ModePill mode={meta.mode}/>
    <header className="setup__head"><IconButton icon="back" label={ko.common.back} onClick={() => navigate(-1)}/></header>
    <main id="main" tabIndex={-1} className="setup__main">
      <div className="page-title"><h1 className="oj-title">{t.title}</h1><p className="oj-lead">{t.lead}</p></div>
      <ModeSetup initialMode={saved.useMode === null ? 'saving' : modeOf(saved)} submitLabel={oj.goal.save} onSubmit={save}/>
    </main>
  </div>;
}
