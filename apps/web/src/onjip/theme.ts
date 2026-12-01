// 화면 디자인: 지금은 'mono'(글래스) 하나만 쓴다. 이전 디자인(classic·dash·warm) 코드는 남아 있지만 화면에서는 고르지 못한다.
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
  // 홈 응답이 오기 전(시작·가입·로그인 화면)에는 맑음 분위기. 홈 응답이 오면 날씨 스킨(weather.ts)이 이어받는다.
  if (!el.dataset.weather) el.dataset.weather = 'clear';
  applyMode(getMode());
}
export function setTheme(t: Theme) {
  memory = t;
  try { window.localStorage.setItem(KEY, t); } catch { /* 저장 실패해도 이번 접속에서는 적용 */ }
  apply(t);
  listeners.forEach(l => l());
}
export function initTheme() {
  apply(getTheme());
  try { // 직접 고르지 않았다면 기기의 라이트/다크 설정이 바뀔 때 따라간다
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!storedMode()) { applyMode(getMode()); modeListeners.forEach(l => l()); } });
  } catch { /* 지원하지 않으면 건너뜀 */ }
}
export function useTheme(): Theme {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, getTheme, () => 'mono' as Theme);
}

// 화면 모드: 라이트 / 다크 두 가지. 시간대에 따라 저절로 색이 바뀌지 않고, 사용자가 고르거나(마이 > 화면 모드) 고르지 않았으면 기기 설정을 따른다.
export type ColorMode = 'light' | 'dark';
const MODE_KEY = 'onjip.mode.v1';
let modeMemory: ColorMode | null = null;
const modeListeners = new Set<() => void>();
function storedMode(): ColorMode | null {
  try { const v = window.localStorage.getItem(MODE_KEY); if (v === 'light' || v === 'dark') return v; } catch { /* 저장소를 못 읽으면 메모리 값 */ }
  return modeMemory;
}
function systemMode(): ColorMode {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch { return 'light'; }
}
export function getMode(): ColorMode { return storedMode() ?? systemMode(); }
function applyMode(m: ColorMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.mode = m;
}
export function setMode(m: ColorMode) {
  modeMemory = m;
  try { window.localStorage.setItem(MODE_KEY, m); } catch { /* 저장 실패해도 이번 접속에서는 적용 */ }
  applyMode(m);
  modeListeners.forEach(l => l());
}
export function useMode(): ColorMode {
  return useSyncExternalStore(cb => { modeListeners.add(cb); return () => { modeListeners.delete(cb); }; }, getMode, () => 'light' as ColorMode);
}
