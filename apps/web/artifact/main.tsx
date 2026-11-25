// 시온 UI 미리보기(공유용 한 장 페이지). 서버 없이 개발용 모의 자료(src/mock.ts)로 앱 전체를 돌린다. 실제 날씨·실제 예측이 아니다.
// 앱 위에 얇은 조작 줄만 얹는다: 처음부터 / 홈 바로 보기 / 디자인 전환 / 시연 상태 고르기.
// 빌드: npm run build:artifact (vite.artifact.config.ts + artifact/build.mjs). 이 빌드는 모의 전용이라 운영에 배포하지 않는다.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../src/App';
import { api } from '../src/api';
import { clearLocal, CONSENT_VERSION, writeLocal } from '../src/onjip/store';
import { initTheme, setTheme, THEMES, useTheme } from '../src/onjip/theme';
import '../src/styles/tokens.css';
import '../src/styles/layout.css';
import '../src/styles/typography.css';
import '../src/styles/app.css';
import '../src/styles/onjip.css';
import '../src/styles/dash.css';
import '../src/styles/warm.css';
import '../src/styles/modesetup.css';
import '../src/styles/mono.css';
import './preview.css';

const SCENES: { id: string; label: string }[] = [
  { id: 'ventilate_ok', label: '창문 환기 좋은 때' },
  { id: 'block_heat', label: '열기 유입 차단' },
  { id: 'cooling_required', label: '필수 냉방' },
  { id: 'heat_guardrail', label: '폭염 안전 가드레일' },
  { id: 'heat_alert', label: '폭염 주의(시연)' },
  { id: 'rain_block', label: '비' },
  { id: 'no_indoor', label: '실내 정보 없음' },
];

function Preview() {
  const theme = useTheme();
  const [epoch, setEpoch] = useState(0);
  const [start, setStart] = useState('/start');
  const [scene, setScene] = useState('ventilate_ok');
  const go = (path: string) => { setStart(path); setEpoch(e => e + 1); };
  const fromStart = () => { clearLocal(); go('/start'); };
  // 가입 흐름을 거치지 않고 바로 볼 때는 모의 가구를 먼저 만들어 둔다(가입한 뒤에는 가구가 없는 상태일 수 있다).
  const ensureHousehold = async () => { try { await api('/api/v1/households/current'); } catch { try { await api('/api/v1/households', 'POST', { housing_type: 'apartment', has_cooling: 'yes' }); } catch { /* 모의 자료 실패는 화면에서 보인다 */ } } };
  const toHome = async () => { await ensureHousehold(); writeLocal({ consentVersion: CONSENT_VERSION, consentAt: new Date().toISOString(), notify: 'no', useMode: 'comfort' }); go('/home'); };
  async function pick(id: string) {
    setScene(id);
    await ensureHousehold();
    try { await api('/api/v1/demo/scenario', 'PUT', { scenario: id }); } catch { /* 모의 자료 실패는 화면에서 보인다 */ }
    void toHome();
  }
  return <>
    <header className="pv-bar">
      <div className="pv-bar__in">
        <p className="pv-bar__name"><b>시온 UI 미리보기</b><span>모의 데이터 · 실제 날씨와 예측이 아니에요</span></p>
        <div className="pv-bar__ctl">
          <button type="button" onClick={fromStart}>처음부터(동의 화면)</button>
          <button type="button" onClick={toHome}>홈 바로 보기</button>
          <button type="button" onClick={() => { setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!); go('/home'); }}>{theme === 'mono' ? '디자인: 스마트홈' : theme === 'warm' ? '디자인: 따뜻한 미니멀' : theme === 'dash' ? '디자인: 대시보드' : '디자인: 기존'}</button>
          <label className="pv-bar__sel">상황
            <select id="pv-scene" value={scene} onChange={e => void pick(e.target.value)}>{SCENES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </label>
        </div>
      </div>
    </header>
    <MemoryRouter key={epoch} initialEntries={[start]}><App/></MemoryRouter>
  </>;
}

setTheme('mono');
initTheme();
createRoot(document.getElementById('root')!).render(<Preview/>);
