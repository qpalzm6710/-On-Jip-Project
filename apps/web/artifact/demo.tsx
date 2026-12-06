// 시연 재생(#/demo): 여름 낮(2026.08.05, 수원시 장안구)을 다크모드 폰 세로 화면으로 자동 재생한다. 발표 영상을 화면 녹화로 만들 때 쓴다.
// 안의 앱 화면은 같은 페이지의 #/embed(위 조작 줄 없는 앱)를 iframe 으로 넣고, 장면마다 모의 시각·장면·화면을 맞춘다(main.tsx 의 window.__demo).
// 값은 전부 시나리오 값이다. 실제 8월 관측값도, 실제 이용 기록도 아니며, 화면 위쪽에 '시연 모드'를 늘 보여 준다.
import { useCallback, useEffect, useRef, useState } from 'react';
import mascotImg from '../src/assets/sumsum/talk-still.webp?inline';

type Notif = { at: number; until: number; title: string; body: string; buttons?: boolean; pressAt?: number; press?: 'hot' | 'ok' | 'cold'; tapAt?: number; tag?: string; urgent?: boolean };
type Op = { k: 'click' | 'fill' | 'scroll'; text: string; value?: string; wait?: number };
type Step = { at: number; route?: string; now?: string; scenario?: string; answer?: 'hot' | 'ok' | 'cold'; scroll?: string; tap?: string; ops?: Op[]; glide?: number; ms?: number };
type Scene = {
  id: string; chapter: string; title: string; caption: string; narration: string; dur: number;
  slide?: { big: string; lines: string[]; toggle?: boolean; mascot?: boolean };
  kind?: string; // 실제 구현 화면인지, 시연용 연출인지 표시
  now?: string; scenario?: string; route?: string; saving?: boolean; steps?: Step[]; notif?: Notif; notifs?: Notif[];
  lock?: { until: number; off?: boolean; urgent?: boolean }; // 잠금 화면: until(ms)까지 잠금 화면 위에 알림이 뜨고, 그 뒤에 앱 화면이 열린다. off는 화면이 꺼진 모습, urgent는 폭염 긴급(붉은 화면)
};
type DemoApi = { act: (op: Op) => Promise<boolean>; play: (s: { now?: string; scenario?: string; route: string; saving?: boolean }) => Promise<void>; glide: (px: number, ms: number) => void; answer: (f: 'hot' | 'ok' | 'cold') => Promise<void>; tap: (text: string, click: boolean) => Promise<void> };

