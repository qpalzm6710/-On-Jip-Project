// 온집 UX 재설계: 시작·동의 흐름, 주거 정보, 예측 연결 지점, 홈·안전·체감 화면
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import type { HomeResponse } from './contracts';
import { ko } from './copy/ko';
import { makeMockHome, mockMeta } from './mock';
import { oc } from './onjip/connect-copy';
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
/** 냉방기가 '있어요'가 아닌 집이 [4단계]에서 받는 권고(D-046, rules/engine.py): 냉방 대신 더위 주의. */
function noCoolingDanger(mode: 'demo' | 'live') {
  const h = homeWith(mode, fc(mode), 'heat_guardrail');
  h.household.has_cooling = 'no';
  h.recommendation.action_code = 'HEAT_WARNING';
  h.recommendation.reason_codes = ['HEAT_RISK_GUARDRAIL', 'COOLING_UNAVAILABLE'];
  h.recommendation.message = '집 안이 30.5℃까지 올랐어요. 참으면 위험한 온도예요. 물을 자주 드시고, 어지럽거나 몸이 안 좋으면 주변에 도움을 요청하거나 119에 연락해 주세요.';
  return h;
}

/** 계정·동의가 있는 서버를 흉내 낸다(D-050·D-060). 상태는 시험이 바꿀 수 있다. */
const consentDocument = {
  version: 'draft-2', status: 'draft' as const, purposes: ['집 안 더위 안내를 위해'],
  required_items: [{ name: '아이디, 비밀번호', note: '' }, { name: '이메일', note: '비밀번호를 다시 정할 때만 씁니다' }],
  optional_items: [{ name: '집 안 온도·습도', note: '' }], not_collected: ['이름, 전화번호, 상세 주소'],
  location_use: { description: '위치는 저장하지 않습니다.', stored: false, legal_review: 'pending' as const },
  retention: '회원 탈퇴 시까지 보관합니다.', refusal: '동의하지 않으면 이용할 수 없습니다.', controller: null, privacy_officer: null,
};
type Fake = { signedIn: boolean; household: boolean; consents: { kind: 'privacy' | 'notify'; version: string; agreed: boolean; created_at: string }[]; calls: { path: string; method: string; body: unknown }[] };
function fakeServer(meta: typeof live | typeof mockMeta, start: Partial<Fake> = {}) {
  const state: Fake = { signedIn: false, household: false, consents: [], calls: [], ...start };
  const account = () => ({ login_id: 'hyunji_01', has_household: state.household, email_masked: 're***@example.invalid', consents: state.consents });
  const fetcher = vi.fn((p: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET', body = init?.body ? JSON.parse(init.body as string) : undefined;
    state.calls.push({ path: p, method, body });
    const ok = (data: unknown, status = 200) => Promise.resolve(response(data, status));
    if (p.endsWith('/meta')) return ok(meta);
    if (p.endsWith('/consent-document')) return ok(consentDocument);
    if (p.endsWith('/accounts') || p.endsWith('/login')) { state.signedIn = true; return ok(account(), p.endsWith('/accounts') ? 201 : 200); }
    if (!state.signedIn) return ok(noSession, 401);
    if (p.endsWith('/account')) return ok(account());
    if (p.endsWith('/consents')) {
      const row = { ...(body as { kind: 'privacy' | 'notify'; version: string; agreed: boolean }), created_at: '2026-11-24T03:00:00Z' };
      state.consents = [...state.consents.filter(c => c.kind !== row.kind), row];
      return ok(row, 201);
    }
    if (p.endsWith('/households') && method === 'POST') { state.household = true; return ok({ ...makeMockHome('ventilate_ok').household, mode: meta.mode }, 201); }
    if (!state.household) return ok(noSession, 401);
    if (p.endsWith('/households/current')) return ok({ ...makeMockHome('ventilate_ok').household, mode: meta.mode });
    return ok(homeWith(meta.mode, fc(meta.mode)));
  });
  vi.stubGlobal('fetch', fetcher);
  return state;
}
const agreed = (kind: 'privacy' | 'notify', yes = true, version = 'draft-2') => ({ kind, version, agreed: yes, created_at: '2026-11-20T00:00:00Z' });
async function signUp() {
  fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
  fireEvent.change(await screen.findByLabelText(oc.account.loginId), { target: { value: 'hyunji_01' } });
  fireEvent.change(screen.getByLabelText(oc.account.password), { target: { value: 'long-enough-pw' } });
  fireEvent.change(screen.getByLabelText(oc.account.email), { target: { value: 'resident@example.invalid' } });
  fireEvent.click(screen.getByRole('button', { name: oc.account.signup }));
}

