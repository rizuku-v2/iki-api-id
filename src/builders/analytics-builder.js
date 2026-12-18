import { createReadStream } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { createGunzip } from "node:zlib";
import readline from "node:readline";
import { ensureDir, writeJsonAtomic } from "../core/fs-utils.js";
import { buildTimestamp, compareKeys, readJsonLenient, toFiniteNumber } from "./read-lenient.js";

// Statistik per sekolah yang wajar: tolak negatif dan luar integer-aman.
// Tanpa ini satu baris hostile 1e308 membuat totals Infinity yang lalu
// diserial JSON menjadi null (kontrak angka rusak diam-diam).
function toSafeStat(val) {
  const n = toFiniteNumber(val);
  if (n === null || n < 0 || n > Number.MAX_SAFE_INTEGER) return null;
  return n;
}

function pct(part, total) {
  if (!total) return 0;
  return Number(((part / total) * 100).toFixed(2));
}

function createBucket(code, name) {
  return {
    code,
    name,
    schools: 0,
    enriched: 0,
    with_coordinates: 0,
    with_postal: 0,
    status: { N: 0, S: 0, unknown: 0 },
    accreditation: { A: 0, B: 0, C: 0, TT: 0, other: 0, unaccredited: 0 },
    stages: Object.create(null),
    students_total: 0,
    teachers_total: 0,
    study_groups_total: 0,
    schools_with_student_stats: 0,
    schools_with_teacher_stats: 0,
    infrastructure: {
      pln_count: 0,
      internet_available_count: 0,
    },
  };
}

function accumulateSchool(bucket, school) {
  bucket.schools += 1;
  if (school.source?.enriched) bucket.enriched += 1;
  if (school.coordinates && typeof school.coordinates.lat === "number") {
    bucket.with_coordinates += 1;
  }
  if (school.postal_code) bucket.with_postal += 1;

  if (school.status === "N") bucket.status.N += 1;
  else if (school.status === "S") bucket.status.S += 1;
  else bucket.status.unknown += 1;

  const acc = String(school.accreditation || "").toUpperCase();
  if (acc === "A" || acc === "B" || acc === "C" || acc === "TT") {
    bucket.accreditation[acc] += 1;
  } else if (acc) {
    bucket.accreditation.other += 1;
  } else {
    bucket.accreditation.unaccredited += 1;
  }

  const stageSrc = typeof school.stage === "string" || typeof school.stage === "number" ? school.stage : "";
  const stage = stageSrc || "LAINNYA";
  bucket.stages[stage] = (bucket.stages[stage] || 0) + 1;

  const st = school.stats && typeof school.stats === "object" ? school.stats : {};
  const studentsNum = toSafeStat(st.students);
  if (studentsNum !== null) {
    bucket.students_total += studentsNum;
    bucket.schools_with_student_stats += 1;
  }
  const teachersNum = toSafeStat(st.teachers);
  if (teachersNum !== null) {
    bucket.teachers_total += teachersNum;
    bucket.schools_with_teacher_stats += 1;
  }
  const groupsNum = toSafeStat(st.study_groups);
  if (groupsNum !== null) {
    bucket.study_groups_total += groupsNum;
  }

  const infra = school.infrastructure || {};
  if (String(infra.electricity_source || "").toUpperCase().includes("PLN")) {
    bucket.infrastructure.pln_count += 1;
  }
  const inet = String(infra.internet_primary || "").toLowerCase();
  if (inet && inet !== "tidak ada" && inet !== "-") {
    bucket.infrastructure.internet_available_count += 1;
  }
}

