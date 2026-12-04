// 숨숨이의 방(채팅 온보딩) 시나리오. 대화·선택지·방의 변화를 모두 이 데이터에서 읽는다. 화면 코드는 이 목록을 순서대로 돌릴 뿐이다.
// 저장은 기존 우리 집 정보(/setup)와 같은 곳에 한다: 서버 가구(POST /api/v1/households)·이 기기 저장(store.ts)·이용 모드(saveMode). 새 API는 없다.
// 같은 종류의 질문은 한 화면에 묶고(집 유형+준공연도, 층+창문 방향, 냉방 습관+에어컨+전기요금, 목표), 네 장(시작 · 우리 집 · 생활과 요금 · 알림)으로 나눠 이야기처럼 이어 간다.
import type { HeatingType, HouseholdIn, HousingType, RegionOut, WindowDirection, YesNoUnknown } from '../../contracts';
import { ERAS, type EraCode } from '../era';
import type { NotifyChoice, OnboardLocal, TopFloor } from '../store';

export type Sun = 'none' | 'E' | 'S' | 'W' | 'N';

export type Custom = { custom: string }; // 선택지 대신 직접 쓴 답
export type Worry = Exclude<NonNullable<OnboardLocal['worry']>, 'custom'> | Custom;
export type Help = Exclude<NonNullable<OnboardLocal['help']>, 'custom'> | Custom;
export type Habit = Exclude<NonNullable<OnboardLocal['habit']>, 'custom'> | Custom;

export type Answers = {
  intro?: 'go' | 'ask'; worry?: Worry; help?: Help; dong?: RegionOut | 'unknown'; housing?: HousingType; era?: EraCode | 'unknown';
  floor?: { top: TopFloor; n: number | null }; dir?: WindowDirection | 'unknown'; habit?: Habit; cooling?: YesNoUnknown; elec?: YesNoUnknown;
  knowsBill?: 'yes' | 'no'; bill?: number; goalAsk?: 'set' | 'none'; goal?: number | null; notify?: NotifyChoice;
};
export type AnswerKey = keyof Answers;

/** 이야기의 네 장. 화면 위쪽에 '2/4장 · 우리 집'처럼 보인다. */
export const CHAPTERS = [{ id: 'start', label: '시작' }, { id: 'home', label: '우리 집' }, { id: 'life', label: '생활과 요금' }, { id: 'alarm', label: '알림' }] as const;

type Option<V> = { value: V; label: string; reply: string[] | ((a: Answers) => string[]) };
type Base = {
  id: AnswerKey; label: string; // label: 화면 낭독에 쓰는 이름
  chapter: 0 | 1 | 2 | 3; // CHAPTERS 의 몇 번째 장인지
  keys?: AnswerKey[]; // 한 화면에서 함께 정하는 답들(묶은 질문). 없으면 id 하나
  req?: AnswerKey[]; // 이 답들이 모두 있어야 이 단계를 마친 것(없으면 id 하나)
  say: string[] | ((a: Answers) => string[]); // 숨숨이가 하는 말. 한 번에 한 줄씩 나오고, 화면을 누르면 다음 줄로 넘어간다
  hint?: string; // 질문 아래에 작게 붙는 설명(왜 묻는지 등). 대사가 아니라 읽지 않아도 되는 것
  sun?: (a: Answers) => Sun; when?: (a: Answers) => boolean;
};
export type ChoiceStep = Base & { kind: 'choice'; columns: 1 | 2; options: Option<string>[]; free?: { placeholder: string; reply: string[] } }; // free: 직접 입력하기(서버에 보낼 값이 아닌 질문에만)
export type DongStep = Base & { kind: 'dong'; reply: (d: RegionOut | 'unknown') => string[] };
export type HouseStep = Base & { kind: 'house'; reply: string[] }; // 집 유형 + 준공연도
export type PlaceStep = Base & { kind: 'place'; reply: (a: Answers) => string[] }; // 층 + 창문 방향
export type LifeStep = Base & { kind: 'life'; reply: string[] }; // 냉방 습관 + 에어컨 유무 + 전기요금 납부
export type GoalStep = Base & { kind: 'goal'; reply: (a: Answers) => string[] }; // 목표 정할지 + 지난달 요금 + 이번 달 목표
export type Step = ChoiceStep | DongStep | HouseStep | PlaceStep | LifeStep | GoalStep;
/** 처음 등장할 때 숨숨이 옆 말풍선에 뜨는 인사 */
export const GREETING = ['안녕하세요.', '저는 숨숨이예요!'];
/** 인사 말풍선 다음, 대화방의 첫 말(인사는 대화방에 넣지 않는다) */
export const AFTER_GREETING = ['우리 집을 더 쾌적하게,\n함께 만들어볼까요?'];
export const sayOf = (s: Step, a: Answers): string[] => (typeof s.say === 'function' ? s.say(a) : s.say);
export const keysOf = (s: Step): AnswerKey[] => s.keys ?? [s.id];
export const isDone = (s: Step, a: Answers): boolean => (s.req ?? [s.id]).every(k => a[k] !== undefined);

