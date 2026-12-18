// strictDecimal dipakai bersama dari SDK agar validasi angka tidak drift antar salinan.
import { createIkiApiClient, IkiApiError, strictDecimal } from "../src/sdk/iki-api.mjs";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function jsonResponse(payload, status = 200, ttlSec = 1800, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status === 200 ? `public, max-age=${ttlSec}, s-maxage=${ttlSec}` : "no-store",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function createEdgeCachedFetch(ttlSec = 3600) {
  return async (urlStr, init = {}) => {
    if (typeof caches === "undefined" || !caches.default) {
      return fetch(urlStr, init);
    }
    const cacheKey = new Request(urlStr, { method: "GET" });
    const cached = await caches.default.match(cacheKey).catch(() => null);
    if (cached) return cached;

    const upstream = await fetch(urlStr, init);
    if (upstream.ok) {
      const toCache = new Response(upstream.body, upstream);
      toCache.headers.set("Cache-Control", `public, max-age=${ttlSec}`);
      // Gagal put (kuota/body besar) tidak boleh 500-kan respons yang valid.
      await caches.default.put(cacheKey, toCache.clone()).catch(() => {});
      return toCache;
    }
    return upstream;
  };
}

// Cermin helper server: boolean query longgar + alias ?by=dagri.
// Tanpa ini ?has_coordinates=1 mati dan ?by=dagri jatuh ke dapodik.
function isTruthyParam(value) {
  const v = String(value || "").trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

function isKemendagriBy(value) {
  const v = String(value || "").trim().toLowerCase();
  return v === "kemendagri" || v === "dagri";
}

// Perbandingan kunci waktu-konstan tanpa node:crypto (Workers-safe).
function safeKeyEqualEdge(provided, expected) {
  const a = String(provided || "");
  const b = String(expected || "");
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export default {
  async fetch(request, env = {}) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...CORS_HEADERS, "Access-Control-Max-Age": "86400" } });
    }
    if (request.method !== "GET") {
      return jsonResponse({ ok: false, error: "Method Not Allowed. Hanya GET didukung." }, 405, 0, { Allow: "GET, OPTIONS" });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "").replace(/^\/{2,}/, "/") || "/";
    const params = url.searchParams;
    const upstreamBase = env.IKI_UPSTREAM_URL || "https://rizuku-v2.github.io/iki-api-id";
    // "0" valid (revalidasi tiap request), negatif dijepit 0, sampah ke default.
    const parsedTtl = Number.parseInt(String(env.IKI_CACHE_TTL ?? "1800"), 10);
    const ttlSec = Number.isFinite(parsedTtl) ? Math.max(0, parsedTtl) : 1800;

    if (env.IKI_API_KEY && pathname !== "/" && pathname !== "/v1/health") {
      const headerKey = (request.headers.get("x-api-key") || "").trim();
      const authHeader = request.headers.get("authorization") || "";
      const bearerKey = authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : "";
      if (!safeKeyEqualEdge(headerKey, env.IKI_API_KEY) && !safeKeyEqualEdge(bearerKey, env.IKI_API_KEY)) {
        return jsonResponse({ ok: false, error: "Unauthorized. Sertakan header X-API-Key atau Authorization: Bearer <key>." }, 401, 0);
      }
    }

    const client = createIkiApiClient({
      baseUrl: upstreamBase,
      fetchImpl: createEdgeCachedFetch(ttlSec),
    });

    try {
      if (pathname === "/" || pathname === "/v1/health") {
        return jsonResponse({
          ok: true,
          service: "IkiApi Edge REST API (Cloudflare Workers Rp 0)",
          version: "1.2.0",
          upstream: upstreamBase,
          maintainer: "RizukiDesz (https://www.rizuku.my.id/)",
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
        });
      }

      if (pathname === "/openapi.json") {
        return jsonResponse(await client.fetchJson("/openapi.json"), 200, ttlSec);
      }

      if (pathname === "/v1/schools/nearby") {
        const lat = strictDecimal(params.get("lat"));
        const lng = strictDecimal(params.get("lng"));
        if (!params.has("lat") || !params.has("lng") || !Number.isFinite(lat) || !Number.isFinite(lng)) {
          return jsonResponse({ ok: false, error: "Parameter 'lat' dan 'lng' wajib numerik. Contoh: ?lat=-6.3951&lng=106.8146&radius=5" }, 400, 0);
        }
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          return jsonResponse({ ok: false, error: "Parameter 'lat' harus -90..90 dan 'lng' -180..180." }, 400, 0);
        }
        const data = await client.findNearbySchools({
          lat,
          lng,
          radiusKm: params.get("radius") || params.get("radius_km") || 5,
          stage: params.get("stage") || params.get("grade") || "",
          status: params.get("status") || "",
          accreditation: params.get("accreditation") || "",
          limit: params.get("limit") || 30,
        });
        return jsonResponse(data, 200, ttlSec);
      }

      if (pathname === "/v1/schools") {
        const data = await client.searchSchools({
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
        return jsonResponse(data, 200, ttlSec);
      }

      const schoolMatch = pathname.match(/^\/v1\/schools\/([A-Za-z0-9]{8})$/);
      if (schoolMatch) {
        const school = await client.getSchoolByNpsn(schoolMatch[1]);
        if (!school) return jsonResponse({ ok: false, error: `Sekolah dengan NPSN ${schoolMatch[1]} tidak ditemukan.` }, 404, 0);
        return jsonResponse({ ok: true, data: school }, 200, ttlSec);
      }

      if (pathname === "/v1/wilayah/provinces") {
        const national = params.get("scope") !== "schools";
        const data = await client.getProvinces({ national });
        return jsonResponse({ ok: true, total: data.length, data }, 200, ttlSec);
      }

      if (pathname === "/v1/wilayah/regencies") {
        const provCode = params.get("province_code") || undefined;
        const by = isKemendagriBy(params.get("by")) ? "kemendagri" : "dapodik";
        const data = await client.getRegencies(provCode, { by });
        return jsonResponse({ ok: true, total: data.length, data }, 200, ttlSec);
      }

      if (pathname === "/v1/wilayah/districts") {
        const regCode = params.get("regency_code") || "";
        if (!regCode.trim()) {
          return jsonResponse({ ok: false, error: "Parameter 'regency_code' wajib diisi." }, 400, 0);
        }
        const data = await client.getDistricts(regCode);
        return jsonResponse({ ok: true, total: data.length, data }, 200, ttlSec);
      }

      if (pathname === "/v1/wilayah/search") {
        const data = await client.searchWilayah(params.get("q") || "", {
          level: params.get("level") || "all",
          limit: params.get("limit") || 20,
        });
        return jsonResponse({ ok: true, total: data.length, data }, 200, ttlSec);
      }

      if (pathname === "/v1/wilayah/crosswalk") {
        const data = await client.getCrosswalk();
        return jsonResponse({ ok: true, data }, 200, ttlSec);
      }

      if (pathname === "/v1/postal") {
        const data = await client.searchPostalCodes(params.get("q") || "", {
          limit: params.get("limit") || 20,
        });
        return jsonResponse({ ok: true, total: data.length, data }, 200, ttlSec);
      }

      if (pathname === "/v1/universities") {
        const data = await client.searchUniversities(params.get("q") || "", {
          province: params.get("province") || "",
          limit: params.get("limit") || 50,
        });
        return jsonResponse(data, 200, ttlSec);
      }

      const uniMatch = pathname.match(/^\/v1\/universities\/([A-Za-z0-9_%-]+)$/);
      if (uniMatch) {
        let uniCode;
        try {
          uniCode = decodeURIComponent(uniMatch[1]);
        } catch {
          // Persen mentah bukan 500: kode tidak valid.
          return jsonResponse({ ok: false, error: "Perguruan tinggi tidak ditemukan." }, 404, 0);
        }
        const data = await client.getUniversityByCode(uniCode);
        if (!data) return jsonResponse({ ok: false, error: "Perguruan tinggi tidak ditemukan." }, 404, 0);
        return jsonResponse({ ok: true, data }, 200, ttlSec);
      }

      if (pathname === "/v1/wilayah/villages") {
        // Cabang dari nilai mentah (param berisi-spasi tetap "ada" lalu 400),
        // nilai yang dipakai sudah dipangkas. Cermin server.
        const kecRaw = String(params.get("kecamatan") || params.get("kecamatan_code") || "");
        const regRaw = String(params.get("regency") || params.get("regency_code") || "");
        const kec = kecRaw.trim();
        const reg = regRaw.trim();
        if (kecRaw) {
          // Kode tanpa digit melempar di SDK; tanpa guard ini jadi 500.
          const regPart = kec.replace(/\D+/g, "").slice(0, 4);
          if (!regPart) {
            return jsonResponse({ ok: false, error: "Parameter 'kecamatan' harus kode numerik." }, 400, 0);
          }
          const data = await client.getVillagesByRegency(regPart);
          const dist = (data.districts || []).find((d) => d.kemendagri_code === kec) || null;
          return jsonResponse({ ok: true, total: dist ? dist.village_count : 0, data: dist ? dist.villages : [] }, 200, ttlSec);
        }
        if (regRaw) {
          if (!reg.replace(/\D+/g, "")) {
            return jsonResponse({ ok: false, error: "Parameter 'regency' harus kode numerik." }, 400, 0);
          }
          const data = await client.getVillagesByRegency(reg);
          return jsonResponse({ ok: true, total: data.total_villages, data }, 200, ttlSec);
        }
        return jsonResponse({ ok: true, data: await client.getVillageIndex() }, 200, ttlSec);
      }

      const postalMatch = pathname.match(/^\/v1\/postal\/(\d{5})$/);
      if (postalMatch) {
        const data = await client.getPostalCode(postalMatch[1]);
        if (!data) return jsonResponse({ ok: false, error: `Kode pos ${postalMatch[1]} tidak ditemukan.` }, 404, 0);
        return jsonResponse({ ok: true, data }, 200, ttlSec);
      }

      if (pathname === "/v1/geojson/provinces") {
        return jsonResponse(await client.getProvinceGeoJson(), 200, ttlSec);
      }

      const geoProvMatch = pathname.match(/^\/v1\/geojson\/provinsi\/([A-Za-z0-9_-]+)$/);
      if (geoProvMatch) {
        return jsonResponse(await client.getProvinceGeoJson(geoProvMatch[1]), 200, ttlSec);
      }

      const geoKabMatch = pathname.match(/^\/v1\/geojson\/kabupaten\/([A-Za-z0-9_-]+)$/);
      if (geoKabMatch) {
        return jsonResponse(await client.getRegencyGeoJson(geoKabMatch[1]), 200, ttlSec);
      }

      if (pathname === "/v1/quality") {
        return jsonResponse({ ok: true, data: await client.getQualityReport() }, 200, ttlSec);
      }

      if (pathname === "/v1/diff") {
        return jsonResponse({ ok: true, data: await client.getDiffLatest() }, 200, ttlSec);
      }

      if (pathname === "/v1/changelog") {
        return jsonResponse({ ok: true, data: await client.getChangelog() }, 200, ttlSec);
      }

      if (pathname === "/v1/analytics/national") {
        return jsonResponse({ ok: true, data: await client.getNationalAnalytics() }, 200, ttlSec);
      }

      if (pathname === "/v1/analytics/rankings") {
        return jsonResponse({ ok: true, data: await client.getRankings() }, 200, ttlSec);
      }

      const analyticsProvMatch = pathname.match(/^\/v1\/analytics\/province\/([A-Za-z0-9_-]+)$/);
      if (analyticsProvMatch) {
        return jsonResponse(
          { ok: true, data: await client.getProvinceAnalytics(analyticsProvMatch[1]) },
          200,
          ttlSec
        );
      }

      const shortPath = pathname.length > 200 ? `${pathname.slice(0, 200)}…` : pathname;
      return jsonResponse({ ok: false, error: `Endpoint tidak ditemukan: ${shortPath}` }, 404, 0);
    } catch (err) {
      if (err instanceof IkiApiError && err.status === 404) {
        return jsonResponse({ ok: false, error: "Data tidak ditemukan." }, 404, 0);
      }
      // Pesan upstream bisa bocorkan URL internal; selaras server: generik + log.
      try {
        const logPath = pathname.length > 200 ? `${pathname.slice(0, 200)}…` : pathname;
        const causeInfo = err && err.cause ? ` | cause: ${err.cause?.stack || err.cause?.message || err.cause}` : "";
        console.error(`Edge error pada ${logPath}: ${err?.stack || err?.message || err}${causeInfo}`);
      } catch { /* abaikan */ }
      return jsonResponse({ ok: false, error: "Internal server error." }, 500, 0);
    }
  },
};
