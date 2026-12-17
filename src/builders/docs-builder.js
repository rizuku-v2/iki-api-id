import path from "node:path";
import { atomicWriteFile, ensureDir, readJsonSafe, writeJsonAtomic } from "../core/fs-utils.js";

function buildOpenApiSpec(catalog, baseUrl) {
  return {
    openapi: "3.1.0",
    info: {
      title: "IkiApi Validated Open API",
      version: "1.2.0",
      description:
        "Platform open data GitHub-Native (Rp 0) untuk data satuan pendidikan Indonesia (Kemendikdasmen 2026), wilayah administratif (Dapodik/Kemendagri/BPS), kode pos, 552 poligon GeoJSON, pencarian radius GPS, analitik pendidikan, embeddable Web Components, multi-language SDK (JS/TS/Python/PHP), dan dump SQLite FTS5/SQL.",
      contact: {
        name: "RizukiDesz",
        url: "https://www.rizuku.my.id/",
      },
      license: {
        name: "MIT",
        url: "https://github.com/rizuku-v2/iki-api-id/blob/main/LICENSE.md",
      },
    },
    servers: [
      { url: baseUrl, description: "GitHub Pages Static API" },
      {
        url: "https://cdn.jsdelivr.net/gh/rizuku-v2/iki-api-id@gh-pages",
        description: "jsDelivr Global CDN Mirror",
      },
      { url: "http://127.0.0.1:8787", description: "Self-Hosted Local/VPS REST API (npm run serve)" },
    ],
    paths: {
      "/v1/catalog.json": { get: { summary: "Manifest gabungan seluruh modul & status validasi", responses: { "200": { description: "JSON catalog" } } } },
      "/v1/quality-report.json": { get: { summary: "Laporan validasi & skor kelengkapan data nasional", responses: { "200": { description: "JSON quality report" } } } },
      "/v1/analytics/national.json": { get: { summary: "Agregasi analitik pendidikan nasional (akreditasi, rasio guru-siswa, infrastruktur)", responses: { "200": { description: "National analytics" } } } },
      "/v1/analytics/rankings.json": { get: { summary: "Peringkat provinsi & kab/kota berdasarkan jumlah sekolah & akreditasi A", responses: { "200": { description: "Rankings JSON" } } } },
      "/v1/analytics/province/{province_code}.json": {
        get: {
          summary: "Analitik lengkap per provinsi & breakdown kab/kota",
          parameters: [{ name: "province_code", in: "path", required: true, schema: { type: "string", example: "020000" } }],
          responses: { "200": { description: "Province analytics" } },
        },
      },
      "/v1/diff-latest.json": { get: { summary: "Perubahan data terbaru sejak snapshot sebelumnya", responses: { "200": { description: "JSON diff" } } } },
      "/v1/changelog.json": { get: { summary: "Riwayat 20 snapshot terakhir", responses: { "200": { description: "JSON changelog" } } } },
      "/v1/summary.json": { get: { summary: "Statistik ringkas sekolah per jenjang & status", responses: { "200": { description: "JSON summary" } } } },
      "/v1/search/manifest.json": { get: { summary: "Manifest shard pencarian zero-backend", responses: { "200": { description: "Search manifest" } } } },
      "/v1/search/wilayah.json": { get: { summary: "Indeks autocomplete wilayah nasional", responses: { "200": { description: "Wilayah search index" } } } },
      "/v1/search/regency/{regency_code}.json": {
        get: {
          summary: "Shard pencarian sekolah per kab/kota",
          parameters: [{ name: "regency_code", in: "path", required: true, schema: { type: "string", example: "026600" } }],
          responses: { "200": { description: "Compact searchable school list" } },
        },
      },
      "/v1/geo-index/manifest.json": { get: { summary: "Manifest tile spasial 0.25 derajat untuk radius GPS", responses: { "200": { description: "Geo spatial manifest" } } } },
      "/v1/geo-index/tiles/{tile_key}.json": {
        get: {
          summary: "Tile koordinat sekolah untuk query radius Haversine tanpa backend",
          parameters: [{ name: "tile_key", in: "path", required: true, schema: { type: "string", example: "-26_427" } }],
          responses: { "200": { description: "Tile JSON" } },
        },
      },
      "/v1/postal/index.json": { get: { summary: "Indeks seluruh kode pos terpetakan", responses: { "200": { description: "Postal index" } } } },
      "/v1/wilayah/villages/index.json": { get: { summary: "Indeks desa per provinsi (total 72rb+ terpetakan)", responses: { "200": { description: "Village index" } } } },
      "/v1/wilayah/villages/regency/{regency_kemendagri_code}.json": {
        get: {
          summary: "Daftar kecamatan dan desa per kabupaten (kode Kemendagri 4 digit)",
          parameters: [{ name: "regency_kemendagri_code", in: "path", required: true, schema: { type: "string", example: "3276" } }],
          responses: { "200": { description: "Villages by regency" } },
        },
      },
      "/v1/postal/{prefix3}.json": {
        get: {
          summary: "Lookup kode pos 5 digit & daftar sekolah di dalamnya",
          parameters: [{ name: "prefix3", in: "path", required: true, schema: { type: "string", example: "164" } }],
          responses: { "200": { description: "Key-value map kode pos" } },
        },
      },
      "/v1/wilayah/national/provinces.json": { get: { summary: "Daftar 38 provinsi nasional", responses: { "200": { description: "Array provinsi" } } } },
      "/v1/wilayah/by-dagri/regencies/{province_kemendagri_code}.json": {
        get: {
          summary: "Daftar kab/kota berdasarkan kode Kemendagri 2 digit",
          parameters: [{ name: "province_kemendagri_code", in: "path", required: true, schema: { type: "string", example: "32" } }],
          responses: { "200": { description: "Array kabupaten/kota" } },
        },
      },
      "/v1/wilayah/crosswalk.json": { get: { summary: "Kamus konversi silang kode Dapodik <-> Kemendagri <-> BPS", responses: { "200": { description: "Crosswalk object" } } } },
      "/v1/schools/district/{province_code}/{district_code}.json": {
        get: {
          summary: "Daftar sekolah lengkap dalam satu kecamatan",
          parameters: [
            { name: "province_code", in: "path", required: true, schema: { type: "string", example: "020000" } },
            { name: "district_code", in: "path", required: true, schema: { type: "string", example: "026600-kec-pancoran-mas" } },
          ],
          responses: { "200": { description: "Objek kecamatan beserta array sekolah" } },
        },
      },
      "/v1/schools/npsn/{prefix2}/{prefix5}.json": {
        get: {
          summary: "Lookup detail sekolah berdasarkan NPSN (sharded 2/5 karakter)",
          parameters: [
            { name: "prefix2", in: "path", required: true, schema: { type: "string", example: "20" } },
            { name: "prefix5", in: "path", required: true, schema: { type: "string", example: "20223" } },
          ],
          responses: { "200": { description: "Key-value map NPSN -> objek sekolah" } },
        },
      },
      "/v1/geojson/provinces.geojson": { get: { summary: "FeatureCollection GeoJSON 38 provinsi Indonesia", responses: { "200": { description: "GeoJSON FeatureCollection" } } } },
      "/v1/geojson/provinsi/{province_kemendagri_code}.geojson": {
        get: {
          summary: "Poligon GeoJSON 1 provinsi berdasarkan kode Kemendagri",
          parameters: [{ name: "province_kemendagri_code", in: "path", required: true, schema: { type: "string", example: "32" } }],
          responses: { "200": { description: "GeoJSON Feature" } },
        },
      },
      "/v1/universities/all.json": { get: { summary: "Daftar perguruan tinggi nasional (PDDikti)", responses: { "200": { description: "Array kampus" } } } },
      "/v1/universities/by-code.json": { get: { summary: "Lookup kampus per kode PT", responses: { "200": { description: "Key-value map kode kampus" } } } },
      "/v1/universities": { get: { summary: "REST: cari kampus (q, province, limit) via Self-Host/Edge", responses: { "200": { description: "Search result" } } } },
      "/v1/geojson/kabupaten/{province_kemendagri_code}.geojson": {
        get: {
          summary: "Poligon GeoJSON seluruh kab/kota dalam 1 provinsi",
          parameters: [{ name: "province_kemendagri_code", in: "path", required: true, schema: { type: "string", example: "32" } }],
          responses: { "200": { description: "GeoJSON FeatureCollection kab/kota" } },
        },
      },
      "/sdk/iki-api.mjs": { get: { summary: "Official Zero-Dependency ESM SDK (JS/TS)", responses: { "200": { description: "ES Module" } } } },
      "/sdk/iki_api.py": { get: { summary: "Official Zero-Dependency Python 3 SDK (importable)", responses: { "200": { description: "Python Module" } } } },
      "/sdk/iki-api.py": { get: { summary: "Python 3 SDK, alias legacy (nama file berstrip)", responses: { "200": { description: "Python Module" } } } },
      "/sdk/IkiApiClient.php": { get: { summary: "Official Zero-Dependency PHP 8+ SDK", responses: { "200": { description: "PHP Class" } } } },
      "/widgets/iki-api-widgets.mjs": { get: { summary: "Drop-in Web Components (<iki-api-region-picker>, <iki-api-school-picker>)", responses: { "200": { description: "Web Components ES Module" } } } },
      "/v1/schools": { get: { summary: "REST: cari sekolah (q, province_code, regency_code, stage, status, page, limit) via Self-Host/Edge", responses: { "200": { description: "Search result" } } } },
      "/v1/schools/nearby": { get: { summary: "REST: sekolah terdekat radius GPS (lat, lng, radius) via Self-Host/Edge", responses: { "200": { description: "Nearby result" } } } },
      "/v1/wilayah/districts": { get: { summary: "REST: daftar kecamatan per kab/kota (?regency_code=) via Self-Host/Edge", responses: { "200": { description: "Array kecamatan" } } } },
      "/v1/postal": { get: { summary: "REST: cari kode pos (?q=, limit=) via Self-Host/Edge", responses: { "200": { description: "Postal search" } } } },
      "/v1/quality": { get: { summary: "REST: laporan quality-report via Self-Host/Edge", responses: { "200": { description: "Quality report" } } } },
      "/v1/changelog": { get: { summary: "REST: changelog snapshot via Self-Host/Edge", responses: { "200": { description: "Changelog" } } } },
    },
    "x-generated-at": catalog?.generated_at || new Date().toISOString(),
  };
}

// "iki" dalam aksara Jawa: ꦲ (HA) + ꦶ (wulu/i) + ꦏ (KA) + ꦶ (wulu/i) = ꦲꦶꦏꦶ.
// Iki = "ini" (Bhs. Jawa) + API = antarmuka tarik data.
const AKSARA_IKI = "ꦲꦶꦏꦶ";
const ICON_FONT_STACK = "'Javanese Text','Noto Sans Javanese','Noto Serif Javanese',sans-serif";

