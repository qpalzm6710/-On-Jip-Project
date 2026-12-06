// 화면 표시용 포맷. 내부 시각은 UTC 문자열, 표시만 Asia/Seoul.
const TZ = 'Asia/Seoul';
const valid = (v: string | null | undefined): v is string => !!v && !Number.isNaN(Date.parse(v));

function parts(value: string) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date(value));
  const get = (t: string) => Number(p.find(x => x.type === t)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') };
}

/** "오후 7:20" */
export function clock(value: string | null | undefined): string | null {
  if (!valid(value)) return null;
  const { hour, minute } = parts(value);
  const half = hour < 12 ? '오전' : '오후';
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${half} ${h}:${String(minute).padStart(2, '0')}`;
}

/** 오전/오후만. 막대 그래프 눈금처럼 시각 숫자만 있을 때 구분용으로 쓴다. */
export function halfOf(value: string | null | undefined): '오전' | '오후' | null {
  if (!valid(value)) return null;
  return parts(value).hour < 12 ? '오전' : '오후';
}

/** "8:20" (오전·오후 없이, 04 숫자 줄) */
export function clockBare(value: string | null | undefined): string | null {
  return clock(value)?.replace(/^오[전후] /, '') ?? null;
}

/** 관측 시각처럼 정시가 흔한 값: "오후 7시", 분이 있으면 "오후 7:10" */
export function clockShort(value: string | null | undefined): string | null {
  if (!valid(value)) return null;
  const { minute } = parts(value);
  const full = clock(value)!;
  return minute === 0 ? `${full.replace(/:00$/, '')}시` : full;
}

/** "10월 26일" */
export function monthDay(value: string): string {
  const { month, day } = parts(value);
  return `${month}월 ${day}일`;
}

/** "10월 26일 오후 7:20" */
export function dateTime(value: string | null | undefined): string | null {
  if (!valid(value)) return null;
  return `${monthDay(value)} ${clock(value)}`;
}

/** 서울 기준 날짜 키 YYYY-M-D */
export function dayKey(value: string): string {
  const { year, month, day } = parts(value);
  return `${year}-${month}-${day}`;
}

/** 지금 시각. 공유 미리보기의 시연 재생이 `__DEMO_NOW__`를 정해 둘 때만 그 시각을 쓴다(운영에서는 늘 실제 시각). */
/** 서버가 /meta 로 준 DEMO_NOW 를 화면의 "지금"으로 심는다. 없으면 실제 시각. */
export function setServerDemoNow(iso: string | null | undefined): void {
  (globalThis as { __DEMO_NOW__?: string }).__DEMO_NOW__ = iso || undefined;
}
/** 시연 기준 시각 문구(예: 2026.08.14 오후 3시). 고정하지 않았으면 null */
export function demoClockLabel(): string | null {
  const o = (globalThis as { __DEMO_NOW__?: string }).__DEMO_NOW__;
  if (!o || Number.isNaN(Date.parse(o))) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', hour12: false }).formatToParts(new Date(o)).map(x => [x.type, x.value]));
  const h = Number(p.hour) % 24;
  return `${p.year}.${p.month}.${p.day} ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시`;
}
export const nowDate = (): Date => { const o = (globalThis as { __DEMO_NOW__?: string }).__DEMO_NOW__; return o ? new Date(o) : new Date(); };

export function daysAgo(value: string, now = nowDate()): number {
  const a = parts(value), b = parts(now.toISOString());
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86400000);
}

/** 온도 "18°", "-9°", "21.5°". 소수 첫째 자리까지 */
export function degrees(v: number): string {
  const r = Math.round(v * 10) / 10;
  return `${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)}°`;
}

/** [QA X7] 표시용 시군구 띄어쓰기: "수원시팔달구" → "수원시 팔달구". 원본 값은 바꾸지 않는다. */
export function spaceSigungu(name: string): string {
  return name.replace(/^(\S+?시)(\S+[구군])$/, '$1 $2');
}

/** 동네 표시 이름(Figma 02 "수원시 팔달구 행궁동"). 도 이름은 경기도뿐이라 생략한다. */
export function regionLabel(r: { sigungu: string; eupmyeondong: string }): string {
  return `${spaceSigungu(r.sigungu)} ${r.eupmyeondong}`;
}

/** "2026년 11월 24일" (한국 날짜). 동의·설정 변경 확인 문구에 쓴다. */
export function koreanDate(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' }).format(d);
}
