import { createReadStream } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { createGunzip } from "node:zlib";
import readline from "node:readline";
import { ensureDir, writeJsonAtomic } from "../core/fs-utils.js";
import { buildTimestamp, compareKeys, readJsonLenient, toFiniteNumber } from "./read-lenient.js";

const STEP_DEG = 0.25;

function tileKey(lat, lng, step = STEP_DEG) {
  const la = Math.floor(Number(lat) / step);
  const ln = Math.floor(Number(lng) / step);
  return `${la}_${ln}`;
}

async function iterateNdjsonFallback(distDir, onSchool) {
  const ndjsonGz = path.join(distDir, "releases", "schools-full.ndjson.gz");
  let fileStream;
  try {
    fileStream = createReadStream(ndjsonGz);
  } catch {
    return;
  }
  const gunzip = createGunzip();
  fileStream.on("error", (err) => gunzip.destroy(err));
  const rl = readline.createInterface({ input: fileStream.pipe(gunzip), crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const obj = JSON.parse(trimmed);
        if (obj && typeof obj === "object") onSchool(obj);
        // baris korup atau JSON valid bukan objek (null/angka/string) dilewati
      } catch {
        // skip baris korup
      }
    }
  } catch {
    // arsip hilang/rusak di tengah baca: perlakukan sebagai tidak ada
  }
}

async function iterateSchools(distDir, onSchool, logger = null) {
  const root = path.join(distDir, "v1", "schools", "district");
  let provDirs = [];
  try {
    provDirs = (await readdir(root)).sort();
  } catch (err) {
    if (err && err.code === "ENOENT") provDirs = [];
    else throw err;
  }
  // Shard segar diutamakan; NDJSON hanya fallback bila shard belum ada.
  // (Urutan build menaruh NDJSON sesudah geo/analitik, jadi NDJSON = build lama = basi.)
  if (provDirs.length === 0) {
    await iterateNdjsonFallback(distDir, onSchool);
    return;
  }
  for (const prov of provDirs) {
    const provPath = path.join(root, prov);
    let shardFiles = [];
    try {
      shardFiles = (await readdir(provPath)).filter((f) => f.endsWith(".json")).sort();
    } catch {
      continue;
    }
    for (const sf of shardFiles) {
      const shard = await readJsonLenient(path.join(provPath, sf), null, logger);
      if (!shard || !Array.isArray(shard.data)) continue;
      for (const s of shard.data) {
        if (s && typeof s === "object") onSchool(s);
      }
    }
  }
}

function normalizePostal(raw) {
  const digits = String(raw ?? "").replace(/\D+/g, "");
  return digits.length === 5 ? digits : null;
}

