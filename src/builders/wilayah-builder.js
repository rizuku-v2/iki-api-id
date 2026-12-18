import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import {
  ensureDir,
  readJsonSafe,
  writeGzipLinesAtomic,
  writeJsonAtomic,
} from "../core/fs-utils.js";
import { readJsonLenient } from "./read-lenient.js";

import { escapeCsvCell as csvEscape } from "../utils/normalizer.js";

function safeCode(val, fallback = "00") {
  const cleaned = String(val ?? "").replace(/[^A-Za-z0-9_-]+/g, "");
  if (!cleaned) return fallback;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) return `${cleaned}_`;
  return cleaned;
}

function* wilayahCsvGenerator(provinces, regencies) {
  yield "level,dapodik_code,kemendagri_code,bps_code,parent_dapodik_code,parent_kemendagri_code,type,name,name_short,slug,lat,lng,school_count\n";

  for (const p of provinces) {
    yield [
      "provinsi",
      p.dapodik_code,
      p.kemendagri_code ?? "",
      p.bps_code ?? "",
      "000000",
      "",
      "provinsi",
      p.name,
      p.name,
      p.slug,
      p.centroid?.lat ?? "",
      p.centroid?.lng ?? "",
      p.school_count ?? "",
    ]
      .map(csvEscape)
      .join(",") + "\n";
  }

  for (const r of regencies) {
    yield [
      "kabupaten_kota",
      r.dapodik_code,
      r.kemendagri_code ?? "",
      r.bps_code ?? "",
      r.province_dapodik_code ?? "",
      r.province_kemendagri_code ?? "",
      r.type,
      r.name,
      r.name_short,
      r.slug,
      r.centroid?.lat ?? "",
      r.centroid?.lng ?? "",
      r.school_count ?? "",
    ]
      .map(csvEscape)
      .join(",") + "\n";
  }
}

function* singleStringChunk(str) {
  yield str;
}

// FeatureCollection besar (552 poligon kab/kota) tidak boleh di-JSON.stringify
// sekaligus: string raksasa + salinan gzip menekan heap hingga OOM. Hasil byte
// identik dengan stringify satu objek (urutan kunci sama).
function* featureCollectionChunks(name, features, generatedAt) {
  yield `{"type":"FeatureCollection","name":${JSON.stringify(name)},"generated_at":${JSON.stringify(generatedAt)},"features":[`;
  for (let i = 0; i < features.length; i += 1) {
    yield (i === 0 ? "" : ",") + JSON.stringify(features[i]);
  }
  yield "]}";
}

async function loadExistingSchoolCounts(v1Dir) {
  const provCounts = new Map();
  const regCounts = new Map();

  const existingProvs = await readJsonLenient(path.join(v1Dir, "wilayah", "provinces.json"), [], null);
  if (Array.isArray(existingProvs)) {
    for (const sp of existingProvs) {
      if (sp?.code && Number.isFinite(sp.school_count)) {
        provCounts.set(sp.code, sp.school_count);
      }
    }
  }

  const regDir = path.join(v1Dir, "wilayah", "regencies");
  try {
    const regFiles = (await readdir(regDir)).filter((f) => f.endsWith(".json"));
    for (const file of regFiles) {
      const list = await readJsonLenient(path.join(regDir, file), [], null);
      if (!Array.isArray(list)) continue;
      for (const sr of list) {
        if (sr?.code && Number.isFinite(sr.school_count)) {
          regCounts.set(sr.code, sr.school_count);
        }
      }
    }
  } catch (err) {
    if (!err || err.code !== "ENOENT") throw err;
  }

  return { provCounts, regCounts };
}

