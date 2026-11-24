// 서버 기록(/api/v1/history)을 불러오는 공용 훅. 기록 화면은 한 쪽씩, 리포트는 `all`로 이어서 모두(최대 MAX_PAGES쪽) 받는다.
import { useCallback, useEffect, useState } from 'react';
import { api, messageOf } from '../api';
import type { HistoryItem, HistoryResponse } from '../contracts';

const MAX_PAGES = 20; // 오래된 기록까지 끝없이 끌어오지 않는다

export function useHistory(onError: (e: unknown) => void, all = false) {
  const [items, setItems] = useState<HistoryItem[]>();
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async (cursor: string | null) => {
    setBusy(true);
    try {
      let at = cursor, pages = 0, fresh = cursor === null;
      for (;;) {
        const res = await api<HistoryResponse>(`/api/v1/history${at ? `?cursor=${encodeURIComponent(at)}` : ''}`);
        const replace = fresh; fresh = false; pages++;
        setItems(prev => [...(replace ? [] : prev ?? []), ...res.items]);
        at = res.next_cursor ?? null; setNext(at);
        if (!all || !at || pages >= MAX_PAGES) break;
      }
      setError('');
    } catch (e) { setError(messageOf(e)); onError(e); }
    finally { setBusy(false); }
  }, [onError, all]);
  useEffect(() => { void load(null); }, []); // 처음 한 번
  return { items, next, busy, error, load };
}
