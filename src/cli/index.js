#!/usr/bin/env node
import os from "node:os";
import path from "node:path";
import { getConfig } from "../config/env.js";
import { createLogger } from "../core/logger.js";
import { CheckpointManager } from "../core/checkpoint.js";
import { HttpClient } from "../core/http-client.js";
import { ensureDir, writeJsonAtomic } from "../core/fs-utils.js";
import { buildTimestamp, readJsonLenient } from "../builders/read-lenient.js";
import {
  normalizeSchoolName,
  normalizeNpsn,
  normalizeStatus,
  normalizeAccreditation,
  normalizeAddress,
  normalizeWilayahName,
} from "../utils/normalizer.js";
import { KemendikdasmenAdapter } from "../scrapers/kemendikdasmen-adapter.js";
import { SchoolsScraperRunner } from "../scrapers/schools-runner.js";
import { WilayahScraperRunner } from "../scrapers/wilayah-runner.js";
import { PddiktiAdapter } from "../scrapers/pddikti-adapter.js";
import { UniversitiesScraperRunner } from "../scrapers/pt-runner.js";
import { VillagesScraperRunner } from "../scrapers/villages-runner.js";
import { buildSchoolsStaticApi } from "../builders/schools-sharder.js";
import { buildWilayahStaticApi } from "../builders/wilayah-builder.js";
import { buildUniversitiesStaticApi } from "../builders/pt-builder.js";
import { buildVillagesStaticApi } from "../builders/villages-builder.js";
import { buildSearchAndSdk } from "../builders/search-builder.js";
import { buildGeoSpatialAndPostal } from "../builders/geo-spatial-builder.js";
import { buildAnalyticsApi } from "../builders/analytics-builder.js";
import { buildDatabaseExports } from "../builders/database-exporter.js";
import { buildValidationAndQuality } from "../builders/quality-builder.js";
import { buildDiffAndChangelog } from "../builders/diff-builder.js";
import { buildDocsSite } from "../builders/docs-builder.js";
import { startIkiApiServer } from "../server/api-server.js";
import { ACTION, InteractiveSession } from "./prompts.js";

const config = getConfig();
const logger = createLogger("cli", config.logLevel);
const checkpoints = new CheckpointManager(config.paths.checkpointDir);

function createRunners({ concurrency = null, regencyConcurrency = null, minDelayMs = null } = {}) {
  const effectiveConcurrency = concurrency ?? config.http.concurrency;
  const effectiveDelay = minDelayMs ?? config.http.minDelayMs;

  const httpClient = new HttpClient({
    ...config.http,
    concurrency: effectiveConcurrency,
    minDelayMs: effectiveDelay,
    logger: logger.child("http"),
  });
  const adapter = new KemendikdasmenAdapter({
    httpClient,
    sekolahKitaUrl: config.sources.sekolahKitaUrl,
    portalDataUrl: config.sources.portalDataUrl,
    pageSize: config.sources.pageSize,
    logger: logger.child("kemendikdasmen"),
  });
  return {
    adapter,
    schoolsRunner: new SchoolsScraperRunner({
      adapter,
      checkpoints,
      rawDir: config.paths.rawDir,
      concurrency: effectiveConcurrency,
      regencyConcurrency: regencyConcurrency ?? 1,
      pageSize: config.sources.pageSize,
      logger: logger.child("schools"),
    }),
    wilayahRunner: new WilayahScraperRunner({
      adapter,
      checkpoints,
      rawDir: config.paths.rawDir,
      logger: logger.child("wilayah"),
    }),
    pddiktiAdapter: new PddiktiAdapter({
      httpClient,
      logger: logger.child("pddikti"),
    }),
    universitiesRunner: new UniversitiesScraperRunner({
      checkpoints,
      rawDir: config.paths.rawDir,
      logger: logger.child("universities"),
    }),
    villagesRunner: new VillagesScraperRunner({
      httpClient,
      checkpoints,
      rawDir: config.paths.rawDir,
      logger: logger.child("villages"),
    }),
  };
}

function parseFlags(args) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    // Pemisah POSIX: setelah "--" mentah semua jadi operan (mis. teks
    // normalize berawalan "--" atau nama job "--help" tak lagi dimakan flag).
    if (token === "--") {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }
    const key = token.slice(2);
    const eqIdx = key.indexOf("=");
    if (eqIdx !== -1) {
      flags[key.slice(0, eqIdx)] = key.slice(eqIdx + 1);
      continue;
    }
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { flags, positionals };
}

