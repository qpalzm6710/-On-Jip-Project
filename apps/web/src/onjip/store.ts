// 이 기기(브라우저)에만 저장하는 시온 화면 상태: 개인정보 동의·알림 수신 선택·서버에 아직 필드가 없는 주거 정보.
// 동의·알림 선택은 서버에도 기록한다(POST /api/v1/consents, D-050). 여기 값은 화면 전환을 빠르게 하려는 사본이다.
// localStorage는 막혀 있을 수 있으므로 모든 읽기·쓰기를 try/catch로 감싸고, 실패하면 메모리 값만 쓴다.
import type { EraCode } from './era';
import type { InfoKey } from './info';
// 동의 문서와 그 버전은 서버가 준다(GET /api/v1/consent-document, D-060). 이 값은 시험과 표시용 기본값이다.
export const CONSENT_VERSION = 'draft-2';
export type NotifyChoice = 'yes' | 'no';
export type UseMode = 'comfort' | 'saving';
export type GoalSource = 'initial' | 'keep' | 'save' | 'adjust' | 'custom'; // 목표를 정한 방식(월별 기록용)
export type GoalRecord = { goal: number; source: GoalSource; actualWon: number | null; confirmedAt: string }; // actualWon: 사용자가 알려 준 그 달 실제 요금(모르면 null)
export type GoalKind = 'save' | 'limit'; // save = 지난달보다 아끼기, limit = 정해둔 금액 넘지 않기
export type BuiltBand = 'before_1990' | '1990s' | '2000s' | '2010s' | '2020s' | 'unknown';
export type TopFloor = 'yes' | 'no' | 'unknown';
export type WindowType = 'single' | 'double' | 'other' | 'unknown';
export type CoolingKind = 'wall' | 'stand' | 'system' | 'other' | 'unknown';
export type FloorBand = 'low' | 'mid' | 'high' | 'unknown';
// 숨숨이의 방(채팅 온보딩)에서 받은 답. 이 기기에만 저장하고 서버로 보내지 않는다. 홈의 추천에는 아직 연결하지 않았다(나중에 연결할 때 쓰는 원자료).
export type OnboardLocal = { worry: 'hot' | 'bill' | 'unsure' | 'custom' | null; help: 'cool' | 'save' | 'vent' | 'all' | 'custom' | null; habit: 'ac' | 'fan' | 'window' | 'mix' | 'custom' | null; notes?: Partial<Record<'worry' | 'help' | 'habit', string>> }; // custom = 직접 쓴 답(notes에 글). 서버로 보내지 않고 추천에도 쓰지 않는다

export type OnjipLocal = {
  consentVersion: string | null;
  consentAt: string | null;
  notify: NotifyChoice | null;
  notifyAt: string | null;
  prefsPending: boolean; // 튜토리얼을 막 마쳐서 '알림·환기 시작 온도' 설정 화면을 아직 거치지 않았는지. 튜토리얼에서 알림을 골랐어도 이 화면은 꼭 한 번 보여 준다(이미 쓰던 사람은 해당 없음)
  builtBand: BuiltBand | null; // 서버에 필드 없음(건축연도)
  floorBand: FloorBand | null; // 서버 floor는 숫자라 구간을 임의 숫자로 바꾸지 않는다
  eraCode: EraCode | null; // 연식 구간(A~E). 입력한 준공연도에서 나눈 것이거나, 연도는 모르고 구간만 고른 값. 모르면 null
  builtYear: number | null; // 준공연도(입력). 서버 가구의 built_year 로도 보낸다(D-068). 연결한 건물이 있으면 서버는 건물의 사용승인연도를 먼저 쓴다
  topFloor: TopFloor | null; // 최상층 여부(입력). 서버 가구의 is_top_floor 로도 보낸다(D-068). 연결한 건물이 있으면 서버는 건물 층수로 계산한다
  windowType: WindowType | null; // 창문 유형. 서버 필드 없음
  coolingKind: CoolingKind | null; // 에어컨 유형. 서버 필드 없음(소비전력 cooling_power_w만 있다)
  useMode: UseMode | null; // 사용 모드(이 기기에만 저장)
  savingGoalWon: number | null; // 이번 달 전기요금 목표 금액(원). 서비스의 기준값이며 필수로 받는다(필드 이름은 이전 버전 호환용)
  goalMonth: string | null; // 목표를 정한 달 'YYYY-MM'. 달이 바뀌면 다시 정하도록 권한다
  goalHistory: Record<string, GoalRecord>; // 달('YYYY-MM')별 목표 기록. 새 달 목표를 정해도 이전 달 기록은 지우지 않는다(이 기기에만 저장)
  resetSkipMonth: string | null; // 이 달에 '나중에 정하기'를 골랐으면 그 달에는 다시 묻지 않는다
  goalKind: GoalKind | null; // 목표 방식(이 기기에만 저장). 지난달 요금을 모르면 limit
  lastMonthBillWon: number | null; // 지난달 전기요금(원, 선택 입력). 입력한 값만 쓰고, 없으면 비교하지 않는다
  interests: InfoKey[] | null; // 관심 정보. null = 아직 고르지 않음, [] = 건너뜀
  tour: 'pending' | 'done' | null; // 서비스 이용 가이드(스포트라이트 투어). 가입 직후 한 번만 자동으로 보이고, 건너뛰거나 끝내면 'done'
  onboard: OnboardLocal | null; // 숨숨이의 방에서 답한 고민·원하는 도움·냉방 습관(이 기기에만 저장)
};
const KEY = 'onjip.local.v1';
const empty: OnjipLocal = { consentVersion: null, consentAt: null, notify: null, notifyAt: null, prefsPending: false, builtBand: null, floorBand: null, eraCode: null, builtYear: null, topFloor: null, windowType: null, coolingKind: null, useMode: null, savingGoalWon: null, goalMonth: null, goalHistory: {}, resetSkipMonth: null, goalKind: null, lastMonthBillWon: null, interests: null, tour: null, onboard: null };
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
