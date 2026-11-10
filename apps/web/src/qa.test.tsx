// QA 2026-10-26 회귀 시험(docs/qa/2026-10-26-aside-final.md의 ID별)
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { MoreMenu } from './components/AppHeader';
import { LocationDenied, LocationSheet, type Locate } from './components/LocationSheet';
import { PointsCard } from './components/PointsCard';
import { reasonChoices } from './components/DifficultySheet';
import { ScenarioSelect } from './components/ScenarioSelect';
import { separateDots } from './components/CompareBar';
import type { HomeResponse, ProviderErrorOut } from './contracts';
import { ko } from './copy/ko';
import { regionLabel, spaceSigungu } from './format';
import { airCause, evidenceGroups, headline, indoorLine } from './home-model';
import { makeMockHome, mockMeta } from './mock';
import { HomeView } from './pages/HomePage';

function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }
const live = { ...mockMeta, mode: 'live' as const, demo_scenarios_enabled: false };
const renderHome = (home: HomeResponse) => render(<MemoryRouter><HomeView home={home} meta={live} refresh={async () => {}} onError={() => {}}/></MemoryRouter>);

/** X1 live 상황: 날씨 정상, 미세먼지 missing */
function heldHome(error?: Partial<ProviderErrorOut>, station: string | null = null): HomeResponse {
  const h = makeMockHome('ventilate_ok');
  h.mode = 'live'; h.household.dong_code = '4111574000';
  for (const k of ['pm10', 'pm25', 'pm10_grade', 'pm25_grade'] as const) h.outdoor.values[k] = { ...h.outdoor.values[k]!, value: null, quality: 'missing', observed_at: null, source: 'airkorea.getMsrstnAcctoRltmMesureDnsty' };
  h.outdoor.errors = error ? [{ provider: 'airkorea', error_type: 'no_data', occurred_at: h.generated_at, ...error }] : [];
  h.outdoor.station = station ? { station_name: station } : null;
  h.recommendation = { ...h.recommendation, action_code: 'HOLD_DATA_MISSING', outcome: 'hold', reason_codes: ['REQUIRED_DATA_MISSING', 'AIR_DATA_MISSING'], withheld: ['VENTILATE'] };
  return h;
}

describe('X1 보류·체감 기반 안내', () => {
  it('미세먼지 missing 보류는 보류를 그대로 말하고 원인과 할 일을 쓴다', () => {
    const { title, body } = headline(heldHome({ error_type: 'station_not_found' }));
    expect(title).toBe('미세먼지 자료가 없어 환기 안내를 쉬고 있어요');
    expect(body).toContain('가까운 측정소를 찾지 못해');
    expect(body).toContain(ko.holdNext);
    expect(title).not.toBe(ko.actionTitle.KEEP_SETTING);
  });
  it('보류에서는 했어요/하기 어려워요/나중에를 숨긴다(1-6)', () => {
    renderHome(heldHome({ error_type: 'station_not_found' }));
    expect(screen.queryByRole('button', { name: '했어요' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '하기 어려워요' })).not.toBeInTheDocument();
  });
  it('더워요 + 냉방기 있음 → 냉방 권고, 응답 버튼 표시', () => {
    const h = heldHome(); h.recommendation = { ...h.recommendation, action_code: 'USE_COOLING', outcome: 'advice', reason_codes: ['COMFORT_HOT', 'AIR_DATA_MISSING'] };
    expect(headline(h)).toEqual({ title: '냉방을 켜 보세요', body: '덥다고 하셨어요. 냉방을 켜 보세요.' });
    renderHome(h);
    expect(screen.getByRole('button', { name: '했어요' })).toBeInTheDocument();
  });
  it('냉방기가 없으면 하기 어려워요로 이유를 남기도록 안내한다', () => {
    const h = heldHome(); h.recommendation = { ...h.recommendation, action_code: 'USE_COOLING', outcome: 'advice', reason_codes: ['COMFORT_HOT', 'COOLING_UNAVAILABLE'] };
    expect(headline(h).body).toContain('‘하기 어려워요’로 이유를 남겨');
    expect(headline(h).body).not.toMatch(/안전/);
  });
  it('추워요 + 규칙 없음은 바꿀 것이 없어요가 아니다', () => {
    const h = makeMockHome('ventilate_ok'); h.recommendation = { ...h.recommendation, action_code: 'CHECK_COMFORT', outcome: 'no_match', reason_codes: ['NO_CONDITION_MATCHED', 'COMFORT_COLD'] };
    expect(headline(h).title).not.toBe(ko.actionTitle.KEEP_SETTING);
  });
  it('창문 닫기와 겹치면 닫기 이유와 냉방 권고를 함께 보여 준다', () => {
    const h = makeMockHome('rain_block'); h.recommendation = { ...h.recommendation, secondary_action: 'USE_COOLING', reason_codes: ['PRECIPITATION', 'COMFORT_HOT'] };
    renderHome(h);
    expect(screen.getByRole('heading', { level: 1, name: '창문을 닫아 두세요' })).toBeInTheDocument();
    expect(screen.getByText(ko.comfortAdvice.withCloseCooling)).toBeInTheDocument();
  });
});

