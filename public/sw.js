/* Effixia POS — service worker: offline cache + push notification */
const VERSION = 'effixia-v1.6.0';
const SHELL = [
  '/', '/assets/core.css', '/assets/core.js', '/assets/pricing.js', '/assets/icons.js', '/favicon.svg', '/display/', '/antre/', '/kiosk/', '/r/', '/m/',
  '/pos/', '/pos/pos.js', '/pos/pos.css', '/order/', '/order/order.js', '/order/order.css',
  '/kitchen/', '/queue/', '/admin/', '/admin/admin.js', '/waiter/', '/waiter/waiter.js', '/owner/', '/owner/owner.js',
];
// GET API yang aman disimpan untuk mode offline (dibaca saat jaringan putus)
const API_CACHE = [/^\/api\/catalog$/, /^\/api\/public\/menu/, /^\/api\/settings\/public$/, /^\/api\/setup\/status$/, /^\/api\/auth\/me$/,
  /^\/api\/orders\?scope=open$/, /^\/api\/shifts\/current$/, /^\/api\/public\/orders\//, /^\/api\/info$/, /^\/api\/qr/];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req, store) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (store && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await cache.match(new URL(req.url).pathname.replace(/[^/]*$/, ''));
      if (shell) return shell;
    }
    throw err;
  }
}
async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) {
    if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) e.respondWith(cacheFirst(req));
    return;
  }
  if (url.pathname === '/api/events' || url.pathname === '/ca.crt') return;
  if (url.pathname.startsWith('/api/')) {
    const key = url.pathname + url.search;
    e.respondWith(networkFirst(req, API_CACHE.some((re) => re.test(key))));
    return;
  }
  if (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/uploads/')) { e.respondWith(cacheFirst(req)); return; }
  e.respondWith(networkFirst(req, true));
});

// ---------- push
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Effixia', body: e.data && e.data.text() }; }
  const app = (d.url || '/').split('/')[1] || 'pos';
  e.waitUntil(self.registration.showNotification(d.title || 'Effixia POS', {
    body: d.body || '', tag: d.tag, renotify: !!d.tag, icon: `/icons/${['pos', 'order', 'kitchen', 'waiter', 'owner', 'admin'].includes(app) ? app : 'pos'}-192.png`,
    badge: '/icons/pos-192.png', vibrate: [200, 100, 200], data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || '/', location.origin);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const same = list.find((c) => new URL(c.url).pathname === target.pathname);
    if (same) { same.focus(); if (target.search && 'navigate' in same) same.navigate(target.href); return; }
    return self.clients.openWindow(target.href);
  }));
});
self.addEventListener('message', (e) => { if (e.data === 'skip-waiting') self.skipWaiting(); });