const ERA_LABEL = Object.fromEntries(ERAS.map(e => [e.code, e.label])) as Record<EraCode, string>;
const DIR_NAME: Record<WindowDirection, string> = { N: '북', NE: '북동', E: '동', SE: '남동', S: '남', SW: '남서', W: '서', NW: '북서' };
export const DIRECTIONS = (Object.keys(DIR_NAME) as WindowDirection[]).map(v => ({ value: v, label: `${DIR_NAME[v]}향` }));
const sunOf = (d: WindowDirection | 'unknown' | undefined): Sun => !d || d === 'unknown' ? 'none' : d === 'E' || d === 'NE' ? 'E' : d === 'W' || d === 'NW' ? 'W' : d === 'N' ? 'N' : 'S';

// 집 유형(오피스텔·모르겠어는 서버 선택지라 함께 둔다)과 준공연도 선택지
export const HOUSING_OPTIONS: { value: HousingType; label: string }[] = [
  { value: 'apartment', label: '아파트' }, { value: 'row_multiplex', label: '빌라 / 다세대' }, { value: 'detached', label: '단독주택' },
  { value: 'officetel', label: '오피스텔' }, { value: 'other', label: '기타' }, { value: 'unknown', label: '잘 모르겠어요' },
];
export const ERA_OPTIONS: { value: EraCode | 'unknown'; label: string }[] = [...ERAS.map(e => ({ value: e.code as EraCode | 'unknown', label: e.label })), { value: 'unknown', label: '잘 모르겠어요' }];
export const HABIT_OPTIONS: { value: Exclude<NonNullable<OnboardLocal['habit']>, 'custom'>; label: string }[] = [
  { value: 'ac', label: '에어컨' }, { value: 'fan', label: '선풍기' }, { value: 'window', label: '창문 열기' }, { value: 'mix', label: '여러 방법을 함께' },
];
export const YNU_COOLING: { value: YesNoUnknown; label: string }[] = [{ value: 'yes', label: '있어요' }, { value: 'no', label: '없어요' }, { value: 'unknown', label: '모르겠어요' }];
export const YNU_ELEC: { value: YesNoUnknown; label: string }[] = [{ value: 'yes', label: '따로 내요' }, { value: 'no', label: '관리비 포함' }, { value: 'unknown', label: '모르겠어요' }];

const HELP_REPLY = ['좋아요!\n원하시는 걸 기억해 둘게요.'];

