import http from "node:http";
import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
// strictDecimal dipakai bersama dari SDK agar validasi angka tidak drift antar salinan.
import { createIkiApiClient, IkiApiError, strictDecimal } from "../sdk/iki-api.mjs";

function createLocalFsFetch(distDir) {
  const rootResolved = path.resolve(distDir);
  return async (urlStr) => {
    // Buang query/fragment, cocokkan skema tak-peka huruf, dan kupas slash
    // depan ganda agar "//v1/x" tetap di dalam root (bukan 403 absolut).
    const noFrag = String(urlStr).split(/[?#]/, 1)[0];
    const cleanRel = noFrag.replace(/^https?:\/\/[^/]+\/?/i, "").replace(/^\/+/, "");
    const safeRel = path.normalize(cleanRel).replace(/^(\.\.(?:[/\\]|$))+/, "");
    const fullPath = path.resolve(rootResolved, safeRel);
    if (!fullPath.startsWith(rootResolved + path.sep) && fullPath !== rootResolved) {
      return { ok: false, status: 403, json: async () => ({ error: "Forbidden path" }) };
    }
    try {
      const text = await readFile(fullPath, "utf8");
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(text),
      };
    } catch (err) {
      if (err && (err.code === "ENOENT" || err.code === "EISDIR")) {
        return { ok: false, status: 404, json: async () => ({ error: "Not found" }) };
      }
      throw err;
    }
  };
}

export class SlidingWindowLimiter {
  constructor({ windowMs = 60000, maxRequests = 120 } = {}) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.buckets = new Map();
  }

  check(ip) {
    if (this.maxRequests <= 0) return { allowed: true, remaining: Infinity };
    const now = Date.now();
    const cutoff = now - this.windowMs;
    let timestamps = this.buckets.get(ip) || [];
    timestamps = timestamps.filter((t) => t > cutoff);

    if (timestamps.length >= this.maxRequests) {
      this.buckets.set(ip, timestamps);
      // Tunggu riil = sisa umur jendela hit tertua, bukan window penuh.
      const oldest = timestamps[0] ?? now;
      return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)) };
    }

    timestamps.push(now);
    this.buckets.set(ip, timestamps);
    if (this.buckets.size > 5000) {
      this.evictStaleBucket(now);
    }
    return { allowed: true, remaining: this.maxRequests - timestamps.length };
  }

  // Hapus bucket yang SELURUH hit-nya kedaluwarsa dulu. Fallback key tertua
  // hanya bila semua aktif; tanpa ini penyerang aktif justru di-reset kuotanya.
  evictStaleBucket(now = Date.now()) {
    const cutoff = now - this.windowMs;
    // Pindaian dibatasi 64 entri: saat peta penuh tiap request memicu evict
    // sehingga pindaian penuh O(5000) menjadi pajak CPU per-request di serangan.
    let scanned = 0;
    for (const [key, stamps] of this.buckets) {
      if (!Array.isArray(stamps) || stamps.length === 0 || stamps[stamps.length - 1] <= cutoff) {
        this.buckets.delete(key);
        return;
      }
      scanned += 1;
      if (scanned >= 64) break;
    }
    const oldestKey = this.buckets.keys().next().value;
    if (oldestKey !== undefined) this.buckets.delete(oldestKey);
  }
}

// X-Forwarded-For hanya dipercaya dari proxy lokal/Jaringan privat.
// Klien internet (IP soket publik) yang mengirim XFF palsu tidak bisa
// memutar bucket rate-limit; tanpa ini limit mudah dilewati via curl.
function isPrivateOrLoopbackIp(ip) {
  const v = String(ip || "").replace(/^::ffff:/i, "").toLowerCase();
  if (v === "::1" || v === "localhost") return true;
  const parts = v.split(".").map((x) => Number.parseInt(x, 10));
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 127) return true;
    return false;
  }
  return v.startsWith("fc") || v.startsWith("fd") || v === "::1";
}

// Logger parsial ({error} saja) tidak boleh crash server: method yang hilang
// menjadi no-op. Tanpa ini logger?.warn/info melempar TypeError tepat saat
// error perlu dicatat (bahkan saat boot di startIkiApiServer).
function normalizeLogger(logger) {
  const noop = () => {};
  const pick = (name) =>
    logger && typeof logger[name] === "function" ? logger[name].bind(logger) : noop;
  return { info: pick("info"), warn: pick("warn"), error: pick("error") };
}

