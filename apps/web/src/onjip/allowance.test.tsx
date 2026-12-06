// D-089: 오늘 써도 되는 전기요금. 서버가 계산한 값만 보여 주고, 지금까지 쓴 요금은 입력한 값만 쓴다.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TariffPlanOut } from '../contracts';
import { Allowance } from './Allowance';
import { oc } from './connect-copy';

const t = oc.allowance;
const plan = (over: Partial<TariffPlanOut> = {}): TariffPlanOut => ({
  tariff_source: 's', tariff_effective_from: '2026-06-01', period_start: '2026-08-01', period_end: '2026-08-31', period_basis: 'calendar_month', prorated: false,
  contract_type: 'low_voltage', contract_basis: 'assumed', discount_won: 0, budget_won: 50000, budget_kwh: 350, budget_too_low: false,
  days_total: 31, days_left: 12, daily_allowance_won: 1600, daily_allowance_basis: 'even', daily_allowance_days: 31, over_budget: false, ...over,
});
const json = (data: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }));
function server(first: TariffPlanOut | null, afterSave?: TariffPlanOut) {
  let current = first;
  const calls: { path: string; method: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ path, method, body: init?.body ? JSON.parse(init.body as string) : undefined });
    if (method === 'PATCH') { if (afterSave) current = afterSave; return json({}); }
    return current ? json(current) : json({ error: { code: 'AUTH_REQUIRED', message: 'x' } }, 401);
  }));
  return calls;
}

describe('오늘 써도 되는 전기요금', () => {
  it('쓴 요금을 모르면 목표를 기간 일수로 나눈 값이라고 밝힌다', async () => {
    server(plan());
    render(<Allowance/>);
    expect(await screen.findByText(t.about('1,600원'))).toBeInTheDocument();
    expect(screen.getByText(t.basisEven('50,000원', 31))).toBeInTheDocument();
    expect(screen.getByText(t.enterSummary)).toBeInTheDocument();
  });
  it('쓴 요금을 입력하면 저장하고, 서버가 다시 계산한 값으로 바꿔 보여 준다', async () => {
    const calls = server(plan(), plan({ bill_so_far_won: 32000, bill_so_far_on: '2026-08-20', daily_allowance_won: 1500, daily_allowance_basis: 'so_far', daily_allowance_days: 12 }));
    render(<Allowance/>);
    fireEvent.change(await screen.findByLabelText(t.inputLabel), { target: { value: '32,000' } });
    fireEvent.click(screen.getByRole('button', { name: t.save }));
    expect(await screen.findByText(t.about('1,500원'))).toBeInTheDocument();
    expect(screen.getByText(t.basisSoFar('8월 20일', '32,000원', 12))).toBeInTheDocument();
    expect(calls.find(c => c.method === 'PATCH')).toMatchObject({ path: '/api/v1/households/current', body: { bill_so_far_won: 32000 } });
    expect(screen.getByRole('button', { name: t.clear })).toBeInTheDocument();
  });
  it('입력한 요금이 목표에 닿았으면 금액 대신 여유가 없다고 말하고, 참으라고 하지 않는다', async () => {
    server(plan({ bill_so_far_won: 52000, bill_so_far_on: '2026-08-20', daily_allowance_won: 0, daily_allowance_basis: 'so_far', daily_allowance_days: 12, over_budget: true }));
    render(<Allowance/>);
    expect(await screen.findByText(t.none)).toBeInTheDocument();
    expect(screen.getByText(t.over('50,000원'))).toBeInTheDocument();
    expect(screen.queryByText(/약 0원/)).toBeNull();
  });
  it('빈 값은 저장하지 않는다', async () => {
    const calls = server(plan());
    render(<Allowance/>);
    expect(await screen.findByRole('button', { name: t.save })).toBeDisabled();
    expect(calls.some(c => c.method === 'PATCH')).toBe(false);
  });
  it('목표가 없거나 계획을 읽지 못하면 아무것도 그리지 않는다(값을 지어내지 않는다)', async () => {
    const calls = server(plan({ budget_won: null, daily_allowance_won: null, daily_allowance_basis: null }));
    const { container } = render(<Allowance/>);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(container).toBeEmptyDOMElement();
    server(null);
    const second = render(<Allowance/>);
    await waitFor(() => expect(second.container).toBeEmptyDOMElement());
  });
});
