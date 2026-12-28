/* IRAN DRIVE offline-first service worker.
 * Cache the app shell, successful page navigations and same-origin static assets.
 * API responses are never cached: multiplayer still requires a reachable server.
 */
const CACHE_NAME = "iran-drive-offline-v3";
const APP_SHELL = ["/offline.html", "/icons/icon-192.png", "/icons/icon-512.png"];
const APP_ORIGIN = self.location.origin;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith("iran-drive-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

async function storeSuccessful(request, response) {
  if (!response || !response.ok || response.type === "opaque") return response;
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  } catch {
    // Quota or storage errors must not break the live response.
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== APP_ORIGIN) return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/_next/webpack-hmr")) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      let cache = null;
      try { cache = await caches.open(CACHE_NAME); } catch { /* cache is optional */ }
      try {
        const response = await fetch(request);
        if (response.ok) {
          await storeSuccessful(request, response);
          if (url.pathname === "/") {
            await storeSuccessful(new Request(`${APP_ORIGIN}/`), response.clone());
          }
        }
        return response;
      } catch {
        if (cache) {
          try {
            return (await cache.match(request))
              || (await cache.match(`${APP_ORIGIN}/`))
              || (await cache.match("/offline.html"));
          } catch { /* fall through to a network error */ }
        }
        return Response.error();
      }
    })());
    return;
  }

  const isNextStatic = url.pathname.startsWith("/_next/static/");
  const isInstallAsset = url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest";
  const isBrowserAsset = ["script", "style", "font", "image"].includes(request.destination);
  if (isNextStatic || isInstallAsset || isBrowserAsset) {
    event.respondWith((async () => {
      try {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) return cached;
      } catch { /* Cache Storage may be unavailable; try the network. */ }
      try {
        return await storeSuccessful(request, await fetch(request));
      } catch {
        return Response.error();
      }
    })());
  }
});
