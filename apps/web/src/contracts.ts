// Generated from docs/openapi_p0.json. Run npm run types.
export type AccountDeleteIn = {
  password: string;
};

export type AccountOut = {
  login_id: string;
  has_household: boolean;
  email_masked?: string | null;
  tour_seen_at?: string | null;
  consents: Array<ConsentOut>;
};

export type AccountPatchIn = {
  tour_seen: boolean;
};

export type ActionCode = "VENTILATE" | "BLOCK_HEAT" | "CLOSE_WINDOW" | "USE_COOLING" | "GO_SHELTER" | "HEAT_WARNING" | "USE_HEATING" | "CHECK_COMFORT" | "KEEP_SETTING" | "HOLD_DATA_MISSING";

export type ActionIn = {
  response: ActionResponse;
  reason?: DifficultReason | null;
  idempotency_key: string;
};

export type ActionOut = {
  action_event_id: string;
  recommendation_id: string;
  response: ActionResponse;
  reason: DifficultReason | null;
  created_at: string;
  duplicate: boolean;
};

export type ActionResponse = "done" | "difficult" | "later";

export type AdminCodeIn = {
  household?: string | null;
  replaces?: string | null;
};

export type AdminCodeIssued = {
  code: string;
  code_id: string;
  household: string | null;
  issued_at: string;
  sessions_ended?: number;
};

export type AdminCodeList = {
  mode: Mode;
  items: Array<AdminCodeRow>;
};

export type AdminCodeRow = {
  code_id: string | null;
  household: string | null;
  dong_label: string | null;
  status: CodeStatus;
  issued_at: string | null;
  last_used_at: string | null;
};

export type AdminCount = {
  label: string;
  count: number;
};

export type AdminLoginIn = {
  password: string;
};

export type AdminPeriodStats = {
  start: string;
  household_count: number;
  households_by_dong: Array<AdminCount>;
  recommendation_count: number;
  action_count: number;
  action_by_response: Record<string, number>;
  difficult_count: number;
  difficult_by_reason: Record<string, number>;
  comfort_count: number;
  comfort_by_feeling: Record<string, number>;
  living_done_count: number;
  living_done_by_card: Record<string, number>;
};

export type AdminRecentRecords = {
  mode: Mode;
  period_start: string;
  items: Array<AdminRecord>;
};

export type AdminRecord = {
  household: string;
  dong_label: string | null;
  action_code: ActionCode | null;
  response: ActionResponse | null;
  reason: DifficultReason | null;
  feeling: ComfortFeeling | null;
  occurred_at: string;
};

export type AdminSummary = {
  mode: Mode;
  household_count: number;
  recommendation_count: number;
  action_count: number;
  action_by_response: Record<string, number>;
  difficult_count: number;
  comfort_count: number;
  comfort_by_feeling: Record<string, number>;
  living_done_count: number;
  living_done_by_card: Record<string, number>;
  today: AdminPeriodStats;
  generated_at: string;
};

export type AdminThermalBucket = {
  housing_type: string;
  built_era: string;
  household_count: number;
  comfort_count: number;
  hot_count: number;
  ok_count: number;
  cold_count: number;
  hot_rate?: number | null;
};

export type AdminThermalInsights = {
  mode: Mode;
  total_comfort_count: number;
  min_households: number;
  suppressed_bucket_count?: number;
  buckets: Array<AdminThermalBucket>;
  policy_note: string;
  generated_at: string;
};

export type BenefitLink = {
  label: string;
  url: string;
};

export type BenefitOut = {
  code: string;
  title: string;
  summary: string;
  details: Array<string>;
  contact: string;
  links: Array<BenefitLink>;
  show_until: string;
  safety_notice?: string | null;
};

export type BenefitsOut = {
  benefits_version: string;
  checked_at: string;
  lead: string;
  hidden_for_unanswered: boolean;
  items: Array<BenefitOut>;
};

export type BuildingDongsOut = {
  pilot_area: string;
  dongs: Array<string>;
};

export type BuildingLookupIn = {
  lat: number;
  lon: number;
};

export type BuildingLookupOut = {
  pilot_area: string;
  items: Array<BuildingOut>;
};

export type BuildingOut = {
  building_id: string;
  dong: string | null;
  name: string | null;
  floors: number | null;
  height_m: number | null;
  approval_year: number | null;
};

export type CodeStatus = "unused" | "active" | "none";

export type ComfortBandOut = {
  mean_c: number | null;
  quality: Quality;
  source: string;
  station?: number | null;
  first_day?: string | null;
  last_day?: string | null;
  lower_c?: number | null;
  upper_c?: number | null;
  ventilate_start_c: number;
  adaptive_used: boolean;
};

