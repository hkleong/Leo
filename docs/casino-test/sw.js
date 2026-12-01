// Offline support for the 俱乐部 home-screen app.
// Bump VERSION whenever index.html changes so installed copies pick up the update.
const VERSION = "gbc-0.27.22-restored";
const CORE = ["./", "index.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png",
  "cabinet-test.css?v=all-table-racks", "art/baccarat-discard-rack.webp", "art/promo-new-models.webp", "art/cabinets/NotoSerifSC-cabinet.otf", "art/fonts/cinzel-digits.woff2", "art/baccarat-shoe.webp",
  ...["a", "d", "dragon", "tiger"].flatMap(art => ["body", "blink", "deal-0", "deal-1", "deal-2", "collect-0", "collect-1", "collect-2"].map(part => "art/dealers-v3/" + art + "-" + part + ".webp")),
  ...["m8", "m12"].flatMap(art => ["motion-deal-0", "motion-deal-1", "motion-deal-2", "motion-body", "motion-collect-0", "motion-collect-1", "motion-collect-2",
    ...Array.from({ length: 7 }, (_, i) => "motion-idle-" + i)].map(part => "art/dealers-v3/" + art + "-" + part + ".webp?v=aligned-shifts-1"))];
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
  // music streams straight from the network (it is large and uses range requests)
  if (url.pathname.includes("/music/")) return;
  // the clock check must reach the website itself
  if (url.searchParams.has("clock")) return;
  // Pages: network first so updates arrive, cached copy when offline
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((r) => { const cp = r.clone(); caches.open(VERSION).then((c) => c.put("index.html", cp)); return r; })
      .catch(() => caches.match("index.html")));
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
