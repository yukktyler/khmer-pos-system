const CACHE = "yukk-pos-v5.8.5-glass-ios28-v1";
const SHELL = ["./", "./index.html", "./styles.css", "./app.js", "./cloud-config.js", "./cloud-client.js", "./manifest.webmanifest", "./assets/yukk-pos-glass-192.jpg", "./assets/yukk-pos-glass-192.jpg", "./fonts/Mondulkiri-R.ttf", "./fonts/Mondulkiri-B.ttf", "./assets/yukk-pos-glass-192.jpg", "./assets/yukk-pos-glass-192.jpg", "./assets/yukk-pos-glass-192.jpg"];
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
