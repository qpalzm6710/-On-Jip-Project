// 홈 응답(HomeResponse)을 화면 문구·근거 행으로 바꾼다. 값은 서버가 준 것만 쓰고, 결측을 숫자나 '좋음'으로 바꾸지 않는다.
import type { ActionCode, ActionResponse, DifficultReason, EnvKey, EnvValueOut, HomeResponse } from './contracts';
import { ko } from './copy/ko';
import { clock, clockShort, degrees } from './format';

export const WEATHER_KEYS: EnvKey[] = ['temp_c', 'humidity_pct', 'pty', 'wind_ms'];
export const AIR_KEYS: EnvKey[] = ['pm10_grade', 'pm25_grade'];

export const usable = (v: EnvValueOut | undefined): v is EnvValueOut & { value: number } => !!v && v.quality !== 'missing' && v.value !== null;

export function valueText(v: EnvValueOut & { value: number }): string {
  switch (v.key) {
    case 'temp_c': return degrees(v.value);
    case 'humidity_pct': return `${Math.round(v.value)}%`;
    case 'pty': return ko.evidence.ptyCodes[v.value] ?? ko.common.suspect;
    case 'wind_ms': return `${v.value} m/s`;
    case 'pm10_grade': case 'pm25_grade': return ko.evidence.grade[v.value] ?? ko.common.suspect;
    default: return `${v.value} ${v.unit}`;
  }
}

export type Row = { key: string; label: string; value: string; muted?: boolean; flag?: string };
export function envRow(key: EnvKey, v: EnvValueOut | undefined): Row {
  const label = ko.evidence[key as keyof typeof ko.evidence] as string;
  if (!usable(v)) return { key, label, value: ko.common.missing, muted: true };
  const flag = v.quality === 'stale' ? ko.common.stale : v.quality === 'suspect' || v.quality === 'imputed' ? ko.common.suspect : undefined;
  return { key, label, value: valueText(v), flag };
}

export function sourceName(source: string | undefined): string {
  if (!source) return '';
  const head = source.split('.')[0];
  return ko.evidence.sources[head] ?? source;
}

export function outdoorTemp(home: HomeResponse): number | null {
  const v = home.outdoor.values.temp_c;
  return usable(v) ? v.value : null;
}
export function indoorTemp(home: HomeResponse): number | null {
  return home.indoor && home.indoor.quality !== 'missing' ? home.indoor.temperature_c : null;
}

const hazardsOf = (home: HomeResponse) => home.recommendation.reason_codes.filter(c => c in ko.hazard);
const has = (home: HomeResponse, code: string) => home.recommendation.reason_codes.includes(code);

/** [QA E2] 미세먼지를 못 받은 원인. 값이 하나라도 있으면 null. 키 미활성은 '불러오지 못했어요'로만 보인다. */
export function airCause(home: HomeResponse): string | null {
  if (AIR_KEYS.some(k => usable(home.outdoor.values[k]))) return null;
  const error = home.outdoor.errors.find(e => e.provider === 'airkorea');
  if (error?.error_type === 'station_not_found') return ko.airCause.stationNotFound;
  if (error?.error_type === 'no_data' && home.outdoor.station) return ko.airCause.noValue;
  if (!error && home.outdoor.station) return ko.airCause.noValue;
  return ko.airCause.fetchFailed;
}

