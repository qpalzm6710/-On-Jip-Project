// 서비스 이용 가이드의 단계. 실제 화면의 요소(selector)를 찾아 밝게 보여 준다.
// targets 는 앞에서부터 찾아 처음 보이는 요소를 쓴다. 끝내 찾지 못하면(그 화면에 없는 기능) 그 단계는 건너뛴다.
// also: 같이 강조할 이웃 요소(있는 것만). 강조 영역은 이들을 모두 감싼다.
// 실제로 있는 기능만 안내한다: 알림 응답 버튼은 알림에 붙어 오므로 앱 안에서는 '알림 설정' 화면과 '체감' 기록으로 안내한다.
// 문구: title = 단계 이름, lead = 굵은 한 줄, text = 설명(줄바꿈은 \n), note = 작은 글씨 덧붙임.
export type TourStep = { group: number; kicker: string; route: string; targets: string[]; also?: string[]; title: string; lead: string; text: string; note?: string };

export const TOUR_GROUPS = 5; // 홈 · 알림 · 체감 · 마이 · 리포트

export const TOUR_STEPS: TourStep[] = [
  { group: 0, kicker: '홈', route: '/home', targets: ['.wm-action'], title: '오늘 할 행동',
    lead: '오늘 우리 집에 필요한 행동을 확인해 보세요.',
    text: '날씨와 우리 집 환경을 바탕으로\n지금 필요한 환기·열기 차단·냉방 방법을\n안내해 드려요.' },
  { group: 0, kicker: '홈', route: '/home', targets: ['.wm-why'], title: '추천 이유 보기',
    lead: '왜 이런 행동을 추천하는지 궁금하다면?',
    text: '추천 이유를 눌러 날씨와 우리 집 환경을 고려한 근거를 확인해 보세요.' },
  { group: 0, kicker: '홈', route: '/home', targets: ['.wm-measure', '[data-tour="indoor"]'], title: '실내 온도 입력',
    lead: '우리 집의 실내 온도를 알려주세요.',
    text: '실내 온도를 입력하면 우리 집의 현재 상태를 고려한 냉방 안내에 활용돼요.' },
  { group: 1, kicker: '알림', route: '/notifications', targets: ['.dash__main > .sw-list:nth-of-type(1)'], also: ['.dash__main > .sw-list:nth-of-type(2)'], title: '알림과 체감 응답',
    lead: '알림에 답하고, 나의 체감을 기록해 보세요.',
    text: '알림이 오면 ‘더워요·좋아요·추워요’ 중 하나를 선택해 주세요.\n응답은 체감 기록에 자동으로 쌓여요.',
    note: '알림 종류와 방해 금지 시간도 설정할 수 있어요.' },
  { group: 2, kicker: '체감', route: '/feedback', targets: ['section[aria-labelledby="ft-cal"]'], title: '체감 달력',
    lead: '매일의 체감이 쌓여 나에게 더 잘 맞는 안내로 이어져요.',
    text: '날짜별로 체감 기록을 확인하고,\n쌓인 기록은 앞으로 맞춤 안내에 활용돼요.' },
  { group: 3, kicker: '마이', route: '/settings', targets: ['section[aria-labelledby="my-home"]'], also: ['section[aria-labelledby="my-mode"]'], title: '우리 집 정보와 안내 방식',
    lead: '우리 집과 생활 방식에 맞게 설정해 보세요.',
    text: '우리 집의 구조와 환경 정보를 입력하고,\n일반 모드와 절약 모드 중 원하는 안내 기준을 선택할 수 있어요.' },
  { group: 4, kicker: '리포트', route: '/report', targets: ['section[aria-labelledby="rp-exp2"]', 'section[aria-labelledby="rp-kwh"]', 'section[aria-labelledby="rp-goal"]', 'section[aria-labelledby="rp-bill"]', 'section[aria-labelledby="rp-sum"]'], title: '전기 리포트',
    lead: '우리 집의 전기 사용 흐름을 확인해 보세요.',
    text: '이번 달 전기 사용량과 예상 요금을 확인하고,\n우리 집의 에너지 사용 현황을 살펴볼 수 있어요.' },
];