const D = '2026-08-05T';
const FULL: Scene[] = [
  { id: 'intro', chapter: '시작', title: '여름 낮, 시온은 이렇게 안내해요', dur: 6000,
    caption: '날씨와 우리 집 환경을 함께 보고, 지금 할 일을 알려 드려요',
    narration: '시온은 날씨 정보를 더 많이 보여 주는 서비스가 아니라, 날씨와 우리 집 환경을 이해하고 지금 무엇을 하면 좋을지 알려 주는 서비스입니다. 수원시 장안구에 사는 한 가구의 8월 어느 낮을 시연으로 보여 드립니다.',
    slide: { big: '시온', lines: ['우리 집의 쾌적한 순간을 찾다.', '여름 낮 시연 · 2026년 8월', '수원시 장안구', '시연 시나리오 · 실제 날씨와 이용 기록이 아니에요'] } },
  { id: 'tutorial', chapter: '시작', title: '숨숨이와 대화하며 우리 집 등록', dur: 9000, now: D + '12:50:00+09:00', route: '/__tutorial',
    caption: '요즘 고민을 고르고, 동네·집 유형·층·창문 방향을 알려 주면 그에 맞게 판단해요',
    narration: '처음에는 숨숨이가 인사하고, 요즘 집에서 가장 고민되는 점을 묻습니다. 이어서 동네와 집 유형, 준공 시기, 층, 창문 방향을 알려 줍니다. 이름과 전화번호는 받지 않습니다.' },
  { id: 'block', chapter: '홈 · 2단계 열기 차단', title: '바깥이 더 뜨거우면 창문 닫고 커튼을 쳐요', dur: 10000, now: D + '13:10:00+09:00', scenario: 'block_heat', route: '/home',
    notif: { at: 500, until: 5200, title: '커튼을 쳐서 열기부터 막아요', body: '바깥 열이 집 안으로 들어오고 있어요.' },
    caption: '오후 바깥 31°, 집 안 27°. 창문을 열면 오히려 열이 들어와요',
    narration: '낮에 바깥이 집 안보다 더워지면 창문을 닫고 커튼으로 햇빛을 막도록 안내합니다. 아래에는 기온 흐름과 이번 달 요금 목표가 이어집니다.' },
  { id: 'hourly', chapter: '홈 · 시간대별 보기', title: '우리 집 열환경을 시간대별로 봐요', dur: 9000, now: D + '13:20:00+09:00', scenario: 'block_heat', route: '/hourly',
    caption: '숫자 대신 낮음·보통·높음으로 하루 흐름을 보여 줘요',
    narration: '준공 시기·층·창문 방향과 바깥 기온으로 집 안 더위를 추정합니다. 시연에서는 예보와 시나리오 값으로 계산한 예시입니다.' },
  { id: 'outfit', chapter: '홈 · 오늘 옷차림', title: '오늘 무엇을 입고 챙길지도 한 문장으로', dur: 8000, now: D + '09:00:00+09:00', scenario: 'block_heat', route: '/outfit',
    caption: '기온·바람·강수로 어림한 참고용 안내예요',
    narration: '날씨 숫자를 해석할 필요 없이, 오늘 입을 옷과 챙길 것을 이유와 함께 한 문장으로 알려 드립니다. 기온별 기준은 공식 기준이 없어 참고용으로 표시합니다.' },
  { id: 'cooling', chapter: '홈 · 3단계 냉방', title: '환기로 식지 않으면 냉방을 망설이지 않게', dur: 10000, now: D + '14:30:00+09:00', scenario: 'cooling_required', route: '/home',
    notif: { at: 500, until: 5200, title: '지금은 냉방을 켜 주세요', body: '환기로는 집 안이 식지 않아요. 참지 마세요.' },
    caption: '집 안 28.5°로 냉방 기준(28°)을 넘었어요. 지금은 에어컨을 켜요',
    narration: '창문을 열어도 식지 않는 더위에는 참지 않고 냉방을 켜도록 안내합니다. 비용 절감보다 건강이 먼저입니다.' },
  { id: 'input', chapter: '홈 · 집 안 온도 입력', title: '냉방·위험 판단은 직접 잰 온도로 해요', dur: 9000, now: D + '14:40:00+09:00', scenario: 'cooling_required', route: '/home',
    steps: [{ at: 800, route: '/home', scroll: '집 안 온도' }, { at: 3200, route: '/home', tap: '집 안 온도' }],
    caption: '온습도계나 에어컨에 보이는 온도를 넣어 주세요',
    narration: '추정은 실제보다 틀릴 수 있어서 냉방(28도)과 위험(30도) 안내는 직접 잰 온도로만 판단합니다. 입력은 선택이고, 관측 기록과 함께 쌓입니다.' },
  { id: 'danger', chapter: '홈 · 4단계 폭염 안전', title: '30°를 넘으면 요금보다 건강이 먼저예요', dur: 10000, now: D + '15:20:00+09:00', scenario: 'heat_guardrail', route: '/home',
    notif: { at: 500, until: 5200, title: '폭염 주의가 필요해요', body: '건강을 먼저 지켜요. 지금 할 수 있는 일을 확인해 보세요.' },
    caption: '집 안 30.5°. 지금 할 수 있는 일을 가장 먼저 보여 줘요',
    narration: '위험 단계에서는 절약 이야기보다 안전을 먼저 안내하고, 경기 기후보험 같은 도움받을 수 있는 제도도 함께 알려 드립니다.' },
  { id: 'feel', chapter: '체감', title: '알림에 한 번 답하면 체감이 쌓여요', dur: 19000, now: D + '15:30:00+09:00', scenario: 'heat_guardrail', route: '/home',
    notif: { at: 700, until: 7600, title: '지금 집 안은 어떤가요?', body: '더워요 · 좋아요 · 추워요 중 하나만 눌러 주세요.', buttons: true, pressAt: 3200, press: 'hot' },
    steps: [{ at: 4600, route: '/feedback', now: D + '15:36:00+09:00', answer: 'hot' }, { at: 11500, route: '/feedback', scroll: '월별 체감 기록' }],
    caption: '누른 "더워요"가 체감 기록에 남고, 달력에 점으로 쌓여요',
    narration: '안내 알림에서 더워요·좋아요를 누르면 방금 누른 응답이 체감 탭의 최근 기록에 시각과 함께 남고, 이번 주 합계와 월별 달력에도 쌓입니다. 쌓인 응답은 환기 시작 온도 조정을 제안하는 데 쓰입니다.' },
  { id: 'personal', chapter: '체감', title: '쌓인 체감이 우리 집 기준이 돼요', dur: 9000,
    caption: '체감이 쌓일수록, 우리 집에 더 맞는 안내로 다듬어 가요',
    narration: '한 번의 응답은 작지만 쌓이면 우리 집의 더위 기준이 됩니다. 지금은 응답을 기록하고 환기 시작 온도 조정을 제안하는 단계이고, 앞으로는 쌓인 체감으로 안내 시점과 문구를 집마다 맞추는 개인화로 이어갑니다.',
    slide: { big: '쌓일수록 맞춰져요', lines: ['더워요 · 좋아요 · 추워요 기록 → 우리 집의 기준', '지금: 기록하고, 조정을 제안해요', '앞으로: 집마다 안내 시점을 맞춰요(개인화)', '시연 시나리오 · 실제 기록이 아니에요'] } },
  { id: 'report', chapter: '리포트', title: '이번 달 전기요금을 목표와 함께 봐요', dur: 17000, now: '2026-08-09T20:00:00+09:00', route: '/report',
    steps: [{ at: 5500, route: '/report', scroll: '이번 달 전기요금' }, { at: 11000, route: '/report', scroll: '시온 안내를 따른 기록' }],
    caption: '목표 금액, 예상 요금, 시온 안내를 따른 기록까지 한눈에 봐요',
    narration: '이번 달 목표 금액과 예상 요금, 목표로 쓸 수 있는 전기량을 보여 줍니다. 아래로 내리면 시온 안내를 따른 기록이 쌓입니다. 요금은 한전 누진표로 계산한 예시 데이터이며 실제 청구 요금이 아닙니다.' },
  { id: 'my', chapter: '마이', title: '우리 집 정보와 알림을 내게 맞춰요', dur: 9000, now: D + '15:45:00+09:00', route: '/settings',
    caption: '환기 시작 온도와 방해 금지 시간을 정할 수 있어요',
    narration: '집 정보를 고치고, 환기 시작 온도와 방해 금지 시간을 정하고, 안내 종류별로 알림을 켜고 끌 수 있습니다. 위험 안내는 안전을 위해 항상 보냅니다.' },
  { id: 'outro', chapter: '마무리', title: '우리 집에 맞는 행동 하나', dur: 8000,
    caption: '현재는 여름철(6~8월) 중심이고, 다음은 동절기·난방이에요',
    narration: '날씨를 넘어, 우리 집에 필요한 방법을 알려 드립니다. 바깥 날씨와 우리 집 특성, 직접 잰 온도와 체감으로 창문을 열지, 커튼을 칠지, 에어컨을 켤지 정합니다. 현재는 여름철 판단 중심이고 동절기 난방은 다음 단계입니다.',
    slide: { big: '현재 → 다음', lines: ['현재: 여름철(6~8월) 환기·냉방 판단', '다음 단계: 동절기·난방 판단', '시연 시나리오 · 실제 측정값이 아니에요'] } },
];

