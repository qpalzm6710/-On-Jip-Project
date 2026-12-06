// 홈의 '이어서 할 행동'과 추천 이유 안의 '오늘 우리 집에 필요한 행동'(타임라인). 지금 추천 → 이어서 할 일을 시각과 함께 보여 준다.
// 실제 값으로 조건이 맞을 때만 항목을 만들고, 기준 숫자를 새로 만들지 않는다.
//  - 지금: 서버의 현재 추천(환기·냉방·열기 차단·창문 닫기).
//  - 냉방: 서버가 보조 행동으로 냉방을 함께 내려 준 경우만. 시각은 오늘 남은 예보에서 가장 더운 때(없으면 '이어서').
//  - 환기: 직접 입력한 집 안 온도가 있고, 남은 예보에서 바깥이 그보다 낮아지는 시간이 있을 때만(창문을 닫아야 하는 날·지금 추천이 환기인 때는 만들지 않는다).
// 이어서 할 행동이 하나도 없으면 빈 목록을 돌려준다(지금 한 줄만으로는 카드와 같은 말이라서).
import type { ForecastHourOut, HomeResponse } from '../contracts';
import { clockShort, degrees } from '../format';
import { indoorTemp, secondaryAdvice } from '../home-model';

export type SeqKind = 'now' | 'ventilate' | 'cooling';
export type SeqItem = { key: SeqKind; label: string; when: string; what: string; title: string; body: string | null };

const MAX = 3;

export function actionSequence(home: HomeResponse, hours: ForecastHourOut[], tag: string | null, hot: ForecastHourOut | null, nowTitle: string): SeqItem[] {
  const r = home.recommendation;
  if (!tag || r.action_code === 'HOLD_DATA_MISSING') return [];
  const now = new Date(home.generated_at).getTime();
  const later: { at: number; item: SeqItem }[] = [];

  if (r.secondary_action === 'USE_COOLING' && r.action_code !== 'USE_COOLING') {
    const hotAt = hot ? new Date(hot.valid_at).getTime() : NaN;
    const text = hot && hotAt >= now ? clockShort(hot.valid_at) : null;
    later.push({ at: text ? hotAt : Infinity, item: { key: 'cooling', label: '필요할 때', when: text ? `${text}쯤` : '이어서', what: '냉방', title: '냉방도 필요해요', body: secondaryAdvice(home) } });
  }
  const indoor = indoorTemp(home);
  if (indoor !== null && r.action_code !== 'VENTILATE' && r.action_code !== 'CLOSE_WINDOW' && !(r.withheld ?? []).includes('VENTILATE')) { // 판단 결과가 환기를 보류한 때(폭염 위험 등)는 '환기하기 좋은 때'를 덧붙이지 않는다
    const cooler = hours.find(h => typeof h.temp_c === 'number' && new Date(h.valid_at).getTime() >= now && h.temp_c < indoor);
    const text = cooler ? clockShort(cooler.valid_at) : null;
    if (cooler && text) later.push({ at: new Date(cooler.valid_at).getTime(), item: { key: 'ventilate', label: '이어서', when: `${text}부터`, what: '환기', title: '환기하기 좋은 때가 와요', body: `바깥(${degrees(cooler.temp_c as number)})이 집 안(${degrees(indoor)})보다 시원해져요. 그때 창문을 열어 보세요.` } });
  }
  if (later.length === 0) return [];
  later.sort((a, b) => a.at - b.at);
  return [{ key: 'now' as const, label: '지금 실천', when: '지금', what: tag, title: nowTitle, body: null }, ...later.map(l => l.item)].slice(0, MAX);
}
