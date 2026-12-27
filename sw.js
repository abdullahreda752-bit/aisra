/**
 * Ishara service worker.
 *
 * Two rules keep a deploy from serving stale content:
 *   1. The cache name carries the build id stamped at build time, so every deploy gets a
 *      fresh cache and `activate` deletes the previous one.
 *   2. Data files (`/data/*.json`) are network-first: the dictionary catalogue and every
 *      other JSON list must come from the server whenever it answers, and only fall back
 *      to the cache offline. Cache-first there is what pinned the old broken video links
 *      in place after they had been fixed on the server.
 * The shell (JS/CSS/models/images) stays cache-first: those files are content-hashed or
 * large, and a build id change already invalidates them.
 */
const BUILD_ID = "261d05bbce73";
const CACHE_NAME = `ishara-${BUILD_ID}`;
const SHELL = [
  "/",
  "/manifest.webmanifest",
  "/ishara-mark.svg",
  "/ishara-mark-512.png",
  "/models/ishara-arsl30/model.json",
  "/models/ishara-arsl30/group1-shard1of1.bin",
  "/models/ishara-arsl30/classes.json",
  "/models/ishara-arsl30/training_metrics.json",
  "/models/ishara-arabic31/model.json",
  "/models/ishara-arabic31/weights.bin",
  "/models/ishara-arabic31/classes.json",
  "/models/ishara-words27-16f/model.json",
  "/models/ishara-words27-16f/weights.bin",
  "/models/ishara-words27-16f/classes.json",
  "/models/hand_landmarker.task",
];

/** JSON data the site must never serve from a stale cache. */
function isDataRequest(url) {
  return url.pathname.startsWith("/data/") || url.pathname.endsWith(".json");
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // One missing shell file must not block the whole install.
    await Promise.all(SHELL.map((path) => cache.add(path).catch(() => undefined)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("ishara-") && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting" || event.data?.type === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Navigations and data: the network decides, the cache is only the offline fallback.
    if (request.mode === "navigate" || isDataRequest(url)) {
      try {
        const response = await fetch(request, { cache: "no-store" });
        if (response.ok) await cache.put(request.mode === "navigate" ? "/" : request, response.clone());
        return response;
      } catch {
        const fallback = await cache.match(request.mode === "navigate" ? "/" : request);
        if (fallback) return fallback;
        return request.mode === "navigate" ? (await cache.match("/")) ?? Response.error() : Response.error();
      }
    }

    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic") await cache.put(request, response.clone());
      return response;
    } catch {
      return Response.error();
    }
  })());
});
