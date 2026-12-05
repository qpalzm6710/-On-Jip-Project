import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DongPicker } from './DongPicker';
import { ko } from '../copy/ko';

const region = (code: string, dong: string) => ({ dong_code: code, sido: '경기도', sigungu: '성남시 분당구', eupmyeondong: dong, label: `성남시 분당구 ${dong}` });
function mockSearch(table: Record<string, unknown[]>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const q = decodeURIComponent(new URL(url, 'http://x').searchParams.get('q') ?? '');
    return { ok: true, status: 200, json: async () => ({ items: table[q] ?? [] }) } as Response;
  }));
}

describe('DongPicker', () => {
  it("행정동 이름에 숫자가 붙어 '수내동'으로 못 찾으면 끝의 '동'을 빼고 다시 찾는다", async () => {
    mockSearch({ 수내: [region('4113510100', '수내1동'), region('4113510200', '수내2동')] });
    render(<DongPicker value={null} onChange={() => {}} onError={() => {}}/>);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '수내동' } });
    expect(await screen.findByRole('radio', { name: /수내1동/ }, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(ko.setup.dong.broadened('수내'));
    vi.unstubAllGlobals();
  });
  it('끝을 빼도 없으면 찾은 동네가 없다고 알린다', async () => {
    mockSearch({});
    render(<DongPicker value={null} onChange={() => {}} onError={() => {}}/>);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '없는동' } });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(ko.setup.dong.noResult), { timeout: 2000 });
    vi.unstubAllGlobals();
  });
});
