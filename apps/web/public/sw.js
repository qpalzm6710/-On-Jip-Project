// 시온 서비스 워커 (DECISIONS D-031). 하는 일은 알림 표시와 알림을 눌렀을 때 앱 열기뿐이다.
// 응답을 저장(cache)하지 않는다: 오래된 안내나 다른 가구의 화면이 남지 않게 한다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// 서버가 보낸 주소라도 이 사이트 안의 경로만 연다.
const safePath = url => (typeof url === 'string' && /^\/(?!\/)/.test(url) ? url : '/home');
const text = value => (typeof value === 'string' ? value : '');

const FEELINGS = ['hot', 'ok', 'cold'];
// D-062: 서버는 버튼을 두 개(더워요·좋아요)만 보낸다. 크롬이 두 개까지만 보여 주기 때문이다(Notification.maxActions).
// 기기가 더 적게 지원하면 그만큼만 싣는다. 버튼을 지원하지 않는 기기(아이폰)에서는 알림을 눌러 앱에서 답한다.
const MAX_ACTIONS = Math.min(2, (self.Notification && self.Notification.maxActions) || 2);
const feelingActions = list => (Array.isArray(list) ? list : [])
  .filter(a => a && FEELINGS.includes(a.action) && typeof a.title === 'string')
  .slice(0, MAX_ACTIONS)
  .map(a => ({ action: a.action, title: a.title }));

// D-062: 알림을 눌러 앱을 연 것도 '반응'으로 남긴다(반응이 없으면 알림을 줄이는 판단에 쓴다).
// 실패해도 앱 열기를 막지 않는다. 어떤 알림이었는지는 보내지 않는다.
const markOpened = () => fetch('/api/v1/push/opened', { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);

// 알림의 답 버튼을 누르면 앱을 열지 않고 그 권고에 체감을 한 번 기록한다. 같은 키로 보내므로 다시 눌러도 한 번만 집계된다.
// 저장하지 못하면(세션 만료 등) 앱을 열어 직접 답하게 한다.
async function saveFeeling(feeling, recommendationId) {
  const response = await fetch('/api/v1/comfort-feedback', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ feeling, recommendation_id: recommendationId, idempotency_key: `${recommendationId}:comfort:${feeling}` }),
  });
  return response.ok;
}

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  event.waitUntil(self.registration.showNotification(text(data.title) || '시온', {
    body: text(data.body),
    // 같은 tag의 알림은 새 알림이 덮어쓴다. '지금 할 일'은 하나뿐이므로 옛 안내를 남기지 않는다.
    tag: text(data.tag) || 'onjip',
    renotify: true,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    lang: 'ko',
    // D-056: 체감 답 버튼. 정해진 세 값만 받는다. 지원하지 않는 기기에서는 버튼 없이 보인다.
    actions: feelingActions(data.actions),
    data: { url: safePath(data.url), recommendationId: text(data.recommendation_id) },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = safePath(event.notification.data && event.notification.data.url);
  const recommendationId = event.notification.data && event.notification.data.recommendationId;
  event.waitUntil((async () => {
    if (FEELINGS.includes(event.action) && recommendationId) {
      const saved = await saveFeeling(event.action, recommendationId).catch(() => false);
      if (saved) return;
    }
    markOpened();
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (!('focus' in client)) continue;
      await client.focus();
      if ('navigate' in client) await client.navigate(url).catch(() => undefined);
      return;
    }
    await self.clients.openWindow(url);
  })());
});
