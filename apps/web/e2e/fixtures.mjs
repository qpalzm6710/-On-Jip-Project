// Figma 대조용 API 응답(계약 docs/openapi_p0.json 형태). Playwright가 /api/v1/*을 가로채 돌려준다. 실제 날씨가 아니다.
export const NOW = '2026-10-26T10:25:00Z'; // 오후 7:25 (KST)
const T = (iso) => iso;
const KMA = 'kma.getUltraSrtNcst', AIR = 'airkorea.getMsrstnAcctoRltmMesureDnsty';
const units = { temp_c: '℃', humidity_pct: '%', pty: '코드', wind_ms: 'm/s', pm10: '㎍/㎥', pm25: '㎍/㎥', pm10_grade: '등급', pm25_grade: '등급' };
const airKeys = ['pm10', 'pm25', 'pm10_grade', 'pm25_grade'];

export const meta = (mode) => ({ mode, rule_version: 'rules-v0-dev-2026-10-26', region_context_status: '자료 미확보', demo_scenarios_enabled: mode === 'demo' });
const region = { dong_code: '4111515000', sido: '경기도', sigungu: '수원시 팔달구', eupmyeondong: '행궁동', label: '수원시 팔달구 행궁동' };

function values(mode, v, { observed = '2026-10-26T10:00:00Z', fetched = '2026-10-26T10:20:00Z', stale = [] } = {}) {
  return Object.fromEntries(Object.keys(units).map(key => {
    const value = v[key] ?? null;
    const source = mode === 'demo' ? 'demo' : airKeys.includes(key) ? AIR : KMA;
    return [key, { key, value, unit: units[key], source, observed_at: value === null ? null : observed, fetched_at: fetched, quality: value === null ? 'missing' : stale.includes(key) ? 'stale' : 'valid', mode, note: null }];
  }));
}
const notices = (mode) => mode === 'live'
  ? [{ code: 'DEV_RULES', message: '개발용 규칙입니다. 검토된 건강 보호 기준이 아닙니다.' }, { code: 'ALERTS_NOT_CONNECTED', message: '폭염·한파 특보 정보는 아직 연결되지 않았습니다' }, { code: 'REGION_CONTEXT_PENDING', message: '지역 열환경 자료 준비 중' }]
  : [{ code: 'DEV_RULES', message: '개발용 규칙입니다. 검토된 건강 보호 기준이 아닙니다.' }, { code: 'DEMO_DATA', message: '시연 데이터입니다' }];

const OUTCOME = { VENTILATE: 'advice', CLOSE_WINDOW: 'advice', USE_COOLING: 'advice', USE_HEATING: 'advice', CHECK_COMFORT: 'hold', HOLD_DATA_MISSING: 'hold', KEEP_SETTING: 'no_match' };
function home({ mode, action, reasons, withheld = [], v, indoor, created = '2026-10-26T10:20:00Z', valid = '2026-10-26T11:20:00Z', my = {}, scenario = null, stale = [], errors = [], station }) {
  return {
    mode,
    household: { id: 'h-1', mode, dong_code: region.dong_code, region, has_cooling: 'yes', heating_type: 'individual_gas', housing_type: 'apartment', created_at: T('2026-10-20T00:00:00Z'), updated_at: T('2026-10-20T00:00:00Z') },
    status_sentence: '', data_status: 'ok',
    recommendation: { recommendation_id: `rec-${action}-${mode}`, mode, action_code: action, outcome: OUTCOME[action], secondary_action: null, title: '(서버 제목)', message: '(서버 문구) 개발용 규칙에 따른 안내입니다.', reason_codes: reasons, alternatives: [], withheld, data_status: 'ok', rule_version: 'rules-v0-dev-2026-10-26', model_version: null, snapshot_id: 'snap-1', created_at: created, valid_until: valid, control_allowed: false },
    outdoor: { values: values(mode, v, { stale }), station: station !== undefined ? station : mode === 'live' ? { station_name: '인계동', addr: null, distance_km: 1.2 } : { station_name: '시연 측정소', addr: null, distance_km: null }, grid: null, errors },
    indoor: indoor === null ? null : { observation_id: 'obs-1', temperature_c: indoor, source: mode === 'demo' ? 'demo' : 'manual', observed_at: '2026-10-26T10:05:00Z', entered_at: '2026-10-26T10:05:00Z', quality: 'valid' },
    region_context: { status: '자료 미확보', display_text: '지역 열환경 자료 준비 중' },
    notices: notices(mode), rule_version: 'rules-v0-dev-2026-10-26',
    my_responses: { action: null, action_reason: null, comfort: null, ...my },
    demo_scenario: scenario, generated_at: created,
  };
}

