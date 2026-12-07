// D-094 여름 하루 체험: 시연 서버의 홈에서 장면을 넘기면 안내가 바뀌고, 잠시 뒤 알림(또는 알림 미리보기)이 온다.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';
import { setSampleApi } from '../api';
import type { DemoNotifyOut, DemoScenario } from '../contracts';
import { enterSample, exitSample, makeMockHome, mockMeta } from '../mock';
import { oj } from './copy';
import { DemoDay, demoDayTiming, type DemoDayState } from './DemoDay';
import { setTheme } from './theme';

const t = oj.demoDay;
function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }
const live = { ...mockMeta, mode: 'live' as const, demo_scenarios_enabled: false };

/** 시연 서버를 흉내 낸다: 장면을 바꾸면 홈의 권고가 바뀌고, /demo/notify 는 시험이 정한 결과를 돌려준다. */
function server(meta = mockMeta, notify: (scenario: DemoScenario) => DemoNotifyOut | Promise<never> = () => ({ kind: 'none' })) {
  let scenario: DemoScenario = 'ventilate_ok';
  let serial = 1;
  const calls: { path: string; method: string; body?: unknown }[] = [];
  const home = () => { const h = makeMockHome(scenario); h.mode = meta.mode; h.recommendation.recommendation_id = `rec-${serial}`; return h; };
  vi.stubGlobal('fetch', vi.fn((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ path, method, body });
    if (path.endsWith('/meta')) return Promise.resolve(response(meta));
    if (path.endsWith('/demo/scenario') && method === 'PUT') { scenario = body.scenario; serial += 1; return Promise.resolve(response({ current: scenario, items: [] })); }
    if (path.endsWith('/demo/notify') && method === 'POST') return Promise.resolve(notify(scenario)).then(r => response(r), () => response({ error: { code: 'X', message: 'x' } }, 500));
    if (path.endsWith('/push/config')) return Promise.resolve(response({ enabled: false, public_key: null, subscription_count: 0, daily_cap: 4, quiet_enabled: true, quiet_start: '22:30', quiet_end: '07:00' }));
    return Promise.resolve(response(home()));
  }));
  const sent = (suffix: string) => calls.filter(c => c.path.endsWith(suffix) && c.method !== 'GET');
  return { sent };
}
const open = () => render(<MemoryRouter initialEntries={['/home']}><App/></MemoryRouter>);
const step = (name: string) => screen.getByRole('button', { name: new RegExp(name) });

