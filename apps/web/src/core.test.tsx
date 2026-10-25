import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { EnvironmentValue, time } from './display';
import { HomeView, ScenarioPicker } from './Home';
import { Responses } from './Responses';
import { makeMockHome, mockMeta } from './mock';
import type { EnvValueOut } from './contracts';
const value = (patch: Partial<EnvValueOut> = {}): EnvValueOut => ({ key: 'temp_c', value: 21, unit: '℃', source: '시험 출처', observed_at: '2026-10-25T23:00:00Z', fetched_at: '2026-10-25T23:10:00Z', quality: 'valid', mode: 'live', ...patch });
function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }
describe('환경 표시', () => {
  it('missing은 값이 잘못 들어와도 자료 없음으로 표시한다', () => { render(<EnvironmentValue value={value({ quality: 'missing', value: 0 })}/>); expect(screen.getByText('자료 없음')).toBeInTheDocument(); expect(screen.queryByText('0 ℃')).not.toBeInTheDocument(); });
  it('missing 등급을 좋음으로 바꾸지 않는다', () => { render(<EnvironmentValue value={value({ key: 'pm10_grade', value: null, quality: 'missing' })}/>); expect(screen.getByText('자료 없음')).toBeInTheDocument(); expect(screen.queryByText('좋음')).not.toBeInTheDocument(); });
  it('오래된 값과 서버 단위를 유지한다', () => { render(<EnvironmentValue value={value({ quality: 'stale', unit: '서버 단위' })}/>); expect(screen.getByText('21 서버 단위')).toBeInTheDocument(); expect(screen.getByText(/오래된 자료/)).toBeInTheDocument(); });
  it('suspect는 확인 필요를 표시한다', () => { render(<EnvironmentValue value={value({ quality: 'suspect' })}/>); expect(screen.getByText(/확인 필요/)).toBeInTheDocument(); });
  it('PTY 코드 6은 쉬운 말로 표시한다', () => { render(<EnvironmentValue value={value({ key: 'pty', value: 6, unit: '코드' })}/>); expect(screen.getByText('빗방울과 눈날림')).toBeInTheDocument(); });
  it('관측 시각을 한국 시각으로 표시한다', () => { expect(time('2026-10-25T23:00:00Z')).toContain('26'); expect(time('2026-10-25T23:00:00Z')).toContain('08:00'); });
  it('실내 정보가 없으면 온도를 표시하지 않고 공지는 그대로 표시한다', () => { const home = makeMockHome(); home.notices = [{ code: 'DEV_RULES', message: '서버 공지를 그대로 표시합니다.' }]; render(<HomeView home={home} meta={{ ...mockMeta, mode: 'live' }} refresh={async () => {}} onError={() => {}}/>); expect(screen.queryByText(/실내 온도:/)).not.toBeInTheDocument(); expect(screen.getByLabelText('온도계로 읽은 온도 (℃)')).toHaveValue(null); expect(screen.getByText('서버 공지를 그대로 표시합니다.')).toBeInTheDocument(); });
  it('live에서는 활성 플래그가 잘못 켜져도 시나리오를 조회하거나 표시하지 않는다', () => { const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher); render(<ScenarioPicker meta={{ ...mockMeta, mode: 'live' }} refresh={async () => {}} onError={() => {}}/>); expect(screen.queryByText('시연 시나리오')).not.toBeInTheDocument(); expect(fetcher).not.toHaveBeenCalled(); });
  it('live 공지 누락에도 특보 미연결과 개발용 규칙을 표시한다', () => { const home = makeMockHome(); home.mode = 'live'; home.notices = []; render(<HomeView home={home} meta={{ ...mockMeta, mode: 'live' }} refresh={async () => {}} onError={() => {}}/>); expect(screen.getByText('폭염·한파 특보 정보는 아직 연결되지 않았습니다')).toBeInTheDocument(); expect(screen.getByText('개발용 규칙')).toBeInTheDocument(); });
});
describe('응답 저장', () => {
  it('저장 중 중복 클릭을 막고 실패 재시도에는 같은 본문과 키를 사용한다', async () => {
    let reject!: (e: Error) => void;
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise((_, no) => { reject = no; })).mockResolvedValueOnce(response({ response: 'done', reason: null })); vi.stubGlobal('fetch', fetcher);
    render(<Responses id="recommendation-123" initial={{}} onAuth={() => {}}/>);
    fireEvent.click(screen.getByRole('button', { name: '했어요' }));
    expect(screen.getByRole('button', { name: '했어요' })).toBeDisabled(); expect(screen.getByRole('button', { name: '더워요' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '했어요' })); expect(fetcher).toHaveBeenCalledTimes(1);
    reject(new Error('connection lost'));
    fireEvent.click(await screen.findByRole('button', { name: '응답 저장 다시 시도' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /했어요/ })).toHaveAttribute('aria-pressed', 'true'));
    expect(fetcher).toHaveBeenCalledTimes(2);
    const first = fetcher.mock.calls[0][1]; const second = fetcher.mock.calls[1][1];
    expect(first.body).toBe(second.body); expect(JSON.parse(first.body).idempotency_key).toBe('recommendation-123:action:done');
    expect(first.credentials).toBe('same-origin');
  });
  it('서버가 반환한 내 응답과 사유를 복원한다', () => { render(<Responses id="r" initial={{ action: 'difficult', action_reason: 'cost_concern', comfort: 'cold' }} onAuth={() => {}}/>); expect(screen.getByRole('button', { name: /하기 어려워요/ })).toHaveAttribute('aria-pressed', 'true'); expect(screen.getByRole('button', { name: /추워요/ })).toHaveAttribute('aria-pressed', 'true'); expect(screen.getByText('저장한 사유: 요금 부담')).toBeInTheDocument(); });
  it('어려운 사유를 선택하여 저장한다', async () => { const fetcher = vi.fn().mockResolvedValue(response({ response: 'difficult', reason: 'no_device' })); vi.stubGlobal('fetch', fetcher); render(<Responses id="recommendation-1" initial={{}} onAuth={() => {}}/>); fireEvent.click(screen.getByRole('button', { name: '하기 어려워요' })); fireEvent.change(screen.getByLabelText('사유'), { target: { value: 'no_device' } }); fireEvent.click(screen.getByRole('button', { name: '하기 어려워요 저장' })); await screen.findByText('저장한 사유: 기기 없음'); expect(JSON.parse(fetcher.mock.calls[0][1].body).reason).toBe('no_device'); });
  it('체감도 추천 ID 기반 키로 저장한다', async () => { const fetcher = vi.fn().mockResolvedValue(response({ feeling: 'hot' })); vi.stubGlobal('fetch', fetcher); render(<Responses id="recommendation-1" initial={{}} onAuth={() => {}}/>); fireEvent.click(screen.getByRole('button', { name: '더워요' })); await waitFor(() => expect(screen.getByRole('button', { name: /더워요/ })).toHaveAttribute('aria-pressed', 'true')); expect(JSON.parse(fetcher.mock.calls[0][1].body).idempotency_key).toBe('recommendation-1:comfort:hot'); });
});
describe('세션과 설정', () => {
  it('home AUTH_REQUIRED면 시작 화면으로 이동한다', async () => { vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : response({ error: { code: 'AUTH_REQUIRED', message: '세션 만료' } }, 401)))); render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>); expect(await screen.findByText('이용 정보가 만료되었습니다. 다시 시작해 주세요.')).toBeInTheDocument(); });
  it('관리자 AUTH_REQUIRED면 비밀번호 화면을 유지한다', async () => { vi.stubGlobal('fetch', vi.fn((path: string) => Promise.resolve(path.endsWith('/meta') ? response(mockMeta) : response({ error: { code: 'AUTH_REQUIRED', message: '인증 필요' } }, 401)))); render(<MemoryRouter initialEntries={['/admin']}><App/></MemoryRouter>); expect(await screen.findByLabelText('담당자 비밀번호')).toBeInTheDocument(); expect(screen.queryByText('처음 시작하기')).not.toBeInTheDocument(); });
  it('기존 가구를 불러와 모름을 PATCH로 저장한다', async () => { const home = makeMockHome(); const fetcher = vi.fn((path: string, init?: RequestInit) => Promise.resolve(path.endsWith('/meta') ? response({ ...mockMeta, mode: 'live' }) : path.endsWith('/home') ? response(home) : init?.method === 'PATCH' ? response(home.household) : response(home.household))); vi.stubGlobal('fetch', fetcher); render(<MemoryRouter initialEntries={['/setup?edit=1']}><App/></MemoryRouter>); const save = await screen.findByRole('button', { name: '저장하고 안내 보기' }); await waitFor(() => expect(save).toBeEnabled()); fireEvent.click(save); await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true)); const call = fetcher.mock.calls.find(([, init]) => init?.method === 'PATCH')!; expect(JSON.parse(call[1]!.body as string)).toEqual({ dong_code: null, has_cooling: 'unknown', heating_type: 'unknown', housing_type: 'unknown' }); });
});