const weather = { temp_c: 18, humidity_pct: 62, pty: 0, wind_ms: 2.1 };
export const homes = {
  '10-2': home({ mode: 'live', action: 'VENTILATE', reasons: ['OUTDOOR_COOLER'], v: { ...weather, pm10: 41, pm25: 22, pm10_grade: 2, pm25_grade: 2 }, indoor: 21 }),
  '10-87': home({ mode: 'demo', action: 'CLOSE_WINDOW', reasons: ['AIR_QUALITY_BAD'], withheld: ['VENTILATE'], v: { temp_c: 17, humidity_pct: 55, pty: 0, wind_ms: 1.8, pm10_grade: 3, pm25_grade: 3 }, indoor: 21, scenario: 'dust_block' }),
  '10-149': home({ mode: 'demo', action: 'USE_HEATING', reasons: ['DEMO_COLD_ALERT', 'INDOOR_STATE_UNKNOWN'], withheld: ['VENTILATE'], v: { temp_c: -9, humidity_pct: 40, pty: 0, wind_ms: 3.4, pm10_grade: 2, pm25_grade: 2 }, indoor: null, created: '2026-10-25T21:40:00Z', valid: '2026-10-26T13:00:00Z', my: { comfort: 'cold' }, scenario: 'cold_alert' }),
  // QA X1: 미세먼지 missing은 보류(HOLD_DATA_MISSING). QA E2: 측정소를 찾지 못함 원인.
  '10-207': home({ mode: 'live', action: 'HOLD_DATA_MISSING', reasons: ['REQUIRED_DATA_MISSING', 'AIR_DATA_MISSING', 'INDOOR_STATE_UNKNOWN'], withheld: ['VENTILATE'], v: weather, indoor: null, station: null, errors: [{ provider: 'airkorea', error_type: 'station_not_found', result_code: null, result_msg: 'no nearby station providing both PM items', occurred_at: '2026-10-26T10:20:00Z' }] }),
};
// Figma에 없는 상태
homes['stale'] = home({ mode: 'live', action: 'HOLD_DATA_MISSING', reasons: ['REQUIRED_DATA_STALE', 'AIR_DATA_STALE'], withheld: ['VENTILATE'], v: { ...weather, pm10_grade: 2, pm25_grade: 2 }, indoor: 22, stale: ['pm10_grade', 'pm25_grade'] });
homes['heat'] = home({ mode: 'demo', action: 'USE_COOLING', reasons: ['DEMO_HEAT_ALERT', 'INDOOR_STATE_UNKNOWN'], withheld: ['VENTILATE'], v: { temp_c: 34, humidity_pct: 60, pty: 0, wind_ms: 1.2, pm10_grade: 2, pm25_grade: 2 }, indoor: null, scenario: 'heat_alert' });
homes['demo-no-indoor'] = home({ mode: 'demo', action: 'CHECK_COMFORT', reasons: ['INDOOR_STATE_UNKNOWN'], withheld: ['VENTILATE'], v: { ...weather, pm10_grade: 2, pm25_grade: 2 }, indoor: null, scenario: 'no_indoor' });
homes['one-degree'] = home({ mode: 'live', action: 'KEEP_SETTING', reasons: ['NO_CONDITION_MATCHED'], v: { ...weather, temp_c: 20, pm10_grade: 2, pm25_grade: 2 }, indoor: 21 });
homes['expired'] = home({ mode: 'live', action: 'VENTILATE', reasons: ['OUTDOOR_COOLER'], v: { ...weather, pm10_grade: 2, pm25_grade: 2 }, indoor: 21, created: '2026-10-26T08:00:00Z', valid: '2026-10-26T09:00:00Z' });