describe('E2 미세먼지 원인 문구', () => {
  it('측정소를 찾지 못함 / 값 없음 / 호출 실패를 구분한다', () => {
    expect(airCause(heldHome({ error_type: 'station_not_found' }))).toBe(ko.airCause.stationNotFound);
    expect(airCause(heldHome({ error_type: 'no_data' }, '신풍동'))).toBe(ko.airCause.noValue);
    expect(airCause(heldHome(undefined, '신풍동'))).toBe(ko.airCause.noValue);
    expect(airCause(heldHome({ error_type: 'key_inactive' }))).toBe(ko.airCause.fetchFailed);
    expect(airCause(heldHome({ error_type: 'upstream_unavailable' }))).toBe(ko.airCause.fetchFailed);
  });
  it('출처 줄은 측정 시각 없음 대신 원인 문구를 쓰고, 값이 있으면 측정소명과 시각을 쓴다', () => {
    const air = evidenceGroups(heldHome({ error_type: 'no_data' }, '신풍동'))[1].source;
    expect(air).toContain('신풍동 측정소'); expect(air).toContain(ko.airCause.noValue); expect(air).not.toContain('측정 시각 없음');
    const ok = makeMockHome('ventilate_ok'); ok.outdoor.station = { station_name: '신풍동' };
    expect(evidenceGroups(ok)[1].source).toMatch(/신풍동 측정소, .+ 측정$/);
  });
});

describe('X3·C7 집 안 온도 한 줄', () => {
  it('값이 있으면 "집 안 21°, 오전 4:35 입력" + 고치기, 고치기는 현재 값으로 채운다', () => {
    const h = makeMockHome('ventilate_ok'); h.indoor = { observation_id: 'o1', temperature_c: 21, source: 'manual', observed_at: '2026-10-25T19:35:00Z', entered_at: '2026-10-25T19:35:00Z', quality: 'valid' };
    expect(indoorLine(h)).toBe('집 안 21° · 오전 4:35 입력');
    renderHome(h);
    fireEvent.click(screen.getByRole('button', { name: '집 안 온도 고치기' }));
    expect(screen.getByLabelText(ko.home.indoorLabel)).toHaveValue(21);
  });
  it('값이 없으면 "집 안 온도 모름" + 입력하기', () => {
    renderHome(makeMockHome('no_indoor'));
    expect(screen.getByRole('button', { name: '집 안 온도 입력하기' })).toBeInTheDocument();
  });
  it('고쳐 저장하면 새 관측으로 POST한다(덮어쓰지 않음)', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ observation_id: 'o2' }, 201)); vi.stubGlobal('fetch', fetcher);
    const h = makeMockHome('ventilate_ok'); h.indoor = { ...h.indoor!, source: 'manual' };
    renderHome(h);
    fireEvent.click(screen.getByRole('button', { name: '집 안 온도 고치기' }));
    fireEvent.change(screen.getByLabelText(ko.home.indoorLabel), { target: { value: '23' } });
    fireEvent.click(screen.getByRole('button', { name: ko.home.indoorSave }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(fetcher.mock.calls[0][0]).toBe('/api/v1/indoor-observations');
    expect(fetcher.mock.calls[0][1].method).toBe('POST');
    // [D-029] 습도를 비워 두면 보내지 않는다(모르는 값을 0이나 임의 값으로 채우지 않음).
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ temperature_c: 23 });
  });
  it('[D-029] 습도를 적으면 함께 보내고, 고치기는 저장된 습도로 채운다', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ observation_id: 'o3' }, 201)); vi.stubGlobal('fetch', fetcher);
    const h = makeMockHome('ventilate_ok'); h.indoor = { ...h.indoor!, source: 'manual', humidity_pct: 60 };
    renderHome(h);
    fireEvent.click(screen.getByRole('button', { name: '집 안 온도 고치기' }));
    expect(screen.getByLabelText(ko.home.indoorHumidityLabel)).toHaveValue(60);
    fireEvent.change(screen.getByLabelText(ko.home.indoorHumidityLabel), { target: { value: '55' } });
    fireEvent.click(screen.getByRole('button', { name: ko.home.indoorSave }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ temperature_c: 21, humidity_pct: 55 });
  });
});

