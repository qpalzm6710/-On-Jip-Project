// 숨숨이 꾸미기의 자료. 출석 보상으로 받는 '소품', 해금 조건, 소품이 나오는 상황이 모두 여기 있어서, 보상을 바꾸려면 이 표만 고치면 된다.
// 방향: 방·가구·정원은 꾸미지 않는다. 소품은 숨숨이(집)에게 달리고, 사용자가 하나하나 끼우지 않는다.
//   받은 소품은 '상황'(평상시·환기·폭염·비)이 되면 저절로 나타나 그 상황에 맞게 움직인다(바람개비는 환기 때 돌고, 차양은 폭염에 펼쳐진다).
//   어느 상황에 쓸지는 소품마다 기본값이 정해져 있고, 사용자가 꾸미기 화면에서 바꿀 수 있다.
// 날씨가 정하는 숨숨이의 기본 모습(sumsumKind.ts)은 건드리지 않는다. 소품은 그 위에 얹기만 한다.
import type { SumsumKind } from '../sumsumKind';

/** 소품이 붙는 자리. 자리마다 하나라서 함께 달려도 겹치지 않는다. */
export type Slot = 'roof' | 'chimney' | 'eave' | 'top' | 'shade' | 'unit';
export type Situation = 'normal' | 'vent' | 'block' | 'cooling' | 'heat' | 'rain';
export type PoseId = 'clear' | 'melt' | 'fan' | 'window' | 'noinfo' | 'rain' | 'curtain';

/** 꾸미기 화면에서 보는 여섯 가지 상황과, 그때 보여 주는 숨숨이 자세. 더운 날은 세 단계(열기 유입 차단·필수 냉방·폭염 주의)로 나눈다. */
export const SITUATIONS: { id: Situation; label: string; pose: PoseId; note: string }[] = [
  { id: 'normal', label: '평상시', pose: 'clear', note: '맑고 무난한 날의 숨숨이예요.' },
  { id: 'vent', label: '환기', pose: 'window', note: '창문을 열고 바람을 쐬는 숨숨이예요.' },
  { id: 'block', label: '열기 차단', pose: 'curtain', note: '커튼을 쳐서 열기를 막는 숨숨이예요.' },
  { id: 'cooling', label: '필수 냉방', pose: 'fan', note: '선풍기를 쐬며 냉방이 필요한 숨숨이예요.' },
  { id: 'heat', label: '폭염 주의', pose: 'melt', note: '더위에 녹아내린 숨숨이예요.' },
  { id: 'rain', label: '비', pose: 'rain', note: '우산을 쓰고 비를 맞는 숨숨이예요.' },
];
export const POSE_OF: Record<Situation, PoseId> = { normal: 'clear', vent: 'window', block: 'curtain', cooling: 'fan', heat: 'melt', rain: 'rain' };
/** 홈의 숨숨이 모션(SumsumKind) → 상황. 정보 없음은 평상시로 본다. */
export const SITUATION_OF_KIND: Record<SumsumKind, Situation> = { melt: 'heat', fan: 'cooling', curtain: 'block', window: 'vent', rain: 'rain', storm: 'rain', noinfo: 'normal', wave: 'normal', talk: 'normal' };

/** 보상 조건. total = 누적 출석 N일, streak = 연속 출석 N일, activity = 서비스 활동 N번(활동은 closet/store.ts 의 bumpActivity 로 쌓는다). */
export type ActivityKey = 'feel' | 'vent' | 'report' | 'goal' | 'goalMonth';
export type Cond = { type: 'streak'; n: number } | { type: 'total'; n: number } | { type: 'activity'; key: ActivityKey; n: number };
/** 아직 앱 기능과 이어지지 않은 활동. 조건은 보이되 '준비 중'으로 표시하고, 해금하지 않는다. */
export const WIRED_ACTIVITIES: ActivityKey[] = [];

export type Item = {
  id: string; slot: Slot; name: string;
  note: string; // 어디에 어떻게 달리는지
  show: string; // 어떤 상황에서 어떻게 움직이는지
  meaning: string; // 우리 서비스의 어떤 가치와 이어지는지
  cond: Cond;
  special?: boolean; // 7일 여정을 끝낼 때 받는 특별 보상
  when: Situation[]; // 기본으로 나오는 상황(사용자가 바꿀 수 있다)
};