export const scenarios = (current) => ({ current, items: [
  { id: 'ventilate_ok', label: '환기 가능', description: '' }, { id: 'rain_block', label: '비', description: '' }, { id: 'dust_block', label: '비·미세먼지', description: '' },
  { id: 'heat_alert', label: '폭염 주의', description: '' }, { id: 'cold_alert', label: '한파 주의', description: '' }, { id: 'no_indoor', label: '실내 정보 없음', description: '' },
] });

export const history = { mode: 'live', next_cursor: null, items: [
  { type: 'comfort', id: 'c1', occurred_at: '2026-10-26T10:24:00Z', recommendation_id: 'r1', feeling: 'ok' },
  { type: 'action', id: 'a1', occurred_at: '2026-10-26T10:22:00Z', recommendation_id: 'r1', response: 'done' },
  { type: 'recommendation', id: 'r1', occurred_at: '2026-10-26T10:20:00Z', recommendation_id: 'r1', action_code: 'VENTILATE', title: '' },
  { type: 'action', id: 'a2', occurred_at: '2026-10-26T06:15:00Z', recommendation_id: 'r2', response: 'later' },
  { type: 'recommendation', id: 'r2', occurred_at: '2026-10-26T06:10:00Z', recommendation_id: 'r2', action_code: 'CLOSE_WINDOW', title: '' },
  { type: 'comfort', id: 'c3', occurred_at: '2026-10-25T12:00:00Z', recommendation_id: null, feeling: 'cold' },
  { type: 'action', id: 'a4', occurred_at: '2026-10-25T09:45:00Z', recommendation_id: 'r4', response: 'difficult', reason: 'window_hard' },
  { type: 'recommendation', id: 'r4', occurred_at: '2026-10-25T09:40:00Z', recommendation_id: 'r4', action_code: 'CLOSE_WINDOW', title: '' },
] };

// Figma 09 수치(오늘)와 누적
export const admin = { mode: 'demo', household_count: 15, recommendation_count: 52, action_count: 41, action_by_response: { done: 25, difficult: 6, later: 10 }, difficult_count: 6, comfort_count: 14, comfort_by_feeling: { hot: 3, ok: 8, cold: 3 }, generated_at: '2026-10-26T10:20:00Z',
  today: { start: '2026-10-25T15:00:00Z', household_count: 12, households_by_dong: [{ label: '행궁동', count: 7 }, { label: '지동', count: 5 }], recommendation_count: 30, action_count: 27, action_by_response: { done: 15, difficult: 4, later: 8 }, difficult_count: 4, difficult_by_reason: { cost_concern: 2, no_device: 1, window_hard: 1, device_broken: 0, heating_unavailable: 0, other: 0 }, comfort_count: 9, comfort_by_feeling: { hot: 2, ok: 5, cold: 2 } } };
