// 서버 연결 화면(D-052·D-053·D-055·D-058·D-060): 알림 설정, 계정, 목표 환산, 열환경의 상대 수준, 위치 없이 건물 찾기
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { SunlightSheet } from './components/SunlightSheet';
import type { MetaOut, PreferencesOut, TariffPlanOut } from './contracts';
import { makeMockHome, mockMeta } from './mock';
import { oc } from './onjip/connect-copy';
import { oj } from './onjip/copy';
import { readLocal, writeLocal } from './onjip/store';
import { setTheme } from './onjip/theme';

function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }
const live = { ...mockMeta, mode: 'live' as const, demo_scenarios_enabled: false };
const prefs = (over: Partial<PreferencesOut> = {}): PreferencesOut => ({
  notify: { safety: true, recommendation: true, living: true },
  quiet: { enabled: true, start: '22:30', end: '07:00', is_default: true, default_start: '22:30', default_end: '07:00' },
  vent_start: { value_c: 26, recommended_c: 26, is_default: true, min_c: 25, max_c: 27, step_c: 0.5, suggestion: null },
  ...over,
});
type Call = { path: string; method: string; body: unknown };
/** 경로별 응답을 주는 가짜 서버. 정해 주지 않은 경로는 홈 응답을 준다. */
function stub(routes: Record<string, (call: Call) => unknown>, meta: MetaOut = live) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn((p: string, init?: RequestInit) => {
    const call = { path: p, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    if (p.endsWith('/meta')) return Promise.resolve(response(meta));
    const key = Object.keys(routes).find(k => p.split('?')[0].endsWith(k));
    if (key) { const out = routes[key](call); return Promise.resolve(out instanceof Response || (out as Response)?.json ? out as Response : response(out)); }
    return Promise.resolve(response({ ...makeMockHome('ventilate_ok'), mode: meta.mode }));
  }));
  return calls;
}

