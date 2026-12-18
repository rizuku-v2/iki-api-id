import path from "node:path";
import { ensureDir, writeJsonAtomic } from "../core/fs-utils.js";
import { cleanWhitespace, normalizeWilayahCode, normalizeWilayahName, slugify } from "../utils/normalizer.js";
import { buildRegencyQueryCandidates } from "./kemendikdasmen-adapter.js";

// GeoJSON valid bersarang maksimal 4 lapis (MultiPolygon); 64 murni menolak
// sarang 10k hostile (RangeError tumpukan) tanpa menyentuh data waras.
const MAX_GEOJSON_DEPTH = 64;

function extractCoordinatesPairs(geometry, acc) {
  if (!geometry || !geometry.coordinates) return;
  const walk = (node, depth) => {
    if (!Array.isArray(node) || depth > MAX_GEOJSON_DEPTH) return;
    if (
      node.length >= 2 &&
      typeof node[0] === "number" &&
      typeof node[1] === "number"
    ) {
      // NaN/Infinity hostile dulu lolos jadi bbox [null,null,null,null]
      // dengan vertex_count 1 (korup sunyi); hanya titik finite yang sah.
      if (Number.isFinite(node[0]) && Number.isFinite(node[1])) {
        acc.push([node[0], node[1]]);
      }
      return;
    }
    for (const child of node) {
      walk(child, depth + 1);
    }
  };
  walk(geometry.coordinates, 0);
}

export function computeGeometryStats(geometry) {
  const points = [];
  extractCoordinatesPairs(geometry, points);
  if (points.length === 0) {
    return { bbox: null, centroid: null, vertex_count: 0 };
  }

  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  for (const [lng, lat] of points) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const bbox = [
    Number(minLng.toFixed(6)),
    Number(minLat.toFixed(6)),
    Number(maxLng.toFixed(6)),
    Number(maxLat.toFixed(6)),
  ];
  const centroid = {
    lat: Number(((minLat + maxLat) / 2).toFixed(6)),
    lng: Number(((minLng + maxLng) / 2).toFixed(6)),
  };

  return { bbox, centroid, vertex_count: points.length };
}

export function detectRegencyType(name) {
  const lower = cleanWhitespace(name).toLowerCase();
  // "Kota" harus diikuti spasi/titik: "Kotawaringin" adalah kabupaten.
  if (/^kota[\s.]/.test(lower)) return "kota";
  return "kabupaten";
}

export function normalizeDagriCode(raw, expectedDigits = 2) {
  const digits = cleanWhitespace(raw ?? "").replace(/\D+/g, "");
  if (!digits) return null;
  if (digits.length < expectedDigits) return digits.padStart(expectedDigits, "0");
  // Kode lebih panjang dipotong: kode 6 digit nyasar di kolom provinsi
  // akan merusak join yang mengharapkan 2 digit.
  return digits.slice(0, expectedDigits);
}

function parseGeoEntry(item, expectedDagriLen = 2) {
  if (!item || typeof item !== "object") return null;
  const props = item.properties && typeof item.properties === "object" ? item.properties : item;
  const dapCode = normalizeWilayahCode(
    props.kode ?? props.kode_wilayah ?? props.dapodik_code ?? item.kode
  );
  const geometry =
    item.polygon && item.polygon.type
      ? item.polygon
      : item.geometry && item.geometry.type
        ? item.geometry
        : null;

  if (!dapCode || !geometry) return null;

  const dagriCode = normalizeDagriCode(
    props.kodeDagri ?? props.kode_dagri ?? props.kemendagri_code ?? item.kodeDagri,
    expectedDagriLen
  );
  const nameRaw = cleanWhitespace(props.nama ?? props.name ?? item.nama ?? "");
  const stats = computeGeometryStats(geometry);

  return {
    id: cleanWhitespace(item.id ?? props.id ?? "") || null,
    dapodik_code: dapCode,
    kemendagri_code: dagriCode,
    name_geo: normalizeWilayahName(nameRaw),
    geometry,
    ...stats,
  };
}

export class WilayahScraperRunner {
  constructor({
    adapter,
    checkpoints,
    rawDir,
    logger = null,
    jobName = "wilayah-geojson-2027",
  } = {}) {
    if (!adapter || !checkpoints || !rawDir) {
      throw new Error("adapter, checkpoints, dan rawDir wajib diisi untuk WilayahScraperRunner.");
    }
    this.adapter = adapter;
    this.checkpoints = checkpoints;
    this.rawDir = rawDir;
    this.logger = logger;
    this.jobName = jobName;
  }

  getWilayahRawDir() {
    return path.join(this.rawDir, "wilayah");
  }

