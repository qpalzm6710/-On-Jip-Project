// 이 기기(브라우저)에만 저장하는 온집 화면 상태: 개인정보 동의·알림 수신 선택·서버에 아직 필드가 없는 주거 정보.
// 동의·알림 선택은 서버에도 기록한다(POST /api/v1/consents, D-050). 여기 값은 화면 전환을 빠르게 하려는 사본이다.
// localStorage는 막혀 있을 수 있으므로 모든 읽기·쓰기를 try/catch로 감싸고, 실패하면 메모리 값만 쓴다.
import type { InfoKey } from './info';
// 동의 문서와 그 버전은 서버가 준다(GET /api/v1/consent-document, D-060). 이 값은 시험과 표시용 기본값이다.
export const CONSENT_VERSION = 'draft-2';
export type NotifyChoice = 'yes' | 'no';
export type UseMode = 'comfort' | 'saving';
export type BuiltBand = 'before_1990' | '1990s' | '2000s' | '2010s' | '2020s' | 'unknown';
export type FloorBand = 'low' | 'mid' | 'high' | 'unknown';

export type OnjipLocal = {
  consentVersion: string | null;
  consentAt: string | null;
  notify: NotifyChoice | null;
  notifyAt: string | null;
  builtBand: BuiltBand | null; // 서버에 필드 없음(건축연도)
  floorBand: FloorBand | null; // 서버 floor는 숫자라 구간을 임의 숫자로 바꾸지 않는다
  useMode: UseMode | null; // 사용 모드(이 기기에만 저장)
  savingGoalWon: number | null; // 이번 달 전기요금 목표 금액(원). 서비스의 기준값이며 필수로 받는다(필드 이름은 이전 버전 호환용)
  goalMonth: string | null; // 목표를 정한 달 'YYYY-MM'. 달이 바뀌면 다시 정하도록 권한다
  lastMonthBillWon: number | null; // 지난달 전기요금(원, 선택 입력). 입력한 값만 쓰고, 없으면 비교하지 않는다
  interests: InfoKey[] | null; // 관심 정보. null = 아직 고르지 않음, [] = 건너뜀
};
const KEY = 'onjip.local.v1';
const empty: OnjipLocal = { consentVersion: null, consentAt: null, notify: null, notifyAt: null, builtBand: null, floorBand: null, useMode: null, savingGoalWon: null, goalMonth: null, lastMonthBillWon: null, interests: null };
let memory: OnjipLocal = empty;

export function readLocal(): OnjipLocal {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) memory = { ...empty, ...(JSON.parse(raw) as Partial<OnjipLocal>) };
  } catch { /* 저장소를 못 읽으면 메모리 값 */ }
  return memory;
}
export function writeLocal(patch: Partial<OnjipLocal>): OnjipLocal {
  memory = { ...readLocal(), ...patch };
  try { window.localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* 메모리 값만 유지 */ }
  return memory;
}
export const clearLocal = () => { memory = empty; try { window.localStorage.removeItem(KEY); } catch { /* 무시 */ } };
// 이 기기에 동의 기록이 있는가. 지금 문서의 버전과 맞는지는 시작 화면이 서버 기록과 대조한다(D-050·D-060).
export const hasConsent = (s: OnjipLocal = readLocal()) => !!s.consentVersion && !!s.consentAt;