describe('알림 설정', () => {
  it('위험 안내는 끌 수 없고, 종류별로 켜고 끄면 날짜와 함께 확인 문구가 나온다', async () => {
    writeLocal({ notify: 'yes' }); // 알림 받기에 동의한 사용자
    let state = prefs();
    const calls = stub({ '/preferences': c => { if (c.method === 'PATCH') state = { ...state, notify: { ...state.notify, recommendation: (c.body as { notify_recommendation: boolean }).notify_recommendation } }; return state; } });
    render(<MemoryRouter initialEntries={['/notifications']}><App/></MemoryRouter>);
    expect(await screen.findByText(oc.prefs.safetyText)).toBeInTheDocument();
    const safety = screen.getByRole('switch', { name: oc.prefs.safety });
    expect(safety).toBeChecked(); expect(safety).toBeDisabled(); // 위험 안내는 항상 켜져 있고 끌 수 없다
    const row = screen.getByRole('switch', { name: oc.prefs.recommendation });
    expect(row).toBeChecked();
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByRole('switch', { name: oc.prefs.recommendation })).not.toBeChecked());
    expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ notify_recommendation: false });
    expect(screen.getByRole('status').textContent).toMatch(/\d+년 \d+월 \d+일 지금 할 일 알림을 껐습니다\./);
    expect(screen.queryByRole('switch', { name: '생활 정보' })).toBeNull(); // 빨래·열대야 같은 생활 알림은 하지 않는다
  });
  it('아침 옷차림 알림은 서버가 쓸 수 있다고 할 때만 보이고, 기본은 꺼져 있으며 켜면 서버에 저장한다 (F-013)', async () => {
    writeLocal({ notify: 'yes' });
    let state = prefs({ outfit_push: { window_start: '07:30', window_end: '09:00' } }); // notify.outfit 없음 = 꺼짐
    const calls = stub({ '/preferences': c => { if (c.method === 'PATCH') state = { ...state, notify: { ...state.notify, outfit: (c.body as { notify_outfit: boolean }).notify_outfit } }; return state; } });
    const view = render(<MemoryRouter initialEntries={['/notifications']}><App/></MemoryRouter>);
    const row = await screen.findByRole('switch', { name: oc.prefs.outfit });
    expect(row).not.toBeChecked();
    expect(screen.getByText('오전 7:30~오전 9시 사이에 하루 한 번, 참고용으로 알려 드려요.')).toBeInTheDocument(); // 시간대는 서버 값
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByRole('switch', { name: oc.prefs.outfit })).toBeChecked());
    expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ notify_outfit: true });
    expect(screen.getByRole('status').textContent).toMatch(/오늘 옷차림 알림을 켰습니다\./);
    view.unmount();
    // 서버가 이 알림을 쓰지 않으면(outfit_push 없음) 켜고 끄는 항목을 보이지 않는다
    stub({ '/preferences': () => prefs() });
    render(<MemoryRouter initialEntries={['/notifications']}><App/></MemoryRouter>);
    expect(await screen.findByText(oc.prefs.safetyText)).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: oc.prefs.outfit })).toBeNull();
  });
  it('알림 받기를 끈 사용자는 옷차림 알림을 켤 수 없다 (F-013)', async () => {
    writeLocal({ notify: 'no' });
    stub({ '/preferences': () => prefs({ outfit_push: { window_start: '07:30', window_end: '09:00' } }) });
    render(<MemoryRouter initialEntries={['/notifications']}><App/></MemoryRouter>);
    expect(await screen.findByRole('switch', { name: oc.prefs.outfit })).toBeDisabled();
  });
  it('방해 금지 시각은 골라도 바로 저장하지 않고, 시간 저장을 누르면 시작·끝을 함께 보낸다 (D-078)', async () => {
    writeLocal({ notify: 'yes' });
    let state = prefs();
    const calls = stub({ '/preferences': c => {
      if (c.method === 'PATCH') {
        const b = c.body as { quiet_start: string | null; quiet_end: string | null };
        state = prefs({ quiet: { ...state.quiet, start: b.quiet_start ?? '22:30', end: b.quiet_end ?? '07:00', is_default: b.quiet_start === null } });
      }
      return state;
    } });
    render(<MemoryRouter initialEntries={['/notifications']}><App/></MemoryRouter>);
    const start = await screen.findByLabelText(oc.prefs.quietStart);
    expect(screen.getByText(oc.prefs.quietDefault('22:30', '07:00').trim(), { exact: false })).toBeInTheDocument();
    expect(screen.getByText(oc.prefs.quietSafety, { exact: false })).toBeInTheDocument(); // 위험 안내는 이 시간에도 온다
    expect(screen.queryByRole('button', { name: oc.prefs.quietReset })).toBeNull(); // 기본값이면 되돌리기 버튼이 없다

    fireEvent.change(start, { target: { value: '23:00' } });
    fireEvent.change(screen.getByLabelText(oc.prefs.quietEnd), { target: { value: '06:30' } });
    expect(calls.some(c => c.method === 'PATCH')).toBe(false); // 고르는 동안에는 보내지 않는다
    fireEvent.click(screen.getByRole('button', { name: oc.prefs.quietSave }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(oc.prefs.quietSaved('23:00', '06:30')));
    expect(calls.filter(c => c.method === 'PATCH').map(c => c.body)).toEqual([{ quiet_start: '23:00', quiet_end: '06:30' }]);
    expect(screen.getByRole('switch', { name: oc.prefs.quiet })).toHaveAccessibleDescription(/오후 11시~오전 6:30에는 알림을 보내지 않아요/);

    fireEvent.click(screen.getByRole('button', { name: oc.prefs.quietReset }));
    await waitFor(() => expect(calls.filter(c => c.method === 'PATCH').at(-1)?.body).toEqual({ quiet_start: null, quiet_end: null }));
  });
  it('방해 금지 시각의 시작과 끝이 같으면 저장 버튼 대신 이유를 보인다 (D-078)', async () => {
    writeLocal({ notify: 'yes' });
    const calls = stub({ '/preferences': () => prefs() });
    render(<MemoryRouter initialEntries={['/notifications']}><App/></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText(oc.prefs.quietStart), { target: { value: '07:00' } });
    expect(screen.getByRole('alert')).toHaveTextContent(oc.prefs.quietSame);
    expect(screen.queryByRole('button', { name: oc.prefs.quietSave })).toBeNull();
    expect(calls.some(c => c.method === 'PATCH')).toBe(false);
  });
  it('창문 열기 온도는 서버가 준 범위에서만 고르고, 추천값을 고르면 기본값으로 되돌린다', async () => {
    let state = prefs();
    const calls = stub({ '/preferences': c => { if (c.method === 'PATCH') { const v = (c.body as { vent_start_c: number | null }).vent_start_c; state = { ...state, vent_start: { ...state.vent_start!, value_c: v ?? 26, is_default: v === null } }; } return state; } });
    render(<MemoryRouter initialEntries={['/notifications']}><App/></MemoryRouter>);
    const group = await screen.findByRole('radiogroup', { name: oc.prefs.vent });
    expect(within(group).getAllByRole('radio').map(r => r.textContent)).toEqual(['25°', '25.5°', '26°', '26.5°', '27°']);
    expect(within(group).getByRole('radio', { name: '26°' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(group).getByRole('radio', { name: '25.5°' }));
    await waitFor(() => expect(within(screen.getByRole('radiogroup', { name: oc.prefs.vent })).getByRole('radio', { name: '25.5°' })).toHaveAttribute('aria-checked', 'true'));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: oc.prefs.vent })).getByRole('radio', { name: '26°' }));
    await waitFor(() => expect(calls.filter(c => c.method === 'PATCH').map(c => c.body)).toEqual([{ vent_start_c: 25.5 }, { vent_start_c: null }]));
  });
  it('조정 제안은 근거와 함께 보이고, 수락해야 바뀐다. 그대로 두면 제안을 닫는다', async () => {
    const suggestion = { suggested_c: 25.5, direction: 'lower' as const, window_days: 14, from_c: 25, to_c: 26, answers: 4, matching: 3 };
    let state = prefs({ vent_start: { ...prefs().vent_start!, suggestion } });
    const calls = stub({
      '/preferences': c => { if (c.method === 'PATCH') state = prefs({ vent_start: { ...prefs().vent_start!, value_c: 25.5, is_default: false } }); return state; },
      '/vent-suggestion/dismiss': () => { state = prefs(); return response(undefined, 204); },
    });
    const first = render(<MemoryRouter initialEntries={['/notifications']}><App/></MemoryRouter>);
    expect(await screen.findByText(oc.prefs.suggestLower(14, '25°', '26°', 4, 3, '25.5°'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: oc.prefs.accept }));
    await waitFor(() => expect(screen.queryByText(oc.prefs.suggestTitle)).toBeNull());
    expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ vent_start_c: 25.5, accept_suggestion: true });
    first.unmount();
    state = prefs({ vent_start: { ...prefs().vent_start!, suggestion } });
    render(<MemoryRouter initialEntries={['/notifications']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oc.prefs.keep }));
    await waitFor(() => expect(screen.queryByText(oc.prefs.suggestTitle)).toBeNull());
    expect(calls.some(c => c.path.endsWith('/vent-suggestion/dismiss') && c.method === 'POST')).toBe(true);
  });
});

