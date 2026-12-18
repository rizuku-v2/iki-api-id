import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { writeGzipLinesAtomic, writeJsonAtomic } from "../src/core/fs-utils.js";
import { readJsonLenient } from "../src/builders/read-lenient.js";
import { buildSchoolsStaticApi } from "../src/builders/schools-sharder.js";
import { buildAnalyticsApi } from "../src/builders/analytics-builder.js";
import { buildGeoSpatialAndPostal } from "../src/builders/geo-spatial-builder.js";
import { buildSearchAndSdk } from "../src/builders/search-builder.js";
import { buildVillagesStaticApi } from "../src/builders/villages-builder.js";
import { buildDatabaseExports } from "../src/builders/database-exporter.js";
import { buildDiffAndChangelog } from "../src/builders/diff-builder.js";
import { buildValidationAndQuality } from "../src/builders/quality-builder.js";
import { buildWilayahStaticApi } from "../src/builders/wilayah-builder.js";
import { overlayEnriched } from "../scripts/overlay-enriched.mjs";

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

test("r14 readJsonLenient: korup kembali fallback, hilang fallback, sehat diparse", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-lenient-"));
  try {
    const corrupt = path.join(tmp, "korup.json");
    const sehat = path.join(tmp, "sehat.json");
    await writeFile(corrupt, "{korup");
    await writeJsonAtomic(sehat, { a: 1 });
    const warns = [];
    const logger = { warn: (m) => warns.push(m) };
    assert.deepEqual(await readJsonLenient(corrupt, { d: 1 }, logger), { d: 1 });
    assert.equal(warns.length, 1);
    assert.deepEqual(await readJsonLenient(path.join(tmp, "hilang.json"), [1, 2]), [1, 2]);
    assert.deepEqual(await readJsonLenient(sehat, null), { a: 1 });
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 sharder: file korup dilewati, file sehat diproses", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-shard-"));
  try {
    const raw = path.join(tmp, "raw");
    const dist = path.join(tmp, "dist");
    await mkdir(path.join(raw, "schools", "regencies"), { recursive: true });
    await writeFile(path.join(raw, "schools", "regencies", "korup.json"), "{korup");
    await writeJsonAtomic(path.join(raw, "schools", "regencies", "sehat.json"), {
      schools: [school("20223819")],
    });
    const { meta } = await buildSchoolsStaticApi({ rawDir: raw, distDir: dist });
    assert.equal(meta.totals.schools, 1);
    assert.equal(meta.totals.corrupt_files_skipped, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 sharder: semua korup melempar, bukan terbit kosong diam-diam", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-shardempty-"));
  try {
    const raw = path.join(tmp, "raw");
    const dist = path.join(tmp, "dist");
    await mkdir(path.join(raw, "schools", "regencies"), { recursive: true });
    await writeFile(path.join(raw, "schools", "regencies", "korup.json"), "{korup");
    await assert.rejects(() => buildSchoolsStaticApi({ rawDir: raw, distDir: dist }), /Tidak ada sekolah valid/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 analytics dan geo: shard korup dilewati tanpa crash", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-ageo-"));
  try {
    await mkdir(path.join(tmp, "v1", "schools", "district", "020000"), { recursive: true });
    await writeFile(path.join(tmp, "v1", "schools", "district", "020000", "korup.json"), "{korup");
    await writeJsonAtomic(path.join(tmp, "v1", "schools", "district", "020000", "sehat.json"), {
      province_code: "020000",
      data: [school("20223819"), school("20223820")],
    });
    const a = await buildAnalyticsApi({ distDir: tmp });
    assert.equal(a.totals.schools, 2);
    const g = await buildGeoSpatialAndPostal({ distDir: tmp });
    assert.equal(g.geo.totals.indexed_schools, 2);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 search: item tanpa npsn dan nama kosong tidak crash atau cemari token", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-search-"));
  try {
    await mkdir(path.join(tmp, "v1", "schools", "district", "020000"), { recursive: true });
    await mkdir(path.join(tmp, "v1", "wilayah", "national"), { recursive: true });
    await writeJsonAtomic(path.join(tmp, "v1", "wilayah", "national", "provinces.json"), []);
    await writeJsonAtomic(path.join(tmp, "v1", "wilayah", "national", "regencies-all.json"), []);
    await writeJsonAtomic(path.join(tmp, "v1", "schools", "district", "020000", "d.json"), {
      province_code: "020000",
      regency_code: "026600",
      district_code: "dc",
      data: [{ name: "Tanpa NPSN", stage: "SD" }, { npsn: "20223819", stage: "SMA" }],
    });
    const manifest = await buildSearchAndSdk({ distDir: tmp });
    assert.equal(manifest.totals.indexed_schools, 2);
    const { readdir } = await import("node:fs/promises");
    let poisoned = false;
    for (const f of await readdir(path.join(tmp, "v1", "search", "tokens"))) {
      if ((await readFile(path.join(tmp, "v1", "search", "tokens", f), "utf8")).includes('"undefined"')) {
        poisoned = true;
      }
    }
    assert.equal(poisoned, false);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 villages: desa tanpa kode tidak crash saat sortir", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-vil-"));
  try {
    const raw = path.join(tmp, "raw");
    const dist = path.join(tmp, "dist");
    await mkdir(path.join(raw, "wilayah-villages"), { recursive: true });
    await writeJsonAtomic(path.join(raw, "wilayah-villages", "villages-national.json"), {
      villages: [
        { district_code: "32.76.01", code: "32.76.01.2001", name: "Desa B" },
        { district_code: "32.76.01", name: "Desa Tanpa Kode" },
      ],
      districts: [{ code: "32.76.01", regency_code: "3276", name: "Kec A" }],
      regencies: [],
      provinces: [],
      totals: {},
    });
    const { meta } = await buildVillagesStaticApi({ rawDir: raw, distDir: dist });
    assert.ok(meta.totals.villages >= 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 database-exporter: shard segar diutamakan atas ndjson basi", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-db-"));
  try {
    await mkdir(path.join(tmp, "v1", "schools", "district", "020000"), { recursive: true });
    await mkdir(path.join(tmp, "releases"), { recursive: true });
    await writeJsonAtomic(path.join(tmp, "v1", "schools", "district", "020000", "d.json"), {
      province_code: "020000",
      data: [school("20223819"), school("20223820")],
    });
    await writeGzipLinesAtomic(
      path.join(tmp, "releases", "schools-full.ndjson.gz"),
      (function* () {
        yield JSON.stringify(school("99999999", { name: "Sekolah Lama Basi" })) + "\n";
      })()
    );
    const meta = await buildDatabaseExports({ distDir: tmp, includeSqlite: false });
    assert.equal(meta.totals.schools, 2);
    const sqlGz = await readFile(path.join(tmp, "releases", "iki-api-seed.sql.gz"));
    const sql = gunzipSync(sqlGz).toString("utf8");
    assert.ok(sql.includes("20223819") && sql.includes("20223820"));
    assert.ok(!sql.includes("Sekolah Lama Basi"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 database-exporter: ndjson tetap dipakai bila shard belum ada", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-dbfb-"));
  try {
    await mkdir(path.join(tmp, "releases"), { recursive: true });
    await mkdir(path.join(tmp, "v1"), { recursive: true });
    await writeGzipLinesAtomic(
      path.join(tmp, "releases", "schools-full.ndjson.gz"),
      (function* () {
        yield JSON.stringify(school("20223819")) + "\n";
      })()
    );
    const meta = await buildDatabaseExports({ distDir: tmp, includeSqlite: false });
    assert.equal(meta.totals.schools, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 diff: changelog korup direset, baseline korup jadi snapshot awal", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-diff-"));
  try {
    const dist = path.join(tmp, "dist");
    const data = path.join(tmp, "data");
    await mkdir(path.join(dist, "v1", "schools", "district", "020000"), { recursive: true });
    await writeJsonAtomic(path.join(dist, "v1", "schools", "district", "020000", "d.json"), {
      data: [school("20223819"), school("20223820")],
    });
    await writeFile(path.join(dist, "v1", "changelog.json"), "{korup");
    await mkdir(path.join(data, "baselines"), { recursive: true });
    await writeFile(path.join(data, "baselines", "schools-baseline.json"), "{korup}");
    const d = await buildDiffAndChangelog({ dataDir: data, distDir: dist });
    assert.equal(d.totals.current_schools, 2);
    assert.equal(d.is_initial_snapshot, true);
    const log = JSON.parse(await readFile(path.join(dist, "v1", "changelog.json"), "utf8"));
    assert.ok(Array.isArray(log) && log.length === 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 quality: shard korup dilewati, ndjson jadi fallback", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-quality-"));
  try {
    await mkdir(path.join(tmp, "v1", "schools", "district", "020000"), { recursive: true });
    await writeFile(path.join(tmp, "v1", "schools", "district", "020000", "korup.json"), "{korup");
    const r1 = await buildValidationAndQuality({ distDir: tmp });
    assert.equal(r1.schools.total, 0);

    await rm(path.join(tmp, "v1", "schools"), { recursive: true, force: true });
    await mkdir(path.join(tmp, "releases"), { recursive: true });
    await writeGzipLinesAtomic(
      path.join(tmp, "releases", "schools-full.ndjson.gz"),
      (function* () {
        yield JSON.stringify(school("20223819")) + "\n";
      })()
    );
    const r2 = await buildValidationAndQuality({ distDir: tmp });
    assert.equal(r2.schools.total, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 quality: satu modul korup tidak menzerokan modul lain", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-qmod-"));
  try {
    await mkdir(path.join(tmp, "v1", "schools", "district", "020000"), { recursive: true });
    await writeJsonAtomic(path.join(tmp, "v1", "schools", "district", "020000", "d.json"), {
      data: [school("20223819")],
    });
    await mkdir(path.join(tmp, "v1", "universities"), { recursive: true });
    await writeFile(path.join(tmp, "v1", "universities", "all.json"), "{korup");
    await mkdir(path.join(tmp, "v1", "postal"), { recursive: true });
    await writeJsonAtomic(path.join(tmp, "v1", "postal", "index.json"), {
      totals: { unique_postal_codes: 7 },
      items: [],
    });
    const r = await buildValidationAndQuality({ distDir: tmp });
    assert.equal(r.modules.totals.universities, 0);
    assert.equal(r.modules.totals.postal_codes, 7);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 wilayah: data kosong melempar, bukan terbit index kosong", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-wil-"));
  try {
    const raw = path.join(tmp, "raw");
    const dist = path.join(tmp, "dist");
    await mkdir(path.join(raw, "wilayah"), { recursive: true });
    await writeJsonAtomic(path.join(raw, "wilayah", "provinces-national.json"), { data: [] });
    await writeJsonAtomic(path.join(raw, "wilayah", "regencies-national.json"), { data: [] });
    await assert.rejects(
      () => buildWilayahStaticApi({ rawDir: raw, distDir: dist }),
      /Data wilayah mentah kosong/
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14 overlay: dokumen null gagal eksplisit dengan nama file", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r14-ovl-"));
  try {
    const fresh = path.join(tmp, "fresh");
    const enr = path.join(tmp, "enr");
    await mkdir(fresh, { recursive: true });
    await mkdir(enr, { recursive: true });
    await writeFile(path.join(fresh, "x.json"), "null");
    assert.throws(() => overlayEnriched({ freshDir: fresh, enrichedDir: enr, write: false }), /x\.json/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