export async function buildGeoSpatialAndPostal({ distDir, clean = true, logger = null } = {}) {
  if (!distDir) {
    throw new Error("distDir wajib diisi untuk buildGeoSpatialAndPostal.");
  }

  const v1Dir = path.join(distDir, "v1");
  const geoDir = path.join(v1Dir, "geo-index");
  const tilesDir = path.join(geoDir, "tiles");
  const postalDir = path.join(v1Dir, "postal");

  if (clean) {
    await rm(geoDir, { recursive: true, force: true });
    await rm(postalDir, { recursive: true, force: true });
  }
  await ensureDir(tilesDir);
  await ensureDir(postalDir);

  const tiles = new Map(); // key -> items[]
  const postalMap = new Map(); // code -> { code, total_schools, provinces:Set, regencies:Set, districts:Set, sample:[] }
  let indexedSchools = 0;
  let skippedNoCoord = 0;
  let skippedNoPostal = 0;

  await iterateSchools(distDir, (school) => {
    const dap = school.region?.dapodik || {};
    const provCode = dap.province_code || school.province_code || null;
    const provName = dap.province_name || school.province_name || null;
    const regCode = dap.regency_code || school.regency_code || null;
    const regName = dap.regency_name || school.regency_name || null;
    const distCode = dap.district_code || school.district_code || null;
    const distName = dap.district_name || school.district_name || null;

    const lat = toFiniteNumber(school.coordinates?.lat);
    const lng = toFiniteNumber(school.coordinates?.lng);
    // Di luar rentang GPS global (±90/±180) = bukan koordinat, jangan diindeks.
    // (Bbox Indonesia sengaja TIDAK dipakai: sekolah Indonesia di luar negeri
    // tetap data sah.) Tanpa ini 1e100 menelurkan tile absurd "4e+100_...json".
    const gpsValid = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    if (gpsValid) {
      const key = tileKey(lat, lng, STEP_DEG);
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key).push({
        n: school.npsn,
        m: school.name,
        g: school.stage || null,
        s: school.status || null,
        a: school.accreditation || null,
        lt: lat,
        lg: lng,
        zp: school.postal_code || null,
        ad: school.address || null,
        pc: provCode,
        pn: provName,
        rc: regCode,
        rn: regName,
        dc: distCode,
        dn: distName,
      });
      indexedSchools += 1;
    } else {
      skippedNoCoord += 1;
    }

    const postal = normalizePostal(school.postal_code);
    if (postal) {
      if (!postalMap.has(postal)) {
        postalMap.set(postal, {
          code: postal,
          total_schools: 0,
          provinces: new Set(),
          regencies: new Set(),
          districts: new Set(),
          province_name: provName,
          regency_name: regName,
          sample: [],
        });
      }
      const entry = postalMap.get(postal);
      entry.total_schools += 1;
      if (provName) {
        entry.provinces.add(provName);
        if (!entry.province_name) entry.province_name = provName;
      }
      if (regName) {
        entry.regencies.add(regName);
        if (!entry.regency_name) entry.regency_name = regName;
      }
      if (distName) entry.districts.add(distName);
      if (entry.sample.length < 3) {
        entry.sample.push({ npsn: school.npsn, name: school.name, stage: school.stage || null });
      }
    } else {
      skippedNoPostal += 1;
    }
  }, logger);

  // Tulis tile shards
  const tileAvailability = {};
  const sortedKeys = Array.from(tiles.keys()).sort();
  for (const key of sortedKeys) {
    const items = tiles.get(key);
    items.sort((a, b) => compareKeys(a.n, b.n));
    tileAvailability[key] = items.length;
    await writeJsonAtomic(path.join(tilesDir, `${key}.json`), {
      tile: key,
      step_deg: STEP_DEG,
      total: items.length,
      items,
    });
  }

  const generatedAt = buildTimestamp();
  const geoManifest = {
    module: "geo-spatial-gps",
    version: "v1",
    generated_at: generatedAt,
    step_deg: STEP_DEG,
    totals: {
      indexed_schools: indexedSchools,
      tiles: sortedKeys.length,
      skipped_no_coordinates: skippedNoCoord,
    },
    endpoints: {
      manifest: "/v1/geo-index/manifest.json",
      tile: "/v1/geo-index/tiles/{latIdx}_{lngIdx}.json",
    },
    tiles: tileAvailability,
  };
  await writeJsonAtomic(path.join(geoDir, "manifest.json"), geoManifest, { pretty: true });

  // Tulis postal shards per 3-digit prefix
  const byPrefix = new Map();
  for (const [code, entry] of postalMap.entries()) {
    const prefix = code.slice(0, 3);
    if (!byPrefix.has(prefix)) byPrefix.set(prefix, {});
    byPrefix.get(prefix)[code] = {
      code: entry.code,
      total_schools: entry.total_schools,
      province_name: entry.province_name || null,
      regency_name: entry.regency_name || null,
      districts: Array.from(entry.districts).sort().slice(0, 20),
      sample_schools: entry.sample,
    };
  }

  let prefixShards = 0;
  for (const prefix of Array.from(byPrefix.keys()).sort()) {
    const rawObj = byPrefix.get(prefix);
    const mapObj = {};
    for (const code of Object.keys(rawObj).sort()) mapObj[code] = rawObj[code];
    await writeJsonAtomic(path.join(postalDir, `${prefix}.json`), mapObj);
    prefixShards += 1;
  }

  const postalIndexItems = Array.from(postalMap.values())
    .map((e) => ({
      code: e.code,
      total_schools: e.total_schools,
      province_name: e.province_name || null,
      regency_name: e.regency_name || null,
      districts: Array.from(e.districts).sort().slice(0, 10),
    }))
    .sort((a, b) => compareKeys(a.code, b.code));

  const postalManifest = {
    module: "postal-codes",
    version: "v1",
    generated_at: generatedAt,
    totals: {
      unique_postal_codes: postalMap.size,
      prefix_shards: prefixShards,
    },
    endpoints: {
      index: "/v1/postal/index.json",
      shard: "/v1/postal/{prefix3}.json",
    },
    items: postalIndexItems,
  };
  await writeJsonAtomic(path.join(postalDir, "index.json"), postalManifest, { pretty: true });

  logger?.info(
    `Build Geo-Spatial & Postal selesai: ${indexedSchools} GPS (${sortedKeys.length} tile), ${postalMap.size} kode pos (${prefixShards} shard).`
  );

  return {
    generated_at: geoManifest.generated_at,
    geo: {
      totals: {
        indexed_schools: indexedSchools,
        tiles: sortedKeys.length,
      },
      endpoints: geoManifest.endpoints,
    },
    postal: {
      totals: {
        unique_postal_codes: postalMap.size,
        prefix_shards: prefixShards,
      },
      endpoints: postalManifest.endpoints,
    },
  };
}
