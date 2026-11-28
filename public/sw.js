// lowkey service worker. It exists so the app can be installed. It caches
// ONLY hashed build files and icons. Pages, API responses, messages, photos
// and voice notes are never cached or stored offline: they always go to the
// network, and the server sends Cache-Control: no-store on every page.
const CACHE = "lowkey-static-v1";
const STATIC = /^\/(_next\/static\/|icon[-\w]*\.(png|svg)$|apple-touch-icon\.png$)/;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || !STATIC.test(url.pathname)) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(event.request);
      if (hit) return hit;
      const res = await fetch(event.request);
      if (res.ok) cache.put(event.request, res.clone());
      return res;
    }),
  );
});
