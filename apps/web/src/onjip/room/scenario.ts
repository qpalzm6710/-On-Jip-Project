// 숨숨이의 방(채팅 온보딩) 시나리오. 대화·선택지·방의 변화를 모두 이 데이터에서 읽는다. 화면 코드는 이 목록을 순서대로 돌릴 뿐이다.
// 저장은 기존 우리 집 정보(/setup)와 같은 곳에 한다: 서버 가구(POST /api/v1/households)·이 기기 저장(store.ts)·이용 모드(saveMode). 새 API는 없다.
import type { HeatingType, HouseholdIn, HousingType, RegionOut, WindowDirection, YesNoUnknown } from '../../contracts';
import { ERAS, type EraCode } from '../era';
import type { NotifyChoice, OnboardLocal, TopFloor } from '../store';

export type Mood = 'happy' | 'hot' | 'worry' | 'curious' | 'window' | 'cheer';
export type ObjectKey = 'fan' | 'house' | 'calendar' | 'building' | 'aircon' | 'piggy' | 'bell' | 'garland';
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

type Option<V> = { value: V; label: string; mood?: Mood; reply: string[] | ((a: Answers) => string[]) };
type Base = {
  id: AnswerKey; label: string; // label: 진행 표시와 화면 낭독에 쓰는 이름
  say: string[] | ((a: Answers) => string[]); // 숨숨이가 하는 말. 한 번에 한 줄씩 나오고, 화면을 누르면 다음 줄로 넘어간다. 앞의 답에 따라 달라지면 함수
  hint?: string; // 질문 아래에 작게 붙는 설명(왜 묻는지 등). 대사가 아니라 읽지 않아도 되는 것
  mood: Mood; show?: ObjectKey[]; // 이 단계부터 방에 나타나는 물건(뒤로 가면 다시 사라진다)
  sun?: (a: Answers) => Sun; when?: (a: Answers) => boolean;
};
export type ChoiceStep = Base & { kind: 'choice'; columns: 1 | 2; options: Option<string>[]; free?: { placeholder: string; reply: string[] } }; // free: 직접 입력하기(서버에 보낼 값이 아닌 질문에만)
export type DongStep = Base & { kind: 'dong'; reply: string[] };
export type FloorStep = Base & { kind: 'floor'; reply: (top: TopFloor) => string[] };
export type MoneyStep = Base & { kind: 'money'; field: 'bill' | 'goal'; unit: string; placeholder: string; fieldLabel: string; reply: (a: Answers) => string[] };
export type DirStep = Base & { kind: 'dir'; reply: (d: WindowDirection | 'unknown') => string[] };
export type Step = ChoiceStep | DongStep | FloorStep | MoneyStep | DirStep;
export const sayOf = (s: Step, a: Answers): string[] => (typeof s.say === 'function' ? s.say(a) : s.say);

const ERA_LABEL = Object.fromEntries(ERAS.map(e => [e.code, e.label])) as Record<EraCode, string>;
const DIR_NAME: Record<WindowDirection, string> = { N: '북', NE: '북동', E: '동', SE: '남동', S: '남', SW: '남서', W: '서', NW: '북서' };
export const DIRECTIONS = (Object.keys(DIR_NAME) as WindowDirection[]).map(v => ({ value: v, label: `${DIR_NAME[v]}향` }));
const DIR_REPLY = ['알겠어! 햇빛이 들어오는 시간도 고려해서 알려줄게.'];
const sunOf = (d: WindowDirection | 'unknown' | undefined): Sun => !d || d === 'unknown' ? 'none' : d === 'E' || d === 'NE' ? 'E' : d === 'W' || d === 'NW' ? 'W' : d === 'N' ? 'N' : 'S';