describe('X5 시연 상황 초기값', () => {
  it('목록의 current가 비어 있어도 홈 응답 값으로 처음부터 보여 준다', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(response({ current: null, items: [{ id: 'ventilate_ok', label: '환기 가능', description: '' }] }))));
    render(<ScenarioSelect meta={mockMeta} current="ventilate_ok" onChanged={async () => {}} onError={() => {}}/>);
    expect(await screen.findByText('환기 가능', { selector: '.scenario__value' })).toBeInTheDocument();
    expect(screen.queryByText('–', { selector: '.scenario__value' })).not.toBeInTheDocument();
  });
});

describe('X6 하기 어려워요', () => {
  it('사유는 행동에 맞춘다', () => {
    const labels = (a: Parameters<typeof reasonChoices>[0]) => reasonChoices(a).map(c => c.title);
    expect(labels('VENTILATE')).toEqual(['창문을 열기 어려워요', '다른 이유가 있어요']);
    expect(labels('CLOSE_WINDOW')).toEqual(['창문을 닫기 어려워요', '다른 이유가 있어요']);
    expect(labels('USE_COOLING')).toEqual(['냉방기가 없어요', '냉방기가 고장 났어요', '요금이 걱정돼요', '다른 이유가 있어요']);
    expect(labels('USE_HEATING')).toEqual(['난방이 안 돼요', '요금이 걱정돼요', '다른 이유가 있어요']);
  });
  it('이미 응답했으면 안내 대신 남긴 응답을 한 줄로 보여 준다', () => {
    const h = makeMockHome('cold_alert'); h.my_responses = { action: 'difficult', action_reason: 'cost_concern', comfort: null };
    renderHome(h);
    expect(screen.getByText('‘하기 어려워요’로 남겼어요. 요금이 걱정돼요')).toBeInTheDocument();
    expect(screen.queryByText(ko.home.heatingHint)).not.toBeInTheDocument();
  });
  it('체감을 골라도 행동 응답 저장 확인이 남는다', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(response({ response: 'done', reason: null }))
      .mockResolvedValueOnce(response({ feeling: 'ok' })); vi.stubGlobal('fetch', fetcher);
    renderHome(makeMockHome('ventilate_ok'));
    fireEvent.click(screen.getByRole('button', { name: '했어요' }));
    expect(await screen.findByText('‘했어요’로 저장했어요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '딱 좋아요' }));
    expect(await screen.findByText(ko.common.saved)).toBeInTheDocument();
    expect(screen.getByText('‘했어요’로 저장했어요')).toBeInTheDocument();
  });
});

describe('X7 문구', () => {
  it('측정소 이름 중복을 막는다', () => { expect(ko.evidence.station('시연 측정소')).toBe('시연 측정소'); expect(ko.evidence.station('신풍동')).toBe('신풍동 측정소'); });
  it('등급 표시명은 띄어쓴다', () => { expect(ko.evidence.grade[4]).toBe('매우 나쁨'); });
  it('시군구를 띄어 쓴다(원본은 그대로)', () => {
    expect(spaceSigungu('수원시팔달구')).toBe('수원시 팔달구'); expect(spaceSigungu('포천시')).toBe('포천시'); expect(spaceSigungu('양평군')).toBe('양평군');
    const r = { sigungu: '수원시팔달구', eupmyeondong: '행궁동' };
    expect(regionLabel(r)).toBe('수원시 팔달구 행궁동'); expect(r.sigungu).toBe('수원시팔달구');
  });
  // [v3] 동네 메뉴 대신 04 상세 그림 카드의 더보기 메뉴가 같은 규칙을 따른다.
  it('메뉴 버튼은 열리면 메뉴 닫기, aria-expanded를 반영한다', () => {
    render(<MemoryRouter><MoreMenu/></MemoryRouter>);
    const btn = screen.getByRole('button', { name: /메뉴 열기/ });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(screen.getByRole('button', { name: /메뉴 닫기/ })).toHaveAttribute('aria-expanded', 'true');
  });
  it('기준 시각과 확인 시각을 문장으로 구분한다', () => {
    renderHome(makeMockHome('ventilate_ok'));
    expect(screen.getByText(/ 기준$/)).toBeInTheDocument();
    expect(screen.getByText(/^바깥 자료는 .+에 확인했어요$/)).toBeInTheDocument();
  });
});

describe('X2 시작·새로 등록', () => {
  it('유효한 세션이 있으면 /start는 /home으로 보낸다', async () => {
    const home = makeMockHome('ventilate_ok');
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : path.endsWith('/home') ? response(home) : path.endsWith('/demo/scenarios') ? response({ current: 'ventilate_ok', items: [] }) : response(home.household))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { level: 1, name: '창문을 열어 환기해 보세요' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: ko.login.title })).not.toBeInTheDocument();
  });
  it('세션이 없으면 시작 화면, demo는 시연임을 밝힌다', async () => {
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : response({ error: { code: 'AUTH_REQUIRED', message: 'x' } }, 401))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    // [참여 코드 로그인] '시작하기' 자리에 참여 코드 시트. demo는 코드 없이 시연 보기도 있다
    expect(await screen.findByRole('heading', { name: ko.login.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: ko.login.demo })).toHaveAttribute('href', '/setup');
    // [v3] 시작 화면 설명 목록을 없앴고, 맨 위 공지 알약이 시연임을 밝힌다.
    expect(screen.getByRole('complementary', { name: '시연 데이터' })).toHaveTextContent('시연 데이터 · 실제 날씨가 아니에요');
    expect(screen.queryByText('실시간 날씨와 미세먼지')).not.toBeInTheDocument();
  });
  it('메뉴의 새로 등록은 확인 시트를 거쳐 POST로 새 가구를 만든다', async () => {
    const home = makeMockHome('ventilate_ok');
    const fetcher = vi.fn((path: string, init?: RequestInit) => Promise.resolve(path.endsWith('/meta') ? response({ ...mockMeta, demo_scenarios_enabled: false }) : path.endsWith('/home') ? response(home) : response(init ? home.household : home.household, init?.method === 'POST' ? 201 : 200)));
    vi.stubGlobal('fetch', fetcher);
    // [v3] 새로 등록하기는 '우리 집'(/settings) 목록 맨 아래로 옮겼다.
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: '새로 등록하기' }));
    const dialog = screen.getByRole('dialog', { name: '새로 등록할까요?' });
    expect(within(dialog).getByText(ko.newRegistration.text)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '새로 등록' }));
    fireEvent.click(await screen.findByLabelText(/^잘 모르겠어요/));
    for (let i = 0; i < 3; i++) { fireEvent.click(screen.getByRole('button', { name: '다음' })); fireEvent.click(await screen.findByLabelText(/^잘 모르겠어요/)); }
    fireEvent.click(screen.getByRole('button', { name: '저장하고 안내 보기' }));
    await waitFor(() => expect(fetcher.mock.calls.some(([p, init]) => p === '/api/v1/households' && init?.method === 'POST')).toBe(true));
    expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PATCH' || init?.method === 'DELETE')).toBe(false);
  });
  it('새로 등록 확인에서 취소하면 아무것도 보내지 않는다', async () => {
    const home = makeMockHome('ventilate_ok');
    const fetcher = vi.fn((path: string, init?: RequestInit) => Promise.resolve(init?.method === 'POST' ? response(home.household, 201) : path.endsWith('/meta') ? response({ ...mockMeta, demo_scenarios_enabled: false }) : response(home)));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: '새로 등록하기' }));
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetcher.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
  });
});

