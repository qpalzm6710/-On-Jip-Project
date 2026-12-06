// QA 2026-10-26 회귀 시험(docs/qa/2026-10-26-aside-final.md의 ID별)
import { clearLocal, writeLocal } from './onjip/store';
import { oc } from './onjip/connect-copy';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { MoreMenu } from './components/AppHeader';
import { SunlightResult, SunlightSheet } from './components/SunlightSheet';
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
  it('더워요라고 답하지 않았는데 집 안 온도 때문에 냉방을 함께 권할 때는 "덥다고 하셨어요"라고 하지 않는다', () => {
    const h = makeMockHome('rain_block'); h.recommendation = { ...h.recommendation, secondary_action: 'USE_COOLING', reason_codes: ['PRECIPITATION', 'COOLING_REQUIRED'] };
    renderHome(h);
    expect(screen.getByText(ko.comfortAdvice.withCloseCoolingHot)).toBeInTheDocument();
    expect(screen.queryByText(ko.comfortAdvice.withCloseCooling)).toBeNull();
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
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ temperature_c: 23, method: 'thermometer' });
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
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ temperature_c: 21, method: 'thermometer', humidity_pct: 55 });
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
    // 로그인돼 있고 동의·알림 선택·가구 등록을 마친 계정(D-050). 서버 기록으로 판단한다.
    const consent = (kind: string) => ({ kind, version: 'draft-2', agreed: true, created_at: '2026-11-20T00:00:00Z' });
    const account = { login_id: 'hyunji_01', has_household: true, email_masked: null, consents: [consent('privacy'), consent('notify')] };
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : path.endsWith('/home') ? response(home) : path.endsWith('/account') ? response(account)
      : path.endsWith('/consent-document') ? response({ version: 'draft-2', status: 'draft', purposes: ['x'], required_items: [{ name: 'x' }], retention: 'x', refusal: 'x' })
      : path.endsWith('/demo/scenarios') ? response({ current: 'ventilate_ok', items: [] }) : response(home.household))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect((await screen.findAllByText('창문을 열어 환기해 보세요')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: ko.login.title })).not.toBeInTheDocument();
  });
  it('튜토리얼을 막 마쳤으면 알림을 골랐어도 알림·환기 시작 온도 설정 화면을 거치고, 마치면 홈으로 간다', async () => {
    const home = makeMockHome('ventilate_ok');
    const consent = (kind: string) => ({ kind, version: 'draft-2', agreed: true, created_at: '2026-11-20T00:00:00Z' });
    const account = { login_id: 'hyunji_01', has_household: true, email_masked: null, consents: [consent('privacy'), consent('notify')] };
    const prefs = { notify: { recommendation: true, quiet_hours: true }, quiet: { enabled: true, start: '22:30', end: '07:00', default_start: '22:30', default_end: '07:00', is_default: true }, vent_start: { value_c: 26, recommended_c: 26, min_c: 25, max_c: 27, step_c: 0.5, suggestion: null } };
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : path.endsWith('/home') ? response(home) : path.endsWith('/account') ? response(account) : path.endsWith('/preferences') ? response(prefs)
      : path.endsWith('/consent-document') ? response({ version: 'draft-2', status: 'draft', purposes: ['x'], required_items: [{ name: 'x' }], retention: 'x', refusal: 'x' })
      : path.endsWith('/demo/scenarios') ? response({ current: 'ventilate_ok', items: [] }) : response(home.household))));
    writeLocal({ notify: 'yes', notifyAt: '2026-11-20T00:00:00Z', consentVersion: 'draft-2', consentAt: '2026-11-20T00:00:00Z', useMode: 'comfort', prefsPending: true });
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    const done = await screen.findByRole('button', { name: oc.prefs.firstDone }); // 알림·환기 시작 온도 설정 화면
    fireEvent.click(done);
    expect((await screen.findAllByText('창문을 열어 환기해 보세요')).length).toBeGreaterThan(0);
  });
  it('세션이 없으면 시작 화면, demo는 시연임을 밝힌다', async () => {
    clearLocal(); // 처음 쓰는 기기: 저장된 동의가 없어야 소개부터 보인다
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : response({ error: { code: 'AUTH_REQUIRED', message: 'x' } }, 401))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByText('우리 집의 쾌적한 순간을 찾다.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: ko.login.demo })).not.toBeInTheDocument(); // 코드 없이 시연 보기 링크도 없다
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
    fireEvent.click(screen.getByRole('button', { name: '다음' })); // 지역 → 주거 형태
    fireEvent.click(await screen.findByLabelText(/^잘 모르겠어요/));
    fireEvent.click(screen.getByRole('button', { name: '다음' })); // 주거 형태 → 준공연도(선택)
    for (let n = 0; n < 3; n++) fireEvent.click(await screen.findByRole('button', { name: '건너뛰기' })); // 준공연도·층·창문(선택)
    fireEvent.click(await screen.findByLabelText(ko.options.has_cooling.unknown)); // 냉방기기(건너뛸 수 없다. 모르면 '잘 모르겠어요')
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByLabelText(ko.options.pays_electricity_separately.unknown)); // 전기요금을 따로 내는지
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByRole('button', { name: '저장하고 다음' })); // 요약에서 저장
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
    mode: 'demo', household_count: 9, recommendation_count: 30, action_count: 40, action_by_response: { done: 30, difficult: 6, later: 4 }, difficult_count: 6, comfort_count: 3, comfort_by_feeling: { hot: 1, ok: 1, cold: 1 }, living_done_count: 7, living_done_by_card: { LAUNDRY_OK: 5, DEHUMIDIFY: 2 },
    today: { start: '2026-10-25T15:00:00Z', household_count: 2, households_by_dong: [{ label: '행궁동', count: 1 }, { label: '지동', count: 1 }], recommendation_count: 2, action_count: 1, action_by_response: { ...zero, difficult: 1 }, difficult_count: 1, difficult_by_reason: { window_hard: 0, no_device: 0, device_broken: 0, cost_concern: 1, heating_unavailable: 0, other: 0 }, comfort_count: 1, comfort_by_feeling: { hot: 0, ok: 0, cold: 1 }, living_done_count: 2, living_done_by_card: { LAUNDRY_OK: 1, DEHUMIDIFY: 1 } },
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
    // [D-043] 생활 카드 '했어요'는 카드별로 센다
    expect(screen.getByText('생활 카드 했어요')).toBeInTheDocument();
    expect(screen.getByText('빨래 널기 1, 제습 1')).toBeInTheDocument();
    expect(screen.getByText('누적 7건')).toBeInTheDocument();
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

