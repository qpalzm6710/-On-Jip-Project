// 시온 UX 재설계: 시작·동의 흐름, 주거 정보, 예측 연결 지점, 홈·안전·체감 화면
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import type { HomeResponse } from './contracts';
import { ko } from './copy/ko';
import { makeMockHome, mockMeta } from './mock';
import { oc } from './onjip/connect-copy';
import { oj } from './onjip/copy';
import { activePredictor, hottestHour, usableHours } from './onjip/predict';
import { clearLocal, hasConsent, readLocal, writeLocal } from './onjip/store';
import { thisMonthKey } from './onjip/monthly';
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
type Fake = { signedIn: boolean; household: boolean; consents: { kind: 'privacy' | 'notify'; version: string; agreed: boolean; created_at: string }[]; calls: { path: string; method: string; body: unknown }[]; tourSeenAt: string | null };
function fakeServer(meta: typeof live | typeof mockMeta, start: Partial<Fake> = {}) {
  const state: Fake = { signedIn: false, household: false, consents: [], calls: [], tourSeenAt: null, ...start };
  const account = () => ({ login_id: 'hyunji_01', has_household: state.household, email_masked: 're***@example.invalid', consents: state.consents, tour_seen_at: state.tourSeenAt });
  const fetcher = vi.fn((p: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET', body = init?.body ? JSON.parse(init.body as string) : undefined;
    state.calls.push({ path: p, method, body });
    const ok = (data: unknown, status = 200) => Promise.resolve(response(data, status));
    if (p.endsWith('/meta')) return ok(meta);
    if (p.endsWith('/consent-document')) return ok(consentDocument);
    if (p.endsWith('/accounts') || p.endsWith('/login')) { state.signedIn = true; return ok(account(), p.endsWith('/accounts') ? 201 : 200); }
    if (!state.signedIn) return ok(noSession, 401);
    if (p.endsWith('/account')) { if (method === 'PATCH') state.tourSeenAt = state.tourSeenAt ?? '2026-12-06T00:00:00Z'; return ok(account()); }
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
/** 주거 형태 다음부터 냉방 문항까지 선택 단계를 건너뛰며 간다(준공연도·층·창문). skipOnly=true면 '건너뛰기'만 쓴다. */
async function goToCooling(skipOnly = false) {
  for (let n = 0; n < 3; n++) fireEvent.click(await screen.findByRole('button', { name: skipOnly ? oj.setup.skip : oj.setup.skip }));
}
/** 냉방 문항을 고른 뒤 난방·전기요금(필수)을 채우고 요약까지 간다. */
async function goToSummary(unknownOnly = false) {
  fireEvent.click(screen.getByRole('button', { name: '다음' })); // 냉방 → 전기요금
  fireEvent.click(await screen.findByLabelText(ko.options.pays_electricity_separately[unknownOnly ? 'no' : 'unknown']));
  fireEvent.click(screen.getByRole('button', { name: '다음' }));
}
const agreed = (kind: 'privacy' | 'notify', yes = true, version = 'draft-2') => ({ kind, version, agreed: yes, created_at: '2026-11-20T00:00:00Z' });
async function signUp() {
  fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
  fireEvent.click(await screen.findByRole('button', { name: oc.account.signup })); // 로그인 화면 아래의 '계정 만들기'
  fireEvent.change(await screen.findByLabelText(oc.account.loginId), { target: { value: 'hyunji_01' } });
  fireEvent.change(screen.getByLabelText(oc.account.password), { target: { value: 'long-enough-pw' } });
  fireEvent.change(screen.getByLabelText(oc.account.email), { target: { value: 'resident@example.invalid' } });
  fireEvent.click(screen.getByLabelText(oc.account.age14));
  fireEvent.click(screen.getByRole('button', { name: oc.account.signup }));
}

describe('시작·동의 흐름', () => {
  it('처음 접속하면 소개부터 보이고, 다음은 계정 만들기다(참여 코드는 없다)', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    fakeServer(live);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.slogan)).toBeInTheDocument();
    expect(oj.slogan).toBe('우리 집의 쾌적한 순간을 찾다.');
    fireEvent.click(screen.getByRole('button', { name: oj.intro.start }));
    expect(await screen.findByRole('heading', { name: oc.account.loginTitle })).toBeInTheDocument(); // 카카오톡처럼 아이디·로그인이 먼저 보인다
    expect(screen.queryByRole('radio')).toBeNull(); // '처음이에요/계정이 있어요' 전환은 없다
    fireEvent.click(screen.getByRole('button', { name: oc.account.signup }));
    expect(await screen.findByRole('heading', { name: oc.account.signupTitle })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: ko.login.title })).toBeNull();
    expect(screen.getByRole('button', { name: oc.account.signup })).toBeDisabled(); // 아이디·비밀번호·이메일을 넣기 전
    fireEvent.change(screen.getByLabelText(oc.account.loginId), { target: { value: 'hyunji_01' } });
    fireEvent.change(screen.getByLabelText(oc.account.password), { target: { value: 'long-enough-pw' } });
    fireEvent.change(screen.getByLabelText(oc.account.email), { target: { value: 'resident@example.invalid' } });
    expect(screen.getByRole('button', { name: oc.account.signup })).toBeDisabled(); // 만 14세 이상 확인 전에는 만들 수 없다
    fireEvent.click(screen.getByLabelText(oc.account.age14));
    expect(screen.getByRole('button', { name: oc.account.signup })).toBeEnabled();
  });
  it('가입할 때 ddd처럼 쉬운 비밀번호는 만들 수 없고, 이유를 알려 준다', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    fakeServer(live);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
    fireEvent.click(await screen.findByRole('button', { name: oc.account.signup }));
    fireEvent.change(await screen.findByLabelText(oc.account.loginId), { target: { value: 'hyunji_01' } });
    fireEvent.change(screen.getByLabelText(oc.account.email), { target: { value: 'resident@example.invalid' } });
    fireEvent.click(screen.getByLabelText(oc.account.age14));
    fireEvent.change(screen.getByLabelText(oc.account.password), { target: { value: 'dddddddd' } });
    expect(screen.getByRole('button', { name: oc.account.signup })).toBeDisabled();
    expect(screen.queryByText(oc.account.pwProblems.kinds as string)).toBeNull(); // 입력하는 동안에는 안내 목록을 띄우지 않는다
    fireEvent.blur(screen.getByLabelText(oc.account.password)); // 입력창을 벗어나면 걸린 규칙 하나만 한 줄로 알려 준다
    expect(screen.getByText(oc.account.pwProblems.kinds as string)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(oc.account.password), { target: { value: 'Tg7!kqz9' } });
    expect(screen.getByRole('button', { name: oc.account.signup })).toBeEnabled();
  });
  it('가입하면 서버의 동의 문서를 그대로 보여 주고, 동의·알림 선택을 서버에 기록한다', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    const ask = vi.fn(); vi.stubGlobal('Notification', { permission: 'default', requestPermission: ask });
    const server = fakeServer(live);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    await signUp();
    // D-066: 가입 화면에서 확인한 "만 14세 이상"을 서버에도 보낸다(서버가 다시 확인한다).
    expect(server.calls.find(c => c.path.endsWith('/accounts'))?.body).toEqual({ login_id: 'hyunji_01', password: 'long-enough-pw', email: 'resident@example.invalid', age_over_14: true });
    expect(await screen.findByRole('heading', { name: oj.privacy.title })).toBeInTheDocument();
    expect(screen.getByText('이메일')).toBeInTheDocument(); // 서버 문서의 항목
    expect(screen.getByText(consentDocument.retention)).toBeInTheDocument();
    expect(screen.queryByText(oc.consent.controller)).toBeNull(); // 처리 책임자 칸은 동의 화면에서 뺐다
    expect(screen.queryByText(oc.consent.draftTitle)).toBeNull(); // 확정 전 초안 안내 줄은 화면에서 뺐다
    fireEvent.click(screen.getByRole('button', { name: oj.privacy.agree }));
    expect(await screen.findByRole('progressbar', { name: '진행' })).toBeInTheDocument(); // 동의 다음은 숨숨이의 방(우리 집 정보를 대화로 받는다. 모드보다 먼저)
    expect(server.consents).toEqual([expect.objectContaining({ kind: 'privacy', version: 'draft-2', agreed: true })]);
    expect(hasConsent()).toBe(true);
    // 알림 수신 동의는 가입 마지막의 알림 설정 한 화면에서 한다(개인정보 동의와 분리)
    expect(screen.getByRole('status')).toHaveTextContent('요즘 집에서 어떤 점이 가장 고민되나요?'); // 숨숨이가 먼저 말을 건다
    expect(screen.queryByRole('switch', { name: oj.notify.master })).toBeNull(); // 알림 설정은 마지막에 한 번만
    expect(readLocal().notify).toBeNull();
    expect(ask).not.toHaveBeenCalled(); // 이 단계에서 브라우저 권한을 묻지 않는다
  });
  it('동의하지 않으면 서버에 기록하지 않고 시작할 수 없다', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    const server = fakeServer(live);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    await signUp();
    fireEvent.click(await screen.findByRole('button', { name: oj.privacy.decline }));
    expect(screen.getByRole('heading', { name: oj.privacy.declinedTitle })).toBeInTheDocument();
    expect(hasConsent()).toBe(false);
    expect(server.consents).toEqual([]);
  });
  it('알림 설정은 마지막에 한 화면: 받기를 켜기 전에는 종류·방해 금지가 잠겨 있고, 켜지 않고도 홈으로 시작할 수 있다', async () => {
    clearLocal(); writeLocal({ tour: 'done' }); writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-20T00:00:00Z', useMode: 'comfort' });
    const calls: { path: string; method?: string; body?: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn((p: string, init?: RequestInit) => { calls.push({ path: p, method: init?.method, body: init?.body ? JSON.parse(init.body as string) : undefined }); return Promise.resolve(
      p.endsWith('/meta') ? response(live) : p.endsWith('/consents') ? response({ kind: 'notify', version: 'draft-2', agreed: true, created_at: '2026-11-25T00:00:00Z' })
      : p.endsWith('/preferences') ? response({ notify: { recommendation: true, living: false, safety: true }, quiet: { enabled: true, start: '22:00', end: '07:00', is_default: true, default_start: '22:30', default_end: '07:00' }, vent_start: { value_c: 26, recommended_c: 26, is_default: true, min_c: 24, max_c: 28, step_c: 1, suggestion: null } })
      : response(homeWith('live', fc('live')))); }));
    render(<MemoryRouter initialEntries={['/notifications?first=1']}><App/></MemoryRouter>);
    const master = await screen.findByRole('switch', { name: oj.notify.master });
    expect(master).not.toBeChecked(); // 기본은 꺼짐: 직접 켜야 수신 동의
    expect(await screen.findByRole('switch', { name: oc.prefs.recommendation })).toBeDisabled();
    expect(screen.getByRole('switch', { name: oc.prefs.quiet })).toBeDisabled();
    expect(screen.queryByRole('switch', { name: '생활 정보' })).toBeNull(); // 빨래·열대야 같은 생활 안내는 하지 않는다
    expect(screen.queryByText(oc.prefs.vent)).toBeNull(); // 개인 환기 기준 온도 고르기는 없다
    fireEvent.click(master);
    await waitFor(() => expect(screen.getByRole('switch', { name: oj.notify.master })).toBeChecked());
    expect(calls.some(c => c.path.endsWith('/consents') && c.method === 'POST' && (c.body as { agreed: boolean }).agreed === true)).toBe(true);
    expect(readLocal().notify).toBe('yes');
    expect(screen.getByRole('switch', { name: oc.prefs.recommendation })).not.toBeDisabled();
    expect(screen.getByRole('switch', { name: oc.prefs.quiet })).toBeChecked(); // 방해 금지 시간이 같은 화면에 보인다
    expect(screen.getByLabelText(oc.prefs.quietStart)).toHaveValue('22:00');
    expect(screen.queryByRole('navigation', { name: '주요 메뉴' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: oc.prefs.firstDone }));
    expect((await screen.findAllByText(/바깥 기온|시연 데이터/))[0]).toBeTruthy();
  });
  it('다른 기기에서 로그인하면 서버 기록을 읽어 마친 단계를 다시 묻지 않는다', async () => {
    clearLocal(); writeLocal({ tour: 'done' }); // 새 기기
    writeLocal({ useMode: 'comfort' });
    fakeServer(live, { household: true, consents: [agreed('privacy'), agreed('notify', false)] });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
    fireEvent.change(screen.getByLabelText(oc.account.loginId), { target: { value: 'hyunji_01' } });
    fireEvent.change(screen.getByLabelText(oc.account.password), { target: { value: 'long-enough-pw' } });
    expect(screen.queryByLabelText(oc.account.email)).toBeNull(); // 로그인에는 이메일을 묻지 않는다
    fireEvent.click(screen.getByRole('button', { name: oc.account.login }));
    expect(await screen.findByRole('heading', { name: oj.home.title })).toBeInTheDocument();
    expect(readLocal()).toMatchObject({ consentVersion: 'draft-2', notify: 'no' });
  });
  it('다른 기기에서 가이드를 이미 본 계정이면 새 기기에서 다시 띄우지 않는다(D-088)', async () => {
    clearLocal(); // 새 기기: 이 기기에는 본 기록이 없다
    fakeServer(live, { signedIn: true, household: false, consents: [agreed('privacy')], tourSeenAt: '2026-12-01T00:00:00Z' });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    await waitFor(() => expect(readLocal().tour).toBe('done')); // 계정의 값을 먼저 본다
    const { sampleApi } = await import('./api');
    expect(sampleApi()).toBe(false); // 예시 화면 투어를 시작하지 않는다
  });
  it('이 기기에서만 본 기록이 있으면 계정에 올린다(D-088)', async () => {
    clearLocal(); writeLocal({ tour: 'done', useMode: 'comfort' });
    const server = fakeServer(live, { signedIn: true, household: true, consents: [agreed('privacy'), agreed('notify')] });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    await waitFor(() => expect(server.calls.some(c => c.path.endsWith('/account') && c.method === 'PATCH' && (c.body as { tour_seen?: boolean }).tour_seen === true)).toBe(true));
    expect(server.tourSeenAt).not.toBeNull();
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
  it('홈 주소로 바로 들어와도 이 기기의 동의가 옛 버전이면 다시 동의를 받는다 (D-072)', async () => {
    writeLocal({ consentVersion: 'draft-1', consentAt: '2026-11-01T00:00:00Z', useMode: 'comfort', notify: 'yes' });
    fakeServer({ ...live, consent_version: 'draft-2' }, { signedIn: true, household: true, consents: [agreed('privacy', true, 'draft-1'), agreed('notify')] });
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.privacy.title })).toBeInTheDocument();
  });
  it('동의 전에는 주소를 직접 열어도 시작 화면부터 거친다', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    fakeServer(live);
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.slogan)).toBeInTheDocument();
  });
  it('동의·알림은 마쳤지만 사용 모드를 아직 안 정했다면 모드 단계부터 이어진다', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    fakeServer(live, { signedIn: true, household: true, consents: [agreed('privacy'), agreed('notify')] });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.mode.title }, { timeout: 4000 })).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText(oj.goal.inputLabel), { target: { value: '65000' } });
    fireEvent.click(await screen.findByRole('button', { name: oj.mode.next }));
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 65000, lastMonthBillWon: null, goalKind: 'limit' });
    expect(await screen.findByRole('button', { name: oc.prefs.firstDone })).toBeInTheDocument(); // 다음은 알림·개인화 설정, 그다음 홈
  });
  it('동의·알림은 마쳤지만 가구(주거 정보)가 아직 없으면 우리 집 정보부터 이어진다', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    fakeServer(live, { signedIn: true, consents: [agreed('privacy'), agreed('notify')] });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByRole('progressbar', { name: '진행' })).toBeInTheDocument(); // 숨숨이의 방
    fireEvent.click(screen.getByRole('button', { name: '건너뛰기' })); // 대화 대신 기존 입력 화면으로
    expect(await screen.findByRole('heading', { name: oj.house.dong.title })).toBeInTheDocument();
  });
  it('로그인이 풀린 채 주거 정보를 저장하려 하면(401) 시작 화면으로 돌아온다', async () => {
    const region = { dong_code: '4111515000', sido: '경기도', sigungu: '수원시 팔달구', eupmyeondong: '행궁동', label: '수원시 팔달구 행궁동' };
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : p.endsWith('/consent-document') ? response(consentDocument) : p.includes('/regions') ? response({ items: [region] }) : response(noSession, 401))));
    render(<MemoryRouter initialEntries={['/setup']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('radio', { name: new RegExp(ko.setup.unknown) }));
    fireEvent.click(screen.getByRole('button', { name: oj.setup.next }));
    fireEvent.click(await screen.findByRole('radio', { name: '아파트' }));
    fireEvent.click(screen.getByRole('button', { name: oj.setup.next }));
    await goToCooling();
    fireEvent.click(await screen.findByRole('radio', { name: ko.options.has_cooling.no }));
    await goToSummary();
    fireEvent.click(screen.getByRole('button', { name: oj.house.saveAll }));
    expect(await screen.findByText(oj.slogan)).toBeInTheDocument();
  });
  it('재설정 메일을 보낼 수 없는 동안에는 코드를 보냈다고 하지 않고 준비 중이라고 알린다 (D-069)', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    const server = fakeServer(live);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
    fireEvent.click(screen.getByRole('button', { name: oc.account.forgot }));
    expect(screen.getByRole('status')).toHaveTextContent(oc.account.resetUnavailable);
    expect(screen.queryByRole('button', { name: oc.reset.request })).toBeNull();
    expect(server.calls.some(c => c.path.includes('/password-reset'))).toBe(false);
  });
  it('비밀번호를 잊었으면 아이디·이메일로 코드를 받아 다시 정한다', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    const server = fakeServer(live);
    vi.mocked(fetch).mockImplementation(((p: string, init?: RequestInit) => {
      server.calls.push({ path: p, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body as string) : undefined });
      if (p.endsWith('/meta')) return Promise.resolve(response({ ...live, password_reset_available: true }));
      if (p.endsWith('/consent-document')) return Promise.resolve(response(consentDocument));
      if (p.includes('/password-reset')) return Promise.resolve(response(undefined, 204));
      return Promise.resolve(response(noSession, 401));
    }) as typeof fetch);
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oj.intro.start }));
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
  it('/mode 화면: 비용 절감 모드에서만 목표 영역이 보이고, 직접 입력으로 정하며 지난달 요금은 안다고 답했을 때만 받아 저장한다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: null });
    stub();
    render(<MemoryRouter initialEntries={['/mode']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.mode.title })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(new RegExp(oj.mode.comfort.title))); // 쾌적 모드: 금액 영역이 사라진다
    expect(screen.queryByLabelText(oj.goal.inputLabel)).toBeNull();
    expect(screen.queryByText(oj.modeSetup.knowsQ)).toBeNull();
    fireEvent.click(screen.getByLabelText(new RegExp(oj.mode.saving.title))); // 다시 비용 절감: 나타난다
    expect(screen.getByLabelText(oj.goal.inputLabel)).toBeInTheDocument();
    expect(screen.queryByLabelText(oj.goal.billLabel)).toBeNull(); // 지난달 요금을 모른다고 두면 입력칸이 없다
    fireEvent.click(screen.getByLabelText(oj.modeSetup.knowsYes));
    fireEvent.change(screen.getByLabelText(oj.goal.inputLabel), { target: { value: '12,000원' } });
    fireEvent.change(screen.getByLabelText(oj.goal.billLabel), { target: { value: '62000' } });
    fireEvent.click(screen.getByRole('button', { name: oj.goal.save }));
    expect(readLocal()).toMatchObject({ savingGoalWon: 12000, lastMonthBillWon: 62000, goalKind: 'save' });
  });
  it('모드 설정: 지난달 요금을 모르면 요금칸 없이 안내하고, 정해둔 금액 넘지 않기로 저장하며, 0원이나 비교를 만들지 않는다', async () => {
    writeLocal({ useMode: null, savingGoalWon: null, lastMonthBillWon: null, goalKind: null });
    stub();
    render(<MemoryRouter initialEntries={['/mode']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.modeSetup.unknownNote.replace(/\n/g, ' '))).toBeInTheDocument();
    expect(screen.queryByLabelText(oj.goal.billLabel)).toBeNull();
    expect(screen.getByLabelText(new RegExp(oj.modeSetup.kindLimit))).toBeChecked(); // 기본 선택
    expect(screen.getByLabelText(new RegExp(oj.modeSetup.kindSave))).toBeDisabled();
    expect(screen.getByRole('button', { name: oj.goal.save })).toBeDisabled(); // 목표 금액은 필수
    fireEvent.change(screen.getByLabelText(oj.goal.inputLabel), { target: { value: '60000' } });
    fireEvent.click(screen.getByRole('button', { name: oj.goal.save }));
    expect(screen.queryByText(oj.modeSetup.confirmTitle)).toBeNull(); // 지난달 요금이 없으면 비교 안내를 띄우지 않는다
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 60000, lastMonthBillWon: null, goalKind: 'limit' });
  });
  it('모드 설정: 목표가 지난달 요금보다 높으면 막지 않고 확인을 받고, 다시 설정하기/이대로 설정하기를 고른다', async () => {
    writeLocal({ useMode: null, savingGoalWon: null, lastMonthBillWon: null, goalKind: null });
    stub();
    render(<MemoryRouter initialEntries={['/mode']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByLabelText(oj.modeSetup.knowsYes));
    fireEvent.change(screen.getByLabelText(oj.goal.billLabel), { target: { value: '45000' } });
    expect(screen.getByLabelText(new RegExp(oj.modeSetup.kindSave))).toBeChecked(); // 요금을 알면 '아끼기'가 기본
    fireEvent.change(screen.getByLabelText(oj.goal.inputLabel), { target: { value: '60000' } });
    fireEvent.click(screen.getByRole('button', { name: oj.goal.save }));
    expect(screen.getByText(oj.modeSetup.confirmTitle)).toBeInTheDocument();
    expect(screen.getByText(oj.modeSetup.confirmHigher)).toBeInTheDocument();
    expect(screen.getByText(oj.modeSetup.confirmLimit('60,000원').replace(/\s+/g, ' '))).toBeInTheDocument();
    expect(readLocal().savingGoalWon).toBeNull(); // 확인 전에는 저장하지 않는다
    fireEvent.click(screen.getByRole('button', { name: oj.modeSetup.redo }));
    expect(screen.queryByText(oj.modeSetup.confirmTitle)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: oj.goal.save }));
    fireEvent.click(screen.getByRole('button', { name: oj.modeSetup.keep }));
    expect(readLocal()).toMatchObject({ useMode: 'saving', savingGoalWon: 60000, lastMonthBillWon: 45000 });
  });
  it('모드 설정: 목표가 지난달 요금보다 낮으면 확인 없이 절약 목표로 저장한다', async () => {
    writeLocal({ useMode: null, savingGoalWon: null, lastMonthBillWon: null, goalKind: null });
    stub();
    render(<MemoryRouter initialEntries={['/mode']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByLabelText(oj.modeSetup.knowsYes));
    fireEvent.change(screen.getByLabelText(oj.goal.billLabel), { target: { value: '45000' } });
    fireEvent.change(screen.getByLabelText(oj.goal.inputLabel), { target: { value: '40000' } });
    fireEvent.click(screen.getByRole('button', { name: oj.goal.save }));
    expect(screen.queryByText(oj.modeSetup.confirmTitle)).toBeNull();
    expect(readLocal()).toMatchObject({ savingGoalWon: 40000, lastMonthBillWon: 45000, goalKind: 'save' });
  });
  it('모드 설정: 같은 금액이면 아끼기가 아니므로 확인하고, 정해둔 금액 방식에서는 같은 금액은 그대로 저장한다', async () => {
    const { needsConfirm } = await import('./onjip/ModeSetup');
    expect(needsConfirm(45000, 45000, 'save')).toBe(true);
    expect(needsConfirm(45000, 45000, 'limit')).toBe(false);
    expect(needsConfirm(45000, 60000, 'limit')).toBe(true);
    expect(needsConfirm(null, 60000, 'limit')).toBe(false); // 지난달 요금이 없으면 비교하지 않는다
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
  it('\'나중에\'를 고른 달에는 홈에서 예전처럼 목표 카드의 \'그대로 쓰기\'로 이어 갈 수 있다', async () => {
    writeLocal({ useMode: 'saving', savingGoalWon: 50000, goalMonth: '2020-01', resetSkipMonth: thisMonthKey() });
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
    clearLocal(); writeLocal({ tour: 'done' }); writeLocal({ consentVersion: 'draft-0', consentAt: 'x', notify: 'no' });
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
  const fake = () => { const home = makeMockHome('ventilate_ok'); const fetcher = vi.fn((p: string, init?: RequestInit) => Promise.resolve(p.endsWith('/meta') ? response(mockMeta) : p.includes('/buildings/dongs') ? response({ dongs: [] }) : response(home.household, init?.method === 'POST' ? 201 : 200))); vi.stubGlobal('fetch', fetcher); return fetcher; };
  it('단계별로 하나씩 묻고(진행 표시·이전으로 돌아가기), 마지막 요약에서 서버에 저장되는 값과 이 기기에만 저장되는 값을 구분해 보여 준다', async () => {
    clearLocal(); writeLocal({ tour: 'done' }); writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-20T00:00:00Z' }); const fetcher = fake();
    render(<MemoryRouter initialEntries={['/setup']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.house.introTitle)).toBeInTheDocument();
    expect(screen.getByText(oj.setup.progress(1, 8))).toBeInTheDocument();
    fireEvent.click(await screen.findByLabelText(/^잘 모르겠어요/));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByLabelText('아파트'));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    // 준공연도(선택): 연도를 넣고 잘못된 값은 막는다
    expect(await screen.findByRole('heading', { name: oj.house.built.title })).toBeInTheDocument();
    expect(screen.getAllByText(oj.setup.optional).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText(oj.house.yearLabel), { target: { value: '1900' } });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '다음' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(oj.house.yearLabel), { target: { value: '2008' } });
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    // 거주 층 + 최상층 여부(따로)
    fireEvent.change(await screen.findByLabelText(oj.house.floorLabel), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText(oj.house.totalLabel), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    // 창문 방향 + 유형
    fireEvent.click(await screen.findByRole('radio', { name: ko.sunlight.directions.S }));
    fireEvent.click(screen.getByLabelText(oj.house.windowTypes.double));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    // 냉방(필수) + 에어컨 유형
    expect(screen.queryByRole('button', { name: oj.setup.skip })).toBeNull();
    fireEvent.click(await screen.findByLabelText(ko.options.has_cooling.yes));
    fireEvent.click(screen.getByLabelText(oj.house.coolingKinds.wall));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByLabelText(ko.options.pays_electricity_separately.yes));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    // 요약
    expect(await screen.findByRole('heading', { name: oj.house.summary.title })).toBeInTheDocument();
    expect(screen.getByText('2008년 · 2001~2009년 (C)')).toBeInTheDocument(); expect(screen.getByText('7층')).toBeInTheDocument(); expect(screen.getByText('남향')).toBeInTheDocument();
    expect(screen.getAllByText(oj.house.whereServer).length).toBeGreaterThan(3);
    expect(screen.getAllByText(oj.house.whereDevice).length).toBe(2); // 창문 유형·에어컨 유형만 이 기기에 남는다(D-068: 준공연도·최상층 여부는 서버에 저장)
    expect(screen.getByText(oj.house.predictReady)).toBeInTheDocument(); // 건물을 연결하지 않아도 준공연도와 최상층 여부가 있으면 추정에 쓰인다
    expect(screen.getByText(oj.house.noClaim)).toBeInTheDocument();
    // 요약에서 고치러 돌아가기
    fireEvent.click(screen.getAllByRole('button', { name: oj.house.edit })[4]!); // 거주 층으로
    expect(await screen.findByRole('heading', { name: oj.house.floor.title })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    // 처음부터 끝까지 다시 요약으로
    for (let n = 0; n < 3; n++) fireEvent.click(await screen.findByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByRole('button', { name: oj.house.saveAll }));
    await waitFor(() => expect(fetcher.mock.calls.some(([p, i]) => p === '/api/v1/households' && i?.method === 'POST')).toBe(true));
    const post = fetcher.mock.calls.find(([, i]) => i?.method === 'POST')!;
    // 서버에는 서버 필드만 간다(창문 유형·에어컨 유형은 보내지 않는다). 준공연도·최상층 여부는 추정 입력이라 함께 보낸다(D-068).
    // 연도를 넣었으므로 연식 구간(built_era)은 보내지 않는다(서버가 연도에서 구간을 정한다). 목표 금액은 모드 선택 때 따로 저장한다.
    expect(JSON.parse(post[1]!.body as string)).toEqual({ dong_code: null, housing_type: 'apartment', has_cooling: 'yes', heating_type: 'unknown', pays_electricity_separately: 'yes', floor: 7, window_direction: 'S', building_id: null, built_year: 2008, built_era: null, is_top_floor: 'no' });
    expect(readLocal()).toMatchObject({ builtYear: 2008, eraCode: 'C', builtBand: '2000s', topFloor: 'no', windowType: 'double', coolingKind: 'wall' });
  });
  it('주거 형태는 서버가 받는 종류를 모두 고를 수 있고, 냉방기기 문항은 건너뛸 수 없으며, 모르는 정보는 건너뛰어도 저장된다', async () => {
    clearLocal(); writeLocal({ tour: 'done' }); writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-20T00:00:00Z' }); const fetcher = fake();
    render(<MemoryRouter initialEntries={['/setup']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByLabelText(/^잘 모르겠어요/));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    for (const label of Object.values(ko.options.housing_type)) expect(await screen.findByLabelText(label)).toBeInTheDocument(); // 오피스텔·그 밖의 주택 포함
    fireEvent.click(screen.getByLabelText(ko.options.housing_type.officetel));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    await goToCooling(true);
    expect(await screen.findByRole('heading', { name: oj.house.cooling.title })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: oj.setup.skip })).toBeNull();
    expect(screen.getByRole('button', { name: '다음' })).toBeDisabled(); // 고르기 전에는 넘어갈 수 없다
    fireEvent.click(screen.getByLabelText(ko.options.has_cooling.unknown));
    await goToSummary(true);
    fireEvent.click(await screen.findByRole('button', { name: oj.house.saveAll }));
    await waitFor(() => expect(fetcher.mock.calls.some(([p, i]) => p === '/api/v1/households' && i?.method === 'POST')).toBe(true));
    const post = fetcher.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(JSON.parse(post[1]!.body as string)).toMatchObject({ housing_type: 'officetel', has_cooling: 'unknown', floor: null, window_direction: null, building_id: null });
  });
  const gotoBuilt = async () => {
    clearLocal(); writeLocal({ tour: 'done' }); writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-20T00:00:00Z' }); fake();
    render(<MemoryRouter initialEntries={['/setup']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByLabelText(/^잘 모르겠어요/));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByLabelText('아파트'));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { name: oj.house.built.title });
  };
  const finishFromBuilt = async () => { // 준공연도 이후 단계를 건너뛰고 요약에서 저장
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByRole('button', { name: oj.setup.skip })); // 거주 층
    fireEvent.click(await screen.findByRole('button', { name: oj.setup.skip })); // 창문
    fireEvent.click(await screen.findByLabelText(ko.options.has_cooling.unknown));
    await goToSummary();
    fireEvent.click(await screen.findByRole('button', { name: oj.house.saveAll }));
  };
  it('준공연도: 제목·안내 문구가 있고, 2015를 넣으면 연식 구간 2010~2017년(era_code D)으로 분류해 보여 주고 원본 연도와 구간을 따로 저장한다', async () => {
    await gotoBuilt();
    expect(screen.getByText(oj.house.built.lead)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '우리 집은 언제 지어졌나요?' })).toBeInTheDocument();
    expect(screen.getByText(oj.house.eraNone)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(oj.house.yearLabel), { target: { value: '2015' } });
    expect(screen.getByText(oj.house.eraNow(2015, '2010~2017년', 'D'))).toBeInTheDocument();
    expect(screen.getByText(oj.house.builtCaveat)).toBeInTheDocument(); // 구간만으로 단열 성능을 단정하지 않는다
    await finishFromBuilt();
    await waitFor(() => expect(readLocal()).toMatchObject({ builtYear: 2015, eraCode: 'D' }));
  });
  it('준공연도: 경계 연도(1990·1991·2018)도 서버 모델의 구간과 같게 나뉜다', async () => {
    await gotoBuilt();
    const label = (y: number) => { fireEvent.change(screen.getByLabelText(oj.house.yearLabel), { target: { value: String(y) } }); return document.querySelector('.hs-era')!.textContent; };
    expect(label(1990)).toContain('era_code A');
    expect(label(1991)).toContain('era_code B');
    expect(label(2018)).toContain('era_code E');
  });
  it('준공연도: 연도는 모르고 구간만 고르면 연도를 지어내지 않고 구간만 저장한다', async () => {
    await gotoBuilt();
    fireEvent.click(screen.getByRole('radio', { name: '2001~2009년' }));
    expect(screen.getByText(oj.house.eraPicked('2001~2009년', 'C'))).toBeInTheDocument();
    await finishFromBuilt();
    await waitFor(() => expect(readLocal().eraCode).toBe('C'));
    expect(readLocal().builtYear).toBeNull(); // 입력하지 않은 연도는 비워 둔다
  });
  it('준공연도: 잘 모르겠어요를 고르면 연도도 구간도 임의로 채우지 않고, 구간 칩은 잠긴다', async () => {
    await gotoBuilt();
    fireEvent.click(screen.getByLabelText(ko.setup.unknown));
    expect(screen.getByText(oj.house.eraUnknown)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '2010~2017년' })).toBeDisabled();
    await finishFromBuilt();
    await waitFor(() => expect(readLocal().builtBand).toBe('unknown'));
    expect(readLocal()).toMatchObject({ builtYear: null, eraCode: null });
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
  it('시간대별 화면(데모): 한 화면에 바깥 기온과 열환경(수준·한 문장·오전/오후/저녁)이 있고 추정 온도 숫자와 집 정보 목록은 없으며 예시로 표시된다', async () => {
    setTheme('dash'); stub(homeWith('demo', fc('demo')), mockMeta);
    const { container } = render(<MemoryRouter initialEntries={['/hourly']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.dash.thermal.title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: oj.dash.hourlyChart })).toBeInTheDocument(); // 바깥 기온이 같은 화면
    const card = container.querySelector('.tc--detail') as HTMLElement;
    expect(card.querySelector('.tc-level')?.textContent).toBeTruthy(); // 현재 수준이 먼저
    expect(card.querySelector('.hr-lv__text')?.textContent).toBeTruthy(); // 핵심 한 문장
    expect(within(card).getByRole('list', { name: oj.dash.thermal.periodsTitle })).toBeInTheDocument(); // 오전·오후·저녁 단계
    expect(within(card).getByText(oj.dash.thermal.sampleNote)).toBeInTheDocument(); // 예시 데이터 구분
    expect(card.textContent).not.toMatch(/d+.d°/); // 추정 온도 숫자 없음
    expect(screen.queryByRole('heading', { name: oj.dash.factors.title })).toBeNull(); // 입력한 집 정보 반복 표시 없음
    setTheme('classic');
  });
  it('오늘 옷차림 화면: 참고용으로 표시하고, 입는 것 한 줄과 근거를 보여 준다', async () => {
    setTheme('dash'); stub(homeWith('demo', fc('demo')), mockMeta);
    render(<MemoryRouter initialEntries={['/outfit']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.outfit.title })).toBeInTheDocument();
    expect((await screen.findAllByText(oj.outfit.tag)).length).toBeGreaterThan(0); // 참고용 표시(불러온 뒤)
    expect(screen.getByText(oj.outfit.basis[2]!)).toBeInTheDocument(); // 임시 기준이라는 안내(접혀 있어도 문서에는 있다)
    const why = screen.getByText(oj.outfit.basisTitle);
    expect(why.tagName).toBe('SUMMARY'); // 눌러서 펼치는 설명
    expect(why.closest('details')).not.toHaveAttribute('open'); // 처음에는 접혀 있다
    setTheme('classic');
  });
  it('시간대별 화면(예측 없음): 시간대별 열환경 대신 준비 중 안내가 나온다', async () => {
    setTheme('dash'); stub(homeWith('live', fc('live'), 'ventilate_ok'));
    const { container } = render(<MemoryRouter initialEntries={['/hourly']}><App/></MemoryRouter>);
    await screen.findByRole('heading', { name: oj.dash.thermal.title });
    const card = container.querySelector('.tc--detail') as HTMLElement;
    expect(within(card).getAllByText(oj.dash.thermal.pendingText).length).toBeGreaterThan(0);
    expect(within(card).queryByRole('list', { name: oj.dash.thermal.periodsTitle })).toBeNull();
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

describe('매월 목표 다시 정하기', () => {
  const prevKey = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const stub = () => vi.stubGlobal('fetch', vi.fn((p: string, init?: RequestInit) => Promise.resolve(
    p.endsWith('/meta') ? response(live) : p.includes('/households/current') && init?.method === 'PATCH' ? response({}) : response(homeWith('live', fc('live'))))));
  const setPrev = (goal: number | null, actual: number | null) => {
    clearLocal(); writeLocal({ tour: 'done' });
    const k = prevKey();
    writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-01T00:00:00Z', useMode: 'saving', savingGoalWon: goal, goalMonth: goal === null ? null : k,
      goalHistory: goal === null ? {} : { [k]: { goal, source: 'initial', actualWon: actual, confirmedAt: '2026-10-01T00:00:00Z' } } });
    stub();
  };
  const open = () => render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
  const m = oj.monthly;

  it('1. 목표 50,000원·실제 43,000원: 적게 쓴 결과를 보여 주고, 유지(추천)와 절약 제안(45,000원)을 낸다', async () => {
    setPrev(50000, 43000); open();
    expect(await screen.findByText(m.lower(new Date(`${prevKey()}-15`).getMonth() + 1, new Date().getMonth() + 1))).toBeInTheDocument();
    expect(screen.getAllByText('50,000원').length).toBeGreaterThan(0);
    expect(screen.getAllByText('43,000원').length).toBeGreaterThan(0);
    expect(screen.getByText('7,000원')).toBeInTheDocument();
    expect(screen.getByText(m.lowerLine)).toBeInTheDocument();
    expect(screen.getByText(m.recommended)).toBeInTheDocument();
    expect(screen.getAllByText('45,000원').length).toBeGreaterThan(0); // 실제 금액을 5,000원 단위로 올린 제안
    fireEvent.click(screen.getByRole('button', { name: m.confirm })); // 기본은 지난 목표 유지
    expect(readLocal()).toMatchObject({ savingGoalWon: 50000, goalMonth: thisMonthKey() });
    expect(readLocal().goalHistory[prevKey()]).toMatchObject({ goal: 50000, actualWon: 43000 }); // 이전 달 기록 보존
    expect(readLocal().goalHistory[thisMonthKey()]).toMatchObject({ goal: 50000, source: 'keep' });
  });
  it('2. 목표 50,000원·실제 52,000원: 더 쓴 결과와 현실적 조정(52,000원) 제안, 절약 제안은 없다', async () => {
    setPrev(50000, 52000); open();
    expect(await screen.findByText(m.higherLine)).toBeInTheDocument();
    expect(screen.getByText('2,000원')).toBeInTheDocument();
    expect(screen.getByLabelText(new RegExp(m.adjust))).toBeInTheDocument();
    expect(screen.queryByLabelText(new RegExp(m.save))).toBeNull();
    expect(screen.queryByText(m.lowerLine)).toBeNull();
    fireEvent.click(screen.getByLabelText(new RegExp(m.adjust)));
    fireEvent.click(screen.getByRole('button', { name: m.confirm }));
    expect(readLocal()).toMatchObject({ savingGoalWon: 52000 });
    expect(readLocal().goalHistory[thisMonthKey()]).toMatchObject({ source: 'adjust' });
  });
  it('3. 목표와 실제가 비슷하면 기존 목표 유지를 권하고, 절약·조정 제안은 내지 않는다', async () => {
    setPrev(50000, 50500); open();
    expect(await screen.findByText(m.similarLine)).toBeInTheDocument();
    expect(screen.getByText(m.recommended)).toBeInTheDocument();
    expect(screen.queryByLabelText(new RegExp(m.save))).toBeNull();
    expect(screen.queryByLabelText(new RegExp(m.adjust))).toBeNull();
  });
  it('4. 실제 요금을 모르면 지난 목표만 참고로 보여 주고, 사용 금액·절감액·\'적게 사용했어요\'를 만들지 않는다. 입력하면 그때부터 비교한다', async () => {
    setPrev(50000, null); open();
    expect(await screen.findByText(m.none)).toBeInTheDocument();
    expect(screen.getAllByText('50,000원').length).toBeGreaterThan(0);
    expect(screen.queryByText(m.actual)).toBeNull();
    expect(screen.queryByText(m.lowerLine)).toBeNull();
    expect(screen.queryByText(m.higherLine)).toBeNull();
    expect(screen.queryByLabelText(new RegExp(m.save))).toBeNull();
    expect(screen.getByLabelText(new RegExp(m.keep))).toBeChecked();
    fireEvent.change(screen.getByLabelText(m.actualAsk(new Date(`${prevKey()}-15`).getMonth() + 1)), { target: { value: '43000' } }); // 직접 입력하면 그 값으로만 비교
    expect(screen.getByText(m.lowerLine)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: m.confirm }));
    expect(readLocal().goalHistory[prevKey()]).toMatchObject({ actualWon: 43000 });
  });
  it('5. 신규 사용자(지난 목표 없음)는 재설정 화면으로 보내지 않고, 직접 열어도 금액 입력만 있다', async () => {
    setPrev(null, null); open();
    expect(await screen.findByText(oj.goal.title)).toBeInTheDocument(); // 홈의 목표 설정 카드
    expect(screen.queryByText(m.noPrev)).toBeNull();
    cleanup();
    render(<MemoryRouter initialEntries={['/goal-reset']}><App/></MemoryRouter>);
    expect(await screen.findByText(m.noPrev)).toBeInTheDocument();
    expect(screen.queryByLabelText(new RegExp(m.keep))).toBeNull();
    expect(screen.getByRole('button', { name: m.confirm })).toBeDisabled();
  });
  it('6. 추천이 아닌 금액을 직접 입력하거나 추천 금액을 고쳐서 확정할 수 있고, 기존 목표보다 높아도 된다', async () => {
    setPrev(50000, 43000); open();
    fireEvent.click(await screen.findByLabelText(new RegExp(m.save)));
    fireEvent.change(screen.getByLabelText(m.editLabel), { target: { value: '46000' } });
    fireEvent.click(screen.getByRole('button', { name: m.confirm }));
    expect(readLocal()).toMatchObject({ savingGoalWon: 46000 });
    expect(readLocal().goalHistory[thisMonthKey()]).toMatchObject({ source: 'save' });
    cleanup();
    setPrev(50000, 43000); open();
    fireEvent.click(await screen.findByLabelText(new RegExp(m.custom)));
    expect(screen.getByRole('button', { name: m.confirm })).toBeDisabled(); // 금액을 넣기 전
    fireEvent.change(screen.getByLabelText(m.customLabel), { target: { value: '65000' } });
    fireEvent.click(screen.getByRole('button', { name: m.confirm }));
    expect(readLocal()).toMatchObject({ savingGoalWon: 65000 });
    expect(readLocal().goalHistory[thisMonthKey()]).toMatchObject({ goal: 65000, source: 'custom' });
    expect(readLocal().goalHistory[prevKey()]).toMatchObject({ goal: 50000 });
  });
  it('7. 이번 달 목표를 이미 정한 사용자나 \'나중에\'를 고른 사용자는 다시 접속해도 재설정 화면이 반복되지 않는다', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-01T00:00:00Z', useMode: 'saving', savingGoalWon: 50000, goalMonth: thisMonthKey() });
    stub(); open();
    expect(await screen.findByText(oj.goal.monthTitle(new Date().getMonth() + 1))).toBeInTheDocument(); // 홈의 목표 카드
    expect(screen.queryByText(m.confirm)).toBeNull();
    cleanup();
    setPrev(50000, 43000); open();
    fireEvent.click(await screen.findByRole('button', { name: m.later }));
    expect(await screen.findByText(oj.goal.newMonth)).toBeInTheDocument(); // 홈으로 이동, 같은 달에는 다시 묻지 않는다
    cleanup(); open();
    expect(await screen.findByText(oj.goal.newMonth)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: m.confirm })).toBeNull();
  });
  it('쾌적 모드 사용자는 새 달이 돼도 목표 재설정 화면을 보지 않는다', async () => {
    clearLocal(); writeLocal({ tour: 'done' });
    writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-01T00:00:00Z', useMode: 'comfort', savingGoalWon: 50000, goalMonth: prevKey() });
    stub(); open();
    expect(await screen.findByText(oj.goal.comfortToday.title)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: m.confirm })).toBeNull();
  });
});

