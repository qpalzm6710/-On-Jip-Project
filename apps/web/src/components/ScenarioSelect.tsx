// demo의 "시연 상황" 바꾸기. mode=demo이고 서버가 허용할 때만 렌더링·조회한다.
// v3: muted 알약 버튼(홈) 또는 설정 줄(우리 집) → 바텀시트 목록. 줄을 누르면 바로 바꾸고 시트를 닫는다.
// [QA X5] 값은 홈 응답의 demo_scenario로 처음부터 채운다(기본 환기 가능).
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { DemoScenario, DemoScenarioList, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { ListRow } from './basics';
import { Sheet } from './DifficultySheet';
import { Icon } from './Icon';

export function ScenarioSelect({ meta, current, onChanged, onError, onLoaded, variant = 'pill' }: {
  meta: MetaOut; current: DemoScenario | null; onChanged: () => Promise<void>; onError: (e: unknown) => void;
  onLoaded?: (list: DemoScenarioList) => void; variant?: 'pill' | 'row';
}) {
  const enabled = meta.mode === 'demo' && meta.demo_scenarios_enabled;
  const [list, setList] = useState<DemoScenarioList>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  function got(l: DemoScenarioList) { setList(l); onLoaded?.(l); }
  async function load() { try { got(await api<DemoScenarioList>('/api/v1/demo/scenarios')); setFailed(false); } catch (e) { setFailed(true); onError(e); } }
  useEffect(() => { if (enabled) void load(); }, [enabled]); // 서버 허용이 조회와 렌더링을 모두 막는다
  if (!enabled) return null;
  const value = current ?? list?.current ?? null;
  const selected = list?.items.find(s => s.id === value);
  async function change(scenario: DemoScenario) {
    setBusy(true);
    try { got(await api<DemoScenarioList>('/api/v1/demo/scenario', 'PUT', { scenario })); setOpen(false); await onChanged(); }
    catch (e) { setFailed(true); onError(e); }
    finally { setBusy(false); }
  }
  const valueText = failed ? ko.common.retry : !list ? ko.common.loading : selected?.label ?? ko.common.unknownDash;
  const onOpen = () => failed || !list ? void load() : setOpen(true);
  return <>
    {variant === 'pill'
      ? <button type="button" className="scenario" aria-haspopup="dialog" aria-label={`${ko.home.scenarioLabel}: ${valueText}`} disabled={busy} onClick={onOpen}>
          <span className="type-caption text-sub">{ko.home.scenarioLabel}</span>
          <span className="scenario__value type-body-medium">{valueText}</span>
          <Icon name="chevronDown" size={18}/>
        </button>
      : <ListRow label={ko.settings.scenario} value={valueText} onClick={onOpen} aria-haspopup="dialog" disabled={busy}/>}
    {open && list && <Sheet title={ko.scenario.sheetTitle} lead={ko.scenario.sheetLead} onClose={() => setOpen(false)}>
      <ul className="scenario-list">
        {list.items.map(s => <li key={s.id}><button type="button" className={`choice${s.id === value ? ' is-on' : ''}`} aria-pressed={s.id === value} disabled={busy} onClick={() => void change(s.id)}>
          <span className="choice__text"><span className="type-body-medium">{s.label}</span>{s.description && <span className="choice__hint type-caption">{s.description}</span>}</span>
          {s.id === value && <Icon name="check" size={22} className="choice__mark"/>}
        </button></li>)}
      </ul>
    </Sheet>}
  </>;
}
