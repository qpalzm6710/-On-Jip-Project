// 온집 서비스 워커 (DECISIONS D-031). 하는 일은 알림 표시와 알림을 눌렀을 때 앱 열기뿐이다.
// 응답을 저장(cache)하지 않는다: 오래된 안내나 다른 가구의 화면이 남지 않게 한다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// 서버가 보낸 주소라도 이 사이트 안의 경로만 연다.
const safePath = url => (typeof url === 'string' && /^\/(?!\/)/.test(url) ? url : '/home');
// 체감 묻기 알림의 답 버튼. 서버가 data.actions에 이 세 값만 담아 보내면 알림에 버튼이 생기고, 누르면 그 답이 기록된다.
const FEELINGS = ['hot', 'ok', 'cold'];
const actionsOf = value => (Array.isArray(value) ? value : []).filter(a => a && FEELINGS.includes(a.action) && typeof a.title === 'string').slice(0, 3).map(a => ({ action: a.action, title: a.title.slice(0, 20) }));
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
    actions: actionsOf(data.actions),
    data: { url: safePath(data.url) },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const base = safePath(event.notification.data && event.notification.data.url);
  // 답 버튼을 눌렀으면 /feedback?from=push&pick=<답>으로, 알림 본문을 눌렀으면 알림이 정한 경로로 연다.
  const url = FEELINGS.includes(event.action) ? '/feedback?from=push&pick=' + event.action : base;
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
