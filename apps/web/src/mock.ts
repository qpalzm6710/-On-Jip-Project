// Development-only, in-memory UI fixtures for the demo flow. Not a rule engine or a live fallback.
// 값은 전부 mode=demo, source=demo이며 화면 확인용이다. 운영 빌드에는 포함되지 않는다(api.ts 참고).
import { ApiError } from './api';
import { DEMO_COMPARE_MOCK } from './mock-compare';
import type { PreferencesOut, PreferencesPatch, AccountOut, ConsentDocument, ConsentIn, ConsentOut, ActionCode, ActionIn, ActionOut, AdminCodeIssued, AdminCodeList, AdminRecentRecords, AdminSummary, ComfortIn, ComfortOut, DemoScenario, DemoScenarioInfo, EnvKey, EnvValueOut, HistoryItem, HomeResponse, HouseholdIn, HouseholdOut, IndoorIn, IndoorOut, LivingCardDoneOut, MetaOut, PushConfigOut, RegionOut, SunlightOut, BenefitsOut, ReportOut } from './contracts';

const stamp = () => new Date().toISOString();
const scenarioItems: DemoScenarioInfo[] = [
  { id: 'ventilate_ok', label: '1단계 창문 환기 골든타임', description: '창문을 열어 요금 없이 식히는 시연이에요.' },
  { id: 'block_heat', label: '2단계 열기 유입 차단', description: '바깥이 더워 창문을 닫는 시연이에요.' },
  { id: 'cooling_required', label: '3단계 필수 냉방', description: '환기로는 식지 않아 냉방을 권하는 시연이에요.' },
  { id: 'heat_guardrail', label: '4단계 폭염 안전 가드레일', description: '절감보다 건강을 먼저 안내하는 시연이에요.' },
  { id: 'rain_block', label: '비', description: '시연용 비 상황이에요.' },
  { id: 'dust_block', label: '비·미세먼지', description: '시연용 미세먼지 상황이에요.' },
  { id: 'cold_alert', label: '한파 주의', description: '실제 기상특보가 아니에요.' },
  { id: 'no_indoor', label: '실내 정보 없음', description: '집 안 온도를 표시하지 않는 상황이에요.' },
  { id: 'estimate_night', label: '추정으로 환기 안내', description: '집 안 온도를 입력하지 않은 집에 추정으로 환기를 안내해요.' },
  // [D-041] 생활 카드 장면. 모의 서버는 생활 카드를 만들지 않는다(실제 서버만 판단한다).
  { id: 'laundry_ok', label: '생활: 빨래 널기 좋은 날', description: '아침 장면이에요.' },
  { id: 'laundry_rain', label: '생활: 비 예보가 있는 날', description: '아침 장면이에요.' },
  { id: 'tropical_night', label: '생활: 밤새 식지 않는 밤', description: '밤 장면이에요.' },
  { id: 'night_vent_later', label: '생활: 곧 시원해지는 밤', description: '밤 장면이에요.' },
  { id: 'humid_day', label: '생활: 눅눅한 날', description: '제습을 안내하는 장면이에요.' },
  { id: 'winter_condensation', label: '생활: 겨울 결로', description: '결로를 안내하는 장면이에요.' },
];
const regions: RegionOut[] = [
  { dong_code: '4111515000', sido: '경기도', sigungu: '수원시 팔달구', eupmyeondong: '행궁동', label: '수원시 팔달구 행궁동' },
  { dong_code: '4111564000', sido: '경기도', sigungu: '수원시 팔달구', eupmyeondong: '지동', label: '수원시 팔달구 지동' },
];
export const mockMeta: MetaOut = { mode: 'demo', rule_version: 'mock-ui-v0', region_context_status: '자료 미확보', demo_scenarios_enabled: true };

