// Figma v3 화면 구성 시험: 공지 알약, 카드 줄·칩 거르기, 미리보기 카드, 자료 없음 카드, 하단 메뉴, 상세 탭, 내 기록 요약, 우리 집.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { ModePill } from './components/basics';
import type { HistoryItem, HomeResponse } from './contracts';
import { ko } from './copy/ko';
import { cardReason, evidenceCards } from './home-model';
import { makeMockHome, mockMeta } from './mock';
import { HomeView } from './pages/HomePage';
import { todayCounts } from './pages/HistoryPage';

function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }
const meta = { ...mockMeta, demo_scenarios_enabled: false };
const renderView = (home: HomeResponse, view: 'home' | 'now' = 'home', path = view === 'now' ? '/home/now' : '/home') =>
  render(<MemoryRouter initialEntries={[path]}><HomeView view={view} home={home} meta={{ ...meta, mode: home.mode }} refresh={async () => {}} onError={() => {}}/></MemoryRouter>);
const withDong = (h: HomeResponse) => { h.household.dong_code = '4111515000'; h.household.region = { dong_code: '4111515000', sido: '경기도', sigungu: '수원시 팔달구', eupmyeondong: '행궁동', label: '수원시 팔달구 행궁동' }; return h; };

describe('공지 알약', () => {
  it('문구는 mode로만 정하고, 시연 상황을 고르면 이름을 넣는다', () => {
    const { rerender } = render(<ModePill mode="demo"/>);
    expect(screen.getByRole('complementary')).toHaveTextContent('시연 데이터 · 실제 날씨가 아니에요');
    rerender(<ModePill mode="demo" scenario="한파 주의"/>);
    expect(screen.getByRole('complementary')).toHaveTextContent('시연 상황: 한파 주의 · 실제 날씨가 아니에요');
    rerender(<ModePill mode="live" scenario="한파 주의"/>);
    expect(screen.getByRole('complementary')).toHaveTextContent('시범 운영 · 폭염 4단계 기준 · 특보 미연결');
  });
  it('홈에 공지 알약은 하나다', () => {
    renderView(withDong(makeMockHome('ventilate_ok')));
    expect(screen.getAllByRole('complementary')).toHaveLength(1);
  });
});

describe('03 홈 카드 줄', () => {
  it('첫 카드는 주 안내(h1)이고 누르면 상세로 간다', () => {
    renderView(withDong(makeMockHome('ventilate_ok')));
    const h1 = screen.getByRole('heading', { level: 1, name: '창문을 열어 환기해 보세요' });
    expect(h1.closest('a')).toHaveAttribute('href', '/home/now');
    expect(screen.getByText('바깥이 집 안보다 3° 시원해요')).toBeInTheDocument();
  });
  it('칩으로 거르면 해당 카드만 남고, 해당 카드가 없는 칩은 숨긴다', () => {
    renderView(withDong(makeMockHome('cold_alert')));
    const chips = screen.getByRole('radiogroup', { name: ko.home.filterLabel });
    expect(within(chips).getAllByRole('radio').map(c => c.textContent)).toEqual(['전체', '환기', '냉난방', '공기']);
    fireEvent.click(within(chips).getByRole('radio', { name: '공기' }));
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByText('미세먼지 보통')).toBeInTheDocument();
    fireEvent.keyDown(within(chips).getByRole('radio', { name: '공기' }), { key: 'Home' });
    expect(within(chips).getByRole('radio', { name: '전체' })).toHaveAttribute('aria-checked', 'true');
  });
  it('미리보기 카드는 demo에서만 보이고 누르면 준비 중이라고만 알린다', () => {
    renderView(withDong(makeMockHome('cold_alert')));
    fireEvent.click(screen.getByRole('button', { name: /가까운 쉼터/ }));
    expect(screen.getByText(ko.home.previewPressed)).toBeInTheDocument();
    const live = withDong(makeMockHome('cold_alert')); live.mode = 'live';
    renderView(live);
    expect(screen.getAllByText(ko.home.previewTitle)).toHaveLength(1); // demo 화면의 것만
  });
  it('미세먼지가 없으면 자료 없음 카드에 원인 문구를 쓴다(숫자를 만들지 않음)', () => {
    const h = withDong(makeMockHome('ventilate_ok'));
    for (const k of ['pm10_grade', 'pm25_grade'] as const) h.outdoor.values[k] = { ...h.outdoor.values[k]!, value: null, quality: 'missing', observed_at: null };
    h.outdoor.errors = [{ provider: 'airkorea', error_type: 'station_not_found', occurred_at: h.generated_at }];
    const air = evidenceCards(h).find(c => c.key === 'air')!;
    expect(air).toMatchObject({ title: '미세먼지 자료 없음', reason: ko.airCause.stationNotFound, missing: true });
  });
  it('오래된 자료는 이유 줄에 글자로 밝힌다', () => {
    const h = withDong(makeMockHome('ventilate_ok'));
    h.outdoor.values.temp_c = { ...h.outdoor.values.temp_c!, quality: 'stale' };
    expect(evidenceCards(h).find(c => c.key === 'weather')!.reason).toMatch(/^오래된 자료 · /);
  });
  it('동네 모름이면 바깥 자료 없음 카드 하나, 지역을 지어내지 않는다', () => {
    const cards = evidenceCards(makeMockHome('ventilate_ok'));
    expect(cards).toEqual([expect.objectContaining({ key: 'region', title: '바깥 자료 없음' })]);
    renderView(makeMockHome('ventilate_ok'));
    expect(screen.getByText('우리 집의 지금')).toBeInTheDocument();
  });
  it('한파 카드 이유는 기존 취지 문구', () => { expect(cardReason(makeMockHome('cold_alert'))).toBe('요금보다 건강이 먼저예요'); });
  it('CHECK_COMFORT에서는 응답 버튼이 없다(홈·상세)', () => {
    renderView(makeMockHome('no_indoor'));
    expect(screen.queryByRole('button', { name: '했어요' })).not.toBeInTheDocument();
    renderView(makeMockHome('no_indoor'), 'now');
    expect(screen.queryByRole('button', { name: /했어요/ })).not.toBeInTheDocument();
  });
  it('하단 메뉴는 현재 탭에 aria-current', () => {
    renderView(withDong(makeMockHome('ventilate_ok')));
    const nav = screen.getByRole('navigation', { name: ko.nav.label });
    expect(within(nav).getByRole('link', { name: '홈' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: '기록' })).not.toHaveAttribute('aria-current');
  });
});

