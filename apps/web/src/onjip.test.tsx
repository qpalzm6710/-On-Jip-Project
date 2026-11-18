// 온집 UX 재설계: 시작·동의 흐름, 주거 정보, 예측 연결 지점, 홈·안전·체감 화면
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import type { HomeResponse } from './contracts';
import { ko } from './copy/ko';
import { makeMockHome, mockMeta } from './mock';
import { oj } from './onjip/copy';
import { activePredictor, hottestHour, usableHours } from './onjip/predict';
import { clearLocal, hasConsent, readLocal, writeLocal } from './onjip/store';
import { getTheme, setTheme } from './onjip/theme';

function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }
const noSession = { error: { code: 'AUTH_REQUIRED', message: 'x' } };
const live = { ...mockMeta, mode: 'live' as const, demo_scenarios_enabled: false };
const hour = (h: number, t: number) => ({ valid_at: `2026-08-03T${String(h).padStart(2, '0')}:00:00Z`, temp_c: t, humidity_pct: 60, pty: 0, wind_ms: 1 });
const fc = (mode: 'demo' | 'live' = 'live', quality: 'valid' | 'missing' = 'valid') => ({ source: 'kma', issued_at: null, fetched_at: '2026-08-03T01:00:00Z', quality, mode, hours: [hour(3, 29), hour(4, 33), hour(5, 31)] });
function homeWith(mode: 'demo' | 'live', forecast: HomeResponse['outdoor']['forecast'], scenario: Parameters<typeof makeMockHome>[0] = 'ventilate_ok') {
  const h = makeMockHome(scenario); h.mode = mode; h.outdoor.forecast = forecast; return h;
}

describe('시작·동의 흐름', () => {
  it('처음 접속하면 소개부터 보이고, 동의 전에는 코드 시트가 없다', async () => {
    clearLocal();
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(noSession, 401))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.intro.title)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: ko.login.title })).not.toBeInTheDocument();
    expect(oj.slogan).toBe('밖의 날씨를 넘어, 우리 집의 온도를 생각하다.');
  });
  it('동의 전에는 세션이 이미 있어도(주소를 직접 열어도) 시작 화면의 동의부터 거친다', async () => {
    clearLocal();
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(homeWith('live', fc('live'))))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
    expect(screen.getByRole('heading', { name: oj.privacy.title })).toBeInTheDocument();
  });
  it('동의·알림은 마쳤지만 사용 모드를 아직 안 골랐다면 모드 단계부터 이어진다', async () => {
    writeLocal({ useMode: null });
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(noSession, 401))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.mode.title })).toBeInTheDocument();
  });
  it('이 기기에서 동의·알림 선택을 마쳤으면 세션이 사라져도 동의를 다시 묻지 않고 주거 정보부터 받는다', async () => {
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(noSession, 401))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>); // test-setup이 동의·알림 선택을 미리 저장해 둔 상태
    expect(await screen.findByRole('heading', { name: oj.setup.dong.title })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: oj.privacy.title })).toBeNull();
  });
  it('동의하지 않으면 아무것도 저장하지 않고 시작할 수 없다', async () => {
    clearLocal();
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(noSession, 401))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
    expect(screen.getByRole('heading', { name: oj.privacy.title })).toBeInTheDocument();
    expect(screen.getAllByText(oj.privacy.pending).length).toBeGreaterThan(0); // 확정 전 항목 표시
    fireEvent.click(screen.getByRole('button', { name: oj.privacy.decline }));
    expect(screen.getByRole('heading', { name: oj.privacy.declinedTitle })).toBeInTheDocument();
    expect(hasConsent()).toBe(false);
  });
  it('동의 → 알림 선택은 따로 저장되고, 이 단계에서 브라우저 권한을 묻지 않는다', async () => {
    clearLocal();
    const ask = vi.fn(); vi.stubGlobal('Notification', { permission: 'default', requestPermission: ask });
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(noSession, 401))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
    fireEvent.click(screen.getByRole('button', { name: oj.privacy.agree }));
    expect(hasConsent()).toBe(true);
    expect(readLocal().notify).toBeNull(); // 알림은 개인정보 동의와 분리
    fireEvent.click(screen.getByRole('button', { name: oj.notify.yes }));
    expect(readLocal().notify).toBe('yes');
    expect(ask).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: oj.mode.title })).toBeInTheDocument(); // 다음은 사용 모드(참여 코드·관심 정보 단계 없음)
    fireEvent.click(screen.getByLabelText(new RegExp(oj.mode.saving.title))); // 비용 절감 + 목표 금액 입력
    fireEvent.change(screen.getByLabelText(oj.mode.goalLabel), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: oj.mode.next }));
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 5000, interests: null }); // 관심 정보는 나중에 홈에서 고른다
    expect(await screen.findByRole('heading', { name: oj.setup.dong.title })).toBeInTheDocument();
  });
  it('알림을 원하지 않아도 계속 쓸 수 있다', async () => {
    clearLocal();
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(noSession, 401))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
    fireEvent.click(screen.getByRole('button', { name: oj.privacy.agree }));
    fireEvent.click(screen.getByRole('button', { name: oj.notify.no }));
    expect(readLocal().notify).toBe('no');
    fireEvent.click(await screen.findByRole('button', { name: oj.mode.next })); // 모드는 기본(편안하게 쓰기)
    expect(readLocal()).toMatchObject({ useMode: 'comfort', savingGoalWon: null });
    expect(await screen.findByRole('heading', { name: oj.setup.dong.title })).toBeInTheDocument();
  });
});

