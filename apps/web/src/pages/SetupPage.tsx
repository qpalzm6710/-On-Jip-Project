// /setup: 02 동네 고르기(1단계) + Figma에 없는 2~5단계(냉방기, 난방 방식, 주택 유형, 전기요금 따로 내는지[D-037]). 모든 단계에 '잘 모르겠어요'.
// v3: 44px 뒤로 + "1 / 4", 제목·설명, 줄 목록, 맨 아래 검은 버튼. '우리 집'에서 줄을 누르면 ?edit=1&step=N으로 그 단계부터 연다.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, messageOf } from '../api';
import { Button, ChoiceList, IconButton, ModePill, type Choice } from '../components/basics';
import { DongPicker } from '../components/DongPicker';
import type { HeatingType, HouseholdIn, HouseholdOut, HousingType, MetaOut, RegionOut, YesNoUnknown } from '../contracts';
import { ko } from '../copy/ko';

const TOTAL = 5;
type Form = { dong: RegionOut | 'unknown' | null; has_cooling: YesNoUnknown | null; heating_type: HeatingType | null; housing_type: HousingType | null; pays_electricity_separately: YesNoUnknown | null };
const choicesOf = <T extends string>(opts: Record<T, string>): Choice<T>[] =>
  (Object.entries(opts) as [T, string][]).map(([value, title]) => ({ value, title, hint: value === 'unknown' ? ko.setup.unknownHint : undefined }));

export function SetupPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const params = useSearchParams()[0];
  const editing = params.get('edit') === '1';
  const fresh = params.get('new') === '1'; // [QA X2] '우리 집'의 '새로 등록하기'에서 확인한 경우
  const first = editing ? Math.min(TOTAL, Math.max(1, Number(params.get('step')) || 1)) : 1;
  const navigate = useNavigate();
  const [step, setStep] = useState(first);
  const [form, setForm] = useState<Form>({ dong: null, has_cooling: null, heating_type: null, housing_type: null, pays_electricity_separately: null });
  const [loaded, setLoaded] = useState(!editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  async function load() {
    try {
      const h = await api<HouseholdOut>('/api/v1/households/current');
      setForm({ dong: h.region ?? 'unknown', has_cooling: h.has_cooling, heating_type: h.heating_type, housing_type: h.housing_type, pays_electricity_separately: h.pays_electricity_separately ?? null });
      setLoaded(true); setError('');
    } catch (e) { setError(messageOf(e)); onError(e); }
  }
  useEffect(() => { if (editing) void load(); }, [editing]); // 수정 모드에서만 서버 값을 불러온다
  useEffect(() => { if (firstRender.current) { firstRender.current = false; return; } heading.current?.focus(); }, [step]);

  const current = step === 1 ? form.dong : step === 2 ? form.has_cooling : step === 3 ? form.heating_type : step === 4 ? form.housing_type : form.pays_electricity_separately;
  async function next() {
    if (step < TOTAL) { setStep(step + 1); return; }
    const body: HouseholdIn = {
      dong_code: form.dong && form.dong !== 'unknown' ? form.dong.dong_code : null,
      has_cooling: form.has_cooling ?? 'unknown', heating_type: form.heating_type ?? 'unknown', housing_type: form.housing_type ?? 'unknown',
      pays_electricity_separately: form.pays_electricity_separately ?? 'unknown',
    };
    setBusy(true); setError('');
    try { await api<HouseholdOut>(editing ? '/api/v1/households/current' : '/api/v1/households', editing ? 'PATCH' : 'POST', body); navigate('/home'); }
    catch (e) { setError(ko.setup.saveFailed); onError(e); }
    finally { setBusy(false); }
  }
  const stepCopy = [ko.setup.dong, ko.setup.cooling, ko.setup.heating, ko.setup.housing, ko.setup.electricity][step - 1];

  return <div className="v3-page setup">
    <ModePill mode={meta.mode}/>
    <header className="setup__head">
      <IconButton icon="back" label={ko.common.back} onClick={() => step > first ? setStep(step - 1) : navigate(editing ? '/settings' : fresh ? '/home' : '/start')}/>
      <p className="type-body-medium text-sub"><span aria-hidden="true">{ko.setup.progress(step, TOTAL)}</span><span className="sr-only">{ko.setup.progressLabel(step, TOTAL)}</span></p>
    </header>
    <main id="main" tabIndex={-1} className="setup__main">
      <div className="page-title">
        <h1 ref={heading} tabIndex={-1} className="type-title">{stepCopy.title}</h1>
        <p className="type-body text-sub">{stepCopy.lead}</p>
      </div>
      {!loaded && !error && <p role="status" className="text-sub">{ko.common.loading}</p>}
      {!loaded && error && <Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button>}
      {loaded && <>
        {step === 1 && <DongPicker value={form.dong} onChange={dong => setForm({ ...form, dong })} onError={onError} disabled={busy}/>}
        {step === 2 && <ChoiceList name="has_cooling" legend={stepCopy.title} choices={choicesOf(ko.options.has_cooling)} value={form.has_cooling} onChange={v => setForm({ ...form, has_cooling: v })} disabled={busy}/>}
        {step === 3 && <ChoiceList name="heating_type" legend={stepCopy.title} choices={choicesOf(ko.options.heating_type)} value={form.heating_type} onChange={v => setForm({ ...form, heating_type: v })} disabled={busy}/>}
        {step === 4 && <ChoiceList name="housing_type" legend={stepCopy.title} choices={choicesOf(ko.options.housing_type)} value={form.housing_type} onChange={v => setForm({ ...form, housing_type: v })} disabled={busy}/>}
        {step === 5 && <ChoiceList name="pays_electricity_separately" legend={stepCopy.title} choices={choicesOf(ko.options.pays_electricity_separately)} value={form.pays_electricity_separately} onChange={v => setForm({ ...form, pays_electricity_separately: v })} disabled={busy}/>}
        <div className="setup__spacer"/>
        {error && <p role="alert" className="status-error">{error}</p>}
        <Button disabled={!current || busy} onClick={() => void next()}>{busy ? ko.common.saving : step < TOTAL ? ko.setup.next : error ? ko.common.retry : ko.setup.finish}</Button>
      </>}
    </main>
  </div>;
}
