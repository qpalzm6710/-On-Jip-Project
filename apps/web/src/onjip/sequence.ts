// 홈의 '이어서 할 행동'과 추천 이유 안의 '오늘 우리 집에 필요한 행동'(타임라인). 지금 추천 → 이어서 할 일을 보여 준다.
// 무엇을 언제 할지는 서버가 정한다(GET /home 의 timeline, DECISIONS D-090). 화면은 문구만 붙이고 조건을 다시 계산하지 않는다.
//  - 지금(now): 서버의 현재 추천.
//  - 냉방(secondary_cooling): 서버가 보조 행동으로 함께 낸 냉방. '지금 함께' 할 일이라 시각이 없다.
//  - 환기(forecast_ventilation): 예보에서 창문 열기 좋아지는 첫 시각. 저녁 예고 알림과 같은 기준이다.
// 이어서 할 행동이 없으면 서버가 빈 목록을 준다(지금 한 줄만으로는 카드와 같은 말이라서).
// 지금 추천에 이름표(tag)가 없는 때('지금은 바꿀 것이 없어요')에도 이어서 할 일은 보여 준다. 밤 환기 예고가 가장 쓸모 있는 때다.
import type { HomeResponse } from '../contracts';
import { clockShort, degrees } from '../format';
import { secondaryAdvice } from '../home-model';

export type SeqKind = 'now' | 'ventilate' | 'cooling';
export type SeqItem = { key: SeqKind; label: string; when: string; what: string; title: string; body: string | null };

const MAX = 3;

export function actionSequence(home: HomeResponse, tag: string | null, nowTitle: string): SeqItem[] {
  const timeline = home.timeline ?? [];
  if (timeline.length < 2 || timeline[0].basis !== 'now') return [];
  const later: SeqItem[] = [];
  for (const t of timeline.slice(1)) {
    if (t.basis === 'secondary_cooling') {
      later.push({ key: 'cooling', label: '함께', when: '지금', what: '냉방', title: '냉방도 필요해요', body: secondaryAdvice(home) });
    } else if (t.basis === 'forecast_ventilation') {
      const text = clockShort(t.at);
      if (!text || typeof t.temp_c !== 'number') continue; // 시각이나 예보 기온이 없으면 지어내지 않는다
      later.push({ key: 'ventilate', label: '이어서', when: `${text}부터`, what: '환기', title: '환기하기 좋은 때가 와요', body: `바깥이 ${degrees(t.temp_c)}까지 내려갈 것으로 예보됐어요. 집 안이 덥다면 그때 창문을 열어 보세요.${t.muggy ? ' 바깥 공기가 조금 습해서 꿉꿉할 수 있어요.' : ''}` });
    }
  }
  if (later.length === 0) return [];
  return [{ key: 'now' as const, label: tag ? '지금 실천' : '지금 상태', when: '지금', what: tag ?? '', title: nowTitle, body: null }, ...later].slice(0, MAX);
}