// 마이는 큰 묶음만 보이고 누르면 펼쳐진다. 상세 항목을 확인하는 테스트는 먼저 모두 펼친다.
const openMy = async () => {
  await screen.findByRole('heading', { name: oj.my.title }, { timeout: 4000 });
  document.querySelectorAll<HTMLButtonElement>('.my-sec__head[aria-expanded="false"]').forEach(b => fireEvent.click(b));
};

describe('마이 탭(따뜻한 미니멀)', () => {
  const region = { dong_code: '4111515000', sido: '경기도', sigungu: '수원시 팔달구', eupmyeondong: '행궁동', label: '수원시 팔달구 행궁동' };
  const household = { id: 'h1', mode: 'live', dong_code: '4111515000', region, has_cooling: 'yes', heating_type: 'gas_boiler', housing_type: 'apartment', created_at: 'x', updated_at: 'x', floor: 7, window_direction: 'S' };
  const prefs = { notify: { recommendation: true, living: false, safety: true }, quiet: { enabled: true, start: '22:00', end: '07:00', is_default: true, default_start: '22:30', default_end: '07:00' }, vent_start: { value_c: 26, recommended_c: 26, is_default: true, min_c: 24, max_c: 28, step_c: 1, suggestion: null } };
  const account = { login_id: 'hyunji_01', has_household: true, email_masked: 'h***@example.com', consents: [] };
  const stub = () => vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(
    p.endsWith('/meta') ? response(live) : p.endsWith('/account') ? response(account) : p.includes('/households/current') ? response(household) : p.endsWith('/preferences') ? response(prefs) : p.includes('/history') ? response({ mode: 'live', items: [], next_cursor: null }) : response(homeWith('live', fc('live'))))));
  const ready = () => { clearLocal(); writeLocal({ tour: 'done' }); writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-20T00:00:00Z', useMode: 'saving', savingGoalWon: 50000, goalMonth: thisMonthKey(), builtBand: '2010s', notify: 'yes' }); setTheme('warm'); stub(); };
  afterEach(() => setTheme('classic'));

  it('하단 메뉴에 홈·체감·리포트·마이가 나오고, 마이를 누르면 설정이 열리며 현재 탭이 표시된다', async () => {
    ready();
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    await screen.findByRole('heading', { level: 1 }); // 홈이 다 뜬 뒤에 메뉴를 누른다
    const nav = await screen.findByRole('navigation', { name: '주요 메뉴' });
    expect(within(nav).getAllByRole('link').map(a => a.textContent)).toEqual(['홈', '체감', '리포트', '마이']);
    await waitFor(() => expect(within(screen.getByRole('navigation', { name: '주요 메뉴' })).getByRole('link', { name: '마이' })).toBeInTheDocument());
    fireEvent.click(within(screen.getByRole('navigation', { name: '주요 메뉴' })).getByRole('link', { name: '마이' }));
    expect(await screen.findByRole('heading', { name: oj.my.title }, { timeout: 4000 })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: '주요 메뉴' })).getByRole('link', { name: '마이' })).toHaveAttribute('aria-current', 'page');
  });
  it('내 계정·이용 모드·우리 집 정보를 실제 값으로 보여 주고, 연결되지 않은 항목은 저장되는 것처럼 보이지 않는다', async () => {
    ready();
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    await openMy();
    expect(await screen.findByText('hyunji_01')).toBeInTheDocument();
    expect(screen.getByText('h***@example.com')).toBeInTheDocument(); // 이메일은 가린 값만
    expect(screen.getByText(oj.mode.summary('saving', 50000))).toBeInTheDocument();
    expect(screen.getByText('수원시 팔달구 행궁동')).toBeInTheDocument();
    expect(screen.getByText(ko.options.housing_type.apartment)).toBeInTheDocument();
    expect(screen.getByText('7층')).toBeInTheDocument();
    expect(screen.getByText('남향')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(oj.setup.built['2010s']))).toBeInTheDocument();
    // 서버에 수정 API가 없는 항목
    expect(screen.getByText(oj.my.passwordPending)).toBeInTheDocument();
    expect(screen.getAllByText(oj.my.notConnected).length).toBeGreaterThanOrEqual(1); // 계정 정보 수정(최상층·창문 유형은 이 기기에만 저장하는 값으로 보이고 수정할 수 있다)
    // 주거 정보 수정은 기존 수정 화면으로 이어진다
    expect(screen.getByRole('link', { name: new RegExp(ko.settings.housing) })).toHaveAttribute('href', '/setup?edit=1&k=housing');
    expect(screen.getByRole('link', { name: new RegExp(oj.mode.settingsLabel) })).toHaveAttribute('href', '/mode');
    expect(screen.getByRole('link', { name: new RegExp(oj.my.goalReset) })).toHaveAttribute('href', '/goal-reset');
  });
  it('환기 권고 기준 온도와 방해 금지 시간은 서버에 저장된 설정값을 그대로 보여 주고, 상세 설정 화면으로 이어진다', async () => {
    ready();
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    await openMy();
    expect(screen.getByText('22:00 ~ 다음 날 07:00')).toBeInTheDocument();
    expect(screen.getByText(oj.my.safetyText)).toBeInTheDocument(); // 위험 안내는 끌 수 없다는 안내
    expect(screen.getByRole('link', { name: new RegExp(oj.my.quiet) })).toHaveAttribute('href', '/notifications');
  });
  it('알림을 놓쳐도 체감 탭 맨 위에서 바로 체감을 남길 수 있다', async () => {
    ready();
    const fetcher = vi.fn((p: string, _init?: RequestInit) => Promise.resolve( // eslint-disable-line @typescript-eslint/no-unused-vars
      p.endsWith('/meta') ? response(live) : p.includes('/history') ? response({ mode: 'live', items: [], next_cursor: null })
        : p.endsWith('/comfort-feedback') ? response({ comfort_feedback_id: 'c1', recommendation_id: 'mock-recommendation-1', feeling: 'hot', created_at: '2026-11-25T00:00:00Z' })
          : response(homeWith('live', fc('live')))));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/feedback']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.feelTab.nowTitle })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: oj.feedback.options.hot.label }));
    const call = await waitFor(() => { const c = fetcher.mock.calls.find(([q]) => q.endsWith('/comfort-feedback')); expect(c).toBeTruthy(); return c!; });
    expect(JSON.parse(call[1]!.body as string)).toMatchObject({ feeling: 'hot' });
    expect(await screen.findByText(oj.feelTab.nowSaved(oj.feedback.options.hot.label))).toBeInTheDocument();
  });
  it('알림 수신 동의 변경은 서버에 기록하고 그 결과만 반영한다(저장하지 못하면 바뀐 것처럼 보이지 않는다)', async () => {
    ready();
    const calls: { path: string; method?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn((p: string, init?: RequestInit) => { calls.push({ path: p, method: init?.method }); return Promise.resolve(
      p.endsWith('/meta') ? response(live) : p.endsWith('/account') ? response(account) : p.includes('/households/current') ? response(household) : p.endsWith('/preferences') ? response(prefs)
        : p.endsWith('/consents') ? response({ kind: 'notify', version: 'draft-2', agreed: false, created_at: '2026-11-25T00:00:00Z' }) : response(homeWith('live', fc('live')))); }));
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    await openMy();
    fireEvent.click(await screen.findByRole('switch', { name: oj.settingsExtra.notify }));
    await waitFor(() => expect(readLocal().notify).toBe('no'));
    expect(calls.some(c => c.path.endsWith('/consents') && c.method === 'POST')).toBe(true);
  });
  it('마이 탭에서도 기존 홈·체감·리포트 화면으로 이동할 수 있다', async () => {
    ready();
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    const nav = await screen.findByRole('navigation', { name: '주요 메뉴' });
    fireEvent.click(within(nav).getByRole('link', { name: '체감' }));
    expect(await screen.findByRole('heading', { name: oj.feelTab.title })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('navigation', { name: '주요 메뉴' })).getByRole('link', { name: '리포트' }));
    expect(await screen.findByRole('heading', { name: oj.reportWarm.title })).toBeInTheDocument();
  });
});

