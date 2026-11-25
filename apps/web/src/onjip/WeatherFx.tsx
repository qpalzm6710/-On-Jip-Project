// 비·눈이 내리는 효과(새 디자인 스킨에서만). 장식이라 화면 낭독에서는 숨기고, 눌러지는 것을 막지 않으며, '동작 줄이기' 설정에서는 CSS가 꺼 둔다.
import { useTheme } from './theme';
import { useWeatherSkin } from './weather';

const COUNT = { rain: 26, snow: 22 } as const;

export function WeatherFx() {
  const theme = useTheme();
  const skin = useWeatherSkin();
  if (theme !== 'mono' || (skin !== 'rain' && skin !== 'snow')) return null;
  return <div className={`wx-fx wx-fx--${skin}`} aria-hidden="true" data-testid="weather-fx">
    {Array.from({ length: COUNT[skin] }, (_, i) => <i key={i} style={{ left: `${(i * 37 + 11) % 100}%`, animationDelay: `-${((i * 13) % 100) / 10}s`, animationDuration: `${skin === 'rain' ? 0.9 + (i % 5) * 0.15 : 6 + (i % 6) * 0.9}s`, ['--dx' as string]: skin === 'snow' ? `${(i % 2 ? 1 : -1) * (14 + (i % 4) * 6)}px` : '-10px' }}/>)}
  </div>;
}