const units: Record<EnvKey, string> = { temp_c: '℃', humidity_pct: '%', wind_ms: 'm/s', pm10: '㎍/㎥', pm25: '㎍/㎥', pty: '코드', pm10_grade: '등급', pm25_grade: '등급' };
type Values = Partial<Record<EnvKey, number | null>>;
function env(values: Values, at: string) {
  return Object.fromEntries((Object.keys(units) as EnvKey[]).map(key => {
    const value = values[key] ?? null;
    return [key, { key, value, unit: units[key], source: 'demo', observed_at: value === null ? null : at, fetched_at: at, quality: value === null ? 'missing' : 'valid', mode: 'demo' } satisfies EnvValueOut];
  }));
}
const fixtures: Record<DemoScenario, { values: Values; indoor: number | null; action: ActionCode; reasons: string[]; withheld: ActionCode[] }> = {
  ventilate_ok: { values: { temp_c: 18, humidity_pct: 62, pty: 0, wind_ms: 2.1, pm10_grade: 2, pm25_grade: 2 }, indoor: 21, action: 'VENTILATE', reasons: ['OUTDOOR_COOLER'], withheld: [] },
  rain_block: { values: { temp_c: 17, humidity_pct: 88, pty: 1, wind_ms: 3.0, pm10_grade: 2, pm25_grade: 2 }, indoor: 21, action: 'CLOSE_WINDOW', reasons: ['PRECIPITATION'], withheld: ['VENTILATE'] },
  dust_block: { values: { temp_c: 17, humidity_pct: 55, pty: 0, wind_ms: 1.8, pm10_grade: 3, pm25_grade: 3 }, indoor: 21, action: 'CLOSE_WINDOW', reasons: ['AIR_QUALITY_BAD'], withheld: ['VENTILATE'] },
  heat_alert: { values: { temp_c: 34, humidity_pct: 60, pty: 0, wind_ms: 1.2, pm10_grade: 2, pm25_grade: 2 }, indoor: null, action: 'USE_COOLING', reasons: ['DEMO_HEAT_ALERT', 'INDOOR_STATE_UNKNOWN'], withheld: ['VENTILATE'] },
  cold_alert: { values: { temp_c: -9, humidity_pct: 40, pty: 0, wind_ms: 3.4, pm10_grade: 2, pm25_grade: 2 }, indoor: null, action: 'USE_HEATING', reasons: ['DEMO_COLD_ALERT', 'INDOOR_STATE_UNKNOWN'], withheld: ['VENTILATE'] },
  no_indoor: { values: { temp_c: 18, humidity_pct: 60, pty: 0, wind_ms: 1.5 }, indoor: null, action: 'CHECK_COMFORT', reasons: ['REQUIRED_DATA_MISSING', 'INDOOR_STATE_UNKNOWN'], withheld: ['VENTILATE'] },
  // D-027: 4단계 시연. 실제 서버는 플래그 없이 엔진이 판단한다.
  block_heat: { values: { temp_c: 31, humidity_pct: 55, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: 27, action: 'BLOCK_HEAT', reasons: ['HEAT_INGRESS'], withheld: ['VENTILATE'] },
  cooling_required: { values: { temp_c: 31, humidity_pct: 55, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: 28.5, action: 'USE_COOLING', reasons: ['COOLING_REQUIRED'], withheld: [] },
  heat_guardrail: { values: { temp_c: 33, humidity_pct: 55, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: 30.5, action: 'USE_COOLING', reasons: ['HEAT_RISK_GUARDRAIL'], withheld: ['VENTILATE'] },
  // D-041: 생활 카드 장면. 4단계로는 할 일이 없는 날들이다(실제 서버 값과 같은 입력).
  laundry_ok: { values: { temp_c: 23, humidity_pct: 55, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: 25, action: 'KEEP_SETTING', reasons: ['NO_CONDITION_MATCHED'], withheld: [] },
  laundry_rain: { values: { temp_c: 23, humidity_pct: 60, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: 25, action: 'KEEP_SETTING', reasons: ['NO_CONDITION_MATCHED'], withheld: [] },
  tropical_night: { values: { temp_c: 27.5, humidity_pct: 75, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: 27, action: 'KEEP_SETTING', reasons: ['NO_CONDITION_MATCHED'], withheld: [] },
  night_vent_later: { values: { temp_c: 27, humidity_pct: 60, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: 27, action: 'KEEP_SETTING', reasons: ['NO_CONDITION_MATCHED'], withheld: [] },
  humid_day: { values: { temp_c: 25, humidity_pct: 92, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: 26.5, action: 'KEEP_SETTING', reasons: ['NO_CONDITION_MATCHED'], withheld: [] },
  winter_condensation: { values: { temp_c: -5, humidity_pct: 50, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: 20, action: 'KEEP_SETTING', reasons: ['NO_CONDITION_MATCHED'], withheld: [] },
  // D-055: 집 안 온도 입력 없이 추정 실내온도로 환기를 권하는 장면(실제 서버 값과 같은 입력).
  estimate_night: { values: { temp_c: 26, humidity_pct: 65, pty: 0, wind_ms: 1.0, pm10_grade: 1, pm25_grade: 1 }, indoor: null, action: 'VENTILATE', reasons: ['OUTDOOR_COOLER', 'INDOOR_ESTIMATED'], withheld: [] },
};

// [D-037] 화면 확인용 제도 안내. 실제 내용은 서버 config/benefits_v1.yaml 에 있다.
const mockBenefits: BenefitsOut = {
  benefits_version: 'mock', checked_at: '2026-11-11', lead: '시온은 지원 대상인지 판단하지 않아요. 해당되는지는 적힌 곳에 물어봐 주세요.', hidden_for_unanswered: true,
  items: [{ code: 'GG_CLIMATE_INSURANCE', title: '경기 기후보험', summary: '경기도민은 따로 신청하지 않아도 자동으로 가입돼 있어요.', details: ['보험금은 직접 청구해야 해요.'], contact: '경기 기후보험 콜센터 02-2078-4548', links: [{ label: '경기도 기후보험 안내', url: 'https://www.gg.go.kr/gg_insure' }], show_until: '2027-04-10', safety_notice: '더위나 추위로 진료를 받았다면 경기 기후보험으로 진단비를 청구할 수 있어요.' }],
};

export function makeMockHome(scenario: DemoScenario = 'no_indoor'): HomeResponse {
  const at = stamp();
  const f = fixtures[scenario];
  const household: HouseholdOut = { id: 'mock-household', mode: 'demo', dong_code: null, region: null, has_cooling: 'unknown', heating_type: 'unknown', housing_type: 'unknown', created_at: at, updated_at: at, pays_electricity_separately: null, floor: null, window_direction: null, building_id: null };
  const indoor: IndoorOut | null = f.indoor === null ? null : { observation_id: null, temperature_c: f.indoor, source: 'demo', observed_at: at, entered_at: at, quality: 'valid' };
  return {
    mode: 'demo', household, status_sentence: '', data_status: 'ok',
    recommendation: { recommendation_id: 'mock-recommendation-1', mode: 'demo', action_code: f.action, outcome: f.action === 'CHECK_COMFORT' ? 'hold' : 'advice', secondary_action: null, title: '', message: '시연용 안내입니다.', reason_codes: f.reasons, alternatives: [], withheld: f.withheld, data_status: 'ok', rule_version: 'mock-ui-v0', snapshot_id: 'mock-snapshot-1', created_at: at, valid_until: new Date(Date.now() + 3600000).toISOString(), control_allowed: false },
    outdoor: { values: env(f.values, at), station: null, grid: null, errors: [] },
    indoor, region_context: { status: '자료 미확보', display_text: '지역 열환경 자료 준비 중' },
    notices: [{ code: 'DEMO_DATA', message: '시연 데이터입니다' }, { code: 'HEAT_RULES_V1', message: '하절기 폭염 대응 4단계 기준으로 안내해요. 시범 운영 중이에요.' }],
    rule_version: 'mock-ui-v0', my_responses: { action: null, action_reason: null, comfort: null }, demo_scenario: scenario, generated_at: at,
    // [D-037] 안전 안내 시연에서만 경기 기후보험 청구 안내가 붙는다.
    safety_benefit: f.reasons.includes('HEAT_RISK_GUARDRAIL') ? mockBenefits.items[0] : null,
  };
}

let home = makeMockHome('ventilate_ok'); let householdExists = import.meta.env.VITE_MOCK_HOUSEHOLD === '1'; let admin = false; let sequence = 1;
const events: HistoryItem[] = [];
// 모의 참여 코드: HJK247 = 등록된 가구, NEW234 = 등록 전. 다섯 번 틀리면 잠금
const MOCK_CODES = { registered: 'HJK247', fresh: 'NEW234' };
// 화면 확인용 계정·동의(실제 서버가 아님). 새로고침하면 사라진다. 로그인은 방금 만든 계정이나 아무 아이디·비밀번호로 된다.
let mockAccount: AccountOut | null = null;
// 화면 확인용 알림 설정(실제 서버가 아님). 새로고침하면 처음 값으로 돌아온다.
let mockPrefs: PreferencesOut = { notify: { safety: true, recommendation: true, living: false }, quiet: { enabled: true, start: '22:00', end: '07:00', is_default: true }, vent_start: { value_c: 26, recommended_c: 26, is_default: true, min_c: 24, max_c: 28, step_c: 1, suggestion: null } };
const mockConsentDocument: ConsentDocument = {
  version: 'mock-draft', status: 'draft', purposes: ['바깥 날씨와 우리 집 정보로 냉방·환기 안내를 만들어요.'],
  required_items: [{ name: '아이디·이메일', note: '계정을 구분하고 비밀번호를 다시 정할 때만 써요.' }, { name: '동네, 냉방기 유무, 주택 유형' }],
  optional_items: [{ name: '건축 연도, 층수', note: '입력하면 안내가 더 정확해져요.' }], not_collected: ['정확한 위치'],
  retention: '탈퇴하면 지워요. (화면 확인용 문구)', refusal: '동의하지 않으면 서비스를 쓸 수 없어요.',
  optional_effects: [{ item: '집 안 온도·습도', still: '바깥 날씨로 정하는 안내', lose: '냉방이 필요한 때와 위험한 때의 안내' }],
  age_requirement: '만 14세 이상만 가입할 수 있습니다.',
};
let wrongCodes = 0; let codeIssued = 0;
const stored = new Map<string, ActionOut | ComfortOut>();
function applyScenario(scenario: DemoScenario) {
  const next = makeMockHome(scenario);
  home = { ...next, household: home.household, indoor: fixtures[scenario].indoor === null ? null : next.indoor };
}
function recommendation() {
  sequence++;
  home.recommendation = { ...home.recommendation, recommendation_id: `mock-recommendation-${sequence}`, snapshot_id: `mock-snapshot-${sequence}`, created_at: stamp(), valid_until: new Date(Date.now() + 3600000).toISOString() };
  home.my_responses = { action: null, action_reason: null, comfort: null };
  events.unshift({ type: 'recommendation', id: home.recommendation.recommendation_id, recommendation_id: home.recommendation.recommendation_id, occurred_at: stamp(), title: home.recommendation.title, action_code: home.recommendation.action_code });
}
const scenarios = () => ({ current: home.demo_scenario ?? null, items: scenarioItems });
// [D-030] dong_code가 없는 PATCH(요금 입력만 고칠 때)는 동네를 건드리지 않는다.
const setHousehold = (body: HouseholdIn) => { const region = 'dong_code' in body ? regions.find(r => r.dong_code === body.dong_code) ?? null : home.household.region; home.household = { ...home.household, ...body, dong_code: region?.dong_code ?? null, region, updated_at: stamp() } as HouseholdOut; };

export async function mockRequest(path: string, method: string, body?: unknown): Promise<unknown> {
  // This additional guard also prevents accidental direct use in a production context.
  if (!import.meta.env.DEV) throw new Error('개발 모의 자료는 운영에서 사용할 수 없습니다.');
  await new Promise(resolve => setTimeout(resolve, 250));
  const url = new URL(path, 'http://mock.invalid'); const route = url.pathname;
  if (route.endsWith('/meta')) return structuredClone(mockMeta);
  if (route.endsWith('/demo/compare')) {
    const hour = url.searchParams.get('hour') ?? '17';
    const found = DEMO_COMPARE_MOCK[hour];
    if (!found) throw new ApiError(422, 'VALIDATION_ERROR', '지원하지 않는 비교 시각입니다.');
    return found;
  }
  if (route.endsWith('/preferences') && method === 'GET') return structuredClone(mockPrefs);
  if (route.endsWith('/preferences') && method === 'PATCH') {
    const b = body as PreferencesPatch;
    mockPrefs = { ...mockPrefs, notify: { ...mockPrefs.notify, recommendation: b.notify_recommendation ?? mockPrefs.notify.recommendation, living: b.notify_living ?? mockPrefs.notify.living },
      quiet: { ...mockPrefs.quiet, enabled: b.quiet_enabled ?? mockPrefs.quiet.enabled, start: b.quiet_start ?? mockPrefs.quiet.start, end: b.quiet_end ?? mockPrefs.quiet.end, is_default: false },
      vent_start: mockPrefs.vent_start ? { ...mockPrefs.vent_start, value_c: b.vent_start_c ?? mockPrefs.vent_start.recommended_c, is_default: b.vent_start_c == null } : null };
    return structuredClone(mockPrefs);
  }
  if (route.includes('/preferences/vent-suggestion/dismiss')) return undefined;
  // 화면 확인용 건물 찾기(실제 건물 자료가 아니다)
  if (route.endsWith('/buildings/dongs')) return { dongs: ['행궁동', '정자동'] };
  if (route.endsWith('/buildings/search')) return { items: [{ building_id: 'mock-building-1', dong: url.searchParams.get('dong') ?? '행궁동', name: `${url.searchParams.get('q') ?? ''} 아파트(예시)`, floors: 15, height_m: 45, approval_year: 2008 }] };
  if (route.endsWith('/consent-document')) return structuredClone(mockConsentDocument);
  if (route.endsWith('/accounts') && method === 'POST') { const b = body as { login_id: string }; householdExists = false; mockAccount = { login_id: b.login_id, has_household: false, email_masked: null, consents: [] }; return structuredClone(mockAccount); }
  if (route.endsWith('/login') && method === 'POST') { mockAccount = mockAccount ?? { login_id: (body as { login_id: string }).login_id, has_household: householdExists, email_masked: null, consents: [] }; return structuredClone(mockAccount); }
  if (route.endsWith('/account') && method === 'GET') { if (!mockAccount) throw new ApiError(401, 'AUTH_REQUIRED', '로그인이 필요해요.'); return structuredClone({ ...mockAccount, has_household: householdExists }); }
  if (route.endsWith('/consents') && method === 'POST') { const b = body as ConsentIn; const c: ConsentOut = { kind: b.kind, version: b.version, agreed: b.agreed, created_at: stamp() }; mockAccount = mockAccount ?? { login_id: 'mock', has_household: householdExists, email_masked: null, consents: [] }; mockAccount.consents = [...mockAccount.consents.filter(x => x.kind !== b.kind), c]; return c; }
  if (route.endsWith('/password-reset') || route.endsWith('/password-reset/confirm')) return undefined;
  if (route.endsWith('/regions')) { const q = url.searchParams.get('q') ?? ''; return { items: regions.filter(r => r.label.includes(q)) }; }
  if (route.endsWith('/session') && !route.includes('/admin/')) {
    const code = String((body as { code: string }).code).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (wrongCodes >= 5) throw new ApiError(429, 'RATE_LIMITED', '잠시 후 다시 시도해 주세요.');
    if (code === MOCK_CODES.registered) { wrongCodes = 0; if (!householdExists) { householdExists = true; recommendation(); } return undefined; }
    if (code === MOCK_CODES.fresh) { wrongCodes = 0; householdExists = false; return undefined; }
    wrongCodes++; throw new ApiError(401, 'AUTH_REQUIRED', '코드를 찾지 못했어요. 안내문의 코드를 다시 확인해 주세요.');
  }
  if (route.endsWith('/admin/codes')) {
    if (!admin) throw new ApiError(401, 'AUTH_REQUIRED', '비밀번호를 입력해 주세요.');
    if (method === 'POST') { codeIssued++; return { code: `MCK${'ABCDEFGHJK'[codeIssued % 10]}XY`, code_id: `mock-code-${codeIssued}`, household: (body as { household?: string | null }).household ?? null, issued_at: stamp(), sessions_ended: (body as { household?: string | null }).household ? 1 : 0 } satisfies AdminCodeIssued; }
    return { mode: 'demo', items: householdExists ? [{ code_id: 'mock-code-0', household: 'H-01', dong_label: home.household.region?.eupmyeondong ?? null, status: 'active', issued_at: stamp(), last_used_at: stamp() }] : [] } satisfies AdminCodeList;
  }
  if (route.endsWith('/admin/session')) { if (!(body as { password: string }).password) throw new ApiError(401, 'AUTH_REQUIRED', '모의 비밀번호를 입력해 주세요.'); admin = true; return undefined; }
  if (route.endsWith('/admin/summary') || route.endsWith('/admin/recent-records')) {
    if (!admin) throw new ApiError(401, 'AUTH_REQUIRED', '비밀번호를 입력해 주세요.');
    const actionRows = events.filter(e => e.type === 'action'); const comfortRows = events.filter(e => e.type === 'comfort');
    const by = (r: string) => actionRows.filter(e => e.response === r).length;
    const feel = (f: string) => comfortRows.filter(e => e.feeling === f).length;
    const reasons = { window_hard: 0, no_device: 0, device_broken: 0, cost_concern: 0, heating_unavailable: 0, other: 0 };
    for (const e of actionRows) if (e.response === 'difficult' && e.reason) reasons[e.reason]++;
    const counts = { recommendation_count: events.filter(e => e.type === 'recommendation').length, action_count: actionRows.length, action_by_response: { done: by('done'), difficult: by('difficult'), later: by('later') }, difficult_count: by('difficult'), comfort_count: comfortRows.length, comfort_by_feeling: { hot: feel('hot'), ok: feel('ok'), cold: feel('cold') }, living_done_count: 0, living_done_by_card: {} };
    const start = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
    if (route.endsWith('/admin/recent-records')) {
      const last = actionRows[0];
      const only = url.searchParams.get('only_difficult') === 'true';
      const items = householdExists && (!only || last?.response === 'difficult') ? [{ household: 'H-01', dong_label: home.household.region?.eupmyeondong ?? null, action_code: home.recommendation.action_code, response: last?.response ?? null, reason: last?.reason ?? null, feeling: comfortRows[0]?.feeling ?? null, occurred_at: stamp() }] : [];
      return { mode: 'demo', period_start: start, items } satisfies AdminRecentRecords;
    }
    const n = householdExists ? 1 : 0;
    return { mode: 'demo', household_count: n, ...counts, today: { start, household_count: n, households_by_dong: n ? [{ label: home.household.region?.eupmyeondong ?? '동네 모름', count: 1 }] : [], difficult_by_reason: reasons, ...counts }, generated_at: stamp() } satisfies AdminSummary;
  }
  if (route.endsWith('/households') && method === 'POST') { householdExists = true; setHousehold(body as HouseholdIn); recommendation(); return structuredClone(home.household); }
  if (!householdExists) throw new ApiError(401, 'AUTH_REQUIRED', '참여 코드(모의 HJK247)를 넣거나 코드 없이 시연 보기로 모의 가구를 만들어 주세요.');
  if (route.endsWith('/households/current')) { if (method === 'PATCH') { setHousehold(body as HouseholdIn); recommendation(); } return structuredClone(home.household); }
  if (route.endsWith('/home')) { const h = structuredClone(home); h.outdoor.forecast = mockForecast(h.generated_at); return h; }
  // 모의 리포트: 시연용 예시 값이며 실제 기록이 아니다.
  if (route.endsWith('/report')) return { report_version: 'mock', period_days: 7, ventilation_done_count: 3, saved_cooling_minutes: 150, saved_kwh: 0.9, saved_won: 270, tariff_basis: 'assumed', protected_minutes: 120, protective_done_count: 2, comfort_total: 4, comfort_ok_count: 3, comfort_ok_rate: 0.75, hot_to_ok_count: 2 } satisfies ReportOut;
  if (route.endsWith('/benefits')) return structuredClone(mockBenefits);
  // [D-038] 모의 서버에는 건물 자료가 없다.
  if (route.endsWith('/sunlight')) return { status: 'not_available' } satisfies SunlightOut;
  if (route.endsWith('/buildings/lookup')) throw new ApiError(404, 'NOT_FOUND', '건물 자료가 없는 지역이에요.');
  if (route.includes('/living-cards/') && method === 'POST') { const code = route.split('/').at(-2)!; return { code, already_done: false } as LivingCardDoneOut; }
  // [D-031] 모의 서버는 알림을 보내지 않는다. 화면 확인용으로 '준비 중' 상태만 돌려준다.
  if (route.endsWith('/push/config')) return { enabled: false, public_key: null, subscription_count: 0, daily_cap: 2, quiet_start: '22:30', quiet_end: '07:00' } satisfies PushConfigOut;
  if (route.endsWith('/demo/scenarios')) return scenarios();
  if (route.endsWith('/demo/scenario') && method === 'PUT') { applyScenario((body as { scenario: DemoScenario }).scenario); recommendation(); return scenarios(); }
  if (route.endsWith('/indoor-observations') && method === 'POST') { home.indoor = { observation_id: `mock-indoor-${events.length}`, temperature_c: (body as IndoorIn).temperature_c, humidity_pct: (body as IndoorIn).humidity_pct ?? null, stickiness: (body as IndoorIn).stickiness ?? null, source: (body as IndoorIn).method === 'display' ? 'display' : 'manual', observed_at: stamp(), entered_at: stamp(), quality: 'valid' }; events.unshift({ type: 'indoor', id: home.indoor.observation_id!, occurred_at: stamp(), temperature_c: home.indoor.temperature_c }); recommendation(); return structuredClone(home.indoor); }
  if (route.endsWith('/actions') && method === 'POST') {
    const input = body as ActionIn; const existing = stored.get(input.idempotency_key); if (existing) return { ...existing, duplicate: true };
    const result: ActionOut = { action_event_id: `mock-action-${events.length}`, recommendation_id: home.recommendation.recommendation_id, response: input.response, reason: input.reason ?? null, created_at: stamp(), duplicate: false }; stored.set(input.idempotency_key, result); home.my_responses.action = result.response; home.my_responses.action_reason = result.reason;
    events.unshift({ type: 'action', id: result.action_event_id, occurred_at: result.created_at, recommendation_id: result.recommendation_id, response: result.response, reason: result.reason }); return result;
  }
  if (route.endsWith('/comfort-feedback') && method === 'POST') {
    const input = body as ComfortIn; const existing = stored.get(input.idempotency_key); if (existing) return { ...existing, duplicate: true };
    const result: ComfortOut = { comfort_feedback_id: `mock-comfort-${events.length}`, recommendation_id: input.recommendation_id ?? null, feeling: input.feeling, created_at: stamp(), duplicate: false }; stored.set(input.idempotency_key, result); home.my_responses.comfort = result.feeling;
    events.unshift({ type: 'comfort', id: result.comfort_feedback_id, occurred_at: result.created_at, recommendation_id: result.recommendation_id, feeling: result.feeling }); return result;
  }
  if (route.endsWith('/history')) return structuredClone({ mode: 'demo', items: events, next_cursor: null });
  throw new ApiError(404, 'NOT_FOUND', '모의 기능이 없는 경로입니다.');
}

// 개발용 모의 예보(6시간). 시연 화면에서 시간대 카드가 보이게 하는 값이며 실제 예보가 아니다.
function mockForecast(at: string) {
  const start = new Date(at); start.setMinutes(0, 0, 0);
  const temps = [29, 31, 32, 33, 32, 30];
  return { source: 'demo', issued_at: at, fetched_at: at, quality: 'valid' as const, mode: 'demo' as const,
    hours: temps.map((temp_c, i) => ({ valid_at: new Date(start.getTime() + (i + 1) * 3600000).toISOString(), temp_c, humidity_pct: 60, pty: 0, wind_ms: 1.5 })) };
}
