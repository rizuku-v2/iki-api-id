import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import {
  ensureDir,
  readJsonSafe,
  writeGzipLinesAtomic,
  writeJsonAtomic,
} from "../core/fs-utils.js";
import { buildTimestamp, compareKeys } from "./read-lenient.js";
import {
  escapeCsvCell as csvEscape,
  normalizeAddress,
  normalizeNpsn,
  normalizeSchoolName,
  normalizeWilayahCode,
  normalizeWilayahName,
  slugify,
} from "../utils/normalizer.js";

const CSV_COLUMNS = [
  "npsn",
  "name",
  "stage",
  "status",
  "accreditation",
  "address",
  "postal_code",
  "lat",
  "lng",
  "province_code",
  "province_name",
  "regency_code",
  "regency_name",
  "district_code",
  "district_name",
  "phone",
  "email",
  "website",
  "curriculum",
  "students",
  "teachers",
  "study_groups",
  "feasible_classrooms_pct",
  "photo_url",
];

function schoolToCsvRow(school) {
  const dap = school.region?.dapodik || {};
  const vals = [
    school.npsn,
    school.name,
    school.stage,
    school.status,
    school.accreditation,
    school.address,
    school.postal_code ?? "",
    school.coordinates?.lat ?? "",
    school.coordinates?.lng ?? "",
    dap.province_code,
    dap.province_name,
    dap.regency_code,
    dap.regency_name,
    dap.district_code,
    dap.district_name,
    school.contact?.phone ?? "",
    school.contact?.email ?? "",
    school.contact?.website ?? "",
    school.curriculum ?? "",
    school.stats?.students ?? "",
    school.stats?.teachers ?? "",
    school.stats?.study_groups ?? "",
    school.infrastructure?.feasible_classrooms_pct ?? "",
    school.photo_url ?? "",
  ];
  return vals.map(csvEscape).join(",") + "\n";
}

function toCompactSchool(school) {
  return {
    npsn: school.npsn,
    name: school.name,
    stage: school.stage,
    status: school.status,
    accreditation: school.accreditation,
    address: school.address,
    postal_code: school.postal_code ?? null,
    coordinates: school.coordinates ?? null,
    photo_url: school.photo_url ?? null,
    province_code: school.region?.dapodik?.province_code ?? null,
    province_name: school.region?.dapodik?.province_name ?? null,
    regency_code: school.region?.dapodik?.regency_code ?? null,
    regency_name: school.region?.dapodik?.regency_name ?? null,
    district_code: school.region?.dapodik?.district_code ?? null,
    district_name: school.region?.dapodik?.district_name ?? null,
    contact: school.contact ?? null,
    curriculum: school.curriculum ?? null,
    stats: school.stats ?? null,
  };
}

// Teks mentah boleh bertipe liar (objek/array upstream): hanya string/number
// yang diteruskan ke normalizer, sisanya "" agar shard tak berisi garbage
// "[object Object]" yang lolos sebagai nama/address valid.
function pickText(...vals) {
  for (const v of vals) {
    if (typeof v === "string" || typeof v === "number") return v;
  }
  return "";
}

function safePathSegment(val, fallback = "unknown") {
  const clean = String(val || "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!clean) return fallback;
  // Nama cadangan Windows (CON, NUL, COM1, ...) + ".json" tetap cadangan:
  // tulis shard gagal di Windows. Sufiks "_" hanya untuk kasus ini.
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(clean)) return `${clean}_`;
  return clean;
}

function* ndjsonGenerator(sortedNpsnKeys, schoolMap) {
  for (const npsn of sortedNpsnKeys) {
    yield JSON.stringify(schoolMap.get(npsn)) + "\n";
  }
}

function* csvGenerator(sortedNpsnKeys, schoolMap) {
  yield CSV_COLUMNS.join(",") + "\n";
  for (const npsn of sortedNpsnKeys) {
    yield schoolToCsvRow(schoolMap.get(npsn));
  }
}

async function listJsonFiles(dirPath) {
  try {
    return (await readdir(dirPath))
      .filter((f) => f.endsWith(".json"))
      .sort()
      .map((f) => path.join(dirPath, f));
  } catch (err) {
    if (err && err.code === "ENOENT") return [];
    throw err;
  }
}

