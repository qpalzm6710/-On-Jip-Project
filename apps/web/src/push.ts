// [D-031] 이 기기의 Web Push. 브라우저 API를 한곳에 모아 화면과 시험에서 바꿔 끼울 수 있게 한다.
// 구독 주소(endpoint)는 그 자체가 전송 권한이므로 화면·로그에 내보내지 않는다.
export type PushSupport = 'ok' | 'unsupported' | 'needs-install';
export type PushSubscriptionBody = { endpoint: string; keys: { p256dh: string; auth: string } };
export class PushDenied extends Error {}

export type PushDevice = {
  /** needs-install: 아이폰·아이패드에서 홈 화면에 추가하기 전(그 전에는 알림 기능 자체가 없다) */
  support(): PushSupport;
  permission(): NotificationPermission;
  /** 이 기기에 이미 있는 구독. 없으면 null */
  current(): Promise<PushSubscriptionBody | null>;
  /** 권한을 묻고 구독한다. 거절하면 PushDenied */
  subscribe(publicKey: string): Promise<PushSubscriptionBody>;
  /** 이 기기의 구독을 없애고 그 주소를 돌려준다(서버에서도 지우기 위해) */
  unsubscribe(): Promise<string | null>;
};

const SW_URL = '/sw.js';

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function body(subscription: PushSubscription): PushSubscriptionBody {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error('알림 구독 정보를 읽지 못했어요.');
  return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
}

const isAppleTouch = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const registration = () => navigator.serviceWorker.getRegistration(SW_URL);

export const browserPush: PushDevice = {
  support() {
    if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ok';
    return isAppleTouch() && !isStandalone() ? 'needs-install' : 'unsupported';
  },
  permission: () => ('Notification' in window ? Notification.permission : 'denied'),
  async current() {
    const subscription = await (await registration())?.pushManager.getSubscription();
    return subscription ? body(subscription) : null;
  },
  async subscribe(publicKey) {
    // 권한 요청은 누른 직후에 가장 먼저 한다(사파리는 다른 비동기 작업 뒤의 요청을 받아 주지 않는다).
    if (await Notification.requestPermission() !== 'granted') throw new PushDenied();
    const reg = await navigator.serviceWorker.register(SW_URL);
    await navigator.serviceWorker.ready;
    const options = { userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) };
    try { return body(await reg.pushManager.subscribe(options)); }
    catch (error) {
      // 서버 키가 바뀐 뒤라면 예전 키로 만든 구독이 남아 있어 실패한다. 지우고 다시 만든다.
      const old = await reg.pushManager.getSubscription();
      if (!old) throw error;
      await old.unsubscribe();
      return body(await reg.pushManager.subscribe(options));
    }
  },
  async unsubscribe() {
    const subscription = await (await registration())?.pushManager.getSubscription();
    if (!subscription) return null;
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    return endpoint;
  },
};
