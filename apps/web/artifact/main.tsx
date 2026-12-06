// 시온 UI 미리보기(공유용 한 장 페이지). 서버 없이 개발용 모의 자료(src/mock.ts)로 앱 전체를 돌린다. 실제 날씨·실제 예측이 아니다.
// 앱 위에 얇은 조작 줄만 얹는다: 처음부터 / 홈 바로 보기 / 디자인 전환 / 시연 상태 고르기.
// 빌드: npm run build:artifact (vite.artifact.config.ts + artifact/build.mjs). 이 빌드는 모의 전용이라 운영에 배포하지 않는다.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../src/App';
import { api } from '../src/api';
import { clearLocal, CONSENT_VERSION, writeLocal } from '../src/onjip/store';
import { initTheme, setMode, setTheme, useMode } from '../src/onjip/theme';
import type { HomeResponse } from '../src/contracts';
import { setWeatherSkin, skinOf } from '../src/onjip/weather';
import { applyDemoHistory, enableThermalDemo, resetMockAccount, setMockClock } from '../src/mock';
import { DemoStage } from './demo';
import { thisMonthKey } from '../src/onjip/monthly';
import '../src/styles/tokens.css';
import '../src/styles/layout.css';
import '../src/styles/typography.css';
import '../src/styles/app.css';
import '../src/styles/onjip.css';
import '../src/styles/dash.css';
import '../src/styles/warm.css';
import '../src/styles/modesetup.css';
import '../src/styles/mono.css';
import '../src/styles/room.css';
import '../src/styles/closet.css';
import './preview.css';
import './demo.css';

enableThermalDemo();

