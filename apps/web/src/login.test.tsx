// 참여 코드 로그인(디자인 v1): 입력 규칙, 오류·잠금 문구, 흐름, 접근성, 담당자 발급
import { clearLocal } from './onjip/store';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { App } from './App';
import { AdminCodes } from './components/AdminCodes';
import { LoginSheet, normalizeCode } from './components/LoginSheet';
import type { AdminCodeList, Mode } from './contracts';
import { ko } from './copy/ko';
import { makeMockHome, mockMeta } from './mock';

function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }
const err = (status: number, code: string) => response({ error: { code, message: 'x' } }, status);
const live = { ...mockMeta, mode: 'live' as const, demo_scenarios_enabled: false };

function renderSheet(mode: Mode = 'live') {
  return render(<MemoryRouter initialEntries={['/start']}><Routes>
    <Route path="/start" element={<LoginSheet mode={mode}/>}/>
    <Route path="/home" element={<p>홈 화면</p>}/>
    <Route path="/setup" element={<p>설정 화면</p>}/>
  </Routes></MemoryRouter>);
}
const input = () => screen.getByLabelText(ko.login.inputLabel);
const submit = () => screen.getByRole('button', { name: ko.login.submit });
const cells = (container: HTMLElement) => [...container.querySelectorAll('.login__cell')].map(c => c.textContent).join('');

describe('참여 코드 입력 규칙', () => {
  it('소문자는 대문자로, 공백·하이픈은 지우고 6자리까지만', () => {
    expect(normalizeCode(' 4k7-q2n ')).toBe('4K7Q2N');
    expect(normalizeCode('abc def ghj')).toBe('ABCDEF');
  });
  it('6자리가 차야 들어가기가 켜지고, 6칸은 보여 주기만 한다', () => {
    const { container } = renderSheet();
    expect(submit()).toBeDisabled();
    expect(input()).toHaveAttribute('autocomplete', 'one-time-code');
    expect(container.querySelector('.login__cells')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.change(input(), { target: { value: '4k7q2' } });
    expect(cells(container)).toBe('4K7Q2');
    expect(submit()).toBeDisabled();
    fireEvent.change(input(), { target: { value: '4k7-q2n' } }); // 붙여넣기
    expect(cells(container)).toBe('4K7Q2N');
    expect(submit()).toBeEnabled();
  });
});

describe('참여 코드 확인', () => {
  it('틀리면 칸과 문구가 주의색, 문구는 aria-live로 읽힌다', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(err(401, 'AUTH_REQUIRED'))));
    const { container } = renderSheet();
    fireEvent.change(input(), { target: { value: 'ZZZZZZ' } });
    fireEvent.submit(submit());
    const msg = await screen.findByText(ko.login.wrong);
    expect(msg).toHaveAttribute('aria-live', 'polite');
    expect(msg).toHaveClass('is-error');
    expect(container.querySelector('.login__code')).toHaveClass('is-error');
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(input(), { target: { value: 'ZZZZZ' } }); // 고치기 시작하면 오류 표시를 지운다
    expect(screen.getByText(ko.login.hint)).not.toHaveClass('is-error');
  });
  it('여러 번 틀려 잠기면(429) 5분 안내', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(err(429, 'RATE_LIMITED'))));
    renderSheet();
    fireEvent.change(input(), { target: { value: 'ZZZZZZ' } });
    fireEvent.submit(submit());
    expect(await screen.findByText(ko.login.locked)).toHaveClass('is-error');
  });
  it('맞고 등록된 가구면 홈으로', async () => {
    const home = makeMockHome('ventilate_ok');
    const fetcher = vi.fn((path: string) => Promise.resolve(path.endsWith('/session') ? response(undefined, 204) : response(home.household)));
    vi.stubGlobal('fetch', fetcher);
    renderSheet();
    fireEvent.change(input(), { target: { value: 'hjk247' } });
    fireEvent.submit(submit());
    expect(await screen.findByText('홈 화면')).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith('/api/v1/session', expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: 'HJK247' }) }));
  });
  it('맞지만 등록 전이면 설정 4단계로', async () => {
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/session') ? response(undefined, 204) : err(401, 'AUTH_REQUIRED'))));
    renderSheet();
    fireEvent.change(input(), { target: { value: 'NEW234' } });
    fireEvent.submit(submit());
    expect(await screen.findByText('설정 화면')).toBeInTheDocument();
  });
});

