import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { readJsonSafe, writeJsonAtomic } from "../src/core/fs-utils.js";
import { buildDocsSite } from "../src/builders/docs-builder.js";
import { buildGeoSpatialAndPostal } from "../src/builders/geo-spatial-builder.js";
import { buildDatabaseExports } from "../src/builders/database-exporter.js";
import { buildValidationAndQuality } from "../src/builders/quality-builder.js";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 24 rute REST dinamis api-server + edge (lihat health.endpoints): 8 lama + 16 baru.
const EXPECTED_REST_PATHS = [
  "/v1/schools",
  "/v1/schools/nearby",
  "/v1/schools/{npsn}",
  "/v1/wilayah/provinces",
  "/v1/wilayah/regencies",
  "/v1/wilayah/districts",
  "/v1/wilayah/search",
  "/v1/wilayah/crosswalk",
  "/v1/wilayah/villages",
  "/v1/universities",
  "/v1/universities/{code}",
  "/v1/postal",
  "/v1/postal/{code}",
  "/v1/geojson/provinces",
  "/v1/geojson/provinsi/{dagri_code}",
  "/v1/geojson/kabupaten/{dagri_code}",
  "/v1/quality",
  "/v1/diff",
  "/v1/changelog",
  "/v1/analytics/national",
  "/v1/analytics/rankings",
  "/v1/analytics/province/{code}",
  "/v1/health",
];

async function buildOpenapiTmp() {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-r18-openapi-"));
  await writeJsonAtomic(path.join(tmpDir, "v1", "catalog.json"), {
    name: "IkiApi Validated Open API",
    generated_at: "2026-12-03T12:00:00.000Z",
    modules: {},
  });
  await buildDocsSite({ distDir: tmpDir });
  return tmpDir;
}

