import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { createGunzip } from "node:zlib";
import readline from "node:readline";
import { ensureDir, writeJsonAtomic, atomicWriteFile } from "../core/fs-utils.js";
import { buildTimestamp, readJsonLenient } from "./read-lenient.js";

function isValidNpsn(npsn) {
  const c = String(npsn ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
  return /^(\d{8}|[A-Z]\d{7})$/.test(c);
}

function isValidCoord(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return null; // missing = bukan invalid
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return false;
  if (la === 0 || ln === 0) return false;
  if (la < -12 || la > 7) return false;
  if (ln < 94 || ln > 142) return false;
  return true;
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

// Callback, bukan array: menampung 561rb sekolah sekaligus menghabiskan
// ratusan MB RAM. Shard segar diutamakan; NDJSON hanya fallback bila shard
// belum ada (dist berisi releases saja tidak lagi dilaporkan total 0).
async function forEachSchool(distDir, onSchool, logger = null) {
  const root = path.join(distDir, "v1", "schools", "district");
  let provDirs = [];
  try {
    provDirs = (await readdir(root)).sort();
  } catch {
    provDirs = [];
  }
  if (provDirs.length === 0) {
    await iterateNdjsonFallback(distDir, onSchool);
    return;
  }
  for (const prov of provDirs) {
    let files = [];
    try {
      files = (await readdir(path.join(root, prov))).filter((f) => f.endsWith(".json")).sort();
    } catch {
      continue;
    }
    for (const f of files) {
      const shard = await readJsonLenient(path.join(root, prov, f), null, logger);
      if (!shard || !Array.isArray(shard.data)) continue;
      for (const s of shard.data) onSchool(s);
    }
  }
}

async function sha256File(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

function shieldBadge(label, message, color) {
  return { schemaVersion: 1, label, message: String(message), color };
}

export async function buildValidationAndQuality({ distDir, logger = null } = {}) {
  if (!distDir) {
    throw new Error("distDir wajib diisi untuk buildValidationAndQuality.");
  }

  const v1Dir = path.join(distDir, "v1");
  const releasesDir = path.join(distDir, "releases");
  const badgesDir = path.join(v1Dir, "badges");
  await ensureDir(badgesDir);

  let total = 0;
  let valid = 0;
  let verified = 0;
  let indexed = 0;
  let flagged = 0;
  let invalid = 0;
  const anomalies = [];
  const comp = { address: 0, postal: 0, coords: 0, accreditation: 0, stats: 0, contact: 0, curriculum: 0, photo: 0 };
  const warnings = { missing_coords: 0, missing_postal: 0, missing_stats: 0, unaccredited: 0, missing_contact: 0 };

  await forEachSchool(distDir, (s) => {
    total += 1;
    const reasons = [];
    if (!isValidNpsn(s?.npsn)) reasons.push("npsn_invalid");
    if (!s?.name) reasons.push("name_missing");
    const dap = s?.region?.dapodik || {};
    const provCode = dap.province_code || s?.province_code || null;
    const regCode = dap.regency_code || s?.regency_code || null;
    if (!provCode) reasons.push("province_code_missing");
    if (!regCode) reasons.push("regency_code_missing");
    if (s?.status && !["N", "S"].includes(s.status)) reasons.push("status_invalid");
    // TERAKREDITASI = label sah upstream untuk non-formal (LPK/kursus) yang terakreditasi tanpa grade A/B/C.
    if (s?.accreditation && !["A", "B", "C", "TT", "TERAKREDITASI"].includes(String(s.accreditation).toUpperCase())) {
      reasons.push("accreditation_unknown");
    }
    const coordCheck = isValidCoord(s?.coordinates?.lat, s?.coordinates?.lng);
    if (coordCheck === false) reasons.push("coordinates_out_of_bounds");
    if (s?.postal_code && !/^\d{5}$/.test(String(s.postal_code))) reasons.push("postal_invalid");

    if (reasons.length === 0) {
      valid += 1;
      const hasCoord = coordCheck === true;
      // compact shard (toCompactSchool) tidak bawa source.enriched, pakai proxy: stats/curriculum
      const enriched = Boolean(s?.source?.enriched) || (s?.stats?.students != null && s?.curriculum);
      const hasAcc = Boolean(s?.accreditation);
      const hasStats = s?.stats?.students != null || s?.stats?.teachers != null;
      if ((enriched || hasStats) && hasCoord && hasAcc) verified += 1;
      else if (hasCoord || hasStats || enriched) indexed += 1;
      else flagged += 1;
      if (s?.address) comp.address += 1;
      if (s?.postal_code) comp.postal += 1;
      if (hasCoord) comp.coords += 1;
      if (hasAcc) comp.accreditation += 1;
      if (hasStats) comp.stats += 1;
      if (s?.contact?.phone || s?.contact?.email) comp.contact += 1;
      if (s?.curriculum) comp.curriculum += 1;
      if (s?.photo_url) comp.photo += 1;
      if (!hasCoord) warnings.missing_coords += 1;
      if (!s?.postal_code) warnings.missing_postal += 1;
      if (!hasStats) warnings.missing_stats += 1;
      if (!hasAcc) warnings.unaccredited += 1;
      if (!s?.contact?.phone && !s?.contact?.email) warnings.missing_contact += 1;
    } else {
      invalid += 1;
      if (anomalies.length < 100) {
        anomalies.push({ npsn: s?.npsn || null, name: s?.name || null, reasons });
      }
    }
  }, logger);

  const validityRate = total ? Number(((valid / total) * 100).toFixed(2)) : 0;

  // Wilayah & GeoJSON check
  let provCount = 0;
  let regCount = 0;
  let geoProv = 0;
  let geoReg = 0;
  let wilayahValid = false;
  try {
    const provs = await readJsonLenient(path.join(v1Dir, "wilayah", "national", "provinces.json"), null, logger);
    const regs = await readJsonLenient(path.join(v1Dir, "wilayah", "national", "regencies-all.json"), null, logger);
    const provGeo = await readJsonLenient(path.join(v1Dir, "geojson", "provinces.geojson"), null, logger);
    if (Array.isArray(provs)) provCount = provs.length;
    if (Array.isArray(regs)) regCount = regs.length;
    if (provGeo && Array.isArray(provGeo.features)) geoProv = provGeo.features.length;
    try {
      const kabFiles = (await readdir(path.join(v1Dir, "geojson", "kabupaten"))).sort();
      geoReg = kabFiles.filter((f) => f.endsWith(".geojson")).length;
      // hitung total features kasar: tiap file = 1 provinsi shard, anggap valid
    } catch {
      geoReg = 0;
    }
    // total poligon kab = baca meta wilayah bila ada
    try {
      const metaWil = await readJsonLenient(path.join(v1Dir, "wilayah", "meta.json"), null, logger);
      if (metaWil?.totals?.geojson_regencies) geoReg = metaWil.totals.geojson_regencies;
      if (metaWil?.totals?.geojson_provinces) geoProv = metaWil.totals.geojson_provinces;
    } catch {
      // abaikan
    }
    wilayahValid = provCount >= 30 && regCount >= 500 && geoProv >= 30;
  } catch {
    wilayahValid = false;
  }

  // Modul di luar sekolah/wilayah: tanpa ini kampus/desa/kodepos/GPS boleh
  // hilang total (builder dilewati) tapi overall tetap "passed" dan lolos strict.
  // MODULE_FLOORS = tripwire minimum, BUKAN total live: hanya gagal bila modul
  // hilang total, bukan saat fluktuasi scrape harian. Rujukan nasional kini:
  // PT 4.303 (seed CSV = header + 4.303 baris kampus), desa terpetakan 83.548
  // dari seed 83.762, kodepos 14.755. Lantai sengaja jauh di bawah angka live.
  const MODULE_FLOORS = { universities: 1000, villages: 80000, postal_codes: 1, geo_indexed_schools: 1 };
  let uniCount = 0;
  let vilCount = 0;
  let postCount = 0;
  let geoIndexed = 0;
  let geoTiles = 0;
  // readJsonLenient tak pernah melempar untuk file korup/hilang (fallback),
  // jadi satu file modul korup tak lagi menzerokan hitungan modul lain.
  // try luar = pengaman bencana FS tak terduga (dulu menelan segalanya).
  try {
    const uni = await readJsonLenient(path.join(v1Dir, "universities", "all.json"), null, logger);
    uniCount = Number(uni?.total ?? (Array.isArray(uni?.data) ? uni.data.length : 0)) || 0;
    const vil = await readJsonLenient(path.join(v1Dir, "wilayah", "villages", "index.json"), null, logger);
    vilCount = Number(vil?.totals?.villages ?? 0) || 0;
    const post = await readJsonLenient(path.join(v1Dir, "postal", "index.json"), null, logger);
    postCount = Number(post?.totals?.unique_postal_codes ?? post?.totals?.postal_codes ?? post?.totals?.total ?? (Array.isArray(post?.items) ? post.items.length : 0)) || 0;
    const geo = await readJsonLenient(path.join(v1Dir, "geo-index", "manifest.json"), null, logger);
    geoIndexed = Number(geo?.totals?.indexed_schools ?? 0) || 0;
    geoTiles = Number(geo?.totals?.tiles ?? 0) || 0;
  } catch {
    // abaikan, hitungan tetap 0
  }
  const modulesValid =
    uniCount >= MODULE_FLOORS.universities &&
    vilCount >= MODULE_FLOORS.villages &&
    postCount >= MODULE_FLOORS.postal_codes &&
    geoIndexed >= MODULE_FLOORS.geo_indexed_schools;

  // SHA checksums releases
  const releaseChecksums = {};
  try {
    const files = await readdir(releasesDir);
    for (const f of files.sort()) {
      // SHA256SUMS.txt tidak boleh meng-hash dirinya sendiri (hash basi, verifikasi selalu FAILED).
      if (f.startsWith(".") || f.endsWith(".tmp") || f === "SHA256SUMS.txt") continue;
      const fp = path.join(releasesDir, f);
      try {
        const st = await stat(fp);
        if (st.isFile()) releaseChecksums[`releases/${f}`] = await sha256File(fp);
      } catch {
        // skip
      }
    }
  } catch {
    // no releases dir
  }

  let overall = "failed";
  if (total === 0) overall = "failed";
  else if (validityRate >= 98 && wilayahValid && modulesValid) overall = "passed";
  else if (validityRate >= 90) overall = "warning";
  else overall = "failed";

  const pct = (n) => (total ? Number(((n / total) * 100).toFixed(2)) : 0);
  const completeness = {
    address_pct: pct(comp.address),
    postal_pct: pct(comp.postal),
    coordinates_pct: pct(comp.coords),
    accreditation_pct: pct(comp.accreditation),
    stats_pct: pct(comp.stats),
    contact_pct: pct(comp.contact),
    curriculum_pct: pct(comp.curriculum),
    photo_pct: pct(comp.photo),
  };

  const report = {
    generated_at: buildTimestamp(),
    overall_status: overall,
    schools: {
      total,
      valid,
      invalid,
      validity_rate_pct: validityRate,
      tiers: { verified, indexed, flagged, invalid },
      tiers_desc: {
        verified: "GPS + akreditasi + (enrich/stats): siap analitik spasial",
        indexed: "punya GPS atau stats, belum lengkap",
        flagged: "valid NPSN/nama, belum diperkaya (tanpa GPS/stats)",
        invalid: "NPSN/nama kosong atau tak dikenal, lihat anomalies-sample",
      },
      completeness_pct: completeness,
      warning_counts: warnings,
    },
    wilayah_geojson: {
      valid: wilayahValid,
      totals: {
        provinces: provCount,
        regencies: regCount,
        geojson_provinces: geoProv,
        geojson_regencies: geoReg,
      },
    },
    modules: {
      valid: modulesValid,
      totals: {
        universities: uniCount,
        villages: vilCount,
        postal_codes: postCount,
        geo_indexed_schools: geoIndexed,
        geo_tiles: geoTiles,
      },
      floors: MODULE_FLOORS,
    },
    release_checksums: releaseChecksums,
    thresholds: { pass_pct: 98, warning_pct: 90 },
  };

  await writeJsonAtomic(path.join(v1Dir, "quality-report.json"), report, { pretty: true });
  await writeJsonAtomic(path.join(v1Dir, "anomalies-sample.json"), anomalies.slice(0, 100), { pretty: true });

  const schoolsBadge = shieldBadge("schools", total ? `${valid}/${total}` : "no data", total && validityRate >= 98 ? "brightgreen" : validityRate >= 90 ? "yellow" : "red");
  const wilayahBadge = shieldBadge("wilayah", `${provCount} prov · ${regCount} kab`, wilayahValid ? "brightgreen" : "red");
  const qualityBadge = shieldBadge("quality", overall, overall === "passed" ? "brightgreen" : overall === "warning" ? "yellow" : "red");
  await writeJsonAtomic(path.join(badgesDir, "schools.json"), schoolsBadge);
  await writeJsonAtomic(path.join(badgesDir, "wilayah.json"), wilayahBadge);
  await writeJsonAtomic(path.join(badgesDir, "quality.json"), qualityBadge);

  // SHA256SUMS.txt
  const lines = Object.entries(releaseChecksums)
    .map(([name, hash]) => `${hash}  ${name.split("/").pop()}`)
    .join("\n");
  if (lines) {
    await atomicWriteFile(path.join(releasesDir, "SHA256SUMS.txt"), lines + "\n");
  }

  logger?.info(`Validasi selesai: ${valid}/${total} valid (${validityRate}%) status=${overall}`);
  return report;
}
