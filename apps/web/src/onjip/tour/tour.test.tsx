import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readLocal } from '../store';
import { SpotlightTour } from './SpotlightTour';
import { TOUR_STEPS } from './steps';
import { endTour, startTour } from './tourStore';

const mount = () => render(<MemoryRouter initialEntries={['/home']}>
  <SpotlightTour/>
  <Routes>
    <Route path="/home" element={<div><div className="wm-action">행동</div><button className="wm-why">추천 이유</button></div>}/>
    <Route path="/notifications" element={<main className="dash__main"><div className="sw-list">알림</div><div className="sw-list">종류</div></main>}/>
    <Route path="/settings" element={<p>마이</p>}/>
  </Routes>
</MemoryRouter>);

describe('서비스 이용 가이드(스포트라이트 투어)', () => {
  beforeEach(() => {
    HTMLElement.prototype.getClientRects = (() => [{}]) as unknown as typeof HTMLElement.prototype.getClientRects;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 100, left: 20, right: 320, bottom: 180, width: 300, height: 80, x: 20, y: 100, toJSON: () => ({}) });
  });

  it('시작하면 실제 화면 위에 현재 단계와 전체 단계 수를 보여 준다', async () => {
    mount();
    expect(screen.queryByRole('dialog')).toBeNull(); // 시작하기 전에는 아무것도 덮지 않는다
    act(() => { void startTour(true); });
    expect(await screen.findByText('홈 · 1 / 5')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: TOUR_STEPS[0]!.title })).toBeInTheDocument();
    expect(screen.getByText('행동')).toBeInTheDocument(); // 사진이 아니라 실제 화면이 아래에 있다
    expect(screen.queryByRole('button', { name: '이전' })).toBeNull();
  });

  it('다음·이전으로 오가고, 다른 탭의 단계에서는 그 화면으로 실제로 이동한다', async () => {
    mount();
    act(() => { void startTour(true); });
    fireEvent.click(await screen.findByRole('button', { name: '다음' }));
    expect(await screen.findByRole('heading', { name: TOUR_STEPS[1]!.title })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '이전' }));
    expect(await screen.findByRole('heading', { name: TOUR_STEPS[0]!.title })).toBeInTheDocument();
  });

  it('건너뛰면 끝난 것으로 기록되어 다시 강제로 나타나지 않는다', async () => {
    mount();
    act(() => { void startTour(); });
    expect(readLocal().tour).toBe('pending');
    fireEvent.click(await screen.findByRole('button', { name: '건너뛰기' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(readLocal().tour).toBe('done');
  });
});

describe('예시 화면 투어(가입 직후, 우리 집 정보를 받기 전)', () => {
  beforeEach(() => {
    HTMLElement.prototype.getClientRects = (() => [{}]) as unknown as typeof HTMLElement.prototype.getClientRects;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 100, left: 20, right: 320, bottom: 180, width: 300, height: 80, x: 20, y: 100, toJSON: () => ({}) });
  });

  it('첫 단계뿐 아니라 모든 단계에 예시 화면이라고 밝힌다', async () => {
    mount();
    await act(async () => { await startTour(false, true); });
    expect(await screen.findByText('예시 화면이에요. 우리 집 정보는 곧 직접 입력해요.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(await screen.findByRole('heading', { name: TOUR_STEPS[1]!.title })).toBeInTheDocument();
    expect(screen.getByText('예시 화면이에요. 실제 우리 집 값이 아니에요.')).toBeInTheDocument();
    act(() => { endTour(); });
  });
  it('보통의 다시 보기 투어(실제 우리 집 화면)에는 예시 표시를 붙이지 않는다', async () => {
    mount();
    act(() => { void startTour(true); });
    expect(await screen.findByRole('heading', { name: TOUR_STEPS[0]!.title })).toBeInTheDocument();
    expect(screen.queryByText(/예시 화면이에요/)).toBeNull();
    act(() => { endTour(); });
  });

  it('예시 모드를 켜서 시작하고, 끝내면 끈다', async () => {
    const { sampleApi } = await import('../../api');
    await act(async () => { await startTour(false, true); });
    expect(sampleApi()).toBe(true);
    act(() => { endTour(); });
    expect(sampleApi()).toBe(false);
    expect(readLocal().tour).toBe('done');
  });
});

describe('가이드를 봤다는 표시를 계정에 남긴다(D-088)', () => {
  it('끝내거나 건너뛰면 이 기기와 계정 양쪽에 남긴다', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ login_id: 'a', has_household: true, consents: [], tour_seen_at: '2026-12-06T00:00:00Z' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    act(() => { void startTour(); });
    act(() => { endTour(); });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/v1/account');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ tour_seen: true });
    expect(readLocal().tour).toBe('done');
  });
  it('계정에 남기지 못해도(로그인 전·연결 끊김) 이 기기의 표시는 남는다', () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    act(() => { void startTour(); });
    expect(() => act(() => { endTour(); })).not.toThrow();
    expect(readLocal().tour).toBe('done');
  });
});