/** 받는 순서대로. 7·14·21일은 7일 여정이 끝나는 날이라 특별 보상이다. 지금은 임시로 그린 그림이다(점토풍 이미지가 오면 바꾼다). */
const ALL: Situation[] = ['normal', 'vent', 'block', 'cooling', 'heat', 'rain'];
export const ITEMS: Item[] = [
  { id: 'sprout', slot: 'top', name: '지붕 새싹', note: '집 옆 땅에 작은 새싹이 심겨 있어요', show: '평소엔 살랑살랑, 비 오면 쑥 자라 꽃이 피고, 더우면 축 처져요', meaning: '초록 지붕은 집을 시원하게 해 줘요', cond: { type: 'total', n: 3 }, when: ALL },
  { id: 'awning', slot: 'eave', name: '줄무늬 차양', note: '지붕 아랫단에 줄무늬 차양이 말려 있어요', show: '열기를 막을 때 차양이 사르르 펼쳐져요', meaning: '햇빛과 열기를 집 안에 들이기 전에 먼저 막아요', cond: { type: 'total', n: 4 }, when: ['block'] },
  { id: 'ice', slot: 'roof', name: '얼음 조각', note: '지붕 위에 얼음 조각이 놓여 있어요', show: '더울 때 사르르 녹으며 물방울이 똑똑 떨어져요', meaning: '더운 날 집을 식히는 쿨링을 떠올리게 해요', cond: { type: 'total', n: 5 }, when: ['heat'] },
  { id: 'parasol', slot: 'shade', name: '수박 파라솔', note: '지붕 꼭대기에 수박 파라솔이 꽂혀 머리 위로 펼쳐져 있어요', show: '폭염에 시원한 그늘을 만들어 줘요', meaning: '직사광선을 먼저 막는 폭염 대응이에요', cond: { type: 'total', n: 7 }, special: true, when: ['heat'] },
  { id: 'aircon', slot: 'unit', name: '눈송이 에어컨', note: '머리 위에 작은 에어컨이 둥실 떠 있어요', show: '냉방이 필요할 때 눈송이 바람이 솔솔 내려와요', meaning: '더위가 심한 날 참지 말고 시원하게 지내자는 신호예요', cond: { type: 'total', n: 8 }, when: ['cooling'] },
  { id: 'chime', slot: 'eave', name: '물고기 풍경', note: '열어 둔 창문에 종과 물고기 풍경이 달려 있어요', show: '바람이 부는 환기 때 딸랑딸랑 흔들려요', meaning: '바람이 통하는 환기 타이밍을 귀로 알려 줘요', cond: { type: 'total', n: 10 }, when: ['vent'] },
  { id: 'sparrow', slot: 'chimney', name: '굴뚝 참새', note: '굴뚝 위에 참새가 앉아 있어요', show: '평소엔 콩콩 뛰고 눈을 깜빡여요', meaning: '숨숨이네 집에 놀러 온 반가운 친구예요', cond: { type: 'total', n: 14 }, special: true, when: ['normal'] },
  { id: 'snail', slot: 'roof', name: '지붕 달팽이', note: '지붕 위에 달팽이가 놀러 와요', show: '비 오는 날 느릿느릿 지붕을 기어 다녀요', meaning: '비 오는 날엔 창문을 닫고 천천히 쉬어 가요', cond: { type: 'total', n: 21 }, special: true, when: ['rain'] },
];

export const itemKey = (i: Pick<Item, 'slot' | 'id'>) => `${i.slot}:${i.id}`;
export const findItem = (slot: Slot, id: string) => ITEMS.find(i => i.slot === slot && i.id === id);
/** 출석으로 받는 소품, 받는 순서대로 */
export const PROPS_LIST: Item[] = ITEMS;

export function condText(c: Cond): string {
  if (c.type === 'streak') return `${c.n}일 연속 출석하면 받아요`;
  if (c.type === 'total') return `누적 ${c.n}일째에 받아요`;
  const label: Record<ActivityKey, string> = { feel: '체감 온도를', vent: '환기 알림을', report: '월간 리포트를', goal: '목표를', goalMonth: '이번 달 목표를' };
  const verb: Record<ActivityKey, string> = { feel: '기록하면', vent: '따르면', report: '확인하면', goal: '지키면', goalMonth: '달성하면' };
  return `${label[c.key]} ${c.n}번 ${verb[c.key]} 받아요${WIRED_ACTIVITIES.includes(c.key) ? '' : ' (이 활동은 아직 앱과 이어지지 않았어요)'}`;
}
