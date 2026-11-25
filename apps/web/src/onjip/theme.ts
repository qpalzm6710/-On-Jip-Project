// 화면 디자인 전환: 'classic'(기존 아이보리·초록) / 'dash'(대시보드 스타일) / 'warm'(따뜻한 미니멀: 아이보리·세이지, 홈과 기록 달력). 이 기기에만 저장한다.
// 각 디자인은 <html data-theme="…">로 색 토큰을 바꾸고(styles/dash.css, styles/warm.css), 홈은 DashHome / WarmHome이 맡는다. 데이터와 규칙은 같다.
import { useSyncExternalStore } from 'react';

export type Theme = 'classic' | 'dash' | 'warm' | 'mono';
export const THEMES: Theme[] = ['classic', 'dash', 'warm', 'mono'];
/** 따뜻한 미니멀과 같은 화면 구성을 쓰는 디자인(warm, mono). mono 는 같은 화면에 스마트홈 스킨(styles/mono.css)을 입힌 것이다. */
export const isWarmFamily = (t: Theme) => t === 'warm' || t === 'mono';
const KEY = 'onjip.theme.v1';
let memory: Theme = 'classic';
const listeners = new Set<() => void>();

export function getTheme(): Theme {
  try { const v = window.localStorage.getItem(KEY); if (v === 'dash' || v === 'classic' || v === 'warm' || v === 'mono') return v; } catch { /* 저장소를 못 읽으면 메모리 값 */ }
  return memory;
}
function apply(t: Theme) {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  el.dataset.theme = t === 'mono' ? 'warm' : t; // mono 는 warm 화면 구성 위에 스킨만 더한다
  if (t === 'mono') el.dataset.skin = 'mono'; else delete el.dataset.skin;
}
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
