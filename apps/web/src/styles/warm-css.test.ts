// 그래프·막대·점이 다시 사라지지 않게 지키는 검사: 따뜻한 미니멀 색 변수는 (1) 테마 속성이 없어도 .warm 화면에서 정의되고 (2) 모든 사용처에 기본값이 있다.
// vitest 는 .css 를 빈 값으로 처리하므로 파일을 직접 읽는다(테스트는 apps/web 에서 실행된다).
import { describe, expect, it } from 'vitest';
// @ts-expect-error 테스트에서만 쓰는 node 모듈(앱 tsconfig 에 node 타입이 없다)
import { readFileSync } from 'node:fs';

const css: string = readFileSync('src/styles/warm.css', 'utf8');
const chart: string = readFileSync('src/onjip/WarmChart.tsx', 'utf8');

const report: string = readFileSync('src/pages/ReportWarm.tsx', 'utf8');
const gauge: string = readFileSync('src/onjip/GoalGauge.tsx', 'utf8');

describe('따뜻한 미니멀 색 변수', () => {
  it('리포트 월별 막대는 SVG에 색과 위치를 직접 넣어 CSS 없이도 그려진다', () => {
    expect(report).toMatch(/function BillBars/);
    expect(report).toContain("fill={last ? '#a9bf92' : '#dde8d0'}"); // 막대 색을 SVG 속성으로 직접 가진다
    expect(report).not.toMatch(/className="wm-vbars"/);
  });
  it('목표 게이지는 초록·노랑·빨강 띠 색을 직접 가지고 리포트가 그것을 쓴다', () => {
    expect(gauge).toMatch(/GAUGE_BACKGROUND = 'linear-gradient\(90deg, #a6d1a0[^']*#f3e2a6[^']*#f0b49f/);
    expect(gauge).toContain('style={{ background: GAUGE_BACKGROUND }}');
    expect(report).toContain('<GoalGauge');
  });
  it('검사 대상 파일을 읽었다', () => { expect(css.length).toBeGreaterThan(500); expect(chart.length).toBeGreaterThan(200); });
  it('.warm 화면 안에서도 --wm-* 가 정의된다(html data-theme 에만 기대지 않는다)', () => {
    expect(css).toMatch(/html\[data-theme='warm'\],\s*\.warm\s*\{[^}]*--wm-sage:/);
  });
  it('var(--wm-*) 는 모두 기본값을 갖는다(변수가 없어도 선·막대 색이 사라지지 않는다)', () => {
    expect(css.match(/var\(--wm-[a-z-]+\)/g) ?? []).toEqual([]);
  });
  it('기온 그래프의 선·점·라벨은 CSS 없이도 보이도록 색 속성을 직접 가진다', () => {
    expect(chart).toMatch(/className="wm-chart__line"[^>]*stroke="#a9bf92"/);
    expect(chart).toMatch(/className="wm-chart__dot"[^>]*fill="#d9534f"/);
  });
});
