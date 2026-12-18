import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { buildValidationAndQuality } from "../src/builders/quality-builder.js";
import { buildDiffAndChangelog } from "../src/builders/diff-builder.js";

test("User-Agent scraper/SDK selaras versi mayor.minor paket (anti-drift)", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const mm = pkg.version.split(".").slice(0, 2).join(".");
  const httpSrc = await readFile(new URL("../src/core/http-client.js", import.meta.url), "utf8");
  const pySrc = await readFile(new URL("../src/sdk/iki-api.py", import.meta.url), "utf8");
  const phpSrc = await readFile(new URL("../src/sdk/IkiApiClient.php", import.meta.url), "utf8");
  assert.ok(httpSrc.includes(`IkiApiBot/${mm} `), "UA http-client");
  assert.ok(pySrc.includes(`IkiApiPythonSDK/${mm} `), "UA python");
  assert.ok(phpSrc.includes(`IkiApiPHPSDK/${mm}`), "UA php");
});

test("Quality gate: modul hilang menahan passed; lengkap meloloskan", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-qmod-"));
  try {
    await writeJsonAtomic(path.join(tmp, "v1", "schools", "district", "020000", "026600-kec-beji.json"), {
      province_code: "020000",
      regency_code: "026600",
      district_code: "026600-kec-beji",
      total: 1,
      data: [compactSchool("20223819")],
    });
    // Wilayah valid: 38 provinsi, 514 kab/kota, 38 poligon.
    await writeJsonAtomic(
      path.join(tmp, "v1", "wilayah", "national", "provinces.json"),
      Array.from({ length: 38 }, (_, i) => ({ code: `P${i}` }))
    );
    await writeJsonAtomic(
      path.join(tmp, "v1", "wilayah", "national", "regencies-all.json"),
      Array.from({ length: 514 }, (_, i) => ({ code: `R${i}` }))
    );
    await writeJsonAtomic(path.join(tmp, "v1", "geojson", "provinces.geojson"), {
      type: "FeatureCollection",
      features: Array.from({ length: 38 }, (_, i) => ({ id: i })),
    });

    const capped = await buildValidationAndQuality({ distDir: tmp });
    assert.equal(capped.schools.validity_rate_pct, 100);
    assert.equal(capped.wilayah_geojson.valid, true);
    assert.equal(capped.modules.valid, false);
    assert.deepEqual(capped.modules.totals, {
      universities: 0,
      villages: 0,
      postal_codes: 0,
      geo_indexed_schools: 0,
      geo_tiles: 0,
    });
    assert.equal(capped.overall_status, "warning");

    await writeJsonAtomic(path.join(tmp, "v1", "universities", "all.json"), { total: 4304, data: [] });
    await writeJsonAtomic(path.join(tmp, "v1", "wilayah", "villages", "index.json"), { totals: { villages: 83548 } });
    await writeJsonAtomic(path.join(tmp, "v1", "postal", "index.json"), { totals: { unique_postal_codes: 14755 }, items: [] });
    await writeJsonAtomic(path.join(tmp, "v1", "geo-index", "manifest.json"), { totals: { indexed_schools: 2353, tiles: 18 } });
    const passed = await buildValidationAndQuality({ distDir: tmp });
    assert.equal(passed.modules.valid, true);
    assert.equal(passed.modules.totals.universities, 4304);
    assert.equal(passed.overall_status, "passed");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Diff: build kosong tidak menimpa baseline", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-dbase-"));
  try {
    const dataDir = path.join(tmp, "data");
    const distDir = path.join(tmp, "dist");
    const before = {
      updated_at: "2026-12-01T00:00:00.000Z",
      total: 2,
      npsn_list: [
        { npsn: "20223819", accreditation: "A" },
        { npsn: "20223820", accreditation: "B" },
      ],
    };
    await writeJsonAtomic(path.join(dataDir, "baselines", "schools-baseline.json"), before);
    // dist tanpa shard sekolah sama sekali (build katastrofik).
    await ensureDir(path.join(distDir, "v1"));

    const diff = await buildDiffAndChangelog({ dataDir, distDir, updateBaseline: true });
    assert.equal(diff.totals.current_schools, 0);
    assert.equal(diff.totals.removed, 2);
    const after = await readJsonSafe(path.join(dataDir, "baselines", "schools-baseline.json"));
    assert.deepEqual(after, before);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
import { buildGeoSpatialAndPostal } from "../src/builders/geo-spatial-builder.js";
import { buildVillagesStaticApi } from "../src/builders/villages-builder.js";
import { buildAnalyticsApi } from "../src/builders/analytics-builder.js";
import { buildDatabaseExports } from "../src/builders/database-exporter.js";
import { VillagesScraperRunner } from "../src/scrapers/villages-runner.js";
import { IkiApiClient } from "../src/sdk/iki-api.mjs";
import { ensureDir, readJsonSafe, writeGzipLinesAtomic, writeJsonAtomic } from "../src/core/fs-utils.js";

function compactSchool(npsn, { accreditation = "A", postal = "16432", lat = -6.38, lng = 106.82 } = {}) {
  return {
    npsn,
    name: `Sekolah Uji ${npsn}`,
    stage: "SMA",
    status: "N",
    accreditation,
    address: "Jl. Uji No. 1",
    postal_code: postal,
    coordinates: lat === null ? null : { lat, lng },
    photo_url: null,
    province_code: "020000",
    province_name: "Jawa Barat",
    regency_code: "026600",
    regency_name: "Kota Depok",
    district_code: "026600-kec-beji",
    district_name: "Kec. Beji",
    contact: null,
    curriculum: null,
    stats: null,
  };
}

test("Quality menerima TERAKREDITASI dan SHA256SUMS.txt tidak hash dirinya sendiri", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-qfix-"));
  try {
    await writeJsonAtomic(path.join(tmp, "v1", "schools", "district", "020000", "026600-kec-beji.json"), {
      province_code: "020000",
      regency_code: "026600",
      district_code: "026600-kec-beji",
      total: 2,
      data: [
        compactSchool("20223819"),
        { ...compactSchool("K0562580"), accreditation: "TERAKREDITASI" },
      ],
    });
    // Stale SHA256SUMS dari run sebelumnya: tidak boleh masuk checksums (hash basi).
    await ensureDir(path.join(tmp, "releases"));
    await writeFile(path.join(tmp, "releases", "dummy.txt"), "isi");
    await writeFile(path.join(tmp, "releases", "SHA256SUMS.txt"), "basi  dummy.txt\n");

    const report = await buildValidationAndQuality({ distDir: tmp });
    assert.equal(report.schools.total, 2);
    assert.equal(report.schools.invalid, 0);
    assert.equal(report.schools.valid, 2);
    assert.ok(!("releases/SHA256SUMS.txt" in report.release_checksums));
    const sums = await readFile(path.join(tmp, "releases", "SHA256SUMS.txt"), "utf8");
    assert.ok(sums.includes("dummy.txt"));
    assert.ok(!sums.includes("SHA256SUMS.txt"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Geo/Postal tidak mengiklankan endpoint lookup /v1/postal/{code5}.json yang mati", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-geo-"));
  try {
    await writeJsonAtomic(path.join(tmp, "v1", "schools", "district", "020000", "026600-kec-beji.json"), {
      province_code: "020000",
      regency_code: "026600",
      district_code: "026600-kec-beji",
      total: 1,
      data: [compactSchool("20223819")],
    });
    const res = await buildGeoSpatialAndPostal({ distDir: tmp });
    assert.ok(!("lookup" in res.postal.endpoints));
    assert.equal(res.postal.endpoints.shard, "/v1/postal/{prefix3}.json");
    assert.equal(res.geo.totals.tiles, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Villages builder mengisi regency_name dan province_name (tidak null)", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-vil-"));
  try {
    const rawDir = path.join(tmp, "raw");
    const distDir = path.join(tmp, "dist");
    await writeJsonAtomic(path.join(rawDir, "wilayah-villages", "villages-national.json"), {
      districts: [{ code: "3276050", regency_code: "3276", name: "Beji" }],
      villages: [{ code: "3276050001", district_code: "3276050", name: "Beji" }],
    });
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "districts", "026600.json"), [
      { code: "026600-kec-beji", regency_code: "026600", province_code: "020000", name: "Kec. Beji", school_count: 1 },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "regencies-all.json"), [
      { dapodik_code: "026600", kemendagri_code: "3276", province_dapodik_code: "020000", name: "Kota Depok" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "provinces.json"), [
      { dapodik_code: "020000", kemendagri_code: "32", name: "Jawa Barat" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "crosswalk.json"), {
      regencies_dapodik_to_kemendagri: { "026600": "3276" },
      provinces_dapodik_to_kemendagri: { "020000": "32" },
    });

    const { meta } = await buildVillagesStaticApi({ rawDir, distDir });
    assert.equal(meta.totals.villages, 1);
    const shard = JSON.parse(await readFile(path.join(distDir, "v1", "wilayah", "villages", "regency", "3276.json"), "utf8"));
    assert.equal(shard.regency_name, "Kota Depok");
    assert.equal(shard.province_name, "Jawa Barat");
    const index = JSON.parse(await readFile(path.join(distDir, "v1", "wilayah", "villages", "index.json"), "utf8"));
    assert.equal(index.by_province[0].province_name, "Jawa Barat");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("searchSchools 1 provinsi memindai semua shard tanpa cap (Jatim 38)", async () => {
  const regencies = Array.from({ length: 38 }, (_, i) => ({
    code: `05${String(100 + i)}`,
    name: `Kab Uji ${i}`,
    province_code: "050000",
    province_name: "Jawa Timur",
    total: 1,
  }));
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.endsWith("/v1/search/manifest.json")) {
      return { ok: true, status: 200, json: async () => ({ regencies }) };
    }
    const m = u.match(/\/v1\/search\/regency\/(.+)\.json$/);
    if (m) {
      const code = decodeURIComponent(m[1]);
      const reg = regencies.find((r) => r.code === code);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          regency_code: code,
          regency_name: reg?.name || code,
          province_code: "020000",
          province_name: "Jawa Barat",
          total: 1,
          items: [{ n: `2022${code.slice(2)}01`, m: `SMA Uji ${code}`, g: "SMA", s: "N", a: "A", dc: null, dn: null, ad: null, pc: null, lt: null, lg: null, st: null, tc: null }],
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const client = new IkiApiClient({ baseUrl: "https://uji.local", fetchImpl });
  const res = await client.searchSchools({ provinceCode: "050000", limit: 100 });
  assert.equal(res.meta.shards_requested, 38);
  assert.equal(res.meta.shards_capped, false);
  assert.equal(res.meta.total, 38);

  // Tanpa filter provinsi tetap dibatasi 12 (anti-OOM nasional).
  const res2 = await client.searchSchools({ q: "sma uji", limit: 100 });
  assert.ok(res2.meta.shards_scanned <= 12);
});

test("Analytics/geo: shard segar menang atas NDJSON basi (fallback hanya bila shard kosong)", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-fresh-"));
  try {
    // NDJSON build lama: 2 sekolah basi.
    await writeGzipLinesAtomic(path.join(tmp, "releases", "schools-full.ndjson.gz"), [
      JSON.stringify({ npsn: "00000001", name: "Basi 1" }) + "\n",
      JSON.stringify({ npsn: "00000002", name: "Basi 2" }) + "\n",
    ]);
    // Shard segar: 1 sekolah.
    await writeJsonAtomic(path.join(tmp, "v1", "schools", "district", "020000", "026600-kec-beji.json"), {
      province_code: "020000",
      regency_code: "026600",
      district_code: "026600-kec-beji",
      total: 1,
      data: [compactSchool("20223819")],
    });
    const res = await buildAnalyticsApi({ distDir: tmp });
    assert.equal(res.totals.schools, 1);
    const national = await readJsonSafe(path.join(tmp, "v1", "analytics", "national.json"));
    assert.equal(national.totals.schools, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Analytics melewati baris NDJSON korup tanpa crash", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-ana-"));
  try {
    const good = JSON.stringify({
      npsn: "20223819",
      name: "SMA Uji",
      stage: "SMA",
      status: "N",
      accreditation: "A",
      region: { dapodik: { province_code: "020000", province_name: "Jawa Barat", regency_code: "026600", regency_name: "Kota Depok" } },
    });
    await ensureDir(path.join(tmp, "releases"));
    await writeFile(path.join(tmp, "releases", "schools-full.ndjson.gz"), gzipSync(`${good}\n{baris-korup!!!\n`));
    const res = await buildAnalyticsApi({ distDir: tmp });
    assert.equal(res.totals.schools, 1);
    assert.equal(res.totals.provinces, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Villages runner menolak baris header CSV upstream", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-vcsv-"));
  try {
    const csvs = {
      "provinces.csv": "code,name\n11,Aceh\n",
      "regencies.csv": "code,province_code,name\n1101,11,Kabupaten Simeulue\n",
      "districts.csv": "code,regency_code,name\n1101010,1101,Teupah Selatan\n",
      "villages.csv": "code,district_code,name\n1101010001,1101010,Latiung\n",
    };
    const httpClient = {
      getText: async (url) => {
        const file = String(url).split("/").pop();
        if (!csvs[file]) throw new Error(`404 ${file}`);
        return csvs[file];
      },
    };
    const { CheckpointManager } = await import("../src/core/checkpoint.js");
    const runner = new VillagesScraperRunner({
      httpClient,
      checkpoints: new CheckpointManager(path.join(tmp, "cp")),
      rawDir: path.join(tmp, "raw"),
      source: "edwardsamuel",
    });
    const res = await runner.run({ minVillages: 0 });
    assert.equal(res.provincesCount, 1);
    assert.equal(res.regenciesCount, 1);
    assert.equal(res.districtsCount, 1);
    assert.equal(res.villagesCount, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Database exporter menulis seed SQL dan SQLite transaksional bila node:sqlite ada", async () => {
  let hasSqlite = false;
  try {
    await import("node:sqlite");
    hasSqlite = true;
  } catch {
    hasSqlite = false;
  }
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-db-"));
  try {
    await writeJsonAtomic(path.join(tmp, "v1", "schools", "district", "020000", "026600-kec-beji.json"), {
      province_code: "020000",
      regency_code: "026600",
      district_code: "026600-kec-beji",
      total: 2,
      data: [compactSchool("20223819"), compactSchool("20223820")],
    });
    // Simulasi crash build sebelumnya: DB tmp parsial dengan 1 baris basi.
    if (hasSqlite) {
      await ensureDir(path.join(tmp, "releases"));
      const { DatabaseSync } = await import("node:sqlite");
      const stale = new DatabaseSync(path.join(tmp, "releases", ".iki-api-tmp.sqlite"));
      stale.exec("CREATE TABLE schools(npsn TEXT PRIMARY KEY, name TEXT)");
      stale.exec("INSERT INTO schools VALUES ('00000000', 'BASI')");
      stale.close();
    }
    const meta = await buildDatabaseExports({ distDir: tmp, includeSqlite: true });
    assert.equal(meta.totals.schools, 2);
    assert.ok(meta.artifacts.includes("releases/iki-api-seed.sql.gz"));
    assert.equal(meta.sqlite_fts5_enabled, hasSqlite);
    if (hasSqlite) {
      assert.ok(meta.artifacts.includes("releases/iki-api.sqlite.gz"));
      const { DatabaseSync } = await import("node:sqlite");
      const { gunzipSync } = await import("node:zlib");
      const raw = await readFile(path.join(tmp, "releases", "iki-api.sqlite.gz"));
      const probePath = path.join(tmp, "releases", ".probe.sqlite");
      await writeFile(probePath, gunzipSync(raw));
      const probe = new DatabaseSync(probePath);
      try {
        const rows = probe.prepare("SELECT npsn FROM schools ORDER BY npsn").all();
        assert.deepEqual(rows.map((r) => r.npsn), ["20223819", "20223820"]);
      } finally {
        probe.close();
      }
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
