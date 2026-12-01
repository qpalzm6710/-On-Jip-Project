import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkIn, dayKey, isOwned, readCloset, resetCloset, untold } from '../closet/store';
import { GardenPage, nextReward } from './GardenPage';
import { WEEK, weekFilled } from './stages';

const meta = { mode: 'demo' } as never;
const show = (path = '/garden') => render(<MemoryRouter initialEntries={[path]}><GardenPage meta={meta}/></MemoryRouter>);
const dates = (n: number, start = '2026-01-01') => Array.from({ length: n }, (_, i) => dayKey(new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8, 10) + i, 12))));
beforeEach(() => { vi.stubEnv('VITE_CLOSET', 'on'); cleanup(); window.localStorage.clear(); resetCloset(); }); // 꾸미기는 기본으로 꺼 두므로 이 시험에서는 켠다
afterEach(() => vi.unstubAllEnvs());

describe('여정 칸 계산', () => {
  it('이번 여정에서 채운 칸 수: 오늘 다녀왔으면 오늘까지, 아니면 지난 여정이 끝났으면 새로 시작', () => {
    expect(WEEK).toBe(7);
    expect(weekFilled(0, false)).toBe(0);
    expect(weekFilled(1, true)).toBe(1);
    expect(weekFilled(7, true)).toBe(7);
    expect(weekFilled(7, false)).toBe(0);
    expect(weekFilled(8, true)).toBe(1);
    expect(weekFilled(10, false)).toBe(3);
  });
});

describe('다음 선물', () => {
  it('아직 못 받은 조건 중 가장 가까운 것을 보여 준다', () => {
    const r0 = nextReward(readCloset(), 0, 0);
    expect(r0?.item.id).toBe('sprout'); // 누적 3일
    expect(r0?.left).toBe(3);
    for (const d of dates(3)) checkIn(d);
    const r3 = nextReward(readCloset(), 3, 3);
    expect(r3?.item.id).toBe('awning'); // 누적 4일
    expect(r3?.left).toBe(1);
  });
});