/** [QA X1] 보류 제목·본문: 어떤 자료 때문인지 그대로 말하고, 지금 할 수 있는 일을 붙인다. */
function hold(home: HomeResponse): { title: string; body: string } {
  if (has(home, 'REGION_UNKNOWN')) return { title: ko.holdTitle.region, body: ko.holdNextRegion };
  const air = has(home, 'AIR_DATA_MISSING'), airStale = has(home, 'AIR_DATA_STALE');
  const weather = has(home, 'WEATHER_DATA_MISSING'), weatherStale = has(home, 'WEATHER_DATA_STALE');
  if (!air && !airStale && !weather && !weatherStale) return { title: ko.holdTitle.indoor, body: ko.holdNextIndoor };
  const title = (air || airStale) && (weather || weatherStale) ? ko.holdTitle.both
    : air ? ko.holdTitle.air : airStale ? ko.holdTitle.airStale : weather ? ko.holdTitle.weather : ko.holdTitle.weatherStale;
  const causes = [
    weather ? ko.holdCause.weather : weatherStale ? ko.holdCause.weatherStale : null,
    air ? `${airCause(home) ?? ko.airCause.fetchFailed}.` : airStale ? ko.holdCause.airStale : null,
  ].filter(Boolean);
  return { title, body: [...causes, ko.holdNext].join(' ') };
}

export function headline(home: HomeResponse): { title: string; body: string } {
  const r = home.recommendation;
  const codes = r.reason_codes;
  const c = ko.comfortAdvice;
  const o = outdoorTemp(home), i = indoorTemp(home);
  if (r.action_code === 'HOLD_DATA_MISSING') return hold(home);
  if (r.action_code === 'VENTILATE') return { title: ko.actionTitle.VENTILATE, body: ko.actionBody.ventilate(o !== null && i !== null && i > o ? degrees(i - o) : null) };
  if (r.action_code === 'CLOSE_WINDOW') {
    const parts = [codes.includes('AIR_QUALITY_BAD') && ko.actionBody.airBad, codes.includes('PRECIPITATION') && ko.actionBody.precipitation, codes.includes('STRONG_WIND') && ko.actionBody.wind].filter(Boolean);
    return { title: ko.actionTitle.CLOSE_WINDOW, body: parts.length ? parts.join(' ') : r.message };
  }
  if (codes.includes('DEMO_COLD_ALERT')) return { title: ko.actionTitle.USE_HEATING, body: ko.actionBody.coldAlert };
  if (codes.includes('DEMO_HEAT_ALERT') && r.action_code === 'USE_COOLING') return { title: ko.actionTitle.USE_COOLING, body: ko.actionBody.heatAlert };
  if (r.action_code === 'USE_COOLING' && codes.includes('COMFORT_HOT')) return codes.includes('COOLING_UNAVAILABLE') ? { title: c.coolingNoDeviceTitle, body: c.coolingNoDevice } : { title: c.coolingTitle, body: c.cooling };
  if (r.action_code === 'USE_HEATING' && codes.includes('COMFORT_COLD')) return codes.includes('HEATING_UNCONFIRMED') ? { title: c.heatingUnknownTitle, body: c.heatingUnknown } : { title: c.heatingTitle, body: c.heating };
  if (r.action_code === 'CHECK_COMFORT' && codes.includes('COMFORT_HOT')) return { title: c.noRuleTitle, body: c.noRuleHot };
  if (r.action_code === 'CHECK_COMFORT' && codes.includes('COMFORT_COLD')) return { title: c.noRuleTitle, body: c.noRuleCold };
  if (r.action_code === 'CHECK_COMFORT') return { title: ko.actionTitle.CHECK_COMFORT, body: ko.actionBody.checkComfort };
  if (r.action_code === 'KEEP_SETTING') return { title: ko.actionTitle.KEEP_SETTING, body: ko.actionBody.keepSetting };
  return { title: ko.actionTitle[r.action_code], body: r.message };
}

/** 창문 닫기와 겹친 냉난방 권고(규칙 v0.1) 한 줄 */
export function secondaryAdvice(home: HomeResponse): string | null {
  const s = home.recommendation.secondary_action;
  // 함께 낸 냉방은 두 경우에 나온다: '더워요'라고 답했을 때(COMFORT_HOT)와, 답과 상관없이 집 안 온도가 냉방 기준 이상일 때(COOLING_REQUIRED).
  // 답하지 않은 사람에게 "덥다고 하셨어요"라고 하지 않는다(D-093).
  if (s === 'USE_COOLING') return home.recommendation.reason_codes.includes('COMFORT_HOT') ? ko.comfortAdvice.withCloseCooling : ko.comfortAdvice.withCloseCoolingHot;
  return s === 'USE_HEATING' ? ko.comfortAdvice.withCloseHeating : null;
}