// [D-035] 생활 카드 '했어요'는 실천 기록일 뿐 포인트가 없다
describe("생활 카드 '했어요' 기록", () => {
  const laundry = { code: 'LAUNDRY_OK' as const, kind: 'laundry' as const, title: '오늘은 빨래 널기 좋은 날이에요', message: '지금 널어 두면 잘 말라요.', basis: [], respondable: true, done_today: false };
  function renderHome(patch: Partial<HomeResponse>, refresh = vi.fn(async () => {})) {
    const home = { ...makeMockHome('ventilate_ok'), ...patch };
    render(<MemoryRouter><HomeView home={home} meta={{ ...mockMeta, demo_scenarios_enabled: false }} refresh={refresh} onError={() => {}}/></MemoryRouter>);
    return { home, refresh };
  }
  const livingSection = () => screen.getByRole('heading', { name: ko.living.title }).closest('section')!;
  const response = (data: unknown, status = 200) => ({ ok: status < 300, status, json: async () => data }) as Response;

  it('포인트·캐시 문구를 어디에도 그리지 않는다', () => {
    renderHome({ living_cards: [laundry] });
    expect(screen.queryByText(/뽀송 캐시|P가 쌓/)).not.toBeInTheDocument();
  });

  it("알림성 카드(respondable=false)에는 '했어요' 버튼이 없다", () => {
    renderHome({ living_cards: [{ ...laundry, code: 'NIGHT_TROPICAL', kind: 'night', respondable: false }] });
    expect(within(livingSection()).queryByRole('button', { name: ko.living.done })).not.toBeInTheDocument();
  });

  it("생활 카드의 '했어요'는 서버에 보내고 홈을 다시 읽는다", async () => {
    const fetcher = vi.fn(() => Promise.resolve(response({ code: 'LAUNDRY_OK', already_done: false })));
    vi.stubGlobal('fetch', fetcher);
    const { refresh } = renderHome({ living_cards: [laundry] });
    fireEvent.click(within(livingSection()).getByRole('button', { name: ko.living.done }));
    expect(await screen.findByText(ko.living.doneSaved)).toBeInTheDocument();
    expect((fetcher.mock.calls[0] as unknown[])[0]).toBe('/api/v1/living-cards/LAUNDRY_OK/done');
    expect(((fetcher.mock.calls[0] as unknown[])[1] as RequestInit).method).toBe('POST');
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('오늘 이미 한 카드는 다시 누를 수 없고, 서버가 이미 기록됐다고 하면 그렇게 알린다', async () => {
    renderHome({ living_cards: [{ ...laundry, done_today: true }] });
    expect(within(livingSection()).getByRole('button', { name: ko.living.doneToday })).toBeDisabled();
    cleanup();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(response({ code: 'LAUNDRY_OK', already_done: true }))));
    renderHome({ living_cards: [laundry] });
    fireEvent.click(within(livingSection()).getByRole('button', { name: ko.living.done }));
    expect(await within(livingSection()).findByRole('status')).toHaveTextContent(ko.living.doneToday);
  });
});

