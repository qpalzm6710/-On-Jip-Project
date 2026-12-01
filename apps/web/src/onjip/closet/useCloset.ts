import { useEffect, useState } from 'react';
import { CHANGED, readCloset, type ClosetState } from './store';

/** 옷장 상태를 읽고, 바뀌면(다른 화면에서 꾸미기·출석) 다시 읽는다. */
export function useCloset(): ClosetState {
  const [s, setS] = useState<ClosetState>(() => readCloset());
  useEffect(() => {
    const on = () => setS(readCloset());
    window.addEventListener(CHANGED, on);
    on(); // 화면이 그려진 뒤 출석 기록이 바뀌었을 수 있어 한 번 다시 읽는다
    return () => window.removeEventListener(CHANGED, on);
  }, []);
  return s;
}
