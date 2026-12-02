// 시연 재생(#/demo): 여름 낮(2026.08.05, 수원시 장안구)을 다크모드 폰 세로 화면으로 자동 재생한다. 발표 영상을 화면 녹화로 만들 때 쓴다.
// 안의 앱 화면은 같은 페이지의 #/embed(위 조작 줄 없는 앱)를 iframe 으로 넣고, 장면마다 모의 시각·장면·화면을 맞춘다(main.tsx 의 window.__demo).
// 값은 전부 시나리오 값이다. 실제 8월 관측값도, 실제 이용 기록도 아니며, 화면 위쪽에 '시연 모드'를 늘 보여 준다.
import { useCallback, useEffect, useRef, useState } from 'react';

type Notif = { at: number; until: number; title: string; body: string; buttons?: boolean; pressAt?: number; press?: 'hot' | 'ok' | 'cold' };
type Step = { at: number; route: string; now?: string; answer?: 'hot' | 'ok' | 'cold'; scroll?: string; tap?: string };
type Scene = {
  id: string; chapter: string; title: string; caption: string; narration: string; dur: number;
  slide?: { big: string; lines: string[] };
  now?: string; scenario?: string; route?: string; steps?: Step[]; notif?: Notif;
};
type DemoApi = { play: (s: { now?: string; scenario?: string; route: string }) => Promise<void>; answer: (f: 'hot' | 'ok' | 'cold') => Promise<void>; tap: (text: string, click: boolean) => Promise<void> };