describe('[D-030] 전기요금 계산 기준', () => {
  const settingsWith = (household: HomeResponse['household']) => {
    const fetcher = vi.fn((path: string, init?: RequestInit) => Promise.resolve(
      path.endsWith('/meta') ? response({ ...mockMeta, demo_scenarios_enabled: false })
        : init?.method === 'PATCH' ? response({ ...household, ...JSON.parse(String(init.body)) })
          : response(household)));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    return fetcher;
  };
  const patchBody = (fetcher: ReturnType<typeof settingsWith>) => JSON.parse(String(fetcher.mock.calls.find(([, init]) => init?.method === 'PATCH')![1]!.body));

  it('입력한 값이 없으면 "입력 안 함"으로 보이고, 적은 값만 보낸다(나머지는 null)', async () => {
    const fetcher = settingsWith(makeMockHome('ventilate_ok').household);
    fireEvent.click(await screen.findByRole('button', { name: /전기요금 계산 기준.*입력 안 함/ }));
    const dialog = screen.getByRole('dialog', { name: ko.tariff.sheetTitle });
    fireEvent.change(within(dialog).getByLabelText(ko.tariff.usageLabel), { target: { value: '320' } });
    fireEvent.click(within(dialog).getByRole('button', { name: ko.tariff.save }));
    await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true));
    // 모르는 값을 0이나 가정값으로 채워 보내지 않는다.
    expect(patchBody(fetcher)).toEqual({ monthly_usage_kwh: 320, cooling_power_w: null, contract_type: null });
    expect(await screen.findByRole('button', { name: /전기요금 계산 기준.*월 320kWh/ })).toBeInTheDocument();
  });

  it('저장된 값으로 채워 열고, 지우면 null로 되돌린다', async () => {
    const fetcher = settingsWith({ ...makeMockHome('ventilate_ok').household, monthly_usage_kwh: 320, cooling_power_w: 900, contract_type: 'high_voltage' });
    fireEvent.click(await screen.findByRole('button', { name: /월 320kWh · 에어컨 900W · 주택용 고압/ }));
    const dialog = screen.getByRole('dialog', { name: ko.tariff.sheetTitle });
    expect(within(dialog).getByLabelText(ko.tariff.usageLabel)).toHaveValue(320);
    expect(within(dialog).getByLabelText(ko.tariff.powerLabel)).toHaveValue(900);
    expect(within(dialog).getByLabelText(/^주택용 고압/)).toBeChecked();
    fireEvent.change(within(dialog).getByLabelText(ko.tariff.powerLabel), { target: { value: '' } });
    fireEvent.click(within(dialog).getByLabelText(/^잘 모르겠어요/));
    fireEvent.click(within(dialog).getByRole('button', { name: ko.tariff.save }));
    await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true));
    expect(patchBody(fetcher)).toEqual({ monthly_usage_kwh: 320, cooling_power_w: null, contract_type: null });
  });

  it('닫으면 아무것도 보내지 않는다', async () => {
    const fetcher = settingsWith(makeMockHome('ventilate_ok').household);
    fireEvent.click(await screen.findByRole('button', { name: /전기요금 계산 기준/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: ko.tariff.cancel }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetcher.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
  });
});