export async function buildSchoolsStaticApi({
  rawDir,
  distDir,
  clean = true,
  includeReleases = true,
  logger = null,
} = {}) {
  if (!rawDir || !distDir) {
    throw new Error("rawDir dan distDir wajib diisi untuk buildSchoolsStaticApi.");
  }

  const schoolsRawDir = path.join(rawDir, "schools");
  const regencyFiles = await listJsonFiles(path.join(schoolsRawDir, "regencies"));
  const pageFiles = await listJsonFiles(path.join(schoolsRawDir, "pages"));
  const districtFiles = await listJsonFiles(path.join(schoolsRawDir, "districts"));

  const inputFiles =
    regencyFiles.length > 0
      ? regencyFiles
      : pageFiles.length > 0
        ? pageFiles
        : districtFiles;

  if (inputFiles.length === 0) {
    throw new Error(
      `Belum ada data mentah di ${schoolsRawDir}. Jalankan 'npm run scrape:schools:sample' dulu.`
    );
  }

  const v1Dir = path.join(distDir, "v1");
  const releasesDir = path.join(distDir, "releases");

  if (clean) {
    await rm(path.join(v1Dir, "schools"), { recursive: true, force: true });
    await rm(path.join(v1Dir, "wilayah", "regencies"), { recursive: true, force: true });
    await rm(path.join(v1Dir, "wilayah", "districts"), { recursive: true, force: true });
  }

  await ensureDir(path.join(v1Dir, "wilayah", "regencies"));
  await ensureDir(path.join(v1Dir, "wilayah", "districts"));
  await ensureDir(path.join(v1Dir, "schools", "district"));
  await ensureDir(path.join(v1Dir, "schools", "npsn"));

  const provinceMap = new Map();
  const regencyMap = new Map();
  const districtMap = new Map();
  // Hemat RAM skala 560rb+ sekolah: simpan objek lengkap 1x di dedupedByNpsn, bucket hanya simpan key NPSN
  const dedupedByNpsn = new Map();
  const byDistrictKeys = new Map();
  // Null-proto: stage hostile "__proto__"/"constructor" dari upstream dulu
  // menimpa/menghilang diam-diam (by_stage tak berjumlah = totals.schools,
  // bahkan string "function Object()..." bocor ke JSON publik).
  const stageCounts = Object.create(null);
  const statusCounts = { N: 0, S: 0, unknown: 0 };

  let duplicateSkipped = 0;
  let invalidSkipped = 0;
  let corruptSkipped = 0;
  let shapeSkipped = 0;
  let enrichedCount = 0;

  for (const filePath of inputFiles) {
    let payload;
    try {
      payload = await readJsonSafe(filePath, null);
    } catch (err) {
      // Satu file mentah korup (scrape terpotong) tidak boleh membunuh
      // build nasional 514 file: lewati + catat, file sehat tetap diproses.
      if (err instanceof SyntaxError) {
        corruptSkipped += 1;
        logger?.warn(`Lewati file mentah rusak: ${filePath} (${err.message})`);
        continue;
      }
      throw err;
    }
    if (!payload || !Array.isArray(payload.schools)) {
      shapeSkipped += 1;
      logger?.warn(`Lewati file mentah bentuk salah (JSON valid tanpa array schools): ${filePath}`);
      continue;
    }

    for (const rawSchool of payload.schools) {
      const safeNpsn = normalizeNpsn(rawSchool?.npsn);
      if (!rawSchool || !safeNpsn) {
        invalidSkipped += 1;
        continue;
      }
      if (dedupedByNpsn.has(safeNpsn)) {
        duplicateSkipped += 1;
        continue;
      }

      const dap = rawSchool.region?.dapodik || {};
      const provCode =
        normalizeWilayahCode(dap.province_code) ||
        safePathSegment(slugify(dap.province_name || ""), "000000");
      const provName = normalizeWilayahName(dap.province_name || "") || "Tidak Diketahui";

      const regCode =
        normalizeWilayahCode(dap.regency_code) ||
        safePathSegment(slugify(dap.regency_name || ""), `${provCode}-unknown`);
      const regName = normalizeWilayahName(dap.regency_name || "") || "Tidak Diketahui";

      const distName = normalizeWilayahName(dap.district_name || "") || "Tidak Diketahui";
      let distCode = safePathSegment(
        dap.district_code || `${regCode}-${slugify(distName)}`,
        `${regCode}-unknown`
      );
      // Kode sama dipakai dua kab/kota dalam satu provinsi (mis. "001"
      // telanjang): bucket + file shard tertimpa, satu kecamatan hilang
      // diam-diam. Hanya yang tabrakan yang dikualifikasi kab/kota.
      let distBucketKey = `${provCode}/${distCode}`;
      const clashingBucket = byDistrictKeys.get(distBucketKey);
      if (clashingBucket && clashingBucket.regency_code !== regCode) {
        const bare = distCode;
        distCode = `${regCode}-${distCode}`;
        distBucketKey = `${provCode}/${distCode}`;
        logger?.warn(`Kode kecamatan '${bare}' dipakai ${clashingBucket.regency_code} dan ${regCode}, pakai '${distCode}' agar shard tidak tertimpa.`);
      }

      // Stage liar (objek/array/boolean upstream) dipaksa LAINNYA agar selaras
      // dengan bucket hitung by_stage; string/number/hilang dibiarkan apa adanya.
      const rawStage = rawSchool.stage;
      const cleanStage =
        rawStage === undefined || rawStage === null || typeof rawStage === "string" || typeof rawStage === "number"
          ? rawStage
          : "LAINNYA";
      const normalizedName = normalizeSchoolName(pickText(rawSchool.name_raw, rawSchool.name)) || null;
      const normalizedAddr =
        rawSchool.address !== null && typeof rawSchool.address === "object"
          ? null
          : (normalizeAddress(rawSchool.address) ?? rawSchool.address ?? null);
      const normalizedHamlet =
        rawSchool.hamlet && rawSchool.hamlet !== "-" ? rawSchool.hamlet : null;

      const school = {
        ...rawSchool,
        npsn: safeNpsn,
        stage: cleanStage,
        name: normalizedName,
        address: normalizedAddr,
        hamlet: normalizedHamlet,
        region: {
          ...rawSchool.region,
          dapodik: {
            province_code: provCode,
            province_name: provName,
            regency_code: regCode,
            regency_name: regName,
            district_code: distCode,
            district_name: distName,
          },
        },
      };

      dedupedByNpsn.set(safeNpsn, school);
      if (school.source?.enriched) enrichedCount += 1;

      if (!provinceMap.has(provCode)) {
        provinceMap.set(provCode, { code: provCode, name: provName, school_count: 0 });
      }
      provinceMap.get(provCode).school_count += 1;

      if (!regencyMap.has(regCode)) {
        regencyMap.set(regCode, {
          code: regCode,
          province_code: provCode,
          name: regName,
          school_count: 0,
        });
      }
      regencyMap.get(regCode).school_count += 1;

      if (!districtMap.has(distBucketKey)) {
        districtMap.set(distBucketKey, {
          code: distCode,
          regency_code: regCode,
          province_code: provCode,
          name: distName,
          school_count: 0,
        });
      }
      districtMap.get(distBucketKey).school_count += 1;

      const stageSrc = typeof school.stage === "string" || typeof school.stage === "number" ? school.stage : "";
      const stageKey = stageSrc || "LAINNYA";
      stageCounts[stageKey] = (stageCounts[stageKey] || 0) + 1;

      if (school.status === "N") statusCounts.N += 1;
      else if (school.status === "S") statusCounts.S += 1;
      else statusCounts.unknown += 1;

      if (!byDistrictKeys.has(distBucketKey)) {
        byDistrictKeys.set(distBucketKey, {
          province_code: provCode,
          province_name: provName,
          regency_code: regCode,
          regency_name: regName,
          district_code: distCode,
          district_name: distName,
          npsnKeys: [],
        });
      }
      byDistrictKeys.get(distBucketKey).npsnKeys.push(safeNpsn);
    }
  }

  // File ada tapi nol sekolah valid (semua korup/invalid) tidak boleh terbit
  // diam-diam sebagai API kosong: gagalkan dengan pesan jelas (seperti
  // build PT dan desa yang menolak snapshot kosong).
  if (dedupedByNpsn.size === 0) {
    throw new Error(
      `Tidak ada sekolah valid dari ${inputFiles.length} file mentah di ${schoolsRawDir} (invalid=${invalidSkipped}, file_korup=${corruptSkipped}, bentuk_salah=${shapeSkipped}). Periksa hasil scrape.`
    );
  }

  const provinces = Array.from(provinceMap.values()).sort((a, b) => compareKeys(a.code, b.code));
  const regencies = Array.from(regencyMap.values()).sort((a, b) => compareKeys(a.code, b.code));
  const districts = Array.from(districtMap.values()).sort((a, b) => compareKeys(a.code, b.code));

  await writeJsonAtomic(path.join(v1Dir, "wilayah", "provinces.json"), provinces);

  const regenciesByProv = new Map();
  for (const reg of regencies) {
    if (!regenciesByProv.has(reg.province_code)) regenciesByProv.set(reg.province_code, []);
    regenciesByProv.get(reg.province_code).push(reg);
  }
  for (const [provCode, list] of regenciesByProv.entries()) {
    await writeJsonAtomic(path.join(v1Dir, "wilayah", "regencies", `${provCode}.json`), list);
  }

  const districtsByReg = new Map();
  for (const dist of districts) {
    if (!districtsByReg.has(dist.regency_code)) districtsByReg.set(dist.regency_code, []);
    districtsByReg.get(dist.regency_code).push(dist);
  }
  for (const [regCode, list] of districtsByReg.entries()) {
    await writeJsonAtomic(path.join(v1Dir, "wilayah", "districts", `${regCode}.json`), list);
  }

  let districtShardFiles = 0;
  for (const bucket of byDistrictKeys.values()) {
    bucket.npsnKeys.sort(compareKeys);
    const items = bucket.npsnKeys.map((npsn) => toCompactSchool(dedupedByNpsn.get(npsn)));
    const target = path.join(
      v1Dir,
      "schools",
      "district",
      bucket.province_code,
      `${bucket.district_code}.json`
    );
    await writeJsonAtomic(target, {
      province_code: bucket.province_code,
      province_name: bucket.province_name,
      regency_code: bucket.regency_code,
      regency_name: bucket.regency_name,
      district_code: bucket.district_code,
      district_name: bucket.district_name,
      total: items.length,
      data: items,
    });
    districtShardFiles += 1;
  }
  byDistrictKeys.clear();

  const sortedNpsnKeys = Array.from(dedupedByNpsn.keys()).sort(compareKeys);
  const npsnBuckets = new Map();
  for (const npsn of sortedNpsnKeys) {
    const p2 = npsn.slice(0, 2);
    const p5 = npsn.slice(0, 5);
    const bucketId = `${p2}/${p5}`;
    if (!npsnBuckets.has(bucketId)) {
      npsnBuckets.set(bucketId, { p2, p5, keys: [] });
    }
    npsnBuckets.get(bucketId).keys.push(npsn);
  }

  // Slim shard: npsn/ menyimpan POINTER [province_code, district_code] (±50B),
  // bukan full record (±850B). Record penuh hanya di district/ (hemat ~400MB).
  // Kode dinormalisasi ulang di atas (region.dapodik.*) = kunci file district persis.
  let npsnShardFiles = 0;
  for (const bucket of npsnBuckets.values()) {
    const mapObj = {};
    for (const npsn of bucket.keys) {
      const dap = dedupedByNpsn.get(npsn)?.region?.dapodik || {};
      mapObj[npsn] = [dap.province_code ?? null, dap.district_code ?? null];
    }
    const target = path.join(v1Dir, "schools", "npsn", bucket.p2, `${bucket.p5}.json`);
    await writeJsonAtomic(target, mapObj);
    npsnShardFiles += 1;
  }
  npsnBuckets.clear();

  const releaseArtifacts = [];
  if (includeReleases) {
    await ensureDir(releasesDir);

    const ndjsonPath = path.join(releasesDir, "schools-full.ndjson.gz");
    await writeGzipLinesAtomic(ndjsonPath, ndjsonGenerator(sortedNpsnKeys, dedupedByNpsn));
    releaseArtifacts.push("releases/schools-full.ndjson.gz");

    const csvPath = path.join(releasesDir, "schools-full.csv.gz");
    await writeGzipLinesAtomic(csvPath, csvGenerator(sortedNpsnKeys, dedupedByNpsn));
    releaseArtifacts.push("releases/schools-full.csv.gz");
  }

  const generatedAt = buildTimestamp();
  const summary = {
    generated_at: generatedAt,
    totals: {
      schools: dedupedByNpsn.size,
      enriched_schools: enrichedCount,
      provinces: provinces.length,
      regencies: regencies.length,
      districts: districts.length,
      duplicates_skipped: duplicateSkipped,
      invalid_skipped: invalidSkipped,
      corrupt_files_skipped: corruptSkipped,
      shape_files_skipped: shapeSkipped,
    },
    by_status: statusCounts,
    by_stage: Object.fromEntries(
      Object.entries(stageCounts).sort((a, b) => (b[1] - a[1]) || compareKeys(a[0], b[0]))
    ),
  };

  const meta = {
    name: "IkiApi Static API",
    version: "v1",
    generated_at: generatedAt,
    source: "Sekolah Kita & Portal Data Kemendikdasmen 2027",
    totals: summary.totals,
    endpoints: {
      provinces: "/v1/wilayah/provinces.json",
      regencies: "/v1/wilayah/regencies/{province_code}.json",
      districts: "/v1/wilayah/districts/{regency_code}.json",
      schools_by_district: "/v1/schools/district/{province_code}/{district_code}.json",
      school_by_npsn: "/v1/schools/npsn/{npsn[0..1]}/{npsn[0..4]}.json",
      summary: "/v1/summary.json",
    },
    npsn_index_format: "pointer-v2: {npsn: [province_code, district_code]}",
    shards: {
      district_files: districtShardFiles,
      npsn_files: npsnShardFiles,
    },
    releases: releaseArtifacts,
  };

  await writeJsonAtomic(path.join(v1Dir, "summary.json"), summary, { pretty: true });
  await writeJsonAtomic(path.join(v1Dir, "meta.json"), meta, { pretty: true });

  logger?.info(
    `Build Static API selesai: ${dedupedByNpsn.size} sekolah (${enrichedCount} enriched), ${districtShardFiles} shard kecamatan, ${npsnShardFiles} shard NPSN.`
  );

  return { meta, summary };
}
