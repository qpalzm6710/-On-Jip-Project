// [D-031] 알림 켜기·끄기 화면. 브라우저의 푸시 기능은 가짜 기기로 바꿔 끼운다.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PushSheet, usePush } from './components/PushSheet';
import type { PushConfigOut } from './contracts';
import { hhmm, ko } from './copy/ko';
import { PushDenied, type PushDevice, type PushSubscriptionBody, type PushSupport } from './push';

const t = ko.push;
const KEY = 'B'.padEnd(87, 'k');
const SUBSCRIPTION: PushSubscriptionBody = { endpoint: 'https://fcm.googleapis.com/fcm/send/device-token', keys: { p256dh: 'p', auth: 'a' } };
const config = (patch: Partial<PushConfigOut> = {}): PushConfigOut => ({ enabled: true, public_key: KEY, subscription_count: 0, daily_cap: 2, quiet_start: '22:30', quiet_end: '07:00', ...patch });
function response(data: unknown, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => data } as Response; }

function fakeDevice(patch: Partial<PushDevice> = {}) {
  let subscribed: PushSubscriptionBody | null = null;
  const device = {
    support: vi.fn((): PushSupport => 'ok'),
    permission: vi.fn((): NotificationPermission => (subscribed ? 'granted' : 'default')),
    current: vi.fn(async () => subscribed),
    subscribe: vi.fn(async () => (subscribed = SUBSCRIPTION)),
    unsubscribe: vi.fn(async () => { const endpoint = subscribed?.endpoint ?? null; subscribed = null; return endpoint; }),
    ...patch,
  } satisfies PushDevice;
  return { device, preset: () => { subscribed = SUBSCRIPTION; } };
}

function server(cfg = config(), delivered = 1) {
  const fetcher = vi.fn((...[path]: [path: string, init?: RequestInit]) => Promise.resolve(
    path.endsWith('/push/config') ? response(cfg)
      : path.endsWith('/push/test') ? response({ delivered })
        : response({ subscribed: path.endsWith('/subscriptions'), subscription_count: 1 }, path.endsWith('/subscriptions') ? 201 : 200)));
  vi.stubGlobal('fetch', fetcher);
  const posts = (suffix: string) => fetcher.mock.calls.filter(([path, init]) => path.endsWith(suffix) && init?.method === 'POST').map(([, init]) => init?.body ? JSON.parse(String(init.body)) : undefined);
  return { fetcher, posts };
}

function Harness({ device }: { device: PushDevice }) {
  const push = usePush(device);
  return <><p data-testid="summary">{t.summary[push.status]}</p><PushSheet push={push} device={device} onClose={() => {}}/></>;
}
const summary = () => screen.getByTestId('summary').textContent;
const dialog = () => within(screen.getByRole('dialog', { name: t.sheetTitle }));