function parsePositiveInt(val) {
  if (val === undefined || val === null || val === true) return null;
  const num = Number.parseInt(String(val), 10);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function parseNonNegativeInt(val) {
  if (val === undefined || val === null || val === true) return null;
  const num = Number.parseInt(String(val), 10);
  return Number.isInteger(num) && num >= 0 ? num : null;
}

// Flag sah per perintah: typo (--noreleases, --konkurensi) dulu diam-diam
// diabaikan dan perintah jalan dengan nilai bawaan yang mengejutkan.
const KNOWN_FLAGS = {
  global: new Set(["help", "doctor", "status", "normalize", "reset"]),
  "scrape:schools": new Set(["province", "regency", "shard", "regency-concurrency", "limit-regencies", "limit", "enrich", "limit-enrich", "concurrency", "delay", "retry-failed", "fresh"]),
  "scrape:wilayah": new Set(["no-kabupaten-geo", "fresh"]),
  "scrape:villages": new Set(["fresh", "source"]),
  "scrape:universities": new Set(["keyword", "seed-csv", "fresh"]),
  "enrich:schools": new Set(["province", "regency", "shard", "limit", "limit-enrich", "concurrency", "delay"]),
  "build:schools": new Set(["no-releases"]),
  "build:wilayah": new Set(["no-releases"]),
  "build:universities": new Set([]),
  "build:villages": new Set([]),
  "build:search": new Set([]),
  "build:geo": new Set([]),
  "build:analytics": new Set([]),
  "build:db": new Set(["no-sqlite"]),
  "build:quality": new Set(["strict"]),
  "build:diff": new Set(["no-baseline"]),
  "build:docs": new Set([]),
  "build:all": new Set(["no-releases", "no-sqlite"]),
  validate: new Set(["strict"]),
  serve: new Set(["host", "port", "api-key", "rate-limit"]),
  normalize: new Set([]),
  status: new Set([]),
  reset: new Set([]),
  doctor: new Set([]),
  probe: new Set([]),
};

const NUMERIC_FLAGS = {
  "regency-concurrency": parsePositiveInt,
  "limit-regencies": parsePositiveInt,
  limit: parsePositiveInt,
  "limit-enrich": parsePositiveInt,
  concurrency: parsePositiveInt,
  delay: parseNonNegativeInt,
  port: parsePositiveInt,
  "rate-limit": parseNonNegativeInt,
};

function warnUnknownAndInvalidFlags(cmd, subcmd, flags) {
  // Hanya scrape/enrich/build yang punya subperintah; normalize/reset memakai
  // posisi kedua sebagai operan ("SMAN 1", nama job), bukan subperintah.
  const key =
    (cmd === "scrape" || cmd === "enrich" || cmd === "build") && subcmd ? `${cmd}:${subcmd}` : cmd;
  const allowed = KNOWN_FLAGS[key];
  if (!allowed) return;
  for (const name of Object.keys(flags)) {
    if (KNOWN_FLAGS.global.has(name) || allowed.has(name)) continue;
    logger.warn(`Flag tak dikenal diabaikan: --${name} (lihat --help).`);
  }
  for (const [name, parser] of Object.entries(NUMERIC_FLAGS)) {
    if (!(name in flags) || !allowed.has(name)) continue;
    if (parser(flags[name]) === null) {
      logger.warn(`Nilai --${name} tak valid ("${flags[name]}"), pakai nilai bawaan.`);
    }
  }
}

function printHelp() {
  console.log(`
IkiApi CLI v1.2.0 - GitHub-Native Pro Platform (Analytics · Web Components · Multi-SDK · PWA)

Penggunaan:
  node src/cli/index.js                                  Jalankan mode interaktif
  node src/cli/index.js doctor                           Cek environment, native fetch & SQLite FTS5
  node src/cli/index.js probe                            Uji koneksi live Sekolah Kita, Portal Data, & GeoJSON
  node src/cli/index.js scrape schools [opsi]            Scrape sekolah nasional 514 kab/kota
    --province <kode>            Filter 1 provinsi (mis. 020000 Jawa Barat)
    --regency <kode>             Filter 1 kab/kota (mis. 026600 Kota Depok)
    --shard <k>/<n>              Pecah 514 kab/kota jadi N shard paralel (mis. 1/8)
    --regency-concurrency <n>    Jumlah kab/kota paralel sekaligus (default: 1, turbo: 3)
    --limit-regencies <n>        Batasi jumlah kab/kota (alias: --limit <n>)
    --enrich                     Sekaligus tarik full-detail (koordinat, siswa, guru, kurikulum)
    --limit-enrich <n>           Batasi jumlah sekolah yang di-enrich per kab/kota
    --concurrency <n>            Override jumlah HTTP request paralel
    --delay <ms>                 Override jeda antar request (ms)
    --retry-failed               Ulangi kab/kota yang sebelumnya gagal
    --fresh                      Reset checkpoint & mulai dari awal
  node src/cli/index.js scrape wilayah [--no-kabupaten-geo] [--fresh]  Tarik 38 provinsi, 514 kab/kota + 552 GeoJSON
  node src/cli/index.js scrape villages [--fresh] [--source cahyadsn|edwardsamuel]  Tarik 83rb+ desa/kelurahan (default: cahyadsn Kepmendagri 2025, MIT)
  node src/cli/index.js scrape universities [--keyword "universitas"] [--seed-csv data/seed/universities-national.csv] [--fresh]
                                                         Tarik kampus (gateway, fallback seed resmi bila mati)
  node src/cli/index.js enrich schools [opsi]            Perkaya data mentah yang sudah ada (--shard, --province, --regency, --limit, --limit-enrich, --concurrency, --delay)
  node src/cli/index.js build schools [--no-releases]    Bangun Static JSON API v1 (Modul 1 Sekolah)
  node src/cli/index.js build wilayah [--no-releases]    Bangun Static JSON API v1 (Modul 2 Wilayah & GeoJSON)
  node src/cli/index.js build villages                      Bangun Static JSON API v1 (Desa/Kelurahan per kab)
  node src/cli/index.js build universities                    Bangun Static JSON API v1 (Modul 3 PT PDDikti)
  node src/cli/index.js build search                     Bangun indeks pencarian zero-backend & dist/sdk/iki-api.{mjs,d.ts}
  node src/cli/index.js build geo                        Bangun tile spasial GPS (/v1/geo-index) & API Kode Pos (/v1/postal)
  node src/cli/index.js build analytics                  Bangun agregasi analitik pendidikan (/v1/analytics/*)
  node src/cli/index.js build db [--no-sqlite]           Bangun SQL seed (.sql.gz) & SQLite FTS5 (.sqlite.gz)
  node src/cli/index.js build quality [--strict]         Jalankan validasi data, badges Shields.io, & SHA256SUMS.txt
  node src/cli/index.js build diff [--no-baseline]       Bangun diff-latest.json & changelog.json
  node src/cli/index.js build docs                       Bangun IkiApi Studio UI, openapi.json & .nojekyll
  node src/cli/index.js build all [--no-releases] [--no-sqlite]  Bangun seluruh pipeline end-to-end
  node src/cli/index.js validate [--strict]              Jalankan Quality Gate & cetak laporan validasi
  node src/cli/index.js serve [--host 127.0.0.1] [--port 8787] [--api-key <key>] [--rate-limit 120]
                                                         Jalankan Self-Hosted REST API server (zero-dependency)
  node src/cli/index.js status                           Lihat status semua checkpoint job
  node src/cli/index.js normalize "<nama>"               Uji normalisasi nama sekolah & wilayah
  node src/cli/index.js reset <nama-job>                 Hapus checkpoint job tertentu
  node src/cli/index.js --help                           Tampilkan bantuan ini

Alias flag global: --doctor, --status, --normalize "<nama>", --reset <nama-job>.
Kode keluar: 0 sukses, 1 error runtime/validasi, 2 salah pakai (perintah/argumen tak dikenal).
`);
}

async function writeUnifiedCatalog(overrides = {}) {
  const v1Dir = path.join(config.paths.distDir, "v1");
  // Satu modul korup (mis. build lama terpotong) tidak boleh menggagalkan
  // katalog gabungan: modul itu tercatat null, sisanya tetap terbit.
  const schoolsMeta = await readJsonLenient(path.join(v1Dir, "meta.json"), null, logger);
  const wilayahMeta = await readJsonLenient(path.join(v1Dir, "wilayah", "meta.json"), null, logger);
  const searchManifest = await readJsonLenient(path.join(v1Dir, "search", "manifest.json"), null, logger);
  const geoManifest = await readJsonLenient(path.join(v1Dir, "geo-index", "manifest.json"), null, logger);
  const postalManifest = await readJsonLenient(path.join(v1Dir, "postal", "index.json"), null, logger);
  const analyticsNational = await readJsonLenient(path.join(v1Dir, "analytics", "national.json"), null, logger);
  const qualityReport = await readJsonLenient(path.join(v1Dir, "quality-report.json"), null, logger);
  const diffLatest = await readJsonLenient(path.join(v1Dir, "diff-latest.json"), null, logger);
  const universitiesMeta = await readJsonLenient(path.join(v1Dir, "universities", "meta.json"), null, logger);
  const villagesMeta = await readJsonLenient(path.join(v1Dir, "wilayah", "villages", "meta.json"), null, logger);
  const prevCatalog = await readJsonLenient(path.join(v1Dir, "catalog.json"), null, logger);

  const catalog = {
    name: "IkiApi Validated Open API",
    version: "v1",
    engine_version: "1.2.0",
    generated_at: buildTimestamp(),
    maintainer: "RizukiDesz (https://www.rizuku.my.id/)",
    repository: "https://github.com/rizuku-v2/iki-api-id",
    modules: {
      schools: schoolsMeta || null,
      wilayah_geojson: wilayahMeta || null,
      search: searchManifest
        ? { totals: searchManifest.totals, endpoints: searchManifest.endpoints }
        : null,
      geo_spatial: geoManifest
        ? { totals: geoManifest.totals, endpoints: geoManifest.endpoints }
        : null,
      postal: postalManifest
        ? { totals: postalManifest.totals, endpoints: postalManifest.endpoints }
        : null,
      analytics: analyticsNational
        ? {
            totals: analyticsNational.totals,
            rates_pct: analyticsNational.rates_pct,
            endpoints: {
              national: "/v1/analytics/national.json",
              rankings: "/v1/analytics/rankings.json",
              by_province: "/v1/analytics/province/{province_code}.json",
            },
          }
        : null,
      databases: overrides.dbMeta || prevCatalog?.modules?.databases || null,
      universities: universitiesMeta || prevCatalog?.modules?.universities || null,
      villages: villagesMeta || prevCatalog?.modules?.villages || null,
      diff: diffLatest
        ? {
            is_initial_snapshot: diffLatest.is_initial_snapshot,
            totals: diffLatest.totals,
            diff_endpoint: "/v1/diff-latest.json",
            changelog_endpoint: "/v1/changelog.json",
          }
        : null,
      quality: qualityReport
        ? {
            overall_status: qualityReport.overall_status,
            validity_rate_pct: qualityReport.schools?.validity_rate_pct ?? null,
            report_endpoint: "/v1/quality-report.json",
            anomalies_endpoint: "/v1/anomalies-sample.json",
            badges: {
              schools: "/v1/badges/schools.json",
              wilayah: "/v1/badges/wilayah.json",
              quality: "/v1/badges/quality.json",
            },
          }
        : null,
    },
  };

  await writeJsonAtomic(path.join(v1Dir, "catalog.json"), catalog, { pretty: true });
  return catalog;
}

async function runDoctor() {
  const major = Number.parseInt(process.versions.node.split(".")[0], 10);
  let hasSqlite = false;
  try {
    await import("node:sqlite");
    hasSqlite = true;
  } catch {
    hasSqlite = false;
  }

  await ensureDir(config.paths.dataDir);
  await ensureDir(config.paths.checkpointDir);
  await ensureDir(config.paths.distDir);

  console.log("\n--- IkiApi Environment Doctor ---");
  console.log(`OS              : ${os.platform()} ${os.release()} (${os.arch()})`);
  const okNode = major >= 20;
  const okFetch = typeof globalThis.fetch === "function";
  console.log(`Node.js         : v${process.versions.node} ${okNode ? "[OK]" : "[BUTUH >=20]"}`);
  console.log(`Native fetch    : ${okFetch ? "[OK]" : "[TIDAK TERSEDIA]"}`);
  console.log(`Native SQLite   : ${hasSqlite ? "[OK - FTS5 Ready]" : "[OPSIONAL - Skip SQLite]"}`);
  console.log(`Workspace Root  : ${config.paths.root}`);
  console.log(`Sekolah Kita    : ${config.sources.sekolahKitaUrl}`);
  console.log(`Portal Data     : ${config.sources.portalDataUrl}`);
  console.log(`Concurrency     : ${config.http.concurrency} req parallel | Delay: ${config.http.minDelayMs} ms`);
  if (okNode && okFetch) {
    console.log("Status          : SIAP (v1.2.0 - GitHub-Native Pro: Analytics + Widgets + Multi-SDK + PWA)");
  } else {
    console.log("Status          : BELUM SIAP (perbaiki item bertanda BUTUH/TIDAK TERSEDIA di atas)");
    process.exitCode = 1;
  }
}

async function runProbe() {
  console.log("\n--- Probe Live API Kemendikdasmen 2027 (Modul 1 & 2) ---");
  const { adapter } = createRunners();
  const res = await adapter.probe();
  if (!res.ok) {
    console.error("Status: GAGAL terhubung ke API 2027.");
    process.exitCode = 1;
    return;
  }

  console.log(`Status          : OK (${res.elapsedMs}ms)`);
  console.log(`Wilayah Indeks  : ${res.provincesCount} provinsi, ${res.regenciesCount} kab/kota`);
  console.log(`GeoJSON Prov    : ${res.geoProvincesCount} poligon provinsi`);
  console.log(`Bentuk Sekolah  : ${res.bentukCount} jenis`);
  console.log(`Total Nasional  : ${res.totalSchoolsAvailable.toLocaleString("id-ID")} satuan pendidikan`);
  console.log(`Filter Depok    : ${res.depokFilterCount.toLocaleString("id-ID")} satuan pendidikan`);
  if (res.sampleSchool) {
    const s = res.sampleSchool;
    console.log(`Contoh Sekolah  : ${s.npsn} - ${s.name} (${s.stage}, Akreditasi: ${s.accreditation ?? "-"})`);
    console.log(`Kurikulum       : ${s.curriculum ?? "-"} | Siswa: ${s.stats?.students ?? "-"} | Guru: ${s.stats?.teachers ?? "-"}`);
  }
}

async function runScrapeSchools(options = {}) {
  const { schoolsRunner } = createRunners({
    concurrency: options.concurrency ?? null,
    regencyConcurrency: options.regencyConcurrency ?? 1,
    minDelayMs: options.minDelayMs ?? null,
  });

  const onSigStop = (sig) => () => {
    console.log(`\n[${sig}] Menghentikan scraper dengan aman, menyimpan progres terakhir ke disk...`);
    schoolsRunner.requestStop();
  };
  const onSigInt = onSigStop("SIGINT");
  const onSigTerm = onSigStop("SIGTERM");
  process.once("SIGINT", onSigInt);
  process.once("SIGTERM", onSigTerm);

  try {
    const result = await schoolsRunner.run(options);
    console.log("\n--- Ringkasan Scrape Sekolah 2027 ---");
    if (result.shard) console.log(`Shard              : ${result.shard}`);
    console.log(`Target Kab/Kota    : ${result.totalTargetRegencies}`);
    console.log(`Di-skip (Resume)   : ${result.skippedRegencies}`);
    console.log(`Sukses Sesi Ini    : ${result.processedNow} kab/kota`);
    console.log(`Gagal Sesi Ini     : ${result.failedNow} kab/kota`);
    console.log(`Sekolah Terambil   : ${result.schoolsScrapedNow.toLocaleString("id-ID")} sekolah`);
    console.log(`Diperkaya (Detail) : ${result.schoolsEnrichedNow.toLocaleString("id-ID")} sekolah`);
    console.log(`Status Checkpoint  : ${result.checkpointStatus}`);
  } finally {
    process.off("SIGINT", onSigInt);
    process.off("SIGTERM", onSigTerm);
  }
}

async function runScrapeWilayah({ includeKabupatenGeo = true, fresh = false } = {}) {
  const { wilayahRunner } = createRunners();
  const result = await wilayahRunner.run({ includeKabupatenGeo, fresh });
  console.log("\n--- Ringkasan Scrape Wilayah & GeoJSON Nasional ---");
  console.log(`Provinsi           : ${result.provincesCount}`);
  console.log(`Kabupaten/Kota     : ${result.regenciesCount} (${result.regenciesWithKemendagri} berkode Kemendagri)`);
  console.log(`GeoJSON Provinsi   : ${result.geoProvincesCount} poligon`);
  console.log(`GeoJSON Kab/Kota   : ${result.geoRegenciesCount} poligon`);
  console.log(`Bentuk Pendidikan  : ${result.bentukCount} jenis`);
  console.log(`Status Checkpoint  : ${result.checkpointStatus}`);
}

async function runEnrichSchools(options = {}) {
  const { schoolsRunner } = createRunners({
    concurrency: options.concurrency ?? null,
    minDelayMs: options.minDelayMs ?? null,
  });

  const onSigStop = (sig) => () => {
    console.log(`\n[${sig}] Menghentikan enrichment dengan aman, menyimpan progres terakhir...`);
    schoolsRunner.requestStop();
  };
  const onSigInt = onSigStop("SIGINT");
  const onSigTerm = onSigStop("SIGTERM");
  process.once("SIGINT", onSigInt);
  process.once("SIGTERM", onSigTerm);

  try {
    const result = await schoolsRunner.enrichExistingRawFiles(options);
    console.log("\n--- Ringkasan Enrichment Full-Detail ---");
    if (result.shard) console.log(`Shard              : ${result.shard}`);
    console.log(`File Diperiksa     : ${result.filesScanned}`);
    console.log(`File Diperbarui    : ${result.filesUpdated}`);
    console.log(`Sekolah Diperkaya  : ${result.schoolsEnriched.toLocaleString("id-ID")} sekolah`);
  } finally {
    process.off("SIGINT", onSigInt);
    process.off("SIGTERM", onSigTerm);
  }
}

async function runBuildSchools({ includeReleases = true } = {}) {
  const { meta } = await buildSchoolsStaticApi({
    rawDir: config.paths.rawDir,
    distDir: config.paths.distDir,
    includeReleases,
    logger: logger.child("builder:schools"),
  });
  await writeUnifiedCatalog();

  console.log("\n--- Ringkasan Build Static API v1 (Modul 1: Sekolah) ---");
  console.log(`Total Sekolah      : ${meta.totals.schools.toLocaleString("id-ID")} (${meta.totals.enriched_schools.toLocaleString("id-ID")} full-detail)`);
  console.log(`Provinsi/Kab/Kec   : ${meta.totals.provinces} / ${meta.totals.regencies} / ${meta.totals.districts}`);
  console.log(`Shard Kecamatan    : ${meta.shards.district_files} file`);
  console.log(`Shard NPSN (2/5)   : ${meta.shards.npsn_files} file`);
}

async function runBuildWilayah({ includeReleases = true } = {}) {
  const { meta } = await buildWilayahStaticApi({
    rawDir: config.paths.rawDir,
    distDir: config.paths.distDir,
    includeReleases,
    logger: logger.child("builder:wilayah"),
  });
  await writeUnifiedCatalog();

  console.log("\n--- Ringkasan Build Static API v1 (Modul 2: Wilayah & GeoJSON) ---");
  console.log(`Provinsi/Kab-Kota  : ${meta.totals.provinces} / ${meta.totals.regencies} (${meta.totals.regencies_with_kemendagri} Kemendagri)`);
  console.log(`GeoJSON Provinsi   : ${meta.totals.geojson_provinces} poligon (${meta.shards.province_geojson_files} shard Kemendagri)`);
  console.log(`GeoJSON Kab/Kota   : ${meta.totals.geojson_regencies} poligon (${meta.shards.regency_geojson_files} shard provinsi)`);
}

async function runScrapeUniversities({ keyword = "universitas", seedCsv = null, fresh = false } = {}) {
  const { pddiktiAdapter, universitiesRunner } = createRunners();
  universitiesRunner.adapter = pddiktiAdapter;
  const result = await universitiesRunner.run({ keyword, seedCsvPath: seedCsv || undefined, fresh });
  console.log("\n--- Ringkasan Scrape Perguruan Tinggi PDDikti ---");
  console.log(`Kampus             : ${result.total}`);
  console.log(`Sumber             : ${result.origin}`);
  console.log(`Status Checkpoint  : ${result.checkpointStatus}`);
}

async function runScrapeVillages({ fresh = false, source = null } = {}) {
  const { villagesRunner } = createRunners();
  const result = await villagesRunner.run({ fresh, source });
  console.log("\n--- Ringkasan Scrape Desa/Kelurahan ---");
  console.log(`Sumber             : ${result.source}`);
  console.log(`Provinsi           : ${result.provincesCount}`);
  console.log(`Kabupaten/Kota     : ${result.regenciesCount}`);
  console.log(`Kecamatan          : ${result.districtsCount}`);
  console.log(`Desa/Kelurahan     : ${result.villagesCount.toLocaleString("id-ID")}`);
  console.log(`Status Checkpoint  : ${result.checkpointStatus}`);
}

async function runBuildVillages() {
  const { meta } = await buildVillagesStaticApi({
    rawDir: config.paths.rawDir,
    distDir: config.paths.distDir,
    logger: logger.child("builder:villages"),
  });
  await writeUnifiedCatalog();
  console.log("\n--- Ringkasan Build Desa/Kelurahan ---");
  console.log(`Desa/Kelurahan     : ${meta.totals.villages.toLocaleString("id-ID")} di ${meta.totals.districts} kecamatan`);
  console.log(`Match ke dapodik   : ${meta.totals.match_rate_pct}% kecamatan`);
}

async function runBuildUniversities() {
  const { meta } = await buildUniversitiesStaticApi({
    rawDir: config.paths.rawDir,
    distDir: config.paths.distDir,
    logger: logger.child("builder:universities"),
  });
  await writeUnifiedCatalog();
  console.log("\n--- Ringkasan Build Static API v1 (Modul 3: PT PDDikti) ---");
  console.log(`Kampus             : ${meta.totals.universities} (${meta.totals.provinces} provinsi, origin=${meta.origin})`);
}

async function runBuildSearch() {
  const manifest = await buildSearchAndSdk({
    distDir: config.paths.distDir,
    logger: logger.child("builder:search"),
  });
  await writeUnifiedCatalog();

  console.log("\n--- Ringkasan Build Zero-Backend Search & SDK ---");
  console.log(`Sekolah Terindeks  : ${manifest.totals.indexed_schools.toLocaleString("id-ID")}`);
  console.log(`Shard Kab/Kota     : ${manifest.totals.regency_shards} file`);
  console.log(`Shard Token Prefix : ${manifest.totals.token_shards} file (${manifest.totals.unique_tokens} token unik)`);
  console.log(`Official SDKs      : dist/sdk/{iki-api.mjs, iki-api.d.ts, iki-api.py, IkiApiClient.php}`);
  console.log(`Web Components     : dist/widgets/iki-api-widgets.mjs`);
}

async function runBuildGeoPostal() {
  const res = await buildGeoSpatialAndPostal({
    distDir: config.paths.distDir,
    logger: logger.child("builder:geo"),
  });
  await writeUnifiedCatalog();

  console.log("\n--- Ringkasan Build Geo-Spatial GPS & Kode Pos ---");
  console.log(`Sekolah GPS Tile   : ${res.geo.totals.indexed_schools.toLocaleString("id-ID")} (${res.geo.totals.tiles} tile 0.25 deg)`);
  console.log(`Kode Pos Unik      : ${res.postal.totals.unique_postal_codes.toLocaleString("id-ID")} (${res.postal.totals.prefix_shards} shard 3-digit)`);
}

async function runBuildAnalytics() {
  const res = await buildAnalyticsApi({
    distDir: config.paths.distDir,
    logger: logger.child("builder:analytics"),
  });
  await writeUnifiedCatalog();

  console.log("\n--- Ringkasan Build Analytics API ---");
  console.log(`Sekolah Dianalisis : ${res.totals.schools.toLocaleString("id-ID")} (${res.totals.provinces} prov, ${res.totals.regencies} kab/kota)`);
  console.log(`Total Siswa / Guru : ${res.totals.students.toLocaleString("id-ID")} / ${res.totals.teachers.toLocaleString("id-ID")}`);
}

async function runBuildDb({ includeSqlite = true } = {}) {
  const dbMeta = await buildDatabaseExports({
    distDir: config.paths.distDir,
    includeSqlite,
    logger: logger.child("builder:db"),
  });
  await writeUnifiedCatalog({ dbMeta });

  console.log("\n--- Ringkasan Build Database Exports ---");
  console.log(`Arsip Database     : ${dbMeta.artifacts.join(", ")}`);
  console.log(`SQLite FTS5        : ${dbMeta.sqlite_fts5_enabled ? "AKTIF" : "TIDAK AKTIF"}`);
  return dbMeta;
}

async function runBuildDiff({ updateBaseline = true } = {}) {
  const diff = await buildDiffAndChangelog({
    dataDir: config.paths.dataDir,
    distDir: config.paths.distDir,
    updateBaseline,
    logger: logger.child("builder:diff"),
  });
  await writeUnifiedCatalog();

  console.log("\n--- Ringkasan Snapshot Diff & Changelog ---");
  console.log(`Initial Snapshot   : ${diff.is_initial_snapshot}`);
  console.log(`Total Sekolah      : ${diff.totals.current_schools.toLocaleString("id-ID")} (net ${diff.totals.net_delta >= 0 ? "+" : ""}${diff.totals.net_delta})`);
  console.log(`Tambah / Hapus     : +${diff.totals.added} / -${diff.totals.removed} | Akreditasi berubah: ${diff.totals.accreditation_changed}`);
}

async function runValidate({ strict = false } = {}) {
  const report = await buildValidationAndQuality({
    distDir: config.paths.distDir,
    logger: logger.child("validator"),
  });
  await writeUnifiedCatalog();

  console.log("\n--- Laporan Validasi & Quality Gate IkiApi ---");
  console.log(`Status Global      : ${report.overall_status.toUpperCase()}`);
  console.log(`Sekolah Valid      : ${report.schools.valid.toLocaleString("id-ID")} / ${report.schools.total.toLocaleString("id-ID")} (${report.schools.validity_rate_pct}%)`);
  console.log(`Tier Kualitas      : verified=${report.schools.tiers.verified}, indexed=${report.schools.tiers.indexed}, flagged=${report.schools.tiers.flagged}, invalid=${report.schools.tiers.invalid}`);
  console.log(`Wilayah & GeoJSON  : ${report.wilayah_geojson.valid ? "PASS" : "FAIL"} (${report.wilayah_geojson.totals.provinces} prov, ${report.wilayah_geojson.totals.regencies} kab/kota, ${report.wilayah_geojson.totals.geojson_provinces + report.wilayah_geojson.totals.geojson_regencies} poligon)`);
  console.log(`Modul Tambahan     : ${report.modules.valid ? "PASS" : "FAIL"} (kampus ${report.modules.totals.universities}, desa ${report.modules.totals.villages}, kodepos ${report.modules.totals.postal_codes}, GPS ${report.modules.totals.geo_indexed_schools})`);
  console.log(`SHA256 Checksums   : ${Object.keys(report.release_checksums).length} file (dist/releases/SHA256SUMS.txt)`);
  console.log(`Laporan Lengkap    : dist/v1/quality-report.json`);

  if (strict && report.overall_status !== "passed") {
    logger.error("Strict Quality Gate GAGAL! Periksa dist/v1/anomalies-sample.json.");
    process.exitCode = 1;
  }
  return report;
}

async function runBuildDocs() {
  const res = await buildDocsSite({
    distDir: config.paths.distDir,
    logger: logger.child("builder:docs"),
  });
  console.log("\n--- Ringkasan Build IkiApi Studio UI & OpenAPI ---");
  console.log(`File Dibuat        : ${res.files.map((f) => `dist/${f}`).join(", ")}`);
}

// Pesan saja tak cukup untuk diagnosis (lokasi lempar hilang, musti rerun):
// sertakan rantai cause + stack. Logger melipat newline jadi satu baris aman.
function formatSkippedModule(err) {
  const msg = err?.message || String(err);
  const cause = err?.cause ? ` | cause: ${err.cause?.message || String(err.cause)}` : "";
  const stack = err?.stack ? ` | stack: ${err.stack}` : "";
  return `${msg}${cause}${stack}`;
}

async function runBuildAll({ includeReleases = true, includeSqlite = true } = {}) {
  let builtAny = false;
  try {
    await runBuildSchools({ includeReleases });
    builtAny = true;
  } catch (err) {
    logger.warn(`Modul 1 Sekolah dilewati: ${formatSkippedModule(err)}`);
  }
  try {
    await runBuildWilayah({ includeReleases });
    builtAny = true;
  } catch (err) {
    logger.warn(`Modul 2 Wilayah dilewati: ${formatSkippedModule(err)}`);
  }
  try {
    await runBuildUniversities();
    builtAny = true;
  } catch (err) {
    logger.warn(`Modul 3 PT dilewati: ${formatSkippedModule(err)}`);
  }
  try {
    await runBuildVillages();
    builtAny = true;
  } catch (err) {
    logger.warn(`Desa/Kelurahan dilewati: ${formatSkippedModule(err)}`);
  }
  if (!builtAny) {
    throw new Error("Tidak ada data mentah yang bisa di-build. Jalankan scrape terlebih dahulu.");
  }

  await runBuildSearch();
  await runBuildGeoPostal();
  await runBuildAnalytics();
  if (includeReleases) {
    await runBuildDb({ includeSqlite });
    await runBuildDiff({ updateBaseline: true });
  }
  await runValidate({ strict: false });
  await runBuildDocs();
  console.log("\nPipeline v1.2.0 GitHub-Native Pro selesai! Manifest gabungan: dist/v1/catalog.json");
}

async function runServe({ host = null, port = null, apiKey = null, rateLimit = null } = {}) {
  const bindHost = host || process.env.IKI_API_HOST || "127.0.0.1";
  const bindPort = port ?? (parsePositiveInt(process.env.IKI_API_PORT) || 8787);
  const key = apiKey ?? process.env.IKI_API_KEY ?? "";
  const limit = rateLimit ?? (parseNonNegativeInt(process.env.IKI_RATE_LIMIT) ?? 120);

  const { server } = await startIkiApiServer({
    distDir: config.paths.distDir,
    host: bindHost,
    port: bindPort,
    apiKey: key,
    rateLimitPerMinute: limit,
    logger: logger.child("server"),
  });

  console.log(`\nTekan Ctrl+C untuk menghentikan server.`);
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    const shutdown = () => {
      console.log("\nMenutup server IkiApi REST API dengan aman...");
      // Koneksi in-flight/keep-alive menahan close() selamanya sehingga
      // docker stop menggantung sampai SIGKILL: paksa tutup setelah 10 detik.
      const force = setTimeout(() => {
        try {
          if (typeof server.closeAllConnections === "function") server.closeAllConnections();
        } catch {
          // abaikan, finish() di bawah tetap membebaskan shutdown
        }
        finish();
      }, 10_000);
      if (typeof force.unref === "function") force.unref();
      server.close(() => {
        clearTimeout(force);
        finish();
      });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  });
}