function finalizeBucket(b) {
  const accreditedTotal = b.accreditation.A + b.accreditation.B + b.accreditation.C;
  const studentTeacherRatio =
    b.teachers_total > 0 ? Number((b.students_total / b.teachers_total).toFixed(2)) : null;

  return {
    code: b.code,
    name: b.name,
    totals: {
      schools: b.schools,
      enriched: b.enriched,
      with_coordinates: b.with_coordinates,
      with_postal: b.with_postal,
      students: b.students_total,
      teachers: b.teachers_total,
      study_groups: b.study_groups_total,
    },
    rates_pct: {
      negeri_pct: pct(b.status.N, b.schools),
      swasta_pct: pct(b.status.S, b.schools),
      accreditation_a_pct: pct(b.accreditation.A, b.schools),
      accredited_abc_pct: pct(accreditedTotal, b.schools),
      coordinates_pct: pct(b.with_coordinates, b.schools),
      enriched_pct: pct(b.enriched, b.schools),
      pln_pct: pct(b.infrastructure.pln_count, b.enriched || b.schools),
      internet_pct: pct(b.infrastructure.internet_available_count, b.enriched || b.schools),
    },
    ratios: {
      student_per_teacher: studentTeacherRatio,
      avg_students_per_school:
        b.schools_with_student_stats > 0
          ? Number((b.students_total / b.schools_with_student_stats).toFixed(1))
          : null,
      avg_teachers_per_school:
        b.schools_with_teacher_stats > 0
          ? Number((b.teachers_total / b.schools_with_teacher_stats).toFixed(1))
          : null,
    },
    by_status: b.status,
    by_accreditation: b.accreditation,
    by_stage: Object.fromEntries(
      Object.entries(b.stages).sort((a, bPair) => (bPair[1] - a[1]) || compareKeys(a[0], bPair[0]))
    ),
  };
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

export async function buildAnalyticsApi({
  distDir,
  clean = true,
  logger = null,
} = {}) {
  if (!distDir) {
    throw new Error("distDir wajib diisi untuk buildAnalyticsApi.");
  }

  const v1Dir = path.join(distDir, "v1");
  const analyticsDir = path.join(v1Dir, "analytics");
  const provAnalyticsDir = path.join(analyticsDir, "province");

  if (clean) {
    await rm(analyticsDir, { recursive: true, force: true });
  }
  await ensureDir(provAnalyticsDir);

  const national = createBucket("000000", "Indonesia");
  const byProvince = new Map();
  const byRegency = new Map();

  await iterateSchools(distDir, (school) => {
    accumulateSchool(national, school);

    const dap = school.region?.dapodik || {};
    const pCode = dap.province_code || school.province_code || "000000";
    const pName = dap.province_name || school.province_name || "Tidak Diketahui";
    const rCode = dap.regency_code || school.regency_code || `${pCode}-unknown`;
    const rName = dap.regency_name || school.regency_name || "Tidak Diketahui";

    if (!byProvince.has(pCode)) {
      byProvince.set(pCode, { bucket: createBucket(pCode, pName), regencyCodes: new Set() });
    }
    const provEntry = byProvince.get(pCode);
    accumulateSchool(provEntry.bucket, school);
    provEntry.regencyCodes.add(rCode);

    if (!byRegency.has(rCode)) {
      byRegency.set(rCode, {
        province_code: pCode,
        province_name: pName,
        bucket: createBucket(rCode, rName),
      });
    }
    accumulateSchool(byRegency.get(rCode).bucket, school);
  }, logger);

  const generatedAt = buildTimestamp();
  const nationalFinal = {
    generated_at: generatedAt,
    provinces_covered: byProvince.size,
    regencies_covered: byRegency.size,
    ...finalizeBucket(national),
  };

  await writeJsonAtomic(path.join(analyticsDir, "national.json"), nationalFinal, { pretty: true });

  const provinceSummaries = [];
  const regencySummaries = [];

  for (const [pCode, entry] of Array.from(byProvince.entries()).sort((a, b) =>
    compareKeys(a[0], b[0])
  )) {
    const provSummary = finalizeBucket(entry.bucket);
    provinceSummaries.push(provSummary);

    const childRegs = [];
    for (const rCode of Array.from(entry.regencyCodes).sort()) {
      const regEntry = byRegency.get(rCode);
      if (!regEntry) continue;
      const finalizedReg = {
        province_code: regEntry.province_code,
        province_name: regEntry.province_name,
        ...finalizeBucket(regEntry.bucket),
      };
      childRegs.push(finalizedReg);
      regencySummaries.push(finalizedReg);
    }

    childRegs.sort((a, b) => (b.totals.schools - a.totals.schools) || compareKeys(a.code, b.code));

    await writeJsonAtomic(path.join(provAnalyticsDir, `${pCode}.json`), {
      generated_at: generatedAt,
      ...provSummary,
      regencies_count: childRegs.length,
      regencies: childRegs,
    }, { pretty: true });
  }

  const rankings = {
    generated_at: generatedAt,
    top_provinces_by_schools: [...provinceSummaries]
      .sort((a, b) => (b.totals.schools - a.totals.schools) || compareKeys(a.code, b.code))
      .slice(0, 38)
      .map((p) => ({
        code: p.code,
        name: p.name,
        schools: p.totals.schools,
        accreditation_a_pct: p.rates_pct.accreditation_a_pct,
        negeri_pct: p.rates_pct.negeri_pct,
        coordinates_pct: p.rates_pct.coordinates_pct,
      })),
    top_regencies_by_schools: [...regencySummaries]
      .sort((a, b) => (b.totals.schools - a.totals.schools) || compareKeys(a.code, b.code))
      .slice(0, 50)
      .map((r) => ({
        code: r.code,
        name: r.name,
        province_name: r.province_name,
        schools: r.totals.schools,
        accreditation_a_pct: r.rates_pct.accreditation_a_pct,
        students: r.totals.students,
      })),
    top_regencies_by_accreditation_a: [...regencySummaries]
      .filter((r) => r.totals.schools >= 20)
      .sort((a, b) => (b.rates_pct.accreditation_a_pct - a.rates_pct.accreditation_a_pct) || compareKeys(a.code, b.code))
      .slice(0, 50)
      .map((r) => ({
        code: r.code,
        name: r.name,
        province_name: r.province_name,
        schools: r.totals.schools,
        accreditation_a_pct: r.rates_pct.accreditation_a_pct,
      })),
  };

  await writeJsonAtomic(path.join(analyticsDir, "rankings.json"), rankings, { pretty: true });

  logger?.info(
    `Build Analytics API selesai: ${national.schools} sekolah di ${byProvince.size} provinsi & ${byRegency.size} kab/kota.`
  );

  return {
    generated_at: generatedAt,
    totals: {
      schools: national.schools,
      provinces: byProvince.size,
      regencies: byRegency.size,
      students: national.students_total,
      teachers: national.teachers_total,
    },
    endpoints: {
      national: "/v1/analytics/national.json",
      rankings: "/v1/analytics/rankings.json",
      by_province: "/v1/analytics/province/{province_code}.json",
    },
  };
}