export const STEPS: Step[] = [
  // 01 첫 만남
  { id: 'intro', label: '시작', kind: 'choice', columns: 2, mood: 'happy', say: ['안녕! 나는 숨숨이야! 🏠', '올여름, 네 집에서 더 쾌적하게 지낼 수 있도록 도와줄게!'], options: [
    { value: 'go', label: '좋아! 같이 알아보자', mood: 'cheer', reply: [] },
    { value: 'ask', label: '어떤 도움을 받을 수 있어?', mood: 'curious', reply: ['시원하게 지내는 방법부터 전기요금 절약, 환기하기 좋은 시간까지 알려줄 수 있어!'] },
  ] },
  { id: 'help', label: '원하는 도움', kind: 'choice', columns: 2, mood: 'happy', free: { placeholder: '받고 싶은 도움을 적어 줘', reply: ['좋아! 네가 원하는 걸 기억해 둘게. 😊', '그럼 네 집에 딱 맞는 방법을 찾아보자!'] }, say: ['먼저, 어떤 도움이 가장 필요해?'], options: [
    { value: 'cool', label: '더 시원하게', reply: ['좋아! 네가 원하는 걸 기억해 둘게. 😊', '그럼 네 집에 딱 맞는 방법을 찾아보자!'] },
    { value: 'save', label: '전기요금 아끼기', reply: ['좋아! 네가 원하는 걸 기억해 둘게. 😊', '그럼 네 집에 딱 맞는 방법을 찾아보자!'] },
    { value: 'vent', label: '환기 시간 알아보기', mood: 'window', reply: ['좋아! 네가 원하는 걸 기억해 둘게. 😊', '그럼 네 집에 딱 맞는 방법을 찾아보자!'] },
    { value: 'all', label: '전부 궁금해!', mood: 'cheer', reply: ['좋아! 네가 원하는 걸 기억해 둘게. 😊', '그럼 네 집에 딱 맞는 방법을 찾아보자!'] },
  ] },
  // 동네는 시나리오 문안에는 없지만 가까운 관측소 날씨를 찾는 데 필요한 값이라 넣었다(모르면 '잘 모르겠어요').
  { id: 'dong', label: '동네', kind: 'dong', mood: 'curious', say: ['그런데 어느 동네에 살아?'], hint: '가까운 관측소 날씨를 찾는 데만 써요. 상세 주소는 묻지 않아요.', reply: ['그 동네 날씨를 살펴볼게!'] },
  // 02 주거 유형 (오피스텔·모르겠어는 서버 선택지라 함께 둔다)
  { id: 'housing', label: '집 유형', kind: 'choice', columns: 2, mood: 'curious', show: ['house'], say: ['집의 형태에 따라서도 열이 머무는 방식이 조금씩 달라!', '너는 어떤 집에 살고 있어?'], options: [
    { value: 'apartment', label: '아파트', reply: ['알겠어! 네 집의 특징을 하나씩 알아가 볼게.'] },
    { value: 'row_multiplex', label: '빌라 / 다세대', reply: ['알겠어! 네 집의 특징을 하나씩 알아가 볼게.'] },
    { value: 'detached', label: '단독주택', reply: ['알겠어! 네 집의 특징을 하나씩 알아가 볼게.'] },
    { value: 'officetel', label: '오피스텔', reply: ['알겠어! 네 집의 특징을 하나씩 알아가 볼게.'] },
    { value: 'other', label: '기타', reply: ['알겠어! 네 집의 특징을 하나씩 알아가 볼게.'] },
    { value: 'unknown', label: '잘 모르겠어', reply: ['괜찮아! 이것도 나중에 알려 줘도 돼.'] },
  ] },
  // 03 준공연도
  { id: 'era', label: '준공연도', kind: 'choice', columns: 2, mood: 'curious', show: ['calendar'], say: ['집이 지어진 시기에 따라 단열이나 열이 전달되는 특성이 다를 수 있어!', '혹시 네 집이 언제 지어졌는지 알고 있어?'],
    options: [...ERAS.map(e => ({ value: e.code as string, label: e.label, reply: ['좋아! 이 정보도 네 집의 여름 환경을 알아보는 데 참고할게.'] })),
      { value: 'unknown', label: '잘 모르겠어', reply: ['괜찮아! 모르는 건 건너뛰어도 돼. 😊'] }] },
  // 04 층수
  { id: 'floor', label: '층수', kind: 'floor', mood: 'curious', show: ['building'], say: ['집이 몇 층에 있는지도 여름철 더위에 영향을 줄 수 있어! ☀️', '특히 꼭대기 층은 지붕의 열이 영향을 주기도 하거든.', '너는 몇 층에 살고 있어?'],
    reply: top => top === 'yes' ? ['오! 최상층이구나. 지붕에서 전달되는 열도 고려해 볼게!'] : top === 'no' ? ['좋아! 네가 사는 층도 참고해서 알아볼게.'] : ['괜찮아! 이 정보는 나중에 알려줘도 돼.'] },
  // 05 창문 방향 (8방향 모두 받는다)
  { id: 'dir', label: '창문 방향', kind: 'dir', mood: 'window', sun: a => sunOf(a.dir), say: ['창문 방향에 따라 햇빛이 들어오는 시간도 달라져! 🌤️', '햇빛이 강하게 들어오는 시간에는 집이 더워질 수도 있어.', '네 집 창문은 어느 방향을 향하고 있어?'],
    reply: d => d === 'unknown' ? ['괜찮아! 창문 방향은 몰라도 시작할 수 있어.'] : DIR_REPLY },
  // 06 냉방 습관
  { id: 'habit', label: '냉방 습관', kind: 'choice', columns: 2, mood: 'hot', show: ['fan'], sun: a => sunOf(a.dir), free: { placeholder: '평소 어떻게 지내는지 적어 줘', reply: ['좋아! 네 생활 습관에 맞는 방법을 찾아볼게.'] }, say: ['사람마다 더위를 식히는 방법도 다르잖아!', '평소에는 어떤 방법을 주로 사용해?'], options: [
    { value: 'ac', label: '에어컨', reply: ['좋아! 네 생활 습관에 맞는 방법을 찾아볼게.'] },
    { value: 'fan', label: '선풍기', reply: ['좋아! 네 생활 습관에 맞는 방법을 찾아볼게.'] },
    { value: 'window', label: '창문 열기', mood: 'window', reply: ['좋아! 네 생활 습관에 맞는 방법을 찾아볼게.'] },
    { value: 'mix', label: '여러 방법을 함께', reply: ['좋아! 네 생활 습관에 맞는 방법을 찾아볼게.'] },
  ] },
  // 에어컨 유무는 서버가 냉방을 권할지 가르는 값이라 따로 묻는다. 에어컨을 쓴다고 답했으면 '있음'으로 보고 묻지 않는다.
  { id: 'cooling', label: '에어컨 유무', kind: 'choice', columns: 2, mood: 'curious', show: ['aircon'], when: a => a.habit !== 'ac', say: ['그런데 집에 에어컨은 있어?'], hint: '있는 집에만 냉방을 권해요.', options: [
    { value: 'yes', label: '있어요', reply: ['좋아, 켤 때를 같이 맞춰 보자.'] },
    { value: 'no', label: '없어요', reply: ['그럼 환기와 햇빛 가리기를 알려줄게.'] },
    { value: 'unknown', label: '모르겠어요', reply: ['괜찮아, 나중에 알려 줘.'] },
  ] },
  { id: 'elec', label: '전기요금 납부', kind: 'choice', columns: 2, mood: 'worry', say: ['전기요금은 따로 내?'], hint: '관리비에 들어 있는 집도 있어요.', options: [
    { value: 'yes', label: '따로 내요', reply: ['알겠어!'] },
    { value: 'no', label: '관리비 포함', reply: ['알겠어! 안내가 조금 달라져.'] },
    { value: 'unknown', label: '모르겠어요', reply: ['괜찮아, 나중에 확인해 봐.'] },
  ] },
  // 07 전기요금 목표: 정할지 → (정하면) 지난달 요금을 아는지 → 지난달 요금 → 이번 달 목표
  { id: 'goalAsk', label: '목표 설정', kind: 'choice', columns: 2, mood: 'worry', show: ['piggy'], say: ['시원하게 지내면서 전기요금도 아낄 수 있으면 좋겠지? 💰', '이번 달 전기요금 목표도 같이 정해볼까?'], options: [
    { value: 'set', label: '목표 금액 정하기', reply: [] },
    { value: 'none', label: '일단 목표 없이 시작하기', reply: ['좋아! 일단 사용하면서 천천히 정해도 돼. 😊'] },
  ] },
  { id: 'knowsBill', label: '지난달 요금', kind: 'choice', columns: 2, mood: 'worry', when: a => a.goalAsk === 'set', say: ['지난달 요금을 알고 있다면 목표를 정할 때 참고할 수 있어!'], options: [
    { value: 'yes', label: '지난달 요금을 알고 있어', reply: [] },
    { value: 'no', label: '지난달 요금을 몰라', reply: ['괜찮아! 지난달 요금을 몰라도 목표를 정할 수 있어.'] },
  ] },
  { id: 'bill', label: '지난달 요금 입력', kind: 'money', field: 'bill', mood: 'worry', when: a => a.knowsBill === 'yes', say: ['지난달에는 전기요금이 얼마 나왔어?'], unit: '원', placeholder: '예: 52000', fieldLabel: '지난달 전기요금', reply: () => [] },
  { id: 'goal', label: '이번 달 목표', kind: 'money', field: 'goal', mood: 'cheer', when: a => a.goalAsk === 'set', say: a => a.knowsBill === 'yes' ? ['그럼 이번 달에는 얼마까지 줄여보고 싶어?'] : ['이번 달에 원하는 금액을 목표로 설정해 봐!'], unit: '원', placeholder: '예: 40000', fieldLabel: '이번 달 목표 금액', reply: a => a.knowsBill === 'yes' ? ['좋아! 우리 목표를 향해 함께 노력해 보자. 💪'] : ['좋아! 이 금액을 목표로 함께 관리해 보자.'] },
  // 08 알림 설정
  { id: 'notify', label: '알림', kind: 'choice', columns: 2, mood: 'window', show: ['bell'], say: ['날씨가 너무 더워지거나 환기하기 좋은 시간이 오면 내가 알려줄 수 있어! 🌿', '필요할 때 내가 알려줄까?'], options: [
    { value: 'yes', label: '알림 받을래!', mood: 'cheer', reply: ['좋아! 필요한 순간에 알려줄게.'] },
    { value: 'no', label: '나중에 설정할래', reply: ['알겠어! 언제든 설정에서 바꿀 수 있어.'] },
  ] },
];