function buildIconSvg(kind) {
  // Maskable wajib full-bleed (tanpa transparan); glyph di zona aman tengah 66%.
  const fullBleed = kind === "maskable";
  const fontSize = kind === "favicon" ? 30 : fullBleed ? 150 : 200;
  const size = kind === "favicon" ? 64 : 512;
  const vb = kind === "favicon" ? "0 0 64 64" : "0 0 512 512";
  const radius = kind === "favicon" ? 14 : fullBleed ? 0 : 112;
  const stripeH = kind === "favicon" ? 8 : fullBleed ? 0 : 64;
  const stripe = stripeH > 0
    ? `<rect x="0" y="${size - stripeH}" width="${size}" height="${stripeH}" fill="#FFFFFF" opacity="0.92"/>`
    : `<rect x="0" y="${size * 0.78}" width="${size}" height="${size * 0.08}" fill="#FFFFFF" opacity="0.92"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="IkiApi: iki berarti ini, API penarik data Indonesia">` +
    `<rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" fill="#B91C1C"/>` +
    stripe +
    `<text x="50%" y="${kind === "favicon" ? "58%" : "52%"}" text-anchor="middle" dominant-baseline="middle" font-family="${ICON_FONT_STACK}" font-size="${fontSize}" font-weight="700" fill="#FFFFFF">${AKSARA_IKI}</text>` +
    `</svg>`;
}