export type ComfortFeeling = "hot" | "ok" | "cold";

export type ComfortIn = {
  feeling: ComfortFeeling;
  recommendation_id?: string | null;
  idempotency_key: string;
};

export type ComfortOut = {
  comfort_feedback_id: string;
  recommendation_id: string | null;
  feeling: ComfortFeeling;
  created_at: string;
  duplicate: boolean;
};

export type ConsentDocument = {
  version: string;
  status: "draft" | "final";
  purposes: Array<string>;
  required_items: Array<ConsentItem>;
  optional_items?: Array<ConsentItem>;
  not_collected?: Array<string>;
  location_use?: LocationUse | null;
  retention: string;
  refusal: string;
  optional_effects?: Array<OptionalEffect>;
  age_requirement?: string | null;
  controller?: string | null;
  privacy_officer?: string | null;
};

export type ConsentIn = {
  kind: ConsentKind;
  version: string;
  agreed: boolean;
};

export type ConsentItem = {
  name: string;
  note?: string | null;
};

export type ConsentKind = "privacy" | "notify";

export type ConsentOut = {
  kind: ConsentKind;
  version: string;
  agreed: boolean;
  created_at: string;
};

export type DataStatus = "ok" | "partial" | "insufficient";

export type DemoNotifyOut = {
  kind: "recommendation" | "safety" | "measure" | "none";
  title?: string | null;
  body?: string | null;
  delivered?: number;
  already_sent?: boolean;
};

export type DemoScenario = "ventilate_ok" | "block_heat" | "cooling_required" | "heat_guardrail" | "rain_block" | "dust_block" | "heat_alert" | "cold_alert" | "no_indoor" | "laundry_ok" | "laundry_rain" | "tropical_night" | "night_vent_later" | "humid_day" | "winter_condensation" | "estimate_night";

export type DemoScenarioInfo = {
  id: DemoScenario;
  label: string;
  description: string;
};

export type DemoScenarioList = {
  current: DemoScenario | null;
  items: Array<DemoScenarioInfo>;
};

export type DemoScenarioSelect = {
  scenario: DemoScenario;
};

export type DifficultReason = "no_device" | "cost_concern" | "window_hard" | "device_broken" | "heating_unavailable" | "other";

export type EmailChangeIn = {
  email: string;
  password: string;
};

export type EnvKey = "temp_c" | "humidity_pct" | "pty" | "wind_ms" | "pm10" | "pm25" | "pm10_grade" | "pm25_grade";

export type EnvValueOut = {
  key: EnvKey;
  value: number | null;
  unit: string;
  source: string;
  observed_at: string | null;
  fetched_at: string;
  quality: Quality;
  mode: Mode;
  note?: string | null;
};

export type ErrorBody = {
  code: ErrorCode;
  message: string;
};

export type ErrorCode = "AUTH_REQUIRED" | "FORBIDDEN" | "NOT_FOUND" | "VALIDATION_ERROR" | "DATA_STALE" | "PROVIDER_UNAVAILABLE" | "CONFLICT" | "RATE_LIMITED";

export type ErrorResponse = {
  error: ErrorBody;
};

export type ForecastHourOut = {
  valid_at: string;
  temp_c?: number | null;
  humidity_pct?: number | null;
  pty?: number | null;
  wind_ms?: number | null;
  sky?: number | null;
};

export type ForecastOut = {
  source: string;
  issued_at: string | null;
  fetched_at: string;
  quality: Quality;
  mode: Mode;
  hours?: Array<ForecastHourOut>;
  error_type?: ProviderErrorType | null;
};

export type HTTPValidationError = {
  detail?: Array<ValidationError>;
};

export type HeatingType = "individual_gas" | "district" | "central" | "electric" | "other" | "unknown";

export type HistoryItem = {
  type: HistoryItemType;
  id: string;
  occurred_at: string;
  recommendation_id?: string | null;
  action_code?: ActionCode | null;
  title?: string | null;
  response?: ActionResponse | null;
  reason?: DifficultReason | null;
  feeling?: ComfortFeeling | null;
  temperature_c?: number | null;
};

export type HistoryItemType = "recommendation" | "action" | "comfort" | "indoor";

export type HistoryResponse = {
  mode: Mode;
  items: Array<HistoryItem>;
  next_cursor?: string | null;
};