/** 온도 자 아래 한 줄 */
export function rulerNote(home: HomeResponse): string | null {
  const hazards = hazardsOf(home);
  if (home.recommendation.withheld.includes('VENTILATE') && hazards.length) return ko.home.withheldBy(hazards.map(h => ko.hazard[h]).join(', '));
  return null;
}

/** 응답 전에는 '하기 어려워요' 안내, 응답 후에는 남긴 응답 한 줄 [QA X6] */
export function actionHint(home: HomeResponse, saved: { action?: ActionResponse | null; action_reason?: DifficultReason | null }): string | null {
  if (saved.action) return ko.home.answered(ko.responses[saved.action], saved.action === 'difficult' && saved.action_reason ? ko.sheet.reasons[saved.action_reason] : null);
  const code = home.recommendation.action_code;
  return code === 'USE_HEATING' ? ko.home.heatingHint : code === 'USE_COOLING' ? ko.home.coolingHint : null;
}

/** [QA X3·C7] 온도 자 바로 아래 집 안 온도 한 줄 */
export function indoorLine(home: HomeResponse): string {
  const i = home.indoor;
  if (!i || i.quality === 'missing') return ko.home.indoorLineUnknown;
  if (i.source === 'demo') return ko.home.indoorLineDemo(degrees(i.temperature_c));
  const t = clock(i.entered_at) ?? ko.evidence.noTime;
  // [D-036] 룸콘·에어컨 표시값은 출처를 밝힌다(앉은 자리와 다를 수 있다). 습도는 입력한 집만 보인다.
  if (i.source === 'display') return ko.home.indoorLineDisplay(degrees(i.temperature_c), t);
  if (i.humidity_pct != null) return ko.home.indoorLineHumidity(degrees(i.temperature_c), `${Math.round(i.humidity_pct)}%`, t);
  return ko.home.indoorLine(degrees(i.temperature_c), t);
}

/** [D-036] 집 안 습도를 몰라 창문 판단을 보류했는가 */
export function humidityHold(home: HomeResponse): boolean {
  return has(home, 'INDOOR_HUMIDITY_UNKNOWN');
}

/** [QA X7] 외부 자료를 가져온 시각. 같은 스냅샷이면 같은 값(가장 늦은 fetched_at). */
export function fetchedAt(home: HomeResponse): string | null {
  const times = Object.values(home.outdoor.values).map(v => v?.fetched_at).filter((t): t is string => !!t);
  if (!times.length) return null;
  return clock(times.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b)));
}

export type Status = { kind: 'missing' | 'stale'; title: string; text: string };
/** 06의 DataStatus. 묶음별로 결측·오래됨을 알린다. */
export function dataStatuses(home: HomeResponse): Status[] {
  const out: Status[] = [];
  if (!home.household.dong_code) return [{ kind: 'missing', title: ko.dataStatus.weatherMissing, text: ko.dataStatus.regionUnknown }];
  const withheld = home.recommendation.withheld.includes('VENTILATE');
  const groups = [
    { keys: WEATHER_KEYS, missing: ko.dataStatus.weatherMissing, stale: ko.dataStatus.weatherStale, who: ko.dataStatus.weatherWho, cause: null as string | null },
    { keys: AIR_KEYS, missing: ko.dataStatus.airMissing, stale: ko.dataStatus.airStale, who: ko.dataStatus.airWho, cause: airCause(home) },
  ];
  for (const g of groups) {
    const vals = g.keys.map(k => home.outdoor.values[k]).filter(Boolean) as EnvValueOut[];
    if (!vals.length) continue;
    const missing = vals.filter(v => !usable(v));
    if (missing.length === vals.length) {
      const t = clock(missing[0].fetched_at) ?? ko.evidence.noTime;
      const text = g.cause ? `${g.cause}. ${ko.dataStatus.checkedAt(t)}` : withheld ? ko.dataStatus.missingWithheld(g.who, t) : ko.dataStatus.missingPlain(g.who, t);
      out.push({ kind: 'missing', title: g.missing, text });
      continue;
    }
    const stale = vals.find(v => usable(v) && v.quality === 'stale');
    if (stale) out.push({ kind: 'stale', title: g.stale, text: ko.dataStatus.staleText(clock(stale.observed_at) ?? ko.evidence.noTime) });
  }
  return out;
}