export function resolveClientIp(req) {
  const socketIp = req.socket?.remoteAddress || "unknown";
  // Proksi penambah (append) menaruh IP asli di paling kanan; entri pertama
  // bisa dipalsukan klien ("spoof, real-ip") untuk memutar bucket limit.
  const parts = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
  let xff = parts.length ? parts[parts.length - 1] : "";
  // Kupas port eksplisit agar tiap koneksi tidak jadi bucket sendiri.
  const v4port = xff.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (v4port) xff = v4port[1];
  const v6port = xff.match(/^\[([^\]]+)\]:\d+$/);
  if (v6port) xff = v6port[1];
  if (xff && isPrivateOrLoopbackIp(socketIp)) return xff;
  return socketIp;
}

// Query boolean longgar: "?has_coordinates=1/True/yes" ikut dihitung true.
// Samakan dengan edge; tanpa ini hanya string persis "true" yang aktif.
function isTruthyParam(value) {
  const v = String(value || "").trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

// Nilai ?by= yang berarti shard kemendagri; "dagri" adalah alias resmi SDK
// (getRegencies) yang dulu jatuh diam-diam ke dapodik di REST.
function isKemendagriBy(value) {
  const v = String(value || "").trim().toLowerCase();
  return v === "kemendagri" || v === "dagri";
}

export function safeKeyEqual(provided, expected) {
  const a = String(provided || "");
  const b = String(expected || "");
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

function sendJson(req, res, statusCode, payload, { cacheSeconds = 300 } = {}) {
  // Soket mati di tengah jalan tidak boleh melempar (mematikan proses).
  if (!res || res.destroyed || res.writableEnded) return;
  const body = JSON.stringify(payload);
  const etag = `"${crypto.createHash("sha1").update(body).digest("hex").slice(0, 16)}"`;

  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": statusCode === 200 ? `public, max-age=${cacheSeconds}` : "no-store",
    ETag: etag,
  };

  try {
    if (statusCode === 200 && req.headers["if-none-match"] === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }

    res.writeHead(statusCode, headers);
    res.end(body);
  } catch {
    // Soket ditutup klien saat menulis: abaikan, server tetap hidup.
  }
}

export function createIkiApiServer({
  distDir,
  apiKey = "",
  rateLimitPerMinute = 120,
  logger = null,
} = {}) {
  if (!distDir) {
    throw new Error("distDir wajib diisi untuk createIkiApiServer.");
  }

  const log = normalizeLogger(logger);
  const startedAt = Date.now();
  const client = createIkiApiClient({
    baseUrl: "http://local.dist",
    fetchImpl: createLocalFsFetch(distDir),
    maxCacheEntries: 300,
  });
  const limiter = new SlidingWindowLimiter({
    windowMs: 60000,
    maxRequests: rateLimitPerMinute,
  });

  const server = http.createServer(async (req, res) => {
    if (typeof res.on === "function") res.on("error", () => {});
    if (typeof res.on === "function") {
      const accMethod = req.method || "GET";
      const accPath = String(req.url || "/").split("?", 1)[0].slice(0, 200) || "/";
      res.on("finish", () => {
        try {
          log.info(`${accMethod} ${accPath} -> ${res.statusCode}`);
        } catch {
          // abaikan, logging tidak boleh crash request
        }
      });
    }
    if (req.method === "OPTIONS") {
      try {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key",
          "Access-Control-Max-Age": "86400",
        });
        res.end();
      } catch {
        // abaikan, lihat sendJson
      }
      return;
    }

    if (req.method !== "GET") {
      try {
        res.setHeader("Allow", "GET, OPTIONS");
      } catch {
        // abaikan, lihat sendJson
      }
      sendJson(req, res, 405, { ok: false, error: "Method Not Allowed. Hanya GET didukung." });
      return;
    }

    const clientIp = resolveClientIp(req);

    const rl = limiter.check(clientIp);
    if (!rl.allowed) {
      try {
        res.setHeader("Retry-After", String(rl.retryAfterSec));
      } catch {
        return;
      }
      sendJson(req, res, 429, {
        ok: false,
        error: "Terlalu banyak request. Coba lagi sebentar.",
      });
      return;
    }

    let url;
    try {
      const rawTarget = String(req.url || "/");
      // Target "//v1/x" ditafsir URL sebagai host "v1" bila langsung
      // di-resolve; normalkan slash depan ganda agar tetap path origin-form.
      const safeTarget = rawTarget.startsWith("http") ? rawTarget : rawTarget.replace(/^\/{2,}/, "/");
      url = new URL(safeTarget, "http://localhost");
    } catch {
      sendJson(req, res, 400, { ok: false, error: "URL request tidak valid." });
      return;
    }
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const params = url.searchParams;

    // Optional API key protection (skip for / and /v1/health)
    if (apiKey && pathname !== "/" && pathname !== "/v1/health") {
      const headerKey = String(req.headers["x-api-key"] || "").trim();
      const authHeader = String(req.headers.authorization || "");
      const bearerKey = authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : "";
      if (!safeKeyEqual(headerKey, apiKey) && !safeKeyEqual(bearerKey, apiKey)) {
        sendJson(req, res, 401, {
          ok: false,
          error: "Unauthorized. Sertakan header X-API-Key atau Authorization: Bearer <key>.",
        });
        return;
      }
    }

    try {
      if (pathname === "/" || pathname === "/v1/health") {
        const catalog = await client.getCatalog().catch(() => null);
        sendJson(
          req,
          res,
          200,
          {
            ok: true,
            service: "IkiApi Self-Hosted REST API",
            version: "1.2.0",
            uptime_sec: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
            maintainer: "RizukiDesz (https://www.rizuku.my.id/)",
            dataset_generated_at: catalog?.generated_at || null,
            endpoints: [
              "GET /v1/health",
              "GET /v1/schools?q=&province_code=&regency_code=&district_code=&stage=&status=&accreditation=&has_coordinates=&page=&limit=",
              "GET /v1/schools/nearby?lat=&lng=&radius=5&stage=&status=&accreditation=&limit=30",
              "GET /v1/schools/:npsn",
              "GET /v1/wilayah/provinces",
              "GET /v1/wilayah/regencies?province_code=&by=dapodik|kemendagri",
              "GET /v1/wilayah/districts?regency_code=",
              "GET /v1/wilayah/search?q=&level=all|province|regency|district&limit=20",
              "GET /v1/wilayah/crosswalk",
              "GET /v1/universities?q=&province=&limit=50",
              "GET /v1/universities/:code",
              "GET /v1/wilayah/villages?kecamatan={kode6}",
              "GET /v1/wilayah/villages?regency={kode4}",
              "GET /v1/postal/:code",
              "GET /v1/postal?q=&limit=20",
              "GET /v1/geojson/provinces",
              "GET /v1/geojson/provinsi/:dagriCode",
              "GET /v1/geojson/kabupaten/:dagriCode",
              "GET /v1/quality",
              "GET /v1/diff",
              "GET /v1/changelog",
              "GET /v1/analytics/national",
              "GET /v1/analytics/rankings",
              "GET /v1/analytics/province/:code",
              "GET /openapi.json",
            ],
          },
          { cacheSeconds: 10 }
        );
        return;
      }

      if (pathname === "/openapi.json") {
        const spec = await client.fetchJson("/openapi.json");
        sendJson(req, res, 200, spec);
        return;
      }

      if (pathname === "/v1/schools/nearby") {
        const lat = strictDecimal(params.get("lat"));
        const lng = strictDecimal(params.get("lng"));
        if (!params.has("lat") || !params.has("lng") || !Number.isFinite(lat) || !Number.isFinite(lng)) {
          sendJson(req, res, 400, {
            ok: false,
            error: "Parameter 'lat' dan 'lng' wajib numerik. Contoh: ?lat=-6.3951&lng=106.8146&radius=5",
          });
          return;
        }
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          sendJson(req, res, 400, {
            ok: false,
            error: "Parameter 'lat' harus -90..90 dan 'lng' -180..180.",
          });
          return;
        }
        const result = await client.findNearbySchools({
          lat,
          lng,
          radiusKm: params.get("radius") || params.get("radius_km") || 5,
          stage: params.get("stage") || params.get("grade") || "",
          status: params.get("status") || "",
          accreditation: params.get("accreditation") || "",
          limit: params.get("limit") || 30,
        });
        sendJson(req, res, 200, result);
        return;
      }

      if (pathname === "/v1/schools") {
        const result = await client.searchSchools({
          q: params.get("q") || params.get("name") || params.get("keyword") || "",
          npsn: params.get("npsn") || "",
          provinceCode: params.get("province_code") || "",
          regencyCode: params.get("regency_code") || "",
          districtCode: params.get("district_code") || "",
          stage: params.get("stage") || params.get("grade") || "",
          status: params.get("status") || "",
          accreditation: params.get("accreditation") || "",
          hasCoordinates: isTruthyParam(params.get("has_coordinates")),
          page: params.get("page") || 1,
          limit: params.get("limit") || 20,
        });
        sendJson(req, res, 200, result);
        return;
      }

      const schoolMatch = pathname.match(/^\/v1\/schools\/([A-Za-z0-9]{8})$/);
      if (schoolMatch) {
        const school = await client.getSchoolByNpsn(schoolMatch[1]);
        if (!school) {
          sendJson(req, res, 404, { ok: false, error: `Sekolah dengan NPSN ${schoolMatch[1]} tidak ditemukan.` });
          return;
        }
        sendJson(req, res, 200, { ok: true, data: school });
        return;
      }

      if (pathname === "/v1/wilayah/provinces") {
        const national = params.get("scope") !== "schools";
        const data = await client.getProvinces({ national });
        sendJson(req, res, 200, { ok: true, total: data.length, data });
        return;
      }

      if (pathname === "/v1/wilayah/regencies") {
        const provCode = params.get("province_code") || "";
        const by = isKemendagriBy(params.get("by")) ? "kemendagri" : "dapodik";
        const data = await client.getRegencies(provCode || undefined, { by });
        sendJson(req, res, 200, { ok: true, total: data.length, data });
        return;
      }

      if (pathname === "/v1/wilayah/districts") {
        const regCode = params.get("regency_code") || "";
        if (!regCode.trim()) {
          sendJson(req, res, 400, { ok: false, error: "Parameter 'regency_code' wajib diisi." });
          return;
        }
        const data = await client.getDistricts(regCode);
        sendJson(req, res, 200, { ok: true, total: data.length, data });
        return;
      }

      if (pathname === "/v1/wilayah/search") {
        const q = params.get("q") || "";
        const level = params.get("level") || "all";
        const limit = params.get("limit") || 20;
        const data = await client.searchWilayah(q, { level, limit });
        sendJson(req, res, 200, { ok: true, total: data.length, data });
        return;
      }

      if (pathname === "/v1/wilayah/crosswalk") {
        const data = await client.getCrosswalk();
        sendJson(req, res, 200, { ok: true, data });
        return;
      }

      if (pathname === "/v1/postal") {
        const q = params.get("q") || "";
        const limit = params.get("limit") || 20;
        const data = await client.searchPostalCodes(q, { limit });
        sendJson(req, res, 200, { ok: true, total: data.length, data });
        return;
      }

      if (pathname === "/v1/universities") {
        const data = await client.searchUniversities(params.get("q") || "", {
          province: params.get("province") || "",
          limit: params.get("limit") || 50,
        });
        sendJson(req, res, 200, data);
        return;
      }

      const uniMatch = pathname.match(/^\/v1\/universities\/([A-Za-z0-9_%-]+)$/);
      if (uniMatch) {
        let uniCode;
        try {
          uniCode = decodeURIComponent(uniMatch[1]);
        } catch {
          // Persen mentah (%E0%A4%A) bukan 500: kode tidak valid.
          sendJson(req, res, 404, { ok: false, error: "Perguruan tinggi tidak ditemukan." });
          return;
        }
        const data = await client.getUniversityByCode(uniCode);
        if (!data) {
          sendJson(req, res, 404, { ok: false, error: "Perguruan tinggi tidak ditemukan." });
          return;
        }
        sendJson(req, res, 200, { ok: true, data });
        return;
      }

      if (pathname === "/v1/wilayah/villages") {
        // Cabang dicek dari nilai mentah (param berisi-spasi tetap "ada" lalu 400),
        // nilai yang dipakai sudah dipangkas agar "?kecamatan=%20360101%20" cocok.
        const kecRaw = String(params.get("kecamatan") || params.get("kecamatan_code") || "");
        const regRaw = String(params.get("regency") || params.get("regency_code") || "");
        const kec = kecRaw.trim();
        const reg = regRaw.trim();
        if (kecRaw) {
          // Kode tanpa digit melempar di SDK; tanpa guard ini jadi 500.
          const regPart = kec.replace(/\D+/g, "").slice(0, 4);
          if (!regPart) {
            sendJson(req, res, 400, { ok: false, error: "Parameter 'kecamatan' harus kode numerik." });
            return;
          }
          const data = await client.getVillagesByRegency(regPart);
          const dist = (data.districts || []).find((d) => d.kemendagri_code === kec) || null;
          sendJson(req, res, 200, { ok: true, total: dist ? dist.village_count : 0, data: dist ? dist.villages : [] });
          return;
        }
        if (regRaw) {
          if (!reg.replace(/\D+/g, "")) {
            sendJson(req, res, 400, { ok: false, error: "Parameter 'regency' harus kode numerik." });
            return;
          }
          const data = await client.getVillagesByRegency(reg);
          sendJson(req, res, 200, { ok: true, total: data.total_villages, data });
          return;
        }
        const index = await client.getVillageIndex();
        sendJson(req, res, 200, { ok: true, data: index });
        return;
      }

      const postalMatch = pathname.match(/^\/v1\/postal\/(\d{5})$/);
      if (postalMatch) {
        const data = await client.getPostalCode(postalMatch[1]);
        if (!data) {
          sendJson(req, res, 404, { ok: false, error: `Kode pos ${postalMatch[1]} tidak ditemukan.` });
          return;
        }
        sendJson(req, res, 200, { ok: true, data });
        return;
      }

      if (pathname === "/v1/geojson/provinces") {
        const data = await client.getProvinceGeoJson();
        sendJson(req, res, 200, data);
        return;
      }

      const geoProvMatch = pathname.match(/^\/v1\/geojson\/provinsi\/([A-Za-z0-9_-]+)$/);
      if (geoProvMatch) {
        const data = await client.getProvinceGeoJson(geoProvMatch[1]);
        sendJson(req, res, 200, data);
        return;
      }

      const geoKabMatch = pathname.match(/^\/v1\/geojson\/kabupaten\/([A-Za-z0-9_-]+)$/);
      if (geoKabMatch) {
        const data = await client.getRegencyGeoJson(geoKabMatch[1]);
        sendJson(req, res, 200, data);
        return;
      }

      if (pathname === "/v1/quality") {
        const data = await client.getQualityReport();
        sendJson(req, res, 200, { ok: true, data });
        return;
      }

      if (pathname === "/v1/diff") {
        const data = await client.getDiffLatest();
        sendJson(req, res, 200, { ok: true, data });
        return;
      }

      if (pathname === "/v1/changelog") {
        const data = await client.getChangelog();
        sendJson(req, res, 200, { ok: true, data });
        return;
      }

      if (pathname === "/v1/analytics/national") {
        const data = await client.getNationalAnalytics();
        sendJson(req, res, 200, { ok: true, data });
        return;
      }

      if (pathname === "/v1/analytics/rankings") {
        const data = await client.getRankings();
        sendJson(req, res, 200, { ok: true, data });
        return;
      }

      const analyticsProvMatch = pathname.match(/^\/v1\/analytics\/province\/([A-Za-z0-9_-]+)$/);
      if (analyticsProvMatch) {
        const data = await client.getProvinceAnalytics(analyticsProvMatch[1]);
        sendJson(req, res, 200, { ok: true, data });
        return;
      }

      // Pangkas gema path agar URL 9KB tidak dipantulkan utuh (respons/log bengkak).
      const shortPath = pathname.length > 200 ? `${pathname.slice(0, 200)}…` : pathname;
      sendJson(req, res, 404, { ok: false, error: `Endpoint tidak ditemukan: ${shortPath}` });
    } catch (err) {
      if (err instanceof IkiApiError && err.status === 404) {
        sendJson(req, res, 404, { ok: false, error: "Resource tidak ditemukan di dist/v1." });
        return;
      }
      const logPath = pathname.length > 200 ? `${pathname.slice(0, 200)}…` : pathname;
      // Stack + cause dicatat agar 500 bisa ditelusuri; respons tetap generik.
      const causeInfo = err && err.cause ? ` | cause: ${err.cause?.stack || err.cause?.message || err.cause}` : "";
      log.error(`API error pada ${logPath}: ${err?.stack || err?.message || err}${causeInfo}`);
      sendJson(req, res, 500, { ok: false, error: "Internal server error." });
    }
  });

  // Slow-loris: pengirim header/body tetesan diputus eksplisit, tidak
  // mengandalkan default Node (60 dtk header / 300 dtk request).
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;

  return { server, client };
}

export async function startIkiApiServer({
  distDir,
  host = "127.0.0.1",
  port = 8787,
  apiKey = "",
  rateLimitPerMinute = 120,
  logger = null,
} = {}) {
  const log = normalizeLogger(logger);
  const { server } = createIkiApiServer({ distDir, apiKey, rateLimitPerMinute, logger: log });
  // Handler persisten: error socket runtime (ECONNRESET dsb.) tidak boleh crash server.
  server.on("error", (err) => log.error(`Server error: ${err.message}`));
  server.on("clientError", (err, socket) => {
    try {
      socket.end("HTTP/1.1 400 Bad Request\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    } catch { /* abaikan */ }
    log.warn(`Client error: ${err.message}`);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  log.info(`IkiApi REST API aktif di http://${host}:${actualPort} (dist=${distDir})`);
  return { server, host, port: actualPort };
}