describe('사용 모드·절약 목표', () => {
  it('목표 금액 입력 칸은 비용 절감 모드를 고를 때만 보인다', async () => {
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(noSession, 401))));
    render(<MemoryRouter initialEntries={['/mode']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.mode.title })).toBeInTheDocument();
    expect(screen.queryByLabelText(oj.mode.goalLabel)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(new RegExp(oj.mode.saving.title)));
    fireEvent.change(screen.getByLabelText(oj.mode.goalLabel), { target: { value: '12,000원' } });
    fireEvent.click(screen.getByRole('button', { name: oj.interests.save }));
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 12000 });
  });
  it('절감 모드 홈: 목표 금액만 보여 주고 아낀 요금은 계산해 보여 주지 않는다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 5000 });
    const home = homeWith('live', fc('live'));
    const fetcher = vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home)));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.saving.title)).toBeInTheDocument();
    expect(screen.getByText(/5,000원/)).toBeInTheDocument();
    expect(fetcher.mock.calls.some(([p]) => String(p).endsWith('/report'))).toBe(false); // 리포트(아낀 요금)를 불러오지 않는다
  });
  it('편안하게 쓰기 모드의 홈에는 절약 목표 줄이 없다', async () => {
    writeLocal({ useMode: 'comfort' });
    const home = homeWith('live', fc('live'));
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.home.question)).toBeInTheDocument();
    expect(screen.queryByText(oj.saving.title)).not.toBeInTheDocument();
  });
  it('관심 정보를 아직 고르지 않았으면 홈에 고르기 안내가 한 번 보이고, 고른 뒤에는 사라진다', async () => {
    clearLocal(); writeLocal({ consentVersion: 'draft-0', consentAt: 'x', notify: 'no' });
    const home = homeWith('live', fc('live'));
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home))));
    const { unmount } = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.home.personalize)).toBeInTheDocument();
    unmount();
    writeLocal({ interests: [] });
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    await screen.findByText(oj.home.question);
    expect(screen.queryByText(oj.home.personalize)).toBeNull();
  });
});

describe('주거 정보 입력', () => {
  it('건축 연도·층수 구간은 이 기기에만 저장하고 서버에는 보내지 않는다', async () => {
    const home = makeMockHome('ventilate_ok');
    const fetcher = vi.fn((p: string, init?: RequestInit) => Promise.resolve(p.endsWith('/meta') ? response(mockMeta) : response(home.household, init?.method === 'POST' ? 201 : 200)));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/setup']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByLabelText(/^잘 모르겠어요/));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByLabelText('아파트'));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getAllByText(oj.setup.optional).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText(oj.setup.built['2010s']));
    fireEvent.click(screen.getByLabelText(oj.setup.floor.high));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(screen.getByLabelText(ko.options.has_cooling.yes));
    fireEvent.click(screen.getByRole('button', { name: '시작하기' }));
    await waitFor(() => expect(fetcher.mock.calls.some(([p, i]) => p === '/api/v1/households' && i?.method === 'POST')).toBe(true));
    const post = fetcher.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ dong_code: null, housing_type: 'apartment', has_cooling: 'yes' });
    expect(readLocal()).toMatchObject({ builtBand: '2010s', floorBand: 'high' });
  });
});

describe('예상 실내 온도 연결 지점', () => {
  it('live에서는 예측이 없으므로 숫자를 만들지 않는다', () => {
    const h = homeWith('live', fc('live'));
    expect(activePredictor({ home: h, hours: usableHours(h), mode: 'live' })).toEqual({ kind: 'unavailable' });
  });
  it('데모에서만 예시 값이 나오고 종류가 sample로 표시된다', () => {
    const h = homeWith('demo', fc('demo'));
    expect(activePredictor({ home: h, hours: usableHours(h), mode: 'demo' }).kind).toBe('sample');
  });
  it('예보가 missing이면 시간대가 비고, 가장 더운 시간은 상대 비교로 찾는다', () => {
    expect(usableHours(homeWith('live', fc('live', 'missing')))).toEqual([]);
    expect(hottestHour(usableHours(homeWith('live', fc('live'))))?.temp_c).toBe(33);
  });
});

