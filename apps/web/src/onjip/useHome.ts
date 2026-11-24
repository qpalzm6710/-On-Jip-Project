// /api/v1/home을 불러오는 공용 훅. 홈·안전·체감 화면이 같은 응답을 각자 불러 쓴다(화면 이동 때마다 새로 받는다).
import { useCallback, useEffect, useState } from 'react';
import { api, messageOf } from '../api';
import type { HomeResponse } from '../contracts';

export function useHome(onError: (e: unknown) => void) {
  const [home, setHome] = useState<HomeResponse>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    setLoading(true);
    try { setHome(await api<HomeResponse>('/api/v1/home')); setError(''); }
    catch (e) { setError(messageOf(e)); onError(e); }
    finally { setLoading(false); }
  }, [onError]);
  useEffect(() => { void refresh(); }, []); // 처음 한 번
  return { home, error, loading, refresh };
}