  async run({ includeKabupatenGeo = true, fresh = false } = {}) {
    const outDir = this.getWilayahRawDir();
    await ensureDir(outDir);

    if (fresh) {
      await this.checkpoints.reset(this.jobName);
    }

    await this.checkpoints.markStarted(this.jobName, {
      provider: "portal-data-kemendikdasmen-v2",
      includeKabupatenGeo,
    });

    this.logger?.info("Mengambil indeks wilayah nasional (38 provinsi + 514 kab/kota)...");
    const { provinces, regencies } = await this.adapter.fetchPortalWilayah();

    this.logger?.info("Mengambil GeoJSON poligon 38 provinsi + kode Kemendagri...");
    const rawGeoProvinces = await this.adapter.fetchProvinceGeoJson();
    // Respons non-larik (bentuk upstream menyimpang) jangan men-crash; geo
    // provinsi kosong wajib kentara seperti peringatan geo kabupaten.
    const geoProvList = Array.isArray(rawGeoProvinces) ? rawGeoProvinces : [];
    if (geoProvList.length === 0) {
      this.logger?.warn("GeoJSON provinsi upstream kosong: provinces.geojson akan tanpa poligon.");
    }

    const geoProvByDapodik = new Map();
    for (const item of geoProvList) {
      const parsed = parseGeoEntry(item, 2);
      if (!parsed) continue;
      geoProvByDapodik.set(parsed.dapodik_code, parsed);
    }

    // Tarik GeoJSON kabupaten/kota lebih dulu agar kemendagri_code, bbox, & centroid langsung masuk ke regencies-national.json
    const geoKabByDapodik = new Map();
    if (includeKabupatenGeo && typeof this.adapter.fetchRegencyGeoJson === "function") {
      try {
        this.logger?.info("Mengambil GeoJSON poligon 514 kabupaten/kota + kode Kemendagri...");
        const rawKabGeo = await this.adapter.fetchRegencyGeoJson();
        if (Array.isArray(rawKabGeo) && rawKabGeo.length > 0) {
          for (const item of rawKabGeo) {
            const parsed = parseGeoEntry(item, 4);
            if (!parsed) continue;
            geoKabByDapodik.set(parsed.dapodik_code, parsed);
          }
          this.logger?.info(`Berhasil menarik ${geoKabByDapodik.size} poligon GeoJSON kab/kota.`);
        } else if (Array.isArray(rawKabGeo)) {
          this.logger?.warn("GeoJSON kabupaten upstream kosong (0 fitur): regencies.geojson lama dipertahankan bila ada.");
        }
      } catch (err) {
        this.logger?.warn(`GeoJSON kabupaten opsional tidak tersedia (${err.message}), lanjut dengan 38 provinsi.`);
      }
    }

    // Referensi tambahan: 64 bentuk pendidikan (opsional, aman jika gagal)
    let bentukPendidikan = [];
    if (typeof this.adapter.fetchBentukPendidikan === "function") {
      try {
        bentukPendidikan = await this.adapter.fetchBentukPendidikan();
      } catch (err) {
        this.logger?.warn(`Referensi bentuk pendidikan gagal ditarik (${err.message}).`);
      }
    }

    const regencyCountByProv = new Map();
    for (const r of regencies) {
      if (!r.parent_code) continue;
      regencyCountByProv.set(r.parent_code, (regencyCountByProv.get(r.parent_code) || 0) + 1);
    }

    const mergedProvinces = provinces
      .map((p) => {
        const geo = geoProvByDapodik.get(p.code) || null;
        const kemendagriCode =
          geo?.kemendagri_code || (p.bps_code ? normalizeDagriCode(p.bps_code.slice(0, 2), 2) : null);
        return {
          dapodik_code: p.code,
          kemendagri_code: kemendagriCode,
          bps_code: p.bps_code || kemendagriCode,
          name: p.name,
          name_raw: p.name_raw,
          slug: p.slug || slugify(p.name),
          is_overseas: p.is_overseas,
          regency_count: regencyCountByProv.get(p.code) || 0,
          has_geojson: Boolean(geo?.geometry),
          bbox: geo?.bbox || null,
          centroid: geo?.centroid || null,
          vertex_count: geo?.vertex_count || 0,
        };
      })
      .sort((a, b) => a.dapodik_code.localeCompare(b.dapodik_code));

    const provByDapodik = new Map(mergedProvinces.map((p) => [p.dapodik_code, p]));

    const mergedRegencies = regencies
      .map((r) => {
        const parent = provByDapodik.get(r.parent_code) || null;
        const geoKab = geoKabByDapodik.get(r.code) || null;
        const shortCandidates = buildRegencyQueryCandidates(r.name);
        const kemendagriCode = geoKab?.kemendagri_code || null;

        return {
          dapodik_code: r.code,
          kemendagri_code: kemendagriCode,
          bps_code: r.bps_code || null,
          province_dapodik_code: r.parent_code,
          province_kemendagri_code:
            parent?.kemendagri_code || (kemendagriCode ? kemendagriCode.slice(0, 2) : null),
          province_name: parent?.name || null,
          type: detectRegencyType(r.name),
          name: r.name,
          name_short: shortCandidates[0] || r.name,
          name_raw: r.name_raw,
          slug: r.slug || slugify(r.name),
          has_geojson: Boolean(geoKab?.geometry),
          bbox: geoKab?.bbox || null,
          centroid: geoKab?.centroid || null,
          vertex_count: geoKab?.vertex_count || 0,
        };
      })
      .sort((a, b) => a.dapodik_code.localeCompare(b.dapodik_code));

    const geoProvinceFeatures = [];
    for (const prov of mergedProvinces) {
      const geo = geoProvByDapodik.get(prov.dapodik_code);
      if (!geo?.geometry) continue;
      geoProvinceFeatures.push({
        type: "Feature",
        id: prov.kemendagri_code || prov.dapodik_code,
        properties: {
          dapodik_code: prov.dapodik_code,
          kemendagri_code: prov.kemendagri_code,
          bps_code: prov.bps_code,
          name: prov.name,
          slug: prov.slug,
          regency_count: prov.regency_count,
          centroid: prov.centroid,
        },
        bbox: prov.bbox,
        geometry: geo.geometry,
      });
    }

    const regByDapodik = new Map(mergedRegencies.map((r) => [r.dapodik_code, r]));
    const kabupatenGeoFeatures = [];
    for (const [dapCode, parsed] of geoKabByDapodik.entries()) {
      const regMeta = regByDapodik.get(dapCode) || null;
      const dagriCode = parsed.kemendagri_code;
      kabupatenGeoFeatures.push({
        type: "Feature",
        id: dagriCode || dapCode,
        properties: {
          dapodik_code: dapCode,
          kemendagri_code: dagriCode,
          bps_code: regMeta?.bps_code || null,
          province_dapodik_code: regMeta?.province_dapodik_code || `${dapCode.slice(0, 2)}0000`,
          province_kemendagri_code:
            regMeta?.province_kemendagri_code || (dagriCode ? dagriCode.slice(0, 2) : null),
          name: regMeta?.name || parsed.name_geo,
          type: regMeta?.type || detectRegencyType(parsed.name_geo),
          centroid: parsed.centroid,
        },
        bbox: parsed.bbox,
        geometry: parsed.geometry,
      });
    }
    kabupatenGeoFeatures.sort((a, b) =>
      String(a.properties.dapodik_code).localeCompare(String(b.properties.dapodik_code))
    );

    const scrapedAt = new Date().toISOString();

    await writeJsonAtomic(
      path.join(outDir, "provinces-national.json"),
      { scraped_at: scrapedAt, total: mergedProvinces.length, data: mergedProvinces },
      { pretty: true }
    );
    await writeJsonAtomic(
      path.join(outDir, "regencies-national.json"),
      { scraped_at: scrapedAt, total: mergedRegencies.length, data: mergedRegencies },
      { pretty: true }
    );
    await writeJsonAtomic(path.join(outDir, "provinces.geojson"), {
      type: "FeatureCollection",
      name: `indonesia-provinces-${mergedProvinces.length}`,
      generated_at: scrapedAt,
      features: geoProvinceFeatures,
    });

    if (kabupatenGeoFeatures.length > 0) {
      await writeJsonAtomic(path.join(outDir, "regencies.geojson"), {
        type: "FeatureCollection",
        name: "indonesia-regencies",
        generated_at: scrapedAt,
        features: kabupatenGeoFeatures,
      });
    }

    if (bentukPendidikan.length > 0) {
      await writeJsonAtomic(
        path.join(outDir, "bentuk-pendidikan.json"),
        { scraped_at: scrapedAt, total: bentukPendidikan.length, data: bentukPendidikan },
        { pretty: true }
      );
    }

    await this.checkpoints.markKeyDone(this.jobName, "provinces-national");
    await this.checkpoints.markKeyDone(this.jobName, "regencies-national");
    await this.checkpoints.markKeyDone(this.jobName, "geojson-provinces");
    if (kabupatenGeoFeatures.length > 0) {
      await this.checkpoints.markKeyDone(this.jobName, "geojson-regencies");
    }
    const state = await this.checkpoints.markCompleted(this.jobName);

    const regenciesWithDagri = mergedRegencies.filter((r) => Boolean(r.kemendagri_code)).length;

    return {
      provincesCount: mergedProvinces.length,
      regenciesCount: mergedRegencies.length,
      regenciesWithKemendagri: regenciesWithDagri,
      geoProvincesCount: geoProvinceFeatures.length,
      geoRegenciesCount: kabupatenGeoFeatures.length,
      bentukCount: bentukPendidikan.length,
      checkpointStatus: state.status,
    };
  }
}
