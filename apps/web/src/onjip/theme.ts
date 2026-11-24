// 화면 디자인 전환: 'classic'(기존 아이보리·초록) / 'dash'(새 대시보드 스타일). 이 기기에만 저장한다.
// 새 디자인은 <html data-theme="dash">로 색 토큰을 바꾸고(styles/dash.css), 홈은 DashHome이 맡는다. 데이터와 규칙은 같다.
import { useSyncExternalStore } from 'react';

export type Theme = 'classic' | 'dash';
const KEY = 'onjip.theme.v1';
let memory: Theme = 'classic';
const listeners = new Set<() => void>();

export function getTheme(): Theme {
  try { const v = window.localStorage.getItem(KEY); if (v === 'dash' || v === 'classic') return v; } catch { /* 저장소를 못 읽으면 메모리 값 */ }
  return memory;
}
function apply(t: Theme) { if (typeof document !== 'undefined') document.documentElement.dataset.theme = t; }
export function setTheme(t: Theme) {
  memory = t;
  try { window.localStorage.setItem(KEY, t); } catch { /* 저장 실패해도 이번 접속에서는 적용 */ }
  apply(t);
  listeners.forEach(l => l());
}
export function initTheme() { apply(getTheme()); }
export function useTheme(): Theme {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, getTheme, () => 'classic' as Theme);
}