async function runStatus() {
  const jobs = await checkpoints.listJobs();
  console.log("\n--- Status Checkpoint Job ---");
  if (jobs.length === 0) {
    console.log("Belum ada checkpoint aktif.");
    return;
  }
  for (const job of jobs) {
    console.log(
      `- ${job.job} | status=${job.status} | sukses=${job.stats?.succeeded ?? 0} | gagal=${job.stats?.failed ?? 0} | update=${job.updatedAt}`
    );
  }
}

function runNormalizePreview(rawName, rawNpsn = "", rawStatus = "", rawAcc = "", rawAddr = "") {
  console.log("\n--- Hasil Normalisasi ---");
  console.log(`Input           : ${rawName}`);
  console.log(`Nama Sekolah    : ${normalizeSchoolName(rawName)}`);
  console.log(`Nama Wilayah    : ${normalizeWilayahName(rawName)}`);
  if (rawNpsn) console.log(`NPSN Valid      : ${normalizeNpsn(rawNpsn) ?? "TIDAK VALID"}`);
  if (rawStatus) console.log(`Status          : ${normalizeStatus(rawStatus) ?? "TIDAK VALID"}`);
  if (rawAcc) console.log(`Akreditasi      : ${normalizeAccreditation(rawAcc) ?? "NULL"}`);
  if (rawAddr) console.log(`Alamat          : ${normalizeAddress(rawAddr) ?? "NULL"}`);
}