export type HomeResponse = {
  mode: Mode;
  household: HouseholdOut;
  status_sentence: string;
  data_status: DataStatus;
  recommendation: RecommendationOut;
  outdoor: OutdoorOut;
  indoor: IndoorOut | null;
  region_context: RegionContextOut;
  comfort_band?: ComfortBandOut | null;
  indoor_thermal?: IndoorThermalOut | null;
  notices: Array<Notice>;
  rule_version: string;
  my_responses: MyResponses;
  living_cards?: Array<LivingCardOut>;
  living_version?: string | null;
  safety_benefit?: BenefitOut | null;
  timeline?: Array<TimelineItemOut>;
  demo_scenario?: DemoScenario | null;
  generated_at: string;
};

export type HouseholdIn = {
  dong_code?: string | null;
  has_cooling?: YesNoUnknown;
  heating_type?: HeatingType;
  housing_type?: HousingType;
  monthly_usage_kwh?: number | null;
  cooling_power_w?: number | null;
  contract_type?: "low_voltage" | "high_voltage" | null;
  pays_electricity_separately?: YesNoUnknown | null;
  floor?: number | null;
  window_direction?: WindowDirection | null;
  building_id?: string | null;
  built_year?: number | null;
  built_era?: "A" | "B" | "C" | "D" | "E" | null;
  is_top_floor?: YesNoUnknown | null;
  meter_reading_day?: number | null;
  bill_discount_won?: number | null;
  last_bill_won?: number | null;
  monthly_budget_won?: number | null;
};

export type HouseholdOut = {
  id: string;
  mode: Mode;
  dong_code: string | null;
  region: RegionOut | null;
  has_cooling: YesNoUnknown;
  heating_type: HeatingType;
  housing_type: HousingType;
  created_at: string;
  updated_at: string;
  monthly_usage_kwh?: number | null;
  cooling_power_w?: number | null;
  contract_type?: "low_voltage" | "high_voltage" | null;
  pays_electricity_separately?: YesNoUnknown | null;
  floor?: number | null;
  window_direction?: WindowDirection | null;
  building_id?: string | null;
  built_year?: number | null;
  built_era?: "A" | "B" | "C" | "D" | "E" | null;
  is_top_floor?: YesNoUnknown | null;
  meter_reading_day?: number | null;
  bill_discount_won?: number | null;
  last_bill_won?: number | null;
  monthly_budget_won?: number | null;
  bill_so_far_won?: number | null;
  bill_so_far_on?: string | null;
};

export type HouseholdPatch = {
  dong_code?: string | null;
  has_cooling?: YesNoUnknown | null;
  heating_type?: HeatingType | null;
  housing_type?: HousingType | null;
  monthly_usage_kwh?: number | null;
  cooling_power_w?: number | null;
  contract_type?: "low_voltage" | "high_voltage" | null;
  pays_electricity_separately?: YesNoUnknown | null;
  floor?: number | null;
  window_direction?: WindowDirection | null;
  building_id?: string | null;
  built_year?: number | null;
  built_era?: "A" | "B" | "C" | "D" | "E" | null;
  is_top_floor?: YesNoUnknown | null;
  meter_reading_day?: number | null;
  bill_discount_won?: number | null;
  last_bill_won?: number | null;
  monthly_budget_won?: number | null;
  bill_so_far_won?: number | null;
};

export type HousingType = "apartment" | "row_multiplex" | "detached" | "officetel" | "other" | "unknown";

export type IndoorCreated = {
  observation_id: string;
  temperature_c: number;
  humidity_pct?: number | null;
  stickiness?: Stickiness | null;
  source: string;
  observed_at: string;
  entered_at: string;
};

export type IndoorIn = {
  temperature_c: number;
  humidity_pct?: number | null;
  method?: IndoorMethod;
  stickiness?: Stickiness | null;
  observed_at?: string | null;
  location?: string | null;
};

export type IndoorMethod = "thermometer" | "display";

export type IndoorOut = {
  observation_id: string | null;
  temperature_c: number;
  source: string;
  observed_at: string;
  entered_at: string;
  quality: Quality;
  humidity_pct?: number | null;
  stickiness?: Stickiness | null;
};

export type IndoorThermalOut = {
  valid: boolean;
  model_version: string;
  scenario: string;
  current?: ThermalLevel | null;
  reason?: string | null;
  inputs_used?: Array<string>;
  used_for_advice?: boolean;
  sample?: boolean;
  periods?: Array<ThermalPeriodOut>;
  current_relative?: ThermalLevel | null;
  peak_period?: "morning" | "afternoon" | "evening" | null;
  measure_suggested?: boolean;
  year_source?: "building" | "entered" | null;
};

