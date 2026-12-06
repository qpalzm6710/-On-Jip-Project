// /setup: 우리 집 정보 입력(가입 흐름 3번째 단계: 동의 다음, 모드 선택 앞). 한 번에 질문 하나씩, 진행 상태 표시, 이전 단계로 돌아가 고칠 수 있고, 마지막에 요약을 확인하고 저장한다.
//  동네 · 주거 형태 · 준공연도(건물 찾기) · 거주 층·최상층 · 창문 방향·유형 · 냉방(에어컨 유무·유형) · 난방 · 전기요금을 따로 내는지 · 확인.
// 저장 구분(요약 화면에도 그대로 보여 준다):
//  - 서버에 저장되는 값: 동네(dong_code), 주거 형태, 냉방기 유무, 난방 방식, 전기요금 별도 여부, 거주 층(floor), 창문 방향(window_direction), 건물(building_id).
//  - 준공연도(또는 연식 구간)·최상층 여부는 서버 가구에도 저장한다(D-068). 건물을 연결하지 않은 집의 실내 열환경 추정에 쓰인다.
//  - 이 기기에만 저장되는 값(서버 필드 없음): 창문 유형·에어컨 유형. 서버로 보내지 않고 예측에도 쓰이지 않는다.
//  - 실내 추정(서버 indoor_estimate)이 쓰는 입력: 아파트 + 건물(사용승인연도·층수는 건물에서 읽는다) + 거주 층 + 창문 방향 + 바깥 기온·하늘 상태. 이 값들로 단열 성능이나 실내 온도를 단정하지 않는다.
// 냉방기기는 건너뛸 수 없다: 서버는 '있어요'가 아닌 집에 냉방을 권하지 않으므로(D-046) 안내를 가르는 값이다. 모르면 '잘 모르겠어요'를 고른다.
// 수정: 마이에서 /setup?edit=1&k=<항목>으로 들어오면 그 항목 하나만 고치고 저장 후 돌아간다.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BuildingFinder } from '../components/BuildingFinder';
import { Button, ChoiceList, IconButton, ModePill, type Choice } from '../components/basics';
import { ChipGroup } from '../components/Chip';
import { DongPicker } from '../components/DongPicker';
import type { BuildingOut, HeatingType, HouseholdIn, HouseholdOut, HousingType, MetaOut, RegionOut, WindowDirection, YesNoUnknown } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { ERAS, eraLabel, eraOf, type EraCode } from '../onjip/era';
import { clearDraft, DRAFT_RESTORED, readDraft, saveDraft } from '../onjip/draft';
import { readLocal, writeLocal, type BuiltBand, type CoolingKind, type TopFloor, type WindowType } from '../onjip/store';