const D = '2026-08-05T';
const SCENES: Scene[] = [
  { id: 'intro', chapter: '시작', title: '여름 낮, 시온은 이렇게 안내해요', dur: 6000,
    caption: '센서 없이 바깥 날씨와 집 정보로 집 안 더위를 살펴요',
    narration: '시온은 별도 센서 없이 바깥 날씨와 집 정보로 집 안 더위를 추정해 알려 드리는 서비스입니다. 수원시 장안구에 사는 한 가구의 8월 어느 낮을 시연으로 보여 드립니다.',
    slide: { big: '시온', lines: ['여름 낮 시연 · 2026년 8월', '수원시 장안구', '시연 시나리오 · 실제 날씨와 이용 기록이 아니에요'] } },
  { id: 'tutorial', chapter: '시작', title: '숨숨이와 대화하며 우리 집 등록', dur: 9000, now: D + '12:50:00+09:00', route: '/__tutorial',
    caption: '동네·집 유형·층·창문 방향을 알려 주면 그에 맞게 판단해요',
    narration: '처음에는 숨숨이와 대화하며 동네와 집 유형, 준공 시기, 층, 창문 방향을 알려 줍니다. 이름과 전화번호는 받지 않습니다.' },
  { id: 'block', chapter: '홈 · 2단계 열기 차단', title: '바깥이 더 뜨거우면 창문 닫고 커튼을 쳐요', dur: 10000, now: D + '13:10:00+09:00', scenario: 'block_heat', route: '/home',
    notif: { at: 500, until: 4000, title: '커튼을 쳐서 열기부터 막아요', body: '바깥 열이 집 안으로 들어오고 있어요.' },
    caption: '오후 바깥 31°, 집 안 27°. 창문을 열면 오히려 열이 들어와요',
    narration: '낮에 바깥이 집 안보다 더워지면 창문을 닫고 커튼으로 햇빛을 막도록 안내합니다. 아래에는 기온 흐름과 이번 달 요금 목표가 이어집니다.' },
  { id: 'hourly', chapter: '홈 · 시간대별 보기', title: '우리 집 열환경을 시간대별로 봐요', dur: 9000, now: D + '13:20:00+09:00', scenario: 'block_heat', route: '/hourly',
    caption: '숫자 대신 낮음·보통·높음으로 하루 흐름을 보여 줘요',
    narration: '센서 없이 준공 시기·층·창문 방향과 바깥 기온으로 집 안 더위를 추정합니다. 시연에서는 예보와 시나리오 값으로 계산한 예시입니다.' },
  { id: 'cooling', chapter: '홈 · 3단계 냉방', title: '환기로 식지 않으면 냉방을 망설이지 않게', dur: 10000, now: D + '14:30:00+09:00', scenario: 'cooling_required', route: '/home',
    notif: { at: 500, until: 4000, title: '지금은 냉방을 켜 주세요', body: '환기로는 집 안이 식지 않아요. 참지 마세요.' },
    caption: '집 안 28.5°로 냉방 기준(28°)을 넘었어요. 지금은 에어컨을 켜요',
    narration: '창문을 열어도 식지 않는 더위에는 참지 않고 냉방을 켜도록 안내합니다. 비용 절감보다 건강이 먼저입니다.' },
  { id: 'input', chapter: '홈 · 집 안 온도 입력', title: '냉방·위험 판단은 직접 잰 온도로 해요', dur: 9000, now: D + '14:40:00+09:00', scenario: 'cooling_required', route: '/home',
    steps: [{ at: 800, route: '/home', scroll: '집 안 온도' }, { at: 3200, route: '/home', tap: '집 안 온도' }],
    caption: '온습도계나 에어컨에 보이는 온도를 넣어 주세요',
    narration: '추정은 실제보다 틀릴 수 있어서 냉방(28도)과 위험(30도) 안내는 직접 잰 온도로만 판단합니다. 입력은 선택이고, 관측 기록과 함께 쌓입니다.' },
  { id: 'danger', chapter: '홈 · 4단계 폭염 안전', title: '30°를 넘으면 요금보다 건강이 먼저예요', dur: 10000, now: D + '15:20:00+09:00', scenario: 'heat_guardrail', route: '/home',
    notif: { at: 500, until: 4000, title: '폭염 주의가 필요해요', body: '건강을 먼저 지켜요. 지금 할 수 있는 일을 확인해 보세요.' },
    caption: '집 안 30.5°. 지금 할 수 있는 일을 가장 먼저 보여 줘요',
    narration: '위험 단계에서는 절약 이야기보다 안전을 먼저 안내하고, 경기 기후보험 같은 도움받을 수 있는 제도도 함께 알려 드립니다.' },
  { id: 'feel', chapter: '체감', title: '알림에 한 번 답하면 체감이 쌓여요', dur: 14000, now: D + '15:30:00+09:00', scenario: 'heat_guardrail', route: '/home',
    notif: { at: 700, until: 7600, title: '지금 집 안은 어떤가요?', body: '더워요 · 좋아요 · 추워요 중 하나만 눌러 주세요.', buttons: true, pressAt: 3200, press: 'hot' },
    steps: [{ at: 4600, route: '/feedback', now: D + '15:36:00+09:00', answer: 'hot' }],
    caption: '알림에서 바로 답하면 체감 앱 달력에 기록이 쌓여요',
    narration: '안내 알림에서 더워요·좋아요를 누르면 체감 기록이 쌓이고, 쌓인 응답은 환기 시작 온도 조정을 제안하는 데 쓰입니다.' },
  { id: 'report', chapter: '리포트', title: '이번 달 전기요금을 목표와 함께 봐요', dur: 9000, now: '2026-08-09T20:00:00+09:00', route: '/report',
    caption: '목표 금액, 예상 요금, 줄일 수 있는 전력량을 보여 줘요',
    narration: '목표 금액과 예상 요금, 목표로 쓸 수 있는 전기량을 보여 줍니다. 요금은 한전 누진표로 계산한 예시 데이터이며 실제 청구 요금이 아닙니다.' },
  { id: 'my', chapter: '마이', title: '우리 집 정보와 알림을 내게 맞춰요', dur: 9000, now: D + '15:45:00+09:00', route: '/settings',
    caption: '환기 시작 온도와 방해 금지 시간을 정할 수 있어요',
    narration: '집 정보를 고치고, 환기 시작 온도와 방해 금지 시간을 정하고, 안내 종류별로 알림을 켜고 끌 수 있습니다. 위험 안내는 안전을 위해 항상 보냅니다.' },
  { id: 'outro', chapter: '마무리', title: '센서 없이, 우리 집에 맞는 행동 하나', dur: 8000,
    caption: '현재는 여름철(6~8월) 중심이고, 다음은 동절기·난방이에요',
    narration: '바깥 날씨와 우리 집 특성, 직접 잰 온도와 체감으로 창문을 열지, 커튼을 칠지, 에어컨을 켤지 알려 드립니다. 현재는 여름철 판단 중심이고 동절기 난방은 다음 단계입니다.',
    slide: { big: '현재 → 다음', lines: ['현재: 여름철(6~8월) 환기·냉방 판단', '다음 단계: 동절기·난방 판단', '시연 시나리오 · 실제 측정값이 아니에요'] } },
];

const KST = (iso?: string) => iso ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '';
const sec = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

