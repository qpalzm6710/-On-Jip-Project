// 하단 메뉴(고정). 홈 · 리포트 · 체감 · 우리 집. 현재 탭은 글자가 진하고 아래 점이 보인다. aria-current="page".
// 기록(/history)·제도 안내(/benefits) 화면은 '우리 집'에서 들어간다.
import { Link } from 'react-router-dom';
import { oj } from '../onjip/copy';
import { isWarmFamily, useTheme } from '../onjip/theme';
import { Icon, type IconName } from './Icon';

type Tab = 'home' | 'report' | 'feedback' | 'settings';
const tabs: { id: Tab; to: string; icon: IconName }[] = [
  { id: 'home', to: '/home', icon: 'house' },
  { id: 'report', to: '/report', icon: 'zap' },
  { id: 'feedback', to: '/feedback', icon: 'smile' },
  { id: 'settings', to: '/settings', icon: 'sliders' },
];
// 따뜻한 미니멀: 홈 · 체감 · 리포트 · 마이(기록은 체감에 합쳤고, 설정은 마이에 모았다). 기존 디자인은 홈 · 리포트 · 체감 · 우리 집 그대로.
const WARM_ORDER: Tab[] = ['home', 'feedback', 'report', 'settings'];

export function BottomNav({ current }: { current: Tab | 'history' | 'benefits' }) {
  const warm = isWarmFamily(useTheme()); // 기록 탭은 따뜻한 미니멀 디자인에서만 보인다(기존 디자인의 메뉴는 그대로)
  const active: Tab | null = current === 'history' || current === 'benefits' ? 'settings' : current;
  return <nav className="bottom-nav" aria-label="주요 메뉴">
    {(warm ? WARM_ORDER.map(id => tabs.find(t => t.id === id)!) : tabs).map(t => <Link key={t.id} to={t.to} className="bottom-nav__item" aria-current={t.id === active ? 'page' : undefined}>
      <Icon name={warm && t.id === 'settings' ? 'user' : t.icon}/>
      <span className={t.id === active ? 'type-body-medium' : 'type-caption'}>{warm && t.id === 'settings' ? oj.nav.my : oj.nav[t.id]}</span>
      <span className="bottom-nav__dot" aria-hidden="true"/>
    </Link>)}
  </nav>;
}