async function runScrapeWizard(session) {
  let step = 0;
  const opts = {
    province: "",
    regency: "",
    regencyConcurrency: 1,
    concurrency: null,
    minDelayMs: null,
    limitRegencies: null,
    limitEnrich: null,
    enrich: false,
    retryFailedOnly: false,
  };

  while (step >= 0 && step < 5) {
    if (step === 0) {
      const mode = await session.selectMenu(
        "Pilih Cakupan Scrape Sekolah 2027",
        [
          { label: "TURBO Nasional 514 Kab/Kota (560rb+ sekolah, 3 kab paralel)", value: "turbo_national" },
          { label: "Smoke Test Cepat (Kota Depok + 30 sekolah Full-Detail)", value: "sample" },
          { label: "Filter berdasarkan Kode Provinsi / Kab-Kota", value: "filtered" },
          { label: "Full Nasional 514 Kab/Kota + Full-Detail (Auto-Save & Resume)", value: "full_rich" },
          { label: "Retry Khusus Kab/Kota yang Gagal", value: "retry" },
        ],
        { allowBack: true }
      );
      if (mode === ACTION.CANCEL || mode === ACTION.BACK) return mode;
      opts.province = "";
      opts.regency = "";
      opts.regencyConcurrency = 1;
      opts.concurrency = null;
      opts.minDelayMs = null;
      opts.limitRegencies = null;
      opts.limitEnrich = null;
      opts.enrich = false;
      opts.retryFailedOnly = false;

      if (mode === "turbo_national") {
        opts.regencyConcurrency = 3;
        opts.concurrency = 8;
        opts.minDelayMs = 80;
        step = 4;
      } else if (mode === "sample") {
        opts.province = "020000";
        opts.regency = "026600";
        opts.enrich = true;
        opts.limitEnrich = 30;
        step = 4;
      } else if (mode === "full_rich") {
        opts.enrich = true;
        opts.concurrency = 6;
        opts.minDelayMs = 100;
        step = 4;
      } else if (mode === "retry") {
        opts.retryFailedOnly = true;
        step = 4;
      } else {
        step = 1;
      }
    } else if (step === 1) {
      const val = await session.ask("Kode Provinsi (mis. 020000 Jabar, 010000 DKI, Enter untuk semua)", {
        allowBack: true,
        allowEmpty: true,
      });
      if (val === ACTION.CANCEL) return ACTION.CANCEL;
      if (val === ACTION.BACK) {
        step = 0;
        continue;
      }
      opts.province = val;
      step = 2;
    } else if (step === 2) {
      const val = await session.ask("Kode Kab/Kota (mis. 026600 Kota Depok, Enter untuk semua)", {
        allowBack: true,
        allowEmpty: true,
      });
      if (val === ACTION.CANCEL) return ACTION.CANCEL;
      if (val === ACTION.BACK) {
        step = 1;
        continue;
      }
      opts.regency = val;
      step = 3;
    } else if (step === 3) {
      const val = await session.ask("Tarik full-detail per sekolah (koordinat, siswa, guru, kurikulum)? (y/n)", {
        allowBack: true,
        defaultValue: "n",
      });
      if (val === ACTION.CANCEL) return ACTION.CANCEL;
      if (val === ACTION.BACK) {
        step = 2;
        continue;
      }
      opts.enrich = ["y", "ya", "yes"].includes(val.toLowerCase());
      step = 4;
    } else if (step === 4) {
      const confirm = await session.ask("Mulai scrape sekarang? ketik 'ya' untuk lanjut", {
        allowBack: true,
        defaultValue: "ya",
      });
      if (confirm === ACTION.CANCEL) return ACTION.CANCEL;
      if (confirm === ACTION.BACK) {
        step = opts.province || opts.regency ? 3 : 0;
        continue;
      }
      if (confirm.toLowerCase() !== "ya" && confirm.toLowerCase() !== "y") {
        console.log("Scrape dibatalkan, kembali ke menu utama.");
        return ACTION.BACK;
      }
      session.suspend();
      try {
        await runScrapeSchools({
          province: opts.province || undefined,
          regency: opts.regency || undefined,
          regencyConcurrency: opts.regencyConcurrency,
          concurrency: opts.concurrency,
          minDelayMs: opts.minDelayMs,
          limitRegencies: opts.limitRegencies || undefined,
          limitEnrich: opts.limitEnrich || undefined,
          enrich: opts.enrich,
          retryFailedOnly: opts.retryFailedOnly,
        });
      } finally {
        session.resume();
      }
      step = 5;
    }
  }
  return null;
}

