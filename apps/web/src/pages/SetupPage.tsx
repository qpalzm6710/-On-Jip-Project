// /setup: 주거 정보 입력(온보딩 5단계) — 1 지역 · 2 주거 형태 · 3 건축 연도·층수(선택, 이 기기에만 저장) · 4 냉방기기 · 5 전기요금을 따로 내는지.
// 전기요금 문항(D-037): 전기요금 제도(탄소중립포인트·에너지캐시백) 안내는 '네'라고 답한 가구에만 보인다. 가입 때 묻지 않으면 새 가구 모두에게 숨겨진다.
// 냉방기기는 건너뛸 수 없다: 서버는 '있어요'가 아닌 집에 냉방을 권하지 않으므로(D-046) 안내를 가르는 값이다. 모르면 '잘 모르겠어요'를 고른다.
// 주거 형태 선택지는 서버 HousingType 전체(ko.options.housing_type)를 쓴다. 오피스텔·그 밖의 주택을 빼면 그 집들이 '모름'으로 저장된다.
// 수정: '우리 집'에서 /setup?edit=1&k=<항목>으로 들어오면 그 항목 하나만 고치고 저장 후 돌아간다.
// 서버에 필드가 없는 건축 연도·층수 구간은 onjip/store.ts(이 기기)에만 저장한다. 임의 숫자로 바꿔 서버에 보내지 않는다.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, messageOf } from '../api';
import { Button, ChoiceList, IconButton, ModePill, type Choice } from '../components/basics';
import { DongPicker } from '../components/DongPicker';
import type { HouseholdIn, HouseholdOut, HousingType, MetaOut, RegionOut, YesNoUnknown } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { readLocal, writeLocal, type BuiltBand, type FloorBand } from '../onjip/store';

type Key = 'dong' | 'housing' | 'detail' | 'cooling' | 'electricity';
const FLOW: Key[] = ['dong', 'housing', 'detail', 'cooling', 'electricity'];
type Form = { dong: RegionOut | 'unknown' | null; housing: HousingType | null; built: BuiltBand | null; floor: FloorBand | null; cooling: YesNoUnknown | null; electricity: YesNoUnknown | null };
const choicesOf = <T extends string>(opts: Record<T, string>): Choice<T>[] => (Object.entries(opts) as [T, string][]).map(([value, title]) => ({ value, title }));