export type LivingCardCode = "LAUNDRY_OK" | "LAUNDRY_HOLD" | "NIGHT_SETPOINT" | "NIGHT_TROPICAL" | "NIGHT_VENT_LATER" | "DEHUMIDIFY" | "DEHUMIDIFIER_NOT_AT_NIGHT" | "CONDENSATION_VENT";

export type LivingCardDoneOut = {
  code: LivingCardCode;
  already_done: boolean;
};

export type LivingCardKind = "laundry" | "night" | "dehumidify" | "condensation";

export type LivingCardOut = {
  code: LivingCardCode;
  kind: LivingCardKind;
  title: string;
  message: string;
  basis: Array<string>;
  respondable?: boolean;
  done_today?: boolean;
};

export type LocationUse = {
  description: string;
  stored: boolean;
  legal_review: "pending" | "done";
};

export type LoginIn = {
  login_id: string;
  password: string;
  remember?: boolean;
};

export type MetaOut = {
  mode: Mode;
  rule_version: string;
  region_context_status: string;
  demo_scenarios_enabled: boolean;
  demo_now?: string | null;
  password_reset_available?: boolean;
  consent_version?: string | null;
};

export type Mode = "demo" | "live";

export type MyResponses = {
  action?: ActionResponse | null;
  action_reason?: DifficultReason | null;
  comfort?: ComfortFeeling | null;
};

export type Notice = {
  code: NoticeCode;
  message: string;
};

export type NoticeCode = "ALERTS_NOT_CONNECTED" | "HEAT_RULES_V1" | "DEMO_DATA" | "REGION_UNKNOWN" | "REGION_CONTEXT_PENDING" | "REGION_CONTEXT_UNCONFIRMED" | "PROVIDER_KEY_PENDING";

export type NotifyPrefsOut = {
  safety?: boolean;
  recommendation: boolean;
  living: boolean;
  outfit?: boolean;
};

export type OptionalEffect = {
  item: string;
  still: string;
  lose: string;
};

export type Outcome = "advice" | "hold" | "no_match";

export type OutdoorOut = {
  values: Record<string, EnvValueOut>;
  station: StationOut | null;
  grid: Record<string, number> | null;
  errors: Array<ProviderErrorOut>;
  forecast?: ForecastOut | null;
};

export type OutfitPushOut = {
  window_start: string;
  window_end: string;
};

export type ParticipationCodeIn = {
  code: string;
};

export type PasswordResetConfirmIn = {
  token: string;
  new_password: string;
};

export type PasswordResetRequestIn = {
  login_id: string;
  email: string;
};

export type PreferencesOut = {
  notify: NotifyPrefsOut;
  quiet: QuietPrefsOut;
  vent_start: VentStartPrefsOut | null;
  outfit_push?: OutfitPushOut | null;
};

export type PreferencesPatch = {
  notify_recommendation?: boolean | null;
  notify_living?: boolean | null;
  notify_outfit?: boolean | null;
  quiet_enabled?: boolean | null;
  quiet_start?: string | null;
  quiet_end?: string | null;
  vent_start_c?: number | null;
  accept_suggestion?: boolean;
};

export type ProviderErrorOut = {
  provider: string;
  error_type: ProviderErrorType;
  result_code?: string | null;
  result_msg?: string | null;
  occurred_at: string;
};

export type ProviderErrorType = "not_configured" | "key_inactive" | "access_denied" | "quota_exceeded" | "bad_request" | "no_data" | "station_not_found" | "upstream_unavailable" | "parse_error" | "unknown";

export type PushConfigOut = {
  enabled: boolean;
  public_key?: string | null;
  subscription_count?: number;
  daily_cap: number;
  quiet_enabled?: boolean;
  quiet_start: string;
  quiet_end: string;
};

export type PushKeys = {
  p256dh: string;
  auth: string;
};

export type PushSubscriptionIn = {
  endpoint: string;
  keys: PushKeys;
};

export type PushSubscriptionOut = {
  subscribed: boolean;
  subscription_count: number;
};

export type PushTestOut = {
  delivered: number;
};

export type PushUnsubscribeIn = {
  endpoint: string;
};

export type Quality = "valid" | "stale" | "missing" | "suspect" | "imputed";

export type QuietPrefsOut = {
  enabled: boolean;
  start: string;
  end: string;
  is_default: boolean;
  default_start: string;
  default_end: string;
};