describe('계정', () => {
  const account = { login_id: 'hyunji_01', has_household: true, email_masked: 're***@example.invalid', consents: [] };
  const household = { ...makeMockHome('ventilate_ok').household, mode: 'live' as const };
  it('우리 집에서 로그아웃하면 이 기기의 사본을 지우고 시작 화면으로 간다', async () => {
    let signedIn = true;
    const calls = stub({ '/account': () => (signedIn ? account : response({ error: { code: 'AUTH_REQUIRED', message: 'x' } }, 401)), '/households/current': () => household, '/logout': () => { signedIn = false; return response(undefined, 204); },
      '/consent-document': () => ({ version: 'draft-2', status: 'draft', purposes: ['x'], required_items: [{ name: 'x' }], retention: 'x', refusal: 'x' }) });
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    expect(await screen.findByText(/hyunji_01 · re\*\*\*@example\.invalid/)).toBeInTheDocument(); // 이메일은 가린 채로만 보인다
    fireEvent.click(screen.getByRole('button', { name: oc.me.logout }));
    expect(await screen.findByText(oj.slogan)).toBeInTheDocument();
    expect(calls.some(c => c.path.endsWith('/logout') && c.method === 'POST')).toBe(true);
    expect(readLocal().consentVersion).toBeNull();
  });
  it('탈퇴는 비밀번호를 다시 받고, 틀리면 서버 문구를 보여 준다', async () => {
    let tries = 0;
    const calls = stub({ '/account/delete': () => (++tries === 1 ? response({ error: { code: 'AUTH_REQUIRED', message: '비밀번호가 맞지 않아요.' } }, 401) : response(undefined, 204)),
      '/account': () => (tries >= 2 ? response({ error: { code: 'AUTH_REQUIRED', message: 'x' } }, 401) : account), '/households/current': () => household,
      '/consent-document': () => ({ version: 'draft-2', status: 'draft', purposes: ['x'], required_items: [{ name: 'x' }], retention: 'x', refusal: 'x' }) });
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: oc.me.remove }));
    const dialog = screen.getByRole('dialog', { name: oc.me.removeTitle });
    expect(within(dialog).getByText(oc.me.removeText)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: oc.me.removeConfirm });
    expect(confirm).toBeDisabled(); // 비밀번호를 넣기 전
    fireEvent.change(within(dialog).getByLabelText(oc.me.removePassword), { target: { value: 'wrong-password' } });
    fireEvent.click(confirm);
    expect(await within(dialog).findByText('비밀번호가 맞지 않아요.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(oc.me.removePassword), { target: { value: 'right-password' } });
    fireEvent.click(within(dialog).getByRole('button', { name: oc.me.removeConfirm }));
    expect(await screen.findByText(oj.slogan)).toBeInTheDocument();
    expect(calls.filter(c => c.path.endsWith('/account/delete')).map(c => c.body)).toEqual([{ password: 'wrong-password' }, { password: 'right-password' }]);
  });
});