describe('코드 분실·시연 링크', () => {
  it('코드를 잃어버렸어요는 aria-expanded로 안내를 펼친다', () => {
    renderSheet();
    const btn = screen.getByRole('button', { name: ko.login.lost });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(ko.login.lostTitle).closest('.login__help')).not.toBeVisible();
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(ko.login.lostTitle).closest('.login__help')).toBeVisible();
  });
  it('코드 없이 시연 보기는 demo에서만', () => {
    renderSheet('live');
    expect(screen.queryByRole('link', { name: ko.login.demo })).not.toBeInTheDocument();
    expect(screen.getByText(ko.login.foot)).toBeInTheDocument();
  });
  it('소개 화면(동의 전)에는 참여 코드 입력이 없다', async () => {
    clearLocal(); // 처음 쓰는 기기: 저장된 동의가 없어야 소개부터 보인다
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(live) : err(401, 'AUTH_REQUIRED'))));
    render(<MemoryRouter initialEntries={['/start']}><App/></MemoryRouter>);
    expect(await screen.findByText('밖의 날씨를 넘어, 우리 집의 온도를 생각하다.')).toBeInTheDocument();
    expect(screen.queryByLabelText(ko.login.inputLabel)).not.toBeInTheDocument();
  });
  it('live 우리 집에는 새로 등록하기가 없다(코드 1개 = 가구 1곳)', async () => {
    const home = makeMockHome('ventilate_ok');
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(live) : response({ ...home.household, mode: 'live' }))));
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    expect(await screen.findByText(ko.settings.dong)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ko.settings.newRegistration })).not.toBeInTheDocument();
  });
});

describe('담당자 참여 코드', () => {
  const list: AdminCodeList = { mode: 'live', items: [
    { code_id: 'c1', household: 'H-01', dong_label: '행궁동', status: 'active', issued_at: '2026-10-26T00:00:00Z', last_used_at: null },
    { code_id: null, household: 'H-02', dong_label: null, status: 'none', issued_at: null, last_used_at: null },
  ] };
  it('새 코드는 발급 때 한 번만 보이고, 다시 발급은 확인을 거친다', async () => {
    const fetcher = vi.fn((path: string, init?: RequestInit) => Promise.resolve(init?.method === 'POST'
      ? response({ code: 'HJK247', code_id: 'c2', household: JSON.parse(String(init.body)).household ?? null, issued_at: '2026-10-26T01:00:00Z', sessions_ended: 2 }, 201)
      : response(list)));
    vi.stubGlobal('fetch', fetcher);
    render(<AdminCodes/>);
    const row = (await screen.findByText('H-01 · 행궁동')).closest('li')!;
    expect(within(row).getByText(/^사용 중/)).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: ko.admin.codes.reissue }));
    expect(within(row).getByText(ko.admin.codes.confirmText)).toBeInTheDocument();
    expect(fetcher.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    fireEvent.click(within(row).getByRole('button', { name: ko.admin.codes.reissue }));
    expect(await screen.findByText('HJK247')).toBeInTheDocument();
    expect(screen.getByText(ko.admin.codes.issuedFor('H-01'))).toBeInTheDocument();
    expect(screen.getByText(ko.admin.codes.signedOut(2))).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith('/api/v1/admin/codes', expect.objectContaining({ method: 'POST', body: JSON.stringify({ household: 'H-01' }) }));
    fireEvent.click(screen.getByRole('button', { name: ko.admin.codes.close }));
    await waitFor(() => expect(screen.queryByText('HJK247')).not.toBeInTheDocument());
  });
  it('코드 없는 가구(코드 도입 전 등록)는 바로 코드 발급', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(response(list))));
    render(<AdminCodes/>);
    const row = (await screen.findByText('H-02 · –')).closest('li')!;
    expect(within(row).getByText('코드 없음')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: ko.admin.codes.issueFor })).toBeInTheDocument();
  });
});