export const STEPS: Step[] = [
  // 1장 시작: 인사와 원하는 도움
  { id: 'help', label: '원하는 도움', chapter: 0, kind: 'choice', columns: 2, free: { placeholder: '받고 싶은 도움을 적어 주세요', reply: HELP_REPLY },
    say: ['요즘 집에서 어떤 점이\n가장 고민되나요?'], hint: '우리 집 환경과 바깥 날씨를 살펴보고\n지금 필요한 행동을 알려드릴게요.', options: [
      { value: 'cool', label: '에어컨을 언제 켜고\n꺼야 할지 모르겠어요', reply: HELP_REPLY },
      { value: 'save', label: '전기요금 부담 없이\n시원하게 지내고 싶어요', reply: HELP_REPLY },
      { value: 'vent', label: '창문을 언제\n열어야 할지 모르겠어요', reply: HELP_REPLY },
      { value: 'all', label: '날씨에 따라 우리 집을\n어떻게 관리할지 궁금해요', reply: HELP_REPLY },
    ] },
  // 2장 우리 집: 동네 → 집 유형·준공연도 → 층·창문 방향
  // 동네는 시나리오 문안에는 없지만 가까운 관측소 날씨를 찾는 데 필요한 값이라 넣었다(모르면 '잘 모르겠어요').
  { id: 'dong', label: '동네', chapter: 1, kind: 'dong', say: ['이제 집 이야기를\n해 볼까요?', '어느 동네에 사세요?'], hint: '가까운 관측소 날씨를 찾는 데만 써요. 상세 주소는 묻지 않아요.', reply: d => d === 'unknown' ? ['괜찮아요!\n동네는 나중에 알려 주셔도 돼요.'] : ['그 동네 날씨를\n살펴볼게요!'] },
  { id: 'housing', label: '집 유형과 준공연도', chapter: 1, kind: 'house', keys: ['housing', 'era'], req: ['housing', 'era'], say: ['집의 형태와 지어진 시기에 따라\n열이 머무는 방식이 달라요!', '어떤 집에 살고 계세요?'], reply: ['알겠어요!\n집의 특징을 하나씩 알아볼게요.'] },
  // 창문 방향은 8방향 모두 받는다
  { id: 'floor', label: '층수와 창문 방향', chapter: 1, kind: 'place', keys: ['floor', 'dir'], req: ['floor', 'dir'], sun: a => sunOf(a.dir),
    say: ['몇 층인지, 창문이 어느 쪽인지도\n여름 더위에 영향을 줘요!', '몇 층에 사시고,\n창문은 어느 방향인가요?'],
    reply: a => a.floor?.top === 'yes' ? ['오! 최상층이시군요.\n지붕에서 전달되는 열도\n고려해 볼게요!'] : a.dir && a.dir !== 'unknown' ? ['알겠어요!\n햇빛이 들어오는 시간도\n고려해서 알려 드릴게요.'] : ['괜찮아요!\n모르는 건 나중에 알려 주셔도 돼요.'] },
  // 3장 생활과 요금: 냉방 습관·에어컨·전기요금 납부 → 목표
  // 에어컨 유무는 서버가 냉방을 권할지 가르는 값이라 따로 묻는다. 에어컨을 쓴다고 답했으면 '있음'으로 보고 묻지 않는다.
  { id: 'habit', label: '냉방 습관과 전기요금', chapter: 2, kind: 'life', keys: ['habit', 'cooling', 'elec'], req: ['habit', 'elec'], sun: a => sunOf(a.dir),
    say: ['평소 집이 더울 때\n어떻게 시원하게 보내시나요?'], reply: ['좋아요!\n생활에 맞는 방법을 찾아볼게요.'] },
  // 07 전기요금 목표: 정할지 → (정하면) 지난달 요금(알면) → 이번 달 목표
  { id: 'goalAsk', label: '전기요금 목표', chapter: 2, kind: 'goal', keys: ['goalAsk', 'knowsBill', 'bill', 'goal'], req: ['goalAsk'], sun: a => sunOf(a.dir),
    say: ['전기요금도 함께 관리해 볼까요?\n이번 달 목표 금액을 정하면,\n아끼는 방법도 알려 드려요.'],
    reply: a => a.goalAsk !== 'set' ? ['좋아요!\n일단 사용하면서 천천히 정하셔도 돼요.'] : a.knowsBill === 'yes' ? ['좋아요!\n우리 목표를 향해 함께 노력해 봐요.'] : ['좋아요!\n이 금액을 목표로 함께 관리해 봐요.'] },
  // 4장 알림
  { id: 'notify', label: '알림', chapter: 3, kind: 'choice', columns: 2, say: ['날씨가 너무 더워지거나\n환기하기 좋은 시간이 오면\n제가 알려 드릴 수 있어요!', '필요할 때 알려 드릴까요?'], options: [
    { value: 'yes', label: '알림 받을게요!', reply: ['좋아요!\n필요한 순간에 알려 드릴게요.'] },
    { value: 'no', label: '나중에 설정할게요', reply: ['알겠어요!\n언제든 설정에서 바꿀 수 있어요.'] },
  ] },
];