describe('리포트 탭·난방 제외', () => {
  it('하단 메뉴에 전기 절약 리포트 탭이 있고 서버 리포트를 보여 준다', async () => {
    const report = { report_version: 'v', period_days: 7, ventilation_done_count: 2, saved_cooling_minutes: 90, saved_kwh: 0.5, saved_won: 150, tariff_basis: 'assumed', protected_minutes: 0, protective_done_count: 0, comfort_total: 2, comfort_ok_rate: 0.5, hot_to_ok_count: 1 };
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(report))));
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.report.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '리포트' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('heading', { name: ko.history.report.title(7) })).toBeInTheDocument();
  });
  it('우리 집 설정에 난방 항목이 없다', async () => {
    const home = makeMockHome('ventilate_ok');
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home.household))));
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    expect(await screen.findByText(ko.settings.dong)).toBeInTheDocument();
    expect(screen.queryByText(ko.settings.heating)).not.toBeInTheDocument();
  });
});

describe('홈·정보 화면', () => {
  it('live 홈: 예측이 없으면 바깥 기온을 크게 보이고 예상 실내 온도는 준비 중이라 밝힌다', async () => {
    const home = homeWith('live', fc('live'));
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.home.question)).toBeInTheDocument();
    expect(screen.getByText(oj.home.predPending)).toBeInTheDocument();
    expect(screen.queryByText(oj.home.predSample)).not.toBeInTheDocument();
    expect(screen.queryByText(oj.home.alertTitle)).not.toBeInTheDocument(); // 평상시에는 폭염 배너가 없다
  });
  it('데모 홈: 예상 실내 온도 자리에 예시 데이터 표시가 붙는다', async () => {
    const home = homeWith('demo', fc('demo'));
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(mockMeta) : response(home))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.home.predSample)).toBeInTheDocument();
    expect(screen.getByText(oj.home.predLabel)).toBeInTheDocument();
  });
  it('예보를 못 받으면 가장 더운 시간을 지어내지 않는다', async () => {
    const home = homeWith('live', fc('live', 'missing'));
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.home.hottestMissing)).toBeInTheDocument();
  });
  it('관심 정보로 고른 것이 알약 메뉴로, 나머지는 목록으로 나온다', async () => {
    writeLocal({ interests: ['weather'] });
    const home = homeWith('live', fc('live'));
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    const pills = await screen.findByRole('navigation', { name: oj.home.menuLabel });
    expect(within(pills).getByRole('link', { name: '날씨 정보' })).toBeInTheDocument();
    expect(within(pills).queryByRole('link', { name: '실내 온도' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: oj.home.moreLabel })).getByRole('link', { name: '실내 온도' })).toHaveAttribute('href', '/info/indoor');
  });
  it('폭염 권고가 있을 때만 배너가 나타나고, 누르면 안내가 열린다. 안전 탭은 없다', async () => {
    const hot = homeWith('live', fc('live'), 'cooling_required');
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(hot))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(oj.home.alertTitle) }));
    expect(screen.getByRole('dialog', { name: oj.heat.title })).toBeInTheDocument();
    expect(screen.getByText(oj.heat.noAlert)).toBeInTheDocument(); // 특보 미연결 고지 유지
    expect(screen.queryByRole('link', { name: '안전' })).not.toBeInTheDocument();
  });
  it('정보 상세: 날씨는 기온·습도, 실내 온도는 live에서 준비 중', async () => {
    const home = homeWith('live', fc('live'));
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home))));
    const { unmount } = render(<MemoryRouter initialEntries={['/info/weather']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: '날씨 정보' })).toBeInTheDocument();
    expect(await screen.findByText(oj.info.weather.humidity)).toBeInTheDocument();
    unmount();
    render(<MemoryRouter initialEntries={['/info/indoor']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.info.indoor.pending)).toBeInTheDocument();
  });
  it('알림 상세: 켜기·끄기 선택이 저장된다', async () => {
    const home = homeWith('live', fc('live'));
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home))));
    render(<MemoryRouter initialEntries={['/info/alerts']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.info.alerts.want }));
    expect(readLocal().notify).toBe('yes');
  });
  it('체감 응답: 누르면 comfort-feedback으로 저장되고 선택이 표시된다', async () => {
    const home = homeWith('live', fc('live'));
    const fetcher = vi.fn((p: string, init?: RequestInit) => Promise.resolve(p.endsWith('/meta') ? response(live) : p.endsWith('/comfort-feedback') ? response({ comfort_feedback_id: 'c1', recommendation_id: 'mock-recommendation-1', feeling: JSON.parse(init!.body as string).feeling, created_at: 'x', duplicate: false }, 201) : response(home)));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/feedback']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.feedback.options.hot.label }));
    await waitFor(() => expect(screen.getByRole('button', { name: oj.feedback.options.hot.label })).toHaveAttribute('aria-pressed', 'true'));
    const call = fetcher.mock.calls.find(([p]) => p.endsWith('/comfort-feedback'))!;
    expect(JSON.parse(call[1]!.body as string)).toMatchObject({ feeling: 'hot', recommendation_id: 'mock-recommendation-1' });
  });
  it('알림 답 버튼(?from=push&pick=hot): 한 번만 기록하고 고마움 안내를 보여 준다', async () => {
    const home = homeWith('live', fc('live'));
    const fetcher = vi.fn((p: string, init?: RequestInit) => Promise.resolve(p.endsWith('/meta') ? response(live) : p.endsWith('/comfort-feedback') ? response({ comfort_feedback_id: 'c1', recommendation_id: 'mock-recommendation-1', feeling: JSON.parse(init!.body as string).feeling, created_at: 'x', duplicate: false }, 201) : response(home)));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/feedback?from=push&pick=hot']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.feedback.thanks)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: oj.feedback.toHome })).toHaveAttribute('href', '/home');
    expect(fetcher.mock.calls.filter(([p]) => p.endsWith('/comfort-feedback'))).toHaveLength(1);
  });
  it('알림 없이 /feedback을 열면(pick 없음) 자동 기록하지 않는다', async () => {
    const home = homeWith('live', fc('live'));
    const fetcher = vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(home)));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/feedback?from=push']}><App/></MemoryRouter>);
    await screen.findByRole('button', { name: oj.feedback.options.hot.label });
    expect(fetcher.mock.calls.some(([p]) => p.endsWith('/comfort-feedback'))).toBe(false);
    expect(screen.queryByText(oj.feedback.thanks)).toBeNull();
  });
});

