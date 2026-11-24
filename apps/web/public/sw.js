// 온집 서비스 워커 (DECISIONS D-031). 하는 일은 알림 표시와 알림을 눌렀을 때 앱 열기뿐이다.
// 응답을 저장(cache)하지 않는다: 오래된 안내나 다른 가구의 화면이 남지 않게 한다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// 서버가 보낸 주소라도 이 사이트 안의 경로만 연다.
const safePath = url => (typeof url === 'string' && /^\/(?!\/)/.test(url) ? url : '/home');
const text = value => (typeof value === 'string' ? value : '');

const FEELINGS = ['hot', 'ok', 'cold'];
const feelingActions = list => (Array.isArray(list) ? list : [])
  .filter(a => a && FEELINGS.includes(a.action) && typeof a.title === 'string')
  .slice(0, 3)
  .map(a => ({ action: a.action, title: a.title }));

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
  event.waitUntil(self.registration.showNotification(text(data.title) || '온집', {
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
