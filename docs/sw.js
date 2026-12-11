// 离线缓存：页面和脚本优先走网络（保证拿到新版），图片素材优先读缓存（省流量、可离线）。
// 设置里的“检查更新”会清空缓存并重新加载。
const CACHE = 'lantern-town-v9';
const CORE = ['./', 'index.html', 'game.js', 'progression.js', 'manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const isAsset = /\.(png|webp|jpg|jpeg|json)$/i.test(new URL(req.url).pathname);
  const save = res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; };
  if (isAsset) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(save)));
  } else {
    e.respondWith(fetch(req).then(save).catch(() => caches.match(req).then(hit => hit || caches.match('./'))));
  }
});
