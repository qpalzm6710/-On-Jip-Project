import type { EnvValueOut } from './contracts';
export const time = (value: string | null | undefined) => value && !Number.isNaN(Date.parse(value)) ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '시각 정보 없음';
export const actions = { done: '했어요', difficult: '하기 어려워요', later: '나중에' };
export const feelings = { hot: '더워요', ok: '딱 좋아요', cold: '추워요' };
export const reasons = { no_device: '기기 없음', cost_concern: '요금 부담', window_hard: '창문 열기 어려움' };
export const labels: Record<string, string> = { temp_c: '바깥 기온', humidity_pct: '습도', pty: '비·눈', wind_ms: '바람', pm10: '미세먼지', pm25: '초미세먼지', pm10_grade: '미세먼지 등급', pm25_grade: '초미세먼지 등급' };
// 기상청 활용가이드 261019, '특정 요소의 코드값 및 범주' PTY 표.
const precipitation: Record<number, string> = { 0: '비·눈 없음', 1: '비', 2: '비와 눈', 3: '눈', 4: '소나기', 5: '빗방울', 6: '빗방울과 눈날림', 7: '눈날림' };
const grades: Record<number, string> = { 1: '좋음', 2: '보통', 3: '나쁨', 4: '매우나쁨' };
export function EnvironmentValue({ value: v }: { value: EnvValueOut }) {
  const missing = v.quality === 'missing' || v.value === null;
  const coded = v.key === 'pty' || v.key.endsWith('_grade');
  const text = missing ? '자료 없음' : v.key === 'pty' ? precipitation[v.value!] ?? '확인 필요' : v.key.endsWith('_grade') ? grades[v.value!] ?? '확인 필요' : `${v.value} ${v.unit}`;
  return <article className="reading"><h3>{labels[v.key] ?? v.key}</h3><p className="reading-value">{text}</p>{!missing && coded && <p>단위: {v.unit}</p>}{v.quality === 'stale' && <p>◷ 오래된 자료</p>}{v.quality === 'suspect' && <p>! 확인 필요</p>}{v.quality === 'imputed' && <p>! 보완된 자료</p>}<p>출처: {v.source}{v.mode === 'demo' ? ' · 시연 데이터' : ''}</p><p>관측: {time(v.observed_at)}</p><p>가져온 시각: {time(v.fetched_at)}</p>{v.note && <p>{v.note}</p>}</article>;
}