test("r18 openapi: semua 23 rute REST server/edge terdokumentasi + scoped self-host", async () => {
  const tmpDir = await buildOpenapiTmp();
  try {
    const openapi = await readJsonSafe(path.join(tmpDir, "openapi.json"));
    assert.equal(openapi.openapi, "3.1.0");
    for (const p of EXPECTED_REST_PATHS) {
      const op = openapi.paths[p]?.get;
      assert.ok(op, `path ${p} terdokumentasi`);
      assert.ok(Array.isArray(op.servers) && op.servers.length === 1, `servers per-operasi ${p}`);
      assert.match(op.servers[0].url, /127\.0\.0\.1:8787/, `host self-host ${p}`);
    }
    // /v1/universities dulu polos tanpa servers (generator SDK menembak Pages, 404).
    assert.ok(openapi.paths["/v1/universities"].get.servers, "universities REST scoped");
    // Path statis tetap warisi servers global.
    assert.ok(!("servers" in (openapi.paths["/v1/catalog.json"]?.get || {})));
    assert.ok(!("servers" in (openapi.paths["/openapi.json"]?.get || {})));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("r18 openapi: path template deklarasikan parameter + tanpa ringkasan basi", async () => {
  const tmpDir = await buildOpenapiTmp();
  try {
    const openapi = await readJsonSafe(path.join(tmpDir, "openapi.json"));
    // OpenAPI invalid bila {param} path tanpa deklarasi parameters.
    for (const [p, item] of Object.entries(openapi.paths)) {
      const names = [...p.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
      const declared = (item.get?.parameters || []).filter((x) => x.in === "path").map((x) => x.name);
      for (const n of names) assert.ok(declared.includes(n), `${p} deklarasikan {${n}}`);
      const summary = item.get?.summary || "";
      assert.ok(!summary.includes("72rb+"), `${p} tanpa angka desa basi`);
      assert.ok(!summary.includes("—") && !summary.includes("–"), `${p} tanpa em/en dash`);
    }
    assert.match(
      openapi.paths["/v1/wilayah/villages/index.json"].get.summary,
      /83rb\+/,
      "ringkasan desa 83rb+"
    );
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("r18 seed PT live = 4.303 kampus (header + baris, bukan 4.304)", async () => {
  const raw = await readFile(path.join(ROOT, "data", "seed", "universities-national.csv"), "utf8");
  const lines = raw.trim().split("\n");
  assert.equal(lines[0].split(",")[0], "code");
  assert.equal(lines.length - 1, 4303);
});

test("r18 quality: lantai modul = tripwire di bawah angka live", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-r18-floor-"));
  try {
    const school = {
      npsn: "20228801", name: "SMAN 1 Depok", stage: "SMA", status: "N",
      region: { dapodik: { province_code: "020000", regency_code: "026600" } },
    };
    await writeJsonAtomic(path.join(tmpDir, "v1", "schools", "district", "020000", "d1.json"), {
      province_code: "020000", district_code: "d1", total: 1, data: [school],
    });
    await writeJsonAtomic(path.join(tmpDir, "v1", "universities", "all.json"), { total: 1000, data: [] });
    await writeJsonAtomic(path.join(tmpDir, "v1", "wilayah", "villages", "index.json"), { totals: { villages: 80000 } });
    await writeJsonAtomic(path.join(tmpDir, "v1", "postal", "index.json"), { totals: { unique_postal_codes: 1 } });
    await writeJsonAtomic(path.join(tmpDir, "v1", "geo-index", "manifest.json"), { totals: { indexed_schools: 1, tiles: 1 } });
    const pass = await buildValidationAndQuality({ distDir: tmpDir });
    assert.equal(pass.modules.valid, true);
    assert.deepEqual(pass.modules.floors, { universities: 1000, villages: 80000, postal_codes: 1, geo_indexed_schools: 1 });
    // Satu di bawah lantai = modul invalid (tripwire, bukan ambang live).
    await writeJsonAtomic(path.join(tmpDir, "v1", "universities", "all.json"), { total: 999, data: [] });
    const fail = await buildValidationAndQuality({ distDir: tmpDir });
    assert.equal(fail.modules.valid, false);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("r18 db-export: rebuild --no-sqlite menghapus sqlite.gz basi", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-r18-db-"));
  try {
    const school = {
      npsn: "20228801", name: "SMAN 1 Depok", stage: "SMA", status: "N",
      region: { dapodik: { province_code: "020000", regency_code: "026600" } },
    };
    await writeJsonAtomic(path.join(tmpDir, "v1", "schools", "district", "020000", "d1.json"), {
      province_code: "020000", district_code: "d1", total: 1, data: [school],
    });
    await mkdir(path.join(tmpDir, "releases"), { recursive: true });
    await writeFile(path.join(tmpDir, "releases", "iki-api.sqlite.gz"), Buffer.from("STALE"));
    const meta = await buildDatabaseExports({ distDir: tmpDir, includeSqlite: false });
    assert.equal(meta.sqlite_fts5_enabled, false);
    assert.ok(!meta.artifacts.includes("releases/iki-api.sqlite.gz"));
    let staleGone = false;
    try {
      await readFile(path.join(tmpDir, "releases", "iki-api.sqlite.gz"));
    } catch (err) {
      if (err?.code === "ENOENT") staleGone = true;
    }
    assert.equal(staleGone, true, "sqlite.gz basi terhapus");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("r18 geo: build 2x ke distDir sama = byte shard identik", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-r18-geo-"));
  try {
    const schools = [
      { npsn: "20228801", name: "SMAN 1 Depok", stage: "SMA", status: "N", postal_code: "16452", coordinates: { lat: -6.39, lng: 106.82 }, region: { dapodik: { province_code: "020000", province_name: "Jawa Barat", regency_code: "026600", regency_name: "Kota Depok", district_code: "d1", district_name: "Beji" } } },
      { npsn: "20228802", name: "SMAN 2 Depok", stage: "SMA", status: "N", postal_code: "16452", coordinates: { lat: -6.4, lng: 106.83 }, region: { dapodik: { province_code: "020000", province_name: "Jawa Barat", regency_code: "026600", regency_name: "Kota Depok", district_code: "d1", district_name: "Beji" } } },
    ];
    await writeJsonAtomic(path.join(tmpDir, "v1", "schools", "district", "020000", "d1.json"), {
      province_code: "020000", district_code: "d1", total: 2, data: schools,
    });
    await buildGeoSpatialAndPostal({ distDir: tmpDir });
    const tileA = await readFile(path.join(tmpDir, "v1", "geo-index", "tiles", "-26_427.json"), "utf8");
    const postA = await readFile(path.join(tmpDir, "v1", "postal", "164.json"), "utf8");
    await buildGeoSpatialAndPostal({ distDir: tmpDir });
    const tileB = await readFile(path.join(tmpDir, "v1", "geo-index", "tiles", "-26_427.json"), "utf8");
    const postB = await readFile(path.join(tmpDir, "v1", "postal", "164.json"), "utf8");
    assert.equal(tileA, tileB, "byte tile GPS identik");
    assert.equal(postA, postB, "byte shard kodepos identik");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("r18 cli: help build all mendokumentasikan --no-sqlite", async () => {
  const res = await execFileAsync(process.execPath, ["src/cli/index.js", "--help"], { cwd: ROOT });
  const line = res.stdout.split("\n").find((l) => l.includes("build all"));
  assert.ok(line && line.includes("--no-releases") && line.includes("--no-sqlite"), `baris help: ${line}`);
});