// [D-036] 집 안 온도 입력: 온습도계 / 룸콘·에어컨 표시 + 끈적함
describe('집 안 온도 입력 방식', () => {
  const response = (data: unknown, status = 200) => ({ ok: status < 300, status, json: async () => data }) as Response;
  function openSheet() {
    const home = makeMockHome('no_indoor');
    render(<MemoryRouter><HomeView home={home} meta={{ ...mockMeta, demo_scenarios_enabled: false }} refresh={async () => {}} onError={() => {}}/></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: ko.home.indoorAdd }));
    return screen.getByRole('dialog');
  }
  const sentBody = (fetcher: ReturnType<typeof vi.fn>) => JSON.parse(String(((fetcher.mock.calls[0] as unknown[])[1] as RequestInit).body));

  it('온습도계는 습도와 끈적함을 함께 보낸다', async () => {
    const fetcher = vi.fn(() => Promise.resolve(response({}, 201)));
    vi.stubGlobal('fetch', fetcher);
    const dialog = openSheet();
    fireEvent.change(within(dialog).getByLabelText(ko.home.indoorLabel), { target: { value: '27.5' } });
    fireEvent.change(within(dialog).getByLabelText(ko.home.indoorHumidityLabel), { target: { value: '68' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: ko.home.indoorSticky.sticky }));
    fireEvent.click(within(dialog).getByRole('button', { name: ko.home.indoorSave }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(sentBody(fetcher)).toEqual({ temperature_c: 27.5, method: 'thermometer', humidity_pct: 68, stickiness: 'sticky' });
  });

  it('룸콘·에어컨 표시는 습도 칸이 없고 습도를 보내지 않는다', async () => {
    const fetcher = vi.fn(() => Promise.resolve(response({}, 201)));
    vi.stubGlobal('fetch', fetcher);
    const dialog = openSheet();
    fireEvent.click(within(dialog).getByRole('radio', { name: ko.home.indoorMethods.display }));
    expect(within(dialog).queryByLabelText(ko.home.indoorHumidityLabel)).not.toBeInTheDocument();
    expect(within(dialog).getByText(ko.home.indoorDisplayHint)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(ko.home.indoorLabel), { target: { value: '26' } });
    fireEvent.click(within(dialog).getByRole('button', { name: ko.home.indoorSave }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(sentBody(fetcher)).toEqual({ temperature_c: 26, method: 'display' });
  });

  it('표시값으로 입력한 집 안 온도는 출처를 밝히고, 습도 보류 사유가 있으면 한 줄로 알린다', () => {
    const home = makeMockHome('ventilate_ok');
    home.indoor = { ...home.indoor!, source: 'display', entered_at: home.generated_at };
    home.recommendation = { ...home.recommendation, action_code: 'KEEP_SETTING', reason_codes: ['NO_CONDITION_MATCHED', 'INDOOR_HUMIDITY_UNKNOWN'] };
    expect(indoorLine(home)).toContain('룸콘·에어컨 표시');
    renderHome(home);
    expect(screen.getByText(ko.home.humidityHold)).toBeInTheDocument();
  });
});

// [D-037] 안전 안내 중 제도 안내, 제도 안내 화면
describe('제도 안내', () => {
  it('4단계 안전 안내에는 경기 기후보험 청구 안내가 붙는다', () => {
    const home = makeMockHome('heat_guardrail');
    renderHome(home);
    const section = screen.getByRole('heading', { name: ko.safetyBenefit.label }).closest('section')!;
    expect(within(section).getByText(home.safety_benefit!.safety_notice!)).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: '경기도 기후보험 안내' })).toHaveAttribute('target', '_blank');
  });

  it('안전 안내가 아니면 붙지 않는다', () => {
    renderHome(makeMockHome('ventilate_ok'));
    expect(screen.queryByRole('heading', { name: ko.safetyBenefit.label })).not.toBeInTheDocument();
  });

  it('제도 안내 화면은 항목과 확인일, 전기요금 질문 안내를 보여 준다', async () => {
    const data = { benefits_version: 'v', checked_at: '2026-11-11', lead: '시온은 지원 대상인지 판단하지 않아요.', hidden_for_unanswered: true,
      items: [{ code: 'ENERGY_VOUCHER', title: '에너지바우처', summary: '냉·난방비에 쓸 수 있는 이용권이에요.', details: ['신청은 12월 31일까지예요.'], contact: '사는 곳 행정복지센터', links: [{ label: '안내', url: 'https://example.invalid/a' }], show_until: '2026-12-31' }] };
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(response(path.endsWith('/meta') ? live : data))));
    render(<MemoryRouter initialEntries={['/benefits']}><App/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: '에너지바우처' })).toBeInTheDocument();
    expect(screen.getByText('신청은 12월 31일까지예요.')).toBeInTheDocument();
    expect(screen.getByText(ko.benefits.contact('사는 곳 행정복지센터'))).toBeInTheDocument();
    expect(screen.getByText(ko.benefits.checked('2026-11-11'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: ko.benefits.hiddenAction })).toHaveAttribute('href', '/setup?edit=1&k=electricity');
    expect(screen.getByRole('link', { name: '우리 집' })).toHaveAttribute('aria-current', 'page'); // 제도 안내는 '우리 집' 안에 있다
  });
});