describe('새 디자인(대시보드)', () => {
  const stub = (home: HomeResponse, meta: typeof live | typeof mockMeta = live) => vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(meta) : response(home))));
  it('/dash 로 들어오면 새 디자인으로 바뀌고 홈이 열린다', async () => {
    setTheme('classic'); stub(homeWith('live', fc('live')));
    render(<MemoryRouter initialEntries={['/dash']}><App/></MemoryRouter>);
    expect(await screen.findByLabelText(oj.dash.outdoor)).toBeInTheDocument();
    expect(getTheme()).toBe('dash'); setTheme('classic');
  });
  it('데모: 예상 실내 온도 다이얼과 바깥·집 안 비교 줄이 보이고 예시 데이터로 표시된다', async () => {
    setTheme('dash'); stub(homeWith('demo', fc('demo')), mockMeta);
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByRole('img', { name: new RegExp(oj.dash.dialLabel) })).toBeInTheDocument();
    expect(screen.getAllByText(oj.dash.sample).length).toBeGreaterThan(0);
    expect(screen.getByRole('img', { name: new RegExp(oj.dash.indoorShort) })).toBeInTheDocument();
    setTheme('classic');
  });
  it('실서버(예측 없음): 다이얼에 숫자를 만들지 않고 준비 중이라고 밝힌다', async () => {
    setTheme('dash'); stub(homeWith('live', fc('live')));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.dash.pending)).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: new RegExp(oj.dash.indoorShort) })).toBeNull();
    setTheme('classic');
  });
  it('시간대별 화면: 예보 시간만큼 막대가 그려지고 가장 더운 시간이 강조된다', async () => {
    setTheme('dash'); stub(homeWith('live', fc('live')));
    render(<MemoryRouter initialEntries={['/hourly']}><App/></MemoryRouter>);
    const chart = await screen.findByRole('img', { name: oj.dash.chartLabel });
    expect(chart.querySelectorAll('.bars__col')).toHaveLength(3);
    expect(chart.querySelector('.is-on .bars__bub')?.textContent).toMatch(/33/);
    setTheme('classic');
  });
  it('예보가 없으면 막대를 만들지 않고 안내한다', async () => {
    setTheme('dash'); stub(homeWith('live', fc('live', 'missing')));
    render(<MemoryRouter initialEntries={['/hourly']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.dash.hourlyEmpty)).toBeInTheDocument();
    setTheme('classic');
  });
});
