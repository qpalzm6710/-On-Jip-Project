// 모든 화면 문구. 전부 "팀 검토 대상"이다. 기준은 Figma v3 페이지 "03 v3 주민 화면"(1jrbYkrOg4Z1P3DMhCrum2).
// [Figma 외]: Figma에 없는 상태의 문구(v2 때부터). [v3 새 문구]: v3 작업에서 새로 만든 문구 — 팀 검토 대상.
import type { ActionCode, ActionResponse, CodeStatus, ComfortFeeling, DifficultReason, HeatingType, HousingType, LivingCardCode, YesNoUnknown } from '../contracts';

/** "22:30" → "오후 10:30", "07:00" → "오전 7시". 서버 설정값(한국 시간)을 화면 말로 바꾼다. */
export function hhmm(value: string): string {
  const [hour, minute] = value.split(':').map(Number);
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour < 12 ? '오전' : '오후'} ${h}${minute ? `:${String(minute).padStart(2, '0')}` : '시'}`;
}

/** 방해 금지 시간 범위를 말로: 자정을 넘으면 "다음 날"을 붙인다(D-078). "22:30","07:00" → "오후 10:30부터 다음 날 오전 7시까지". */
export function quietRange(start: string, end: string): string {
  return `${hhmm(start)}부터 ${start > end ? '다음 날 ' : ''}${hhmm(end)}까지`;
}

/** 한 줄용 짧은 범위: "22:30","07:00" → "오후 10:30~오전 7시" */
export function quietShort(start: string, end: string): string {
  return `${hhmm(start)}~${hhmm(end)}`;
}

export const ko = {
  brand: '시온',
  skipLink: '본문으로 바로 가기', // [Figma 외]

  // ModePill: "라벨 · 문구". 시연 상황을 고른 화면은 라벨 자리에 시연 상황 이름이 들어간다.
  notice: {
    live: { label: '시범 운영', text: '폭염 4단계 기준 · 특보 미연결' },
    demo: { label: '시연 데이터', text: '실제 날씨가 아니에요' },
    scenario: (name: string) => `시연 상황: ${name}`,
    demoClock: (at: string) => `${at} 기준 시나리오`,
  },

  common: {
    back: '뒤로',
    loading: '불러오고 있어요', // [Figma 외]
    retry: '다시 시도', // [Figma 외]
    saving: '저장하고 있어요', // [Figma 외]
    saved: '저장했어요', // [Figma 외]
    saveFailed: '저장하지 못했어요. 다시 시도해 주세요.', // [Figma 외]
    serverError: '안내를 불러오지 못했어요.', // [Figma 외]
    serverErrorHint: '잠시 뒤에 다시 시도해 주세요.', // [Figma 외]
    offlineTitle: '인터넷 연결이 끊겼어요', // [Figma 외]
    offlineText: '지난 안내를 보여 드려요. 연결되면 응답할 수 있어요.', // [Figma 외]
    missing: '자료 없음',
    stale: '오래된 자료',
    suspect: '확인 필요', // [Figma 외]
    unknownDash: '–',
  },

  // 01 시작. v3에서 설명 목록·예시 온도 자를 없앴다. demo임은 맨 위 공지 알약이 밝힌다(QA X7-d).
  start: {
    intro: ['덥거나 추운 날,', '지금 할 일을 알려 드려요'],
  },

  // [참여 코드 로그인 디자인 v1] 01 시작의 '시작하기' 자리. 팀 검토 대상
  login: {
    title: '참여 코드를 입력해 주세요',
    lead: '담당자에게 받은 안내문에 있는 6자리 코드예요.',
    inputLabel: '참여 코드 6자리',
    hint: '영문과 숫자 6자리 · 대소문자 구분 없음',
    submit: '들어가기',
    submitting: '확인하고 있어요', // [디자인 외]
    wrong: '코드를 찾지 못했어요. 안내문의 코드를 다시 확인해 주세요.',
    locked: '잠시 후 다시 시도해 주세요. (5분 뒤 다시 입력 가능)',
    lost: '코드를 잃어버렸어요',
    lostTitle: '담당 기관에 다시 받을 수 있어요.',
    lostText: '안내문 뒷면의 담당 기관에 문의해 주세요. 코드를 다시 받으면 지금까지의 기록이 그대로 이어져요.',
    demo: '코드 없이 시연 보기',
    foot: '이름이나 연락처는 받지 않아요 · 이 기기에서는 다음부터 바로 열려요',
  },

  setup: {
    progress: (step: number, total: number) => `${step} / ${total}`,
    progressLabel: (step: number, total: number) => `${total}단계 중 ${step}단계`, // [Figma 외] 스크린리더용
    next: '다음',
    finish: '저장하고 안내 보기', // [Figma 외]
    unknown: '잘 모르겠어요',
    unknownHint: '나중에 바꿀 수 있어요',
    dong: {
      title: '어느 동네에 사세요?',
      lead: '가까운 곳의 날씨와 미세먼지를 찾는 데만 써요.',
      searchLabel: '동네 이름 검색', // [Figma 외] 입력 이름
      searchPlaceholder: '예: 행궁동', // [Figma 외]
      clear: '검색어 지우기', // [v3 새 문구] 지우기 아이콘 버튼 이름
      searching: '찾고 있어요', // [Figma 외]
      noResult: '찾은 동네가 없어요. 이름을 다시 확인해 주세요.', // [Figma 외]
      broadened: (t: string) => `‘${t}’(으)로 찾은 동네예요. 행정동 이름은 수내1동처럼 숫자가 붙기도 해요.`,
    },
    cooling: { title: '에어컨 같은 냉방기가 있나요?', lead: '냉방 안내를 할지 정하는 데 써요.' }, // [Figma 외]
    heating: { title: '난방은 어떻게 하세요?', lead: '난방 안내를 할 때 참고해요.' }, // [Figma 외]
    housing: { title: '어떤 집에 사세요?', lead: '집 구조에 맞는 안내를 준비하는 데 써요.' }, // [Figma 외]
    // [D-037] 전기요금 관련 제도(탄소중립포인트·에너지캐시백)는 본인 명의로 따로 내는 집만 가입할 수 있다
    electricity: { title: '전기요금을 따로 내나요?', lead: '관리비에 들어 있는지에 따라 안내할 수 있는 제도가 달라요.' },
    saveFailed: '저장하지 못했어요. 다시 시도해 주세요.', // [Figma 외]
  },

  options: {
    has_cooling: { yes: '있어요', no: '없어요', unknown: '잘 모르겠어요' } satisfies Record<YesNoUnknown, string>,
    heating_type: {
      individual_gas: '개별난방 (가스보일러)', district: '지역난방', central: '중앙난방', electric: '전기 난방기기', other: '그 밖의 방식', unknown: '잘 모르겠어요',
    } satisfies Record<HeatingType, string>,
    housing_type: {
      apartment: '아파트', row_multiplex: '연립·다세대', detached: '단독주택', officetel: '오피스텔', other: '그 밖의 주택', unknown: '잘 모르겠어요',
    } satisfies Record<HousingType, string>,
    pays_electricity_separately: { yes: '네, 따로 내요', no: '아니요, 관리비에 들어 있어요', unknown: '잘 모르겠어요' } satisfies Record<YesNoUnknown, string>,
  },

  header: {
    regionUnknown: '동네 모름', // [Figma 외]
    menuLabel: '메뉴 열기', // [Figma 외] v3에서는 04 상세의 더보기 버튼
    menuClose: '메뉴 닫기', // [Figma 외][QA X7]
    menuEdit: '우리 집 정보 바꾸기', // [Figma 외]
    menuHistory: '내 기록', // [Figma 외]
    menuNew: '새로 등록하기', // [Figma 외][QA X2]
    toSettings: '우리 집', // [v3 새 문구] 홈 머리글 사람 아이콘 버튼 이름
  },

  // [v3] 하단 메뉴
  nav: { label: '주요 메뉴', home: '홈', history: '기록', benefits: '제도 안내', settings: '우리 집' },

  // [Figma 외][QA X2] 새로 등록 확인 시트
  newRegistration: {
    title: '새로 등록할까요?',
    text: '새로 등록하면 지금까지의 기록은 이 기기에서 보이지 않아요',
    confirm: '새로 등록',
    cancel: '취소',
  },

  home: {
    title: (dong: string | null) => dong ? `${dong}의 지금` : '우리 집의 지금', // 동네 모름은 [v3 새 문구]. 지역을 지어내지 않는다
    basedOn: (t: string) => `${t} 기준`, // 안내를 만든 시각
    nowTitle: '지금 할 일',
    evidenceLink: '판단 근거',
    cardsLabel: '지금 할 일 카드', // [v3 새 문구] 가로 넘김 영역 이름
    filterLabel: '카드 거르기', // [v3 새 문구]
    filters: { all: '전체', ventilate: '환기', hvac: '냉난방', air: '공기' },
    comfortQuestion: '지금 집 안은 어떠세요?',
    detailMeta: (dong: string | null, t: string) => `${dong ?? '동네 모름'} · ${t} 기준`,
    fetchedAt: (t: string) => `바깥 자료는 ${t}에 확인했어요`, // [Figma 외][QA X7] 외부 자료를 가져온 시각
    validUntil: (t: string) => `${t}까지 유효한 안내예요`,
    expired: '유효 시간이 지난 안내예요. 새 안내를 불러와 주세요.', // [Figma 외]
    reload: '새 안내 불러오기', // [Figma 외]
    loading: '안내를 불러오고 있어요', // [Figma 외]
    scenarioLabel: '시연 상황',
    comfortTitle: '집 안은 지금 어떤가요?',
    indoorLine: (v: string, t: string) => `집 안 ${v} · ${t} 입력`, // [QA X3·C7] v3 알약 문구
    indoorLineDemo: (v: string) => `집 안 ${v} · 시연 데이터`, // [Figma 외][QA X3]
    indoorLineUnknown: '집 안 온도 모름', // [QA X3·C7]
    indoorEdit: '집 안 온도 고치기', // [QA X3·C7] v3 연필 버튼 이름
    indoorAdd: '집 안 온도 입력하기', // [QA X3·C7] v3 연필 버튼 이름
    indoorSheetTitle: '집 안 온도', // [v3 새 문구] 입력 시트 제목
    indoorLabel: '집 안 온도(°)', // [Figma 외]
    // [D-036] 어디서 읽은 온도인지. 룸콘·에어컨 표시값은 습도 없이 온도만 받는다.
    indoorMethodLabel: '어디서 읽은 온도인가요?',
    indoorMethods: { thermometer: '온습도계', display: '룸콘·에어컨 표시' },
    indoorDisplayHint: '룸콘·에어컨 표시는 기기가 있는 곳의 온도라 앉은 자리와 다를 수 있어요. 습도를 몰라 창문 판단은 보류돼요.',
    indoorStickyLabel: '지금 집 안 공기는 어때요? (선택)',
    indoorSticky: { dry: '보송해요', ok: '보통이에요', sticky: '끈적해요' },
    indoorLineDisplay: (v: string, t: string) => `집 안 ${v} · 룸콘·에어컨 표시 · ${t} 입력`,
    indoorLineHumidity: (v: string, rh: string, t: string) => `집 안 ${v} · 습도 ${rh} · ${t} 입력`,
    // [D-036] 집 안 습도를 몰라 창문 판단을 보류했을 때
    humidityHold: '집 안 습도를 몰라 창문 판단은 보류했어요. 온습도계가 있으면 습도도 넣어 주세요.',
    indoorHumidityLabel: '습도(%) · 온습도계가 있을 때만', // [D-029] 선택 입력
    indoorHumidityHint: '습도를 적으면 바깥 공기가 더 보송한지도 함께 따져요. 없으면 비워 두세요.', // [D-029]
    indoorSave: '온도 저장', // [Figma 외]
    indoorCancel: '닫기', // [Figma 외]
    indoorHint: '온도계가 없으면 입력하지 않아도 돼요.', // [Figma 외]
    heatingHint: '난방이 어렵다면 ‘하기 어려워요’를 눌러 이유를 남겨 주세요.',
    coolingHint: '냉방이 어렵다면 ‘하기 어려워요’를 눌러 이유를 남겨 주세요.', // [Figma 외]
    withheldBy: (hazards: string) => `${hazards} 때문에 환기를 보류했어요.`, // Figma: "온도만 보면 환기할 수 있지만, 공기 질 때문에 보류했어요." deviations 참고
    savedResponse: (label: string) => `‘${label}’로 저장했어요`, // [Figma 외]
    answered: (label: string, reason: string | null) => reason ? `‘${label}’로 남겼어요. ${reason}` : `‘${label}’로 남겼어요.`, // [Figma 외][QA X6]
    evidenceNote: '바깥 값은 집 안 온도가 아니에요. 집 안 상태는 직접 입력한 값만 써요.',
    noticesTitle: '알려 드려요', // [Figma 외] 서버 공지 원문
    ruleVersion: (v: string) => `규칙 버전 ${v}`, // [Figma 외]
  },

  actionTitle: {
    VENTILATE: '창문을 열어 환기해 보세요', // [1단계] 환기 골든타임
    BLOCK_HEAT: '창문을 닫고 햇빛을 가려 주세요', // [2단계] 열기 유입 차단
    CLOSE_WINDOW: '창문을 닫아 두세요',
    USE_HEATING: '난방을 켜 주세요',
    USE_COOLING: '냉방을 켜 주세요', // [3·4단계] 필수 냉방
    GO_SHELTER: '시원한 곳으로 잠시 피해 주세요', // D-046 전 기록 표시용
    HEAT_WARNING: '더위에 조심해 주세요', // [D-046] 냉방기가 없는 가구. 냉방을 말하지 않는다
    CHECK_COMFORT: '집 안은 지금 어떤가요?',
    KEEP_SETTING: '지금은 특별히 바꿀 것이 없어요',
    HOLD_DATA_MISSING: '필요한 자료가 없어 환기 안내를 쉬고 있어요', // [Figma 외][QA X1]
  } satisfies Record<ActionCode, string>,

  // [Figma 외][QA X1] 보류 제목: 어떤 자료 때문인지 그대로 말한다
  holdTitle: {
    air: '미세먼지 자료가 없어 환기 안내를 쉬고 있어요',
    airStale: '미세먼지 자료가 오래돼 환기 안내를 쉬고 있어요',
    weather: '날씨 자료가 없어 환기 안내를 쉬고 있어요',
    weatherStale: '날씨 자료가 오래돼 환기 안내를 쉬고 있어요',
    both: '날씨와 미세먼지 자료가 없어 환기 안내를 쉬고 있어요',
    region: '동네를 몰라 환기 안내를 쉬고 있어요',
    indoor: '집 안 온도를 몰라 환기 안내를 쉬고 있어요',
  },
  // 보류 본문 = 원인 + 지금 할 수 있는 일
  holdNext: '창문을 열기 전에 바깥 상태를 직접 살펴보고, 덥거나 추운지 알려 주세요.',
  holdNextIndoor: '집 안 온도를 입력하면 바깥과 비교해 안내할 수 있어요.',
  holdNextRegion: '‘우리 집 정보 바꾸기’에서 동네를 고르면 바깥 자료를 찾을 수 있어요.',
  holdCause: {
    weather: '기상청 자료를 지금 받을 수 없어요.',
    weatherStale: '기상청 자료가 오래됐어요.',
    airStale: '미세먼지 자료가 오래됐어요.',
  },

  // [Figma 외][QA X1] 규칙 v0.1: 주민의 답을 따른다. 온도 숫자로 건강 기준을 정하지 않는다.
  comfortAdvice: {
    coolingTitle: '냉방을 켜 보세요',
    cooling: '덥다고 하셨어요. 냉방을 켜 보세요.',
    coolingNoDeviceTitle: '집 안을 시원하게 해 주세요',
    coolingNoDevice: '덥다고 하셨어요. 냉방기가 없거나 확인되지 않았어요. 어렵다면 ‘하기 어려워요’로 이유를 남겨 주세요.',
    heatingTitle: '난방을 켜 보세요',
    heating: '춥다고 하셨어요. 난방을 켜 보세요.',
    heatingUnknownTitle: '집 안을 따뜻하게 해 주세요',
    heatingUnknown: '춥다고 하셨어요. 난방 방식이 확인되지 않았어요. 어렵다면 ‘하기 어려워요’로 이유를 남겨 주세요.',
    noRuleTitle: '지금 규칙으로는 따로 권할 행동이 없어요',
    noRuleHot: '덥다고 하셨지만 지금 규칙에는 맞는 안내가 없어요. 냉방이나 환기는 직접 판단해 주세요.',
    noRuleCold: '춥다고 하셨지만 지금 규칙에는 맞는 안내가 없어요. 난방은 직접 판단해 주세요.',
    withCloseCooling: '덥다고 하셨어요. 창문을 닫은 채로 냉방을 켜 보세요.',
    withCloseCoolingHot: '집 안이 더워서 창문을 열어 식히기 어려워요. 창문을 닫은 채로 냉방을 켜 주세요.',
    withCloseHeating: '춥다고 하셨어요. 창문을 닫은 채로 난방을 켜 보세요.',
  },

  // 본문은 reason_codes에 따라 고른다. 숫자는 서버 값에서만 만든다.
  actionBody: {
    ventilate: (diff: string | null) => diff ? `바깥이 집 안보다 ${diff} 낮고, 비 소식과 미세먼지 걱정이 없어요.` : '바깥이 집 안보다 시원하고, 비 소식과 미세먼지 걱정이 없어요.',
    airBad: '미세먼지가 나쁨 수준이에요. 공기가 나아지면 다시 알려 드릴게요.',
    precipitation: '비나 눈 소식이 있어요. 그치면 다시 알려 드릴게요.', // [Figma 외]
    wind: '바람이 강해요. 바람이 잦아들면 다시 알려 드릴게요.', // [Figma 외]
    coldAlert: '한파 주의 상황이에요. 요금보다 건강이 먼저예요. 집 안을 따뜻하게 유지해 주세요.',
    heatAlert: '폭염 주의 상황이에요. 요금보다 건강이 먼저예요. \n집 안을 시원하게 유지해 주세요.', // [Figma 외]
    checkComfort: '집 안 온도를 몰라서 환기 안내를 보류했어요. 느낌을 고르거나 온도를 입력해 주세요.',
    keepSetting: '지금은 환기를 권할 조건이 확인되지 않았어요. 집 안 느낌을 알려 주세요.', // [Figma 외]
  },

  hazard: { AIR_QUALITY_BAD: '공기 질', PRECIPITATION: '비나 눈', STRONG_WIND: '강한 바람' } as Record<string, string>,

  responses: { done: '했어요', difficult: '하기 어려워요', later: '나중에' } satisfies Record<ActionResponse, string>,
  feelings: { hot: '더워요', ok: '딱 좋아요', cold: '추워요' } satisfies Record<ComfortFeeling, string>,

  sheet: {
    title: '어떤 점이 어려우세요?',
    lead: '고른 이유는 지원이 필요한 곳을 살피는 데만 써요.',
    // [QA X6] 기록·담당자 화면에 쓰는 사유 이름. 시트의 선택지는 행동별로 고른다(DifficultySheet).
    reasons: {
      window_hard: '창문을 열거나 닫기 어려워요', no_device: '냉방기가 없어요', device_broken: '냉방기가 고장 났어요',
      cost_concern: '요금이 걱정돼요', heating_unavailable: '난방이 안 돼요', other: '다른 이유가 있어요',
    } satisfies Record<DifficultReason, string>,
    windowOpen: '창문을 열기 어려워요', // [QA X6]
    windowClose: '창문을 닫기 어려워요', // [QA X6]
    save: '저장하기',
    close: '닫기',
  },

  // [v3] 04 안내 상세
  detail: {
    back: '홈으로', // [v3 새 문구] 그림 카드 위 뒤로 버튼 이름
    tabsLabel: '안내 내용', // [v3 새 문구]
    tabs: { guide: '안내', evidence: '판단 근거', history: '기록' },
    statsLabel: '지금 숫자', // [v3 새 문구]
    validStat: (t: string) => `${t}까지`,
    outdoorStat: (v: string) => `바깥 ${v}`,
    indoorStat: (v: string) => `집 안 ${v}`,
    outdoorMissing: '바깥 자료 없음',
    indoorMissing: '집 안 모름',
    difficultShort: '어려워요',
    later: '나중에 할게요',
    historyEmpty: '이 안내에 남긴 기록이 아직 없어요.', // [v3 새 문구]
    outdoorRulerMissing: '바깥 기온 자료가 없어 온도를 비교하지 않았어요.', // [v3 새 문구]
  },

  // [v3] 03 카드의 근거 요약. 숫자·이름은 서버 값만 쓴다.
  card: {
    ventilateReason: (d: string | null) => d ? `바깥이 집 안보다 ${d} 시원해요` : '바깥이 집 안보다 시원해요', // Figma 03
    alertReason: '요금보다 건강이 먼저예요', // Figma 05
    validUntil: (t: string) => `${t}까지`,
    airTitle: (grade: string) => `미세먼지 ${grade}`,
    airMissingTitle: '미세먼지 자료 없음',
    weatherTitle: (t: string) => `바깥 ${t}`,
    weatherMissingTitle: '날씨 자료 없음', // [v3 새 문구]
    outdoorMissingTitle: '바깥 자료 없음', // [v3 새 문구] 동네 모름
    source: (who: string, where: string | null) => where ? `${who} · ${where}` : who,
    pty: (v: string) => `강수 ${v}`,
    stale: (s: string) => `오래된 자료 · ${s}`,
    measured: (t: string) => `${t} 측정`,
    observed: (t: string) => `${t} 관측`,
    checked: (t: string) => `${t}에 확인`, // [v3 새 문구] 자료가 없을 때 확인 시각
  },

  ruler: {
    outdoor: '바깥',
    indoor: '집 안',
    diff: (d: string) => `${d} 차이`,
    indoorUnknown: '집 안 온도 모름',
    sr: (o: string, i: string | null, d: string | null) => i === null ? `바깥 ${o}, 집 안 온도 모름` : `바깥 ${o}, 집 안 ${i}, ${d} 차이`,
  },

  evidence: {
    temp_c: '바깥 기온', humidity_pct: '습도', pty: '강수', wind_ms: '바람', pm10_grade: '미세먼지', pm25_grade: '초미세먼지',
    indoor: '집 안 온도', regionContext: '우리 동네 더위 강도', regionPending: '준비 중',
    // [v3 새 문구] D-025: 등급 방향이 미확인이라 참고용임을 반드시 함께 보여 준다.
    regionUnconfirmed: '기준 확인 중',
    regionHigherHotter: '높을수록 더움', // [D-045] 행궁동 표본으로 등급 방향 확인
    regionSamples: (n: number, nodata: number) => nodata > 0
      ? `주변 ${n + nodata}곳 중 ${n}곳 중앙값 (자료 없음 ${nodata}곳)`
      : `주변 ${n}곳 중앙값`,
    regionOutdoorOnly: '실외 더위 강도예요. 집 안 온도와는 달라요.',
    // [D-048] 계절별 환기 시작 온도의 근거
    comfortBand: '최근 7일 평균기온',
    comfortBandNote: (lower: number, upper: number, start: number) => `이 시기 쾌적 범위 ${lower}~${upper}℃, 집 안 ${start}℃부터 환기를 권해요(기상청 ASOS 일자료).`,
    comfortBandFixed: (start: number) => `집 안 ${start}℃부터 환기를 권해요(고정 기준).`,
    indoorUnknown: '모름', // [Figma 외]
    observed: (source: string, t: string | null) => t ? `${source}, ${t} 관측` : `${source}, 관측 시각 없음`,
    measured: (source: string, t: string | null) => t ? `${source}, ${t} 측정` : `${source}, 측정 시각 없음`,
    noTime: '관측 시각 없음', // [Figma 외]
    // [D-032] 앞으로 6시간 예보. 예보는 관측이 아니므로 '발표' 시각을 쓴다.
    forecast: '앞으로 6시간',
    forecastMissing: '예보 자료 없음',
    forecastLabel: (t: string) => `${t} 예보`, // 관측값으로 읽히지 않게 줄마다 '예보'를 붙인다
    forecastHumidity: (rh: number) => `습도 ${rh}%`,
    forecastPty: (name: string) => name === '없음' ? '강수 없음' : name,
    forecastSource: (demo: boolean, t: string | null) => `${demo ? '시연 예보' : '기상청 초단기예보'}, ${t ? `${t} 발표` : '발표 시각 없음'}`,
    indoorManual: (t: string) => `집 안 온도는 ${t}에 직접 입력.`,
    indoorDisplay: (t: string) => `집 안 온도는 ${t}에 룸콘·에어컨 표시값으로 입력. 앉은 자리와 다를 수 있어요.`,
    indoorDemo: '집 안 온도는 시연 데이터예요.', // [Figma 외]
    regionPendingNote: '동네 열환경은 경기기후플랫폼 자료를 확인하고 있어요.',
    station: (name: string) => name.trim().endsWith('측정소') ? name.trim() : `${name.trim()} 측정소`, // [QA X7] '측정소 측정소' 방지
    sources: { kma: '기상청 초단기실황', airkorea: '에어코리아', demo: '시연 데이터' } as Record<string, string>,
    ptyCodes: { 0: '없음', 1: '비', 2: '비와 눈', 3: '눈', 4: '소나기', 5: '빗방울', 6: '빗방울과 눈날림', 7: '눈날림' } as Record<number, string>, // 기상청 활용가이드 261019 PTY 표
    grade: { 1: '좋음', 2: '보통', 3: '나쁨', 4: '매우 나쁨' } as Record<number, string>, // [QA X7] 표시용 띄어쓰기
  },

  // [D-037] 4단계 안전 안내 중 붙는 제도 안내(경기 기후보험 청구)
  safetyBenefit: { label: '알아 두세요', contact: (c: string) => `문의: ${c}` },

  dataStatus: {
    weatherMissing: '날씨 자료 없음', // [Figma 외]
    airMissing: '미세먼지 자료 없음',
    weatherStale: '날씨 자료가 오래됐어요', // [Figma 외]
    airStale: '미세먼지 자료가 오래됐어요', // [Figma 외]
    missingWithheld: (who: string, t: string) => `${who} 응답이 없어 환기 안내를 쉬고 있어요. ${t}에 확인했어요.`,
    missingPlain: (who: string, t: string) => `${who} 응답이 없어요. ${t}에 확인했어요.`, // [Figma 외]
    staleText: (t: string) => `${t}에 관측한 값이라 참고만 해 주세요.`, // [Figma 외]
    weatherWho: '기상청', // [Figma 외]
    airWho: '측정소',
    regionUnknown: '동네를 고르지 않아 바깥 자료를 찾지 않았어요.', // [Figma 외]
    checkedAt: (t: string) => `${t}에 확인했어요.`, // [Figma 외]
  },

  // [Figma 외][QA E2] 미세먼지를 못 받은 원인별 문구(키 미활성은 로그·STATUS에만 구분)
  airCause: {
    stationNotFound: '가까운 측정소를 찾지 못해 미세먼지를 확인할 수 없어요',
    noValue: '측정소에 지금 값이 없어요',
    fetchFailed: '미세먼지 정보를 불러오지 못했어요',
  },

  history: {
    title: '내 기록',
    lead: '이 기기에 저장된 기록',
    today: '오늘',
    yesterday: '어제',
    empty: '아직 남긴 기록이 없어요.', // [Figma 외]
    toHome: '홈으로', // [v3 새 문구]
    more: '이전 기록 더 보기', // [Figma 외]
    statsLabel: '오늘 요약', // [v3 새 문구]
    // [v3 새 문구] 체감형 '안심·절약 기록' 리포트 (D-026). 팀 검토 대상
    report: {
      title: (days: number) => `최근 ${days}일 우리 집 기록`,
      note: '남겨 주신 응답으로 계산한 예상값이에요.',
      // [D-030] 금액이 무엇을 기준으로 계산됐는지. 가구가 입력한 값이 있으면 그 사실을 밝힌다.
      basisHousehold: '입력하신 지난달 사용량과 에어컨 소비전력으로 계산했어요. 실제 요금과는 다를 수 있어요.',
      editTariff: '우리 집 값으로 계산하기',
      savedTitle: '환기로 냉방을 쉰 시간(어림)',
      savedCount: (n: number) => `환기 ${n}번 실천`,
      savedWon: (won: number) => `약 ${won.toLocaleString('ko-KR')}원 덜 든 것으로 어림돼요`,
      savedKwh: (kwh: number) => `전기 약 ${kwh.toFixed(1)}kWh 덜 쓴 것으로 어림돼요`,
      savedWonNeedsInput: '우리 집 값을 입력하면 금액을 계산해 드려요',
      protectedTitle: '더위를 피한 건강 보호 시간',
      protectedCount: (n: number) => `냉방 안내 ${n}번 실천`, // 쉼터 안내는 하지 않는다(D-046)
      comfortTitle: '집 안이 딱 좋았던 비율',
      comfortRate: (pct: number) => `${pct}%`,
      comfortNone: '아직 체감을 남기지 않으셨어요',
      hotToOk: (n: number) => `더워요 → 딱 좋아요 ${n}번`,
      hours: (h: number, m: number) => h === 0 ? `${m}분` : m === 0 ? `${h}시간` : `${h}시간 ${m}분`,
      empty: '아직 계산할 기록이 없어요.',
    },
    stats: { recommendations: '오늘 안내', done: '했어요', difficult: '어려워요' },
    filterLabel: '기록 거르기', // [v3 새 문구]
    filters: { all: '전체', responses: '응답', comfort: '체감' },
    filteredEmpty: '고른 종류의 기록이 없어요.', // [v3 새 문구]
    badge: { done: '했어요', difficult: '어려워요', later: '나중에' },
    comfortTitle: (f: string) => `체감: ${f}`,
    reason: (r: string) => `이유: ${r}`,
    recTitle: {
      VENTILATE: '창문 열기 안내', BLOCK_HEAT: '열기 차단 안내', CLOSE_WINDOW: '창문 닫기 안내', USE_HEATING: '난방 안내', USE_COOLING: '냉방 안내', GO_SHELTER: '무더위쉼터 안내', HEAT_WARNING: '더위 주의 안내', CHECK_COMFORT: '집 안 상태 확인', KEEP_SETTING: '지금 상태 유지 안내',
      HOLD_DATA_MISSING: '안내 보류', // [Figma 외][QA X1]
    } satisfies Record<ActionCode, string>,
    comfortOnly: '집 안 상태 확인',
    indoorEntry: '집 안 온도 입력', // [Figma 외]
    done: '했어요.',
    later: '나중에 하기로 했어요.',
    difficult: (reason: string | null) => reason ? `하기 어려워요: ${reason}.` : '하기 어려워요.',
    feeling: (f: string) => `집 안은 ${f}.`,
    noResponse: '응답하지 않았어요.', // [Figma 외]
  },

  // [v3 새 문구] /settings "우리 집" (Figma에 없음)
  settings: {
    lead: '이 기기에 저장된 정보',
    title: '우리 집',
    dong: '동네',
    cooling: '냉난방기',
    heating: '난방 방식',
    housing: '주택 유형',
    scenario: '시연 상황 바꾸기',
    newRegistration: '새로 등록하기',
    tariff: '전기요금 계산 기준', // [D-030]
    push: '알림', // [D-031]
    electricity: '전기요금 따로 내는지', // [D-037]
    sunlight: '우리 집 창 일조', // [D-038]
  },

  // [D-037] 제도 안내. 시온이 주는 혜택이 아니라 이미 있는 제도로 연결한다. 대상 여부를 판단하지 않는다.
  benefits: {
    title: '제도 안내',
    pageLead: '경기도민이 이미 받을 수 있는 제도예요',
    checked: (d: string) => `정보 확인일 ${d}`,
    until: (d: string) => `${d}까지 기준`,
    contact: (c: string) => `물어볼 곳: ${c}`,
    hiddenHint: '전기요금을 따로 내는지 알려 주시면 전기요금 관련 제도도 함께 보여 드려요.',
    hiddenAction: '답하러 가기',
    notOurs: '시온은 포인트나 쿠폰을 드리지 않아요. 대신 받을 수 있는 제도를 찾아 드려요.',
  },

  // [D-038] 우리 집 창 일조 (수원 장안구 시범). 맑은 날 건물 그림자만 본 값이다.
  sunlight: {
    title: '우리 집 창 일조',
    lead: '맑은 날 우리 집 창에 해가 드는 시간',
    notAvailable: '건물 자료가 있는 시범 지역(수원시 장안구)에서만 볼 수 있어요.',
    needs: '아래 정보를 알려 주시면 계산할 수 있어요.',
    floorLabel: '몇 층에 사세요? (반지하는 0)',
    directionLabel: '큰 창이 어느 쪽을 보나요?',
    directions: { N: '북', NE: '북동', E: '동', SE: '남동', S: '남', SW: '남서', W: '서', NW: '북서' },
    buildingLabel: '우리 건물',
    findBuilding: '지금 위치로 우리 건물 찾기',
    finding: '찾고 있어요',
    privacy: '위치는 건물을 찾는 데만 쓰고 저장하지 않아요.',
    pickBuilding: '우리 건물을 골라 주세요',
    noBuilding: '가까운 건물을 찾지 못했어요. 집 안에서 다시 시도해 주세요.',
    geoDenied: '위치를 쓸 수 없어요. 브라우저에서 위치 권한을 허용하면 찾을 수 있어요.',
    geoUnsupported: '이 브라우저에서는 위치를 쓸 수 없어요.',
    unnamed: '이름 없는 건물',
    buildingLine: (dong: string | null, floors: number | null, year: number | null) => [dong, floors ? `${floors}층` : null, year ? `${year}년 사용승인` : null].filter(Boolean).join(' · '),
    save: '저장',
    sunny: (h: string) => `해가 드는 시간 ${h}`,
    none: '건물 그림자 때문에 해가 들지 않아요',
    facing: (h: string) => `주변 건물이 없다면 ${h}`,
    uncertain: (m: number) => `높이를 모르는 건물 때문에 ${m}분은 판단하지 못했어요.`,
    estimated: '층수로 추정한 건물 높이가 들어갔어요.',
    // [D-047] 가림 없는 창 대비 비율, 실제 벽 방향 보정
    openRatio: (pct: number) => `주변 건물이 없을 때의 ${pct}%만큼 해가 들어요`,
    azimuthCorrected: (deg: number) => `창 방향은 건물 모양에 맞춰 ${deg}°(북 0°·동 90°)로 계산했어요.`,
    footer: '맑은 날 건물 그림자만 본 값이에요. 나무·발코니·구름은 반영하지 않아요.',
    duration: (min: number) => { const h = Math.floor(min / 60), m = min % 60; return h === 0 ? `${m}분` : m === 0 ? `${h}시간` : `${h}시간 ${m}분`; },
    summary: (floor: number | null, dir: string | null) => [floor === null ? null : floor === 0 ? '반지하' : `${floor}층`, dir ? `${dir}향` : null].filter(Boolean).join(' · ') || '정보 필요',
  },

  // [D-033] 생활 안내. 제목·본문은 서버가 준다. 여기에는 틀의 문구만 있다.
  living: {
    title: '오늘의 생활 안내',
    kind: { laundry: '빨래', night: '오늘 밤', dehumidify: '습기', condensation: '결로' },
    trial: '시범 기준',
    basis: (items: string[]) => `근거: ${items.join(', ')}`,
    trialNote: '생활 안내의 기준은 아직 현장에서 확인하지 않은 값이에요. 참고용으로 봐 주세요.',
    // [D-035] '했어요'는 실천 기록으로만 남는다. 포인트는 없다.
    done: '했어요',
    doneToday: '오늘 했어요',
    doneSaved: '기록했어요.',
  },

  // [D-031] 알림(Web Push). 하루 횟수·밤 시간은 서버 설정값을 받아 채운다.
  push: {
    sheetTitle: '알림',
    // D-078: 가구가 정한 방해 금지 시간(꺼 두었으면 그 문장을 뺀다).
    lead: (cap: number, quietStart: string, quietEnd: string, quietOn = true) => `할 일이 바뀔 때 알려 드려요. 하루에 많아야 ${cap}번이에요.${quietOn ? ` ${quietRange(quietStart, quietEnd)}는 보내지 않아요.` : ''}`,
    safety: '집 안이 위험할 만큼 더울 때는 밤에도 알려 드려요.',
    // AGENTS.md 7: 특보를 받은 것처럼 안내하지 않는다.
    notAlert: '기상청 폭염·한파 특보를 전하는 알림은 아니에요.',
    // '우리 집' 줄의 요약
    summary: { loading: '확인하고 있어요', unavailable: '준비 중', unsupported: '이 브라우저에서는 쓸 수 없어요', needsInstall: '홈 화면에 추가하면 쓸 수 있어요', denied: '브라우저에서 막혀 있어요', off: '꺼짐', on: '켜짐' },
    statusLine: { loading: '알림 상태를 확인하고 있어요.', unavailable: '알림 기능을 준비하고 있어요.', unsupported: '이 브라우저에서는 알림을 쓸 수 없어요.', needsInstall: '홈 화면에 추가하면 알림을 받을 수 있어요.', denied: '브라우저에서 알림이 막혀 있어요.', off: '이 기기는 알림이 꺼져 있어요.', on: '이 기기에서 알림을 받고 있어요.' },
    hint: {
      unavailable: '준비되면 이 화면에서 켤 수 있어요.',
      unsupported: '휴대전화의 Chrome이나 삼성 인터넷, 아이폰은 Safari에서 열어 주세요.',
      needsInstall: 'Safari 아래쪽 공유 버튼에서 "홈 화면에 추가"를 누른 뒤, 홈 화면에 생긴 시온을 열고 이 화면에서 알림을 켜 주세요.',
      denied: '브라우저 설정에서 이 사이트의 알림을 허용한 뒤 다시 열어 주세요.',
    },
    enable: '알림 켜기',
    disable: '알림 끄기',
    test: '시험 알림 보내기',
    working: '처리하고 있어요',
    enabled: '알림을 켰어요.',
    disabled: '알림을 껐어요.',
    testSent: '시험 알림을 보냈어요. 곧 도착해요.',
    failed: '처리하지 못했어요. 잠시 뒤에 다시 시도해 주세요.',
    close: '닫기',
  },

  // [D-030] 전기요금 계산 기준 입력 시트
  tariff: {
    sheetTitle: '전기요금 계산 기준',
    sheetLead: '지난달 전기 사용량과 에어컨 소비전력을 적으면 우리 집 값으로 계산해요. 둘 다 적기 전에는 금액을 보여 드리지 않아요.',
    usageLabel: '지난달 전기 사용량(kWh)',
    usageHint: '전기요금 고지서의 "사용량"에 적혀 있어요. 요금(원)이 아니에요.',
    powerLabel: '에어컨 소비전력(W)',
    powerHint: '에어컨 옆면 명판의 "소비전력"이에요. "냉방능력"이 아니에요.',
    contractLabel: '전기요금 계약',
    contract: { low_voltage: '주택용 저압', high_voltage: '주택용 고압', unknown: '잘 모르겠어요' },
    contractHint: { low_voltage: '단독·다세대·빌라가 대부분 여기예요', high_voltage: '아파트 단지에 많아요', unknown: '주택용 저압으로 계산해요' },
    usageValue: (kwh: number) => `월 ${kwh.toLocaleString('ko-KR')}kWh`,
    powerValue: (w: number) => `에어컨 ${w.toLocaleString('ko-KR')}W`,
    none: '입력 안 함',
    save: '저장',
    cancel: '닫기',
  },

  scenario: {
    sheetTitle: '시연 상황 고르기', // [v3 새 문구]
    sheetLead: '실제 날씨가 아니라 정해진 시연 값으로 바뀌어요.', // [v3 새 문구]
  },

  admin: {
    role: '담당자',
    exit: '나가기',
    loginTitle: '담당자 확인', // [Figma 외]
    loginLead: '담당자 비밀번호를 입력해 주세요.', // [Figma 외]
    password: '비밀번호', // [Figma 외]
    login: '확인', // [Figma 외]
    loggingIn: '확인하고 있어요', // [Figma 외]
    title: '오늘 현황', // [QA D2] 숫자는 오늘(Asia/Seoul 자정부터) 집계
    lead: '확인 순서를 돕는 화면이에요. 건강 상태나 응급 여부를 판정하지 않아요.',
    asOf: (t: string, dongs: string | null) => dongs ? `${t} 기준, ${dongs}` : `${t} 기준`,
    dongsJoin: (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')}과 ${names[names.length - 1]}` : names[0] ?? '',
    statHouseholds: '참여 가구',
    statResponses: '오늘 응답',
    statDifficult: '하기 어려워요',
    statLiving: '생활 카드 했어요', // [Figma 외][D-043] 실천률을 보려고 세는 수
    livingCount: (label: string, n: number) => `${label} ${n}`,
    noLivingYet: '아직 없어요', // [Figma 외]
    livingShort: {
      LAUNDRY_OK: '빨래 널기', LAUNDRY_HOLD: '빨래 미루기', NIGHT_SETPOINT: '밤 설정온도', NIGHT_TROPICAL: '열대야',
      NIGHT_VENT_LATER: '늦게 환기', DEHUMIDIFY: '제습', DEHUMIDIFIER_NOT_AT_NIGHT: '밤 제습', CONDENSATION_VENT: '결로 환기',
    } satisfies Record<LivingCardCode, string>,
    dongCount: (label: string, n: number) => `${label} ${n}`,
    responsesDetail: (d: number, x: number, l: number) => `했어요 ${d}, 하기 어려워요 ${x}, 나중에 ${l}`,
    comfortDetail: (h: number, o: number, c: number) => `체감 응답: 더워요 ${h}, 딱 좋아요 ${o}, 추워요 ${c}`, // [Figma 외]
    recommendations: (n: number) => `오늘 안내 ${n}건`, // [Figma 외]
    cumulative: (n: number) => `누적 ${n}건`, // [Figma 외][QA D2]
    reasonCount: (label: string, n: number) => `${label} ${n}`,
    reasonShort: {
      cost_concern: '요금 걱정', no_device: '냉방기 없음', device_broken: '냉방기 고장', window_hard: '창문 열기·닫기 어려움',
      heating_unavailable: '난방 안 됨', other: '다른 이유',
    } satisfies Record<DifficultReason, string>,
    noReasonYet: '사유를 남긴 응답이 없어요', // [Figma 외]
    lastAction: {
      VENTILATE: '창문 열기', BLOCK_HEAT: '열기 차단', CLOSE_WINDOW: '창문 닫기', USE_COOLING: '냉방', GO_SHELTER: '무더위쉼터', HEAT_WARNING: '더위 주의', USE_HEATING: '난방', CHECK_COMFORT: '집 안 상태 확인',
      KEEP_SETTING: '상태 유지', HOLD_DATA_MISSING: '안내 보류',
    } satisfies Record<ActionCode, string>,
    tableTitle: '최근 기록',
    filterAll: '전체',
    filterDifficult: '하기 어려워요만',
    columns: ['가구', '행정동', '마지막 안내', '응답', '어려움 사유', '체감', '시각'],
    tableEmpty: '오늘 남긴 기록이 없어요.', // [Figma 외]
    tableEmptyFiltered: '하기 어려워요 기록이 없어요.', // [Figma 외]
    footnote: '가구 ID는 가명이에요. 이름, 연락처, 주소는 이 화면에 나오지 않아요. ‘–’는 응답이 없다는 뜻이며 이상이 있다는 뜻이 아니에요.',
    refresh: '새로 고침', // [Figma 외]
    // [디자인 외] 참여 코드 발급. 코드 1개 = 가구 1곳, 코드는 발급할 때 한 번만 보인다
    codes: {
      title: '참여 코드',
      lead: '코드 1개가 가구 1곳이에요. 코드는 발급할 때 한 번만 보여요.',
      issueNew: '새 참여 코드 발급',
      issuedTitle: '새 참여 코드',
      issuedFor: (household: string | null) => household ? `${household} 가구의 새 코드예요. 이전 코드는 이제 쓸 수 없어요.` : '아직 등록하지 않은 가구에 줄 코드예요.',
      issuedNote: '이 화면을 벗어나면 다시 볼 수 없어요. 안내문에 옮겨 적어 주세요.',
      signedOut: (n: number) => `이 가구에 로그인해 있던 기기 ${n}대는 로그아웃했어요. 새 코드로 다시 들어오면 돼요.`,
      close: '닫기',
      unusedLabel: '등록 전 코드',
      status: { unused: '등록 전', active: '사용 중', none: '코드 없음' } satisfies Record<CodeStatus, string>,
      issuedAt: (t: string) => `${t} 발급`,
      lastUsed: (t: string) => `${t} 마지막 사용`,
      issueFor: '코드 발급',
      reissue: '다시 발급',
      confirmText: '이전 코드는 바로 막히고, 이 가구에 로그인한 기기는 모두 로그아웃돼요. 기록은 그대로예요.',
      cancel: '취소',
      empty: '발급한 코드가 없어요.',
    },
  },
} as const;