export type RecommendationOut = {
  recommendation_id: string;
  mode: Mode;
  action_code: ActionCode;
  outcome: Outcome;
  secondary_action?: ActionCode | null;
  title: string;
  message: string;
  reason_codes: Array<string>;
  alternatives: Array<string>;
  withheld: Array<ActionCode>;
  data_status: DataStatus;
  rule_version: string;
  model_version?: string | null;
  snapshot_id: string;
  created_at: string;
  valid_until: string;
  control_allowed?: boolean;
};

export type RegionContextOut = {
  status: string;
  indicator?: string | null;
  value?: number | null;
  unit?: string | null;
  base_year?: string | null;
  direction?: string | null;
  source?: string | null;
  display_text: string;
  sample_count?: number;
  nodata_count?: number;
  summary_method?: string | null;
  value_min?: number | null;
  value_max?: number | null;
};

export type RegionOut = {
  dong_code: string;
  sido: string;
  sigungu: string;
  eupmyeondong: string;
  label: string;
};

export type RegionSearchResponse = {
  items: Array<RegionOut>;
};

export type ReportOut = {
  report_version: string;
  period_days: number;
  ventilation_done_count?: number;
  saved_cooling_minutes?: number;
  saved_kwh?: number | null;
  saved_won?: number | null;
  tariff_confirmed?: boolean;
  tariff_basis?: "household" | "partial" | "assumed" | null;
  protected_minutes?: number;
  protective_done_count?: number;
  comfort_total?: number;
  comfort_ok_count?: number;
  comfort_ok_rate?: number | null;
  hot_to_ok_count?: number;
};

export type SignUpIn = {
  login_id: string;
  password: string;
  email: string;
  age_over_14?: boolean;
};

export type StationOut = {
  station_name: string;
  addr?: string | null;
  distance_km?: number | null;
};

export type Stickiness = "dry" | "ok" | "sticky";

export type SunDayOut = {
  key: string;
  label: string;
  day: string;
  facing_min: number;
  sunny_min: number;
  uncertain_min: number;
  estimated: boolean;
  intervals: Array<SunIntervalOut>;
  open_ratio_pct?: number | null;
};

export type SunIntervalOut = {
  start: string;
  end: string;
};

export type SunlightOut = {
  status: "ready" | "needs_input" | "not_available";
  window_azimuth_deg?: number | null;
  window_azimuth_corrected?: boolean;
  missing?: Array<string>;
  sunlight_version?: string | null;
  building?: BuildingOut | null;
  floor?: number | null;
  window_direction?: WindowDirection | null;
  days?: Array<SunDayOut>;
};

export type TariffPlanOut = {
  tariff_source: string;
  tariff_effective_from: string;
  period_start: string;
  period_end: string;
  period_basis: "meter_day" | "calendar_month";
  prorated: boolean;
  contract_type: "low_voltage" | "high_voltage";
  contract_basis: "household" | "assumed";
  discount_won: number;
  last_usage_kwh?: number | null;
  last_usage_basis?: "entered_kwh" | "from_bill" | null;
  budget_won?: number | null;
  budget_kwh?: number | null;
  budget_too_low?: boolean;
  delta_kwh?: number | null;
  delta_cooling_hours?: number | null;
  delta_cooling_hours_per_day?: number | null;
  days_total: number;
  days_left: number;
  bill_so_far_won?: number | null;
  bill_so_far_on?: string | null;
  daily_allowance_won?: number | null;
  daily_allowance_basis?: "so_far" | "even" | null;
  daily_allowance_days?: number | null;
  over_budget?: boolean;
};

export type ThermalLevel = "low" | "mid" | "high";

export type ThermalPeriodOut = {
  key: "morning" | "afternoon" | "evening";
  level?: ThermalLevel | null;
  relative?: ThermalLevel | null;
};

export type TimelineItemOut = {
  at?: string | null;
  action_code: ActionCode;
  basis: "now" | "secondary_cooling" | "forecast_ventilation";
  temp_c?: number | null;
  muggy?: boolean;
};

export type ValidationError = {
  loc: Array<string | number>;
  msg: string;
  type: string;
  input?: unknown;
  ctx?: Record<string, unknown>;
};

export type VentStartPrefsOut = {
  value_c: number;
  recommended_c: number;
  is_default: boolean;
  min_c: number;
  max_c: number;
  step_c: number;
  suggestion?: VentSuggestionOut | null;
};

export type VentSuggestionOut = {
  suggested_c: number;
  direction: "lower" | "raise";
  window_days: number;
  from_c: number;
  to_c: number;
  answers: number;
  matching: number;
  days?: number;
};

export type WindowDirection = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

export type YesNoUnknown = "yes" | "no" | "unknown";
