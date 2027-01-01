const CACHE_NAME = 'kripto-pro-v10.1-shell-1';
const SHELL = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png"];
const BYPASS_API_HOSTS = ["api.binance.com", "data-api.binance.vision"];

function isBinanceApiUrl(url) {
  const host = String(url.hostname || "").toLowerCase();
  return BYPASS_API_HOSTS.some((h) => host === h || host.endsWith("." + h)) ||
    host.includes("binance.com") ||
    host.includes("binance.vision");
}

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

  // Binance REST/alternatif API isteklerini asla önbelleğe alma ve HTML fallback döndürme
  if (isBinanceApiUrl(url)) {
    event.respondWith(
      fetch(req, { cache: "no-store" }).catch(() => new Response(
        JSON.stringify({ error: "API_OFFLINE", message: "Canlı Binance API bağlantısı başarısız." }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      ))
    );
    return;
  }

  // Network-first: yalnızca aynı origin shell dosyaları önbelleğe alınır
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((m) => {
        if (m) return m;
        if (req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html")) {
          return caches.match("./index.html");
        }
        return new Response(
          JSON.stringify({ error: "OFFLINE", message: "Kaynak çevrimdışı modda bulunamadı." }),
          { status: 503, headers: { "Content-Type": "application/json" } }
        );
      }))
  );
});

// Not: Bu statik bir PWA Service Worker'ıdır.
// Gerçek arka plan (uygulama kapalıyken) push bildirimi için ayrı bir backend sunucusu,
// VAPID anahtarları ve Web Push aboneliği gerekir. Bu dosyada sahte push simülasyonu yapılmaz.