/** 지금 답에 따라 거치는 단계들. 앞의 답이 바뀌면 뒤의 단계가 생기거나 사라진다. */
export const activeSteps = (a: Answers): Step[] => STEPS.filter(s => !s.when || s.when(a));
/** 아직 마치지 않은 첫 단계. 다 마쳤으면 null(마무리 화면). */
export const currentStep = (a: Answers): Step | null => activeSteps(a).find(s => !isDone(s, a)) ?? null;
/** 마지막으로 마친 단계(뒤로 가기가 이 단계를 되돌린다). */
export const lastDone = (a: Answers): Step | undefined => activeSteps(a).filter(s => isDone(s, a)).at(-1);
/** 지금 단계에서 더 이상 맞지 않거나 덜 마친 답은 지운다(앞의 답을 바꾸면 뒤의 단계가 달라지므로, 옛 임시 저장에서 이어 온 경우도 같다). */
export function prune(a: Answers): Answers {
  const out: Answers = {};
  for (const s of activeSteps(a)) if (isDone(s, a)) for (const k of keysOf(s)) if (a[k] !== undefined) (out as Record<string, unknown>)[k] = a[k];
  return out;
}
/** 지금 어느 장인지(마무리 화면이면 마지막 장). */
export const chapterOf = (a: Answers): number => (currentStep(a)?.chapter ?? CHAPTERS.length - 1);

/** 방이 꾸며진 정도(0~4). 온보딩 구간이 끝날 때 한 번 올라가고, 뒤로 가면 내려간다. 대사마다 소품이 더해지지 않는다.
 *  1 주거 정보(동네·집·준공연도·층·창문 방향)를 마침 · 2 생활 습관(냉방 습관·에어컨·전기요금 납부)을 마침 · 3 목표 설정을 마침 · 4 온보딩 완료 */
export function roomStage(a: Answers): number {
  if (a.dir === undefined) return 0;
  if (a.elec === undefined) return 1;
  const goalDone = a.goalAsk !== undefined && (a.goalAsk === 'none' || a.goal !== undefined);
  if (!goalDone) return 2;
  return currentStep(a) === null ? 4 : 3;
}
export const sunAt = (a: Answers): Sun => sunOf(a.dir);

export const ERA_NAME = ERA_LABEL;

export type RoomResult = { household: HouseholdIn; era: EraCode | null; top: TopFloor | null; onboard: OnboardLocal; mode: 'saving' | 'comfort'; goal: number | null; bill: number | null; kind: 'save' | 'limit' | null; notify: NotifyChoice | null };

const kindOf = <T extends string>(v: T | Custom | undefined): T | 'custom' | null => (v === undefined ? null : typeof v === 'object' ? 'custom' : v);
const notes = (a: Answers): OnboardLocal['notes'] | undefined => {
  const out: NonNullable<OnboardLocal['notes']> = {};
  for (const k of ['worry', 'help', 'habit'] as const) { const v = a[k]; if (typeof v === 'object' && v.custom.trim()) out[k] = v.custom.trim(); }
  return Object.keys(out).length ? out : undefined;
};

/** 답을 기존 가구 저장 형식으로 바꾼다. 모르는 것은 모른다고 그대로 둔다(지어내지 않는다). */
export function resultOf(a: Answers): RoomResult {
  const dong = a.dong && a.dong !== 'unknown' ? a.dong.dong_code : null;
  const cooling: YesNoUnknown = a.habit === 'ac' ? 'yes' : a.cooling ?? 'unknown';
  const heating: HeatingType = 'unknown';
  const goal = a.goal ?? null; const bill = a.knowsBill === 'yes' ? a.bill ?? null : null;
  return {
    household: { dong_code: dong, housing_type: a.housing ?? 'unknown', has_cooling: cooling, heating_type: heating, pays_electricity_separately: a.elec ?? 'unknown', floor: a.floor?.n ?? null, window_direction: a.dir && a.dir !== 'unknown' ? a.dir : null, building_id: null,
      // 건물을 연결하지 않아도 아파트 추정에 쓰도록 준공 시기 구간과 최상층 여부를 서버에도 보낸다(D-068). 모르면 모른다고 보낸다(지어내지 않는다).
      built_year: null, built_era: a.era && a.era !== 'unknown' ? a.era : null, is_top_floor: a.floor?.top ?? 'unknown' },
    era: a.era && a.era !== 'unknown' ? a.era : null, top: a.floor?.top ?? null,
    onboard: { worry: kindOf(a.worry), help: kindOf(a.help), habit: kindOf(a.habit), ...(notes(a) ? { notes: notes(a) } : {}) },
    mode: goal !== null ? 'saving' : 'comfort', goal, bill, kind: goal === null ? null : bill !== null ? 'save' : 'limit', notify: a.notify ?? null,
  };
}