describe('목표로 쓸 수 있는 전기', () => {
  const report = { report_version: 'r', period_days: 30, ventilation_done_count: 0, saved_cooling_minutes: 0, tariff_confirmed: true, protected_minutes: 0, protective_done_count: 0, comfort_total: 0, comfort_ok_count: 0, hot_to_ok_count: 0 };
  const plan = (over: Partial<TariffPlanOut> = {}): TariffPlanOut => ({
    tariff_source: 's', tariff_effective_from: '2026-06-01', period_start: '2026-08-15', period_end: '2026-09-14', period_basis: 'meter_day', prorated: true,
    contract_type: 'low_voltage', contract_basis: 'assumed', discount_won: 0, budget_won: 50000, budget_kwh: 350.2, budget_too_low: false, ...over,
  });
  it('서버가 계산한 값만 보여 주고, 지난달 값이 없으면 비교를 지어내지 않는다', async () => {
    stub({ '/report': () => report, '/tariff/plan': () => plan() });
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    const card = (await screen.findByRole('heading', { name: oc.plan.title })).closest('section') as HTMLElement;
    expect(within(card).getByText(oc.plan.budgetKwh('350kWh'))).toBeInTheDocument();
    expect(within(card).getByText(oc.plan.needLast)).toBeInTheDocument();
    expect(card.textContent).not.toMatch(/시간\(하루/); // 소비전력을 모르면 냉방 시간으로 바꾸지 않는다
  });
  it('지난달보다 줄여야 하면 범위와 하루 단위로, 줄이라고 몰아붙이지 않고 말한다', async () => {
    stub({ '/report': () => report, '/tariff/plan': () => plan({ last_usage_kwh: 400, last_usage_basis: 'entered_kwh', delta_kwh: -49.8, delta_cooling_hours: -71.1, delta_cooling_hours_per_day: -2.3 }) });
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByText(oc.plan.cut('45~50kWh'))).toBeInTheDocument();
    expect(screen.getByText(oc.plan.coolCut('2~3시간'))).toBeInTheDocument();
    expect(screen.getByText(oc.plan.basisEntered('400kWh'))).toBeInTheDocument(); // 근거를 함께 보여 준다
    expect(screen.queryByText(/71시간/)).toBeNull(); // 한 달 합계 시간은 말하지 않는다
    expect(screen.queryByText(/줄여야 해요/)).toBeNull();
  });
  it('지난달보다 여유가 있으면 여유로 말하고, 고지서 금액을 근거로 밝힌다', async () => {
    writeLocal({ lastMonthBillWon: 62000 });
    stub({ '/report': () => report, '/tariff/plan': () => plan({ last_usage_kwh: 300, last_usage_basis: 'from_bill', delta_kwh: 46.2, delta_cooling_hours: 70, delta_cooling_hours_per_day: 2 }) });
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByText(oc.plan.room('45~50kWh'))).toBeInTheDocument();
    expect(screen.getByText(oc.plan.coolRoom('2시간'))).toBeInTheDocument();
    expect(screen.getByText(oc.plan.basisBill('62,000원', '300kWh'), { normalizer: t => t.replace(/s+/g, ' ').trim() })).toBeInTheDocument(); // 줄바꿈이 들어간 문장
  });
  it('역산한 지난달 사용량이 지나치게 크면 관리비 전체 금액인지 먼저 묻는다', async () => {
    stub({ '/report': () => report, '/tariff/plan': () => plan({ last_usage_kwh: 640, last_usage_basis: 'from_bill', delta_kwh: -289, delta_cooling_hours: -300, delta_cooling_hours_per_day: -10 }) });
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByText(new RegExp('관리비 전체 금액'))).toBeInTheDocument();
  });
  it('목표가 없거나 계산을 못 받으면 카드를 그리지 않는다', async () => {
    stub({ '/report': () => report, '/tariff/plan': () => plan({ budget_won: null, budget_kwh: null }) });
    render(<MemoryRouter initialEntries={['/report']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: oj.report.title })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('heading', { name: oc.plan.title })).toBeNull());
  });
});