describe('알림 켜기', () => {
  it('시각 표기', () => { expect(hhmm('22:30')).toBe('오후 10:30'); expect(hhmm('07:00')).toBe('오전 7시'); expect(hhmm('00:00')).toBe('오전 12시'); expect(hhmm('12:05')).toBe('오후 12:05'); });

  it('안내문의 횟수와 밤 시간은 서버 설정값에서 온다', async () => {
    server(config({ daily_cap: 3, quiet_start: '21:00', quiet_end: '08:30' }));
    render(<Harness device={fakeDevice().device}/>);
    expect(await dialog().findByText(/하루에 많아야 3번이에요. 오후 9시부터 다음 날 오전 8:30까지는 보내지 않아요/)).toBeInTheDocument();
    // 특보를 받은 것처럼 보이지 않게 한다 (AGENTS.md 7)
    expect(dialog().getByText(t.notAlert)).toBeInTheDocument();
    expect(dialog().getByText(t.safety)).toBeInTheDocument();
  });

  it('꺼진 기기에서 켜면 권한을 받고 구독을 서버에 보낸다', async () => {
    const { posts } = server();
    const { device } = fakeDevice();
    render(<Harness device={device}/>);
    await waitFor(() => expect(summary()).toBe(t.summary.off));
    expect(posts('/push/subscriptions')).toEqual([]); // 켜기 전에는 아무것도 보내지 않는다
    fireEvent.click(dialog().getByRole('button', { name: t.enable }));
    await waitFor(() => expect(summary()).toBe(t.summary.on));
    expect(device.subscribe).toHaveBeenCalledWith(KEY);
    expect(posts('/push/subscriptions')[0]).toEqual(SUBSCRIPTION);
    expect(dialog().getByText(t.statusLine.on)).toBeInTheDocument();
    expect(dialog().getByRole('status')).toHaveTextContent(t.enabled);
    expect(screen.queryByText(/device-token/)).not.toBeInTheDocument(); // 구독 주소는 화면에 나오지 않는다
  });

  it('권한을 거절하면 서버에 보내지 않고 방법을 알려 준다', async () => {
    const { posts } = server();
    const { device } = fakeDevice({ subscribe: vi.fn(async () => { throw new PushDenied(); }) });
    render(<Harness device={device}/>);
    fireEvent.click(await dialog().findByRole('button', { name: t.enable }));
    expect(await dialog().findByRole('alert')).toHaveTextContent(t.hint.denied);
    expect(posts('/push/subscriptions')).toEqual([]);
  });

  it('이미 켠 기기는 구독을 서버에 다시 알리고, 끄면 서버에서도 지운다', async () => {
    const { posts } = server();
    const { device, preset } = fakeDevice(); preset();
    render(<Harness device={device}/>);
    await waitFor(() => expect(summary()).toBe(t.summary.on));
    expect(posts('/push/subscriptions')).toEqual([SUBSCRIPTION]);
    fireEvent.click(dialog().getByRole('button', { name: t.disable }));
    await waitFor(() => expect(summary()).toBe(t.summary.off));
    expect(posts('/push/unsubscribe')).toEqual([{ endpoint: SUBSCRIPTION.endpoint }]);
    expect(dialog().getByRole('button', { name: t.enable })).toBeInTheDocument();
  });

  it('시험 알림: 도착한 기기가 없으면 실패로 알린다', async () => {
    const { posts } = server(config(), 0);
    const { device, preset } = fakeDevice(); preset();
    render(<Harness device={device}/>);
    fireEvent.click(await dialog().findByRole('button', { name: t.test }));
    expect(await dialog().findByRole('alert')).toHaveTextContent(t.failed);
    expect(posts('/push/test')).toHaveLength(1);
  });

  it('시험 알림을 보내면 보냈다고 알린다', async () => {
    server();
    const { device, preset } = fakeDevice(); preset();
    render(<Harness device={device}/>);
    fireEvent.click(await dialog().findByRole('button', { name: t.test }));
    expect(await dialog().findByText(t.testSent)).toBeInTheDocument();
  });

  it.each([
    ['서버에 알림 설정이 없으면 준비 중', config({ enabled: false, public_key: null }), {}, 'unavailable'],
    ['아이폰 Safari 탭에서는 홈 화면에 추가하라고 안내', config(), { support: (): PushSupport => 'needs-install' }, 'needsInstall'],
    ['지원하지 않는 브라우저', config(), { support: (): PushSupport => 'unsupported' }, 'unsupported'],
    ['브라우저에서 막아 둔 경우', config(), { permission: (): NotificationPermission => 'denied' }, 'denied'],
  ] as const)('%s: 켜기 버튼이 없고 이유를 보여 준다', async (_name, cfg, patch, status) => {
    const { posts } = server(cfg);
    const { device } = fakeDevice(patch);
    render(<Harness device={device}/>);
    await waitFor(() => expect(summary()).toBe(t.summary[status]));
    expect(dialog().getByText(t.statusLine[status])).toBeInTheDocument();
    expect(dialog().getByText(t.hint[status])).toBeInTheDocument();
    expect(dialog().queryByRole('button', { name: t.enable })).not.toBeInTheDocument();
    expect(device.subscribe).not.toHaveBeenCalled();
    expect(posts('/push/subscriptions')).toEqual([]);
  });

  it('설정을 불러오지 못해도 화면이 깨지지 않는다', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(response({ error: { code: 'PROVIDER_UNAVAILABLE', message: 'x' } }, 500))));
    render(<Harness device={fakeDevice().device}/>);
    await waitFor(() => expect(summary()).toBe(t.summary.unavailable));
  });
});
