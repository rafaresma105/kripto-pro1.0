const CACHE_NAME = 'kripto-pro-v7-shell-1';
const SHELL = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }

  // Canlı Binance API isteklerini asla önbelleğe alma
  if (url.hostname.includes("binance.com")) return;

  // Network-first: güncel HTML/JS her zaman önceliklidir, çevrimdışıysa önbellekten döner
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((m) => m || caches.match("./index.html")))
  );
});

// Not: Bu statik bir PWA Service Worker'ıdır.
// Gerçek arka plan (uygulama kapalıyken) push bildirimi için ayrı bir backend sunucusu,
// VAPID anahtarları ve Web Push aboneliği gerekir. Bu dosyada sahte push simülasyonu yapılmaz.