export async function buildWilayahStaticApi({
  rawDir,
  distDir,
  clean = true,
  includeReleases = true,
  logger = null,
} = {}) {
  if (!rawDir || !distDir) {
    throw new Error("rawDir dan distDir wajib diisi untuk buildWilayahStaticApi.");
  }

  const wilayahRawDir = path.join(rawDir, "wilayah");
  const provPayload = await readJsonSafe(path.join(wilayahRawDir, "provinces-national.json"), null);
  const regPayload = await readJsonSafe(path.join(wilayahRawDir, "regencies-national.json"), null);
  const provGeoPayload = await readJsonSafe(path.join(wilayahRawDir, "provinces.geojson"), null);
  const regGeoPayload = await readJsonSafe(path.join(wilayahRawDir, "regencies.geojson"), null);
  const bentukPayload = await readJsonSafe(path.join(wilayahRawDir, "bentuk-pendidikan.json"), null);

  // Array kosong itu truthy: tanpa guard panjang, index nasional kosong
  // terbit diam-diam (pola sama seperti guard desa/PT yang menolak snapshot 0).
  // Entri null/bukan-objek (JSON valid bentuk salah) disaring di sini.
  const provRows = Array.isArray(provPayload?.data)
    ? provPayload.data.filter((p) => p && typeof p === "object")
    : [];
  const regRows = Array.isArray(regPayload?.data)
    ? regPayload.data.filter((r) => r && typeof r === "object")
    : [];
  if (provRows.length === 0 || regRows.length === 0) {
    throw new Error(
      `Data wilayah mentah kosong di ${wilayahRawDir} (provinsi=${provRows.length}, kab/kota=${regRows.length}). Jalankan 'npm run scrape:wilayah' dulu.`
    );
  }

  // Backfill fallback dari regencies.geojson jika file regencies-national.json berasal dari scrape v0.5.1 lama
  const regGeoFeatures = Array.isArray(regGeoPayload?.features) ? regGeoPayload.features : [];
  const regGeoLookup = new Map();
  for (const feat of regGeoFeatures) {
    const dap = feat?.properties?.dapodik_code;
    if (dap) {
      regGeoLookup.set(dap, {
        kemendagri_code: feat.properties.kemendagri_code || null,
        bbox: feat.bbox || null,
        centroid: feat.properties.centroid || null,
      });
    }
  }

  const v1Dir = path.join(distDir, "v1");
  const { provCounts, regCounts } = await loadExistingSchoolCounts(v1Dir);

  const provinces = provRows.map((p) => ({
    ...p,
    school_count: provCounts.get(p.dapodik_code) ?? null,
  }));

  const regencies = regRows.map((r) => {
    const geoFallback = regGeoLookup.get(r.dapodik_code);
    return {
      ...r,
      kemendagri_code: r.kemendagri_code || geoFallback?.kemendagri_code || null,
      has_geojson: Boolean(r.has_geojson || geoFallback),
      bbox: r.bbox || geoFallback?.bbox || null,
      centroid: r.centroid || geoFallback?.centroid || null,
      school_count: regCounts.get(r.dapodik_code) ?? null,
    };
  });

  const wilayahOutDir = path.join(v1Dir, "wilayah");
  const geoOutDir = path.join(v1Dir, "geojson");
  const refOutDir = path.join(v1Dir, "referensi");
  const releasesDir = path.join(distDir, "releases");

  if (clean) {
    await rm(geoOutDir, { recursive: true, force: true });
    await rm(path.join(wilayahOutDir, "by-dagri"), { recursive: true, force: true });
    await rm(path.join(wilayahOutDir, "national"), { recursive: true, force: true });
  }

  await ensureDir(path.join(wilayahOutDir, "national", "regencies"));
  await ensureDir(path.join(wilayahOutDir, "by-dagri", "regencies"));
  await ensureDir(path.join(geoOutDir, "provinsi"));

  // Cross-walk dictionaries lengkap (Provinsi + 514 Kab/Kota: Dapodik <-> Kemendagri <-> BPS)
  // Null-proto: kunci dari kode mentah upstream; "__proto__" via assignment
  // biasa bermutasi menjadi prototype sehingga entri hilang dari crosswalk.
  const provDapodikToKemendagri = Object.create(null);
  const provKemendagriToDapodik = Object.create(null);
  const regDapodikToKemendagri = Object.create(null);
  const regKemendagriToDapodik = Object.create(null);
  const bpsToDapodik = Object.create(null);

  for (const p of provinces) {
    if (p.kemendagri_code) {
      provDapodikToKemendagri[p.dapodik_code] = p.kemendagri_code;
      provKemendagriToDapodik[p.kemendagri_code] = p.dapodik_code;
    }
    if (p.bps_code) {
      bpsToDapodik[p.bps_code] = p.dapodik_code;
    }
  }
  for (const r of regencies) {
    if (r.kemendagri_code) {
      regDapodikToKemendagri[r.dapodik_code] = r.kemendagri_code;
      regKemendagriToDapodik[r.kemendagri_code] = r.dapodik_code;
    }
    if (r.bps_code) {
      bpsToDapodik[r.bps_code] = r.dapodik_code;
    }
  }

  await writeJsonAtomic(path.join(wilayahOutDir, "national", "provinces.json"), provinces);
  await writeJsonAtomic(path.join(wilayahOutDir, "national", "regencies-all.json"), regencies);
  await writeJsonAtomic(path.join(wilayahOutDir, "crosswalk.json"), {
    generated_at: new Date().toISOString(),
    totals: {
      provinces: provinces.length,
      regencies: regencies.length,
      regencies_with_kemendagri: Object.keys(regDapodikToKemendagri).length,
    },
    provinces_dapodik_to_kemendagri: provDapodikToKemendagri,
    provinces_kemendagri_to_dapodik: provKemendagriToDapodik,
    regencies_dapodik_to_kemendagri: regDapodikToKemendagri,
    regencies_kemendagri_to_dapodik: regKemendagriToDapodik,
    bps_to_dapodik: bpsToDapodik,
  });

  if (Array.isArray(bentukPayload?.data) && bentukPayload.data.length > 0) {
    await ensureDir(refOutDir);
    await writeJsonAtomic(path.join(refOutDir, "bentuk-pendidikan.json"), bentukPayload.data);
  }

  const regByProvDapodik = new Map();
  const regByProvDagri = new Map();
  for (const r of regencies) {
    const pDap = safeCode(r.province_dapodik_code, "000000");
    if (!regByProvDapodik.has(pDap)) regByProvDapodik.set(pDap, []);
    regByProvDapodik.get(pDap).push(r);

    if (r.province_kemendagri_code) {
      const pDagri = safeCode(r.province_kemendagri_code, "00");
      if (!regByProvDagri.has(pDagri)) regByProvDagri.set(pDagri, []);
      regByProvDagri.get(pDagri).push(r);
    }
  }

  for (const [pDap, list] of regByProvDapodik.entries()) {
    await writeJsonAtomic(path.join(wilayahOutDir, "national", "regencies", `${pDap}.json`), list);
  }
  for (const [pDagri, list] of regByProvDagri.entries()) {
    await writeJsonAtomic(path.join(wilayahOutDir, "by-dagri", "regencies", `${pDagri}.json`), list);
  }

  const geoFeatures = Array.isArray(provGeoPayload?.features) ? provGeoPayload.features : [];
  const provincesFeatureCollection = {
    type: "FeatureCollection",
    name: "indonesia-provinces-38",
    generated_at: new Date().toISOString(),
    features: geoFeatures,
  };
  await writeJsonAtomic(path.join(geoOutDir, "provinces.geojson"), provincesFeatureCollection);

  const provinceGeoKeys = new Set();
  for (const feat of geoFeatures) {
    const key = safeCode(feat?.properties?.kemendagri_code || feat?.properties?.dapodik_code);
    provinceGeoKeys.add(key);
    await writeJsonAtomic(path.join(geoOutDir, "provinsi", `${key}.geojson`), feat);
  }
  const provinceGeoFiles = provinceGeoKeys.size;

  let regencyGeoFiles = 0;
  if (regGeoFeatures.length > 0) {
    await ensureDir(path.join(geoOutDir, "kabupaten"));
    const byProvGeo = new Map();
    for (const feat of regGeoFeatures) {
      const pKey = safeCode(
        feat?.properties?.province_kemendagri_code || feat?.properties?.province_dapodik_code,
        "00"
      );
      if (!byProvGeo.has(pKey)) byProvGeo.set(pKey, []);
      byProvGeo.get(pKey).push(feat);
    }
    for (const [pKey, feats] of byProvGeo.entries()) {
      await writeJsonAtomic(path.join(geoOutDir, "kabupaten", `${pKey}.geojson`), {
        type: "FeatureCollection",
        province_code: pKey,
        total: feats.length,
        features: feats,
      });
      regencyGeoFiles += 1;
    }
  }

  const releaseArtifacts = [];
  if (includeReleases) {
    await ensureDir(releasesDir);

    const jsonGzPath = path.join(releasesDir, "wilayah-indonesia.json.gz");
    await writeGzipLinesAtomic(
      jsonGzPath,
      singleStringChunk(
        JSON.stringify({
          generated_at: new Date().toISOString(),
          provinces,
          regencies,
          crosswalk: {
            provinces_dapodik_to_kemendagri: provDapodikToKemendagri,
            provinces_kemendagri_to_dapodik: provKemendagriToDapodik,
            regencies_dapodik_to_kemendagri: regDapodikToKemendagri,
            regencies_kemendagri_to_dapodik: regKemendagriToDapodik,
            bps_to_dapodik: bpsToDapodik,
          },
        })
      )
    );
    releaseArtifacts.push("releases/wilayah-indonesia.json.gz");

    const csvGzPath = path.join(releasesDir, "wilayah-indonesia.csv.gz");
    await writeGzipLinesAtomic(csvGzPath, wilayahCsvGenerator(provinces, regencies));
    releaseArtifacts.push("releases/wilayah-indonesia.csv.gz");

    const geoGzPath = path.join(releasesDir, "provinces-indonesia.geojson.gz");
    await writeGzipLinesAtomic(
      geoGzPath,
      featureCollectionChunks("indonesia-provinces-38", geoFeatures, provincesFeatureCollection.generated_at)
    );
    releaseArtifacts.push("releases/provinces-indonesia.geojson.gz");

    if (regGeoFeatures.length > 0) {
      const regGeoGzPath = path.join(releasesDir, "regencies-indonesia.geojson.gz");
      await writeGzipLinesAtomic(
        regGeoGzPath,
        featureCollectionChunks("indonesia-regencies", regGeoFeatures, new Date().toISOString())
      );
      releaseArtifacts.push("releases/regencies-indonesia.geojson.gz");
    }
  }

  const meta = {
    module: "wilayah-geojson",
    version: "v1",
    generated_at: new Date().toISOString(),
    source: "Portal Data Kemendikdasmen v2 (Dapodik + Kemendagri + BPS)",
    totals: {
      provinces: provinces.length,
      regencies: regencies.length,
      regencies_with_kemendagri: Object.keys(regDapodikToKemendagri).length,
      geojson_provinces: geoFeatures.length,
      geojson_regencies: regGeoFeatures.length,
    },
    endpoints: {
      provinces_national: "/v1/wilayah/national/provinces.json",
      regencies_all: "/v1/wilayah/national/regencies-all.json",
      regencies_by_dapodik: "/v1/wilayah/national/regencies/{province_dapodik_code}.json",
      regencies_by_kemendagri: "/v1/wilayah/by-dagri/regencies/{province_kemendagri_code}.json",
      crosswalk: "/v1/wilayah/crosswalk.json",
      geojson_provinces_all: "/v1/geojson/provinces.geojson",
      geojson_province_by_dagri: "/v1/geojson/provinsi/{province_kemendagri_code}.geojson",
      ...(regGeoFeatures.length > 0
        ? { geojson_regencies_by_province: "/v1/geojson/kabupaten/{province_kemendagri_code}.geojson" }
        : {}),
      ...(Array.isArray(bentukPayload?.data) && bentukPayload.data.length > 0
        ? { bentuk_pendidikan: "/v1/referensi/bentuk-pendidikan.json" }
        : {}),
    },
    shards: {
      province_geojson_files: provinceGeoFiles,
      regency_geojson_files: regencyGeoFiles,
    },
    releases: releaseArtifacts,
  };

  await writeJsonAtomic(path.join(wilayahOutDir, "meta.json"), meta, { pretty: true });

  logger?.info(
    `Build Wilayah & GeoJSON selesai: ${provinces.length} provinsi, ${regencies.length} kab/kota (${Object.keys(regDapodikToKemendagri).length} kode Kemendagri), ${provinceGeoFiles} GeoJSON provinsi${regencyGeoFiles > 0 ? `, ${regencyGeoFiles} GeoJSON kab/kota` : ""}.`
  );

  return { meta };
}
