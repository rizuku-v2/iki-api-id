const CACHE_NAME = "iki-api-studio-202612180643";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./sekolah.html",
  "./wilayah.html",
  "./kampus.html",
  "./peta.html",
  "./analitik.html",
  "./kualitas.html",
  "./unduh.html",
  "./sumber.html",
  "./offline.html",
  "./assets/site.css",
  "./assets/site.js",
  "./assets/fonts/iki-aksara.woff2",
  "./manifest.webmanifest",
  "./openapi.json",
  "./favicon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./sdk/iki-api.mjs",
  "./widgets/iki-api-widgets.mjs"
];

// Shard data berat TIDAK di-cache (ratusan MB): selalu network agar storage tidak penuh.
const NEVER_CACHE = [
  "/v1/schools/",
  "/v1/search/regency/",
  "/v1/search/tokens/",
  "/v1/geo-index/tiles/",
  "/v1/postal/",
  "/v1/geojson/",
  "/v1/wilayah/villages/regency/"
];

function isNeverCached(pathname) {
  return NEVER_CACHE.some((prefix) => pathname.includes(prefix));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Toleran per-aset: 1 file 404 tidak boleh menggagalkan seluruh install.
      await Promise.all(
        CORE_ASSETS.map((asset) => cache.add(asset).catch(() => {}))
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (isNeverCached(url.pathname)) return;

  // Navigasi luring: network dulu, gagal = cache halaman, terakhir offline.html.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(event.request).then((hit) => hit || caches.match("./offline.html"))
        )
    );
    return;
  }

  // Network-first for metadata/catalog, stale-while-revalidate for static shards & geojson
  const isFreshMeta = url.pathname.endsWith("/catalog.json") || url.pathname.endsWith("/quality-report.json");
  if (isFreshMeta) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