describe('목표 금액은 가입 때 정하고, 리포트는 확인·관리만 한다', () => {
  const stub = () => vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(
    p.endsWith('/meta') ? response(live) : p.includes('/report') ? response({ report_version: 'v', period_days: 7 }) : p.includes('/history') ? response({ mode: 'live', items: [], next_cursor: null })
      : p.endsWith('/preferences') ? response({ notify: { recommendation: true, living: false, safety: true }, quiet: { enabled: false, start: '22:00', end: '07:00', is_default: true, default_start: '22:30', default_end: '07:00' }, vent_start: { value_c: 26, recommended_c: 26, is_default: true, min_c: 24, max_c: 28, step_c: 1, suggestion: null } })
      : response(homeWith('live', fc('live'))))));
  const setup = (mode: 'saving' | 'comfort', goal: number | null) => { clearLocal(); writeLocal({ tour: 'done' }); writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-20T00:00:00Z', useMode: mode, savingGoalWon: goal, goalMonth: goal === null ? null : thisMonthKey() }); setTheme('warm'); stub(); };
  afterEach(() => setTheme('classic'));

  it('비용 절감 모드 리포트: 가입 때 정한 목표를 보여 주고 수정 링크만 있으며, 예상 전기요금이 없으면 지어내지 않는다', async () => {
    setup('saving', 50000);
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.reportWarm.goalTitle })).toBeInTheDocument();
    expect(screen.getByText('50,000원')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: oj.reportWarm.goalEdit })).toHaveAttribute('href', '/mode');
    expect(screen.getByText(oj.reportWarm.expectedPending)).toBeInTheDocument(); // 실제 모드(live)에서는 예상 요금 값이 없다
    expect(screen.queryByText(oj.reportWarm.goalSet ?? '___')).toBeNull(); // 최초 목표 입력 안내가 아니다
  });
  it('쾌적 모드 리포트: 목표·절감 현황 없이 전력 사용량과 예상 전기요금, 비용 절감 모드 전환 안내만 보인다', async () => {
    setup('comfort', null);
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.reportWarm.switchTitle })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: oj.reportWarm.switchLink })).toHaveAttribute('href', '/mode');
    expect(screen.getByRole('heading', { name: new RegExp(oj.reportWarm.kwhTitle) })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: new RegExp(oj.reportWarm.expectedTitle) })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: oj.reportWarm.goalTitle })).toBeNull();
    expect(screen.queryByRole('heading', { name: oj.reportWarm.saveTitle })).toBeNull();
  });
  it('마이 탭에서 이번 달 목표를 확인하고 변경 화면으로 갈 수 있다(쾌적 모드에서는 목표 행이 없다)', async () => {
    setup('saving', 50000);
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : p.includes('/households/current') ? response({ id: 'h', mode: 'live', dong_code: null, region: null, has_cooling: 'yes', heating_type: 'unknown', housing_type: 'apartment', created_at: 'x', updated_at: 'x' }) : p.endsWith('/account') ? response({ login_id: 'u1234', has_household: true, email_masked: null, consents: [] }) : p.endsWith('/preferences') ? response({ notify: { recommendation: true, living: false }, quiet: { enabled: false, start: '22:00', end: '07:00', is_default: true, default_start: '22:30', default_end: '07:00' }, vent_start: null }) : response(homeWith('live', fc('live'))))));
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    await openMy();
    expect(await screen.findByText(new RegExp('50,000원 · '))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(oj.my.goalNow) })).toHaveAttribute('href', '/mode');
  });
  it('가입 흐름의 마지막 단계: 알림·개인화 설정을 보고 하단 메뉴 없이 홈으로 시작한다', async () => {
    setup('saving', 50000);
    render(<MemoryRouter initialEntries={['/notifications?first=1']}><App/></MemoryRouter>);
    expect(await screen.findByRole('switch', { name: oj.notify.master })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: '주요 메뉴' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: oc.prefs.firstDone }));
    expect(await screen.findByText(oj.goal.monthTitle(new Date().getMonth() + 1)).catch(() => null) ?? (await screen.findAllByText(/바깥 기온|시연 데이터/))[0]).toBeTruthy();
  });
});