/** 근거 접힘 행의 요약: "바깥 17°, 강수 없음, 미세먼지 나쁨" */
export function evidenceSummary(home: HomeResponse): string {
  const v = home.outdoor.values;
  const temp = usable(v.temp_c) ? valueText(v.temp_c) : ko.common.missing;
  const pty = usable(v.pty) ? valueText(v.pty) : ko.common.missing;
  const grades = AIR_KEYS.map(k => v[k]).filter(usable);
  const air = grades.length ? ko.evidence.grade[Math.max(...grades.map(g => g.value))] ?? ko.common.suspect : ko.common.missing;
  return `${ko.ruler.outdoor} ${temp}, ${ko.evidence.pty} ${pty}, ${ko.evidence.pm10_grade} ${air}`;
}

export type Group = { rows: Row[]; source: string };

/** [D-032] 앞으로 6시간 예보. 연결되지 않았으면 묶음 자체가 없고, 믿을 수 없는 예보는 값을 쓰지 않는다. */
export const FORECAST_ROWS = 6;
export function forecastGroup(home: HomeResponse): Group | null {
  const f = home.outdoor.forecast;
  if (!f) return null;
  const hours = f.quality === 'valid' ? (f.hours ?? []).slice(0, FORECAST_ROWS) : [];
  if (!hours.length) return { rows: [{ key: 'forecast', label: ko.evidence.forecast, value: ko.evidence.forecastMissing, muted: true }], source: '' };
  const rows = hours.map(h => {
    const temp = h.temp_c == null ? null : degrees(h.temp_c);
    const humidity = h.humidity_pct == null ? null : ko.evidence.forecastHumidity(h.humidity_pct);
    const rain = h.pty == null ? null : ko.evidence.forecastPty(ko.evidence.ptyCodes[h.pty] ?? ko.common.suspect);
    const parts = [temp, humidity, rain].filter(Boolean);
    const at = clockShort(h.valid_at);
    return { key: `forecast-${h.valid_at}`, label: at ? ko.evidence.forecastLabel(at) : ko.evidence.noTime, value: parts.length ? parts.join(' · ') : ko.common.missing, muted: !parts.length };
  });
  return { rows, source: ko.evidence.forecastSource(f.source === 'demo', clockShort(f.issued_at)) };
}
export function evidenceGroups(home: HomeResponse): Group[] {
  const v = home.outdoor.values;
  const groups: Group[] = [];
  const weather = WEATHER_KEYS.filter(k => v[k]);
  if (weather.length) {
    const ref = v.temp_c ?? v[weather[0]];
    groups.push({ rows: weather.map(k => envRow(k, v[k])), source: ko.evidence.observed(sourceName(ref?.source), clockShort(ref?.observed_at)) });
  }
  const air = AIR_KEYS.filter(k => v[k]);
  if (air.length) {
    const ref = v[air[0]];
    const station = home.outdoor.station?.station_name;
    const src = [sourceName(ref?.source), station && ko.evidence.station(station)].filter(Boolean).join(' ');
    // [QA E2] 값이 없으면 "측정 시각 없음" 대신 원인 문구
    const cause = airCause(home);
    groups.push({ rows: air.map(k => envRow(k, v[k])), source: cause && !ref?.observed_at ? `${src}, ${cause}` : ko.evidence.measured(src, clockShort(ref?.observed_at)) });
  }
  const forecast = forecastGroup(home);
  if (forecast) groups.push(forecast);
  const i = home.indoor;
  const indoorRow: Row = i && i.quality !== 'missing'
    ? { key: 'indoor', label: ko.evidence.indoor, value: degrees(i.temperature_c), flag: i.quality === 'stale' ? ko.common.stale : undefined }
    : { key: 'indoor', label: ko.evidence.indoor, value: ko.evidence.indoorUnknown, muted: true };
  const rc = home.region_context;
  const ready = rc.value !== null && rc.value !== undefined;
  // D-025·D-045: 등급 방향을 배지로 함께 보여 준다. 확인 전이면 '기준 확인 중', 확인되면 '높을수록 더움'.
  const unconfirmed = ready && rc.direction === 'unconfirmed';
  const hotterHigh = ready && rc.direction === 'higher_is_worse';
  const regionRow: Row = ready
    ? { key: 'region', label: ko.evidence.regionContext, value: `${rc.value}${rc.unit ?? ''}`, flag: unconfirmed ? ko.evidence.regionUnconfirmed : hotterHigh ? ko.evidence.regionHigherHotter : undefined }
    : { key: 'region', label: ko.evidence.regionContext, value: ko.evidence.regionPending, muted: true };
  const notes = [
    i && (i.source === 'demo' ? ko.evidence.indoorDemo : ko.evidence.indoorManual(clock(i.entered_at) ?? ko.evidence.noTime)),
    !ready && ko.evidence.regionPendingNote,
    ready && (rc.sample_count ?? 0) > 0 && ko.evidence.regionSamples(rc.sample_count ?? 0, rc.nodata_count ?? 0),
    ready && ko.evidence.regionOutdoorOnly,
  ].filter(Boolean).join(' ');
  groups.push({ rows: [indoorRow, regionRow], source: notes });
  // D-048: 계절별 환기 시작 온도의 근거. 자료가 없으면 묶음 자체를 보이지 않는다.
  const band = home.comfort_band;
  if (band) {
    const ok = band.mean_c !== null && band.mean_c !== undefined;
    groups.push({
      rows: [{ key: 'comfortBand', label: ko.evidence.comfortBand, value: ok ? `${band.mean_c}℃` : ko.common.missing, muted: !ok, flag: band.quality === 'stale' ? ko.common.stale : undefined }],
      source: band.lower_c != null && band.upper_c != null && band.adaptive_used
        ? ko.evidence.comfortBandNote(band.lower_c, band.upper_c, band.ventilate_start_c)
        : ko.evidence.comfortBandFixed(band.ventilate_start_c),
    });
  }
  return groups;
}

