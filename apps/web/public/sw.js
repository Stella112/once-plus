// ONCE service worker: caches the app shell + static chunks (cache-first) and carrier public keys (network-first).
const SHELL = "once-shell-v1";
const KEYS = "once-carrier-keys-v1";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon.svg"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/v1/carriers/")) {
    e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(KEYS).then((k) => k.put(e.request, c)); } return r; })
      .catch(() => caches.match(e.request).then((m) => m || new Response('{"error":"offline, carrier keys not cached"}', { status: 503 }))));
    return;
  }
  if (url.pathname.startsWith("/api/")) return; // live data is never served from cache
  if (url.pathname.startsWith("/_next/static/") || ["/manifest.webmanifest", "/icon.svg"].includes(url.pathname)) {
    e.respondWith(caches.match(e.request).then((m) => m || fetch(e.request).then((r) => { const c = r.clone(); caches.open(SHELL).then((s) => s.put(e.request, c)); return r; })));
    return;
  }
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(SHELL).then((s) => s.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request).then((m) => m || caches.match("/"))));
  }
});