async function runInteractive() {
  const session = new InteractiveSession();
  try {
    while (true) {
      const choice = await session.selectMenu("IkiApi CLI v1.2.0", [
        { label: "Doctor (Cek Node.js, native fetch & SQLite FTS5)", value: "doctor" },
        { label: "Probe Live API (Modul 1 Sekolah + Modul 2 Wilayah & GeoJSON)", value: "probe" },
        { label: "Modul 1: Scrape Data Sekolah Nasional (TURBO 514 Kab/Kota)", value: "scrape_schools" },
        { label: "Modul 1: Enrich Full-Detail Data Sekolah (Auto-Resume)", value: "enrich_schools" },
        { label: "Modul 2: Scrape Wilayah Kemendagri/BPS + 552 GeoJSON", value: "scrape_wilayah" },
        { label: "Modul 3: Scrape Data Perguruan Tinggi PDDikti", value: "scrape_universities" },
        { label: "Wilayah: Scrape Desa/Kelurahan (83rb+, seed MIT)", value: "scrape_villages" },
        { label: "Build Max-to-End (API + Search SDK + GPS/Postal + SQLite + Diff + Studio)", value: "build_all" },
        { label: "Validasi & Quality Gate Data (quality-report + SHA256SUMS)", value: "validate" },
        { label: "Jalankan Self-Hosted REST API Server (port 8787)", value: "serve" },
        { label: "Status Checkpoint Scraper", value: "status" },
        { label: "Reset Checkpoint Job", value: "reset" },
      ]);

      if (choice === ACTION.CANCEL) {
        console.log("Keluar dari IkiApi CLI.");
        break;
      }

      if (choice === "doctor") await runDoctor();
      else if (choice === "probe") await runProbe();
      else if (choice === "scrape_schools") {
        const res = await runScrapeWizard(session);
        if (res === ACTION.CANCEL) {
          console.log("Keluar dari IkiApi CLI.");
          break;
        }
      } else if (choice === "scrape_villages") {
        session.suspend();
        try {
          await runScrapeVillages();
        } finally {
          session.resume();
        }
      } else if (choice === "scrape_universities") {
        session.suspend();
        try {
          await runScrapeUniversities();
        } finally {
          session.resume();
        }
      } else if (choice === "enrich_schools") {
        session.suspend();
        try {
          await runEnrichSchools();
        } finally {
          session.resume();
        }
      } else if (choice === "scrape_wilayah") {
        session.suspend();
        try {
          await runScrapeWilayah();
        } finally {
          session.resume();
        }
      } else if (choice === "build_all") await runBuildAll();
      else if (choice === "validate") await runValidate({ strict: false });
      else if (choice === "serve") {
        session.suspend();
        try {
          await runServe();
        } finally {
          session.resume();
        }
      } else if (choice === "status") await runStatus();
      else if (choice === "reset") {
        const jobs = await checkpoints.listJobs();
        if (jobs.length === 0) {
          console.log("\nTidak ada checkpoint untuk direset.");
          continue;
        }
        const jobChoice = await session.selectMenu(
          "Pilih Job untuk Direset",
          jobs.map((j) => ({ label: `${j.job} (${j.status})`, value: j.job })),
          { allowBack: true }
        );
        if (jobChoice === ACTION.CANCEL) break;
        if (jobChoice === ACTION.BACK) continue;
        await checkpoints.reset(jobChoice);
        console.log(`Checkpoint '${jobChoice}' berhasil dihapus.`);
      }
    }
  } finally {
    session.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    await runInteractive();
    return;
  }

  const { flags, positionals } = parseFlags(args);
  const [cmd, subcmd, ...rest] = positionals;
  warnUnknownAndInvalidFlags(cmd, subcmd, flags);

  if (flags.help || cmd === "help" || args.includes("-h")) {
    printHelp();
    return;
  }
  if (cmd === "doctor" || flags.doctor) {
    await runDoctor();
    return;
  }
  if (cmd === "probe") {
    await runProbe();
    return;
  }
  if (cmd === "scrape") {
    if (subcmd === "schools") {
      await runScrapeSchools({
        province: typeof flags.province === "string" ? flags.province : undefined,
        regency: typeof flags.regency === "string" ? flags.regency : undefined,
        shard: typeof flags.shard === "string" ? flags.shard : undefined,
        regencyConcurrency: parsePositiveInt(flags["regency-concurrency"]) ?? 1,
        limitRegencies: parsePositiveInt(flags["limit-regencies"] ?? flags.limit) ?? undefined,
        limitEnrich: parsePositiveInt(flags["limit-enrich"]) ?? undefined,
        concurrency: parsePositiveInt(flags.concurrency),
        minDelayMs: parseNonNegativeInt(flags.delay),
        enrich: Boolean(flags.enrich),
        retryFailedOnly: Boolean(flags["retry-failed"]),
        fresh: Boolean(flags.fresh),
      });
      return;
    }
    if (subcmd === "wilayah") {
      await runScrapeWilayah({
        includeKabupatenGeo: !flags["no-kabupaten-geo"],
        fresh: Boolean(flags.fresh),
      });
      return;
    }
    if (subcmd === "villages") {
      await runScrapeVillages({
        fresh: Boolean(flags.fresh),
        source: typeof flags.source === "string" ? flags.source : null,
      });
      return;
    }
    if (subcmd === "universities") {
      await runScrapeUniversities({
        keyword: typeof flags.keyword === "string" ? flags.keyword : "universitas",
        seedCsv: typeof flags["seed-csv"] === "string" ? flags["seed-csv"] : null,
        fresh: Boolean(flags.fresh),
      });
      return;
    }
    logger.error("Target scrape: 'schools', 'wilayah', 'universities', atau 'villages'. Contoh: npm run scrape:schools:national");
    process.exitCode = 2;
    return;
  }
  if (cmd === "enrich") {
    if (subcmd !== "schools") {
      logger.error("Target enrich yang tersedia: 'schools'. Contoh: npm run enrich:schools");
      process.exitCode = 2;
      return;
    }
    await runEnrichSchools({
      province: typeof flags.province === "string" ? flags.province : undefined,
      regency: typeof flags.regency === "string" ? flags.regency : undefined,
      shard: typeof flags.shard === "string" ? flags.shard : undefined,
      limitFiles: parsePositiveInt(flags.limit) ?? undefined,
      limitEnrich: parsePositiveInt(flags["limit-enrich"]) ?? undefined,
      concurrency: parsePositiveInt(flags.concurrency),
      minDelayMs: parseNonNegativeInt(flags.delay),
    });
    return;
  }
  if (cmd === "build") {
    const includeReleases = !flags["no-releases"];
    const includeSqlite = !flags["no-sqlite"];
    if (subcmd === "schools") {
      await runBuildSchools({ includeReleases });
      return;
    }
    if (subcmd === "wilayah") {
      await runBuildWilayah({ includeReleases });
      return;
    }
    if (subcmd === "universities") {
      await runBuildUniversities();
      return;
    }
    if (subcmd === "villages") {
      await runBuildVillages();
      return;
    }
    if (subcmd === "search") {
      await runBuildSearch();
      return;
    }
    if (subcmd === "geo") {
      await runBuildGeoPostal();
      return;
    }
    if (subcmd === "analytics") {
      await runBuildAnalytics();
      return;
    }
    if (subcmd === "db") {
      await runBuildDb({ includeSqlite });
      return;
    }
    if (subcmd === "quality") {
      await runValidate({ strict: Boolean(flags.strict) });
      return;
    }
    if (subcmd === "diff") {
      await runBuildDiff({ updateBaseline: !flags["no-baseline"] });
      return;
    }
    if (subcmd === "docs") {
      await runBuildDocs();
      return;
    }
    if (subcmd === "all") {
      await runBuildAll({ includeReleases, includeSqlite });
      return;
    }
    logger.error("Target build: 'schools', 'wilayah', 'universities', 'villages', 'search', 'geo', 'analytics', 'db', 'quality', 'diff', 'docs', atau 'all'.");
    process.exitCode = 2;
    return;
  }
  if (cmd === "validate") {
    await runValidate({ strict: Boolean(flags.strict) });
    return;
  }
  if (cmd === "serve") {
    await runServe({
      host: typeof flags.host === "string" ? flags.host : null,
      port: parsePositiveInt(flags.port),
      apiKey: typeof flags["api-key"] === "string" ? flags["api-key"] : null,
      rateLimit: parseNonNegativeInt(flags["rate-limit"]),
    });
    return;
  }
  if (cmd === "status" || flags.status) {
    await runStatus();
    return;
  }
  if (cmd === "normalize" || flags.normalize) {
    // Alias flag global (--normalize "teks"): posisi pertama menempati cmd
    // karena tidak ada kata perintah, jadi ikutkan cmd sebagai operan.
    const operands = cmd === "normalize" ? [subcmd, ...rest] : [cmd, subcmd, ...rest];
    const input = operands.filter(Boolean).join(" ").trim();
    if (!input) {
      logger.error('Contoh penggunaan: node src/cli/index.js normalize "Kec. Pancoran Mas"');
      process.exitCode = 2;
      return;
    }
    runNormalizePreview(input);
    return;
  }
  if (cmd === "reset" || flags.reset) {
    const jobName = cmd === "reset" ? subcmd : (cmd || subcmd);
    if (!jobName) {
      logger.error("Sebutkan nama job. Contoh: node src/cli/index.js reset wilayah-geojson-2027");
      process.exitCode = 2;
      return;
    }
    await checkpoints.reset(jobName);
    logger.info(`Checkpoint '${jobName}' berhasil dihapus.`);
    return;
  }

  logger.error(`Perintah tidak dikenal: ${cmd || args[0]}`);
  // Tempel dari PDF/dokumen sering mengubah "--" jadi en/em dash unicode yang
  // lalu terbaca sebagai perintah, bukan flag: beri petunjuk, bukan sekadar help.
  if (/[\u2013\u2014\u2212]/.test(args.join(" "))) {
    logger.error("Petunjuk: argumen mengandung strip unicode (en/em dash); ganti dengan dua tanda hubung ASCII (--).");
  }
  printHelp();
  process.exitCode = 2;
}

main().catch((err) => {
  logger.error(err.message);
  process.exit(1);
});