describe('시작·동의 흐름', () => {
  it('처음 접속하면 소개부터 보이고, 다음은 계정 만들기다(참여 코드는 없다)', async () => {
    clearLocal();
    fakeServer(live);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.intro.title)).toBeInTheDocument();
    expect(oj.slogan).toBe('밖의 날씨를 넘어, 우리 집의 온도를 생각하다.');
    fireEvent.click(screen.getByRole('button', { name: oj.intro.start }));
    expect(await screen.findByRole('heading', { name: oc.account.signupTitle })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: ko.login.title })).toBeNull();
    expect(screen.getByRole('button', { name: oc.account.signup })).toBeDisabled(); // 아이디·비밀번호·이메일을 넣기 전
  });
  it('가입하면 서버의 동의 문서를 그대로 보여 주고, 동의·알림 선택을 서버에 기록한다', async () => {
    clearLocal();
    const ask = vi.fn(); vi.stubGlobal('Notification', { permission: 'default', requestPermission: ask });
    const server = fakeServer(live);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    await signUp();
    expect(server.calls.find(c => c.path.endsWith('/accounts'))?.body).toEqual({ login_id: 'hyunji_01', password: 'long-enough-pw', email: 'resident@example.invalid' });
    expect(await screen.findByRole('heading', { name: oj.privacy.title })).toBeInTheDocument();
    expect(screen.getByText('이메일')).toBeInTheDocument(); // 서버 문서의 항목
    expect(screen.getByText(consentDocument.retention)).toBeInTheDocument();
    expect(screen.getAllByText(oc.consent.pending).length).toBe(2); // 정해지지 않은 책임자는 지어내지 않는다
    expect(screen.getByText(oc.consent.draftTitle)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: oj.privacy.agree }));
    expect(await screen.findByRole('heading', { name: oj.notify.title })).toBeInTheDocument();
    expect(server.consents).toEqual([expect.objectContaining({ kind: 'privacy', version: 'draft-2', agreed: true })]);
    expect(hasConsent()).toBe(true);
    expect(readLocal().notify).toBeNull(); // 알림은 개인정보 동의와 분리
    fireEvent.click(screen.getByRole('button', { name: oj.notify.yes }));
    expect(await screen.findByRole('heading', { name: oj.mode.title })).toBeInTheDocument();
    expect(server.consents).toContainEqual(expect.objectContaining({ kind: 'notify', agreed: true }));
    expect(readLocal().notify).toBe('yes');
    expect(ask).not.toHaveBeenCalled(); // 이 단계에서 브라우저 권한을 묻지 않는다
    const next = screen.getByRole('button', { name: oj.mode.next });
    expect(next).toBeDisabled(); // 비용 절감 모드(기본)에서는 목표를 정하기 전에는 넘어갈 수 없다
    fireEvent.change(screen.getByLabelText(oj.goal.inputLabel), { target: { value: '65000' } });
    expect(screen.getByLabelText(oj.goal.inputLabel)).toHaveValue('65,000');
    fireEvent.click(next);
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 65000, lastMonthBillWon: null, interests: null });
    expect(await screen.findByRole('heading', { name: oj.setup.dong.title })).toBeInTheDocument(); // 가구가 없으면 다음은 주거 정보
  });
  it('동의하지 않으면 서버에 기록하지 않고 시작할 수 없다', async () => {
    clearLocal();
    const server = fakeServer(live);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    await signUp();
    fireEvent.click(await screen.findByRole('button', { name: oj.privacy.decline }));
    expect(screen.getByRole('heading', { name: oj.privacy.declinedTitle })).toBeInTheDocument();
    expect(hasConsent()).toBe(false);
    expect(server.consents).toEqual([]);
  });
  it('알림을 원하지 않아도 계속 쓸 수 있다', async () => {
    clearLocal();
    const server = fakeServer(live);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    await signUp();
    fireEvent.click(await screen.findByRole('button', { name: oj.privacy.agree }));
    fireEvent.click(await screen.findByRole('button', { name: oj.notify.no }));
    fireEvent.click(await screen.findByLabelText(new RegExp(oj.mode.comfort.title))); // 쾌적함 우선 모드는 목표 없이도 넘어간다
    expect(server.consents).toContainEqual(expect.objectContaining({ kind: 'notify', agreed: false }));
    expect(screen.queryByLabelText(oj.goal.inputLabel)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: oj.mode.next }));
    expect(readLocal()).toMatchObject({ notify: 'no', useMode: 'comfort', savingGoalWon: null });
    expect(await screen.findByRole('heading', { name: oj.setup.dong.title })).toBeInTheDocument();
  });
  it('다른 기기에서 로그인하면 서버 기록을 읽어 마친 단계를 다시 묻지 않는다', async () => {
    clearLocal(); // 새 기기
    writeLocal({ useMode: 'comfort' });
    fakeServer(live, { household: true, consents: [agreed('privacy'), agreed('notify', false)] });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
    fireEvent.click(await screen.findByRole('radio', { name: oc.account.tabLogin }));
    fireEvent.change(screen.getByLabelText(oc.account.loginId), { target: { value: 'hyunji_01' } });
    fireEvent.change(screen.getByLabelText(oc.account.password), { target: { value: 'long-enough-pw' } });
    expect(screen.queryByLabelText(oc.account.email)).toBeNull(); // 로그인에는 이메일을 묻지 않는다
    fireEvent.click(screen.getByRole('button', { name: oc.account.login }));
    expect(await screen.findByRole('heading', { name: oj.home.title })).toBeInTheDocument();
    expect(readLocal()).toMatchObject({ consentVersion: 'draft-2', notify: 'no' });
  });
  it('이미 로그인돼 있고 모두 마쳤으면 /start는 바로 홈으로 보낸다', async () => {
    fakeServer(live, { signedIn: true, household: true, consents: [agreed('privacy'), agreed('notify')] });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.home.title })).toBeInTheDocument();
  });
  it('동의 문서가 바뀌었으면 로그인한 사람도 다시 동의를 받는다', async () => {
    fakeServer(live, { signedIn: true, household: true, consents: [agreed('privacy', true, 'draft-1'), agreed('notify')] });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.privacy.title })).toBeInTheDocument();
    expect(hasConsent()).toBe(false);
  });
  it('동의 전에는 주소를 직접 열어도 시작 화면부터 거친다', async () => {
    clearLocal();
    fakeServer(live);
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.intro.title)).toBeInTheDocument();
  });
  it('동의·알림은 마쳤지만 사용 모드를 아직 안 정했다면 모드 단계부터 이어진다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: null });
    fakeServer(live, { signedIn: true, consents: [agreed('privacy'), agreed('notify')] });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.mode.title })).toBeInTheDocument();
  });
  it('로그인이 풀린 채 주거 정보를 저장하려 하면(401) 시작 화면으로 돌아온다', async () => {
    const region = { dong_code: '4111515000', sido: '경기도', sigungu: '수원시 팔달구', eupmyeondong: '행궁동', label: '수원시 팔달구 행궁동' };
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : p.endsWith('/consent-document') ? response(consentDocument) : p.includes('/regions') ? response({ items: [region] }) : response(noSession, 401))));
    render(<MemoryRouter initialEntries={['/setup']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('radio', { name: new RegExp(ko.setup.unknown) }));
    fireEvent.click(screen.getByRole('button', { name: oj.setup.next }));
    fireEvent.click(await screen.findByRole('radio', { name: '아파트' }));
    fireEvent.click(screen.getByRole('button', { name: oj.setup.next }));
    fireEvent.click(await screen.findByRole('button', { name: oj.setup.skip }));
    fireEvent.click(await screen.findByRole('radio', { name: ko.options.has_cooling.no }));
    fireEvent.click(screen.getByRole('button', { name: oj.setup.next }));
    fireEvent.click(await screen.findByRole('radio', { name: ko.options.pays_electricity_separately.unknown }));
    fireEvent.click(screen.getByRole('button', { name: oj.setup.finish }));
    expect(await screen.findByText(oj.intro.title)).toBeInTheDocument();
  });
  it('비밀번호를 잊었으면 아이디·이메일로 코드를 받아 다시 정한다', async () => {
    clearLocal();
    const server = fakeServer(live);
    vi.mocked(fetch).mockImplementation(((p: string, init?: RequestInit) => {
      server.calls.push({ path: p, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body as string) : undefined });
      if (p.endsWith('/meta')) return Promise.resolve(response(live));
      if (p.endsWith('/consent-document')) return Promise.resolve(response(consentDocument));
      if (p.includes('/password-reset')) return Promise.resolve(response(undefined, 204));
      return Promise.resolve(response(noSession, 401));
    }) as typeof fetch);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
    fireEvent.click(await screen.findByRole('radio', { name: oc.account.tabLogin }));
    fireEvent.click(screen.getByRole('button', { name: oc.account.forgot }));
    fireEvent.change(screen.getByLabelText(oc.account.loginId), { target: { value: 'hyunji_01' } });
    fireEvent.change(screen.getByLabelText(oc.account.email), { target: { value: 'resident@example.invalid' } });
    fireEvent.click(screen.getByRole('button', { name: oc.reset.request }));
    fireEvent.change(await screen.findByLabelText(oc.reset.code), { target: { value: ' the-code ' } });
    fireEvent.change(screen.getByLabelText(oc.reset.newPassword), { target: { value: 'brand-new-pw' } });
    fireEvent.click(screen.getByRole('button', { name: oc.reset.confirm }));
    expect(await screen.findByText(oc.reset.done)).toBeInTheDocument();
    expect(server.calls.find(c => c.path.endsWith('/password-reset/confirm'))?.body).toEqual({ token: 'the-code', new_password: 'brand-new-pw' });
    expect(screen.getByRole('heading', { name: oc.account.loginTitle })).toBeInTheDocument();
  });
});

