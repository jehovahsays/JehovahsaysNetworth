// --- Service Worker Content (Subconscious) ---
const CACHE = "localhost-wiki-v1.6.1";

const FILES = [
  "./",
  "./index.html",
  "./css.html",
  "./less.html",
  "./search.html",
  "./dompurify.js",
  "./js/config_vars.js",
  "./js/storage_core.js",
  "./js/core_functions.js",
  "./js/event_listeners.js",
  "./styles.css",
  "./manifest.json",
  "./icon-192.webp",
  "./icon-152.webp",
  "./apple-touch-icon.webp",
  "./apple-touch-icon-180x180.webp",
  "./favicon.ico"
];

// Installation: Cache core perimeter assets safely
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => {
        console.log("🌀 Perimeter cache v1.5.9 initializing...");
        return cache.addAll(FILES);
      })
      .then(() => self.skipWaiting())
  );
});

// Activation: Flush outdated subconscious caches instantly
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.map(key => {
        if (key !== CACHE) {
          console.log(`🧹 Clearing legacy state cache: ${key}`);
          return caches.delete(key);
        }
      })
    )).then(() => self.clients.claim())
  );
});

// --- Hardened Fetch Listener ---
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isCoreShell =
    url.pathname.endsWith("/") ||
    url.pathname.endsWith("index.html") ||
    url.pathname.endsWith("css.html") ||
    url.pathname.endsWith("less.html") ||
    url.pathname.endsWith("search.html") ||
    url.pathname.endsWith("dompurify.js") ||
    url.pathname.includes("/js/");

  if (isCoreShell) {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          if (response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(event.request, { ignoreSearch: true }).then(cached => cached || caches.match("./index.html"))
        )
    );
    return;
  }

  // Cache-first runtime caching for 3D scenes, Three.js modules, icons, and download.zip
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(response => {
        if (response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy));
        }
        return response;
      });
    })
  );
});
