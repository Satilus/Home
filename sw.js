/* «Тю і Шо глянемо» — офлайн: сторінки беремо з мережі, а без неї — з кешу; картинки кешуємо. */
const V = 'tyuisho-v120';
const SHELL = ['./', 'index.html', 'kino.html', 'phrases.js', 'shared.js', 'glass.css', 'motion.js', 'home.js', 'kino.js', 'news.html', 'news.js', 'fonts.css', 'manifest.webmanifest', 'icons/icon-192.png', 'svitlo.html', 'svitlo-core.js', 'svitlo-home.js', 'svitlo-theme.js', 'svitlo-themes.css', 'svitlo.js', 'svitlo.webmanifest', 'icons/svitlo-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tyuisho-') && k !== V && k !== V + '-img').map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    if (u.pathname.endsWith('version.json')) return;   // завжди напряму з мережі
    /* cache: 'no-cache' — перевіряти на сервері (ETag), а не брати з HTTP-кешу браузера */
    e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => { if (res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); } return res; })
      .catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || (r.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
  } else if (r.destination === 'image') {
    /* спершу мережа, кеш — лише без інтернету (щоб не застрягали зламані картинки) */
    e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(V + '-img').then(c => c.put(r, cp)); } return res; }).catch(() => caches.match(r)));
  }
});

/* push-сповіщення. Пуші «Тю і де світло?» несуть ack (v117): після показу кажемо серверу, що телефон справді показав сповіщення
   (тіло — простий текст, без preflight; одна повторна спроба) */
const ACK = 'https://home.gfatalll.workers.dev/push/ack';
const sendAck = (a, ok) => { const go = () => fetch(ACK, { method: 'POST', body: JSON.stringify({ d: a.d, m: a.m, ok }), keepalive: true }); return go().catch(() => new Promise(r => setTimeout(r, 3000)).then(go)).catch(() => {}); };
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'Тю і Шо глянемо', body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Нова серія', { body: d.body || '', icon: d.icon || 'icons/icon-192.png', badge: d.icon || 'icons/icon-192.png', tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || './' } })
    .then(() => true, () => false).then(ok => d.ack && sendAck(d.ack, ok)));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => c.url.startsWith(self.registration.scope));
    if (w) return w.navigate(url).then(c => (c || w).focus());
    return clients.openWindow(url);
  }));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