export function DemoStage() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [clean, setClean] = useState(false);
  const [scale, setScale] = useState(1);
  const fired = useRef(new Set<string>());
  const scene = SCENES[index]!;

  useEffect(() => {
    const fit = () => setScale(Math.max(0.5, Math.min(1, (window.innerHeight - (clean ? 150 : 130)) / 844)));
    fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit);
  }, [clean]);

  const api = useCallback(async (): Promise<DemoApi | null> => {
    for (let i = 0; i < 40; i++) {
      const d = (frame.current?.contentWindow as unknown as { __demo?: DemoApi } | null)?.__demo;
      if (d) return d;
      await new Promise(r => window.setTimeout(r, 150));
    }
    return null;
  }, []);

  // 장면이 바뀌면 그 장면의 시각·상황·화면을 앱에 맞춘다.
  useEffect(() => {
    setElapsed(0); fired.current = new Set();
    if (scene.slide) return;
    let alive = true;
    void api().then(d => { if (alive && d && scene.route) void d.play({ now: scene.now, scenario: scene.scenario, route: scene.route }); });
    return () => { alive = false; };
  }, [index, scene, api]);

  // 시간이 흐르게 한다. 장면이 끝나면 다음 장면으로, 마지막이면 멈춘다.
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setElapsed(e => e + 100), 100);
    return () => window.clearInterval(id);
  }, [playing]);
  useEffect(() => {
    if (!playing || elapsed < scene.dur) return;
    if (index < SCENES.length - 1) setIndex(index + 1); else setPlaying(false);
  }, [elapsed, playing, scene.dur, index]);

  // 장면 안의 단계(알림에 답하기, 화면 바꾸기)
  useEffect(() => {
    (scene.steps ?? []).forEach(st => {
      const key = `${index}:${st.at}`;
      if (elapsed >= st.at && !fired.current.has(key)) {
        fired.current.add(key);
        void api().then(async d => { if (!d) return; if (st.scroll || st.tap) { d.tap((st.tap ?? st.scroll)!, !!st.tap); return; } if (st.answer) await d.answer(st.answer); await d.play({ now: st.now ?? scene.now, route: st.route }); });
      }
    });
  }, [elapsed, index, scene, api]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === ' ') { e.preventDefault(); setPlaying(p => !p); }
      if (e.key === 'ArrowRight') setIndex(i => Math.min(SCENES.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1));
      if (e.key.toLowerCase() === 'h') setClean(c => !c);
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  const n = scene.notif;
  const showNotif = !!n && elapsed >= n.at && elapsed < n.until;
  const pressed = n?.pressAt !== undefined && elapsed >= n.pressAt ? n.press : undefined;
  const total = SCENES.reduce((a, s) => a + s.dur, 0), done = SCENES.slice(0, index).reduce((a, s) => a + s.dur, 0) + Math.min(elapsed, scene.dur);
  const restart = () => { setIndex(0); setElapsed(0); setPlaying(true); };

  return <div className={`dm${clean ? ' dm--clean' : ''}`}>
    <section className="dm__left" aria-label="시연 화면">
      <div className="dm__top">
        <span className="dm__badge">시연 모드 · 실제 날씨가 아니에요</span>
        <span className="dm__when">{KST(scene.now) || '수원시 장안구'}{scene.now ? ' · 수원시 장안구' : ''}</span>
      </div>
      <div className="dm__phone" style={{ width: 390 * scale + 20, height: 844 * scale + 20 }}>
        <div className="dm__screen" style={{ transform: `scale(${scale})` }}>
          <iframe ref={frame} className="dm__frame" title="시온 앱 화면" src={window.location.pathname + window.location.search + '#embed'}/>
          {scene.slide && <div className="dm__slide" key={scene.id}>
            <b>{scene.slide.big}</b>{scene.slide.lines.map(l => <p key={l}>{l}</p>)}
          </div>}
          {n && <div className={`dm__notif${showNotif ? ' is-on' : ''}`} aria-hidden={!showNotif}>
            <div className="dm__notif-head"><i>시</i><span>시온</span><small>지금</small></div>
            <p className="dm__notif-t">{n.title}</p>
            <p className="dm__notif-b">{n.body}</p>
            {n.buttons && <div className="dm__notif-btns">{(['hot', 'ok', 'cold'] as const).map(k => <span key={k} className={pressed === k ? 'is-pressed' : ''}>{{ hot: '더워요', ok: '좋아요', cold: '추워요' }[k]}</span>)}</div>}
          </div>}
        </div>
      </div>
      <p className="dm__cap" aria-live="polite">{scene.caption}</p>
      <p className="dm__note">시연 시나리오 · 실제 날씨와 실제 이용 기록이 아니에요</p>
    </section>

    <aside className="dm__side">
      <p className="dm__step">{index + 1} / {SCENES.length} · {scene.chapter}</p>
      <h1>{scene.title}</h1>
      <div className="dm__say"><small>발표 멘트</small><p>{scene.narration}</p></div>
      <div className="dm__bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><i style={{ width: `${(done / total) * 100}%` }}/></div>
      <p className="dm__time">{sec(done)}초 / {sec(total)}초</p>
      <div className="dm__ctl">
        <button type="button" onClick={() => setIndex(i => Math.max(0, i - 1))} disabled={index === 0}>이전</button>
        <button type="button" className="dm__play" onClick={() => (done >= total ? restart() : setPlaying(p => !p))}>{done >= total ? '처음부터 다시' : playing ? '일시정지' : '재생'}</button>
        <button type="button" onClick={() => setIndex(i => Math.min(SCENES.length - 1, i + 1))} disabled={index === SCENES.length - 1}>다음</button>
        <button type="button" onClick={() => setClean(true)} title="녹화할 때 오른쪽 설명을 숨겨요(H 키로 되돌려요)">녹화 화면</button>
      </div>
      <ol className="dm__list">{SCENES.map((s, i) => <li key={s.id}><button type="button" aria-current={i === index ? 'step' : undefined} onClick={() => { setIndex(i); }}><span>{i + 1}</span>{s.title}</button></li>)}</ol>
      <p className="dm__keys">스페이스: 재생·정지 · 좌우 화살표: 장면 이동 · H: 녹화 화면</p>
    </aside>
  </div>;
}
