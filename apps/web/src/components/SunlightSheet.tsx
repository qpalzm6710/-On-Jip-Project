// [D-038] 우리 집 창 일조 (수원 장안구 시범). 층·창 방향·건물을 받아 맑은 날 해가 드는 시간을 보여 준다.
// 위치는 건물 후보를 찾는 데 한 번만 쓰고 저장하지 않는다(서버에도 건물 ID만 저장된다).
import { useEffect, useId, useState, type FormEvent } from 'react';
import { api, messageOf } from '../api';
import type { BuildingLookupOut, BuildingOut, HouseholdOut, HouseholdPatch, SunDayOut, SunlightOut, WindowDirection } from '../contracts';
import { ko } from '../copy/ko';
import { Button, ChoiceList, type Choice } from './basics';
import { ChipGroup } from './Chip';
import { Sheet, SheetActions } from './DifficultySheet';

const DIRECTIONS: WindowDirection[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const hhmm = (iso: string) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

type Geo = 'idle' | 'finding' | 'denied' | 'unsupported' | 'none';

export function SunlightSheet({ household, onSaved, onError, onClose }: { household: HouseholdOut; onSaved: (h: HouseholdOut) => void; onError: (e: unknown) => void; onClose: () => void }) {
  const t = ko.sunlight;
  const [data, setData] = useState<SunlightOut>();
  const [loadError, setLoadError] = useState('');
  const [floor, setFloor] = useState(household.floor == null ? '' : String(household.floor));
  const [direction, setDirection] = useState<WindowDirection | null>(household.window_direction ?? null);
  const [building, setBuilding] = useState<string | null>(household.building_id ?? null);
  const [candidates, setCandidates] = useState<BuildingOut[]>([]);
  const [geo, setGeo] = useState<Geo>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const floorId = useId(), directionId = useId();

  async function load() {
    setLoadError('');
    try { setData(await api<SunlightOut>('/api/v1/sunlight')); }
    catch (e) { onError(e); setLoadError(messageOf(e)); }
  }
  useEffect(() => { void load(); }, []); // 열 때 한 번

  function findBuilding() {
    if (!('geolocation' in navigator) || !navigator.geolocation) { setGeo('unsupported'); return; }
    setGeo('finding');
    navigator.geolocation.getCurrentPosition(async pos => {
      try {
        const r = await api<BuildingLookupOut>('/api/v1/buildings/lookup', 'POST', { lat: pos.coords.latitude, lon: pos.coords.longitude });
        setCandidates(r.items);
        setGeo(r.items.length ? 'idle' : 'none');
        if (r.items.length) setBuilding(r.items[0].building_id);
      } catch (e) { onError(e); setGeo('none'); }
    }, () => setGeo('denied'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(false);
    const body: HouseholdPatch = { floor: floor.trim() ? Number(floor) : null, window_direction: direction, building_id: building };
    try { onSaved(await api<HouseholdOut>('/api/v1/households/current', 'PATCH', body)); await load(); }
    catch (err) { onError(err); setError(true); }
    finally { setBusy(false); }
  }

  const current = data?.building ?? null;
  const known: BuildingOut[] = current && !candidates.some(c => c.building_id === current.building_id) ? [current, ...candidates] : candidates;
  const buildingChoices: Choice<string>[] = known.map(b => ({ value: b.building_id, title: b.name ?? t.unnamed, hint: t.buildingLine(b.dong, b.floors, b.approval_year) || undefined }));

  return <Sheet title={t.title} lead={t.lead} onClose={onClose}>
    {!data && !loadError && <p role="status" className="type-body text-sub">{ko.common.loading}</p>}
    {loadError && <p role="alert" className="status-error">{loadError}</p>}
    {data?.status === 'not_available' && <>
      <p className="type-body text-body">{t.notAvailable}</p>
      <SheetActions><Button variant="secondary" className="sheet__close" onClick={onClose}>{ko.home.indoorCancel}</Button></SheetActions>
    </>}
    {data && data.status !== 'not_available' && <form className="stack" onSubmit={e => void submit(e)}>
      {data.status === 'ready' && <SunlightResult days={data.days ?? []} azimuth={data.window_azimuth_corrected ? data.window_azimuth_deg ?? null : null}/>}
      {data.status === 'needs_input' && <p className="type-body text-body">{t.needs}</p>}
      <label htmlFor={floorId} className="type-body-medium">{t.floorLabel}</label>
      <div className="field"><input id={floorId} type="number" inputMode="numeric" min={0} max={80} step={1} value={floor} onChange={e => setFloor(e.target.value)} disabled={busy}/></div>
      <p id={directionId} className="type-body-medium">{t.directionLabel}</p>
      <ChipGroup labelledBy={directionId} value={direction} onSelect={setDirection} selectOnArrow={false} disabled={busy}
        options={DIRECTIONS.map(d => ({ value: d, label: t.directions[d] }))}/>
      <p className="type-body-medium">{t.buildingLabel}</p>
      {buildingChoices.length > 0 && <ChoiceList name="building_id" legend={t.pickBuilding} choices={buildingChoices} value={building} onChange={setBuilding} disabled={busy}/>}
      <Button variant="secondary" disabled={busy || geo === 'finding'} onClick={findBuilding}>{geo === 'finding' ? t.finding : t.findBuilding}</Button>
      <p className="type-caption text-sub">{t.privacy}</p>
      {geo === 'denied' && <p role="alert" className="status-error">{t.geoDenied}</p>}
      {geo === 'unsupported' && <p role="alert" className="status-error">{t.geoUnsupported}</p>}
      {geo === 'none' && <p role="status" className="type-caption text-sub">{t.noBuilding}</p>}
      {error && <p role="alert" className="status-error">{ko.common.saveFailed}</p>}
      <SheetActions>
        <Button variant="secondary" className="sheet__close" onClick={onClose}>{ko.home.indoorCancel}</Button>
        <Button type="submit" disabled={busy}>{busy ? ko.common.saving : error ? ko.common.retry : t.save}</Button>
      </SheetActions>
    </form>}
  </Sheet>;
}

export function SunlightResult({ days, azimuth = null }: { days: SunDayOut[]; azimuth?: number | null }) {
  const t = ko.sunlight;
  return <div className="sunlight">
    <ul className="sunlight__days">
      {days.map(d => <li key={d.key} className="sunlight__day">
        <h3 className="type-body-medium">{d.label} <span className="type-caption text-sub">{d.day}</span></h3>
        <p className="type-body text-body">{d.sunny_min > 0 ? t.sunny(t.duration(d.sunny_min)) : t.none}</p>
        {d.intervals.length > 0 && <p className="type-caption text-body">{d.intervals.map(i => `${hhmm(i.start)}~${hhmm(i.end)}`).join(', ')}</p>}
        <p className="type-caption text-sub">{t.facing(t.duration(d.facing_min))}</p>
        {d.open_ratio_pct != null && d.sunny_min > 0 && <p className="type-caption text-body">{t.openRatio(d.open_ratio_pct)}</p>}
        {d.uncertain_min > 0 && <p className="type-caption text-sub">{t.uncertain(d.uncertain_min)}</p>}
        {d.estimated && <p className="type-caption text-sub">{t.estimated}</p>}
      </li>)}
    </ul>
    {azimuth !== null && <p className="type-caption text-sub">{t.azimuthCorrected(Math.round(azimuth))}</p>}
    <p className="type-caption text-sub">{t.footer}</p>
  </div>;
}