describe('이번 달 전기요금 목표', () => {
  const stub = (home = homeWith('live', fc('live'))) => vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : p.endsWith('/report') ? response({ report_version: 'v', period_days: 30, ventilation_done_count: 2, saved_cooling_minutes: 60, saved_won: 999, tariff_basis: 'assumed', protected_minutes: 0, protective_done_count: 0, comfort_total: 1, comfort_ok_rate: 1, hot_to_ok_count: 0 }) : response(home))));
  it('/mode 화면: 비용 절감 모드에서만 목표 영역이 보이고, 칩이나 직접 입력으로 정하며 지난달 요금은 선택으로 저장한다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: null });
    stub();
    render(<MemoryRouter initialEntries={['/mode']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.mode.title })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(new RegExp(oj.mode.comfort.title))); // 쾌적함 우선: 목표 영역이 사라진다
    expect(screen.queryByLabelText(oj.goal.inputLabel)).toBeNull();
    fireEvent.click(screen.getByLabelText(new RegExp(oj.mode.saving.title))); // 다시 비용 절감: 나타난다
    expect(screen.getByLabelText(oj.goal.inputLabel)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(oj.goal.inputLabel), { target: { value: '12,000원' } });
    fireEvent.change(screen.getByLabelText(oj.goal.billLabel), { target: { value: '62000' } });
    fireEvent.click(screen.getByRole('button', { name: oj.goal.save }));
    expect(readLocal()).toMatchObject({ savingGoalWon: 12000, lastMonthBillWon: 62000 });
  });
  it('홈: 목표 카드가 가장 크게 보이고, 받을 수 없는 요금은 지어내지도 개발용 문구로 알리지도 않는다', async () => {
    writeLocal({ savingGoalWon: 50000, lastMonthBillWon: 62000 });
    stub();
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeInTheDocument();
    expect(screen.getAllByText('50,000원').length).toBeGreaterThan(0);
    expect(screen.getByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeInTheDocument();
    expect(screen.getByText(oj.goal.today.title)).toBeInTheDocument();
    expect(screen.getByText(oj.goal.meter.lower('12,000원'))).toBeInTheDocument(); // 입력한 두 값의 차이만 계산한다
    expect(screen.queryByText(/서버 연동|집계 전|예상 전기요금/)).toBeNull(); // 개발용 문구가 사용자 화면에 없다
    expect(document.querySelector('.gl-meter__bar')).toBeNull(); // 실제 요금 데이터가 없으면 진행률 막대도 없다
  });
  it('홈: 목표가 없으면 설정 카드가 먼저 나오고, 금액을 입력하면 바로 시작된다. 지난달 요금이 없으면 비교하지 않는다', async () => {
    writeLocal({ savingGoalWon: null, goalMonth: null });
    stub();
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    const start = await screen.findByRole('button', { name: oj.goal.start });
    expect(start).toBeDisabled();
    fireEvent.change(screen.getByLabelText(oj.goal.inputLabel), { target: { value: '70000' } });
    fireEvent.click(start);
    expect(readLocal()).toMatchObject({ savingGoalWon: 70000, useMode: 'saving' });
    expect(await screen.findByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeInTheDocument();
    expect(screen.queryByText(/낮은 목표|높은 목표/)).toBeNull(); // 지난달 요금을 적지 않으면 비교하지 않는다
  });
  it('달이 바뀌면 이번 달 목표를 다시 정하도록 권한다', async () => {
    writeLocal({ savingGoalWon: 50000, goalMonth: '2020-01' });
    stub();
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.goal.keep('50,000원') }));
    expect(readLocal().goalMonth).not.toBe('2020-01');
  });
  it('오늘의 냉방 상태: 폭염 권고에서는 건강이 먼저라는 한 줄이 나온다', async () => {
    writeLocal({ savingGoalWon: 50000 });
    stub(homeWith('demo', fc('demo'), 'heat_alert'));
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(mockMeta) : response(homeWith('demo', fc('demo'), 'heat_alert')))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.healthFirst)).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(await screen.findByRole('heading', { name: ko.setup.electricity.title })).toBeInTheDocument(); // D-037 전기요금 제도 안내를 가르는 문항
    fireEvent.click(screen.getByLabelText(ko.options.pays_electricity_separately.yes));
    fireEvent.click(screen.getByRole('button', { name: '시작하기' }));
    await waitFor(() => expect(fetcher.mock.calls.some(([p, i]) => p === '/api/v1/households' && i?.method === 'POST')).toBe(true));
    const post = fetcher.mock.calls.find(([, i]) => i?.method === 'POST')!;
    // 건축 연도·층수 구간은 보내지 않는다. 시작 흐름에서 정한 이번 달 목표는 가구에 함께 저장한다(D-053).
    expect(JSON.parse(post[1]!.body as string)).toEqual({ dong_code: null, housing_type: 'apartment', has_cooling: 'yes', pays_electricity_separately: 'yes', monthly_budget_won: 50000 });
    expect(readLocal()).toMatchObject({ builtBand: '2010s', floorBand: 'high' });
  });
  it('주거 형태는 서버가 받는 종류를 모두 고를 수 있고, 냉방기기 문항은 건너뛸 수 없다', async () => {
    const home = makeMockHome('ventilate_ok');
    const fetcher = vi.fn((p: string, init?: RequestInit) => Promise.resolve(p.endsWith('/meta') ? response(mockMeta) : response(home.household, init?.method === 'POST' ? 201 : 200)));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/setup']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByLabelText(/^잘 모르겠어요/));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    for (const label of Object.values(ko.options.housing_type)) expect(await screen.findByLabelText(label)).toBeInTheDocument(); // 오피스텔·그 밖의 주택 포함
    fireEvent.click(screen.getByLabelText(ko.options.housing_type.officetel));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(screen.getByRole('button', { name: oj.setup.skip })); // 건축 연도·층수만 건너뛸 수 있다
    expect(await screen.findByRole('heading', { name: oj.setup.cooling.title })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: oj.setup.skip })).toBeNull();
    expect(screen.getByRole('button', { name: '다음' })).toBeDisabled(); // 고르기 전에는 넘어갈 수 없다
    fireEvent.click(screen.getByLabelText(ko.options.has_cooling.unknown));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByLabelText(ko.options.pays_electricity_separately.no));
    fireEvent.click(screen.getByRole('button', { name: '시작하기' }));
    await waitFor(() => expect(fetcher.mock.calls.some(([p, i]) => p === '/api/v1/households' && i?.method === 'POST')).toBe(true));
    const post = fetcher.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(JSON.parse(post[1]!.body as string)).toMatchObject({ housing_type: 'officetel', has_cooling: 'unknown' });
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
    expect(await screen.findByRole('heading', { name: oj.goal.report.behaviorTitle })).toBeInTheDocument(); // 냉방 행동 영역
    expect(await screen.findByText(oj.goal.report.counts.ventilation)).toBeInTheDocument();
    expect(screen.queryByText(/서버 연동|집계 전/)).toBeNull();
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
  it('위험 단계(폭염 안전 가드레일)일 때만 배너가 나타나고, 누르면 안내가 열린다. 안전 탭은 없다', async () => {
    const hot = homeWith('live', fc('live'), 'heat_guardrail');
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(hot))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(oj.home.alertTitle) }));
    const sheet = screen.getByRole('dialog', { name: oj.heat.title });
    expect(within(sheet).getByText(oj.heat.doCooling)).toBeInTheDocument(); // 서버가 냉방을 권한 집에는 냉방 안내가 맨 앞에 나온다
    expect(screen.getByText(oj.heat.noAlert)).toBeInTheDocument(); // 특보 미연결 고지 유지
    expect(screen.queryByRole('link', { name: '안전' })).not.toBeInTheDocument();
  });
  it('[3단계] 냉방 권고는 위험 단계가 아니다: 배너와 폭염 색은 없고, 건강이 먼저라는 한 줄은 나온다', async () => {
    const warm = homeWith('live', fc('live'), 'cooling_required');
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(warm))));
    const view = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.healthFirst)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: new RegExp(oj.home.alertTitle) })).toBeNull();
    expect(view.container.querySelector('[data-heat="on"]')).toBeNull();
  });
  it('냉방기가 없는 집의 위험 단계(HEAT_WARNING): 배너가 나타나고, 에어컨을 켜라는 말 없이 물·119와 기후보험 안내가 나온다', async () => {
    const danger = noCoolingDanger('live');
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(danger))));
    const view = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.healthFirstNoCooling)).toBeInTheDocument();
    expect(screen.queryByText(oj.goal.healthFirst)).toBeNull();
    expect(view.container.querySelector('[data-heat="on"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(oj.home.alertTitle) }));
    const sheet = screen.getByRole('dialog', { name: oj.heat.title });
    expect(within(sheet).getByText(danger.recommendation.message)).toBeInTheDocument(); // 서버 문구(물·도움 요청·119)를 그대로 보인다
    expect(within(sheet).queryByText(oj.heat.doCooling)).toBeNull();
    expect(within(sheet).queryByText(/에어컨/)).toBeNull();
    expect(within(sheet).getByText(danger.safety_benefit!.safety_notice!)).toBeInTheDocument();
  });
  it('시연 폭염 상황에서도 냉방기가 없는 집에는 에어컨 문구가 나오지 않는다', async () => {
    const demoHot = homeWith('demo', fc('demo'), 'heat_alert');
    demoHot.recommendation.action_code = 'HEAT_WARNING';
    demoHot.recommendation.reason_codes = ['DEMO_HEAT_ALERT', 'COOLING_UNAVAILABLE'];
    demoHot.household.has_cooling = 'no';
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(mockMeta) : response(demoHot))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.healthFirstNoCooling)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(oj.home.alertTitle) }));
    expect(within(screen.getByRole('dialog', { name: oj.heat.title })).queryByText(/에어컨/)).toBeNull();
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
    expect(await screen.findByRole('heading', { name: oj.dash.thermal.title })).toBeInTheDocument();
    expect(getTheme()).toBe('dash'); setTheme('classic');
  });
  it('새 디자인 홈: 추정 실내 온도는 숫자로 보이지 않고 수준(낮음·보통·높음)과 시간대 변화, 바깥 온도가 보이며 예시로 표시된다', async () => {
    setTheme('dash'); stub(homeWith('demo', fc('demo')), mockMeta);
    const { container } = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.dash.thermal.title })).toBeInTheDocument();
    const card = container.querySelector('.tc') as HTMLElement;
    expect(card.querySelector('.tc-level')?.textContent).toMatch(/낮음|보통|높음/); // 현재 열환경 수준
    expect(within(card).getByLabelText(oj.dash.thermal.periodsTitle)).toBeInTheDocument(); // 오전·오후·저녁
    expect(within(card).getAllByText(oj.dash.sample).length).toBeGreaterThan(0); // 예시 데이터 표시
    expect(card).toHaveTextContent('18°'); // 바깥 온도(실제 값)는 숫자로
    expect(card.textContent).not.toMatch(/30\.5|\+\d+\.\d°/); // 추정한 실내 온도(30.5)와 차이 숫자는 없다
    expect(within(card).getByRole('link', { name: new RegExp(oj.dash.thermal.detail) })).toHaveAttribute('href', '/hourly');
    expect(within(screen.getByRole('navigation', { name: oj.home.menuLabel })).getAllByRole('link')).toHaveLength(4);
    setTheme('classic');
  });
  it('새 디자인 홈(예측 없음): 시간대별은 비우고 지금 상태만 서버 권고로 보여 주며 어떤 실내 숫자도 만들지 않는다', async () => {
    setTheme('dash'); stub(homeWith('live', fc('live'), 'cooling_required'));
    const { container } = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    await screen.findByRole('heading', { name: oj.dash.thermal.title });
    const card = container.querySelector('.tc') as HTMLElement;
    expect(card.querySelector('.tc-level')?.textContent).toBe('높음'); // 서버가 냉방 필요라고 한 지금 상태
    expect(within(card).queryByLabelText(oj.dash.thermal.periodsTitle)).toBeNull(); // 시간대별은 비어 있다
    expect(within(card).queryByText(oj.dash.sample)).toBeNull();
    setTheme('classic');
  });
  it('새 디자인 홈(예측도 서버 신호도 없음): 준비 중으로 비운다', async () => {
    setTheme('dash'); stub(homeWith('live', fc('live'), 'ventilate_ok'));
    const { container } = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    await screen.findByRole('heading', { name: oj.dash.thermal.title });
    expect((container.querySelector('.tc') as HTMLElement).querySelector('.tc-level')?.textContent).toBe(oj.dash.thermal.pending);
    setTheme('classic');
  });
  it('시간대별 화면(데모): 열환경 상세(설명·막대·시간대·오늘의 안내)가 있고 추정 온도 숫자는 없으며 예시로 표시된다', async () => {
    setTheme('dash'); stub(homeWith('demo', fc('demo')), mockMeta);
    const { container } = render(<MemoryRouter initialEntries={['/hourly']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.dash.thermal.title })).toBeInTheDocument();
    const card = container.querySelector('.tc--detail') as HTMLElement;
    expect(within(card).getByRole('img', { name: new RegExp(oj.dash.thermal.scaleLabel) })).toBeInTheDocument(); // 막대
    expect(within(card).getByRole('heading', { name: oj.dash.thermal.periodsTitle })).toBeInTheDocument();
    expect(within(card).getByRole('heading', { name: oj.dash.thermal.tipTitle })).toBeInTheDocument();
    expect(within(card).getByText(oj.dash.thermal.sampleNote)).toBeInTheDocument(); // 예시 데이터 구분
    expect(card.textContent).not.toMatch(/\d+\.\d°/); // 추정 온도 숫자 없음
    expect(screen.getByRole('heading', { name: oj.dash.factors.title })).toBeInTheDocument(); // 추정에 쓰는 정보
    setTheme('classic');
  });
  it('시간대별 화면(예측 없음): 시간대별 열환경 대신 준비 중 안내가 나온다', async () => {
    setTheme('dash'); stub(homeWith('live', fc('live'), 'ventilate_ok'));
    const { container } = render(<MemoryRouter initialEntries={['/hourly']}><App/></MemoryRouter>);
    await screen.findByRole('heading', { name: oj.dash.thermal.title });
    const card = container.querySelector('.tc--detail') as HTMLElement;
    expect(within(card).getAllByText(oj.dash.thermal.pendingText).length).toBeGreaterThan(0);
    expect(within(card).queryByRole('heading', { name: oj.dash.thermal.periodsTitle })).toBeNull();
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

describe('사용 모드와 목표 연결', () => {
  const stub = (home = homeWith('live', fc('live'))) => vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : p.endsWith('/report') ? response({ report_version: 'v', period_days: 7, ventilation_done_count: 1, saved_cooling_minutes: 30, protected_minutes: 0, protective_done_count: 0, comfort_total: 1, comfort_ok_rate: 1, hot_to_ok_count: 0 }) : response(home))));
  it('비용 절감 모드의 홈: 목표 카드와 오늘의 냉방이 보인다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 50000 });
    stub();
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeInTheDocument();
    expect(screen.getByText(oj.goal.today.title)).toBeInTheDocument();
    expect(screen.queryByText(oj.goal.comfortToday.title)).toBeNull();
  });
  it('쾌적함 우선 모드의 홈: 목표 영역은 없고 오늘의 실내 쾌적함 가이드가 나온다', async () => {
    writeLocal({ useMode: 'comfort', savingGoalWon: 50000 }); // 목표가 남아 있어도 보여 주지 않는다
    stub();
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.comfortToday.title)).toBeInTheDocument();
    expect(screen.queryByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeNull();
    expect(screen.queryByText(oj.goal.start)).toBeNull();
    expect(screen.getByText('맞바람으로 쾌적하게')).toBeInTheDocument(); // 쾌적함 중심 칩
  });
  it('홈의 모드 전환 버튼: 비용 절감을 누를 때만 목표 화면이 보이고, 쾌적함 우선으로 바꿔도 목표는 보존된다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 50000 });
    stub();
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    const group = await screen.findByRole('group', { name: oj.mode.toggle.label });
    expect(within(group).getByRole('button', { name: oj.mode.toggle.saving })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('button', { name: oj.mode.toggle.comfort }));
    expect(screen.queryByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeNull(); // 목표 화면이 사라진다
    expect(screen.getByText(oj.goal.comfortToday.title)).toBeInTheDocument();
    expect(readLocal()).toMatchObject({ useMode: 'comfort', savingGoalWon: 50000 }); // 목표 보존
    fireEvent.click(within(group).getByRole('button', { name: oj.mode.toggle.saving }));
    expect(screen.getByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeInTheDocument(); // 다시 나타난다
    expect(screen.getAllByText('50,000원').length).toBeGreaterThan(0);
  });
  it('홈의 모드 전환 버튼: 목표가 없을 때 비용 절감을 누르면 목표를 바로 정하는 카드가 나온다', async () => {
    writeLocal({ useMode: 'comfort', savingGoalWon: null, goalMonth: null });
    stub();
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    const group = await screen.findByRole('group', { name: oj.mode.toggle.label });
    expect(screen.queryByRole('button', { name: oj.goal.start })).toBeNull();
    fireEvent.click(within(group).getByRole('button', { name: oj.mode.toggle.saving }));
    expect(screen.getByRole('button', { name: oj.goal.start })).toBeDisabled();
  });
  it('위험 단계일 때만 홈이 폭염 색(data-heat)으로 바뀌고, 그동안에는 목표·요금과 모드 전환을 보이지 않는다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 50000 });
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(mockMeta) : response(homeWith('demo', fc('demo'), 'heat_alert')))));
    const hot = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    await screen.findByText(oj.goal.healthFirst);
    expect(hot.container.querySelector('[data-heat="on"]')).not.toBeNull();
    expect(screen.queryByText(oj.goal.meter.title)).toBeNull(); // 건강 안내보다 요금이 먼저 보이지 않게
    expect(screen.queryByRole('group', { name: oj.mode.toggle.label })).toBeNull();
    expect(screen.getByText(oj.goal.comfortToday.title)).toBeInTheDocument(); // 비용 절감 모드여도 위험 단계에는 쾌적함 기준 문구
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 50000 }); // 저장해 둔 모드와 목표는 그대로
    hot.unmount();
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : response(homeWith('live', fc('live'))))));
    const calm = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    await screen.findByText(oj.goal.monthTitle(new Date().getMonth() + 1));
    expect(calm.container.querySelector('[data-heat="on"]')).toBeNull(); // 평상시에는 폭염 색이 없다
  });
  it('쾌적함 우선 모드의 리포트: 전기요금 목표·예상 요금 카드를 숨긴다', async () => {
    writeLocal({ useMode: 'comfort', savingGoalWon: 50000 });
    stub();
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.report.title })).toBeInTheDocument();
    expect(screen.queryByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeNull();
    expect(screen.queryByText(oj.goal.report.moneyTitle)).toBeNull(); // 전기요금 영역 숨김
  });
  it('모드를 바꾸면 홈이 달라지고, 바꿔도 정해 둔 목표 금액은 보존된다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 50000 });
    stub();
    const first = render(<MemoryRouter initialEntries={['/mode']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByLabelText(new RegExp(oj.mode.comfort.title)));
    fireEvent.click(screen.getByRole('button', { name: oj.goal.save }));
    expect(readLocal()).toMatchObject({ useMode: 'comfort', savingGoalWon: 50000 }); // 목표 보존
    first.unmount();
    const home = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.comfortToday.title)).toBeInTheDocument();
    home.unmount();
    render(<MemoryRouter initialEntries={['/mode']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByLabelText(new RegExp(oj.mode.saving.title))); // 다시 비용 절감: 이전 목표가 채워져 있다
    expect(screen.getByLabelText(oj.goal.inputLabel)).toHaveValue('50,000');
  });
  it('목표 금액과 모드는 화면을 옮기거나 새로고침(다시 열기)해도 저장소에서 유지된다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: null, goalMonth: null });
    stub();
    const a = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText(oj.goal.inputLabel), { target: { value: '70000' } });
    fireEvent.click(screen.getByRole('button', { name: oj.goal.start }));
    a.unmount();
    const stored = JSON.parse(window.localStorage.getItem('onjip.local.v1') ?? '{}');
    expect(stored).toMatchObject({ useMode: 'saving', savingGoalWon: 70000 }); // 저장소에 실제로 들어 있다
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>); // 다른 화면에서도 같은 목표
    expect((await screen.findAllByText('70,000원')).length).toBeGreaterThan(0);
  });
});