const REAL = '실제 앱 화면', STAGED = '시연용 연출', MIX = '실제 앱 화면 + 시연용 알림 화면';
const STORY: Scene[] = [
  { id: 'hello', chapter: '1 · 서비스 소개', title: '시온의 등장', dur: 9000, kind: REAL, narration: '', now: D + '12:50:00+09:00', route: '/__intro',
    caption: '우리 집의 더위, 미리 살펴보세요.' },
  { id: 'setup', chapter: '2 · 우리 집 설정', title: '숨숨이와 대화하며 우리 집 알려주기', dur: 52000, kind: REAL, narration: '', now: D + '12:55:00+09:00', route: '/__tutorial',
    caption: '우리 집에 대해 알려주세요.',
    steps: [{ at: 800, ops: [
      { k: 'click', text: '에어컨을 언제 켜고 꺼야 할지 모르겠어요', wait: 3800 },
      { k: 'fill', text: '예: 행궁동', value: '파장동', wait: 1500 }, { k: 'click', text: '수원시 장안구 파장동', wait: 900 }, { k: 'click', text: '보내기', wait: 3800 },
      { k: 'click', text: '아파트', wait: 700 }, { k: 'click', text: '2010~2017년', wait: 900 }, { k: 'click', text: '보내기', wait: 3800 },
      { k: 'click', text: '중간층', wait: 700 }, { k: 'click', text: '남향', wait: 900 }, { k: 'click', text: '보내기', wait: 3800 },
      { k: 'click', text: '여러 방법을 함께', wait: 700 }, { k: 'click', text: '있어요', wait: 700 }, { k: 'click', text: '따로 내요', wait: 900 }, { k: 'click', text: '보내기', wait: 3800 },
      { k: 'click', text: '목표 금액 정하기', wait: 900 }, { k: 'fill', text: '예: 52000', value: '52000', wait: 600 }, { k: 'fill', text: '예: 40000', value: '40000', wait: 900 }, { k: 'click', text: '보내기', wait: 3800 },
      { k: 'click', text: '알림 받을게요!', wait: 4000 },
    ] }] },
  { id: 'notice', chapter: '3 · 메인 화면과 알림', title: '오늘 필요한 행동, 알림으로도 받아요', dur: 31000, kind: MIX, narration: '', now: D + '09:20:00+09:00', scenario: 'ventilate_ok', route: '/home',
    notifs: [
      { at: 5000, until: 9500, tapAt: 8000, tag: '환기하기 좋을 때', title: '창문을 열어 환기해 보세요', body: '바깥이 집 안보다 시원해요.\n지금이 환기하기 좋은 때예요.' },
      { at: 12500, until: 18500, tapAt: 16500, tag: '비 소식', title: '창문을 닫아 두세요', body: '비 소식이 있어요.\n빗물이 들어오지 않게\n창문을 닫고, 우산을 챙기세요.' },
      { at: 22500, until: 30500, tag: '긴급 · 폭염 위험', urgent: true, title: '지금 바로 냉방을 켜 주세요!', body: '집 안이 위험한 온도예요. 요금보다 건강이 먼저예요.' },
    ],
    steps: [{ at: 2500, route: '/home', scroll: '오늘의 기온 흐름' }, { at: 10500, route: '/home', scenario: 'rain_block', now: D + '11:00:00+09:00' }, { at: 20000, route: '/home', scenario: 'heat_guardrail', now: D + '15:20:00+09:00' }],
    caption: '오늘 필요한 행동을 한눈에, 필요한 순간엔 알림으로.' },
  { id: 'feel', chapter: '4 · 체감 응답', title: '우리 집의 실제 체감 남기기', dur: 34000, kind: MIX, narration: '', now: '2026-08-10T15:30:00+09:00', scenario: 'heat_guardrail', route: '/home',
    notif: { at: 1200, until: 6000, tag: '체감 알림', title: '지금 집 안은 어떤가요?', body: '더워요 · 좋아요 · 추워요 중 하나만 눌러 주세요.', buttons: true, pressAt: 3800, press: 'hot' },
    caption: '알림에서 한 번 누르면 체감이 기록돼요.',
    steps: [{ at: 4800, route: '/feedback', now: '2026-08-10T15:36:00+09:00', answer: 'hot' }, { at: 8500, ops: [{ k: 'scroll', text: '최근 체감 기록', wait: 5500 }, { k: 'scroll', text: '월별 체감 기록', wait: 3500 }, { k: 'scroll', text: '점이 있는 날에', wait: 3500 }, { k: 'scroll', text: '나는 주로 언제 더위를 느낄까요?' }] }] },
  { id: 'report', chapter: '5 · 전기 리포트', title: '목표 전기요금을 리포트로 확인', dur: 17000, kind: REAL, narration: '', now: '2026-08-10T20:00:00+09:00', scenario: 'ventilate_ok', route: '/report',
    caption: '정해 둔 목표에 맞춰, 이번 달 전기요금을 확인해요.',
    steps: [{ at: 5500, route: '/report', scroll: '이번 달 전기요금' }, { at: 11000, route: '/report', scroll: '시온 안내를 따른 기록' }] },
  { id: 'end', chapter: '6 · 엔딩', title: '시온과 함께', dur: 12000, kind: STAGED, narration: '',
    caption: '우리 집에 맞는 쾌적한 공간, 시온과 함께.',
    slide: { big: '시온', lines: ['우리 집의 쾌적한 순간을 찾다.', '현재는 여름철(6~8월) 중심이고,', '동절기·난방은 다음 단계예요.', '시연 시나리오 · 실제 날씨와 이용 기록이 아니에요'], mascot: true } },
];

