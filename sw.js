const CACHE = "yukk-pos-20261214-yukk-logo-rounded-v40-logo-radius-25-v41-khmer-font-v43-local-logout-v44-khmer-unicode-v45-pwa-auth-isolation-v46-akbalthom-primary-v47-khmer-complete-fallback-v48-khmer-shaping-auth-diagnostics-v49-full-audit-v50";
const SHELL = ["./", "./index.html", "./styles.css", "./app.js", "./styles.css?v=20261214-yukk-logo-rounded-v40-logo-radius-25-v41-khmer-font-v43-local-logout-v44-khmer-unicode-v45-pwa-auth-isolation-v46-akbalthom-primary-v47-khmer-complete-fallback-v48-khmer-shaping-auth-diagnostics-v49-full-audit-v50", "./app.js?v=20261214-yukk-logo-rounded-v40-logo-radius-25-v41-khmer-font-v43-local-logout-v44-khmer-unicode-v45-pwa-auth-isolation-v46-akbalthom-primary-v47-khmer-complete-fallback-v48-khmer-shaping-auth-diagnostics-v49-full-audit-v50", "./cloud-config.js", "./cloud-client.js", "./manifest.webmanifest", "./assets/yukk-pos-icon.svg", "./assets/yukk-pos-icon-180.png", "./assets/yukk-pos-glass-192.jpg", "./fonts/AKbalthom-KhmerNew.woff2"];
self.addEventListener("install", event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok) { const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(request, copy)); }
    return response;
  }).catch(() => caches.match(request).then(cached => cached || caches.match("./index.html"))));
});
