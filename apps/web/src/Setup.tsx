import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, messageOf } from './api';
import type { HouseholdIn, HouseholdOut, RegionOut, RegionSearchResponse } from './contracts';
export function Setup({ onError }: { onError: (e: unknown) => void }) {
  const [params] = useSearchParams();
  const editing = params.get('edit') === '1';
  const navigate = useNavigate();
  const [form, setForm] = useState<HouseholdIn>({ dong_code: null, has_cooling: 'unknown', heating_type: 'unknown', housing_type: 'unknown' });
  const [selected, setSelected] = useState('모름');
  const [loaded, setLoaded] = useState(!editing);
  const [query, setQuery] = useState('');
  const [regions, setRegions] = useState<RegionOut[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    try { const h = await api<HouseholdOut>('/api/v1/households/current'); setForm({ dong_code: h.dong_code, has_cooling: h.has_cooling, heating_type: h.heating_type, housing_type: h.housing_type }); setSelected(h.region?.label ?? '모름'); setLoaded(true); setError(''); } catch (e) { setError(messageOf(e)); onError(e); }
  }
  useEffect(() => { if (editing) void load(); }, [editing]);
  const options = {
    has_cooling: { unknown: '모름', yes: '있어요', no: '없어요' },
    heating_type: { unknown: '모름', individual_gas: '개별난방 (가스보일러)', district: '지역난방', central: '중앙난방', electric: '전기 난방기기', other: '그 밖의 방식' },
    housing_type: { unknown: '모름', apartment: '아파트', row_multiplex: '연립·다세대', detached: '단독주택', officetel: '오피스텔', other: '그 밖의 주택' },
  };
  return <><h1>{editing ? '우리 집 정보 바꾸기' : '우리 집을 알려 주세요'}</h1><p>잘 모르시는 항목은 ‘모름’으로 두셔도 괜찮아요.</p>{!loaded && <button onClick={() => void load()}>우리 집 정보 다시 불러오기</button>}
    <form onSubmit={async e => { e.preventDefault(); if (!query.trim() || searchBusy) return; setSearchBusy(true); setError(''); try { setRegions((await api<RegionSearchResponse>(`/api/v1/regions?q=${encodeURIComponent(query.trim())}`)).items); setSearched(true); } catch (err) { setError(messageOf(err)); onError(err); } finally { setSearchBusy(false); } }}><label>경기도 행정동 검색<input maxLength={40} value={query} onChange={e => setQuery(e.target.value)} placeholder="예: 파장동"/></label><button disabled={searchBusy || !query.trim()}>{searchBusy ? '찾는 중…' : '행정동 찾기'}</button></form>
    <p role="status">선택한 지역: {selected}</p><button disabled={busy} onClick={() => { setForm({ ...form, dong_code: null }); setSelected('모름'); }}>행정동 모름</button>{searched && regions.length === 0 && <p>찾은 행정동이 없습니다. 이름을 다시 확인해 주세요.</p>}<ul className="region-list">{regions.map(r => <li key={r.dong_code}><button disabled={busy} aria-pressed={form.dong_code === r.dong_code} onClick={() => { setForm({ ...form, dong_code: r.dong_code }); setSelected(r.label); }}>{r.label}</button></li>)}</ul>
    <form onSubmit={async e => { e.preventDefault(); if (busy || !loaded) return; setBusy(true); setError(''); try { await api<HouseholdOut>(editing ? '/api/v1/households/current' : '/api/v1/households', editing ? 'PATCH' : 'POST', form); navigate('/home'); } catch (err) { setError(messageOf(err)); onError(err); } finally { setBusy(false); } }}><fieldset disabled={busy || !loaded}><legend>집의 기본 정보</legend>{(Object.keys(options) as Array<keyof typeof options>).map(key => <label key={key}>{({ has_cooling: '냉방기·에어컨이 있나요?', heating_type: '난방 방식', housing_type: '주택 유형' })[key]}<select value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })}>{Object.entries(options[key]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>)}<button className="primary" disabled={busy}>{busy ? '저장 중…' : error ? '정보 저장 다시 시도' : '저장하고 안내 보기'}</button></fieldset></form>{error && <p role="alert">{error}</p>}</>;
}
