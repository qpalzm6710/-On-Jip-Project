// 오늘 옷차림 홈 카드와 상세에서 같이 쓰는 부분. 값은 outfit.ts 가 정하고, 여기서는 그림·문구를 붙인다.
//  옷 그림은 선 아이콘 4종(패딩·두툼한 겉옷·재킷·반팔)으로 시작한다. 단계를 더 잘게 나누지 않는다(기준이 임시 가정값이라서).
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import type { HomeResponse } from '../contracts';
import { clockShort, degrees } from '../format';
import { oj } from './copy';
import { outfitAdvice, type OutfitAdvice, type OutfitLevel } from './outfit';

export const GARMENT: Record<OutfitLevel, IconName> = { heavy: 'padding', coat: 'coat', jacket: 'jacket', light: 'jacket', none: 'shirt', hot: 'shirt', veryHot: 'shirt' };

export type OutfitView = { head: string; feel: string | null; tips: { icon: IconName; text: string }[] };

export function outfitView(a: OutfitAdvice): OutfitView {
  const t = oj.outfit;
  const head = a.rain ? t.head.rain : a.snow ? t.head.snow : t.head[a.level]!;
  const tips: OutfitView['tips'] = [];
  if (a.rain) tips.push({ icon: 'umbrella', text: t.rainTip });
  else if (a.snow) tips.push({ icon: 'umbrella', text: t.snowTip });
  if (a.wind === 'strong' && a.windMs !== null) tips.push({ icon: 'wind', text: t.windStrong(`${a.windMs}m/s`) });
  else if (a.wind === 'slightly' && a.windMs !== null) tips.push({ icon: 'wind', text: t.windSlight(`${a.windMs}m/s`) });
  if (a.level === 'hot' || a.level === 'veryHot') tips.push({ icon: 'fan', text: t.coolTip });
  return { head, feel: a.windChill ? t.feel(degrees(Math.round(a.lowFeel))) : null, tips };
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