// #demo-alerts: 상황마다 다른 알림, 체감 기록, 전기 리포트 기록을 중심으로 보여 주는 시연(약 2분 10초)
const NOTE = '시연 시나리오 · 실제 날씨와 이용 기록이 아니에요';
const ALERTS: Scene[] = [
  { id: 'a-intro', chapter: '1 · 시작', title: '상황마다 다른 알림', dur: 5000, kind: STAGED, narration: '', caption: '날씨와 우리 집 상태에 따라 알림이 달라져요.',
    slide: { big: '상황마다 다른 알림', lines: ['지금 필요한 행동을 알려 드려요', NOTE] } },
  { id: 'a-vent', chapter: '2 · 상황별 알림', title: '바깥이 더 시원할 때', dur: 8000, kind: MIX, narration: '', now: D + '09:20:00+09:00', scenario: 'ventilate_ok', route: '/home',
    notif: { at: 600, until: 6200, tapAt: 5000, tag: '환기하기 좋을 때', title: '창문을 열어 환기해 보세요', body: '바깥이 집 안보다 시원해요.\n지금이 환기하기 좋은 때예요.' },
    caption: '바깥이 더 시원할 때 → 창문 열기' },
  { id: 'a-block', chapter: '2 · 상황별 알림', title: '바깥이 더 뜨거울 때', dur: 8000, kind: MIX, narration: '', now: D + '13:10:00+09:00', scenario: 'block_heat', route: '/home',
    notif: { at: 600, until: 6200, tapAt: 5000, tag: '열기 차단', title: '커튼을 쳐서 열기부터 막아요', body: '바깥 열이 집 안으로 들어오고 있어요.\n창문은 닫아 두세요.' },
    caption: '바깥이 더 뜨거울 때 → 창문 닫고 커튼 치기' },
  { id: 'a-rain', chapter: '2 · 상황별 알림', title: '비가 올 때', dur: 8000, kind: MIX, narration: '', now: D + '11:00:00+09:00', scenario: 'rain_block', route: '/home',
    notif: { at: 600, until: 6200, tapAt: 5000, tag: '비 소식', title: '창문을 닫아 두세요', body: '비 소식이 있어요.\n빗물이 들어오지 않게\n창문을 닫고, 우산을 챙기세요.' },
    caption: '비가 올 때 → 창문 닫기' },
  { id: 'a-cool', chapter: '2 · 상황별 알림', title: '환기로 식지 않을 때', dur: 8000, kind: MIX, narration: '', now: D + '14:30:00+09:00', scenario: 'cooling_required', route: '/home',
    notif: { at: 600, until: 6200, tapAt: 5000, tag: '냉방 안내', title: '지금은 냉방을 켜 주세요', body: '환기로는 집 안이 식지 않아요.\n참지 마세요.' },
    caption: '환기로 식지 않을 때 → 냉방 켜기' },
  { id: 'a-danger', chapter: '2 · 상황별 알림', title: '집 안이 위험한 온도일 때', dur: 9000, kind: MIX, narration: '', now: D + '15:20:00+09:00', scenario: 'heat_guardrail', route: '/home',
    notif: { at: 600, until: 7600, tag: '긴급 · 폭염 위험', urgent: true, title: '지금 바로 냉방을 켜 주세요!', body: '집 안이 위험한 온도예요. 요금보다 건강이 먼저예요.\n' },
    caption: '위험한 온도일 때 → 건강이 먼저, 긴급 알림' },
  { id: 'a-feel', chapter: '3 · 체감 기록', title: '알림에서 한 번 누르면 체감이 기록돼요', dur: 32000, kind: MIX, narration: '', now: '2026-08-10T15:30:00+09:00', scenario: 'heat_guardrail', route: '/home',
    notif: { at: 1200, until: 6000, tag: '체감 알림', title: '지금 집 안은 어떤가요?', body: '더워요 · 좋아요 · 추워요 중 하나만 눌러 주세요.', buttons: true, pressAt: 3800, press: 'hot' },
    caption: '"더워요"를 누르면 → 체감 기록에 남아요',
    steps: [{ at: 4800, route: '/feedback', now: '2026-08-10T15:36:00+09:00', answer: 'hot' }, { at: 8500, ops: [{ k: 'scroll', text: '최근 체감 기록', wait: 6000 }, { k: 'scroll', text: '월별 체감 기록', wait: 5000 }, { k: 'scroll', text: '점이 있는 날에', wait: 4000 }, { k: 'scroll', text: '나는 주로 언제 더위를 느낄까요?' }] }] },
  { id: 'a-report', chapter: '4 · 전기 리포트', title: '이번 달 전기요금이 목표와 함께 기록돼요', dur: 20000, kind: REAL, narration: '', now: '2026-08-10T20:00:00+09:00', scenario: 'ventilate_ok', route: '/report',
    caption: '목표 금액 대비 예상 요금과, 시온 안내를 따른 기록을 확인해요',
    steps: [{ at: 7000, route: '/report', scroll: '이번 달 전기요금' }, { at: 13500, route: '/report', scroll: '시온 안내를 따른 기록' }] },
  { id: 'a-end', chapter: '5 · 마무리', title: '시온과 함께', dur: 6000, kind: STAGED, narration: '', caption: '우리 집에 맞는 쾌적한 공간, 시온과 함께.',
    slide: { big: '시온', lines: ['우리 집의 쾌적한 순간을 찾다.', NOTE], mascot: true } },
];
// #demo-flow: 더워질수록 안내 단계가 올라가는 흐름(환기 → 열기 차단 → 냉방 → 폭염 안전)과 절약 모드, 실내 정보 없음까지 보여 주는 시연(약 1분 30초). 자막은 녹화 순서표의 내레이션이다.
const FLOW: Scene[] = [
  { id: 'f-start', chapter: '1 · 시작과 동의', title: '필요한 정보만 받아요', dur: 11000, kind: REAL, narration: '', now: D + '09:00:00+09:00', route: '/__intro',
    caption: '필요한 정보만 받고, 정확한 위치는 받지 않습니다',
    steps: [{ at: 4500, route: '/__consent' }] },
  { id: 'f-vent', chapter: '2 · 환기', title: '첫 답은 창문', dur: 15000, kind: REAL, narration: '', now: D + '09:20:00+09:00', scenario: 'ventilate_ok', route: '/home',
    caption: '에어컨 켤까 말까, 첫 답은 창문입니다',
    steps: [{ at: 9000, route: '/home', tap: '추천 이유 보기' }] },
  { id: 'f-block', chapter: '3 · 열기 차단', title: '집이 달궈지기 전에 막아요', dur: 18000, kind: REAL, narration: '', now: D + '13:10:00+09:00', scenario: 'block_heat', route: '/home',
    caption: '집이 달궈지기 전에 막고, 밤 10시쯤 냉방이 필요할 것도 미리 알려줍니다',
    steps: [{ at: 7000, route: '/home', tap: '추천 이유 보기' }] },
  { id: 'f-cool', chapter: '4 · 냉방', title: '환기로 식지 않으면 냉방', dur: 15000, kind: REAL, narration: '', now: D + '14:30:00+09:00', scenario: 'cooling_required', route: '/home',
    caption: '환기로 식지 않으면, 참지 말고 냉방입니다',
    steps: [{ at: 7000, route: '/home', tap: '추천 이유 보기' }] },
  { id: 'f-danger', chapter: '5 · 폭염 안전', title: '건강이 먼저', dur: 15000, kind: REAL, narration: '', now: D + '15:20:00+09:00', scenario: 'heat_guardrail', route: '/home',
    caption: '폭염에는 참지 말고, 지금 바로 냉방을 켜세요',
    steps: [{ at: 7000, route: '/home', tap: '추천 이유 보기' }] },
  { id: 'f-save', chapter: '6 · 절약 모드', title: '정해진 한도 안에서', dur: 10000, kind: REAL, narration: '', now: D + '20:00:00+09:00', scenario: 'ventilate_ok', route: '/home', saving: true,
    caption: '정해진 한도 안에서 잘 쓰도록 돕습니다. 건강 안내는 그대로입니다',
    steps: [{ at: 1800, route: '/home', scroll: '오늘의 냉방 가이드' }] },
  { id: 'f-ask', chapter: '7 · 실내 정보 없음', title: '내 체감을 물어요', dur: 7000, kind: REAL, narration: '', now: D + '10:00:00+09:00', scenario: 'no_indoor', route: '/home',
    caption: '집 안 온도를 모르면, 단정하지 않고 먼저 묻습니다. 같은 날씨여도 집마다 행동이 다릅니다' },
];
// #demo-notify: 알림 중심(약 1분 30초). 앱을 열지 않아도 알림이 먼저 알려주고, 알림을 누르면 앱이 이유를 보여 준다. 알림 문구는 앱 안내 문구를 바탕으로 한 시연용이다.
const NOTIFY: Scene[] = [
  { id: 'n-off', chapter: '1 · 앱을 열지 않아도', title: '시온이 먼저 알려줘요', dur: 9000, kind: STAGED, narration: '', now: D + '14:00:00+09:00',
    caption: '', lock: { until: 999999, off: true } },
  { id: 'n-vent', chapter: '2 · 환기', title: '첫 답은 창문', dur: 13000, kind: MIX, narration: '', now: D + '09:20:00+09:00', scenario: 'ventilate_ok', route: '/home',
    caption: '에어컨 켤까 말까, 첫 답은 창문입니다', lock: { until: 7000 },
    notif: { at: 1000, until: 7000, tapAt: 5600, tag: '환기하기 좋을 때', title: '창문을 열어 환기해 보세요', body: '바깥이 집 안보다 시원해요.\n지금이 환기하기 좋은 때예요.' },
    steps: [{ at: 9800, route: '/home', tap: '추천 이유 보기' }] },
  { id: 'n-block', chapter: '3 · 열기 차단', title: '집이 달궈지기 전에', dur: 17000, kind: MIX, narration: '', now: D + '13:10:00+09:00', scenario: 'block_heat', route: '/home',
    caption: '집에 열이 쌓이기 전에 막고,\n이 온도에선 덥다고 하셨으니 다음엔 냉방을 안내해요', lock: { until: 7500 },
    notif: { at: 1000, until: 7500, tapAt: 6000, tag: '열기 차단', title: '커튼을 쳐서 열기부터 막아요', body: '바깥 열이 집 안으로 들어오고 있어요.\n창문은 닫아 두세요.' },
    steps: [{ at: 10500, route: '/home', tap: '추천 이유 보기' }] },
  { id: 'n-cool', chapter: '4 · 냉방', title: '환기로 식지 않으면', dur: 14000, kind: MIX, narration: '', now: D + '14:30:00+09:00', scenario: 'cooling_required', route: '/home',
    caption: '환기로 식지 않으면, 참지 말고 냉방입니다', lock: { until: 6500 },
    notif: { at: 1000, until: 6500, tapAt: 5200, tag: '냉방 안내', title: '지금은 냉방을 켜 주세요', body: '환기로는 집 안이 식지 않아요.\n참지 마세요.' },
    steps: [{ at: 9300, route: '/home', tap: '추천 이유 보기' }] },
  { id: 'n-danger', chapter: '5 · 폭염 안전', title: '건강이 먼저', dur: 15000, kind: MIX, narration: '', now: D + '15:20:00+09:00', scenario: 'heat_guardrail', route: '/home',
    caption: '폭염에는 절약보다 건강이 먼저입니다', lock: { until: 8000, urgent: true },
    notif: { at: 700, until: 8000, tapAt: 6800, urgent: true, tag: '긴급 · 폭염 위험', title: '지금 바로 냉방을 켜 주세요!', body: '집 안이 위험한 온도예요. 요금보다 건강이 먼저예요.\n' },
    steps: [{ at: 11000, route: '/home', tap: '추천 이유 보기' }] },
  { id: 'n-ask', chapter: '6 · 체감 알림', title: '내 체감을 물어요', dur: 8000, kind: MIX, narration: '', now: '2026-08-10T15:30:00+09:00', scenario: 'no_indoor', route: '/home',
    caption: '체감을 묻는 건,\n나중에 나에게 맞는 추천을 하기 위해서예요', lock: { until: 5400 },
    notif: { at: 500, until: 5400, tag: '체감 알림', title: '지금 집 안은 어떤가요?', body: '더워요 · 좋아요 · 추워요 중 하나만 눌러 주세요.', buttons: true, pressAt: 3200, press: 'hot' },
    steps: [{ at: 4800, route: '/feedback', now: '2026-08-10T15:36:00+09:00', answer: 'hot' }] },
  { id: 'n-feel', chapter: '7 · 체감 기록', title: '내가 남긴 체감이 쌓여요', dur: 21000, kind: REAL, narration: '', now: '2026-08-10T15:36:00+09:00', scenario: 'no_indoor', route: '/feedback',
    caption: '체감이 쌓이면 나에게 맞춘 추천으로 바뀌어요.',
    steps: [{ at: 3000, glide: 520, ms: 5000 }, { at: 9500, glide: 600, ms: 5000 }, { at: 15500, glide: 700, ms: 4500 }] },
  { id: 'n-report', chapter: '8 · 전기요금 리포트', title: '목표와 기록을 한눈에', dur: 20500, kind: REAL, narration: '', now: '2026-08-10T20:00:00+09:00', scenario: 'ventilate_ok', route: '/report', saving: true,
    caption: '목표 대비 요금, 월별 변화, 안내 기록까지 쌓여요.',
    steps: [{ at: 2500, glide: 380, ms: 4500 }, { at: 8500, glide: 380, ms: 4500 }, { at: 14500, glide: 320, ms: 4000 }] },
];
const IS_NOTIFY = typeof window !== 'undefined' && window.location.hash.includes('notify');
const NOTE_TEXT = IS_NOTIFY ? '시연 모드 · 시나리오: 2026.08 여름 · 실제 날씨와 이용 기록이 아니에요' : '시연 시나리오 · 실제 날씨와 실제 이용 기록이 아니에요';
const SCENES: Scene[] = IS_NOTIFY ? NOTIFY : typeof window !== 'undefined' && window.location.hash.includes('flow') ? FLOW : typeof window !== 'undefined' && window.location.hash.includes('alerts') ? ALERTS : typeof window !== 'undefined' && window.location.hash.includes('full') ? FULL : STORY;

