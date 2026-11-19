// 오늘의 냉방 안내를 한 줄로 설명하는 이유. 서버가 준 이유 코드를 짧은 말로 바꿀 뿐, 새 판단이나 기준 숫자를 만들지 않는다.
import type { HomeResponse } from '../contracts';

const REASONS: [string, string][] = [
  ['DEMO_HEAT_ALERT', '시연용 폭염 상황이에요'],
  ['HEAT_RISK_GUARDRAIL', '건강을 먼저 지켜요'],
  ['COOLING_REQUIRED', '환기로는 식지 않아요'],
  ['COMFORT_HOT', '집 안이 더워요'],
  ['HEAT_INGRESS', '바깥 열이 들어와요'],
  ['PRECIPITATION', '비가 와요'],
  ['AIR_QUALITY_BAD', '공기가 좋지 않아요'],
  ['STRONG_WIND', '바람이 강해요'],
  ['OUTDOOR_COOLER', '바깥이 더 시원해요'],
];

export function reasonOf(home: HomeResponse): string | null {
  const codes = home.recommendation.reason_codes;
  return REASONS.find(([c]) => codes.includes(c))?.[1] ?? null;
}
