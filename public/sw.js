// Service worker of the reader: lets the installed app open and read without network.
// - pages: network first, cached copy when offline
// - data/projects.json (all chapters): network first; cached copy when offline or when the network is too slow
// - built files, icons, fonts: cached on first use
const APP_CACHE = "scriptorium-app-v1";
const DATA_CACHE = "scriptorium-data-v1";
const FONT_CACHE = "scriptorium-fonts-v1";
const CACHES = [APP_CACHE, DATA_CACHE, FONT_CACHE];
// Past this delay, a cached copy of the chapters is shown while the download goes on for the next visit
const DATA_TIMEOUT_MS = 6000;

const scopeUrl = new URL(self.registration.scope);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(APP_CACHE).then((cache) => cache.add(scopeUrl.href)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("scriptorium-") && !CACHES.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, cacheName, cacheKey, timeoutMs) {
  const cache = await caches.open(cacheName);
  const network = fetch(request).then((response) => {
    if (response.ok) cache.put(cacheKey, response.clone());
    return response;
  });
  const cached = await cache.match(cacheKey);
  if (!cached) return network;
  if (!timeoutMs) return network.catch(() => cached);
  // The download keeps going in the background and refreshes the cache for next time
  network.catch(() => {});
  return Promise.race([
    network.catch(() => cached),
    new Promise((resolve) => setTimeout(() => resolve(cached), timeoutMs)),
  ]);
}

// Same file version? (GitHub Pages sends ETag and Last-Modified)
function versionOf(response) {
  return response.headers.get("etag") || response.headers.get("last-modified") || response.headers.get("content-length") || "";
}

// Chapters: like networkFirst, but when the cached copy had to be shown and the download then brings a different
// version, the open pages are told so they switch to it at once
async function dataNetworkFirst(request, cacheKey, timeoutMs) {
  const cache = await caches.open(DATA_CACHE);
  const cached = await cache.match(cacheKey);
  let servedCached = false;
  const network = fetch(request).then((response) => {
    if (response.ok) {
      cache
        .put(cacheKey, response.clone())
        .then(async () => {
          if (!servedCached || !cached || versionOf(cached) === versionOf(response)) return;
          const clients = await self.clients.matchAll({ type: "window" });
          clients.forEach((client) => client.postMessage({ type: "data-updated", url: cacheKey }));
        })
        .catch(() => {});
    }
    return response;
  });
  if (!cached) return network;
  network.catch(() => {});
  return new Promise((resolve) => {
    let settled = false;
    const settle = (fromCache, value) => {
      if (settled) return;
      settled = true;
      servedCached = fromCache;
      resolve(value);
    };
    network.then((response) => settle(false, response), () => settle(true, cached));
    setTimeout(() => settle(true, cached), timeoutMs);
  });
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok || response.type === "opaque") cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(cacheFirst(request, FONT_CACHE));
    return;
  }
  if (url.origin !== scopeUrl.origin || !url.pathname.startsWith(scopeUrl.pathname)) return;
  if (url.pathname.includes("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, APP_CACHE, scopeUrl.href));
  } else if (url.pathname.endsWith("/data/projects.json")) {
    event.respondWith(dataNetworkFirst(request, url.origin + url.pathname, DATA_TIMEOUT_MS));
  } else if (url.pathname.endsWith("/manifest.webmanifest") || url.pathname.includes("/data/toc/")) {
    // Install settings: a cached copy would keep an old display mode forever.
    // Official tables of contents: a cached copy would keep an old "complete" or "missing chapters" status
    event.respondWith(networkFirst(request, APP_CACHE, url.origin + url.pathname));
  } else {
    event.respondWith(cacheFirst(request, APP_CACHE));
  }
});