describe('새 디자인(스마트홈 스킨)', () => {
  afterEach(() => setTheme('classic'));
  it('mono 는 따뜻한 미니멀 화면 구성 위에 스킨(data-skin)만 더하고, 다른 디자인으로 바꾸면 스킨이 사라진다', () => {
    setTheme('mono');
    expect(document.documentElement.dataset.theme).toBe('warm');
    expect(document.documentElement.dataset.skin).toBe('mono');
    expect(getTheme()).toBe('mono');
    setTheme('warm');
    expect(document.documentElement.dataset.skin).toBeUndefined();
    setTheme('classic');
    expect(document.documentElement.dataset.theme).toBe('classic');
  });
  it('mono 에서도 홈·체감·리포트·마이 네 메뉴와 같은 화면이 나온다', async () => {
    clearLocal(); writeLocal({ tour: 'done' }); writeLocal({ consentVersion: 'draft-2', consentAt: '2026-11-20T00:00:00Z', useMode: 'comfort', notify: 'no' });
    setTheme('mono');
    vi.stubGlobal('fetch', vi.fn((p: string) => Promise.resolve(p.endsWith('/meta') ? response(live) : p.includes('/history') ? response({ mode: 'live', items: [], next_cursor: null }) : response(homeWith('live', fc('live'))))));
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    await screen.findByRole('heading', { level: 1 });
    const nav = await screen.findByRole('navigation', { name: '주요 메뉴' });
    expect(within(nav).getAllByRole('link').map(a => a.textContent)).toEqual(['홈', '체감', '리포트', '마이']);
  });
});