// 주소 끝 #demo(또는 #/demo) = 시연 재생(폰 세로 화면 + 자막), #/embed = 시연 재생이 안에 넣어 쓰는 앱 화면(위 조작 줄 없음).
const HASH = window.location.hash.replace('#', '').replace('/', '');
const EMBED = HASH.startsWith('embed');
const CLEAN = HASH.startsWith('clean'); // #clean = 위 조작 줄을 접은 채로 시작(오른쪽 아래 버튼으로 다시 펼쳐 상황을 고른다)
const DEMO = HASH.startsWith('demo'); // #demo = 시연 재생. 주소 뒤에 아무것도 없으면 UI 미리보기
const JANGAN = 'DEMO-JANGAN-01'; // 수원시 장안구 파장동(화면 확인용 코드)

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
  const mode = useMode();
  const [epoch, setEpoch] = useState(0);
  const bar = useRef<HTMLElement>(null);
  const [folded, setFolded] = useState(CLEAN);
  // 숨숨이의 방은 화면 전체를 쓰므로, 위 조작 줄 높이만큼 내려 앉혀 가려지지 않게 한다.
  useEffect(() => {
    const el = bar.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const set = () => document.documentElement.style.setProperty('--pv-bar-h', `${el.offsetHeight}px`);
    set(); const ro = new ResizeObserver(set); ro.observe(el); return () => ro.disconnect();
  }, []);
  const [start, setStart] = useState('/start');
  const [scene, setScene] = useState('ventilate_ok');
  const go = (path: string) => { setStart(path); setEpoch(e => e + 1); };
  // 주소 끝에 #/closet 처럼 붙이면 그 화면을 바로 연다(시험용). 홈 화면 확인에 필요한 모의 가구·동의는 '홈 바로 보기'와 같이 먼저 채운다.
  useEffect(() => {
    const open = () => { const h = window.location.hash.replace(/^#/, ''); if (h.startsWith('/') && !h.startsWith('/embed') && !h.startsWith('/demo')) { void ensureHousehold().then(() => { writeLocal({ consentVersion: CONSENT_VERSION, consentAt: new Date().toISOString(), notify: 'no', useMode: 'comfort' }); go(h); }); } };
    open(); window.addEventListener('hashchange', open); return () => window.removeEventListener('hashchange', open);
  }, []);
  const fromStart = () => { clearLocal(); resetMockAccount(); go('/start'); };
  // 가입 흐름을 거치지 않고 바로 볼 때는 모의 가구를 먼저 만들어 둔다(가입한 뒤에는 가구가 없는 상태일 수 있다).
  const ensureHousehold = async () => { try { await api('/api/v1/households/current'); } catch { try { await api('/api/v1/households', 'POST', { housing_type: 'apartment', has_cooling: 'yes' }); } catch { /* 모의 자료 실패는 화면에서 보인다 */ } } };
  // 숨숨이의 방(튜토리얼)으로 바로: 모의 계정·동의를 먼저 만들고 가구가 없는 상태로 시작 화면을 연다(모의 서버라 실제 계정이 아니다).
  const toTutorial = async () => {
    clearLocal(); resetMockAccount();
    try { Object.keys(window.localStorage).filter(k => k.startsWith('onjip.draft')).forEach(k => window.localStorage.removeItem(k)); } catch { /* 저장소를 못 쓰면 건너뜀 */ } // 처음부터 같은 모습으로 보이게, 이전에 쓰던 내용은 지운다
    try {
      await api('/api/v1/accounts', 'POST', { login_id: 'preview', password: 'preview-only-pw', email: 'preview@example.test' });
      const doc = await api<{ version: string }>('/api/v1/consent-document');
      const saved = await api<{ version: string; created_at: string }>('/api/v1/consents', 'POST', { kind: 'privacy', version: doc.version, agreed: true });
      writeLocal({ consentVersion: saved.version, consentAt: saved.created_at });
    } catch { /* 실패하면 처음부터(동의 화면)로 보인다 */ }
    go('/start');
  };
  const toHome = async () => { await ensureHousehold(); writeLocal({ consentVersion: CONSENT_VERSION, consentAt: new Date().toISOString(), notify: 'no', useMode: 'comfort' }); go('/home'); };
  // 시연 재생(#/demo)이 부르는 조작. 시각을 2026.08 오후로 고정하고, 장안구 집과 장면을 맞춘 뒤 화면을 연다.
  useEffect(() => {
    document.documentElement.classList.toggle('pv-embed', EMBED);
    const play = async (s: { now?: string; scenario?: string; route: string; saving?: boolean }) => {
      setMockClock(s.now ?? null); applyDemoHistory(s.now ?? null); setMode('light');
      if (s.route === '/mode') { try { Object.keys(window.localStorage).filter(k => k.startsWith('onjip.draft')).forEach(k => window.localStorage.removeItem(k)); } catch { /* 저장소를 못 쓰면 건너뜀 */ } } // '이전에 작성하던 내용' 안내가 시연에 끼지 않게
      if (s.route === '/__intro') { clearLocal(); resetMockAccount(); go('/start'); return; } // 처음 화면(시온 소개). 계정이 아직 없을 때만 이 화면이 나온다
      if (s.route === '/__tutorial') { await toTutorial(); return; }
      if (s.route === '/__consent') { // 계정은 있고 동의는 아직 없는 상태의 시작 화면: 개인정보 동의 화면(받는 정보·쓰는 곳·받지 않는 정보)이 나온다
        clearLocal(); resetMockAccount();
        try { await api('/api/v1/accounts', 'POST', { login_id: 'preview', password: 'preview-only-pw', email: 'preview@example.test' }); } catch { /* 모의 자료 실패는 화면에서 보인다 */ }
        go('/start'); return;
      }
      await ensureHousehold();
      try { await api('/api/v1/households/current', 'PATCH', { dong_code: JANGAN, floor: 8, window_direction: 'S' }); } catch { /* 모의 자료 실패는 화면에서 보인다 */ }
      if (s.scenario) { try { await api('/api/v1/demo/scenario', 'PUT', { scenario: s.scenario }); setWeatherSkin(skinOf(await api<HomeResponse>('/api/v1/home'))); } catch { /* 모의 자료 실패는 화면에서 보인다 */ } }
      writeLocal({ consentVersion: CONSENT_VERSION, consentAt: s.now ?? new Date().toISOString(), notify: 'yes', ...(s.route === '/report' || s.saving ? { useMode: 'saving' as const, savingGoalWon: 50000, goalMonth: thisMonthKey(), goalKind: 'limit' as const } : { useMode: 'comfort' as const }) });
      go(s.route);
    };
    const answer = async (feeling: 'hot' | 'ok' | 'cold') => {
      const h = await api<{ recommendation: { recommendation_id: string } }>('/api/v1/home');
      await api('/api/v1/comfort-feedback', 'POST', { feeling, recommendation_id: h.recommendation.recommendation_id, idempotency_key: `demo-${Date.now()}` });
    };
    const tap = async (text: string, click: boolean) => { for (let n = 0; n < 30; n++) { const el = Array.from(document.querySelectorAll<HTMLElement>('button, h2')).find(b => (b.textContent ?? '').includes(text)); if (el) { if (click) el.click(); else el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; } await new Promise(r => window.setTimeout(r, 200)); } };
    // 시연 재생이 실제 화면을 사람처럼 조작한다: 글자로 찾아 누르거나(click), 입력칸을 채우거나(fill), 그 자리로 내려간다(scroll). 나타날 때까지 기다린다.
    const act = async (op: { k: 'click' | 'fill' | 'scroll'; text: string; value?: string }) => {
      const find = (): HTMLElement | null => {
        if (op.k === 'fill') return Array.from(document.querySelectorAll<HTMLInputElement>('input')).find(i => i.placeholder === op.text) ?? null;
        const c = Array.from(document.querySelectorAll<HTMLElement>('button, a, label, .choice__text, h2, h3, p.wm-note'));
        const ok = (e: HTMLElement) => !(e as HTMLButtonElement).disabled;
        return c.find(e => ok(e) && (e.textContent ?? '').trim() === op.text) ?? c.find(e => ok(e) && (e.textContent ?? '').includes(op.text)) ?? null;
      };
      for (let n = 0; n < 150; n++) {
        const el = find();
        if (el) {
          if (op.k === 'fill') { const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!; set.call(el, op.value ?? ''); el.dispatchEvent(new Event('input', { bubbles: true })); }
          else if (op.k === 'click') el.click();
          else el.scrollIntoView({ block: 'center', behavior: 'smooth' });
          return true;
        }
        await new Promise(r => window.setTimeout(r, 200));
      }
      return false;
    };
    // 화면을 손가락으로 천천히 밀어 내리듯 px만큼 부드럽게 스크롤한다(ms 동안). 음수면 위로.
    const glide = (px: number, ms: number) => {
      const el = document.scrollingElement ?? document.documentElement; const from = el.scrollTop; const to = Math.max(0, from + px); const t0 = performance.now();
      const step = (t: number) => { const p = Math.min(1, (t - t0) / ms); const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; el.scrollTop = from + (to - from) * e; if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    };
    (window as unknown as { __demo?: unknown }).__demo = { play, answer, tap, act, glide };
  });
  async function pick(id: string) {
    setScene(id);
    await ensureHousehold();
    try { await api('/api/v1/demo/scenario', 'PUT', { scenario: id }); } catch { /* 모의 자료 실패는 화면에서 보인다 */ }
    void toHome();
  }
  return <>
    <header className={`pv-bar${folded ? ' pv-bar--off' : ''}`} ref={bar}>
      <div className="pv-bar__in">
        <p className="pv-bar__name"><b>시온 UI 미리보기</b><span>모의 데이터 · 실제 날씨와 예측이 아니에요</span></p>
        <div className="pv-bar__ctl">
          <button type="button" onClick={fromStart}>처음부터(동의 화면)</button>
          <button type="button" onClick={() => void toTutorial()}>숨숨이 튜토리얼</button>
          <button type="button" onClick={toHome}>홈 바로 보기</button>
          <button type="button" onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')} title="화면 모드를 바꿔 봐요(실제 앱은 마이 > 화면 모드)">{mode === 'dark' ? '라이트로' : '다크로'}</button>
          <button type="button" onClick={() => setFolded(true)} title="조작 줄을 접어요(오른쪽 아래 버튼으로 다시 펼쳐요)">접기</button>
          <label className="pv-bar__sel">상황
            <select id="pv-scene" value={scene} onChange={e => void pick(e.target.value)}>{SCENES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </label>
        </div>
      </div>
    </header>
    {folded && <button type="button" className="pv-fab" onClick={() => setFolded(false)} aria-label="조작 줄 펼치기(상황 고르기)">상황 ▾</button>}
    <MemoryRouter key={epoch} initialEntries={[start]}><App/></MemoryRouter>
  </>;
}

// 미리보기를 열 때마다 모의 서버(계정·가구)는 새로 시작한다. 그런데 이 기기에 남아 있는 지난 사용 기록(동의·서비스 이용 가이드를 이미 봤다는 표시 등)은 그대로 남아,
// 처음 시작하는 흐름에서 서비스 이용 가이드(스포트라이트 투어)가 건너뛰어지는 일이 있었다. 열 때 이 기기의 기록도 함께 비운다(시연 재생·임베드 화면은 장면마다 직접 맞춘다).
if (!DEMO && !EMBED) clearLocal();

setTheme('mono');
initTheme();
createRoot(document.getElementById('root')!).render(DEMO ? <DemoStage/> : <Preview/>);