// [D-038] 우리 집 창 일조
describe('우리 집 창 일조', () => {
  it('계산 결과를 시간·구간·판단 못 한 시간과 함께 보여 준다', () => {
    render(<SunlightResult days={[
      { key: 'winter_solstice', label: '동지', day: '2026-12-21', facing_min: 540, sunny_min: 280, uncertain_min: 20, estimated: true,
        intervals: [{ start: '2026-12-20T23:00:00Z', end: '2026-12-21T03:40:00Z' }], open_ratio_pct: 54 },
      { key: 'summer_solstice', label: '하지', day: '2027-06-21', facing_min: 330, sunny_min: 0, uncertain_min: 0, estimated: false, intervals: [], open_ratio_pct: 0 },
    ]} azimuth={199.6}/>);
    // [D-047] 가림 없는 창 대비 비율(해가 드는 날만)과 실제 벽 방향
    expect(screen.getByText(ko.sunlight.openRatio(54))).toBeInTheDocument();
    expect(screen.queryByText(ko.sunlight.openRatio(0))).not.toBeInTheDocument();
    expect(screen.getByText(ko.sunlight.azimuthCorrected(200))).toBeInTheDocument();
    expect(screen.getByText(ko.sunlight.sunny('4시간 40분'))).toBeInTheDocument();
    expect(screen.getByText('08:00~12:40')).toBeInTheDocument();
    expect(screen.getByText(ko.sunlight.facing('9시간'))).toBeInTheDocument();
    expect(screen.getByText(ko.sunlight.uncertain(20))).toBeInTheDocument();
    expect(screen.getByText(ko.sunlight.estimated)).toBeInTheDocument();
    expect(screen.getByText(ko.sunlight.none)).toBeInTheDocument();
    expect(screen.getByText(ko.sunlight.footer)).toBeInTheDocument();
  });
  it('위치로 건물 후보를 찾아 고르고, 층·창 방향과 함께 PATCH한다', async () => {
    const household = makeMockHome('ventilate_ok').household;
    const building = { building_id: 'TM_BLDG_INFO.1', dong: '정자2동', name: null, floors: 4, height_m: 12, approval_year: 2004 };
    const fetcher = vi.fn((path: string, init?: RequestInit) => Promise.resolve(response(
      path.endsWith('/sunlight') ? { status: 'needs_input', missing: ['building', 'floor', 'window_direction'] }
      : path.endsWith('/buildings/lookup') ? { pilot_area: '수원시 장안구', items: [building] }
      : { ...household, ...JSON.parse(String(init?.body ?? '{}')) })));
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 37.29, longitude: 127.0 } } as GeolocationPosition) } });
    render(<SunlightSheet household={household} onSaved={() => {}} onError={() => {}} onClose={() => {}}/>);
    expect(await screen.findByText(ko.sunlight.needs)).toBeInTheDocument();
    expect(screen.getByText(ko.sunlight.privacy)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: ko.sunlight.findBuilding }));
    expect(await screen.findByLabelText(new RegExp(ko.sunlight.unnamed))).toBeChecked();
    fireEvent.change(screen.getByLabelText(ko.sunlight.floorLabel), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('radio', { name: ko.sunlight.directions.S }));
    fireEvent.click(screen.getByRole('button', { name: ko.sunlight.save }));
    await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true));
    const patch = fetcher.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ floor: 3, window_direction: 'S', building_id: 'TM_BLDG_INFO.1' });
    const lookup = fetcher.mock.calls.find(([p]) => p === '/api/v1/buildings/lookup')!;
    expect(lookup[1]!.method).toBe('POST');
    vi.unstubAllGlobals();
  });
});