describe('D2 담당자 오늘 현황', () => {
  const zero = { done: 0, difficult: 0, later: 0 };
  const summary = {
    mode: 'demo', household_count: 9, recommendation_count: 30, action_count: 40, action_by_response: { done: 30, difficult: 6, later: 4 }, difficult_count: 6, comfort_count: 3, comfort_by_feeling: { hot: 1, ok: 1, cold: 1 },
    today: { start: '2026-10-25T15:00:00Z', household_count: 2, households_by_dong: [{ label: '행궁동', count: 1 }, { label: '지동', count: 1 }], recommendation_count: 2, action_count: 1, action_by_response: { ...zero, difficult: 1 }, difficult_count: 1, difficult_by_reason: { window_hard: 0, no_device: 0, device_broken: 0, cost_concern: 1, heating_unavailable: 0, other: 0 }, comfort_count: 1, comfort_by_feeling: { hot: 0, ok: 0, cold: 1 } },
    generated_at: '2026-10-26T10:20:00Z',
  };
  const rows = [
    { household: 'H-02', dong_label: '행궁동', action_code: 'VENTILATE', response: 'difficult', reason: 'cost_concern', feeling: null, occurred_at: '2026-10-26T10:18:00Z' },
    { household: 'H-03', dong_label: '지동', action_code: 'CHECK_COMFORT', response: null, reason: null, feeling: 'cold', occurred_at: '2026-10-26T10:10:00Z' },
  ];
  it('숫자는 오늘 값, 누적은 Caption, 표는 서버 행, 필터는 서버에 요청한다', async () => {
    const fetcher = vi.fn((path: string) => Promise.resolve(
      path.endsWith('/meta') ? response(mockMeta)
      : path.includes('/admin/summary') ? response(summary)
      : path.includes('only_difficult=true') ? response({ mode: 'demo', period_start: summary.today.start, items: rows.slice(0, 1) })
      : response({ mode: 'demo', period_start: summary.today.start, items: rows })));
    vi.stubGlobal('fetch', fetcher);
    render(<MemoryRouter initialEntries={['/admin']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: '오늘 현황' })).toBeInTheDocument();
    expect(screen.getByText('오늘 응답')).toBeInTheDocument();
    expect(screen.getByText('누적 40건')).toBeInTheDocument();
    expect(screen.getByText('요금 걱정 1')).toBeInTheDocument();
    expect(screen.getByText('오후 7:20 기준, 행궁동과 지동', { exact: false })).toBeInTheDocument();
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('창문 열기')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '하기 어려워요만' }));
    await waitFor(() => expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2));
    expect(fetcher.mock.calls.some(([p]) => String(p).includes('/admin/recent-records?limit=20&only_difficult=true'))).toBe(true);
  });
});

