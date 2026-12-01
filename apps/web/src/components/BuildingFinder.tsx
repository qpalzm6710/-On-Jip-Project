// 가입·수정 화면에서 쓰는 건물 찾기: 동을 고르고 건물 이름의 일부를 넣어 찾는다(위치를 쓰지 않는다, D-060). 고른 건물의 ID만 서버 가구에 저장된다.
// 건물 ID가 있어야 서버가 건물의 사용승인연도·층수를 읽어 실내 추정에 쓴다. 설정의 일조 시트(SunlightSheet)와 같은 API를 쓴다.
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { Button, ChoiceList, type Choice } from './basics';
import type { BuildingDongsOut, BuildingLookupOut, BuildingOut } from '../contracts';
import { ko } from '../copy/ko';
import { oc } from '../onjip/connect-copy';

export function BuildingFinder({ value, current, onChange, onError, disabled }: { value: string | null; current?: BuildingOut | null; onChange: (b: BuildingOut | null) => void; onError: (e: unknown) => void; disabled?: boolean }) {
  const t = ko.sunlight;
  const dongId = useId(), nameId = useId();
  const [dongs, setDongs] = useState<string[]>([]);
  const [dong, setDong] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<BuildingOut[]>(current ? [current] : []);
  const [searching, setSearching] = useState(false);
  const [none, setNone] = useState(false);
  useEffect(() => { api<BuildingDongsOut>('/api/v1/buildings/dongs').then(r => setDongs(Array.isArray(r?.dongs) ? r.dongs : []), () => setDongs([])); }, []);
  async function search() {
    if (!dong || query.trim().length < 2 || searching) return;
    setSearching(true); setNone(false);
    try {
      const r = await api<BuildingLookupOut>(`/api/v1/buildings/search?dong=${encodeURIComponent(dong)}&q=${encodeURIComponent(query.trim())}`);
      setItems(r.items); setNone(r.items.length === 0);
      if (r.items.length) onChange(r.items[0]!);
    } catch (e) { onError(e); setNone(true); }
    finally { setSearching(false); }
  }
  const choices: Choice<string>[] = items.map(b => ({ value: b.building_id, title: b.name ?? t.unnamed, hint: t.buildingLine(b.dong, b.floors, b.approval_year) || undefined }));
  if (dongs.length === 0 && items.length === 0) return <p className="type-caption text-sub">{oc.building.unavailable}</p>;
  return <div className="stack compact">
    {choices.length > 0 && <ChoiceList name="building_id" legend={t.pickBuilding} choices={choices} value={value} onChange={id => onChange(items.find(b => b.building_id === id) ?? null)} disabled={disabled}/>}
    {dongs.length > 0 && <>
      <label htmlFor={dongId} className="sr-only">{oc.building.dong}</label>
      <div className="field"><select id={dongId} value={dong} onChange={e => setDong(e.target.value)} disabled={disabled}><option value="">{oc.building.dong}</option>{dongs.map(d => <option key={d} value={d}>{d}</option>)}</select></div>
      <label htmlFor={nameId} className="sr-only">{oc.building.name}</label>
      <div className="field"><input id={nameId} type="search" placeholder={oc.building.name} maxLength={40} value={query} onChange={e => setQuery(e.target.value)} disabled={disabled}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }}/></div>
      <Button variant="secondary" disabled={disabled || searching || !dong || query.trim().length < 2} onClick={() => void search()}>{oc.building.search}</Button>
      {none && <p role="status" className="type-caption text-sub">{oc.building.empty}</p>}
    </>}
    {value && <Button variant="text" disabled={disabled} onClick={() => { onChange(null); setItems([]); }}>{oc.building.clear}</Button>}
  </div>;
}