describe('열환경: 그날 안에서의 상대 수준', () => {
  it('절대 수준이 종일 같으면 홈 카드는 상대 수준으로 시간대 차이를 보여 주고, 예시임을 밝힌다', async () => {
    setTheme('dash');
    const home = { ...makeMockHome('ventilate_ok') };
    home.indoor_thermal = { valid: true, model_version: '2026-11-18', scenario: 'NOAC_NIGHTVENT', current: 'high', reason: null, inputs_used: [], used_for_advice: false, sample: true,
      periods: [{ key: 'morning', level: 'high', relative: 'low' }, { key: 'afternoon', level: 'high', relative: 'high' }, { key: 'evening', level: 'high', relative: 'mid' }], current_relative: 'mid', peak_period: 'afternoon' };
    stub({ '/home': () => home }, mockMeta);
    const { container } = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    const list = await screen.findByRole('list', { name: oc.thermal.relativeTitle });
    expect(within(list).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      `${oj.dash.thermal.periods.morning}${oc.thermal.relative.low}`, `${oj.dash.thermal.periods.afternoon}${oc.thermal.relative.high}`, `${oj.dash.thermal.periods.evening}${oc.thermal.relative.mid}`,
    ]);
    const card = container.querySelector('.tc') as HTMLElement;
    expect(within(card).getByText(oj.dash.sample)).toBeInTheDocument();
    expect(card.textContent).not.toMatch(/3\d(\.\d)?°/); // 추정 온도 숫자는 없다(바깥 기온 20°만 숫자)
    setTheme('classic');
  });
});

