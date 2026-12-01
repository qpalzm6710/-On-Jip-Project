// D-076: 비교 시연 화면은 서버가 낸 판단을 그대로 보여 주고, 시각을 바꾸면 그 시각으로 다시 묻는다.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DemoComparePage } from './pages/DemoComparePage';
import { mockMeta } from './mock';
import { DEMO_COMPARE_MOCK } from './mock-compare';

function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('같은 날씨, 다른 처방 비교 시연', () => {
  it('서버 판단을 집마다 보여 주고 카드 색은 판단에 따른다', async () => {
    const paths: string[] = [];
    vi.stubGlobal('fetch', vi.fn((p: string) => {
      paths.push(p);
      const hour = new URL(p, 'http://x').searchParams.get('hour') ?? '17';
      return Promise.resolve(response(DEMO_COMPARE_MOCK[hour]));
    }));
    render(<MemoryRouter><DemoComparePage meta={{ ...mockMeta, mode: 'demo' }}/></MemoryRouter>);
    const cards = await screen.findAllByRole('article');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText('창문 환기')).toBeInTheDocument();
    expect(cards[0].className).toContain('dc-card--vent');
    expect(within(cards[1]).getByText('체감 확인')).toBeInTheDocument();
    expect(cards[1].className).toContain('dc-card--neutral');
    expect(screen.getByText(/시연용 가정값/)).toBeInTheDocument();
    expect(paths[0]).toContain('hour=17');

    fireEvent.click(screen.getByRole('button', { name: /오후 2시/ }));
    await waitFor(() => expect(screen.getAllByText('체감 확인')).toHaveLength(2)); // 한낮에는 두 집 모두 체감을 묻는다
    expect(paths.at(-1)).toContain('hour=14');
  });

  it('운영 모드에서는 비교 화면을 열지 않는다', () => {
    vi.stubGlobal('fetch', vi.fn());
    render(<MemoryRouter initialEntries={['/demo/compare']}><Routes>
      <Route path="/demo/compare" element={<DemoComparePage meta={{ ...mockMeta, mode: 'live' }}/>}/>
      <Route path="/home" element={<p>홈 화면</p>}/>
    </Routes></MemoryRouter>);
    expect(screen.getByText('홈 화면')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
});