// ---- v3 카드(03 홈·04 상세) ----

/** SceneCard 그림 종류. 행동 코드에서만 고른다(5절 표). */
export type SceneVariant = 'ventilate' | 'close' | 'heating' | 'cooling' | 'hold' | 'keep' | 'preview';
export function sceneOf(code: ActionCode): SceneVariant {
  switch (code) {
    case 'VENTILATE': return 'ventilate';
    case 'CLOSE_WINDOW': return 'close';
    case 'USE_HEATING': return 'heating';
    case 'USE_COOLING': return 'cooling';
    case 'HOLD_DATA_MISSING': return 'hold';
    default: return 'keep';
  }
}

/** 카드 이유 한 줄. 환기·특보는 Figma 문구, 나머지는 본문의 첫 문장(서버 이유를 그대로 쓴 문장). */
export function cardReason(home: HomeResponse): string {
  const codes = home.recommendation.reason_codes;
  const o = outdoorTemp(home), i = indoorTemp(home);
  if (home.recommendation.action_code === 'VENTILATE') return ko.card.ventilateReason(o !== null && i !== null && i > o ? degrees(i - o) : null);
  if (codes.includes('DEMO_COLD_ALERT') || codes.includes('DEMO_HEAT_ALERT')) return ko.card.alertReason;
  const body = headline(home).body;
  const end = body.search(/[.?!](\s|$)/);
  return end >= 0 ? body.slice(0, end + 1) : body;
}