export function SetupPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const params = useSearchParams()[0];
  const editing = params.get('edit') === '1';
  const fresh = params.get('new') === '1';
  const only = editing ? (params.get('k') as Key | null) ?? 'dong' : null;
  const keys: Key[] = only ? [only] : FLOW;
  const navigate = useNavigate();
  const [i, setI] = useState(0);
  const key = keys[i];
  const local = readLocal();
  const [form, setForm] = useState<Form>({ dong: null, housing: null, built: local.builtBand, floor: local.floorBand, cooling: null, electricity: null });
  const [loaded, setLoaded] = useState(!editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  async function load() {
    try {
      const h = await api<HouseholdOut>('/api/v1/households/current');
      setForm(f => ({ ...f, dong: h.region ?? 'unknown', housing: h.housing_type, cooling: h.has_cooling, electricity: h.pays_electricity_separately ?? null }));
      setLoaded(true); setError('');
    } catch (e) { setError(messageOf(e)); onError(e); }
  }
  useEffect(() => { if (editing) void load(); }, [editing]); // 수정 모드에서만 서버 값을 불러온다
  useEffect(() => { if (firstRender.current) { firstRender.current = false; return; } heading.current?.focus(); }, [i]);

  const optional = key === 'detail'; // 서버에 없는 값(건축 연도·층수 구간)만 건너뛸 수 있다
  const current = key === 'dong' ? form.dong : key === 'housing' ? form.housing : key === 'detail' ? 'ok' : key === 'cooling' ? form.cooling : form.electricity;
  const last = i === keys.length - 1;

  async function next() {
    if (!last) { setI(i + 1); return; }
    setBusy(true); setError('');
    writeLocal({ builtBand: form.built, floorBand: form.floor });
    try {
      if (editing) {
        const patch: Record<string, unknown> = key === 'dong' ? { dong_code: form.dong && form.dong !== 'unknown' ? form.dong.dong_code : null }
          : key === 'housing' ? { housing_type: form.housing ?? 'unknown' } : key === 'cooling' ? { has_cooling: form.cooling ?? 'unknown' }
          : key === 'electricity' ? { pays_electricity_separately: form.electricity ?? 'unknown' } : {};
        if (Object.keys(patch).length) await api<HouseholdOut>('/api/v1/households/current', 'PATCH', patch);
        navigate('/settings');
      } else {
        const body: HouseholdIn = { dong_code: form.dong && form.dong !== 'unknown' ? form.dong.dong_code : null, housing_type: form.housing ?? 'unknown', has_cooling: form.cooling ?? 'unknown', pays_electricity_separately: form.electricity ?? 'unknown' };
        // 시작 흐름에서 정한 이번 달 목표와 지난달 요금을 가구에 함께 저장한다(D-053). 비용 절감 모드일 때만.
        const mine = readLocal();
        if (mine.useMode === 'saving' && mine.savingGoalWon) { body.monthly_budget_won = mine.savingGoalWon; if (mine.lastMonthBillWon) body.last_bill_won = mine.lastMonthBillWon; }
        await api<HouseholdOut>('/api/v1/households', 'POST', body);
        navigate('/home');
      }
    } catch (e) { setError(ko.setup.saveFailed); onError(e); } // 401(로그인 만료)이면 onError가 시작 화면으로 보낸다
    finally { setBusy(false); }
  }
  const t = oj.setup;
  const copy = key === 'dong' ? t.dong : key === 'housing' ? t.housing : key === 'detail' ? t.detail : key === 'cooling' ? t.cooling  : ko.setup.electricity;
  const label = busy ? ko.common.saving : !last ? t.next : error ? ko.common.retry : editing ? '저장' : t.finish;

  return <div className="v3-page setup">
    <ModePill mode={meta.mode}/>
    <header className="setup__head">
      <IconButton icon="back" label={ko.common.back} onClick={() => i > 0 ? setI(i - 1) : navigate(editing ? '/settings' : fresh ? '/home' : '/start')}/>
      {!editing && <p className="type-body-medium text-sub"><span aria-hidden="true">{t.progress(i + 1, keys.length)}</span><span className="sr-only">{`${keys.length}단계 중 ${i + 1}단계`}</span></p>}
    </header>
    <main id="main" tabIndex={-1} className="setup__main">
      <div className="page-title">
        {optional && <p className="type-caption text-sub"><span className="tag tag--optional">{t.optional}</span></p>}
        <h1 ref={heading} tabIndex={-1} className="type-title">{copy.title}</h1>
        <p className="type-body text-sub">{copy.lead}</p>
      </div>
      {!loaded && !error && <p role="status" className="text-sub">{ko.common.loading}</p>}
      {!loaded && error && <Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button>}
      {loaded && <>
        {key === 'dong' && <DongPicker value={form.dong} onChange={dong => setForm({ ...form, dong })} onError={onError} disabled={busy}/>}
        {key === 'housing' && <ChoiceList name="housing" legend={copy.title} choices={choicesOf(ko.options.housing_type)} value={form.housing} onChange={v => setForm({ ...form, housing: v })} disabled={busy}/>}
        {key === 'detail' && <div className="stack-lg">
          <div className="stack compact"><p className="type-body-medium">{t.detail.builtLegend}</p><ChoiceList name="built" legend={t.detail.builtLegend} choices={choicesOf(t.built)} value={form.built} onChange={v => setForm({ ...form, built: v })} disabled={busy}/></div>
          <div className="stack compact"><p className="type-body-medium">{t.detail.floorLegend}</p><ChoiceList name="floor" legend={t.detail.floorLegend} choices={choicesOf(t.floor)} value={form.floor} onChange={v => setForm({ ...form, floor: v })} disabled={busy}/></div>
          <p className="type-caption text-sub">{t.detail.deviceOnly}</p>
        </div>}
        {key === 'cooling' && <ChoiceList name="cooling" legend={copy.title} choices={choicesOf(ko.options.has_cooling)} value={form.cooling} onChange={v => setForm({ ...form, cooling: v })} disabled={busy}/>}
        {key === 'electricity' && <ChoiceList name="electricity" legend={copy.title} choices={choicesOf(ko.options.pays_electricity_separately)} value={form.electricity} onChange={v => setForm({ ...form, electricity: v })} disabled={busy}/>}
        <div className="setup__spacer"/>
        {error && <p role="alert" className="status-error">{error}</p>}
        <div className="stack">
          <Button disabled={(!current && !optional) || busy} onClick={() => void next()}>{label}</Button>
          {optional && !editing && !busy && <Button variant="text" onClick={() => void next()}>{t.skip}</Button>}
        </div>
      </>}
    </main>
  </div>;
}
