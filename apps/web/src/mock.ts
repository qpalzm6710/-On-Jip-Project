// Development-only, in-memory UI fixtures. Not a rule engine or a live fallback.
import { ApiError } from './api';
import type { ActionIn, ActionOut, AdminSummary, ComfortIn, ComfortOut, DemoScenario, DemoScenarioInfo, EnvKey, EnvValueOut, HistoryItem, HomeResponse, HouseholdIn, HouseholdOut, IndoorIn, MetaOut, RecommendationOut } from './contracts';
const stamp = () => new Date().toISOString();
const scenarioItems: DemoScenarioInfo[] = [
  { id: 'ventilate_ok', label: '모의 · 환기 가능', description: '화면 확인용 환기 안내입니다.' },
  { id: 'rain_block', label: '모의 · 비로 환기 보류', description: '화면 확인용 비 상황입니다.' },
  { id: 'dust_block', label: '모의 · 미세먼지로 환기 보류', description: '화면 확인용 미세먼지 상황입니다.' },
  { id: 'heat_alert', label: '모의 · 폭염 주의', description: '실제 기상특보가 아닙니다.' },
  { id: 'cold_alert', label: '모의 · 한파 주의', description: '실제 기상특보가 아닙니다.' },
  { id: 'no_indoor', label: '모의 · 실내 정보 없음', description: '실내 온도를 표시하지 않는 화면입니다.' },
];
const mockRegion = { dong_code: 'mock-region', sido: '모의 경기도', sigungu: '모의 시', eupmyeondong: '모의 동', label: '모의 경기도 모의 시 모의 동' };
export const mockMeta: MetaOut = { mode: 'demo', rule_version: 'mock-ui-v0', region_context_status: '자료 미확보', demo_scenarios_enabled: true };
export function makeMockHome(): HomeResponse {
  const at = stamp();
  const values = Object.fromEntries((['temp_c', 'humidity_pct', 'pty', 'wind_ms', 'pm10', 'pm25', 'pm10_grade', 'pm25_grade'] as EnvKey[]).map(key => [key, { key, value: null, unit: ({ temp_c: '℃', humidity_pct: '%', wind_ms: 'm/s', pm10: '㎍/㎥', pm25: '㎍/㎥', pty: '코드', pm10_grade: '등급', pm25_grade: '등급' })[key], source: '모의 자료', observed_at: null, fetched_at: at, quality: 'missing', mode: 'demo' } satisfies EnvValueOut]));
  return { mode: 'demo', household: { id: 'mock-household', mode: 'demo', dong_code: null, region: null, has_cooling: 'unknown', heating_type: 'unknown', housing_type: 'unknown', created_at: at, updated_at: at }, status_sentence: '모의 화면입니다. 지금 느낌을 알려 주세요.', data_status: 'insufficient', recommendation: { recommendation_id: 'mock-recommendation-1', mode: 'demo', action_code: 'CHECK_COMFORT', title: '지금 몸으로 느끼는 상태를 알려 주세요', message: '모의 자료이며 실내 정보가 없습니다.', reason_codes: ['INDOOR_STATE_UNKNOWN'], alternatives: [], withheld: [], data_status: 'insufficient', rule_version: 'mock-ui-v0', snapshot_id: 'mock-snapshot-1', created_at: at, valid_until: new Date(Date.now() + 3600000).toISOString(), control_allowed: false }, outdoor: { values, station: null, grid: null, errors: [] }, indoor: null, region_context: { status: '자료 미확보', display_text: '지역 열환경 자료 준비 중' }, notices: [{ code: 'DEMO_DATA', message: '모의 화면 · 시연 데이터입니다.' }, { code: 'DEV_RULES', message: '개발용 규칙' }], rule_version: 'mock-ui-v0', my_responses: { action: null, action_reason: null, comfort: null }, demo_scenario: 'no_indoor', generated_at: at };
}
const home = makeMockHome(); let householdExists = false; let admin = false; let sequence = 1;
const events: HistoryItem[] = [];
const stored = new Map<string, ActionOut | ComfortOut>();
function recommendation() { sequence++; home.recommendation = { ...home.recommendation, recommendation_id: `mock-recommendation-${sequence}`, snapshot_id: `mock-snapshot-${sequence}`, created_at: stamp(), valid_until: new Date(Date.now() + 3600000).toISOString() }; home.my_responses = { action: null, action_reason: null, comfort: null }; events.unshift({ type: 'recommendation', id: home.recommendation.recommendation_id, recommendation_id: home.recommendation.recommendation_id, occurred_at: stamp(), title: home.recommendation.title, action_code: home.recommendation.action_code }); }
const scenarios = () => ({ current: home.demo_scenario, items: scenarioItems });
export async function mockRequest(path: string, method: string, body?: unknown): Promise<unknown> {
  // This additional guard also prevents accidental direct use in a production context.
  if (!import.meta.env.DEV) throw new Error('개발 모의 자료는 운영에서 사용할 수 없습니다.');
  await new Promise(resolve => setTimeout(resolve, 250));
  const url = new URL(path, 'http://mock.invalid'); const route = url.pathname;
  if (route.endsWith('/meta')) return structuredClone(mockMeta);
  if (route.endsWith('/regions')) return { items: mockRegion.label.includes(url.searchParams.get('q') ?? '') ? [mockRegion] : [] };
  if (route.endsWith('/admin/session')) { if (!(body as { password: string }).password) throw new ApiError(401, 'AUTH_REQUIRED', '모의 비밀번호를 입력해 주세요.'); admin = true; return undefined; }
  if (route.endsWith('/admin/summary')) {
    if (!admin) throw new ApiError(401, 'AUTH_REQUIRED', '비밀번호를 입력해 주세요.');
    const actionRows = events.filter(e => e.type === 'action'); const comfortRows = events.filter(e => e.type === 'comfort');
    return { mode: 'demo', household_count: householdExists ? 1 : 0, recommendation_count: events.filter(e => e.type === 'recommendation').length, action_count: actionRows.length, action_by_response: { done: actionRows.filter(e => e.response === 'done').length, difficult: actionRows.filter(e => e.response === 'difficult').length, later: actionRows.filter(e => e.response === 'later').length }, difficult_count: actionRows.filter(e => e.response === 'difficult').length, comfort_count: comfortRows.length, comfort_by_feeling: { hot: comfortRows.filter(e => e.feeling === 'hot').length, ok: comfortRows.filter(e => e.feeling === 'ok').length, cold: comfortRows.filter(e => e.feeling === 'cold').length }, generated_at: stamp() } satisfies AdminSummary;
  }
  if (route.endsWith('/households') && method === 'POST') { householdExists = true; home.household = { ...home.household, ...(body as HouseholdIn), region: (body as HouseholdIn).dong_code ? mockRegion : null } as HouseholdOut; recommendation(); return structuredClone(home.household); }
  if (!householdExists) throw new ApiError(401, 'AUTH_REQUIRED', '처음 시작하기로 모의 가구를 만들어 주세요.');
  if (route.endsWith('/households/current')) { if (method === 'PATCH') { home.household = { ...home.household, ...(body as HouseholdIn), region: (body as HouseholdIn).dong_code ? mockRegion : null, updated_at: stamp() } as HouseholdOut; recommendation(); } return structuredClone(home.household); }
  if (route.endsWith('/home')) return structuredClone(home);
  if (route.endsWith('/demo/scenarios')) return scenarios();
  if (route.endsWith('/demo/scenario') && method === 'PUT') {
    const scenario = (body as { scenario: DemoScenario }).scenario;
    home.demo_scenario = scenario;
    const content: Record<DemoScenario, [RecommendationOut['action_code'], string]> = { ventilate_ok: ['VENTILATE', '모의 안내: 창문을 열어 환기해 보세요'], rain_block: ['CLOSE_WINDOW', '모의 안내: 비가 오니 창문을 닫아 주세요'], dust_block: ['CLOSE_WINDOW', '모의 안내: 미세먼지가 있으니 창문을 닫아 주세요'], heat_alert: ['USE_COOLING', '모의 안내: 냉방을 살펴봐 주세요'], cold_alert: ['USE_HEATING', '모의 안내: 난방을 살펴봐 주세요'], no_indoor: ['CHECK_COMFORT', '지금 몸으로 느끼는 상태를 알려 주세요'] };
    home.recommendation.action_code = content[scenario][0]; home.recommendation.title = content[scenario][1]; home.recommendation.message = `모의 시나리오: ${scenarioItems.find(s => s.id === scenario)?.description}`;
    home.indoor = scenario === 'no_indoor' ? null : { observation_id: null, temperature_c: 25, source: 'demo', observed_at: stamp(), entered_at: stamp(), quality: 'valid' };
    recommendation(); return scenarios();
  }
  if (route.endsWith('/indoor-observations') && method === 'POST') { home.indoor = { observation_id: `mock-indoor-${events.length}`, temperature_c: (body as IndoorIn).temperature_c, source: 'manual', observed_at: stamp(), entered_at: stamp(), quality: 'valid' }; events.unshift({ type: 'indoor', id: home.indoor.observation_id!, occurred_at: stamp(), temperature_c: home.indoor.temperature_c }); recommendation(); return structuredClone(home.indoor); }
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