describe('04 안내 상세', () => {
  it('탭은 방향키로 옮기고 ?tab=에 남긴다', () => {
    renderView(withDong(makeMockHome('ventilate_ok')), 'now');
    const guide = screen.getByRole('tab', { name: '안내' });
    expect(guide).toHaveAttribute('aria-selected', 'true');
    guide.focus(); fireEvent.keyDown(guide, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: '판단 근거' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '판단 근거' })).toHaveFocus();
  });
  it('안내 탭: 숫자 줄과 온도 비교, 집 안 온도가 없으면 집 안 점이 없다', () => {
    const { container } = renderView(withDong(makeMockHome('cold_alert')), 'now');
    const stats = screen.getByRole('list', { name: ko.detail.statsLabel });
    expect(within(stats).getByText('바깥 -9°')).toBeInTheDocument();
    expect(within(stats).getByText('집 안 모름')).toBeInTheDocument();
    expect(container.querySelectorAll('.compare__dot--indoor')).toHaveLength(0);
    expect(screen.getByText('집 안 온도 모름')).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: ko.home.comfortQuestion })).toBeInTheDocument();
  });
  it('아래 고정 버튼: 어려워요는 시트를 열고 나중에 할게요는 later로 저장한다', async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ response: 'later', reason: null })); vi.stubGlobal('fetch', fetcher);
    const h = withDong(makeMockHome('ventilate_ok')); h.recommendation.recommendation_id = 'r-9';
    renderView(h, 'now');
    fireEvent.click(screen.getByRole('button', { name: '어려워요' }));
    expect(screen.getByRole('dialog', { name: ko.sheet.title })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    fireEvent.click(screen.getByRole('button', { name: '나중에 할게요' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ response: 'later', idempotency_key: 'r-9:action:later' });
  });
  it('기록 탭은 이 안내에 남긴 응답만 보여 준다', async () => {
    const items: HistoryItem[] = [
      { type: 'action', id: 'a1', occurred_at: '2026-10-26T10:22:00Z', recommendation_id: 'r-1', response: 'done' },
      { type: 'recommendation', id: 'r-1', occurred_at: '2026-10-26T10:20:00Z', recommendation_id: 'r-1', action_code: 'VENTILATE' },
      { type: 'recommendation', id: 'r-0', occurred_at: '2026-10-26T08:20:00Z', recommendation_id: 'r-0', action_code: 'CLOSE_WINDOW' },
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ mode: 'demo', items, next_cursor: null })));
    const h = withDong(makeMockHome('ventilate_ok')); h.recommendation.recommendation_id = 'r-1';
    renderView(h, 'now', '/home/now?tab=history');
    expect(await screen.findByText(ko.actionTitle.VENTILATE, { selector: '.history-row span' })).toBeInTheDocument();
    expect(screen.queryByText(ko.actionTitle.CLOSE_WINDOW)).not.toBeInTheDocument();
    expect(screen.getByText('했어요', { selector: '.badge' })).toBeInTheDocument();
  });
});

describe('07 내 기록', () => {
  it('요약 3칸은 오늘 서버 기록으로 센다', () => {
    const now = new Date('2026-10-26T11:00:00Z');
    expect(todayCounts([
      { type: 'recommendation', id: 'r1', occurred_at: '2026-10-26T10:20:00Z' },
      { type: 'action', id: 'a1', occurred_at: '2026-10-26T10:22:00Z', response: 'done' },
      { type: 'action', id: 'a2', occurred_at: '2026-10-26T09:22:00Z', response: 'difficult' },
      { type: 'recommendation', id: 'r0', occurred_at: '2026-10-24T10:20:00Z' },
    ], now)).toEqual({ recommendations: 1, done: 1, difficult: 1 });
  });
  it('기록이 없으면 짧은 문구와 홈으로 버튼', async () => {
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : response({ mode: 'demo', items: [], next_cursor: null }))));
    render(<MemoryRouter initialEntries={['/history']}><App/></MemoryRouter>);
    expect(await screen.findByText(ko.history.empty)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '홈으로' })).toHaveAttribute('href', '/home');
  });
});

describe('우리 집', () => {
  it('줄을 누르면 그 설정 단계로 가고, demo면 시연 상황 줄이 있다', async () => {
    const home = withDong(makeMockHome('ventilate_ok'));
    vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : path.endsWith('/demo/scenarios') ? response({ current: 'ventilate_ok', items: [{ id: 'ventilate_ok', label: '환기 가능', description: '' }] }) : response(home.household))));
    render(<MemoryRouter initialEntries={['/settings']}><App/></MemoryRouter>);
    expect(await screen.findByRole('link', { name: /난방 방식/ })).toHaveAttribute('href', '/setup?edit=1&step=3');
    expect(await screen.findByRole('button', { name: /시연 상황 바꾸기/ })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: ko.nav.label })).getByRole('link', { name: '우리 집' })).toHaveAttribute('aria-current', 'page');
  });
});