// [v3] 온도 비교 글자는 양 끝 정렬 + 줄바꿈(좁으면 세로)으로 겹치지 않는다. 300px 폭 1° 차이에서도 점이 겹치지 않는지 본다.
describe('F5 좁은 폭 온도 비교', () => {
  it('300px 폭, 1° 차이에서 두 점 사이가 점 크기 이상', () => {
    const x = (v: number) => ((v - 10) / 20) * 300;
    const [a, b] = separateDots(x(21), x(20), 300);
    expect(a - b).toBeGreaterThanOrEqual(14);
    expect(Math.min(a, b)).toBeGreaterThanOrEqual(7); expect(Math.max(a, b)).toBeLessThanOrEqual(293);
  });
});

// [D-033] 생활 안내
describe('생활 안내', () => {
  const card = { code: 'LAUNDRY_OK' as const, kind: 'laundry' as const, title: '오늘은 빨래 널기 좋은 날이에요', message: '앞으로 6시간 동안 비 소식이 없어요.', basis: ['기상청 초단기예보 (오전 8시 발표)', '에어코리아 미세먼지 등급'] };
  const renderWith = (cards: HomeResponse['living_cards']) => { const home = makeMockHome('ventilate_ok'); home.living_cards = cards; return render(<MemoryRouter><HomeView home={home} meta={{ ...mockMeta, demo_scenarios_enabled: false }} refresh={async () => {}} onError={() => {}}/></MemoryRouter>); };

  it('카드가 없으면 구역 자체를 그리지 않는다', () => {
    renderWith([]);
    expect(screen.queryByRole('heading', { name: ko.living.title })).not.toBeInTheDocument();
  });
  it('서버 문구를 그대로 쓰고, 근거와 시범 기준임을 함께 보여 준다', () => {
    renderWith([card, { ...card, code: 'CONDENSATION_VENT', kind: 'condensation', title: '벽과 창에 물이 맺히기 쉬워요', basis: [] }]);
    const section = screen.getByRole('heading', { name: ko.living.title }).closest('section')!;
    const items = within(section).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByRole('heading', { name: card.title })).toBeInTheDocument();
    expect(within(items[0]).getByText(card.message)).toBeInTheDocument();
    expect(within(items[0]).getByText('근거: 기상청 초단기예보 (오전 8시 발표), 에어코리아 미세먼지 등급')).toBeInTheDocument();
    expect(within(section).getAllByText(ko.living.trial)).toHaveLength(2);
    expect(within(items[1]).queryByText(/^근거:/)).not.toBeInTheDocument();
    expect(within(section).getByText(ko.living.trialNote)).toBeInTheDocument();
  });
});

