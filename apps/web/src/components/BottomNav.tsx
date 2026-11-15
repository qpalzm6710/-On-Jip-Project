// 하단 메뉴(고정, 80px). 현재 탭만 글자가 진하고 아래 5px 빨간 점(accent/dot은 여기에만 쓴다). aria-current="page".
import { Link } from 'react-router-dom';
import { ko } from '../copy/ko';
import { Icon, type IconName } from './Icon';

type Tab = 'home' | 'history' | 'benefits' | 'settings';
const tabs: { id: Tab; to: string; icon: IconName }[] = [
  { id: 'home', to: '/home', icon: 'house' },
  { id: 'history', to: '/history', icon: 'list' },
  { id: 'benefits', to: '/benefits', icon: 'shield' }, // [D-037] 제도 안내
  { id: 'settings', to: '/settings', icon: 'sliders' },
];

export function BottomNav({ current }: { current: Tab }) {
  return <nav className="bottom-nav" aria-label={ko.nav.label}>
    {tabs.map(t => <Link key={t.id} to={t.to} className="bottom-nav__item" aria-current={t.id === current ? 'page' : undefined}>
      <Icon name={t.icon}/>
      <span className={t.id === current ? 'type-body-medium' : 'type-caption'}>{ko.nav[t.id]}</span>
      <span className="bottom-nav__dot" aria-hidden="true"/>
    </Link>)}
  </nav>;
}