/** 칩 거르기 분류. 'other'는 '전체'에서만 보인다. */
export type CardCategory = 'ventilate' | 'hvac' | 'air' | 'other';
export function categoryOf(code: ActionCode): CardCategory {
  return code === 'VENTILATE' || code === 'CLOSE_WINDOW' || code === 'HOLD_DATA_MISSING' ? 'ventilate'
    : code === 'USE_HEATING' || code === 'USE_COOLING' ? 'hvac' : 'other';
}

/** 근거 요약 카드. 자료가 없으면 제목에 '자료 없음', 이유 줄에 원인 문구. 오래된 자료는 이유 줄 앞에 글자로 밝힌다. */
export type EvidenceCard = { key: 'weather' | 'air' | 'region'; category: CardCategory; title: string; reason: string; time: string | null; missing: boolean };
export function evidenceCards(home: HomeResponse): EvidenceCard[] {
  if (!home.household.dong_code) return [{ key: 'region', category: 'ventilate', title: ko.card.outdoorMissingTitle, reason: ko.dataStatus.regionUnknown, time: null, missing: true }];
  const v = home.outdoor.values;
  const cards: EvidenceCard[] = [];
  const checked = (vals: (EnvValueOut | undefined)[]) => { const t = clock(vals.find(x => x?.fetched_at)?.fetched_at); return t ? ko.card.checked(t) : null; };

  // Figma 03 순서: 주 안내 다음에 미세먼지, 그다음 날씨
  if (AIR_KEYS.some(k => v[k])) {
    const grades = AIR_KEYS.map(k => v[k]).filter(usable);
    const station = home.outdoor.station?.station_name;
    const ref = grades[0] ?? v.pm10_grade ?? v.pm25_grade;
    const src = ko.card.source(sourceName(ref?.source), station ? ko.evidence.station(station) : null);
    if (!grades.length) cards.push({ key: 'air', category: 'air', title: ko.card.airMissingTitle, reason: airCause(home) ?? ko.airCause.fetchFailed, time: checked(AIR_KEYS.map(k => v[k])), missing: true });
    else {
      const worst = grades.reduce((a, b) => (b.value > a.value ? b : a));
      const t = clockShort(worst.observed_at);
      cards.push({ key: 'air', category: 'air', title: ko.card.airTitle(ko.evidence.grade[worst.value] ?? ko.common.suspect), reason: grades.some(g => g.quality === 'stale') ? ko.card.stale(src) : src, time: t ? ko.card.measured(t) : null, missing: false });
    }
  }
  const temp = v.temp_c;
  if (WEATHER_KEYS.some(k => v[k])) {
    if (!usable(temp)) cards.push({ key: 'weather', category: 'ventilate', title: ko.card.weatherMissingTitle, reason: ko.holdCause.weather, time: checked(WEATHER_KEYS.map(k => v[k])), missing: true });
    else {
      const pty = usable(v.pty) ? valueText(v.pty) : ko.common.missing;
      const src = ko.card.source(sourceName(temp.source), ko.card.pty(pty));
      const t = clockShort(temp.observed_at);
      cards.push({ key: 'weather', category: 'ventilate', title: ko.card.weatherTitle(valueText(temp)), reason: temp.quality === 'stale' ? ko.card.stale(src) : src, time: t ? ko.card.observed(t) : null, missing: false });
    }
  }
  return cards;
}
