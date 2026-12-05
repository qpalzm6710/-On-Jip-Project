// 02 동네 고르기: 검색 입력 + 결과 라디오 목록 + '잘 모르겠어요'. '모름'을 임의 지역으로 바꾸지 않는다.
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import type { RegionOut, RegionSearchResponse } from '../contracts';
import { ko } from '../copy/ko';
import { regionLabel } from '../format';
import { ChoiceList, Icon, type Choice } from './basics';

const SEARCH_DELAY_MS = 300;

export function DongPicker({ value, onChange, onError, disabled }: { value: RegionOut | 'unknown' | null; onChange: (v: RegionOut | 'unknown') => void; onError: (e: unknown) => void; disabled?: boolean }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<RegionOut[]>([]);
  const [state, setState] = useState<'idle' | 'searching' | 'done' | 'error'>('idle');
  const [broadened, setBroadened] = useState(''); // 처음 이름으로 못 찾아 끝의 동·읍·면을 빼고 다시 찾았을 때 그 이름
  const inputId = useId();
  useEffect(() => {
    const q = query.trim();
    if (!q) { setResults([]); setBroadened(''); setState('idle'); return; }
    let live = true;
    const t = window.setTimeout(async () => {
      setState('searching');
      try {
        const find = (term: string) => api<RegionSearchResponse>(`/api/v1/regions?q=${encodeURIComponent(term)}`);
        let r = await find(q), used = '';
        // 행정동 이름은 '수내1동'처럼 숫자가 붙는 곳이 있어 '수내동'으로는 못 찾는다. 그럴 때만 끝의 동·읍·면을 빼고 한 번 더 찾는다.
        const stem = q.replace(/(동|읍|면)$/, '');
        if (r.items.length === 0 && stem !== q && stem.length >= 2) { const r2 = await find(stem); if (r2.items.length > 0) { r = r2; used = stem; } }
        if (live) { setResults(r.items); setBroadened(used); setState('done'); }
      }
      catch (e) { if (live) { setState('error'); onError(e); } }
    }, SEARCH_DELAY_MS);
    return () => { live = false; clearTimeout(t); };
  }, [query]); // onError는 바뀌어도 다시 찾지 않는다

  const message = state === 'searching' ? ko.setup.dong.searching : state === 'done' && !results.length ? ko.setup.dong.noResult : state === 'done' && broadened ? ko.setup.dong.broadened(broadened) : state === 'error' ? ko.common.serverError : '';
  const selected = value && value !== 'unknown' ? value : null;
  const regions = selected && !results.some(r => r.dong_code === selected.dong_code) ? [selected, ...results] : results;
  const choices: Choice<string>[] = [...regions.map(r => ({ value: r.dong_code, title: regionLabel(r), icon: 'pin' as const })), { value: 'unknown', title: ko.setup.unknown, hint: ko.setup.unknownHint }];
  return <>
    <div className="field field--search">
      <Icon name="search" size={22}/>
      <label htmlFor={inputId} className="sr-only">{ko.setup.dong.searchLabel}</label>
      <input id={inputId} type="search" className="type-body-medium" value={query} maxLength={40} placeholder={ko.setup.dong.searchPlaceholder} disabled={disabled} onChange={e => setQuery(e.target.value)} autoComplete="off"/>
      {query && <>
        <span className="field__divider" aria-hidden="true"/>
        <button type="button" className="field__clear" aria-label={ko.setup.dong.clear} disabled={disabled} onClick={() => { setQuery(''); document.getElementById(inputId)?.focus(); }}><Icon name="clear" size={20}/></button>
      </>}
    </div>
    {/* 같은 status 영역을 유지하고, 문구가 없으면 sr-only로 두어 간격을 만들지 않는다 */}
    <p className={message ? 'type-caption text-sub' : 'sr-only'} role="status">{message}</p>
    <ChoiceList name="dong" legend={ko.setup.dong.title} choices={choices} value={value === 'unknown' ? 'unknown' : selected?.dong_code ?? null} disabled={disabled}
      onChange={v => onChange(v === 'unknown' ? 'unknown' : regions.find(r => r.dong_code === v)!)}/>
  </>;
}