// [D-034] 뽀송 캐시
describe('뽀송 캐시', () => {
  const laundry = { code: 'LAUNDRY_OK' as const, kind: 'laundry' as const, title: '오늘은 빨래 널기 좋은 날이에요', message: '지금 널어 두면 잘 말라요.', basis: [], points: 20, done_today: false };
  const summary = { balance: 120, today_earned: 30, daily_cap: 100, action_points: 30 };
  function renderHome(patch: Partial<HomeResponse>, refresh = vi.fn(async () => {})) {
    const home = { ...makeMockHome('ventilate_ok'), ...patch };
    render(<MemoryRouter><HomeView home={home} meta={{ ...mockMeta, demo_scenarios_enabled: false }} refresh={refresh} onError={() => {}}/></MemoryRouter>);
    return { home, refresh };
  }
  const response = (data: unknown, status = 200) => ({ ok: status < 300, status, json: async () => data }) as Response;

  it('서버가 요약을 주면 잔액과 오늘 적립, 받을 포인트를 보여 준다', () => {
    renderHome({ points: summary });
    expect(screen.getByText('뽀송 캐시 120P · 오늘 30/100P')).toBeInTheDocument();
    expect(screen.getByText("'했어요'를 누르면 30P가 쌓여요.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: ko.points.more })).toHaveAttribute('href', '/history');
  });

  it('서버가 요약을 주지 않으면(위험 안내 중·꺼짐) 포인트를 전혀 그리지 않는다', () => {
    renderHome({ points: null, living_cards: [{ ...laundry, points: 0 }] });
    expect(screen.queryByText(/뽀송 캐시/)).not.toBeInTheDocument();
    expect(screen.queryByText(/P가 쌓여요/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /했어요 \+/ })).not.toBeInTheDocument();
  });

  it("권고에 '했어요'를 누르면 쌓인 포인트를 알리고 잔액에 더해 보여 준다", async () => {
    const fetcher = vi.fn(() => Promise.resolve(response({ action_event_id: 'a1', recommendation_id: 'r1', response: 'done', reason: null, created_at: '2026-08-03T00:00:00Z', duplicate: false, points_awarded: 30 }, 201)));
    vi.stubGlobal('fetch', fetcher);
    renderHome({ points: summary });
    fireEvent.click(screen.getAllByRole('button', { name: ko.responses.done })[0]);
    expect(await screen.findByText('30P가 쌓였어요.')).toBeInTheDocument();
    expect(screen.getByText('뽀송 캐시 150P · 오늘 60/100P')).toBeInTheDocument();
    expect(screen.queryByText(/누르면 30P/)).not.toBeInTheDocument();
  });

  it("생활 카드의 '했어요'는 서버에 보내고 홈을 다시 읽는다", async () => {
    const fetcher = vi.fn((...[path]: [path: string, init?: RequestInit]) => Promise.resolve(response({ code: 'LAUNDRY_OK', points_awarded: 20, already_done: false, balance: 140, path })));
    vi.stubGlobal('fetch', fetcher);
    const { refresh } = renderHome({ points: summary, living_cards: [laundry] });
    fireEvent.click(screen.getByRole('button', { name: '했어요 +20P' }));
    expect(await screen.findByText('20P가 쌓였어요.')).toBeInTheDocument();
    expect(fetcher.mock.calls[0][0]).toBe('/api/v1/living-cards/LAUNDRY_OK/done');
    expect(fetcher.mock.calls[0][1]?.method).toBe('POST');
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('오늘 이미 한 카드는 다시 누를 수 없고, 상한에 걸리면 그렇게 알린다', async () => {
    renderHome({ points: summary, living_cards: [{ ...laundry, done_today: true }] });
    expect(screen.getByRole('button', { name: ko.points.livingDoneToday })).toBeDisabled();
    cleanup();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(response({ code: 'LAUNDRY_OK', points_awarded: 0, already_done: false, balance: 120 }))));
    renderHome({ points: summary, living_cards: [laundry] });
    fireEvent.click(screen.getByRole('button', { name: '했어요 +20P' }));
    expect(await screen.findByText(ko.points.capReached)).toBeInTheDocument();
  });

  it('기록 탭 카드는 금액이 아니고 아직 쓸 곳이 없다는 것을 밝힌다', () => {
    render(<PointsCard points={{ enabled: true, points_version: 'v', balance: 1250, today_earned: 50, daily_cap: 100, redeemable: false, recent: [] }}/>);
    expect(screen.getByText('1,250P')).toBeInTheDocument();
    expect(screen.getByText('오늘 50P 쌓였어요 (하루 100P까지)')).toBeInTheDocument();
    expect(screen.getByText(ko.points.notes.selfReport)).toBeInTheDocument();
    expect(screen.getByText(ko.points.notes.notRedeemable)).toBeInTheDocument();
    expect(screen.queryByText(/원/)).not.toBeInTheDocument();
  });
});

// [D-035] 우리 집 위치
describe('우리 집 위치', () => {
  const base = { ...makeMockHome('ventilate_ok').household, dong_code: '4111574000', location_set: false };
  const response = (data: unknown, status = 200) => ({ ok: status < 300, status, json: async () => data }) as Response;
  function open(household: HomeResponse['household'], locate: Locate, reply: (init?: RequestInit) => Response = init => response({ ...household, location_set: init?.method === 'PUT' })) {
    const fetcher = vi.fn((...[, init]: [path: string, init?: RequestInit]) => Promise.resolve(reply(init)));
    vi.stubGlobal('fetch', fetcher);
    const onSaved = vi.fn();
    render(<LocationSheet household={household} locate={locate} onSaved={onSaved} onError={() => {}} onClose={() => {}}/>);
    return { fetcher, onSaved };
  }

  it('무엇을 저장하고 어디에 묻는지 먼저 밝힌다', () => {
    open(base, vi.fn());
    for (const line of ko.location.points) expect(screen.getByText(line)).toBeInTheDocument();
    expect(screen.getByText(ko.location.statusUnset)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ko.location.clear })).not.toBeInTheDocument();
  });

  it('누르면 지금 위치를 읽어 서버에 보내고, 화면에는 좌표를 보여 주지 않는다', async () => {
    const { fetcher, onSaved } = open(base, vi.fn(async () => ({ lat: 37.28346219, lon: 127.01678834 })));
    fireEvent.click(screen.getByRole('button', { name: ko.location.use }));
    expect(await screen.findByText(ko.location.saved)).toBeInTheDocument();
    const [path, init] = fetcher.mock.calls[0];
    expect([path, init?.method, JSON.parse(String(init?.body))]).toEqual(['/api/v1/households/current/location', 'PUT', { lat: 37.28346219, lon: 127.01678834 }]);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ location_set: true }));
    expect(screen.queryByText(/37\.28|127\.01/)).not.toBeInTheDocument();
  });

  it('위치 사용을 거절하면 서버에 보내지 않는다', async () => {
    const { fetcher } = open(base, vi.fn(async () => { throw new LocationDenied(); }));
    fireEvent.click(screen.getByRole('button', { name: ko.location.use }));
    expect(await screen.findByRole('alert')).toHaveTextContent(ko.location.denied);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('서버가 거절한 이유(동네와 맞지 않음)를 그대로 보여 준다', async () => {
    open(base, vi.fn(async () => ({ lat: 37.75, lon: 127.05 })), () => response({ error: { code: 'VALIDATION_ERROR', message: '고른 동네와 위치가 맞지 않아요. 집에서 다시 시도해 주세요.' } }, 422));
    fireEvent.click(screen.getByRole('button', { name: ko.location.use }));
    expect(await screen.findByRole('alert')).toHaveTextContent('고른 동네와 위치가 맞지 않아요');
  });

  it('동네를 모르면 설정할 수 없고, 설정한 집은 지울 수 있다', async () => {
    open({ ...base, dong_code: null, region: null }, vi.fn());
    expect(screen.getByRole('button', { name: ko.location.use })).toBeDisabled();
    expect(screen.getByText(ko.location.needDong)).toBeInTheDocument();
    cleanup();
    const { fetcher } = open({ ...base, location_set: true }, vi.fn());
    fireEvent.click(screen.getByRole('button', { name: ko.location.clear }));
    expect(await screen.findByText(ko.location.cleared)).toBeInTheDocument();
    expect(fetcher.mock.calls[0][1]?.method).toBe('DELETE');
  });

  it("'우리 집'의 위치 줄은 켜 둔 배포에서만 보인다", async () => {
    const show = (household: HomeResponse['household']) => {
      vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(response(path.endsWith('/meta') ? { ...mockMeta, demo_scenarios_enabled: false } : household))));
      render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    };
    show({ ...base, location_available: false });
    await screen.findByRole('button', { name: /전기요금 계산 기준/ });
    expect(screen.queryByRole('button', { name: /우리 집 위치/ })).not.toBeInTheDocument();
    cleanup();
    show({ ...base, location_available: true });
    expect(await screen.findByRole('button', { name: /우리 집 위치.*설정 안 함/ })).toBeInTheDocument();
  });

  it('판단 근거에 집 주변 값을 동 요약과 나란히, 같은 배지로 보여 준다', () => {
    const home = makeMockHome('ventilate_ok');
    expect(evidenceGroups(home).at(-1)!.rows.map(r => r.key)).toEqual(['indoor', 'region']);
    home.home_context = { value: 8, unit: '등급(1~10)', direction: 'unconfirmed', source: 'ggclimate', sample_count: 8, nodata_count: 1 };
    const group = evidenceGroups(home).at(-1)!;
    expect(group.rows.map(r => r.key)).toEqual(['indoor', 'home-context', 'region']);
    expect(group.rows[1]).toMatchObject({ label: '우리 집 주변 더위 강도', value: '8등급(1~10)', flag: ko.evidence.regionUnconfirmed });
    expect(group.source).toContain('약 100m 안 9곳 중 값이 있는 8곳');
  });
});