function buildWebManifest() {
  return {
    name: "IkiApi: Pangkalan Data Indonesia (Sekolah, Wilayah, Desa, Peta, Analitik)",
    short_name: "IkiApi",
    description: "Pangkalan data terbuka Indonesia: 558rb sekolah, 38 provinsi, 72rb desa, kode pos, 552 GeoJSON, analitik. File JSON statis, offline-ready.",
    id: "./",
    start_url: "./",
    scope: "./",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#B91C1C",
    lang: "id",
    icons: [
      { src: "./favicon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "./icon-192.svg", sizes: "192x192", type: "image/svg+xml" },
      { src: "./icon-512.svg", sizes: "512x512", type: "image/svg+xml" },
      { src: "./icon-maskable.svg", sizes: "512x512", type: "image/svg+xml", purpose: "maskable" },
      { src: "./apple-touch-icon.svg", sizes: "180x180", type: "image/svg+xml" },
    ],
  };
}

function buildServiceWorker(versionStamp) {
  return `const CACHE_NAME = "iki-api-studio-${versionStamp}";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./openapi.json",
  "./favicon.svg",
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
`;
}

function buildDocsHtml({ repoSlug = "rizuku-v2/iki-api-id", pagesBaseUrl = "https://rizuku-v2.github.io/iki-api-id" } = {}) {
  const releaseBase = `https://github.com/${repoSlug}/releases/latest/download`;
  const template = String.raw`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#B91C1C" />
  <meta name="description" content="IkiApi: pangkalan data terbuka Indonesia. 558rb sekolah, 38 provinsi, 72rb desa, kode pos, 552 GeoJSON, analitik. File JSON statis, tanpa API key." />
  <link rel="canonical" href="__PAGES_BASE_URL__/" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="IkiApi" />
  <meta property="og:title" content="IkiApi: Pangkalan Data Terbuka Indonesia" />
  <meta property="og:description" content="Iki (Jawa: ini) + API: 558rb sekolah, 72rb desa, 38 provinsi, 552 GeoJSON, analitik. JSON statis gratis, tanpa API key." />
  <meta property="og:url" content="__PAGES_BASE_URL__/" />
  <meta property="og:image" content="__PAGES_BASE_URL__/icon-512.svg" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="IkiApi: Pangkalan Data Terbuka Indonesia" />
  <meta name="twitter:description" content="558rb sekolah, 72rb desa, 552 GeoJSON, analitik. JSON statis, tanpa API key." />
  <meta name="twitter:image" content="__PAGES_BASE_URL__/icon-512.svg" />
  <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
  <link rel="apple-touch-icon" href="./apple-touch-icon.svg" />
  <link rel="manifest" href="./manifest.webmanifest" />
  <title>IkiApi: Pangkalan Data Indonesia (Sekolah, Wilayah, Desa, Peta, Analitik)</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H" crossorigin="anonymous" />
  <style>
    :root {
      --bg: #FFFFFF;
      --surface: #FFFFFF;
      --surface-2: #F7F5F0;
      --border: #E2DED2;
      --text: #211A14;
      --muted: #6B6560;
      --mint: #15803D;
      --sky: #1D4ED8;
      --amber: #B45309;
      --coral: #B91C1C;
      --coral-dark: #991B1B;
      --radius: 10px;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--sans);
      background: var(--bg);
      color: var(--text);
      line-height: 1.55;
      min-height: 100vh;
      overflow-x: clip;
    }
    section[id], nav[id], div[id] {
      scroll-margin-top: 86px;
    }
    .flag-stripe {
      height: 8px;
      background: linear-gradient(to bottom, var(--coral) 0 5px, #FFFFFF 5px 6px, var(--coral-dark) 6px 8px);
      border-bottom: 1px solid var(--border);
    }
    a { color: var(--sky); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .wrap { max-width: 1180px; margin: 0 auto; padding: 26px 18px 64px; }
    header {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
      gap: 16px; padding-bottom: 20px; border-bottom: 1px solid var(--border);
    }
    .brand { display: flex; align-items: center; gap: 11px; }
    .aksara-logo {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 40px; height: 40px; padding: 0 8px; border-radius: 10px;
      background: var(--coral); color: #FFFFFF;
      font-family: 'Javanese Text','Noto Sans Javanese','Noto Serif Javanese',sans-serif;
      font-size: 1.15rem; font-weight: 700; line-height: 1;
      border-bottom: 3px solid #FFFFFF;
      outline: 1px solid var(--coral-dark);
    }
    .brand strong { font-size: 1rem; letter-spacing: -0.01em; }
    .brand small { display: block; font-size: 0.72rem; color: var(--muted); font-weight: 400; }
    h1 { margin: 0; font-size: 1.48rem; letter-spacing: -0.02em; }
    .subtitle { margin: 4px 0 0; color: var(--muted); font-size: 0.9rem; }
    .badges { display: flex; flex-wrap: wrap; gap: 8px; }
    .badge {
      padding: 5px 11px; border-radius: 999px; font-size: 0.78rem;
      background: var(--surface-2); border: 1px solid var(--border); color: var(--mint); font-weight: 600;
    }
    .badge.sky { color: var(--sky); }
    .badge.amber { color: var(--amber); }
    .topbar {
      position: sticky; top: 0; z-index: 50;
      display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px;
      padding: 12px 2px; margin: 0 -2px 18px;
      background: var(--bg);
      background: color-mix(in srgb, var(--bg) 92%, transparent);
      backdrop-filter: blur(10px);
      border-bottom: 2px solid var(--coral);
    }
    .topbar nav { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-left: auto; }
    .topbar nav a { font-size: 0.86rem; font-weight: 600; color: var(--muted); padding: 8px 4px; }
    .topbar nav a:hover { color: var(--mint); }
    a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible {
      outline: 2px solid var(--sky); outline-offset: 2px;
    }
    .hero {
      display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 22px;
      align-items: center; padding: 26px 0 8px;
    }
    .eyebrow {
      display: inline-block; font-size: 0.74rem; font-weight: 700;
      letter-spacing: 0.12em; text-transform: uppercase;
      color: var(--mint); margin: 0 0 10px;
    }
    .hero h2 { font-size: clamp(1.7rem, 4.5vw, 2.6rem); line-height: 1.12; margin: 0 0 12px; color: var(--text); letter-spacing: -0.02em; }
    .hero p.lead { font-size: 1rem; color: var(--muted); margin: 0 0 18px; max-width: 56ch; }
    .cta-row { display: flex; flex-wrap: wrap; gap: 10px; }
    .btn {
      display: inline-block; padding: 11px 18px; border-radius: 10px;
      font-weight: 700; font-size: 0.92rem; min-height: 44px;
      border: 1px solid var(--border); cursor: pointer;
    }
    .btn.primary { background: var(--coral); border-color: var(--coral); color: #FFFFFF; }
    .btn.primary:hover { background: #991B1B; text-decoration: none; }
    .btn.ghost { background: var(--surface); color: var(--text); border-color: var(--border); }
    .trust { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 16px; padding: 0; list-style: none; }
    .trust li { font-size: 0.82rem; color: var(--muted); }
    .trust li strong { color: var(--text); }
    .modules { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-top: 14px; }
    .mod-card {
      text-align: left; background: var(--surface-2); border: 1px solid var(--border);
      border-radius: 10px; padding: 14px; cursor: pointer; color: var(--text);
      display: grid; gap: 6px; min-height: 44px; font-family: inherit;
    }
    .mod-card:hover { border-color: var(--mint); }
    .mod-card:first-child { grid-column: span 2; border-top: 4px solid var(--coral); }
    .mod-card.soon { cursor: default; opacity: 0.85; }
    .mod-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .mod-title { font-weight: 700; font-size: 0.95rem; }
    .mod-stat { font-family: var(--mono); font-size: 0.78rem; color: var(--mint); }
    .mod-desc { font-size: 0.82rem; color: var(--muted); margin: 0; }
    .mod-go { font-size: 0.8rem; font-weight: 700; color: var(--sky); }
    .hero-card ul { margin: 0; padding-left: 18px; color: var(--muted); font-size: 0.88rem; display: grid; gap: 8px; }
    .hero-card code { font-family: var(--mono); font-size: 0.78rem; color: var(--mint); }
    @media (max-width: 760px) {
      .hero { grid-template-columns: 1fr; }
      .mod-card:first-child { grid-column: span 1; }
      .tab-btn { min-height: 44px; }
    }

    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 13px; margin: 22px 0; }
    .stats .card { border-top: 4px solid var(--coral); }
    .stats .card:nth-child(2) { border-top-color: var(--sky); }
    .stats .card:nth-child(3) { border-top-color: var(--mint); }
    .stats .card:nth-child(n+4) { border-top-color: var(--border); }
    .card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: var(--radius); padding: 16px 18px;
    }
    .stat-label { font-size: 0.74rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .stat-val { font-size: 1.45rem; font-weight: 700; margin-top: 4px; color: var(--coral); }
    .stat-val.sky { color: var(--sky); }
    .stat-val.amber { color: var(--amber); }

    .tabs { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 14px; }
    .tab-btn {
      padding: 9px 14px; border-radius: 10px; border: 1px solid var(--border);
      background: var(--surface); color: var(--muted); cursor: pointer; font-weight: 600; font-size: 0.86rem;
    }
    .tab-btn.active { background: var(--coral); border-color: var(--coral-dark); color: #FFFFFF; }
    .panel { display: none; }
    .panel.active { display: block; }

    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
    .grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 10px; }
    h2 { margin: 0 0 12px; font-size: 1.05rem; color: var(--coral-dark); }
    label { display: block; font-size: 0.8rem; color: var(--muted); margin-bottom: 5px; }
    input, select, button {
      font-family: inherit; font-size: 0.9rem; border-radius: 9px;
      border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
      padding: 8px 11px;
    }
    input, select { width: 100%; }
    button.action {
      cursor: pointer; background: var(--coral); border-color: var(--coral-dark); color: #FFFFFF; font-weight: 700;
    }
    button.action:hover { background: var(--coral-dark); }
    button.secondary {
      cursor: pointer; background: var(--surface); border-color: var(--border); color: var(--text); font-weight: 600;
    }
    button.secondary:hover { border-color: var(--coral); color: var(--coral-dark); }
    button.amber {
      cursor: pointer; background: #FFF7ED; border-color: var(--amber); color: #9A3412; font-weight: 700;
    }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .field { margin-bottom: 10px; }

    .result-list { display: grid; gap: 10px; margin-top: 14px; }
    .school-card {
      background: var(--surface-2); border: 1px solid var(--border);
      border-radius: 10px; padding: 12px 14px;
    }
    .school-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
    .school-name { font-weight: 700; color: var(--text); font-size: 0.96rem; }
    .pill {
      font-size: 0.74rem; padding: 2px 8px; border-radius: 999px;
      background: #102536; border: 1px solid var(--border); color: var(--sky); font-family: var(--mono);
    }
    .pill.mint { color: #FFFFFF; background: #0F766E; }
    .pill.amber { color: #FFFFFF; background: #92400E; }
    .school-meta { font-size: 0.82rem; color: var(--muted); margin-top: 5px; }

    pre {
      margin: 10px 0 0; padding: 13px; border-radius: 10px;
      background: #070c14; border: 1px solid var(--border);
      color: #cfe8dc; font-family: var(--mono); font-size: 0.79rem;
      overflow: auto; max-height: 370px; white-space: pre-wrap; word-break: break-word;
    }
    #map {
      height: 440px; width: 100%; border-radius: 10px;
      border: 1px solid var(--border); background: #E9EEF2;
    }
    .bar-row { margin-bottom: 9px; }
    .bar-head { display: flex; justify-content: space-between; font-size: 0.82rem; margin-bottom: 3px; }
    .bar-track { height: 7px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
    .bar-fill { height: 100%; background: linear-gradient(90deg, var(--mint), var(--sky)); }
    .bar-fill.amber { background: linear-gradient(90deg, var(--amber), var(--coral)); }

    .dl-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px; }
    .dl-btn {
      display: block; padding: 11px 14px; border-radius: 10px;
      background: var(--surface-2); border: 1px solid var(--border);
      color: var(--amber); font-family: var(--mono); font-size: 0.8rem;
    }
    .dl-btn:hover { border-color: var(--amber); text-decoration: none; }
    .src-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(245px, 1fr)); gap: 12px; margin-top: 12px; }
    .src-card {
      background: var(--surface-2); border: 1px solid var(--border);
      border-radius: 10px; padding: 13px 14px; display: grid; gap: 7px; align-content: start;
    }
    .src-card.primary { border-top: 4px solid var(--coral); }
    .src-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
    .src-name { font-weight: 700; font-size: 0.92rem; }
    .src-flags { display: flex; gap: 6px; flex-wrap: wrap; }
    .src-desc { font-size: 0.82rem; color: var(--muted); margin: 0; }
    .src-links { display: flex; gap: 12px; flex-wrap: wrap; font-size: 0.82rem; font-weight: 600; }
    .flag {
      font-size: 0.7rem; font-weight: 700; padding: 2px 8px; border-radius: 999px;
      background: #E8F5E9; color: #1B5E20; border: 1px solid #A5D6A7;
    }
    .flag.star { background: #FFF8E1; color: #7A5C00; border-color: #FFE082; font-family: var(--mono); }
    .flag.key { background: #F3E5F5; color: #6A1B9A; border-color: #CE93D8; }
    .flag.nocors { background: var(--surface-2); color: var(--muted); border-color: var(--border); }
    .ext-controls { display: grid; grid-template-columns: 1fr; gap: 10px; margin-bottom: 10px; }
    .ext-row { display: flex; gap: 8px; flex-wrap: wrap; }
    .ext-row > * { flex: 1 1 140px; min-width: 0; }
    .ext-row > button { flex: 0 0 auto; }
    .ext-list { margin: 10px 0 0; padding: 0; list-style: none; display: grid; gap: 8px; }
    .ext-list li {
      font-size: 0.82rem; background: var(--surface-2); border: 1px solid var(--border);
      border-radius: 8px; padding: 8px 10px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap;
    }
    .ext-list code { font-family: var(--mono); font-size: 0.76rem; color: var(--coral-dark); word-break: break-all; }
    .ext-list .lnk { margin-left: auto; font-weight: 700; white-space: nowrap; }
    #map { isolation: isolate; z-index: 0; }
    #panel-map .row > select { max-width: 100%; }
    @media (max-width: 760px) {
      section[id], nav[id], div[id] {
        scroll-margin-top: 130px;
      }
      #map { height: 330px; }
      .topbar nav { margin-left: 0; }
      .ext-row > button { flex: 1 1 100%; }
      #panel-map .row > button { flex: 1 1 100%; }
    }
    @media (max-width: 430px) {
      .wrap { padding: 18px 12px 48px; }
      .stats { grid-template-columns: 1fr 1fr; }
      .stat-val { font-size: 1.15rem; }
      .src-grid { grid-template-columns: 1fr; }
      .modules { grid-template-columns: 1fr; }
    }
    footer {
      margin-top: 34px; padding-top: 16px; border-top: 1px solid var(--border);
      color: var(--muted); font-size: 0.82rem; display: flex; flex-wrap: wrap;
      justify-content: space-between; gap: 10px;
    }
  </style>
</head>
<body>
  <div class="flag-stripe" aria-hidden="true"></div>
  <div class="wrap">
    <noscript><p style="padding:12px;border:1px solid #B91C1C;border-radius:10px">IkiApi Studio butuh JavaScript untuk pencarian dan peta. Data mentah tetap bisa diunduh: <a href="./v1/catalog.json">v1/catalog.json</a>.</p></noscript>
    <div class="topbar">
      <div class="brand">
        <span class="aksara-logo" title="ꦲꦶꦏꦶ dibaca iki: ini (Bhs. Jawa)">ꦲꦶꦏꦶ</span>
        <strong>IkiApi <small>Pangkalan Data Indonesia</small></strong>
      </div>
      <nav aria-label="Navigasi utama">
        <a href="#top">Ringkasan</a>
        <a href="#demo">Demo</a>
        <a href="#unduh">Unduh</a>
        <a href="./openapi.json" target="_blank">OpenAPI</a>
      </nav>
    </div>
    <header id="top">
      <div>
        <div class="brand">
          <span class="aksara-logo" title="ꦲꦶꦏꦶ dibaca iki: ini (Bhs. Jawa)">ꦲꦶꦏꦶ</span>
          <h1>IkiApi · Pangkalan Data Indonesia</h1>
        </div>
        <p class="subtitle"><strong>Iki</strong> (ꦲꦶꦏꦶ, Bhs. Jawa: <em>ini</em>) + <strong>API</strong> penarik data: sekolah, wilayah, desa, peta, analitik. File JSON statis, dibaca aplikasi apa pun tanpa API key.</p>
      </div>
      <div class="badges">
        <span class="badge" id="badge-status">VALIDATED</span>
        <span class="badge sky" id="badge-pwa">PWA OFFLINE</span>
        <a class="badge sky" href="./sdk/iki-api.mjs" target="_blank">JS/TS SDK</a>
        <a class="badge sky" href="./sdk/iki-api.py" target="_blank">Python SDK</a>
        <a class="badge sky" href="./sdk/IkiApiClient.php" target="_blank">PHP SDK</a>
        <a class="badge amber" href="./openapi.json" target="_blank">OpenAPI 3.1</a>
      </div>
    </header>

    <section class="hero" aria-label="Pengantar">
      <div>
        <p class="eyebrow">Pangkalan Data Terbuka · ꦲꦶꦏꦶ Iki = Ini</p>
        <h2>Ini datanya Indonesia: sekolah, wilayah, desa, peta.</h2>
        <p class="lead">IkiApi menerbitkan 558 ribu sekolah, 72 ribu desa, 38 provinsi, 514 kab/kota, dan 552 poligon GeoJSON sebagai JSON statis. Gratis di GitHub Pages, dibaca langsung oleh aplikasi tanpa server dan tanpa API key.</p>
        <div class="cta-row">
          <a class="btn primary" href="#demo">Coba pencarian</a>
          <a class="btn ghost" href="#panel-map" id="cta-map">Buka peta Jakarta</a>
          <a class="btn ghost" href="#unduh">Unduh dataset</a>
        </div>
        <ul class="trust">
          <li><strong>100%</strong> file statis, bisa di-mirror</li>
          <li><strong>0</strong> server dan API key</li>
          <li><strong>3</strong> SDK resmi: JS, Python, PHP</li>
          <li>ꦲꦶꦏꦶ <strong>iki</strong> berarti <strong>ini</strong></li>
        </ul>
      </div>
      <div class="card hero-card">
        <h2>Mulai dalam semenit</h2>
        <ul>
          <li>Pilih kabupaten/kota, ketik nama sekolah, tekan Cari. Tanpa pilih wilayah, pencarian butuh NPSN 8 digit.</li>
          <li>Klik kanan peta Jakarta untuk cari sekolah dalam radius 5 km.</li>
          <li>Contoh kode: <code>api.getSchoolByNpsn("20223819")</code></li>
        </ul>
      </div>
    </section>

    <section class="stats">
      <div class="card">
        <div class="stat-label">Sekolah Tervalidasi</div>
        <div class="stat-val" id="st-schools">...</div>
      </div>
      <div class="card">
        <div class="stat-label">Skor Validitas</div>
        <div class="stat-val sky" id="st-validity">...</div>
      </div>
      <div class="card">
        <div class="stat-label">Provinsi / Kab-Kota</div>
        <div class="stat-val amber" id="st-wilayah">...</div>
      </div>
      <div class="card">
        <div class="stat-label">Kode Pos / GPS Terindeks</div>
        <div class="stat-val sky" id="st-postal-geo">...</div>
      </div>
      <div class="card">
        <div class="stat-label">Update Terakhir</div>
        <div class="stat-val" style="font-size:0.92rem;color:var(--text)" id="st-updated">...</div>
      </div>
    </section>

    <section class="card" id="modul" aria-label="Katalog modul">
      <h2>Modul API yang tersedia</h2>
      <p class="subtitle" style="margin:0 0 4px">Setiap modul punya endpoint, shard, dan SDK sendiri. Klik kartu untuk buka demonya.</p>
      <div class="modules" id="module-grid"></div>
    </section>

    <nav class="tabs" id="demo">
      <button class="tab-btn active" data-tab="search">1. Pencarian &amp; Export</button>
      <button class="tab-btn" data-tab="wilayah">2. Wilayah &amp; Kode Pos</button>
      <button class="tab-btn" data-tab="map">3. Peta GeoJSON &amp; GPS</button>
      <button class="tab-btn" data-tab="analytics">4. Analitik Pendidikan</button>
      <button class="tab-btn" data-tab="universitas">5. Perguruan Tinggi</button>
      <button class="tab-btn" data-tab="widgets">6. Live Web Components</button>
      <button class="tab-btn" data-tab="quality">7. Validasi &amp; Diff</button>
      <button class="tab-btn" data-tab="dev">8. Multi-SDK &amp; Releases</button>
      <button class="tab-btn" data-tab="sumber">9. Sumber &amp; API Eksternal</button>
    </nav>

    <section class="panel active" id="panel-search">
      <div class="card">
        <h2>Zero-Backend School Search &amp; One-Click Export (via <code>iki-api.mjs</code>)</h2>
        <div class="grid-3">
          <div class="field">
            <label for="f-q">Nama Sekolah / NPSN / Alamat</label>
            <input id="f-q" placeholder="Contoh: SMAN 1 Jakarta atau NPSN 8 digit" />
          </div>
          <div class="field">
            <label for="f-reg">Kabupaten / Kota (Shard)</label>
            <select id="f-reg"><option value="">Wajib pilih kab/kota dulu</option></select>
          </div>
          <div class="field">
            <label for="f-stage">Jenjang</label>
            <select id="f-stage"><option value="">Semua jenjang</option></select>
          </div>
          <div class="field">
            <label for="f-status">Status</label>
            <select id="f-status">
              <option value="">Negeri &amp; Swasta</option>
              <option value="N">Negeri (N)</option>
              <option value="S">Swasta (S)</option>
            </select>
          </div>
          <div class="field">
            <label for="f-acc">Akreditasi</label>
            <select id="f-acc">
              <option value="">Semua akreditasi</option>
              <option value="A">A</option>
              <option value="B">B</option>
              <option value="C">C</option>
            </select>
          </div>
          <div class="field" style="display:flex;align-items:flex-end;gap:8px">
            <button class="action" id="btn-search" style="width:100%">Cari Sekolah</button>
          </div>
        </div>
        <div class="row" style="justify-content:space-between;margin-top:8px">
          <span id="search-meta" style="font-size:0.84rem;color:var(--muted)">Pilih kabupaten/kota dulu, lalu tekan Cari. NPSN 8 karakter bisa langsung.</span>
          <div class="row">
            <button class="amber" id="btn-export-csv">Export CSV</button>
            <button class="amber" id="btn-export-geo">Export GeoJSON</button>
            <button class="secondary" id="btn-prev" disabled>&larr; Prev</button>
            <button class="secondary" id="btn-next" disabled>Next &rarr;</button>
          </div>
        </div>
        <div class="result-list" id="search-results"></div>
      </div>
    </section>

    <section class="panel" id="panel-wilayah">
      <div class="grid-2">
        <div class="card">
          <h2>Cari Wilayah (Dapodik · Kemendagri · BPS)</h2>
          <div class="row field">
            <input id="w-q" placeholder="Contoh: Depok, 3276, Jawa Barat..." style="flex:1" />
            <button class="action" id="btn-w-search">Cari</button>
          </div>
          <pre id="out-w-search">Ketik nama provinsi/kabupaten/kecamatan atau kode BPS/Kemendagri.</pre>
        </div>
        <div class="card">
          <h2>Lihat Desa per Kecamatan</h2>
          <div class="row field">
            <input id="v-kec" placeholder="Contoh: 3276010 (7 digit Kemendagri)" style="flex:1" />
            <button class="action" id="btn-v-search">Lihat Desa</button>
          </div>
          <pre id="out-v-search">Masukkan 7 digit kode kecamatan Kemendagri, mis. 3276010 untuk cek daftar desanya.</pre>
        </div>
        <div class="card">
          <h2>Lookup Kode Pos 5 Digit</h2>
          <div class="row field">
            <input id="p-q" placeholder="Contoh: 16432 atau Cimanggis" style="flex:1" />
            <button class="action" id="btn-p-search">Cek Kode Pos</button>
          </div>
          <pre id="out-p-search">Masukkan 5 digit kode pos (mis. 16432) atau nama wilayah.</pre>
        </div>
      </div>
      <div class="card" style="margin-top:16px">
        <h2>Konversi Silang Kode (Crosswalk)</h2>
        <pre id="out-crosswalk">Memuat crosswalk...</pre>
      </div>
    </section>

    <section class="panel" id="panel-map">
      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:10px">
          <h2 style="margin:0">Peta Interaktif 552 GeoJSON &amp; Cari Sekolah Terdekat (GPS)</h2>
          <div class="row">
            <select id="map-prov" style="width:auto;min-width:190px"><option value="">38 Provinsi (Nasional)</option></select>
            <select id="map-radius" style="width:auto">
              <option value="2">Radius 2 km</option>
              <option value="5" selected>Radius 5 km</option>
              <option value="10">Radius 10 km</option>
              <option value="20">Radius 20 km</option>
            </select>
            <button class="action" id="btn-map-jakarta">Demo Radius Jakarta (Monas)</button>
            <button class="secondary" id="btn-map-reset">Reset</button>
          </div>
        </div>
        <div id="map"></div>
        <p id="map-info" class="subtitle" style="margin-top:10px">Klik poligon provinsi untuk zoom batas kab/kota, atau klik kanan di mana saja pada peta untuk mencari sekolah dalam radius GPS terpilih. Coba tombol Demo Radius Jakarta (Monas).</p>
      </div>
    </section>

    <section class="panel" id="panel-analytics">
      <div class="grid-2">
        <div class="card">
          <h2>Distribusi Akreditasi &amp; Rasio Pendidikan</h2>
          <div id="analytics-bars">Memuat /v1/analytics/national.json ...</div>
        </div>
        <div class="card">
          <h2>Ringkasan Analitik &amp; Peringkat Wilayah</h2>
          <pre id="out-analytics">Memuat /v1/analytics/rankings.json ...</pre>
        </div>
      </div>
    </section>

    <section class="panel" id="panel-universitas">
      <div class="card">
        <h2>Direktori Perguruan Tinggi (PDDikti)</h2>
        <div class="grid-3">
          <div class="field">
            <label for="u-q">Nama kampus / kode PT</label>
            <input id="u-q" placeholder="Contoh: Indonesia atau 001001" />
          </div>
          <div class="field">
            <label for="u-prov">Provinsi</label>
            <select id="u-prov"><option value="">Semua provinsi</option></select>
          </div>
          <div class="field" style="display:flex;align-items:flex-end;gap:8px">
            <button class="action" id="btn-u-search" style="width:100%">Cari Kampus</button>
          </div>
        </div>
        <div class="row" style="justify-content:space-between;margin-top:8px">
          <span id="u-meta" style="font-size:0.84rem;color:var(--muted)">Modul kampus aktif setelah build universities.</span>
        </div>
        <div class="result-list" id="u-results"></div>
      </div>
    </section>

    <section class="panel" id="panel-widgets">
      <div class="grid-2">
        <div class="card">
          <h2>Demo Langsung: <code>&lt;iki-api-region-picker&gt;</code></h2>
          <iki-api-region-picker id="demo-region-widget" base-url="."></iki-api-region-picker>
          <pre id="out-widget-region">Pilih wilayah di atas untuk melihat payload event 'iki-api-change'.</pre>
        </div>
        <div class="card">
          <h2>Demo Langsung: <code>&lt;iki-api-school-picker&gt;</code></h2>
          <iki-api-school-picker id="demo-school-widget" base-url="."></iki-api-school-picker>
          <pre id="out-widget-school">Cari &amp; klik sekolah di atas untuk melihat payload event 'iki-api-select'.</pre>
        </div>
      </div>
      <div class="card" style="margin-top:16px">
        <h2>Cara Pasang 1 Baris di Website Kamu (HTML / React / Vue / Laravel / PHP)</h2>
        <pre>&lt;script type="module" src="__PAGES_BASE_URL__/widgets/iki-api-widgets.mjs"&gt;&lt;/script&gt;

&lt;iki-api-region-picker theme="dark"&gt;&lt;/iki-api-region-picker&gt;
&lt;iki-api-school-picker regency-code="026600" stage="SMA"&gt;&lt;/iki-api-school-picker&gt;</pre>
      </div>
    </section>

    <section class="panel" id="panel-quality">
      <div class="grid-2">
        <div class="card">
          <h2>Kelengkapan Field Data Sekolah</h2>
          <div id="quality-bars">Memuat laporan validasi...</div>
        </div>
        <div class="card">
          <h2>Ringkasan Validasi &amp; Snapshot Diff Terbaru</h2>
          <pre id="out-quality">Memuat /v1/quality-report.json ...</pre>
        </div>
      </div>
    </section>

    <section class="panel" id="panel-dev">
      <div class="card">
        <h2>Multi-Language Zero-Dependency SDKs &amp; Snippets</h2>
        <div class="row" style="margin-bottom:10px">
          <button class="secondary" data-lang="sdk">JS/TS SDK</button>
          <button class="secondary" data-lang="python">Python SDK</button>
          <button class="secondary" data-lang="php">PHP SDK</button>
          <button class="secondary" data-lang="nearby">GPS Nearby</button>
          <button class="secondary" data-lang="selfhost">Self-Host / Docker</button>
          <button class="secondary" data-lang="curl">cURL</button>
        </div>
        <pre id="code-snippet"></pre>
      </div>

      <div class="card" id="unduh" style="margin-top:16px">
        <h2>Unduh Full Dataset Tervalidasi (GitHub Releases, Gratis)</h2>
        <div class="dl-grid">
          <a class="dl-btn" href="__RELEASE_BASE__/schools-full.ndjson.gz">schools-full.ndjson.gz</a>
          <a class="dl-btn" href="__RELEASE_BASE__/schools-full.csv.gz">schools-full.csv.gz</a>
          <a class="dl-btn" href="__RELEASE_BASE__/wilayah-indonesia.json.gz">wilayah-indonesia.json.gz</a>
          <a class="dl-btn" href="__RELEASE_BASE__/wilayah-indonesia.csv.gz">wilayah-indonesia.csv.gz</a>
          <a class="dl-btn" href="__RELEASE_BASE__/provinces-indonesia.geojson.gz">provinces-indonesia.geojson.gz</a>
          <a class="dl-btn" href="__RELEASE_BASE__/regencies-indonesia.geojson.gz">regencies-indonesia.geojson.gz</a>
          <a class="dl-btn" href="__RELEASE_BASE__/iki-api-seed.sql.gz">iki-api-seed.sql.gz</a>
          <a class="dl-btn" href="__RELEASE_BASE__/iki-api.sqlite.gz">iki-api.sqlite.gz (FTS5)</a>
          <a class="dl-btn" href="__RELEASE_BASE__/SHA256SUMS.txt">SHA256SUMS.txt</a>
        </div>
      </div>
    </section>

    <section class="panel" id="panel-sumber">
      <div class="card">
        <h2>Sumber Data &amp; Atribusi</h2>
        <p class="subtitle" style="margin:0">IkiApi berdiri di atas data pemerintah dan kerja komunitas. Sumber primer dipakai langsung di pipeline; sisanya dirujuk sebagai endpoint pelengkap di bawah.</p>
        <div class="src-grid">
          <div class="src-card primary">
            <div class="src-head"><span class="src-name">Kemendikdasmen 2026</span><span class="src-flags"><span class="flag">primer</span></span></div>
            <p class="src-desc">Sekolah Kita + Portal Data: 558rb sekolah, wilayah Dapodik/Kemendagri/BPS, GeoJSON nasional.</p>
            <div class="src-links"><a href="https://sekolah.data.kemendikdasmen.go.id/" target="_blank">Sekolah Kita</a><a href="https://api.data.belajar.id/data-portal-backend" target="_blank">Portal Data</a></div>
          </div>
          <div class="src-card primary">
            <div class="src-head"><span class="src-name">edwardsamuel/Wilayah-Administratif-Indonesia</span><span class="src-flags"><span class="flag">MIT</span><span class="flag">primer</span></span></div>
            <p class="src-desc">Seed CSV 80.534 desa/kelurahan oleh Edward Samuel Pasaribu; 72.753 terpetakan ke kecamatan Dapodik.</p>
            <div class="src-links"><a href="https://github.com/edwardsamuel/Wilayah-Administratif-Indonesia" target="_blank">GitHub</a></div>
          </div>
          <div class="src-card">
            <div class="src-head"><span class="src-name">cahyadsn/wilayah</span><span class="src-flags"><span class="flag">MIT</span><span class="flag star">★ 1369</span></span></div>
            <p class="src-desc">Kode &amp; data wilayah + pulau sesuai Kepmendagri 300.2.2-2430/2025, plus arsip Permendagri 137/2017, 72/2019, 58/2021. Rujukan silang kode Kemendagri.</p>
            <div class="src-links"><a href="https://github.com/cahyadsn/wilayah" target="_blank">GitHub</a><a href="https://wilayah.cahyadsn.com/" target="_blank">Demo</a><a href="https://github.com/cahyadsn/wilayah_kodepos" target="_blank">kodepos</a><a href="https://github.com/cahyadsn/wilayah_boundaries" target="_blank">boundaries</a><a href="https://github.com/cahyadsn/wilayah_api" target="_blank">API self-host</a></div>
          </div>
          <div class="src-card">
            <div class="src-head"><span class="src-name">emsifa/api-wilayah-indonesia</span><span class="src-flags"><span class="flag star">★ 782</span><span class="flag">coba live</span></span></div>
            <p class="src-desc">API statis v2 (Muhammad Syifa): 38 prov, 514 kab/kota, 7.285 kec, 83.762 desa + kodepos, lat/lng, polygon. Agregator cahyadsn.</p>
            <div class="src-links"><a href="https://github.com/emsifa/api-wilayah-indonesia" target="_blank">GitHub</a><a href="https://www.emsifa.com/api-wilayah-indonesia/" target="_blank">Docs</a></div>
          </div>
          <div class="src-card">
            <div class="src-head"><span class="src-name">guzfirdaus/Wilayah-Administrasi-Indonesia</span><span class="src-flags"><span class="flag">MIT</span><span class="flag star">★ 247</span></span></div>
            <p class="src-desc">CSV + SQL (MySQL/PostgreSQL) wilayah 4 level berbasis Permendagri 72/2019. Alternatif unduhan massal.</p>
            <div class="src-links"><a href="https://github.com/guzfirdaus/Wilayah-Administrasi-Indonesia" target="_blank">GitHub</a></div>
          </div>
          <div class="src-card">
            <div class="src-head"><span class="src-name">wilayah.id</span><span class="src-flags"><span class="flag nocors">link saja</span></span></div>
            <p class="src-desc">API JSON statis per level (sumber: cahyadsn), Kepmendagri 300.2.2-2138/2025. Tanpa header CORS jadi dibuka sebagai tautan.</p>
            <div class="src-links"><a href="https://wilayah.id/" target="_blank">Docs</a><a href="https://wilayah.id/api/provinces.json" target="_blank">provinces.json</a></div>
          </div>
          <div class="src-card">
            <div class="src-head"><span class="src-name">kodewilayah.web.id</span><span class="src-flags"><span class="flag">coba live</span></span></div>
            <p class="src-desc">REST live oleh Galih (gratis, tanpa key): 4 endpoint + pencarian ?q=. Kode numerik gaya BPS.</p>
            <div class="src-links"><a href="https://kodewilayah.web.id/" target="_blank">Docs</a><a href="https://api.kodewilayah.web.id/provinces" target="_blank">provinces</a></div>
          </div>
          <div class="src-card">
            <div class="src-head"><span class="src-name">carikodepos.id</span><span class="src-flags"><span class="flag nocors">link saja</span></span></div>
            <p class="src-desc">API 83rb+ kodepos: search, nearby GPS, trending, bulk (gratis, tanpa auth, 500 req/dtk). Tanpa CORS jadi dibuka sebagai tautan.</p>
            <div class="src-links"><a href="https://carikodepos.id/api/docs" target="_blank">API Docs</a><a href="https://carikodepos.id/" target="_blank">Situs</a></div>
          </div>
          <div class="src-card">
            <div class="src-head"><span class="src-name">kodepos.api.hizb.or.id</span><span class="src-flags"><span class="flag">coba live</span></span></div>
            <p class="src-desc">API kodepos + wilayah v1 gratis dengan CORS terbuka. Skema ID internal + lookup langsung per kodepos.</p>
            <div class="src-links"><a href="https://kodepos.api.hizb.or.id/docs" target="_blank">Docs</a></div>
          </div>
          <div class="src-card">
            <div class="src-head"><span class="src-name">bahrye/api-wilayah-indonesia</span><span class="src-flags"><span class="flag">MIT</span><span class="flag nocors">link saja</span></span></div>
            <p class="src-desc">API wilayah + kodepos di Cloudflare (Pages + D1), respons Bahasa Indonesia. Tanpa CORS jadi dibuka sebagai tautan.</p>
            <div class="src-links"><a href="https://github.com/bahrye/api-wilayah-indonesia" target="_blank">GitHub</a><a href="https://api-wilayah-indo.pages.dev/" target="_blank">Live</a></div>
          </div>
        </div>
      </div>

      <div class="grid-2" style="margin-top:16px">
        <div class="card">
          <h2>Coba API Eksternal Langsung</h2>
          <p class="subtitle" style="margin:0 0 10px">Hanya API bendera <span class="flag">coba live</span> yang bisa dicoba (CORS terbuka, tanpa key).</p>
          <div class="ext-controls">
            <div class="field" style="margin:0">
              <label for="x-api">Penyedia API</label>
              <select id="x-api"></select>
            </div>
            <div class="field" style="margin:0">
              <label for="x-ep">Endpoint</label>
              <select id="x-ep"></select>
            </div>
            <div class="ext-row">
              <input id="x-param" placeholder="Parameter, mis. 32.76.01" />
              <button class="action" id="btn-x-try">Coba</button>
              <button class="secondary" id="btn-x-copy">Salin URL</button>
            </div>
          </div>
          <pre id="out-x">Pilih penyedia dan endpoint, lalu tekan Coba.</pre>
        </div>
        <div class="card">
          <h2>Endpoint Link Saja</h2>
          <p class="subtitle" style="margin:0">Tanpa CORS atau butuh API key: buka langsung di tab baru.</p>
          <ul class="ext-list">
            <li><code>wilayah.id/api/provinces.json</code><a class="lnk" href="https://wilayah.id/api/provinces.json" target="_blank">buka</a></li>
            <li><code>wilayah.id/api/regencies/32.json</code><a class="lnk" href="https://wilayah.id/api/regencies/32.json" target="_blank">buka</a></li>
            <li><code>wilayah.id/api/districts/32.76.json</code><a class="lnk" href="https://wilayah.id/api/districts/32.76.json" target="_blank">buka</a></li>
            <li><code>wilayah.id/api/villages/32.76.01.json</code><a class="lnk" href="https://wilayah.id/api/villages/32.76.01.json" target="_blank">buka</a></li>
            <li><code>carikodepos.id/api/postal-codes?search=depok</code><a class="lnk" href="https://carikodepos.id/api/docs" target="_blank">docs</a></li>
            <li><code>carikodepos.id/api/postal-codes/nearby?lat=&amp;lng=</code><a class="lnk" href="https://carikodepos.id/api/docs" target="_blank">docs</a></li>
            <li><code>api-wilayah-indo.pages.dev/api/provinsi</code><a class="lnk" href="https://api-wilayah-indo.pages.dev/api/provinsi" target="_blank">buka</a></li>
            <li><code>use.apiindonesia.id/api/v1/wilayah/provinsi</code><span class="flag key">butuh key</span><a class="lnk" href="https://docs.apiindonesia.id/" target="_blank">docs</a></li>
            <li><code>api.apipedia.id/v1/kodepos</code><span class="flag key">butuh token</span><a class="lnk" href="https://apipedia.id/docs/kode-pos" target="_blank">docs</a></li>
          </ul>
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <h2>Referensi Resmi &amp; Bacaan</h2>
        <ul class="ext-list">
          <li><span>Permendagri 58/2021: Kode &amp; Data Wilayah Administrasi Pemerintahan + Pulau (JDIH BPK, PDF)</span><a class="lnk" href="https://peraturan.bpk.go.id/Details/196233/permendagri-no-58-tahun-2021" target="_blank">buka</a></li>
          <li><span>Kepmendagri 300.2.2-2430/2025: pemutakhiran kode wilayah 2025 (via arsip cahyadsn)</span><a class="lnk" href="https://github.com/cahyadsn/wilayah" target="_blank">buka</a></li>
          <li><span>BIG TanahAir: unduhan resmi Data Batas Wilayah (butuh akun)</span><a class="lnk" href="https://tanahair.indonesia.go.id/portal-web/unduh" target="_blank">buka</a></li>
          <li><span>Wikipedia: Daftar kecamatan &amp; kelurahan di Indonesia (bacaan)</span><a class="lnk" href="https://id.wikipedia.org/wiki/Daftar_kecamatan_dan_kelurahan_di_Indonesia" target="_blank">buka</a></li>
        </ul>
      </div>
    </section>

    <footer>
      <span>ꦲꦶꦏꦶ IkiApi · Maintained by <a href="https://www.rizuku.my.id/" target="_blank">RizukiDesz</a> · <a href="https://github.com/__REPO_SLUG__/blob/main/LICENSE.md" target="_blank">MIT License</a></span>
      <span>Sumber: Kemendikdasmen 2026 · Seed desa MIT Edward Samuel Pasaribu</span>
      <span>Base URL: <code>__PAGES_BASE_URL__</code></span>
    </footer>
  </div>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH" crossorigin="anonymous"></script>
  <script type="module" src="./widgets/iki-api-widgets.mjs"></script>
  <script type="module">
    import { createIkiApiClient } from "./sdk/iki-api.mjs";

    const client = createIkiApiClient({ baseUrl: "." });
    const fmt = (n) => (typeof n === "number" ? n.toLocaleString("id-ID") : "-");
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    let currentPage = 1;
    let mapInstance = null;
    let geoLayer = null;
    let nearbyLayer = null;

    function switchTab(name) {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
      document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === "panel-" + name));
      if (name === "map") initMapOnce();
    }

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.getElementById("cta-map").addEventListener("click", () => switchTab("map"));

    // Tautan nav ke target di dalam tab non-aktif (mis. #unduh di panel dev):
    // aktifkan tabnya dulu baru scroll, kalau tidak pengguna tidak melihat apa-apa.
    document.querySelectorAll('.topbar nav a[href^="#"]').forEach((a) => {
      a.addEventListener("click", (e) => {
        const target = document.getElementById(a.getAttribute("href").slice(1));
        if (!target) return;
        const panel = target.closest(".panel");
        if (panel && !panel.classList.contains("active")) {
          e.preventDefault();
          switchTab(panel.id.replace("panel-", ""));
          setTimeout(() => target.scrollIntoView({ block: "start" }), 80);
        }
      });
    });

    function getCurrentSearchFilters() {
      return {
        q: document.getElementById("f-q").value,
        regencyCode: document.getElementById("f-reg").value,
        stage: document.getElementById("f-stage").value,
        status: document.getElementById("f-status").value,
        accreditation: document.getElementById("f-acc").value,
      };
    }

    function downloadBlob(filename, mimeType, textContent) {
      const blob = new Blob([textContent], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }

    async function exportFiltered(format) {
      const filters = getCurrentSearchFilters();
      const res = await client.searchSchools({ ...filters, page: 1, limit: 100 });
      const rows = res.data || [];
      if (rows.length === 0) {
        alert("Tidak ada data sekolah untuk diekspor dengan filter saat ini.");
        return;
      }

      if (format === "csv") {
        const csvEsc = (v) => {
          const s = String(v ?? "");
          return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        };
        const header = "npsn,name,stage,status,accreditation,address,postal_code,lat,lng,district_name,regency_name,province_name";
        const body = rows.map((s) =>
          [
            s.npsn, s.name, s.stage, s.status, s.accreditation, s.address, s.postal_code,
            s.coordinates?.lat ?? "", s.coordinates?.lng ?? "", s.district_name, s.regency_name, s.province_name,
          ].map(csvEsc).join(",")
        ).join("\n");
        downloadBlob("iki-api-filtered-schools.csv", "text/csv;charset=utf-8", header + "\n" + body + "\n");
        return;
      }

      const geo = {
        type: "FeatureCollection",
        features: rows
          .filter((s) => s.coordinates && typeof s.coordinates.lat === "number")
          .map((s) => ({
            type: "Feature",
            properties: {
              npsn: s.npsn, name: s.name, stage: s.stage, status: s.status,
              accreditation: s.accreditation, address: s.address, district_name: s.district_name,
            },
            geometry: { type: "Point", coordinates: [s.coordinates.lng, s.coordinates.lat] },
          })),
      };
      downloadBlob("iki-api-filtered-schools.geojson", "application/geo+json;charset=utf-8", JSON.stringify(geo, null, 2));
    }

    async function runUniversitySearch() {
      const metaEl = document.getElementById("u-meta");
      const listEl = document.getElementById("u-results");
      const q = document.getElementById("u-q").value;
      const prov = document.getElementById("u-prov").value;
      metaEl.textContent = "Mencari kampus...";
      try {
        const res = await client.searchUniversities(q, { province: prov, limit: 20 });
        metaEl.textContent = "Ditemukan " + fmt(res.meta.total) + " kampus.";
        if (res.data.length === 0) {
          listEl.innerHTML = '<div class="school-card">Belum ada kampus yang cocok. Modul terisi setelah build universities.</div>';
          return;
        }
        listEl.innerHTML = res.data.map((u) => {
          const acc = u.accreditation ? '<span class="pill amber">Akred ' + esc(u.accreditation) + '</span>' : "";
          return '<div class="school-card">' +
            '<div class="school-head">' +
              '<span class="school-name">' + esc(u.name) + '</span>' +
              '<div class="row"><span class="pill mint">' + esc(u.code) + '</span><span class="pill">' + esc(u.type || "-") + '</span>' + acc + '</div>' +
            '</div>' +
            '<div class="school-meta">' + esc([u.address, u.regency_name, u.province_name].filter(Boolean).join(", ") || "Alamat belum tersedia") + '</div>' +
          '</div>';
        }).join("");
      } catch (err) {
        metaEl.textContent = "Modul kampus belum tersedia: " + err.message;
      }
    }

    document.getElementById("btn-u-search").addEventListener("click", () => runUniversitySearch());
    document.getElementById("u-q").addEventListener("keydown", (e) => { if (e.key === "Enter") runUniversitySearch(); });
    document.getElementById("btn-export-csv").addEventListener("click", () => exportFiltered("csv"));
    document.getElementById("btn-export-geo").addEventListener("click", () => exportFiltered("geojson"));

    document.getElementById("demo-region-widget").addEventListener("iki-api-change", (ev) => {
      document.getElementById("out-widget-region").textContent = JSON.stringify(ev.detail, null, 2);
    });
    document.getElementById("demo-school-widget").addEventListener("iki-api-select", (ev) => {
      document.getElementById("out-widget-school").textContent = JSON.stringify(ev.detail, null, 2);
    });

    const IKI_MODULES = [
      { id: "sekolah", title: "Sekolah", tab: "search", desc: "Cari 558 ribu sekolah per kabupaten, filter jenjang dan akreditasi, export CSV.", stat: (c) => fmt(c?.modules?.schools?.totals?.schools ?? 0) + " sekolah" },
      { id: "wilayah", title: "Wilayah dan Kode Pos", tab: "wilayah", desc: "38 provinsi, 514 kab/kota, kecamatan, 72rb desa, plus lookup 5 digit kode pos.", stat: (c) => { const v = c?.modules?.villages?.totals?.villages; return v ? fmt(v) + " desa" : fmt(c?.modules?.wilayah_geojson?.totals?.regencies ?? 0) + " kab/kota"; } },
      { id: "peta", title: "Peta dan GPS", tab: "map", desc: "552 poligon GeoJSON plus cari sekolah terdekat dalam radius km.", stat: (c) => fmt(c?.modules?.geo_spatial?.totals?.indexed_schools ?? 0) + " GPS" },
      { id: "analitik", title: "Analitik", tab: "analytics", desc: "Akreditasi, rasio guru siswa, PLN dan internet per provinsi.", stat: (c) => fmt(c?.modules?.analytics?.totals?.schools ?? 0) + " sekolah" },
      { id: "perguruan-tinggi", title: "Perguruan Tinggi", tab: "universitas", soon: true, auto: true, desc: "Direktori kampus PDDikti, filter provinsi dan akreditasi.", stat: () => "Segera" },
      { id: "kualitas", title: "Validasi dan Diff", tab: "quality", desc: "Skor validitas, sampel anomali, dan snapshot diff tiap rilis.", stat: (c) => (c?.modules?.quality?.validity_rate_pct ?? "-") + "% valid" },
      { id: "sdk", title: "SDK dan Unduhan", tab: "dev", desc: "SDK JS, Python, PHP plus dump SQL dan SQLite FTS5.", stat: () => "3 SDK" },
    ];

    function universitiesTotal(catalog) {
      return catalog?.modules?.universities?.totals?.universities ?? 0;
    }

    function renderModuleCards(catalog, extra = {}) {
      const grid = document.getElementById("module-grid");
      if (!grid) return;
      grid.innerHTML = "";
      for (const m of IKI_MODULES) {
        const liveAuto = m.auto && (extra.universities || 0) > 0;
        const isSoon = m.soon && !liveAuto;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mod-card" + (isSoon ? " soon" : "");
        if (isSoon) btn.disabled = true;
        const head = document.createElement("div");
        head.className = "mod-head";
        const title = document.createElement("span");
        title.className = "mod-title";
        title.textContent = m.title;
        const pill = document.createElement("span");
        pill.className = "pill " + (m.soon ? "amber" : "mint");
        pill.textContent = isSoon ? "Segera" : "Live";
        head.appendChild(title);
        head.appendChild(pill);
        const stat = document.createElement("div");
        stat.className = "mod-stat";
        try {
          stat.textContent = m.id === "perguruan-tinggi" && (extra.universities || 0) > 0 ? fmt(extra.universities) + " kampus" : m.stat(catalog);
        } catch {
          stat.textContent = "";
        }
        const desc = document.createElement("p");
        desc.className = "mod-desc";
        desc.textContent = m.desc;
        btn.appendChild(head);
        btn.appendChild(stat);
        btn.appendChild(desc);
        if (!isSoon && m.tab) {
          const go = document.createElement("span");
          go.className = "mod-go";
          go.textContent = "Buka demo";
          btn.appendChild(go);
          btn.addEventListener("click", () => switchTab(m.tab));
        }
        grid.appendChild(btn);
      }
    }

    async function runSearch(page = 1) {
      currentPage = page;
      const metaEl = document.getElementById("search-meta");
      const listEl = document.getElementById("search-results");
      const pre = getCurrentSearchFilters();
      const qRaw = String(pre.q || "").trim();
      const isNpsn = /^(\d{8}|[A-Z]\d{7})$/i.test(qRaw);
      if (!pre.regencyCode && !isNpsn) {
        metaEl.textContent = "Pilih kabupaten/kota dulu sebelum mencari. Isi NPSN 8 karakter kalau mau langsung tanpa pilih wilayah.";
        listEl.innerHTML = '<div class="school-card">Belum ada hasil. Pilih kabupaten/kota pada filter di atas, lalu tekan Cari Sekolah.</div>';
        return;
      }
      metaEl.textContent = "Mencari di shard statis...";

      try {
        const res = await client.searchSchools({ ...getCurrentSearchFilters(), page, limit: 12 });
        metaEl.textContent =
          "Ditemukan " + fmt(res.meta.total) + " sekolah | Halaman " +
          res.meta.page + "/" + Math.max(1, res.meta.total_pages) +
          " (" + res.meta.shards_scanned + " shard dipindai)";

        document.getElementById("btn-prev").disabled = res.meta.page <= 1;
        document.getElementById("btn-next").disabled = res.meta.page >= res.meta.total_pages;

        if (res.data.length === 0) {
          listEl.innerHTML = '<div class="school-card">Tidak ada sekolah yang cocok dengan filter ini.</div>';
          return;
        }

        listEl.innerHTML = res.data.map((s) => {
          const acc = s.accreditation ? '<span class="pill amber">Akred ' + esc(s.accreditation) + '</span>' : "";
          const st = s.status === "N" ? "Negeri" : s.status === "S" ? "Swasta" : "-";
          const coordText = s.coordinates ? " · GPS " + s.coordinates.lat + ", " + s.coordinates.lng : "";
          const statText = s.stats && s.stats.students !== null ? " · Siswa " + fmt(s.stats.students) : "";
          return '<div class="school-card">' +
            '<div class="school-head">' +
              '<span class="school-name">' + esc(s.name) + '</span>' +
              '<div class="row"><span class="pill mint">' + esc(s.npsn) + '</span><span class="pill">' + esc(s.stage || "-") + ' · ' + esc(st) + '</span>' + acc + '</div>' +
            '</div>' +
            '<div class="school-meta">' + esc(s.address || "Alamat belum tersedia") + ', ' +
              esc([s.district_name, s.regency_name, s.province_name].filter(Boolean).join(", ")) +
              esc(coordText + statText) +
            '</div>' +
          '</div>';
        }).join("");
      } catch (err) {
        metaEl.textContent = "Gagal mencari: " + err.message;
      }
    }

    document.getElementById("btn-search").addEventListener("click", () => runSearch(1));
    document.getElementById("f-q").addEventListener("keydown", (e) => { if (e.key === "Enter") runSearch(1); });
    document.getElementById("btn-prev").addEventListener("click", () => runSearch(Math.max(1, currentPage - 1)));
    document.getElementById("btn-next").addEventListener("click", () => runSearch(currentPage + 1));

    document.getElementById("btn-w-search").addEventListener("click", async () => {
      const out = document.getElementById("out-w-search");
      try {
        const rows = await client.searchWilayah(document.getElementById("w-q").value, { limit: 25 });
        out.textContent = JSON.stringify(rows, null, 2);
      } catch (err) {
        out.textContent = "Error: " + err.message;
      }
    });

    document.getElementById("btn-v-search").addEventListener("click", async () => {
      const raw = document.getElementById("v-kec").value.replace(/\D+/g, "");
      const out = document.getElementById("out-v-search");
      try {
        if (!/^\d{7}$/.test(raw)) {
          out.textContent = "Format harus 7 digit kode kecamatan Kemendagri, mis. 3276010.";
          return;
        }
        const res = await fetch("./v1/wilayah/villages/regency/" + raw.slice(0, 4) + ".json").then((r) => {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        });
        const dist = (res.districts || []).find((d) => d.kemendagri_code === raw);
        if (!dist) {
          out.textContent = "Kecamatan " + raw + " tidak ketemu di shard ini.";
          return;
        }
        out.textContent = JSON.stringify({ kecamatan: dist.name, total_desa: dist.village_count, desa: (dist.villages || []).map((v) => v.code + " " + v.name) }, null, 2);
      } catch (err) {
        out.textContent = "Gagal memuat: " + err.message + " (modul desa aktif setelah build villages)";
      }
    });

    document.getElementById("btn-p-search").addEventListener("click", async () => {
      const raw = document.getElementById("p-q").value.trim();
      const out = document.getElementById("out-p-search");
      try {
        if (/^\d{5}$/.test(raw)) {
          const rec = await client.getPostalCode(raw);
          out.textContent = rec ? JSON.stringify(rec, null, 2) : "Kode pos " + raw + " belum tercatat.";
        } else {
          const list = await client.searchPostalCodes(raw, { limit: 20 });
          out.textContent = JSON.stringify(list, null, 2);
        }
      } catch (err) {
        out.textContent = "Error: " + err.message;
      }
    });

    async function initMapOnce() {
      const infoEl = document.getElementById("map-info");
      if (typeof window.L === "undefined") {
        infoEl.textContent = "Leaflet CDN tidak termuat (mode offline). File GeoJSON tetap tersedia di /v1/geojson/provinces.geojson.";
        return;
      }
      if (!mapInstance) {
        mapInstance = window.L.map("map").setView([-2.5, 118.0], 5);
        // OSM Standard: tanpa API key (CARTO basemaps kini mewajibkan API key).
        window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; <a href=https://www.openstreetmap.org/copyright target=_blank>OpenStreetMap</a>",
          maxZoom: 18,
        }).addTo(mapInstance);
        mapInstance.on("contextmenu", (ev) => plotNearbyAt(ev.latlng.lat, ev.latlng.lng));
        await loadProvincePolygons();
      } else {
        setTimeout(() => mapInstance.invalidateSize(), 120);
      }
    }

    async function plotNearbyAt(lat, lng) {
      const radiusKm = Number(document.getElementById("map-radius").value || 5);
      const infoEl = document.getElementById("map-info");
      infoEl.textContent = "Mencari sekolah dalam radius " + radiusKm + " km...";
      try {
        const res = await client.findNearbySchools({ lat, lng, radiusKm, limit: 60 });
        if (nearbyLayer) nearbyLayer.remove();
        nearbyLayer = window.L.layerGroup().addTo(mapInstance);

        window.L.circle([lat, lng], {
          radius: radiusKm * 1000, color: "#B91C1C", weight: 1.5, fillColor: "#B91C1C", fillOpacity: 0.08,
        }).addTo(nearbyLayer);

        for (const s of res.data) {
          window.L.circleMarker([s.coordinates.lat, s.coordinates.lng], {
            radius: 5, color: "#991B1B", fillColor: "#DC2626", fillOpacity: 0.9,
          })
            .bindPopup("<strong>" + esc(s.name) + "</strong><br/>NPSN: " + esc(s.npsn) + " (" + esc(s.stage || "-") + ")<br/>Jarak: " + esc(s.distance_km) + " km")
            .addTo(nearbyLayer);
        }

        mapInstance.setView([lat, lng], radiusKm <= 5 ? 13 : 11);
        infoEl.textContent = "Ditemukan " + fmt(res.meta.total_within_radius) + " sekolah dalam radius " + radiusKm + " km (" + res.meta.tiles_scanned + " tile).";
      } catch (err) {
        infoEl.textContent = "Gagal mencari radius GPS: " + err.message;
      }
    }

    async function loadProvincePolygons() {
      const fc = await client.getProvinceGeoJson();
      if (geoLayer) geoLayer.remove();
      if (nearbyLayer) nearbyLayer.remove();
      geoLayer = window.L.geoJSON(fc, {
        style: { color: "#B91C1C", weight: 1.2, fillColor: "#B91C1C", fillOpacity: 0.1 },
        onEachFeature: (feat, layer) => {
          const p = feat.properties || {};
          layer.bindTooltip((p.name || "-") + " (Dagri: " + (p.kemendagri_code || "-") + ")");
          layer.on("click", () => { if (p.kemendagri_code) loadKabupatenPolygons(p.kemendagri_code, p.name); });
        },
      }).addTo(mapInstance);
      mapInstance.fitBounds(geoLayer.getBounds(), { padding: [16, 16] });
    }

    async function loadKabupatenPolygons(dagriCode, labelName = "") {
      const infoEl = document.getElementById("map-info");
      infoEl.textContent = "Memuat batas kab/kota kode Kemendagri " + dagriCode + "...";
      try {
        const fc = await client.getRegencyGeoJson(dagriCode);
        if (geoLayer) geoLayer.remove();
        geoLayer = window.L.geoJSON(fc, {
          style: { color: "#991B1B", weight: 1.3, fillColor: "#1D4ED8", fillOpacity: 0.14 },
          onEachFeature: (feat, layer) => {
            const p = feat.properties || {};
            layer.bindPopup("<strong>" + esc(p.name || "-") + "</strong><br/>Dapodik: " + esc(p.dapodik_code || "-") + "<br/>Kemendagri: " + esc(p.kemendagri_code || "-") + "<br/>BPS: " + esc(p.bps_code || "-"));
          },
        }).addTo(mapInstance);
        mapInstance.fitBounds(geoLayer.getBounds(), { padding: [18, 18] });
        infoEl.textContent = "Menampilkan " + (fc.features?.length || 0) + " poligon kab/kota di " + (labelName || dagriCode) + ".";
      } catch (err) {
        infoEl.textContent = "Gagal memuat GeoJSON kab/kota: " + err.message;
      }
    }

    document.getElementById("map-prov").addEventListener("change", (e) => {
      if (!e.target.value) loadProvincePolygons();
      else loadKabupatenPolygons(e.target.value, e.target.options[e.target.selectedIndex].text);
    });
    document.getElementById("btn-map-reset").addEventListener("click", () => {
      document.getElementById("map-prov").value = "";
      loadProvincePolygons();
    });
    document.getElementById("btn-map-jakarta").addEventListener("click", () => plotNearbyAt(-6.1754, 106.8272));

    const SNIPPETS = {
      sdk: 'import { createIkiApiClient } from "__PAGES_BASE_URL__/sdk/iki-api.mjs";\n\n' +
        'const api = createIkiApiClient();\n' +
        'const analytics = await api.getNationalAnalytics();\n' +
        'const sma = await api.searchSchools({ regencyCode: "026600", stage: "SMA", accreditation: "A" });\n' +
        'console.log(analytics.rates_pct, sma.meta);',
      python: '# Unduh 1 file zero-dependency SDK: curl -O __PAGES_BASE_URL__/sdk/iki_api.py\n' +
        'from iki_api import IkiApiClient\n\n' +
        'api = IkiApiClient()\n' +
        'school = api.get_school_by_npsn("20223819")\n' +
        'nearby = api.find_nearby_schools(-6.1754, 106.8272, radius_km=3, stage="SMA")\n' +
        'print(school["name"], nearby["meta"])',
      php: '<?php\n// Unduh 1 file zero-dependency SDK: curl -O __PAGES_BASE_URL__/sdk/IkiApiClient.php\n' +
        'require_once "IkiApiClient.php";\n\n' +
        '$api = new IkiApiClient();\n' +
        '$school = $api->getSchoolByNpsn("20223819");\n' +
        '$nearby = $api->findNearbySchools(-6.1754, 106.8272, 3.0, "SMA");\n' +
        'print_r([$school["name"] ?? null, $nearby["total_within_radius"]]);',
      nearby: 'import { createIkiApiClient } from "__PAGES_BASE_URL__/sdk/iki-api.mjs";\n\n' +
        'const api = createIkiApiClient();\n' +
        'const nearby = await api.findNearbySchools({ lat: -6.1754, lng: 106.8272, radiusKm: 3, stage: "SMA" });\n' +
        'console.log(nearby.meta, nearby.data);',
      selfhost: '# Self-Hosted REST API (zero-dependency, port 8787)\nnpm run serve\n\n' +
        '# Docker Compose di VPS\ndocker compose up -d --build\n\n' +
        '# Cloudflare Workers Edge Rp 0\nnpx wrangler deploy -c workers/wrangler.toml',
      curl: 'curl -s "__PAGES_BASE_URL__/v1/analytics/national.json" | jq ".rates_pct"\n' +
        'curl -s "__PAGES_BASE_URL__/v1/schools/npsn/20/20223.json" | jq ".\"20223819\""',
    };

    function showSnippet(lang) {
      document.getElementById("code-snippet").textContent = SNIPPETS[lang] || SNIPPETS.sdk;
    }
    document.querySelectorAll("[data-lang]").forEach((btn) => {
      btn.addEventListener("click", () => showSnippet(btn.dataset.lang));
    });
    showSnippet("sdk");

    const EXT_APIS = {
      emsifa: {
        label: "emsifa v2 (JSON statis)",
        base: "https://www.emsifa.com/api-wilayah-indonesia/v2",
        endpoints: [
          { label: "Statistik nasional", path: "/stats.json" },
          { label: "Detail provinsi", path: "/provinces/{p}.json", hint: "32", def: "32" },
          { label: "Kab/kota per provinsi", path: "/regencies/{p}.json", hint: "32", def: "32" },
          { label: "Detail kab/kota", path: "/regencies/{p}.json", hint: "32.76", def: "32.76" },
          { label: "Kecamatan per kab/kota", path: "/districts/{p}.json", hint: "32.76", def: "32.76" },
          { label: "Detail kecamatan", path: "/districts/{p}.json", hint: "32.76.01", def: "32.76.01" },
          { label: "Desa per kecamatan (+kodepos, lat/lng)", path: "/villages/{p}.json", hint: "32.76.01", def: "32.76.01" },
          { label: "Detail desa", path: "/villages/{p}.json", hint: "32.76.01.1007", def: "32.76.01.1007" },
          { label: "Desa by kodepos", path: "/postal-codes/{p}.json", hint: "16432", def: "16432" },
          { label: "Data belum lengkap", path: "/missings.json" },
        ],
      },
      kodewilayah: {
        label: "kodewilayah.web.id (REST + ?q=)",
        base: "https://api.kodewilayah.web.id",
        endpoints: [
          { label: "Semua provinsi", path: "/provinces" },
          { label: "Cari provinsi", path: "/provinces?q={p}", hint: "jawa", def: "jawa" },
          { label: "Kab/kota per provinsi", path: "/regencies/{p}", hint: "32", def: "32" },
          { label: "Kecamatan per kab/kota", path: "/districts/{p}", hint: "3276", def: "3276" },
          { label: "Desa per kecamatan", path: "/villages/{p}", hint: "327601", def: "327601" },
        ],
      },
      hizb: {
        label: "hizb kodepos API v1",
        base: "https://kodepos.api.hizb.or.id",
        endpoints: [
          { label: "Semua provinsi", path: "/api/v1/provinces" },
          { label: "Kab/kota (province_id)", path: "/api/v1/regencies?province_id={p}", hint: "3 = Jabar", def: "3" },
          { label: "Lookup kodepos", path: "/api/v1/postal-codes/{p}", hint: "16432", def: "16432" },
        ],
      },
    };

    function extCurrent() {
      const api = EXT_APIS[document.getElementById("x-api").value] || EXT_APIS.emsifa;
      const ep = api.endpoints[Number(document.getElementById("x-ep").value)] || api.endpoints[0];
      return { api: api, ep: ep };
    }

    function extBuildUrl() {
      const cur = extCurrent();
      const raw = document.getElementById("x-param").value.trim() || cur.ep.def || "";
      return cur.api.base + cur.ep.path.replace("{p}", encodeURIComponent(raw));
    }

    function extRenderParam() {
      const cur = extCurrent();
      const inp = document.getElementById("x-param");
      if (cur.ep.path.indexOf("{p}") === -1) {
        inp.value = "";
        inp.placeholder = "Endpoint ini tanpa parameter";
        inp.disabled = true;
      } else {
        inp.disabled = false;
        inp.placeholder = "Parameter, mis. " + (cur.ep.hint || "");
        if (!inp.value) inp.value = cur.ep.def || "";
      }
    }

    function extRenderEndpoints() {
      const sel = document.getElementById("x-ep");
      sel.innerHTML = "";
      extCurrent().api.endpoints.forEach((ep, idx) => {
        const opt = document.createElement("option");
        opt.value = String(idx);
        opt.textContent = ep.label;
        sel.appendChild(opt);
      });
      extRenderParam();
    }

    document.getElementById("x-api").innerHTML = Object.keys(EXT_APIS).map((k) =>
      '<option value="' + k + '">' + esc(EXT_APIS[k].label) + '</option>'
    ).join("");
    document.getElementById("x-api").addEventListener("change", extRenderEndpoints);
    document.getElementById("x-ep").addEventListener("change", extRenderParam);
    extRenderEndpoints();

    document.getElementById("btn-x-try").addEventListener("click", async () => {
      const out = document.getElementById("out-x");
      const url = extBuildUrl();
      out.textContent = "GET " + url + "\n\nMemuat...";
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15000);
        const res = await fetch(url, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) throw new Error("HTTP " + res.status);
        let text = JSON.stringify(await res.json(), null, 2);
        if (text.length > 4000) text = text.slice(0, 4000) + "\n... (dipotong, buka URL penuh di tab baru)";
        out.textContent = "GET " + url + "\n\n" + text;
      } catch (err) {
        out.textContent = "GET " + url + "\n\nGagal: " + err.message + " (API eksternal bisa lambat/mati; coba lagi atau buka URL langsung)";
      }
    });

    document.getElementById("btn-x-copy").addEventListener("click", async () => {
      const out = document.getElementById("out-x");
      const url = extBuildUrl();
      try {
        await navigator.clipboard.writeText(url);
        out.textContent = "URL tersalin:\n" + url;
      } catch {
        out.textContent = "Salin manual:\n" + url;
      }
    });

    async function bootstrap() {
      try {
        const [catalog, quality, diff, analytics, rankings, searchManifest, crosswalk, provinces] = await Promise.all([
          client.getCatalog().catch(() => null),
          client.getQualityReport().catch(() => null),
          client.getDiffLatest().catch(() => null),
          client.getNationalAnalytics().catch(() => null),
          client.getRankings().catch(() => null),
          client.fetchJson("/v1/search/manifest.json").catch(() => null),
          client.getCrosswalk().catch(() => null),
          client.getProvinces({ national: true }).catch(() => []),
        ]);

        const sch = catalog?.modules?.schools;
        const wil = catalog?.modules?.wilayah_geojson;
        const post = catalog?.modules?.postal;
        const geoIdx = catalog?.modules?.geo_spatial;

        document.getElementById("st-schools").textContent = fmt(sch?.totals?.schools ?? 0);
        document.getElementById("st-wilayah").textContent =
          fmt(wil?.totals?.provinces ?? 0) + " / " + fmt(wil?.totals?.regencies ?? 0);
        document.getElementById("st-postal-geo").textContent =
          fmt(post?.totals?.unique_postal_codes ?? 0) + " / " + fmt(geoIdx?.totals?.indexed_schools ?? 0);
        document.getElementById("st-updated").textContent =
          (catalog?.generated_at || "").slice(0, 19).replace("T", " ") + " UTC";
        renderModuleCards(catalog, { universities: universitiesTotal(catalog) });

        if (analytics) {
          const rates = analytics.rates_pct || {};
          const barEntries = [
            ["Akreditasi A", rates.accreditation_a_pct],
            ["Terakreditasi (A/B/C)", rates.accredited_abc_pct],
            ["Sekolah Negeri", rates.negeri_pct],
            ["Sekolah Swasta", rates.swasta_pct],
            ["Punya Koordinat GPS", rates.coordinates_pct],
            ["Listrik PLN", rates.pln_pct],
            ["Akses Internet", rates.internet_pct],
          ];
          document.getElementById("analytics-bars").innerHTML = barEntries.map(([label, val]) =>
            '<div class="bar-row"><div class="bar-head"><span>' + esc(label) + '</span><span>' + esc(val ?? 0) + '%</span></div>' +
            '<div class="bar-track"><div class="bar-fill amber" style="width:' + Math.min(100, val ?? 0) + '%"></div></div></div>'
          ).join("");
          document.getElementById("out-analytics").textContent = JSON.stringify({
            totals: analytics.totals,
            ratios: analytics.ratios,
            by_accreditation: analytics.by_accreditation,
            top_regencies: (rankings?.top_regencies_by_schools || []).slice(0, 8),
          }, null, 2);
        }

        if (quality) {
          document.getElementById("st-validity").textContent = quality.schools.validity_rate_pct + "%";
          const badge = document.getElementById("badge-status");
          badge.textContent = quality.overall_status === "passed" ? "VALIDATED PASS" : "CHECK WARNINGS";

          const barsHtml = Object.entries(quality.schools.completeness_pct || {}).map(([k, v]) =>
            '<div class="bar-row"><div class="bar-head"><span>' + esc(k) + '</span><span>' + esc(v) + '%</span></div>' +
            '<div class="bar-track"><div class="bar-fill" style="width:' + Math.min(100, v) + '%"></div></div></div>'
          ).join("");
          document.getElementById("quality-bars").innerHTML = barsHtml || "Belum ada metrik sekolah.";
          document.getElementById("out-quality").textContent = JSON.stringify({
            overall_status: quality.overall_status,
            schools_tiers: quality.schools.tiers,
            warning_counts: quality.schools.warning_counts,
            wilayah_geojson: quality.wilayah_geojson?.totals,
            latest_diff: diff?.totals || null,
          }, null, 2);
        }

        if (searchManifest) {
          const regSel = document.getElementById("f-reg");
          for (const r of searchManifest.regencies || []) {
            const opt = document.createElement("option");
            opt.value = r.code;
            opt.textContent = (r.name || r.code) + " (" + fmt(r.total) + ")";
            regSel.appendChild(opt);
          }
          const stageSel = document.getElementById("f-stage");
          for (const st of searchManifest.facets?.stages || []) {
            const opt = document.createElement("option");
            opt.value = st;
            opt.textContent = st;
            stageSel.appendChild(opt);
          }
        }

        if (crosswalk) {
          document.getElementById("out-crosswalk").textContent = JSON.stringify({
            totals: crosswalk.totals,
            sample_prov_dapodik_to_dagri: Object.fromEntries(Object.entries(crosswalk.provinces_dapodik_to_kemendagri || {}).slice(0, 6)),
            sample_reg_dapodik_to_dagri: Object.fromEntries(Object.entries(crosswalk.regencies_dapodik_to_kemendagri || {}).slice(0, 6)),
          }, null, 2);
        }

        try {
          const uniProvs = await client.getUniversityProvinces().catch(() => []);
          const uProv = document.getElementById("u-prov");
          for (const pr of uniProvs || []) {
            const opt = document.createElement("option");
            opt.value = pr.province_name || pr.slug || "";
            opt.textContent = (pr.province_name || pr.slug || "-") + " (" + fmt(pr.total) + ")";
            uProv.appendChild(opt);
          }
        } catch {
          // modul kampus opsional
        }

        const mapProv = document.getElementById("map-prov");
        for (const p of provinces) {
          if (!p.kemendagri_code) continue;
          const opt = document.createElement("option");
          opt.value = p.kemendagri_code;
          opt.textContent = p.name + " (" + p.kemendagri_code + ")";
          mapProv.appendChild(opt);
        }

        document.getElementById("search-meta").textContent = "Pilih kabupaten/kota dulu, lalu tekan Cari. NPSN 8 karakter bisa langsung.";
        document.getElementById("search-results").innerHTML = '<div class="school-card">Belum ada hasil. Pilih kabupaten/kota pada filter di atas, lalu tekan Cari Sekolah.</div>';
      } catch (err) {
        document.getElementById("search-meta").textContent = "Mode preview offline (" + err.message + ")";
      }
    }

    bootstrap();
  </script>
</body>
</html>
`;
  return template
    .replaceAll("__REPO_SLUG__", repoSlug)
    .replaceAll("__PAGES_BASE_URL__", pagesBaseUrl)
    .replaceAll("__RELEASE_BASE__", releaseBase);
}

export async function buildDocsSite({
  distDir,
  repoSlug = "rizuku-v2/iki-api-id",
  pagesBaseUrl = "https://rizuku-v2.github.io/iki-api-id",
  logger = null,
} = {}) {
  if (!distDir) {
    throw new Error("distDir wajib diisi untuk buildDocsSite.");
  }
  await ensureDir(distDir);

  const catalog = await readJsonSafe(path.join(distDir, "v1", "catalog.json"), null);
  const openApiSpec = buildOpenApiSpec(catalog, pagesBaseUrl);
  const html = buildDocsHtml({ repoSlug, pagesBaseUrl });
  const manifest = buildWebManifest();
  const versionStamp = (catalog?.generated_at || new Date().toISOString()).replace(/[^0-9]/g, "").slice(0, 12);
  const swCode = buildServiceWorker(versionStamp);

  await writeJsonAtomic(path.join(distDir, "openapi.json"), openApiSpec, { pretty: true });
  await writeJsonAtomic(path.join(distDir, "manifest.webmanifest"), manifest, { pretty: true });
  await atomicWriteFile(path.join(distDir, "sw.js"), swCode);
  await atomicWriteFile(path.join(distDir, "index.html"), html);
  await atomicWriteFile(path.join(distDir, ".nojekyll"), "");
  await atomicWriteFile(path.join(distDir, "favicon.svg"), buildIconSvg("favicon"));
  await atomicWriteFile(path.join(distDir, "icon-192.svg"), buildIconSvg("icon"));
  await atomicWriteFile(path.join(distDir, "icon-512.svg"), buildIconSvg("icon"));
  await atomicWriteFile(path.join(distDir, "icon-maskable.svg"), buildIconSvg("maskable"));
  await atomicWriteFile(path.join(distDir, "apple-touch-icon.svg"), buildIconSvg("icon"));
  await atomicWriteFile(path.join(distDir, "robots.txt"), "User-agent: *\nAllow: /\n");

  logger?.info("IkiApi Studio v1.2 PWA (index.html, openapi.json, manifest.webmanifest, sw.js, ikon aksara Jawa) selesai dibuat.");
  return {
    files: ["index.html", "openapi.json", "manifest.webmanifest", "sw.js", ".nojekyll", "favicon.svg", "icon-192.svg", "icon-512.svg", "icon-maskable.svg", "apple-touch-icon.svg", "robots.txt"],
  };
}
