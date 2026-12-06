// 서비스 이용 가이드(스포트라이트 투어)의 진행 상태. 화면 안에서만 쓰는 작은 저장소다.
// 가입 직후 처음 한 번만 자동으로 시작하고('pending' → 끝내면 'done'), 마이 화면에서는 원할 때 다시 볼 수 있다(replay).
import { useSyncExternalStore } from 'react';
import { api, setSampleApi } from '../../api';
import { readLocal, writeLocal } from '../store';

// sample: 가구 정보가 생기기 전(가입 직후)이라 예시 데이터로 화면을 채워 보여 주는 투어
export type TourState = { active: boolean; index: number; replay: boolean; sample: boolean };
let mockMod: typeof import('../../mock') | null = null;
let state: TourState = { active: false, index: 0, replay: false, sample: false };
const subs = new Set<() => void>();
const set = (next: TourState) => { state = next; subs.forEach(f => f()); };

/** 시작. replay=false 는 가입 직후의 첫 투어(새로고침해도 끝낼 때까지 이어진다). */
export function startTour(replay = false, sample = false): Promise<void> {
  if (!sample) { if (!replay) writeLocal({ tour: 'pending' }); set({ active: true, index: 0, replay, sample: false }); return Promise.resolve(); }
  setSampleApi(true);
  return import('../../mock').then(m => { mockMod = m; m.enterSample(); set({ active: true, index: 0, replay: false, sample: true }); });
}
export const goTour = (index: number) => set({ ...state, index });
/** 봤다는 표시를 계정에 남긴다(D-088). 다른 기기에서 다시 뜨지 않게 하려는 것이다. 실패해도(로그인 전·연결 끊김) 이 기기의 표시는 남아 있고, 다음에 계정을 읽을 때 다시 올린다. */
export const markTourSeen = () => { void api('/api/v1/account', 'PATCH', { tour_seen: true }).catch(() => {}); };
/** 건너뛰거나 끝내면 다시 자동으로 나타나지 않는다. 이 기기와 계정 양쪽에 남긴다. */
export function endTour() {
  writeLocal({ tour: 'done' });
  setSampleApi(false); mockMod?.exitSample(); mockMod = null; // 예시 자료를 끈 뒤에 계정에 남긴다(실제 서버로 가도록)
  markTourSeen();
  set({ ...state, active: false });
}
/** 아직 끝내지 않은 첫 투어가 있는가(가입 직후 홈에 들어왔을 때 이어서 보여 준다). */
export const tourPending = () => readLocal().tour === 'pending';
export const resetTour = () => { setSampleApi(false); set({ active: false, index: 0, replay: false, sample: false }); };
export const useTour = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