describe('출석 화면(도장 여정)', () => {
  const press = () => fireEvent.click(screen.getByRole('button', { name: '출석하기' }));
  it('열기만 해서는 출석이 기록되지 않고, 버튼을 눌러야 기록된다', () => {
    const { container } = show();
    expect(readCloset().days).toEqual([]);
    expect(container.querySelectorAll('[data-stamp]')).toHaveLength(WEEK);
    expect(container.querySelector('[data-stamp="1"]')?.getAttribute('data-state')).toBe('today');
    press();
    expect(readCloset().days).toEqual([dayKey(new Date())]);
    expect(screen.getByRole('button', { name: '출석 완료' })).toBeDisabled();
    expect(container.querySelector('[data-stamp="1"]')?.getAttribute('data-state')).toBe('done');
    expect(container.querySelector('.sj-count b')?.textContent).toBe('1');
  });
  it('같은 날 다시 눌러도 두 번 세지 않고, 새로 열어도 출석 상태가 유지된다', () => {
    const first = show();
    press();
    fireEvent.click(screen.getByRole('button', { name: '출석 완료' }));
    expect(readCloset().days).toHaveLength(1);
    first.unmount();
    show(); // 새로고침과 같은 효과: 저장된 값에서 다시 그린다
    expect(screen.getByRole('button', { name: '출석 완료' })).toBeDisabled();
    expect(JSON.parse(window.localStorage.getItem('sumsum.closet.v2')!).days).toEqual([dayKey(new Date())]);
  });
  it('도장은 출석한 만큼만 찍히고, 오늘 찍을 칸은 하나로 강조되며, 찍힌 칸에는 실제 출석 날짜가 보인다', () => {
    for (const k of dates(3)) checkIn(k); // 오늘이 아닌 날들 → 오늘은 아직 안 옴
    const { container } = show();
    const states = [...container.querySelectorAll('[data-stamp]')].map(e => e.getAttribute('data-state'));
    expect(states).toEqual(['done', 'done', 'done', 'today', 'future', 'future', 'future']);
    expect(container.querySelector('[data-stamp="1"] .sj-cell__sub')?.textContent).toBe('1/1');
    expect(container.querySelector('[data-stamp="3"] .sj-cell__sub')?.textContent).toBe('1/3');
    expect(container.querySelector('[data-stamp="5"] .sj-cell__sub')?.textContent).toBe('미방문');
    expect(container.querySelector('.sj-count b')?.textContent).toBe('3');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');
  });
  it('연속이 끊겨도 누적으로 이어지고, 일곱 칸을 채우면 집에 도착한다', () => {
    for (const k of ['2026-01-01', '2026-01-02', '2026-01-05', '2026-01-06', '2026-01-07', '2026-01-09']) checkIn(k); // 6일(중간에 쉼)
    const { container } = show();
    expect(container.querySelector('[data-stamp="6"]')?.getAttribute('data-state')).toBe('done');
    expect(container.querySelector('[data-stamp="7"]')?.getAttribute('data-state')).toBe('today');
    expect(screen.getByText('오늘 도장을 찍으면 만나요.')).toBeInTheDocument();
    press();
    expect(container.querySelector('[data-stamp="7"]')?.getAttribute('data-state')).toBe('done');
    expect(screen.getByTestId('sj-home').className).toContain('is-arrived');
    expect(screen.getByText('도착했어요! 숨숨이가 반겨 줘요.')).toBeInTheDocument();
  });
  it('일곱 칸을 채운 다음 날에는 새 여정이 처음부터 시작된다', () => {
    for (const k of dates(7)) checkIn(k);
    const { container } = show();
    const states = [...container.querySelectorAll('[data-stamp]')].map(e => e.getAttribute('data-state'));
    expect(states[0]).toBe('today');
    expect(states.filter(x => x === 'done')).toHaveLength(0);
    expect(screen.getByText(/2번째 여정/)).toBeInTheDocument();
  });
  it('보상을 받는 날에는 도장이 찍힌 뒤 보상 상자가 저절로 나타나고, 소품 이름·설명을 보여 준다', async () => {
    for (const k of dates(2)) checkIn(k);
    const { container } = show();
    press(); // 누적 3일째 → 지붕 새싹
    expect(container.querySelector('[data-stamp="3"]')?.getAttribute('data-state')).toBe('done');
    expect(screen.queryByRole('dialog')).toBeNull(); // 도장이 먼저, 보상은 조금 뒤
    await screen.findByRole('dialog', {}, { timeout: 3000 });
    fireEvent.click(screen.getAllByRole('button', { name: '선물 상자 열기' }).at(-1)!); // 시트 안의 상자
    expect(screen.getAllByText('지붕 새싹').length).toBeGreaterThan(0);
    expect(screen.getByText('평소엔 살랑살랑, 비 오면 쑥 자라 꽃이 피고, 더우면 축 처져요')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '숨숨이 꾸미기' })).toBeInTheDocument();
    expect(readCloset().use).toEqual({}); // 받았다고 따로 설정이 바뀌지 않는다
    fireEvent.click(screen.getByRole('button', { name: '나중에 할래' }));
    expect(untold(readCloset())).toHaveLength(0); // 열어 본 보상은 다시 안내하지 않는다
    expect(isOwned(readCloset(), { slot: 'top', id: 'sprout' })).toBe(true);
  });
  it('7번째 도장은 집에 도착하는 연출과 함께 특별 보상(수박 파라솔)을 준다', async () => {
    for (const k of dates(6)) checkIn(k);
    show();
    press();
    expect(screen.getByTestId('sj-home').className).toContain('is-arrived');
    await screen.findByRole('dialog', {}, { timeout: 3000 });
    expect(screen.getByText('숨숨이네 집에 도착했어요')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: '선물 상자 열기' }).at(-1)!);
    expect(screen.getByText('특별 보상')).toBeInTheDocument();
    expect(screen.getByText('수박 파라솔')).toBeInTheDocument();
  });
  it('상자를 열지 않고 닫으면 보상은 그대로 남아 있다', () => {
    for (const k of dates(3)) checkIn(k);
    show();
    fireEvent.click(screen.getAllByRole('button', { name: '선물 상자 열기' })[0]);
    fireEvent.click(screen.getByRole('button', { name: '나중에 열어 볼래' }));
    expect(untold(readCloset())).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: '선물 상자 열기' })).toHaveLength(1);
  });
  it('개발용 미리보기(?days=N)는 그 단계의 도장판만 그리고, 기록은 건드리지 않는다', () => {
    const { container } = show('/garden?days=9&done=1');
    const states = [...container.querySelectorAll('[data-stamp]')].map(e => e.getAttribute('data-state'));
    expect(states.filter(x => x === 'done')).toHaveLength(2); // 9일째 = 두 번째 여정의 2칸
    expect(readCloset().days).toEqual([]);
    expect(screen.getByRole('button', { name: '출석 완료' })).toBeDisabled();
  });
});