describe('여름 하루 체험', () => {
  beforeEach(() => { setTheme('mono'); demoDayTiming.notifyDelayMs = 30; });
  afterEach(() => { setTheme('classic'); demoDayTiming.notifyDelayMs = 3500; setSampleApi(false); });

  it('실제 운영(live) 홈에는 나오지 않는다', async () => {
    server(live);
    open();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText(t.title)).not.toBeInTheDocument();
  });

  it('시연 서버의 홈에는 여섯 장면이 나오고, 지금 장면이 눌린 상태로 보인다', async () => {
    server();
    open();
    const section = (await screen.findByRole('heading', { name: new RegExp(t.title) })).closest('section')!;
    expect(within(section).getByText(t.tag)).toBeInTheDocument(); // '시연 데이터'라고 밝힌다
    const buttons = within(section).getAllByRole('button');
    expect(buttons.map(b => b.textContent)).toEqual(t.steps.map((s, i) => `${i + 1}. ${s.when}${s.what}`));
    expect(buttons.map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false', 'false']);
  });

  it('장면을 누르면 안내가 바뀌고, 잠시 뒤 서버가 알림을 보낸다', async () => {
    const api = server(mockMeta, () => ({ kind: 'recommendation', title: '[시연] 창문을 닫고 햇빛을 가려 주세요', body: '본문', delivered: 1, already_sent: false }));
    open();
    await screen.findByRole('heading', { name: new RegExp(t.title) });
    fireEvent.click(step(t.steps[1].what));
    await waitFor(() => expect(step(t.steps[1].what)).toHaveAttribute('aria-pressed', 'true'));
    expect(api.sent('/demo/scenario')).toEqual([{ path: '/api/v1/demo/scenario', method: 'PUT', body: { scenario: 'block_heat' } }]);
    expect(await screen.findByText(t.sent)).toBeInTheDocument();
    expect(screen.getByText('[시연] 창문을 닫고 햇빛을 가려 주세요')).toBeInTheDocument();
    expect(api.sent('/demo/notify')).toHaveLength(1);
    expect(screen.queryByText(t.previewLabel)).not.toBeInTheDocument(); // 진짜 알림이 갔으면 미리보기는 띄우지 않는다
  });

  it('알림을 받을 수 없는 기기에는 같은 문구를 알림 미리보기로 보여 준다', async () => {
    server(mockMeta, () => ({ kind: 'safety', title: '[시연] 지금 바로 냉방을 켜 주세요', body: '집 안이 30.5℃까지 올랐어요.', delivered: 0, already_sent: false }));
    open();
    await screen.findByRole('heading', { name: new RegExp(t.title) });
    fireEvent.click(step(t.steps[3].what));
    const label = await screen.findByText(t.previewLabel);
    const preview = label.parentElement!;
    expect(within(preview).getByText('[시연] 지금 바로 냉방을 켜 주세요')).toBeInTheDocument();
    expect(within(preview).getByText('집 안이 30.5℃까지 올랐어요.')).toBeInTheDocument();
    expect(within(preview).getByText(t.previewWhy)).toBeInTheDocument();
    expect(screen.queryByText(t.sent)).not.toBeInTheDocument(); // 보내지 않은 알림을 보냈다고 하지 않는다
  });

  it('장면을 연달아 누르면 마지막 장면만 알린다', async () => {
    demoDayTiming.notifyDelayMs = 200;
    const seen: DemoScenario[] = [];
    const api = server(mockMeta, s => { seen.push(s); return { kind: 'recommendation', title: `[시연] ${s}`, body: '', delivered: 1, already_sent: false }; });
    open();
    await screen.findByRole('heading', { name: new RegExp(t.title) });
    fireEvent.click(step(t.steps[1].what));
    await screen.findByText(t.waiting);
    fireEvent.click(step(t.steps[4].what));
    expect(await screen.findByText('[시연] rain_block')).toBeInTheDocument();
    expect(seen).toEqual(['rain_block']);
    expect(api.sent('/demo/notify')).toHaveLength(1);
  });

  it('같은 안내를 이미 보냈으면 그렇게 알려 주고, 알릴 것이 없는 장면도 그대로 말한다', async () => {
    let result: DemoNotifyOut = { kind: 'recommendation', title: '[시연] 창문을 열어 환기해 보세요', body: '', delivered: 0, already_sent: true };
    server(mockMeta, () => result);
    open();
    await screen.findByRole('heading', { name: new RegExp(t.title) });
    fireEvent.click(step(t.steps[0].what));
    expect(await screen.findByText(t.already)).toBeInTheDocument();
    result = { kind: 'none', title: null, body: null, delivered: 0, already_sent: false };
    fireEvent.click(step(t.steps[5].what));
    expect(await screen.findByText(t.none)).toBeInTheDocument();
  });

  it('알림 요청이 실패하면 다시 눌러 달라고 안내한다', async () => {
    server(mockMeta, () => Promise.reject(new Error('down')));
    open();
    await screen.findByRole('heading', { name: new RegExp(t.title) });
    fireEvent.click(step(t.steps[2].what));
    expect(await screen.findByText(t.failed)).toBeInTheDocument();
  });

  it("가입 직후 '서비스 이용 가이드'의 예시 화면에는 나오지 않는다", async () => {
    server();
    setSampleApi(true); enterSample();
    try {
      open();
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByText(t.title)).not.toBeInTheDocument();
    } finally { exitSample(); }
  });
});

describe('알림 미리보기에서 알림 켜기로 가는 길', () => {
  const day: DemoDayState = { enabled: true, busy: null, choose: async () => undefined, notice: { state: 'preview', title: '[시연] 제목', body: '본문' } };
  it('알림을 켤 수 있는 기기에는 켜기 단추를, 홈 화면에 추가해야 하는 아이폰에는 방법 보기 단추를 낸다', () => {
    const onPush = vi.fn();
    const view = render(<DemoDay day={day} current="block_heat" pushStatus="off" onPush={onPush}/>);
    fireEvent.click(screen.getByRole('button', { name: t.turnOn }));
    expect(onPush).toHaveBeenCalledTimes(1);
    view.rerender(<DemoDay day={day} current="block_heat" pushStatus="needsInstall" onPush={onPush}/>);
    expect(screen.getByRole('button', { name: t.howTo })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t.turnOn })).not.toBeInTheDocument();
  });
  it('알림을 켤 수 없는 기기에는 단추를 내지 않는다', () => {
    for (const status of ['unavailable', 'unsupported', 'denied', 'loading'] as const) {
      const view = render(<DemoDay day={day} current="block_heat" pushStatus={status} onPush={() => undefined}/>);
      expect(screen.getByText('[시연] 제목')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: t.turnOn })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: t.howTo })).not.toBeInTheDocument();
      view.unmount();
    }
  });
});
