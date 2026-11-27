// 離線殼：聯網時一律先拿最新檔案（拿到就順便更新快取），只有離線或網路失敗才用快取。
// 這樣改了設定或更新程式，下次打開馬上生效，不會被舊快取卡住。
const VERSION = 'v2';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'db.js', 'config.js', 'manifest.webmanifest',
  'fonts/ChironSungHK-SB.woff2', 'fonts/ChironHeiHK-R.woff2', 'fonts/ChironHeiHK-SB.woff2', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Supabase 請求不經過這裡
  const isFont = u.pathname.includes('/fonts/') || u.pathname.includes('/icons/');
  e.respondWith(caches.open(VERSION).then(async c => {
    if (isFont) {                       // 字型、圖示很少變：快取優先
      const hit = await c.match(e.request);
      if (hit) return hit;
    }
    try {
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch (err) {
      const hit = await c.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  }));
});
