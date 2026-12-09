// Offline support for the 俱乐部 home-screen app.
// Bump VERSION whenever index.html changes so installed copies pick up the update.
const VERSION = "icv-c15b54486a";
const CORE = ["./", "index.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png",
  "cabinet-test.css?v=ba539299-table-racks", "art/baccarat-discard-rack.webp", "art/promo-new-models.webp", "art/cabinets/NotoSerifSC-cabinet.otf", "art/fonts/cinzel-digits.woff2", "art/baccarat-shoe.webp",
  ...["a", "d", "dragon", "tiger"].flatMap(art => ["body", "blink", "deal-0", "deal-1", "deal-2", "collect-0", "collect-1", "collect-2"].map(part => "art/dealers-v3/" + art + "-" + part + ".webp")),
  ...["m8", "m12"].flatMap(art => ["motion-deal-0", "motion-deal-1", "motion-deal-2", "motion-body", "motion-collect-0", "motion-collect-1", "motion-collect-2",
    ...Array.from({ length: 7 }, (_, i) => "motion-idle-" + i)].map(part => "art/dealers-v3/" + art + "-" + part + ".webp?v=full-frame-1"))];
// The online dealer and slot artwork are fetched and cached when first opened.

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // music and video stream straight from the network (large, and they use range requests)
  if (url.pathname.includes("/music/") || url.pathname.endsWith(".mp4")) return;   // v1.6.3: so are the big-win videos
  // the clock check must reach the website itself
  if (url.searchParams.has("clock")) return;
  // Pages: network first so updates arrive, cached copy when offline
  // v1.4.9: wait at most 2.5 s for the network, then open the saved copy (the download still finishes and is saved for next time);
  // each page is saved under its own name, so opening admin.html no longer replaces the saved index.html
  if (req.mode === "navigate") {
    const key = /\/admin\.html$/.test(url.pathname) ? "admin.html" : /\/en\.html$/.test(url.pathname) ? "en.html" : "index.html";
    const net = fetch(req).then((r) => { if (r && r.ok) { const cp = r.clone(); caches.open(VERSION).then((c) => c.put(key, cp)); } return r; });
    e.waitUntil(net.catch(() => {}));
    e.respondWith(caches.match(key).then((hit) => {
      if (!hit) return net;
      return Promise.race([net.catch(() => hit), new Promise((ok) => setTimeout(() => ok(hit), 2500))]);
    }));
    return;
  }
  // Fonts and our own files: cache first, refresh in the background
  if (url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.open(VERSION).then((c) => c.match(req).then((hit) => {
      const net = fetch(req).then((r) => { if (r && (r.ok || r.type === "opaque")) c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    })));
  }
});