const rec = (household, dong_label, action_code, response, reason, feeling, occurred_at) => ({ household, dong_label, action_code, response, reason, feeling, occurred_at });
export const recentRecords = (onlyDifficult) => {
  const items = [
    rec('H-03', '행궁동', 'VENTILATE', 'done', null, 'ok', '2026-10-26T10:22:00Z'),
    rec('H-07', '행궁동', 'VENTILATE', 'difficult', 'window_hard', null, '2026-10-26T10:18:00Z'),
    rec('H-12', '지동', 'CLOSE_WINDOW', 'later', null, null, '2026-10-26T09:50:00Z'),
    rec('H-05', '지동', 'CHECK_COMFORT', null, null, 'cold', '2026-10-26T09:31:00Z'),
    rec('H-09', '행궁동', 'VENTILATE', 'difficult', 'cost_concern', null, '2026-10-26T09:10:00Z'),
    rec('H-02', '지동', 'CLOSE_WINDOW', 'done', null, 'ok', '2026-10-26T08:45:00Z'),
  ];
  return { mode: 'demo', period_start: '2026-10-25T15:00:00Z', items: onlyDifficult ? items.filter(r => r.response === 'difficult') : items };
};
export const regions = { items: [region] };

// ---- Figma v3 대조·상태 (03 v3 주민 화면). 값은 Figma 예시에 맞춘 fixture이며 실제 날씨가 아니다. ----
const air2 = { pm10_grade: 2, pm25_grade: 2 };
homes['v3-03'] = home({ mode: 'demo', action: 'VENTILATE', reasons: ['OUTDOOR_COOLER'], v: { ...weather, ...air2 }, indoor: 21, scenario: 'ventilate_ok', station: { station_name: '인계동', addr: null, distance_km: 1.2 } });
homes['v3-05'] = home({ mode: 'demo', action: 'USE_HEATING', reasons: ['DEMO_COLD_ALERT'], withheld: ['VENTILATE'], v: { temp_c: -9, humidity_pct: 40, pty: 0, wind_ms: 3.4, ...air2 }, indoor: 15, created: '2026-10-25T21:40:00Z', valid: '2026-10-26T13:00:00Z', scenario: 'cold_alert' });
homes['v3-close'] = home({ mode: 'demo', action: 'CLOSE_WINDOW', reasons: ['PRECIPITATION'], withheld: ['VENTILATE'], v: { temp_c: 17, humidity_pct: 88, pty: 1, wind_ms: 3.0, ...air2 }, indoor: 21, scenario: 'rain_block' });
homes['v3-cool'] = home({ mode: 'demo', action: 'USE_COOLING', reasons: ['DEMO_HEAT_ALERT'], withheld: ['VENTILATE'], v: { temp_c: 34, humidity_pct: 60, pty: 0, wind_ms: 1.2, ...air2 }, indoor: 29, scenario: 'heat_alert' });
homes['v3-keep'] = home({ mode: 'live', action: 'KEEP_SETTING', reasons: ['NO_CONDITION_MATCHED', 'COMFORT_OK'], v: { ...weather, temp_c: 20, ...air2 }, indoor: 21 });
homes['v3-check'] = home({ mode: 'live', action: 'CHECK_COMFORT', reasons: ['INDOOR_STATE_UNKNOWN'], withheld: ['VENTILATE'], v: { ...weather, ...air2 }, indoor: null });
homes['v3-long'] = home({ mode: 'live', action: 'HOLD_DATA_MISSING', reasons: ['REQUIRED_DATA_MISSING', 'AIR_DATA_MISSING', 'WEATHER_DATA_MISSING'], withheld: ['VENTILATE'], v: {}, indoor: 21, station: null, errors: [{ provider: 'airkorea', error_type: 'upstream_unavailable', result_code: null, result_msg: null, occurred_at: '2026-10-26T10:20:00Z' }] });

// 참여 코드 목록(코드 값은 목록에 없다)
export const adminCodes = { mode: 'demo', items: [
  { code_id: 'c1', household: 'H-01', dong_label: '행궁동', status: 'active', issued_at: '2026-10-20T00:00:00Z', last_used_at: '2026-10-26T01:00:00Z' },
  { code_id: null, household: 'H-02', dong_label: '지동', status: 'none', issued_at: null, last_used_at: null },
  { code_id: 'c3', household: null, dong_label: null, status: 'unused', issued_at: '2026-10-25T00:00:00Z', last_used_at: null },
] };
