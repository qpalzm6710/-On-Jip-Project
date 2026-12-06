// 이번 달 목표 게이지: 초록 → 노랑 → 빨강 띠 위에 지금 위치(점)와 목표 눈금을 보여 준다.
// 띠는 목표의 125%까지 그리고, 목표(100%)는 띠의 80% 지점이다. 노랑은 목표의 80~100%, 빨강은 목표를 넘은 구간이다(화면 표시용 구분이며 판단 기준값이 아니다).
// 색만으로 구분하지 않도록 목표 눈금에 글자를 두고, 상태는 aria-valuetext로도 말해 준다.
export const GAUGE_SCALE = 1.25; // 띠 끝 = 목표의 125%
export const GAUGE_WARN = 0.8; // 노랑이 시작되는 지점 = 목표의 80%

// 띠 색은 CSS 파일에 기대지 않고 직접 가진다(스타일이 늦게 불러와져도 띠가 사라지지 않게).
export const GAUGE_BACKGROUND = 'linear-gradient(90deg, #a6d1a0 0%, #a6d1a0 54%, #f3e2a6 68%, #f3e2a6 72%, #f0b49f 82%, #f0b49f 100%)';

export type GaugeZone = 'ok' | 'near' | 'over';
export const zoneOf = (ratio: number): GaugeZone => (ratio > 1 ? 'over' : ratio >= GAUGE_WARN ? 'near' : 'ok');
const ZONE_TEXT: Record<GaugeZone, string> = { ok: '여유 있어요', near: '목표에 가까워요', over: '목표를 넘었어요' };

/** 띠 위 점의 위치(0~100%). 목표의 125%를 넘어도 끝에 머문다. */
export const markerPercent = (ratio: number) => Math.max(0, Math.min(1, ratio / GAUGE_SCALE)) * 100;

export function GoalGauge({ used, goal, label }: { used: number; goal: number; label: string }) {
  const ratio = goal > 0 ? used / goal : 0;
  const zone = zoneOf(ratio);
  return <div className="wm-gauge" data-zone={zone}>
    <div className="wm-gauge__track" style={{ background: GAUGE_BACKGROUND }} role="progressbar" aria-valuemin={0} aria-valuemax={Math.round(GAUGE_SCALE * 100)} aria-valuenow={Math.min(Math.round(GAUGE_SCALE * 100), Math.round(ratio * 100))} aria-valuetext={`목표의 ${Math.round(ratio * 100)}%, ${ZONE_TEXT[zone]}`} aria-label={label}>
      <i className="wm-gauge__dot" style={{ left: `${markerPercent(ratio)}%` }}/>
    </div>
    <span className="wm-gauge__goal" style={{ left: `${(1 / GAUGE_SCALE) * 100}%` }}>목표</span>
  </div>;
}