describe('집 안 온도 입력과 온도 재기 요청 (D-063)', () => {
  const thermal = (over: object) => ({ valid: true, model_version: '2026-11-18', scenario: 'NOAC_NIGHTVENT', current: 'high' as const, reason: null, inputs_used: [], used_for_advice: false, sample: false, periods: [], current_relative: null, peak_period: null, measure_suggested: false, year_source: 'entered' as const, ...over });
  it('지금 쓰는 홈에서 집 안 온도를 입력할 수 있고, 입력하면 서버에 저장한다', async () => {
    setTheme('warm'); writeLocal({ consentVersion: 'draft-3', consentAt: '2026-11-29T00:00:00Z' });
    const home = { ...makeMockHome('ventilate_ok'), mode: 'live' as const, indoor: null };
    const calls = stub({ '/home': () => home, '/indoor-observations': () => ({}) });
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    const row = await screen.findByRole('button', { name: new RegExp(`${oj.warm.indoorRow}.*${oj.warm.indoorEnter}`) });
    fireEvent.click(row);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: /온도/ }), { target: { value: '29.5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /저장|입력/ }));
    await waitFor(() => expect(calls.find(c => c.path.endsWith('/indoor-observations') && c.method === 'POST')?.body).toMatchObject({ temperature_c: 29.5 }));
    setTheme('classic');
  });
  it('추정으로는 더울 수 있는데 잰 온도가 없으면 냉방을 권하지 않고 한 번 재 달라고 한다', async () => {
    setTheme('warm'); writeLocal({ consentVersion: 'draft-3', consentAt: '2026-11-29T00:00:00Z' });
    const home = { ...makeMockHome('ventilate_ok'), mode: 'live' as const, indoor: null, indoor_thermal: thermal({ measure_suggested: true }) };
    stub({ '/home': () => home });
    const { container } = render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByText(oj.warm.measureAsk)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(oj.warm.measureWhy))).toBeInTheDocument();
    expect(container.querySelector('.wm-measure')!.textContent).not.toMatch(/냉방을 켜/); // 추정으로 냉방을 권하지 않는다
    expect(container.querySelector('.wm-measure')!.textContent).not.toMatch(/\d+(\.\d)?\s?[℃°]/); // 추정 온도 숫자는 없다
    setTheme('classic');
  });
  it('신호가 없으면 재 달라는 안내를 띄우지 않는다', async () => {
    setTheme('warm'); writeLocal({ consentVersion: 'draft-3', consentAt: '2026-11-29T00:00:00Z' });
    const home = { ...makeMockHome('ventilate_ok'), mode: 'live' as const, indoor_thermal: thermal({ measure_suggested: false }) };
    stub({ '/home': () => home });
    render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
    expect(await screen.findByRole('button', { name: new RegExp(oj.warm.indoorRow) })).toBeInTheDocument();
    expect(screen.queryByText(oj.warm.measureAsk)).toBeNull();
    setTheme('classic');
  });
});

describe('위치 없이 건물 찾기', () => {
  it('동과 건물 이름으로 찾고, 위치는 요청하지 않는다', async () => {
    const ask = vi.fn(); vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: ask } });
    const building = { building_id: 'B1', dong: '정자2동', name: '대진맨션', floors: 5, height_m: 14.5, approval_year: 2004 };
    const calls = stub({ '/sunlight': () => ({ status: 'needs_input', missing: ['building'] }), '/buildings/dongs': () => ({ pilot_area: '수원시 장안구', dongs: ['연무동', '정자2동'] }), '/buildings/search': () => ({ pilot_area: '수원시 장안구', items: [building] }) });
    render(<SunlightSheet household={makeMockHome('ventilate_ok').household} onSaved={() => {}} onError={() => {}} onClose={() => {}}/>);
    fireEvent.change(await screen.findByLabelText(oc.building.dong), { target: { value: '정자2동' } });
    const find = screen.getByRole('button', { name: oc.building.search });
    expect(find).toBeDisabled(); // 이름을 두 글자 이상 넣기 전
    fireEvent.change(screen.getByLabelText(oc.building.name), { target: { value: '대진' } });
    fireEvent.click(find);
    expect(await screen.findByRole('radio', { name: /대진맨션/ })).toBeChecked();
    expect(calls.find(c => c.path.includes('/buildings/search'))?.path).toBe(`/api/v1/buildings/search?dong=${encodeURIComponent('정자2동')}&q=${encodeURIComponent('대진')}`);
    expect(ask).not.toHaveBeenCalled();
    expect(calls.some(c => c.path.endsWith('/buildings/lookup'))).toBe(false);
  });
});
