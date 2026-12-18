import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { writeJsonAtomic } from "../src/core/fs-utils.js";
import { readJsonLenient, toFiniteNumber } from "../src/builders/read-lenient.js";
import { buildSchoolsStaticApi } from "../src/builders/schools-sharder.js";
import { buildAnalyticsApi } from "../src/builders/analytics-builder.js";
import { buildGeoSpatialAndPostal } from "../src/builders/geo-spatial-builder.js";
import { buildSearchAndSdk } from "../src/builders/search-builder.js";
import { buildVillagesStaticApi } from "../src/builders/villages-builder.js";
import { buildUniversitiesStaticApi } from "../src/builders/pt-builder.js";
import { buildWilayahStaticApi } from "../src/builders/wilayah-builder.js";
import { buildDatabaseExports } from "../src/builders/database-exporter.js";
import { buildDiffAndChangelog } from "../src/builders/diff-builder.js";
import { buildValidationAndQuality } from "../src/builders/quality-builder.js";
import { overlayEnriched } from "../scripts/overlay-enriched.mjs";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
let hasResvg = true;
try {
  require.resolve("@resvg/resvg-js");
} catch {
  hasResvg = false;
}

function school(npsn, extra = {}) {
  return {
    npsn,
    name: `Sekolah Uji ${npsn}`,
    stage: "SMA",
    status: "N",
    accreditation: "A",
    address: "Jl Uji No 1",
    postal_code: "16432",
    coordinates: { lat: -6.38, lng: 106.82 },
    region: {
      dapodik: {
        province_code: "020000",
        province_name: "Jawa Barat",
        regency_code: "026600",
        regency_name: "Kota Depok",
        district_code: "026600-kec-pancoran-mas",
        district_name: "Pancoran Mas",
      },
    },
    stats: { students: 100, teachers: 10 },
    ...extra,
  };
}

async function writeShard(distDir, prov, file, data) {
  const dir = path.join(distDir, "v1", "schools", "district", prov);
  await mkdir(dir, { recursive: true });
  await writeJsonAtomic(path.join(dir, file), {
    province_code: prov,
    regency_code: "026600",
    district_code: "026600-kec-pancoran-mas",
    district_name: "Pancoran Mas",
    total: data.length,
    data,
  });
}