const KST = (iso?: string) => iso ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '';
const sec = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

export function DemoStage() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [clean, setClean] = useState(false);
  const [scale, setScale] = useState(1);
  const fired = useRef(new Set<string>());
  const skipTick = useRef(false);
  const fresh = useRef(false); // 장면이 바뀐 직후 한 번은 지난 장면의 시간이 남아 있어서, 새 장면의 단계가 곧바로 실행되지 않게 넘긴다
  const scene = SCENES[index]!;
  const indexRef = useRef(index); indexRef.current = index;

  useEffect(() => {
    const fit = () => { const h = window.visualViewport?.height ?? window.innerHeight; setScale(Math.max(0.4, Math.min(1, (h - (clean ? 190 : 170)) / 932, (window.innerWidth - 48) / 430))); }; // 폰 화면에서는 주소창 때문에 세로가 줄어, 아래 자막까지 한 화면에 들어오게 여유를 둔다
    fit(); window.addEventListener('resize', fit); window.visualViewport?.addEventListener('resize', fit); return () => { window.removeEventListener('resize', fit); window.visualViewport?.removeEventListener('resize', fit); };
  }, [clean]);

  const api = useCallback(async (): Promise<DemoApi | null> => {
    for (let i = 0; i < 40; i++) {
      const d = (frame.current?.contentWindow as unknown as { __demo?: DemoApi } | null)?.__demo;
      if (d) return d;
      await new Promise(r => window.setTimeout(r, 150));
    }
    return null;
  }, []);

  // 장면이 바뀌면 그 장면의 시각·상황·화면을 앱에 맞춘다.
  useEffect(() => {
    setElapsed(0); fired.current = new Set(); skipTick.current = true; fresh.current = true; // 새 장면의 첫 틱에는 지난 장면의 시간이 남아 있어서, 다음 장면을 건너뛰지 않게 한 번 넘긴다
    if (scene.slide) return;
    let alive = true;
    void api().then(d => { if (alive && d && scene.route) void d.play({ now: scene.now, scenario: scene.scenario, route: scene.route, saving: scene.saving }); });
    return () => { alive = false; };
  }, [index, scene, api]);

  // 시간이 흐르게 한다. 장면이 끝나면 다음 장면으로, 마지막이면 멈춘다.
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setElapsed(e => e + 100), 100);
    return () => window.clearInterval(id);
  }, [playing]);
  useEffect(() => {
    if (skipTick.current) { skipTick.current = false; return; }
    if (!playing || elapsed < scene.dur) return;
    if (index < SCENES.length - 1) setIndex(index + 1); else setPlaying(false);
  }, [elapsed, playing, scene.dur, index]);

  // 장면 안의 단계(알림에 답하기, 화면 바꾸기)
  useEffect(() => {
    if (fresh.current) { fresh.current = false; return; }
    (scene.steps ?? []).forEach(st => {
      const key = `${index}:${st.at}`;
      if (elapsed >= st.at && !fired.current.has(key)) {
        fired.current.add(key);
        if (st.ops) { void api().then(async d => { if (!d) return; for (const op of st.ops!) { if (indexRef.current !== index) return; await d.act(op); await new Promise(r => window.setTimeout(r, op.wait ?? 900)); } }); return; }
        if (st.glide !== undefined) { void api().then(d => d?.glide(st.glide!, st.ms ?? 4500)); return; }
        void api().then(async d => { if (!d || !st.route) return; if (st.scroll || st.tap) { d.tap((st.tap ?? st.scroll)!, !!st.tap); return; } if (st.answer) await d.answer(st.answer); await d.play({ now: st.now ?? scene.now, scenario: st.scenario, route: st.route, saving: scene.saving }); });
      }
    });
  }, [elapsed, index, scene, api]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === ' ') { e.preventDefault(); setPlaying(p => !p); }
      if (e.key === 'ArrowRight') setIndex(i => Math.min(SCENES.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1));
      if (e.key.toLowerCase() === 'h') setClean(c => !c);
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  const list = scene.notifs ?? (scene.notif ? [scene.notif] : []);
  const n = list.find(x => elapsed >= x.at && elapsed < x.until) ?? list[0];
  const showNotif = !!n && elapsed >= n.at && elapsed < n.until;
  const pressed = n?.pressAt !== undefined && elapsed >= n.pressAt ? n.press : undefined;
  const total = SCENES.reduce((a, s) => a + s.dur, 0), done = SCENES.slice(0, index).reduce((a, s) => a + s.dur, 0) + Math.min(elapsed, scene.dur);
  const restart = () => { setIndex(0); setElapsed(0); setPlaying(true); };

  return <div className={`dm${clean ? ' dm--clean' : ''}`}>
    <section className="dm__left" aria-label="시연 화면">
      <div className="dm__phone" style={{ width: 430 * scale + 20, height: 932 * scale + 20 }}>
        <span className="dm__btn dm__btn--a" aria-hidden="true"/><span className="dm__btn dm__btn--v1" aria-hidden="true"/><span className="dm__btn dm__btn--v2" aria-hidden="true"/><span className="dm__btn dm__btn--p" aria-hidden="true"/>
        
        <div className={`dm__screen${scene.lock ? ' has-lock' : ''}${scene.lock && elapsed < scene.lock.until ? ' is-locked' : ''}`} style={{ transform: `scale(${scale})` }}>
          <div className="dm__status" aria-hidden="true"><b>{scene.now ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit', hour12: false }).format(new Date(scene.now)).replace(/^0/, '') : '9:41'}</b><span><svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5" width="3" height="7" rx="1"/><rect x="10" y="2" width="3" height="10" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg><svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M1.5 4.2a9.5 9.5 0 0 1 13 0"/><path d="M4 7a6 6 0 0 1 8 0"/><circle cx="8" cy="10" r="1" fill="currentColor" stroke="none"/></svg></span></div>
          <iframe ref={frame} className="dm__frame" title="시온 앱 화면" src={window.location.pathname + window.location.search + '#embed'}/>
          {scene.slide && <div className="dm__slide" key={scene.id}>
            {scene.slide.mascot && <img className="dm__mascot" src={mascotImg} alt=""/>}
            {scene.slide.toggle && <div className="dm__toggle" aria-hidden="true"><span className="dm__toggle-hot">에어컨을 끄면 31° · 더워요</span><span className="dm__toggle-cold">에어컨을 켜면 23° · 추워요</span></div>}
            <b>{scene.slide.big}</b>{scene.slide.lines.map(l => <p key={l}>{l}</p>)}
          </div>}
          {scene.lock && <div key={`lock-${scene.id}`} className={`dm__lock${elapsed >= scene.lock.until ? ' is-open' : ''}${scene.lock.off ? ' is-off' : ''}${scene.lock.urgent ? ' is-urgent' : ''}`} aria-hidden="true">
            <span className="dm__lock-date">{scene.now ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long' }).format(new Date(scene.now)) : ''}</span>
            <b className="dm__lock-time">{scene.now ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit', hour12: false }).format(new Date(scene.now)).replace(/^0/, '') : ''}</b>
            {scene.lock.off && <span className="dm__lock-off">화면이 꺼진 채로 일하는 중</span>}
          </div>}
          {n && !scene.lock && <div className={`dm__veil${showNotif ? ' is-on' : ''}${showNotif && n.urgent ? ' is-urgent' : ''}`} aria-hidden="true"/>}
          {n && <div key={`${scene.id}-${n.at}`} className={`dm__notif${showNotif ? ' is-on' : ''}${n.urgent ? ' is-urgent' : ''}${n.tapAt !== undefined && elapsed >= n.tapAt ? ' is-tapped' : ''}`} aria-hidden={!showNotif}>
            <div className="dm__notif-tag">{n.tag ?? '알림이 도착했어요'} · 시연용 화면</div>
            <p className="dm__notif-t">{n.title}</p>
            <p className="dm__notif-b">{n.body}</p>
            {n.buttons && <div className="dm__notif-btns">{(['hot', 'ok', 'cold'] as const).map(k => <span key={k} className={pressed === k ? 'is-pressed' : ''}>{{ hot: '더워요', ok: '좋아요', cold: '추워요' }[k]}</span>)}</div>}
          </div>}
        </div>
      </div>
      <p className="dm__cap" aria-live="polite">{scene.caption}</p>
      <p className="dm__note">{NOTE_TEXT}</p>
    </section>

    <aside className="dm__side">
      <p className="dm__step">{index + 1} / {SCENES.length} · {scene.chapter}</p>
      <h1>{scene.title}</h1>
      {scene.kind && <p className="dm__kind">{scene.kind}</p>}
      {scene.narration && <div className="dm__say"><small>발표 멘트</small><p>{scene.narration}</p></div>}
      <div className="dm__bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><i style={{ width: `${(done / total) * 100}%` }}/></div>
      <p className="dm__time">{sec(done)}초 / {sec(total)}초</p>
      <div className="dm__ctl">
        <button type="button" onClick={() => setIndex(i => Math.max(0, i - 1))} disabled={index === 0}>이전</button>
        <button type="button" className="dm__play" onClick={() => (done >= total ? restart() : setPlaying(p => !p))}>{done >= total ? '처음부터 다시' : playing ? '일시정지' : '재생'}</button>
        <button type="button" onClick={() => setIndex(i => Math.min(SCENES.length - 1, i + 1))} disabled={index === SCENES.length - 1}>다음</button>
        <button type="button" onClick={() => setClean(true)} title="녹화할 때 오른쪽 설명을 숨겨요(H 키로 되돌려요)">녹화 화면</button>
      </div>
      <ol className="dm__list">{SCENES.map((s, i) => <li key={s.id}><button type="button" aria-current={i === index ? 'step' : undefined} onClick={() => { setIndex(i); }}><span>{i + 1}</span>{s.title}</button></li>)}</ol>
      <p className="dm__keys">스페이스: 재생·정지 · 좌우 화살표: 장면 이동 · H: 녹화 화면</p>
    </aside>
  </div>;
}