describe('데이터 신뢰성·리포트 구분·체감 안내', () => {
  const rep = (extra = {}) => ({ report_version: 'v', period_days: 7, ventilation_done_count: 3, saved_cooling_minutes: 90, protected_minutes: 30, protective_done_count: 2, comfort_total: 4, comfort_ok_count: 3, comfort_ok_rate: 0.75, hot_to_ok_count: 2, saved_won: null, tariff_basis: null, ...extra });
  const stub = (report: object = rep(), home = homeWith('live', fc('live'))) => vi.stubGlobal('fetch', vi.fn((p: string, init?: RequestInit) => Promise.resolve(p.endsWith('/meta') ? response(live) : p.endsWith('/report') ? response(report) : p.endsWith('/comfort-feedback') ? response({ comfort_feedback_id: 'c1', recommendation_id: 'mock-recommendation-1', feeling: JSON.parse(String(init?.body)).feeling, created_at: 'x', duplicate: false }, 201) : response(home))));
  it('리포트는 전기요금과 냉방 행동을 나눠 보여 주고, 실제 기록 횟수와 응답으로 알 수 있는 달라진 점만 쓴다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 50000, lastMonthBillWon: 62000 });
    stub();
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.goal.report.moneyTitle })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: oj.goal.report.behaviorTitle })).toBeInTheDocument();
    expect(screen.getByText(oj.goal.report.billLine('62,000원'))).toBeInTheDocument(); // 내가 입력한 값
    expect(await screen.findByText('3회')).toBeInTheDocument(); // 환기 실천
    expect(screen.getByText(oj.goal.report.hotToOk(2))).toBeInTheDocument();
    expect(screen.getByText(oj.goal.report.okRate(75))).toBeInTheDocument();
    expect(screen.queryByText(/아낀|절약했|서버 연동|집계 전/)).toBeNull(); // 절약을 단정하거나 개발용 문구를 쓰지 않는다
  });
  it('리포트: 우리 집 값으로 계산된 금액만 추정으로 보여 주고, 아니면 금액을 만들지 않는다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 50000 });
    stub(rep({ saved_won: 1500, tariff_basis: 'assumed' }));
    const a = render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    await screen.findByText('3회');
    expect(screen.queryByText(/1,500원/)).toBeNull(); // 평균 기준 금액은 쓰지 않는다
    a.unmount();
    stub(rep({ saved_won: 1500, tariff_basis: 'household' }));
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.report.estimateWon('1,500원'))).toBeInTheDocument();
    expect(screen.getAllByText(oj.goal.tagEstimate).length).toBeGreaterThan(0); // '추정' 표시
  });
  it('리포트: 기록이 없으면 빈 상태만 보여 주고 숫자를 만들지 않는다', async () => {
    writeLocal({ useMode: 'comfort' });
    stub(rep({ ventilation_done_count: 0, protective_done_count: 0, comfort_total: 0, comfort_ok_rate: null, hot_to_ok_count: 0 }));
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.report.empty)).toBeInTheDocument();
    expect(screen.queryByText(oj.goal.report.moneyTitle)).toBeNull(); // 쾌적함 우선에서는 전기요금 영역 없음
  });
  it('체감을 고르면 지금 받을 수 있는 안내(오늘의 냉방)를 보여 주고, 응답이 기록된다고만 말한다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 50000 });
    stub();
    render(<MemoryRouter initialEntries={['/feedback']}><App/></MemoryRouter>);
    expect(screen.queryByText(oj.feedback.nextTitle)).toBeNull(); // 고르기 전에는 없다
    fireEvent.click(await screen.findByRole('button', { name: oj.feedback.options.hot.label }));
    expect(await screen.findByText(oj.feedback.nextTitle)).toBeInTheDocument();
    expect(screen.getByText(oj.goal.today.title)).toBeInTheDocument();
    expect(screen.getByText(oj.feedback.recorded)).toBeInTheDocument();
    expect(screen.queryByText(/맞춤|개인화/)).toBeNull(); // 아직 없는 기능을 약속하지 않는다
  });
  it('오늘의 냉방 안내는 행동과 함께 짧은 이유를 보여 준다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 50000 });
    stub(rep(), homeWith('live', fc('live'), 'ventilate_ok'));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.goal.why('바깥이 더 시원해요'))).toBeInTheDocument();
  });
});
