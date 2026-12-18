import path from "node:path";
import { atomicWriteFile, ensureDir, writeJsonAtomic } from "../core/fs-utils.js";
import { buildTimestamp, readJsonLenient } from "./read-lenient.js";
import { buildSitePages } from "./site-builder.js";

// Path REST dinamis (Self-Host/Edge) tidak ada sebagai file statis di Pages/jsDelivr.
// Tanpa servers per-operasi, generator SDK menembak Pages dan selalu 404.
const REST_ONLY_SERVERS = [
  { url: "http://127.0.0.1:8787", description: "Self-Hosted Local/VPS REST API (npm run serve)" },
];

function restOp(summary, description, parameters = null) {
  const op = { summary, servers: REST_ONLY_SERVERS, responses: { 200: { description } } };
  if (parameters) op.parameters = parameters;
  return { get: op };
}

function buildOpenApiSpec(catalog, baseUrl) {
  return {
    openapi: "3.1.0",
    info: {
      title: "IkiApi Validated Open API",
      version: "1.2.0",
      description:
        "Platform open data GitHub-Native (Rp 0) untuk data satuan pendidikan Indonesia (Kemendikdasmen 2027), wilayah administratif (Dapodik/Kemendagri/BPS), kode pos, 552 poligon GeoJSON, pencarian radius GPS, analitik pendidikan, embeddable Web Components, multi-language SDK (JS/TS/Python/PHP), dan dump SQLite FTS5/SQL.",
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
      // Hidup karena workflow mirror _site ke branch gh-pages tiap deploy
      // (jsDelivr gh membaca git blob, bukan artefak Pages).
      {
        url: "https://cdn.jsdelivr.net/gh/rizuku-v2/iki-api-id@gh-pages",
        description: "jsDelivr Global CDN Mirror (branch gh-pages)",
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
      "/v1/wilayah/villages/index.json": { get: { summary: "Indeks desa per provinsi (total 83rb+ terpetakan)", responses: { "200": { description: "Village index" } } } },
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
          summary: "Indeks pointer NPSN -> [province_code, district_code] (slim; resolve via schools_by_district)",
          parameters: [
            { name: "prefix2", in: "path", required: true, schema: { type: "string", example: "20" } },
            { name: "prefix5", in: "path", required: true, schema: { type: "string", example: "20223" } },
          ],
          responses: { "200": { description: "Key-value map NPSN -> pointer [province_code, district_code]" } },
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
      "/v1/universities": restOp("REST: cari kampus (q, province, limit) via Self-Host/Edge", "Search result", [
        { name: "q", in: "query", required: false, schema: { type: "string", example: "gajah mada" } },
        { name: "province", in: "query", required: false, schema: { type: "string", example: "DI Yogyakarta" } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", default: 50, example: 50 } },
      ]),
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
      "/v1/schools": restOp("REST: cari sekolah (q, province_code, regency_code, stage, status, page, limit) via Self-Host/Edge", "Search result"),
      "/v1/schools/nearby": restOp("REST: sekolah terdekat radius GPS (lat, lng, radius) via Self-Host/Edge", "Nearby result"),
      "/v1/wilayah/districts": restOp("REST: daftar kecamatan per kab/kota (?regency_code=) via Self-Host/Edge", "Array kecamatan"),
      "/v1/postal": restOp("REST: cari kode pos (?q=, limit=) via Self-Host/Edge", "Postal search"),
      "/v1/quality": restOp("REST: laporan quality-report via Self-Host/Edge", "Quality report"),
      "/v1/changelog": restOp("REST: changelog snapshot via Self-Host/Edge", "Changelog"),
      "/v1/health": restOp("REST: status server Self-Host/Edge", "Health status"),
      "/v1/schools/{npsn}": restOp("REST: detail satu sekolah by NPSN via Self-Host/Edge", "School detail", [
        { name: "npsn", in: "path", required: true, schema: { type: "string", pattern: "^[A-Za-z0-9]{8}$", example: "20228801" } },
      ]),
      "/v1/wilayah/provinces": restOp("REST: daftar provinsi (?scope=schools) via Self-Host/Edge", "Province list", [
        { name: "scope", in: "query", required: false, schema: { type: "string", example: "schools" } },
      ]),
      "/v1/wilayah/regencies": restOp("REST: daftar kab/kota (?province_code=, by=) via Self-Host/Edge", "Regency list", [
        { name: "province_code", in: "query", required: false, schema: { type: "string", example: "020000" } },
        { name: "by", in: "query", required: false, schema: { type: "string", enum: ["dapodik", "kemendagri"], default: "dapodik" } },
      ]),
      "/v1/wilayah/search": restOp("REST: cari wilayah (?q=, level=, limit=) via Self-Host/Edge", "Wilayah search", [
        { name: "q", in: "query", required: false, schema: { type: "string", example: "depok" } },
        { name: "level", in: "query", required: false, schema: { type: "string", enum: ["all", "province", "regency", "district"], default: "all" } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", default: 20, example: 20 } },
      ]),
      "/v1/wilayah/crosswalk": restOp("REST: kamus kode Dapodik/Kemendagri/BPS via Self-Host/Edge", "Crosswalk object"),
      "/v1/universities/{code}": restOp("REST: detail satu kampus by kode PT via Self-Host/Edge", "University detail", [
        { name: "code", in: "path", required: true, schema: { type: "string", example: "001001" } },
      ]),
      "/v1/wilayah/villages": restOp("REST: desa by kecamatan/kab (?kecamatan=, ?regency=) via Self-Host/Edge", "Village list", [
        { name: "kecamatan", in: "query", required: false, schema: { type: "string", example: "327606" } },
        { name: "regency", in: "query", required: false, schema: { type: "string", example: "3276" } },
      ]),
      "/v1/postal/{code}": restOp("REST: detail satu kode pos 5 digit via Self-Host/Edge", "Postal detail", [
        { name: "code", in: "path", required: true, schema: { type: "string", pattern: "^\\d{5}$", example: "16452" } },
      ]),
      "/v1/geojson/provinces": restOp("REST: FeatureCollection 38 provinsi via Self-Host/Edge", "GeoJSON FeatureCollection"),
      "/v1/geojson/provinsi/{dagri_code}": restOp("REST: poligon 1 provinsi by kode Kemendagri via Self-Host/Edge", "GeoJSON Feature", [
        { name: "dagri_code", in: "path", required: true, schema: { type: "string", example: "32" } },
      ]),
      "/v1/geojson/kabupaten/{dagri_code}": restOp("REST: poligon kab/kota 1 provinsi via Self-Host/Edge", "GeoJSON FeatureCollection", [
        { name: "dagri_code", in: "path", required: true, schema: { type: "string", example: "32" } },
      ]),
      "/v1/diff": restOp("REST: diff-latest snapshot via Self-Host/Edge", "Diff object"),
      "/v1/analytics/national": restOp("REST: analitik nasional via Self-Host/Edge", "National analytics"),
      "/v1/analytics/rankings": restOp("REST: peringkat provinsi/kab via Self-Host/Edge", "Rankings JSON"),
      "/v1/analytics/province/{code}": restOp("REST: analitik 1 provinsi + breakdown kab via Self-Host/Edge", "Province analytics", [
        { name: "code", in: "path", required: true, schema: { type: "string", example: "020000" } },
      ]),
      "/v1/meta.json": { get: { summary: "Manifest modul sekolah (totals, endpoints, shards, releases)", responses: { "200": { description: "JSON meta" } } } },
      "/v1/anomalies-sample.json": { get: { summary: "Sampel 100 anomali data untuk debugging kualitas", responses: { "200": { description: "JSON anomalies" } } } },
      "/v1/db-meta.json": { get: { summary: "Manifest ekspor database (SQL seed, SQLite FTS5, checksums)", responses: { "200": { description: "JSON db meta" } } } },
      "/v1/badges/schools.json": { get: { summary: "Badge Shields.io hitung sekolah valid", responses: { "200": { description: "Shields badge JSON" } } } },
      "/v1/badges/wilayah.json": { get: { summary: "Badge Shields.io hitung wilayah", responses: { "200": { description: "Shields badge JSON" } } } },
      "/v1/badges/quality.json": { get: { summary: "Badge Shields.io status kualitas global", responses: { "200": { description: "Shields badge JSON" } } } },
      "/v1/search/tokens/{prefix2}.json": {
        get: {
          summary: "Shard routing token 2 huruf ke daftar kab/kota (top 20)",
          parameters: [{ name: "prefix2", in: "path", required: true, schema: { type: "string", example: "ha" } }],
          responses: { "200": { description: "Key-value map token -> regency codes" } },
        },
      },
      "/v1/wilayah/provinces.json": { get: { summary: "Daftar provinsi versi shard sekolah (dengan school_count)", responses: { "200": { description: "Array provinsi" } } } },
      "/v1/wilayah/regencies/{province_code}.json": {
        get: {
          summary: "Daftar kab/kota per provinsi versi shard sekolah",
          parameters: [{ name: "province_code", in: "path", required: true, schema: { type: "string", example: "020000" } }],
          responses: { "200": { description: "Array kabupaten/kota" } },
        },
      },
      "/v1/wilayah/districts/{regency_code}.json": {
        get: {
          summary: "Daftar kecamatan per kab/kota versi shard sekolah",
          parameters: [{ name: "regency_code", in: "path", required: true, schema: { type: "string", example: "026600" } }],
          responses: { "200": { description: "Array kecamatan" } },
        },
      },
      "/v1/wilayah/national/regencies-all.json": { get: { summary: "Daftar nasional 514 kab/kota (Dapodik + Kemendagri + BPS + geo)", responses: { "200": { description: "Array kabupaten/kota" } } } },
      "/v1/wilayah/national/regencies/{province_dapodik_code}.json": {
        get: {
          summary: "Daftar kab/kota per provinsi nasional (kunci Dapodik)",
          parameters: [{ name: "province_dapodik_code", in: "path", required: true, schema: { type: "string", example: "020000" } }],
          responses: { "200": { description: "Array kabupaten/kota" } },
        },
      },
      "/v1/referensi/bentuk-pendidikan.json": { get: { summary: "Referensi bentuk pendidikan nasional", responses: { "200": { description: "Array bentuk pendidikan" } } } },
      "/v1/universities/provinces.json": { get: { summary: "Daftar provinsi kampus (nama, slug, total)", responses: { "200": { description: "Array provinsi kampus" } } } },
      "/v1/universities/by-province/{province_slug}.json": {
        get: {
          summary: "Daftar kampus per provinsi (slug dari provinces.json)",
          parameters: [{ name: "province_slug", in: "path", required: true, schema: { type: "string", example: "jawa-barat" } }],
          responses: { "200": { description: "Objek provinsi beserta array kampus" } },
        },
      },
      "/sdk/iki-api.d.ts": { get: { summary: "TypeScript definitions untuk ESM SDK", responses: { "200": { description: "TypeScript definitions" } } } },
      "/openapi.json": { get: { summary: "Spesifikasi OpenAPI 3.1 IkiApi (dokumen ini)", responses: { "200": { description: "OpenAPI spec" } } } },
    },
    "x-generated-at": catalog?.generated_at || buildTimestamp(),
  };
}

// "iki" dalam aksara Jawa: ꦲ (HA) + ꦶ (wulu/i) + ꦏ (KA) + ꦶ (wulu/i) = ꦲꦶꦏꦶ.
// Iki = "ini" (Bhs. Jawa) + API = antarmuka tarik data.
const AKSARA_IKI = "ꦲꦶꦏꦶ";
const ICON_FONT_STACK = "'Javanese Text','Noto Sans Javanese','Noto Serif Javanese',sans-serif";

function buildIconSvg(kind) {
  // Maskable + apple wajib full-bleed (tanpa transparan); glyph di zona aman tengah 66%.
  // Apple merender sudut transparan jadi hitam, jadi apple = kotak penuh radius 0.
  const fullBleed = kind === "maskable" || kind === "apple";
  const fontSize = kind === "favicon" ? 30 : kind === "maskable" ? 150 : 200;
  const size = kind === "favicon" ? 64 : 512;
  const vb = kind === "favicon" ? "0 0 64 64" : "0 0 512 512";
  const radius = kind === "favicon" ? 14 : fullBleed ? 0 : 112;
  const stripeH = kind === "favicon" ? 8 : kind === "maskable" ? 0 : 64;
  const stripe = stripeH > 0
    ? `<rect x="0" y="${size - stripeH}" width="${size}" height="${stripeH}" fill="#FFFFFF" opacity="0.92"/>`
    : `<rect x="0" y="${size * 0.78}" width="${size}" height="${size * 0.08}" fill="#FFFFFF" opacity="0.92"/>`;
  // Stripe di-clip ke rounded rect: tanpa ini strip putih keluar dari sudut ikon.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${vb}" role="img" aria-label="IkiApi: iki berarti ini, API penarik data Indonesia">` +
    `<defs><clipPath id="ikiclip"><rect x="0" y="0" width="${size}" height="${size}" rx="${radius}"/></clipPath></defs>` +
    `<g clip-path="url(#ikiclip)"><rect x="0" y="0" width="${size}" height="${size}" fill="#B91C1C"/>${stripe}</g>` +
    `<text x="50%" y="${kind === "favicon" ? "58%" : "52%"}" text-anchor="middle" dominant-baseline="middle" font-family="${ICON_FONT_STACK}" font-size="${fontSize}" font-weight="700" fill="#FFFFFF">${AKSARA_IKI}</text>` +
    `</svg>`;
}

function buildWebManifest(hasPng = false) {
  // PNG diutamakan bila ada (instalasi PWA + iOS mengabaikan SVG).
  const icons = hasPng
    ? [
        { src: "./icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "./icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "./icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        { src: "./favicon.svg", sizes: "any", type: "image/svg+xml" },
      ]
    : [
        { src: "./favicon.svg", sizes: "any", type: "image/svg+xml" },
        { src: "./icon-192.svg", sizes: "192x192", type: "image/svg+xml" },
        { src: "./icon-512.svg", sizes: "512x512", type: "image/svg+xml" },
        { src: "./icon-maskable.svg", sizes: "512x512", type: "image/svg+xml", purpose: "maskable" },
        { src: "./apple-touch-icon.svg", sizes: "180x180", type: "image/svg+xml" },
      ];
  return {
    name: "IkiApi: Pangkalan Data Indonesia (Sekolah, Wilayah, Desa, Peta, Analitik)",
    short_name: "IkiApi",
    description: "Pangkalan data terbuka Indonesia: 561rb sekolah, 38 provinsi, 83rb desa, 4.303 kampus, kode pos, 552 GeoJSON, analitik. File JSON statis, offline-ready.",
    id: "./",
    start_url: "./",
    scope: "./",
    display: "standalone",
    background_color: "#0d1117",
    theme_color: "#0d1117",
    lang: "id",
    icons,
  };
}

function buildServiceWorker(versionStamp, hasPng = false) {
  const pngAssets = hasPng
    ? `,
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png"`
    : "";
  return `const CACHE_NAME = "iki-api-studio-${versionStamp}";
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
  "./favicon.svg"${pngAssets},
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
`;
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

  const catalog = await readJsonLenient(path.join(distDir, "v1", "catalog.json"), null, logger);
  const openApiSpec = buildOpenApiSpec(catalog, pagesBaseUrl);

  // SVG dulu (sumber render PNG), lalu PNG bila resvg terinstal.
  // Tanpa npm ci: lanjut SVG-only agar build inti tetap zero-dependency.
  await atomicWriteFile(path.join(distDir, "favicon.svg"), buildIconSvg("favicon"));
  await atomicWriteFile(path.join(distDir, "icon-192.svg"), buildIconSvg("icon"));
  await atomicWriteFile(path.join(distDir, "icon-512.svg"), buildIconSvg("icon"));
  await atomicWriteFile(path.join(distDir, "icon-maskable.svg"), buildIconSvg("maskable"));
  await atomicWriteFile(path.join(distDir, "apple-touch-icon.svg"), buildIconSvg("apple"));
  let pngFiles = [];
  try {
    const { buildPngIcons } = await import("../../scripts/build-icons.mjs");
    ({ files: pngFiles } = await buildPngIcons({ distDir, logger: logger ? logger.child("icons") : null }));
  } catch (err) {
    logger?.warn(`Ikon PNG dilewati (${err.code === "ERR_MODULE_NOT_FOUND" ? "jalankan npm ci untuk @resvg/resvg-js" : err.message}). Lanjut SVG-only.`);
  }
  const hasPng = pngFiles.length > 0;

  const { files: pageFiles } = await buildSitePages({ distDir, repoSlug, pagesBaseUrl, hasPng });
  const manifest = buildWebManifest(hasPng);
  const versionStamp = (catalog?.generated_at || buildTimestamp()).replace(/[^0-9]/g, "").slice(0, 12);
  const swCode = buildServiceWorker(versionStamp, hasPng);

  await writeJsonAtomic(path.join(distDir, "openapi.json"), openApiSpec, { pretty: true });
  await writeJsonAtomic(path.join(distDir, "manifest.webmanifest"), manifest, { pretty: true });
  await atomicWriteFile(path.join(distDir, "sw.js"), swCode);
  await atomicWriteFile(path.join(distDir, ".nojekyll"), "");
  await atomicWriteFile(path.join(distDir, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${pagesBaseUrl}/sitemap.xml\n`);

  logger?.info(`IkiApi multi-halaman PWA (9 halaman + 404/offline, openapi.json, manifest.webmanifest, sw.js, ikon aksara Jawa${hasPng ? " + PNG" : " SVG-only"}) selesai dibuat.`);
  return {
    files: [...pageFiles, ...pngFiles, "openapi.json", "manifest.webmanifest", "sw.js", ".nojekyll", "favicon.svg", "icon-192.svg", "icon-512.svg", "icon-maskable.svg", "apple-touch-icon.svg", "robots.txt"],
  };
}
