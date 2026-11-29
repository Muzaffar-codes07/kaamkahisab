// KaamKaHisab service worker: the app opens without a network. Saved records are already in the
// browser; only the app's own files are cached here. Speech recognition still needs the network.
const CACHE = "kkh-app-v1";
// Relative to this script, so the same worker runs at / and under a sub-path (GitHub Pages).
const HOME = new URL("./", self.location).href;
const SHELL = [HOME, "manifest.webmanifest", "favicon.svg", "icons/icon-192.png", "icons/icon-512.png"].map((path) => new URL(path, HOME).href);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("kkh-app-") && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function remember(request, response) {
  if (response.ok && response.type === "basic") {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never touch other sites (e.g. WhatsApp links)

  if (request.mode === "navigate") {
    // Network first, so a new version shows as soon as she is online; the cached page when offline.
    event.respondWith(
      fetch(request).then((response) => remember(request, response))
        .catch(() => caches.match(request).then((hit) => hit || caches.match(HOME))),
    );
    return;
  }
  // Built files have content hashes in their names, so a cached copy is always the right one.
  event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((response) => remember(request, response))));
});