/** 지금 답에 따라 거치는 단계들. 앞의 답이 바뀌면 뒤의 단계가 생기거나 사라진다. */
export const activeSteps = (a: Answers): Step[] => STEPS.filter(s => !s.when || s.when(a));
/** 아직 답하지 않은 첫 단계. 다 답했으면 null(마무리 화면). */
export const currentStep = (a: Answers): Step | null => activeSteps(a).find(s => a[s.id] === undefined) ?? null;

/** 지금까지 방에 나타난 물건(마무리 화면에서는 장식까지). */
export function objectsAt(a: Answers): Set<ObjectKey> {
  const out = new Set<ObjectKey>(); const cur = currentStep(a);
  for (const s of activeSteps(a)) { if (cur && s.id === cur.id) { s.show?.forEach(k => out.add(k)); break; } s.show?.forEach(k => out.add(k)); }
  if (!cur) out.add('garland');
  if (a.worry === 'hot') out.add('fan');
  return out;
}
export const sunAt = (a: Answers): Sun => sunOf(a.dir);
export function moodOf(a: Answers, reply: { mood?: Mood } | null): Mood {
  if (reply?.mood) return reply.mood;
  const s = currentStep(a); return s ? s.mood : 'cheer';
}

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
    household: { dong_code: dong, housing_type: a.housing ?? 'unknown', has_cooling: cooling, heating_type: heating, pays_electricity_separately: a.elec ?? 'unknown', floor: a.floor?.n ?? null, window_direction: a.dir && a.dir !== 'unknown' ? a.dir : null, building_id: null },
    era: a.era && a.era !== 'unknown' ? a.era : null, top: a.floor?.top ?? null,
    onboard: { worry: kindOf(a.worry), help: kindOf(a.help), habit: kindOf(a.habit), ...(notes(a) ? { notes: notes(a) } : {}) },
    mode: goal !== null ? 'saving' : 'comfort', goal, bill, kind: goal === null ? null : bill !== null ? 'save' : 'limit', notify: a.notify ?? null,
  };
}
