// 홈에서 고를 수 있는 정보 5가지. 관심 정보(이 기기에 저장)가 홈의 표시 순서와 강조를 정한다.
import type { IconName } from '../components/Icon';

export type InfoKey = 'indoor' | 'ventilation' | 'cooling' | 'weather' | 'alerts';
export const INFO: { key: InfoKey; title: string; desc: string; icon: IconName }[] = [
  { key: 'indoor', title: '실내 온도', desc: '시간대별 변화', icon: 'thermometer' },
  { key: 'ventilation', title: '환기 정보', desc: '창문 열기 좋은 때', icon: 'window' },
  { key: 'cooling', title: '냉방 정보', desc: '에어컨이 필요한 때', icon: 'fan' },
  { key: 'weather', title: '날씨 정보', desc: '바깥 기온과 습도', icon: 'cloud' },
  { key: 'alerts', title: '알림 설정', desc: '받고 싶은 알림 고르기', icon: 'bell' },
];
export const isInfoKey = (v: string | undefined): v is InfoKey => INFO.some(i => i.key === v);
/** 아무것도 고르지 않았을 때 홈에 먼저 보이는 기본 정보 */
export const DEFAULT_PICKS: InfoKey[] = ['indoor', 'cooling'];
/** 선택한 정보(고른 순서 아닌 기본 순서)가 앞, 나머지가 뒤. */
export function splitInfo(picks: InfoKey[] | null | undefined) {
  const chosen = picks && picks.length ? picks : DEFAULT_PICKS;
  return { picked: INFO.filter(i => chosen.includes(i.key)), rest: INFO.filter(i => !chosen.includes(i.key)) };
}
