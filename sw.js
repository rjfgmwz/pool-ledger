// 離線殼：介面檔案先用快取，背景再更新；資料請求（Supabase）一律走網路。
const VERSION = 'v1';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'db.js', 'config.js', 'manifest.webmanifest',
  'fonts/ChironSungHK-SB.woff2', 'fonts/ChironHeiHK-R.woff2', 'fonts/ChironHeiHK-SB.woff2', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
