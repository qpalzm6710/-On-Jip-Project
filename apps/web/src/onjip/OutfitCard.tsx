// 오늘 옷차림 홈 카드와 상세에서 같이 쓰는 부분. 값은 outfit.ts 가 정하고, 여기서는 그림·문구를 붙인다.
//  옷 그림은 선 아이콘 4종(패딩·두툼한 겉옷·재킷·반팔)으로 시작한다. 단계를 더 잘게 나누지 않는다(기준이 임시 가정값이라서).
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import type { HomeResponse } from '../contracts';
import { clockShort, degrees } from '../format';
import { oj } from './copy';
import { outfitAdvice, type OutfitAdvice, type OutfitLevel } from './outfit';

export const GARMENT: Record<OutfitLevel, IconName> = { heavy: 'padding', coat: 'coat', jacket: 'jacket', light: 'jacket', none: 'shirt', hot: 'shirt', veryHot: 'shirt' };

// 옷차림 상세의 숨숨이 그림. 우선순위: 비 > 바람이 셀 때(두툼한 겉옷) > 필수 냉방(나시) > 환기하기 좋을 때(가디건) > 더운·가벼운 날(반팔) > 그 밖에는 기본 숨숨이.
export type MascotKind = 'rain' | 'wind' | 'veryHot' | 'vent' | 'tee' | 'base';
export function mascotKind(a: OutfitAdvice, action?: string | null): MascotKind {
  if (a.rain) return 'rain';
  if (a.wind === 'strong') return 'wind';
  if (action === 'USE_COOLING') return 'veryHot'; // 필수 냉방이 필요한 날 = 나시
  if (action === 'VENTILATE') return 'vent'; // 환기하기 좋을 때 = 가디건
  if (a.level === 'veryHot' || a.level === 'hot' || a.level === 'none') return 'tee';
  return 'base';
}

export type OutfitView = { head: string; feel: string | null; tips: { icon: IconName; text: string }[] };

const kstHour = (at: string | null): number | null => { if (!at) return null; const t = Date.parse(at); return Number.isNaN(t) ? null : new Date(t + 9 * 3600_000).getUTCHours(); };

/** 오늘 옷차림 한 문장(이유 + 할 일). 우선순위: 비 > 눈 > 추운 쪽(체감·강풍·바람·일교차·최저) > 가벼운 날 > 매우 더운 날 > 맑고 더운 날 > 습도가 높은 날 > 더운 날. */
export function outfitLine(a: OutfitAdvice): { text: string; windUsed: boolean } {
  const L = oj.outfit.line, act = oj.outfit.act;
  if (a.rain) return { text: L.rain, windUsed: false };
  if (a.snow) return { text: L.snow, windUsed: false };
  const cold = a.level === 'heavy' || a.level === 'coat' || a.level === 'jacket' || a.level === 'light';
  if (cold) {
    const ac = act[a.level]!;
    if (a.wind === 'strong' && (a.windChill || a.level !== 'light')) return { text: L.windStrong(ac), windUsed: true };
    if (a.wind === 'slightly' && (a.level === 'jacket' || a.level === 'light')) return { text: L.windSlight(ac), windUsed: true };
    if (a.windChill && (a.level === 'heavy' || a.level === 'coat')) return { text: L.windChill(degrees(Math.round(a.lowFeel)), ac), windUsed: false };
    const hh = kstHour(a.highAt), lh = kstHour(a.lowAt);
    if (a.high !== null && a.high - a.lowTemp >= 8 && hh !== null && hh >= 11 && hh <= 17 && (a.level === 'jacket' || a.level === 'light' || a.level === 'coat')) {
      if (lh === null) return { text: L.swingDay(ac), windUsed: false };
      const when = lh < 9 ? oj.outfit.when.dawn : lh >= 18 ? oj.outfit.when.evening : null;
      if (when) return { text: L.swing(when, ac), windUsed: false };
    }
    if (a.level === 'heavy') return { text: L.veryCold, windUsed: false };
    if (a.level === 'coat') return { text: L.cold, windUsed: false };
    if (a.level === 'light') return { text: L.mild, windUsed: false };
    return { text: L.low(degrees(a.lowTemp), ac), windUsed: false };
  }
  if (a.level === 'veryHot') return { text: L.veryHot(degrees(a.high ?? 0)), windUsed: false };
  if (a.level === 'hot' && a.sunny) return { text: L.sunny, windUsed: false };
  if (a.humid) return { text: L.humid, windUsed: false };
  if (a.level === 'hot') return { text: L.hot(degrees(a.high ?? 0)), windUsed: false };
  return { text: L.none, windUsed: false };
}

export function outfitView(a: OutfitAdvice): OutfitView {
  const t = oj.outfit, { text, windUsed } = outfitLine(a);
  const tips: OutfitView['tips'] = [];
  if (!windUsed && a.wind === 'strong' && a.windMs !== null) tips.push({ icon: 'wind', text: t.windStrong(`${a.windMs}m/s`) });
  else if (!windUsed && a.wind === 'slightly' && a.windMs !== null) tips.push({ icon: 'wind', text: t.windSlight(`${a.windMs}m/s`) });
  if (a.level === 'hot' || a.level === 'veryHot') tips.push({ icon: 'fan', text: t.coolTip });
  return { head: text, feel: a.windChill ? t.feel(degrees(Math.round(a.lowFeel))) : null, tips };
}

/** 홈 카드(한 줄 모양): 옷 그림 · 한 줄 안내 · 최저/최고 숫자. 예보도 현재 기온도 없으면, 또는 위험 안내 중이면 그리지 않는다. */
export function OutfitCard({ home, hidden = false }: { home: HomeResponse; hidden?: boolean }) {
  const a = hidden ? null : outfitAdvice(home);
  if (!a) return null;
  const t = oj.outfit, v = outfitView(a);
  return <section className="wm-sec" aria-labelledby="wm-outfit">
    <Link to="/outfit" className="of-row">
      <span className="of-big" aria-hidden="true"><Icon name={GARMENT[a.level]} size={30}/>{(a.rain || a.snow) && <i className="of-badge"><Icon name="umbrella" size={13}/></i>}</span>
      <span className="of-row__text">
        <span className="of-row__cap" id="wm-outfit">{t.title}<span className="wm-tag">{t.tag}</span></span>
        <b>{v.head}</b>
        <small>{t.colMin} {degrees(a.lowTemp)}{a.high !== null ? ` · ${t.colMax} ${degrees(a.high)}` : ''}</small>
      </span>
      <Icon name="chevronRight" size={18}/>
    </Link>
  </section>;
}

/** 시간대별 한 줄의 시각 표시 */
export const hourText = (at: string) => clockShort(at) ?? '';