test("r15 shard campur null/primitif: analytics geo search db tidak crash", async () => {
  const dist = await mkdtemp(path.join(os.tmpdir(), "iki-r15-null-"));
  try {
    await writeShard(dist, "020000", "026600-kec-pancoran-mas.json", [
      null,
      "bukan-objek",
      42,
      school("20200001"),
    ]);
    const analytics = await buildAnalyticsApi({ distDir: dist });
    assert.equal(analytics.totals.schools, 1);
    const geo = await buildGeoSpatialAndPostal({ distDir: dist });
    assert.equal(geo.geo.totals.indexed_schools, 1);
    const search = await buildSearchAndSdk({ distDir: dist });
    assert.equal(search.totals.indexed_schools, 1);
    const db = await buildDatabaseExports({ distDir: dist, includeSqlite: true });
    assert.equal(db.totals.schools, 1);
    assert.ok(db.artifacts.includes("releases/iki-api-seed.sql.gz"));
    const sql = gunzipSync(await readFile(path.join(dist, "releases", "iki-api-seed.sql.gz"))).toString("utf8");
    assert.ok(sql.includes("CREATE TABLE"));
    assert.ok(sql.includes("20200001"));
    if (db.sqlite_fts5_enabled) {
      const st = await stat(path.join(dist, "releases", "iki-api.sqlite.gz"));
      assert.ok(st.size > 100);
    }
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

test("r15 quality: entri null dihitung invalid, checksum rilis tetap jalan", async () => {
  const dist = await mkdtemp(path.join(os.tmpdir(), "iki-r15-quality-"));
  try {
    await writeShard(dist, "020000", "d.json", [school("20200001"), null]);
    await mkdir(path.join(dist, "releases"), { recursive: true });
    await writeFile(path.join(dist, "releases", "dummy.txt"), "isi");
    const report = await buildValidationAndQuality({ distDir: dist });
    assert.equal(report.schools.total, 2);
    assert.equal(report.schools.valid, 1);
    assert.equal(report.schools.invalid, 1);
    const expect = createHash("sha256").update("isi").digest("hex");
    assert.equal(report.release_checksums["releases/dummy.txt"], expect);
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

test("r15 toFiniteNumber: ketat hanya angka JSON", () => {
  assert.equal(toFiniteNumber(5), 5);
  assert.equal(toFiniteNumber(-6.38), -6.38);
  assert.equal(toFiniteNumber("100"), 100);
  assert.equal(toFiniteNumber("-6.38"), -6.38);
  assert.equal(toFiniteNumber(" 42 "), 42);
  assert.equal(toFiniteNumber("1,5"), null);
  assert.equal(toFiniteNumber("abc"), null);
  assert.equal(toFiniteNumber(""), null);
  assert.equal(toFiniteNumber(null), null);
  assert.equal(toFiniteNumber(undefined), null);
  assert.equal(toFiniteNumber(NaN), null);
  assert.equal(toFiniteNumber(Infinity), null);
  assert.equal(toFiniteNumber(true), null);
});

test("r15 stats/koordinat string angka ikut dihitung", async () => {
  const dist = await mkdtemp(path.join(os.tmpdir(), "iki-r15-coerce-"));
  try {
    await writeShard(dist, "020000", "d.json", [
      school("20200001", {
        coordinates: { lat: "-6.38", lng: "106.82" },
        stats: { students: "150", teachers: "15" },
      }),
      school("20200002", { coordinates: null, stats: { students: "1,5", teachers: null } }),
    ]);
    const analytics = await buildAnalyticsApi({ distDir: dist });
    assert.equal(analytics.totals.students, 150);
    assert.equal(analytics.totals.teachers, 15);
    const geo = await buildGeoSpatialAndPostal({ distDir: dist });
    assert.equal(geo.geo.totals.indexed_schools, 1);
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

test("r15 sharder: kode kecamatan telanjang tidak tabrakan antar kab", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-collide-"));
  try {
    const raw = path.join(tmp, "raw", "schools", "regencies");
    const dist = path.join(tmp, "dist");
    await mkdir(raw, { recursive: true });
    const dapFor = (reg) => ({
      province_code: "020000",
      province_name: "Jawa Barat",
      regency_code: reg,
      regency_name: reg === "026600" ? "Kota Depok" : "Kab Bogor",
      district_code: "001",
      district_name: "Sama Nama",
    });
    await writeJsonAtomic(path.join(raw, "026600.json"), {
      schools: [school("20200001", { region: { dapodik: dapFor("026600") } })],
    });
    await writeJsonAtomic(path.join(raw, "026601.json"), {
      schools: [school("20200002", { region: { dapodik: dapFor("026601") } })],
    });
    const warns = [];
    const { summary } = await buildSchoolsStaticApi({
      rawDir: path.join(tmp, "raw"),
      distDir: dist,
      includeReleases: false,
      logger: { warn: (m) => warns.push(m), info: () => {} },
    });
    assert.equal(summary.totals.schools, 2);
    assert.equal(summary.totals.districts, 2);
    const files = await readdir(path.join(dist, "v1", "schools", "district", "020000"));
    assert.deepEqual(files.sort(), ["001.json", "026601-001.json"]);
    assert.ok(warns.some((w) => w.includes("026601-001")));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15 sharder: file bentuk salah diperingat dan dihitung", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-shape-"));
  try {
    const raw = path.join(tmp, "raw", "schools", "regencies");
    await mkdir(raw, { recursive: true });
    await writeJsonAtomic(path.join(raw, "026600.json"), { schools: [school("20200001")] });
    await writeFile(path.join(raw, "aneh.json"), JSON.stringify({ foo: 1 }));
    await writeFile(path.join(raw, "array.json"), JSON.stringify([1, 2]));
    const warns = [];
    const { summary } = await buildSchoolsStaticApi({
      rawDir: path.join(tmp, "raw"),
      distDir: path.join(tmp, "dist"),
      includeReleases: false,
      logger: { warn: (m) => warns.push(m), info: () => {} },
    });
    assert.equal(summary.totals.schools, 1);
    assert.equal(summary.totals.shape_files_skipped, 2);
    assert.equal(warns.length, 2);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15 sharder: nama cadangan Windows disufiks aman", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-reserved-"));
  try {
    const raw = path.join(tmp, "raw", "schools", "regencies");
    await mkdir(raw, { recursive: true });
    await writeJsonAtomic(path.join(raw, "026600.json"), {
      schools: [
        school("20200001", {
          region: {
            dapodik: {
              province_code: "020000",
              province_name: "Jawa Barat",
              regency_code: "026600",
              regency_name: "Kota Depok",
              district_code: "con",
              district_name: "Con",
            },
          },
        }),
      ],
    });
    await buildSchoolsStaticApi({ rawDir: path.join(tmp, "raw"), distDir: path.join(tmp, "dist"), includeReleases: false });
    const files = await readdir(path.join(tmp, "dist", "v1", "schools", "district", "020000"));
    assert.deepEqual(files, ["con_.json"]);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15 desa: entri null dilewati tanpa crash", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-vil-"));
  try {
    const raw = path.join(tmp, "raw", "wilayah-villages");
    await mkdir(raw, { recursive: true });
    await writeJsonAtomic(path.join(raw, "villages-national.json"), {
      source: "uji",
      villages: [
        { code: "3276010001", name: "Desa A", district_code: "3276010" },
        null,
        "junk",
        { code: "3276010002", name: "Desa B", district_code: "3276010" },
      ],
      districts: [{ code: "3276010", name: "Kec A", regency_code: "3276" }, null],
      regencies: [{ code: "3276", name: "Kota Depok" }, null],
      provinces: [{ code: "32", name: "Jawa Barat" }, null],
    });
    const { meta } = await buildVillagesStaticApi({
      rawDir: path.join(tmp, "raw"),
      distDir: path.join(tmp, "dist"),
    });
    assert.equal(meta.totals.villages, 2);
    const shard = JSON.parse(await readFile(path.join(tmp, "dist", "v1", "wilayah", "villages", "regency", "3276.json"), "utf8"));
    assert.equal(shard.total_villages, 2);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15 wilayah: null disaring, geo gzip streaming setara", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-wil-"));
  try {
    const raw = path.join(tmp, "raw", "wilayah");
    await mkdir(raw, { recursive: true });
    await writeJsonAtomic(path.join(raw, "provinces-national.json"), {
      data: [
        { dapodik_code: "020000", kemendagri_code: "32", bps_code: "32", name: "Jawa Barat", slug: "jawa-barat" },
        null,
      ],
    });
    await writeJsonAtomic(path.join(raw, "regencies-national.json"), {
      data: [
        {
          dapodik_code: "026600",
          kemendagri_code: "3276",
          bps_code: "3276",
          name: "Kota Depok",
          name_short: "Depok",
          slug: "kota-depok",
          province_dapodik_code: "020000",
          province_kemendagri_code: "32",
          province_name: "Jawa Barat",
        },
        null,
      ],
    });
    const feat = (extra = {}) => ({
      type: "Feature",
      properties: { kemendagri_code: "32", dapodik_code: "020000", name: 'Kota "Depok"', ...extra },
      geometry: { type: "Point", coordinates: [106.8, -6.4] },
    });
    await writeJsonAtomic(path.join(raw, "provinces.geojson"), { features: [feat(), feat()] });
    await writeJsonAtomic(path.join(raw, "regencies.geojson"), {
      features: [
        {
          type: "Feature",
          properties: {
            dapodik_code: "026600",
            kemendagri_code: "3276",
            province_kemendagri_code: "32",
            province_dapodik_code: "020000",
          },
          geometry: { type: "Point", coordinates: [106.8, -6.4] },
        },
      ],
    });
    const { meta } = await buildWilayahStaticApi({
      rawDir: path.join(tmp, "raw"),
      distDir: path.join(tmp, "dist"),
    });
    assert.equal(meta.totals.provinces, 1);
    assert.equal(meta.totals.regencies, 1);
    assert.equal(meta.shards.province_geojson_files, 1);
    const provGz = gunzipSync(await readFile(path.join(tmp, "dist", "releases", "provinces-indonesia.geojson.gz"))).toString("utf8");
    const provFc = JSON.parse(provGz);
    assert.equal(provFc.type, "FeatureCollection");
    assert.equal(provFc.name, "indonesia-provinces-38");
    assert.equal(provFc.features.length, 2);
    assert.equal(provFc.features[0].properties.name, 'Kota "Depok"');
    const regGz = gunzipSync(await readFile(path.join(tmp, "dist", "releases", "regencies-indonesia.geojson.gz"))).toString("utf8");
    assert.equal(JSON.parse(regGz).features.length, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15 pt: dedupe kode, invalid dihitung, data non-array ditolak", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-pt-"));
  try {
    const raw = path.join(tmp, "raw", "universities");
    await mkdir(raw, { recursive: true });
    await writeJsonAtomic(path.join(raw, "universities-national.json"), {
      origin: "uji",
      data: [
        { code: "001001", name: "Kampus Awal", province_name: "Jawa Barat" },
        { code: "001001", name: "Kampus Duplikat", province_name: "Jawa Barat" },
        null,
        { code: "", name: "" },
        { code: "001002", name: "Kampus Nul", province_name: "Nul" },
      ],
    });
    const { meta } = await buildUniversitiesStaticApi({
      rawDir: path.join(tmp, "raw"),
      distDir: path.join(tmp, "dist"),
    });
    assert.equal(meta.totals.universities, 2);
    assert.equal(meta.totals.duplicates_skipped, 1);
    assert.equal(meta.totals.invalid_skipped, 2);
    const byCode = JSON.parse(await readFile(path.join(tmp, "dist", "v1", "universities", "by-code.json"), "utf8"));
    assert.equal(byCode["001001"].name, "Kampus Awal");
    const provinces = JSON.parse(await readFile(path.join(tmp, "dist", "v1", "universities", "provinces.json"), "utf8"));
    assert.ok(provinces.find((p) => p.slug === "nul_"));

    await writeJsonAtomic(path.join(raw, "universities-national.json"), { data: { salah: true } });
    await assert.rejects(
      () => buildUniversitiesStaticApi({ rawDir: path.join(tmp, "raw"), distDir: path.join(tmp, "dist2") }),
      /bentuk salah/
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15 diff: baseline angka dikoersi, previous unik, changelog junk dibersihkan", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-diff-"));
  try {
    const dist = path.join(tmp, "dist");
    const dataDir = path.join(tmp, "data");
    await writeShard(dist, "020000", "d.json", [school("20200001"), school("20200002")]);
    await mkdir(path.join(dataDir, "baselines"), { recursive: true });
    await writeJsonAtomic(path.join(dataDir, "baselines", "schools-baseline.json"), {
      updated_at: "2020-01-01T00:00:00.000Z",
      total: 4,
      npsn_list: [20200001, "20200002", "20200002", { npsn: "20200002", accreditation: "A" }],
    });
    await writeJsonAtomic(path.join(dist, "v1", "changelog.json"), [
      42,
      "junk",
      { date: "2020-01-01", generated_at: "2020-01-01T00:00:00.000Z", added: 1 },
    ]);
    const diff = await buildDiffAndChangelog({ dataDir, distDir: dist });
    assert.equal(diff.is_initial_snapshot, false);
    assert.equal(diff.totals.added, 0);
    assert.equal(diff.totals.removed, 0);
    assert.equal(diff.totals.previous_schools, 2);
    const changelog = JSON.parse(await readFile(path.join(dist, "v1", "changelog.json"), "utf8"));
    assert.equal(changelog.length, 2);
    assert.ok(changelog.every((e) => e && typeof e === "object"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15 overlay: baris tanpa NPSN tidak saling merge", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-overlay-"));
  try {
    const freshDir = path.join(tmp, "fresh");
    const enrichedDir = path.join(tmp, "enriched");
    await mkdir(freshDir, { recursive: true });
    await mkdir(enrichedDir, { recursive: true });
    await writeJsonAtomic(path.join(freshDir, "026600.json"), {
      schools: [
        { name: "Tanpa NPSN", address: null },
        { npsn: "1", name: "Satu", address: null },
        { npsn: "2", name: "Dua", address: null, source: "rusak" },
      ],
    });
    await writeJsonAtomic(path.join(enrichedDir, "026600.json"), {
      scraped_at: "2026-01-01",
      schools: [
        { name: "Enrich Tanpa NPSN", address: "SALAH" },
        { npsn: "1", name: "Satu", address: "Jl Benar", source: { enriched: true, enriched_at: "t" } },
        { npsn: "2", name: "Dua", address: "Jl Dua", source: { enriched: true, enriched_at: "t" } },
      ],
    });
    const stats = overlayEnriched({ freshDir, enrichedDir });
    assert.equal(stats.matched, 2);
    const out = JSON.parse(await readFile(path.join(freshDir, "026600.json"), "utf8"));
    assert.equal(out.schools[0].address, null);
    assert.equal(out.schools[1].address, "Jl Benar");
    assert.equal(typeof out.schools[2].source, "object");
    assert.equal(out.schools[2].source.enriched, true);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15 skrip diagnostik: impor tanpa side effect", async () => {
  const before = process.listenerCount("SIGINT");
  await import("../scripts/diagnose-endpoints.mjs");
  await import("../scripts/probe-2026-apis.mjs");
  await import("../scripts/probe-school-details.mjs");
  await import("../scripts/inspect-bundles.mjs");
  await import("../scripts/inspect-full-schema.mjs");
  assert.equal(process.listenerCount("SIGINT"), before);
});

test("r15 cli: help mutakhir, flag asing dan angka tak valid diperingat", async () => {
  const help = await execFileAsync("node", ["src/cli/index.js", "--help"], { cwd: ROOT });
  assert.ok(help.stdout.includes("build quality [--strict]"));
  assert.ok(help.stdout.includes("--limit-enrich"));

  const typo = await execFileAsync("node", ["src/cli/index.js", "normalize", "SMAN 1", "--bogus-flag"], { cwd: ROOT });
  assert.ok(typo.stderr.includes("tak dikenal"));

  const badNum = await execFileAsync("node", ["src/cli/index.js", "scrape", "schools", "--concurrency", "abc", "--help"], { cwd: ROOT });
  assert.ok(badNum.stderr.includes("tak valid"));
  assert.ok(badNum.stdout.includes("Penggunaan:"));
});

test("r15 cli: doctor jujur dan exit 0 saat sehat", async () => {
  const res = await execFileAsync("node", ["src/cli/index.js", "doctor"], { cwd: ROOT });
  assert.ok(res.stdout.includes("SIAP"));
  assert.ok(!res.stdout.includes("BELUM SIAP"));
});

test("r15 build-icons: render 4 PNG bila resvg ada", { skip: !hasResvg }, async () => {
  const { buildPngIcons } = await import("../scripts/build-icons.mjs");
  const dist = await mkdtemp(path.join(os.tmpdir(), "iki-r15-icons-"));
  try {
    const svg = (extra) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">` +
      `<rect x="0" y="0" width="512" height="512" fill="#B91C1C"/>` +
      `<circle cx="256" cy="200" r="120" fill="#FFFFFF"/>${extra}` +
      `<text x="50%" y="52%" text-anchor="middle" font-size="200" fill="#FFFFFF">Iki</text></svg>`;
    await writeFile(path.join(dist, "icon-192.svg"), svg(`<rect x="40" y="380" width="432" height="60" fill="#FFFFFF"/>`));
    await writeFile(path.join(dist, "icon-512.svg"), svg(`<rect x="20" y="360" width="200" height="80" fill="#0d1117"/>`));
    await writeFile(path.join(dist, "icon-maskable.svg"), svg(`<rect x="292" y="360" width="200" height="80" fill="#0d1117"/>`));
    await writeFile(path.join(dist, "apple-touch-icon.svg"), svg(`<rect x="100" y="100" width="312" height="40" fill="#0d1117"/>`));
    const { files } = await buildPngIcons({ distDir: dist });
    assert.equal(files.length, 4);
    for (const f of files) {
      const st = await stat(path.join(dist, f));
      assert.ok(st.size > 1024, `${f} terlalu kecil: ${st.size}`);
    }
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

test("r15 convert-pt: zip rusak memberi error jelas, bukan RangeError", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-zip-"));
  try {
    const bad1 = path.join(tmp, "sampah.bin");
    await writeFile(bad1, Buffer.from("bukan-zip-sama-sekali"));
    const r1 = await execFileAsync("node", ["scripts/convert-pt-datagoid.mjs", "--src", bad1, "--out", path.join(tmp, "o1.csv")], { cwd: ROOT }).then(
      () => assert.fail("seharusnya gagal"),
      (err) => `${err.stdout || ""}\n${err.stderr || ""}`
    );
    assert.ok(r1.includes("EOCD"));
    assert.ok(!r1.includes("RangeError"));

    const eocd = Buffer.alloc(22, 0);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(9999, 16);
    const bad2 = path.join(tmp, "potong.zip");
    await writeFile(bad2, eocd);
    const r2 = await execFileAsync("node", ["scripts/convert-pt-datagoid.mjs", "--src", bad2, "--out", path.join(tmp, "o2.csv")], { cwd: ROOT }).then(
      () => assert.fail("seharusnya gagal"),
      (err) => `${err.stdout || ""}\n${err.stderr || ""}`
    );
    assert.ok(r2.includes("Central directory"));
    assert.ok(!r2.includes("RangeError"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15 readJsonLenient tetap: korup fallback, sistem diteruskan", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r15-lenient-"));
  try {
    await writeFile(path.join(tmp, "korup.json"), "{korup");
    assert.deepEqual(await readJsonLenient(path.join(tmp, "korup.json"), { d: 1 }), { d: 1 });
    assert.deepEqual(await readJsonLenient(path.join(tmp, "hilang.json"), [1]), [1]);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
