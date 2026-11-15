// 온집 서비스 워커 (DECISIONS D-031). 하는 일은 알림 표시와 알림을 눌렀을 때 앱 열기뿐이다.
// 응답을 저장(cache)하지 않는다: 오래된 안내나 다른 가구의 화면이 남지 않게 한다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// 서버가 보낸 주소라도 이 사이트 안의 경로만 연다.
const safePath = url => (typeof url === 'string' && /^\/(?!\/)/.test(url) ? url : '/home');
const text = value => (typeof value === 'string' ? value : '');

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
    data: { url: safePath(data.url) },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = safePath(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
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
