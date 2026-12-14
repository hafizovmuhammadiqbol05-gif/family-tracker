// Offline support: the app's files are cached so it opens without internet.
// Your data is NOT stored here — it stays in the browser's localStorage.
// Bump CACHE_VERSION when the file list below changes.
const CACHE_VERSION = "v5";
const APP_CACHE = `family-tracker-app-${CACHE_VERSION}`;
const FONT_CACHE = "family-tracker-fonts";

const APP_FILES = [
  "./",
  "index.html",
  "app.js",
  "cloud.js",
  "translations.js",
  "styles.css",
  "manifest.webmanifest",
  "vendor/tailwindcss.js",
  "vendor/lucide.min.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png"
];

const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
// Always fetched fresh: the login file and the GitHub data API
const NETWORK_ONLY = ["auth-vault.json", "auth-vault.js"];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then(cache => cache.addAll(APP_FILES.map(f => new Request(f, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(k => k.startsWith("family-tracker-app-") && k !== APP_CACHE)
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Google Fonts: cache on first online visit, then serve from cache
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(FONT_CACHE).then(cache =>
        cache.match(req).then(hit => hit || fetch(req).then(res => {
          if (res.ok || res.type === "opaque") cache.put(req, res.clone());
          return res;
        }))
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (NETWORK_ONLY.some(f => url.pathname.endsWith("/" + f))) return;

  // App files: answer instantly from cache, refresh the cache in the background
  // so updates show up on the next launch.
  event.respondWith(
    caches.open(APP_CACHE).then(cache => {
      const lookup = req.mode === "navigate" ? "index.html" : req;
      return cache.match(lookup, { ignoreSearch: true }).then(hit => {
        const network = fetch(req).then(res => {
          if (res.ok) cache.put(lookup, res.clone());
          return res;
        }).catch(() => hit);
        if (hit) {
          event.waitUntil(network);
          return hit;
        }
        return network;
      });
    })
  );
});