export type SetupKey = 'dong' | 'housing' | 'built' | 'floor' | 'window' | 'cooling' | 'electricity' | 'summary';
const FLOW: SetupKey[] = ['dong', 'housing', 'built', 'floor', 'window', 'cooling', 'electricity', 'summary'];
const REQUIRED: SetupKey[] = ['dong', 'housing', 'cooling', 'electricity']; // 나머지는 건너뛸 수 있다
const DIRECTIONS: WindowDirection[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const YEAR_MIN = 1950;

type Form = {
  totalFloors?: string; // 건물 전체 층수. 내 층과 같으면 최상층으로 계산한다(예전 임시 저장에는 없다)
  dong: RegionOut | 'unknown' | null; housing: HousingType | null;
  year: string; yearUnknown: boolean; eraPick: EraCode | null; building: BuildingOut | null; buildingId: string | null;
  floor: string; top: TopFloor | null;
  direction: WindowDirection | null; windowType: WindowType | null;
  cooling: YesNoUnknown | null; coolingKind: CoolingKind | null; heating: HeatingType | null; electricity: YesNoUnknown | null;
};
const choicesOf = <T extends string>(opts: Record<T, string>): Choice<T>[] => (Object.entries(opts) as [T, string][]).map(([value, title]) => ({ value, title }));
const bandOf = (year: number): BuiltBand => year < 1990 ? 'before_1990' : year < 2000 ? '1990s' : year < 2010 ? '2000s' : year < 2020 ? '2010s' : '2020s';
const yearNum = (s: string) => { const n = Number(s); return Number.isInteger(n) && n >= YEAR_MIN && n <= new Date().getFullYear() ? n : null; };
const floorNum = (s: string) => { if (!s.trim()) return null; const n = Number(s); return Number.isInteger(n) && n >= 0 && n <= 80 ? n : null; };

export function SetupPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const params = useSearchParams()[0];
  const editing = params.get('edit') === '1';
  const fresh = params.get('new') === '1';
  const rawKey = params.get('k');
  const only: SetupKey | null = editing ? ((rawKey === 'detail' ? 'built' : rawKey) as SetupKey | null) ?? 'dong' : null; // 예전 링크(k=detail)는 준공연도로 연결
  const keys: SetupKey[] = only ? [only] : FLOW;
  const navigate = useNavigate();
  const draftKind = `setup:${only ?? 'flow'}${fresh ? ':new' : ''}`;
  const restored = useRef<{ form: Form; i: number } | null | undefined>(undefined); // 로그인이 만료돼 나갔다 온 경우 작성하던 값
  if (restored.current === undefined) restored.current = readDraft<{ form: Form; i: number }>(draftKind);
  const [i, setI] = useState(restored.current ? Math.min(restored.current.i, keys.length - 1) : 0);
  const key = keys[i]!;
  const local = readLocal();
  const t = oj.house;
  const [form, setForm] = useState<Form>(restored.current?.form ?? {
    dong: null, housing: null, year: local.builtYear ? String(local.builtYear) : '', yearUnknown: local.builtBand === 'unknown', eraPick: local.builtYear ? null : local.eraCode, building: null, buildingId: null,
    floor: '', top: local.topFloor, direction: null, windowType: local.windowType, cooling: null, coolingKind: local.coolingKind, heating: null, electricity: null,
  });
  const [loaded, setLoaded] = useState(!editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const initialJson = useRef(JSON.stringify(form));
  const [restoredNote, setRestoredNote] = useState(!!restored.current);
  useEffect(() => { if (!loaded) return; if (i === 0 && !restored.current && JSON.stringify(form) === initialJson.current) return; saveDraft(draftKind, { form, i }); }, [form, i, loaded, draftKind]);
  useEffect(() => { if (!restoredNote) return; const id = window.setTimeout(() => setRestoredNote(false), 6000); return () => window.clearTimeout(id); }, [restoredNote]);

  async function load() {
    try {
      const h = await api<HouseholdOut>('/api/v1/households/current');
      setForm(f => restored.current ? f : { ...f, dong: h.region ?? 'unknown', housing: h.housing_type, cooling: h.has_cooling, heating: h.heating_type, electricity: h.pays_electricity_separately ?? null,
        floor: h.floor == null ? '' : String(h.floor), direction: h.window_direction ?? null, buildingId: h.building_id ?? null });
      setLoaded(true); setError('');
    } catch (e) { setError(messageOf(e)); onError(e); }
  }
  useEffect(() => { if (editing) void load(); }, [editing]); // 수정 모드에서만 서버 값을 불러온다
  useEffect(() => { if (firstRender.current) { firstRender.current = false; return; } heading.current?.focus(); }, [i]);

  const last = i === keys.length - 1;
  const optional = !REQUIRED.includes(key) && key !== 'summary';
  const yearOk = form.yearUnknown || form.year === '' || yearNum(form.year) !== null;
  const floorOk = floorNum(form.floor) !== null || form.floor.trim() === '';
  const totalText = form.totalFloors ?? '';
  const totalN = totalText.trim() === '' ? null : Number(totalText);
  const totalOk = totalN === null || (Number.isInteger(totalN) && totalN >= 1 && totalN <= 80);
  const totalLow = floorOk && totalOk && totalN !== null && floorNum(form.floor) !== null && totalN < (floorNum(form.floor) as number);
  const floorAll = floorOk && totalOk && !totalLow;
  /** 내 층과 건물 전체 층수가 둘 다 있으면 맨 위층(최상층) 여부를 계산한다. 하나라도 비면 이전 답을 그대로 둔다 */
  const topFrom = (floor: string, total: string, prev: TopFloor | null): TopFloor | null => { const n = floorNum(floor), t = total.trim() === '' ? null : Number(total); return n !== null && t !== null && Number.isInteger(t) && t >= n ? (n === t ? 'yes' : 'no') : prev; };
  const current: unknown = key === 'dong' ? form.dong : key === 'housing' ? form.housing : key === 'cooling' ? form.cooling : key === 'electricity' ? form.electricity : key === 'built' ? yearOk : key === 'floor' ? floorAll : 'ok';
  const copy = t[key === 'summary' ? 'summary' : key];
  const label = busy ? ko.common.saving : !last ? oj.setup.next : error ? ko.common.retry : editing ? '저장' : t.saveAll;

  /** 준공연도와 연식 구간. 모르면 연도도 구간도 지어내지 않는다. */
  function builtValues(): { year: number | null; era: EraCode | null } {
    const year = form.yearUnknown ? null : yearNum(form.year);
    return { year, era: year ? eraOf(year) : form.yearUnknown ? null : form.eraPick };
  }
  /** 이 기기에도 함께 적어 두는 값(가입 화면을 다시 열 때 채우는 데 쓴다). 준공연도·최상층 여부는 서버에도 보낸다(D-068). */
  function saveLocal() {
    const { year, era } = builtValues();
    writeLocal({ builtYear: year, eraCode: era, builtBand: form.yearUnknown ? 'unknown' : year ? bandOf(year) : readLocal().builtBand, topFloor: form.top, windowType: form.windowType, coolingKind: form.cooling === 'yes' ? form.coolingKind : null });
  }
  function serverFields(): HouseholdIn {
    return {
      dong_code: form.dong && form.dong !== 'unknown' ? form.dong.dong_code : null, housing_type: form.housing ?? 'unknown', has_cooling: form.cooling ?? 'unknown', heating_type: form.heating ?? 'unknown',
      pays_electricity_separately: form.electricity ?? 'unknown', floor: floorNum(form.floor), window_direction: form.direction, building_id: form.buildingId,
      // D-068: 건물을 연결하지 않은 집은 이 값으로 실내 열환경을 추정한다. 연도를 알면 연도만, 모르면 고른 구간만 보낸다.
      built_year: builtValues().year, built_era: builtValues().year ? null : builtValues().era, is_top_floor: form.top,
    };
  }

  async function next() {
    if (!last) { setI(i + 1); return; }
    setBusy(true); setError('');
    saveLocal();
    try {
      if (editing) {
        const all = serverFields();
        const patch: Record<string, unknown> = key === 'dong' ? { dong_code: all.dong_code } : key === 'housing' ? { housing_type: all.housing_type } : key === 'cooling' ? { has_cooling: all.has_cooling }
          : key === 'electricity' ? { pays_electricity_separately: all.pays_electricity_separately }
          : key === 'floor' ? { floor: all.floor, is_top_floor: all.is_top_floor } : key === 'window' ? { window_direction: all.window_direction }
          : key === 'built' ? { building_id: all.building_id, built_year: all.built_year, built_era: all.built_era } : {};
        if (Object.keys(patch).length) await api<HouseholdOut>('/api/v1/households/current', 'PATCH', patch);
        clearDraft(draftKind);
        navigate('/settings');
      } else {
        await api<HouseholdOut>('/api/v1/households', 'POST', serverFields());
        // 주거 정보를 저장했으면 다음은 이용 모드·목표(가입 흐름 4~5단계). 설정에서 '새로 등록'(?new=1)으로 온 경우는 홈으로 간다.
        clearDraft(draftKind);
        navigate(fresh ? '/home' : '/start?step=mode', { replace: true });
      }
    } catch (e) { setError(ko.setup.saveFailed); onError(e); } // 401(로그인 만료)이면 onError가 시작 화면으로 보낸다
    finally { setBusy(false); }
  }

  const eraNow: EraCode | null = yearNum(form.year) ? eraOf(yearNum(form.year)!) : form.yearUnknown ? null : form.eraPick;
  const yearLabel = form.yearUnknown ? ko.setup.unknown : yearNum(form.year) ? `${yearNum(form.year)}년 · ${eraLabel(eraNow!)} (${eraNow})` : eraNow ? `${eraLabel(eraNow)} (${eraNow}) · 연도 미입력` : t.notEntered;
  // 서버 추정의 입력 조건(indoor_estimate.model_inputs 와 같다): 아파트 + 층 + 창 방향 + (연결한 건물 또는 준공연도·최상층 여부).
  const predictReady = form.housing === 'apartment' && floorNum(form.floor) !== null && !!form.direction
    && (!!form.buildingId || (eraNow !== null && !form.yearUnknown && (form.top === 'yes' || form.top === 'no')));
  const rows: { k: SetupKey; label: string; value: string; where: 'server' | 'device' }[] = [
    { k: 'dong', label: ko.settings.dong, value: form.dong && form.dong !== 'unknown' ? form.dong.label : ko.setup.unknown, where: 'server' },
    { k: 'housing', label: ko.settings.housing, value: form.housing ? ko.options.housing_type[form.housing] : t.notEntered, where: 'server' },
    { k: 'built', label: t.rowBuilt, value: yearLabel, where: 'server' },
    { k: 'built', label: t.rowBuilding, value: form.buildingId ? (form.building?.name ?? t.buildingLinked) : t.notLinked, where: 'server' },
    { k: 'floor', label: t.rowFloor, value: floorNum(form.floor) === null ? t.notEntered : floorNum(form.floor) === 0 ? '반지하' : `${floorNum(form.floor)}층`, where: 'server' },
    { k: 'floor', label: t.rowTop, value: form.top ? t.top[form.top] : t.notEntered, where: 'server' },
    { k: 'window', label: t.rowDirection, value: form.direction ? `${ko.sunlight.directions[form.direction]}향` : t.notEntered, where: 'server' },
    { k: 'window', label: t.rowWindowType, value: form.windowType ? t.windowTypes[form.windowType] : t.notEntered, where: 'device' },
    { k: 'cooling', label: ko.settings.cooling, value: form.cooling ? ko.options.has_cooling[form.cooling] : t.notEntered, where: 'server' },
    ...(form.cooling === 'yes' ? [{ k: 'cooling' as SetupKey, label: t.rowCoolingKind, value: form.coolingKind ? t.coolingKinds[form.coolingKind] : t.notEntered, where: 'device' as const }] : []),
    { k: 'electricity', label: ko.settings.electricity, value: form.electricity ? ko.options.pays_electricity_separately[form.electricity] : t.notEntered, where: 'server' },
  ];

  return <div className="v3-page setup">
    <ModePill mode={meta.mode}/>
    <header className="setup__head">
      <IconButton icon="back" label={ko.common.back} onClick={() => i > 0 ? setI(i - 1) : navigate(editing ? '/settings' : fresh ? '/home' : '/start')}/>
      {!editing && <p className="type-body-medium text-sub"><span aria-hidden="true">{oj.setup.progress(i + 1, keys.length)}</span><span className="sr-only">{`${keys.length}단계 중 ${i + 1}단계`}</span></p>}
    </header>
    <main id="main" tabIndex={-1} className="setup__main">
      <div className="page-title">
        {!editing && i === 0 && <p className="hs-intro"><b>{t.introTitle}</b><span>{t.introLead}</span></p>}
        {key !== 'summary' && <p className="type-caption text-sub"><span className={`tag ${optional ? 'tag--optional' : 'tag--required'}`}>{optional ? oj.setup.optional : t.required}</span></p>}
        <h1 ref={heading} tabIndex={-1} className="type-title">{copy.title}</h1>
        <p className="type-body text-sub">{copy.lead}</p>
        {restoredNote && <p role="status" className="type-caption oj-draft-note">{DRAFT_RESTORED}</p>}
      </div>
      {!loaded && !error && <p role="status" className="text-sub">{ko.common.loading}</p>}
      {!loaded && error && <Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button>}
      {loaded && <>
        {key === 'dong' && <DongPicker value={form.dong} onChange={dong => setForm({ ...form, dong })} onError={onError} disabled={busy}/>}
        {key === 'housing' && <ChoiceList name="housing" legend={copy.title} choices={choicesOf(ko.options.housing_type)} value={form.housing} onChange={v => setForm({ ...form, housing: v })} disabled={busy}/>}
        {key === 'built' && <div className="stack-lg">
          <div className="hs-field">
            <label htmlFor="hs-year" className="type-body-medium">{t.yearLabel}</label>
            <div className="ms-input"><input id="hs-year" type="number" inputMode="numeric" min={YEAR_MIN} max={new Date().getFullYear()} placeholder="예: 2015" value={form.yearUnknown ? '' : form.year} disabled={busy || form.yearUnknown}
              onChange={e => setForm({ ...form, year: e.target.value, yearUnknown: false, eraPick: null })}/><span aria-hidden="true">{t.yearUnit}</span></div>
            {!yearOk && <p role="alert" className="status-error">{t.yearInvalid(YEAR_MIN, new Date().getFullYear())}</p>}
            <label className="ms-radio"><input type="checkbox" checked={form.yearUnknown} disabled={busy} onChange={e => setForm({ ...form, yearUnknown: e.target.checked, year: e.target.checked ? '' : form.year, eraPick: e.target.checked ? null : form.eraPick })}/><span>{ko.setup.unknown}</span></label>
          </div>
          <p className="hs-era" aria-live="polite" data-set={eraNow ? 'yes' : 'no'}>{yearNum(form.year) ? t.eraNow(yearNum(form.year)!, eraLabel(eraNow!), eraNow!) : form.yearUnknown ? t.eraUnknown : form.eraPick ? t.eraPicked(eraLabel(form.eraPick), form.eraPick) : t.eraNone}</p>
          <div className="stack compact"><p id="hs-era" className="type-body-medium">{t.eraPickLabel}</p>
            <ChipGroup labelledBy="hs-era" value={eraNow} onSelect={v => setForm({ ...form, eraPick: v, year: '', yearUnknown: false })} selectOnArrow={false} disabled={busy || !!yearNum(form.year) || form.yearUnknown} options={ERAS.map(e => ({ value: e.code, label: e.label }))}/>
            {!!yearNum(form.year) && <p className="type-caption text-sub">{t.eraPickLocked}</p>}</div>
          <details className="acc__item" open={!!form.buildingId}><summary className="type-body-medium">{t.findBuilding}</summary>
            <p className="type-caption text-sub">{t.findBuildingLead}</p>
            <BuildingFinder value={form.buildingId} current={form.building} onChange={b => setForm({ ...form, building: b, buildingId: b?.building_id ?? null, ...(b?.approval_year ? { year: String(b.approval_year), yearUnknown: false, eraPick: null } : {}) })} onError={onError} disabled={busy}/>
          </details>
          <p className="type-caption text-sub">{t.builtNote}</p>
          <p className="type-caption text-sub">{t.builtCaveat}</p>
        </div>}
        {key === 'floor' && <div className="stack-lg">
          <div className="hs-field">
            <label htmlFor="hs-floor" className="type-body-medium">{t.floorLabel}</label>
            <div className="ms-input"><input id="hs-floor" type="number" inputMode="numeric" min={0} max={80} step={1} placeholder="예: 7" value={form.floor} disabled={busy} onChange={e => setForm({ ...form, floor: e.target.value, top: topFrom(e.target.value, totalText, form.top) })}/><span aria-hidden="true">{t.floorUnit}</span></div>
            {!floorOk && <p role="alert" className="status-error">{t.floorInvalid}</p>}
            <p className="type-caption text-sub">{t.floorHint}</p>
          </div>
          <div className="hs-field">
            <label htmlFor="hs-total" className="type-body-medium">{t.totalLabel}</label>
            <div className="ms-input"><input id="hs-total" type="number" inputMode="numeric" min={1} max={80} step={1} placeholder="예: 15" value={totalText} disabled={busy} onChange={e => setForm({ ...form, totalFloors: e.target.value, top: topFrom(form.floor, e.target.value, form.top) })}/><span aria-hidden="true">{t.floorUnit}</span></div>
            {!totalOk && <p role="alert" className="status-error">{t.totalInvalid}</p>}
            {totalLow && <p role="alert" className="status-error">{t.totalLow}</p>}
            <p className="type-caption text-sub">{t.totalHint}</p>
          </div>
        </div>}
        {key === 'window' && <div className="stack-lg">
          <div className="stack compact"><p id="hs-dir" className="type-body-medium">{t.directionLabel}</p>
            <ChipGroup labelledBy="hs-dir" value={form.direction} onSelect={v => setForm({ ...form, direction: v })} selectOnArrow={false} disabled={busy} options={DIRECTIONS.map(d => ({ value: d, label: ko.sunlight.directions[d] }))}/>
            <p className="type-caption text-sub">{t.directionNote}</p></div>
          <div className="stack compact"><p className="type-body-medium">{t.windowTypeLabel}</p><ChoiceList name="wtype" legend={t.windowTypeLabel} choices={choicesOf(t.windowTypes as Record<WindowType, string>)} value={form.windowType} onChange={v => setForm({ ...form, windowType: v })} disabled={busy}/></div>
        </div>}
        {key === 'cooling' && <div className="stack-lg">
          <ChoiceList name="cooling" legend={copy.title} choices={choicesOf(ko.options.has_cooling)} value={form.cooling} onChange={v => setForm({ ...form, cooling: v })} disabled={busy}/>
          {form.cooling === 'yes' && <div className="stack compact"><p className="type-body-medium">{t.coolingKindLabel}</p><ChoiceList name="ckind" legend={t.coolingKindLabel} choices={choicesOf(t.coolingKinds as Record<CoolingKind, string>)} value={form.coolingKind} onChange={v => setForm({ ...form, coolingKind: v })} disabled={busy}/><p className="type-caption text-sub">{t.coolingKindNote}</p></div>}
        </div>}
        {key === 'electricity' && <ChoiceList name="electricity" legend={copy.title} choices={choicesOf(ko.options.pays_electricity_separately)} value={form.electricity} onChange={v => setForm({ ...form, electricity: v })} disabled={busy}/>}
        {key === 'summary' && <div className="stack-lg">
          <ul className="hs-sum">{rows.map((r, n) => <li key={`${r.label}${n}`}>
            <span className="hs-sum__text"><span className="type-caption text-sub">{r.label}</span><span className="type-body-medium">{r.value}</span><span className={`hs-where hs-where--${r.where}`}>{r.where === 'server' ? t.whereServer : t.whereDevice}</span></span>
            <button type="button" className="wm-link" disabled={busy} onClick={() => setI(keys.indexOf(r.k))}>{t.edit}</button></li>)}</ul>
          <p className="type-caption text-sub">{predictReady ? t.predictReady : t.predictNot}</p>
          <p className="type-caption text-sub">{t.noClaim}</p>
        </div>}
        <div className="setup__spacer"/>
        {error && <p role="alert" className="status-error">{error}</p>}
        <div className="stack">
          <Button disabled={(!current && !optional) || busy || (key === 'built' && !yearOk) || (key === 'floor' && !floorAll)} onClick={() => void next()}>{label}</Button>
          {optional && !editing && !busy && !last && <Button variant="text" onClick={() => setI(i + 1)}>{oj.setup.skip}</Button>}
        </div>
      </>}
    </main>
  </div>;
}
