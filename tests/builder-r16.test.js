import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { compareKeys } from "../src/builders/read-lenient.js";
import { buildSchoolsStaticApi } from "../src/builders/schools-sharder.js";
import { buildAnalyticsApi } from "../src/builders/analytics-builder.js";
import { buildGeoSpatialAndPostal } from "../src/builders/geo-spatial-builder.js";
import { buildUniversitiesStaticApi } from "../src/builders/pt-builder.js";
import { buildWilayahStaticApi } from "../src/builders/wilayah-builder.js";
import { buildDiffAndChangelog } from "../src/builders/diff-builder.js";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function freshDirs(prefix) {
  const root = await mkdtemp(path.join(os.tmpdir(), prefix));
  const raw = path.join(root, "raw");
  const dist = path.join(root, "dist");
  await mkdir(path.join(raw, "schools", "regencies"), { recursive: true });
  return { root, raw, dist };
}

function dapodik(districtCode = "d1") {
  return {
    province_code: "020000",
    province_name: "Jawa Barat",
    regency_code: "026600",
    regency_name: "Kota Depok",
    district_code: districtCode,
    district_name: "Pancoran Mas",
  };
}

async function runCli(args) {
  try {
    const res = await execFileAsync(process.execPath, ["src/cli/index.js", ...args], { cwd: ROOT });
    return { code: 0, stdout: res.stdout, stderr: res.stderr };
  } catch (err) {
    return { code: err.code ?? 1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
  }
}

test("r16: compareKeys urutan unit-kode deterministik (bukan collation locale)", () => {
  // Bukti divergensi: localeCompare("B","a") = +1 di ICU, unit-kode = -1.
  assert.equal(compareKeys("B", "a"), -1);
  assert.equal(compareKeys("a", "B"), 1);
  assert.equal(compareKeys("x", "x"), 0);
  assert.equal(compareKeys(null, "x"), -1);
  assert.equal(compareKeys(undefined, undefined), 0);
  const keys = ["a10", "a9", "B", "a", "10", "9"];
  assert.deepEqual([...keys].sort(compareKeys), ["10", "9", "B", "a", "a10", "a9"]);
  assert.deepEqual([...keys].sort(compareKeys), [...keys].sort(compareKeys));
});

test("r16: stage hostile __proto__/constructor dihitung jujur (tak hilang/tak garbage)", async () => {
  const { raw, dist } = await freshDirs("r16-stage-");
  const schools = [
    { npsn: "10000001", name: "SDN Proto", stage: "__proto__", status: "N", region: { dapodik: dapodik() } },
    { npsn: "10000002", name: "SDN Ctor", stage: "constructor", status: "S", region: { dapodik: dapodik() } },
    { npsn: "10000003", name: "SDN Biasa", stage: "SD", status: "N", region: { dapodik: dapodik() } },
  ];
  await writeFile(path.join(raw, "schools", "regencies", "026600.json"), JSON.stringify({ schools }));
  const { summary } = await buildSchoolsStaticApi({ rawDir: raw, distDir: dist, includeReleases: false });
  assert.equal(summary.by_stage["__proto__"], 1);
  assert.equal(summary.by_stage["constructor"], 1);
  assert.equal(typeof summary.by_stage["constructor"], "number");
  const sum = Object.values(summary.by_stage).reduce((a, b) => a + b, 0);
  assert.equal(sum, summary.totals.schools);
});

test("r16: nama/address/stage bertipe liar jadi null/LAINNYA (bukan [object Object])", async () => {
  const { raw, dist } = await freshDirs("r16-liar-");
  const schools = [
    { npsn: "10000001", name: { nested: true }, address: { dalam: [1, 2] }, stage: { x: 1 }, status: "N", region: { dapodik: dapodik() } },
    { npsn: "10000002", name: "   ", address: "-", stage: "SD", status: "N", region: { dapodik: dapodik() } },
  ];
  await writeFile(path.join(raw, "schools", "regencies", "026600.json"), JSON.stringify({ schools }));
  await buildSchoolsStaticApi({ rawDir: raw, distDir: dist, includeReleases: false });
  const shard = JSON.parse(await readFile(path.join(dist, "v1", "schools", "district", "020000", "d1.json"), "utf8"));
  const liar = shard.data.find((s) => s.npsn === "10000001");
  assert.equal(liar.name, null);
  assert.equal(liar.address, null);
  assert.equal(liar.stage, "LAINNYA");
  const kosong = shard.data.find((s) => s.npsn === "10000002");
  assert.equal(kosong.name, null);
});

test("r16: urutan NPSN shard = unit-kode (digit sebelum huruf kapital)", async () => {
  const { raw, dist } = await freshDirs("r16-urutan-");
  const schools = ["B0000001", "10000002", "A0000001", "10000001"].map((npsn, i) => ({
    npsn, name: `Sekolah ${i}`, stage: "SD", status: "N", region: { dapodik: dapodik() },
  }));
  await writeFile(path.join(raw, "schools", "regencies", "026600.json"), JSON.stringify({ schools }));
  await buildSchoolsStaticApi({ rawDir: raw, distDir: dist, includeReleases: false });
  const shard = JSON.parse(await readFile(path.join(dist, "v1", "schools", "district", "020000", "d1.json"), "utf8"));
  assert.deepEqual(shard.data.map((s) => s.npsn), ["10000001", "10000002", "A0000001", "B0000001"]);
});

test("r16: analitik tolak stats absurd 1e308/negatif (totals tetap finite, bukan null)", async () => {
  const { raw, dist } = await freshDirs("r16-stats-");
  const schools = [
    { npsn: "10000001", name: "SDN Big", stage: "__proto__", status: "N", stats: { students: 1e308, teachers: 1e308 }, region: { dapodik: dapodik() } },
    { npsn: "10000002", name: "SDN Neg", stage: "SD", status: "N", stats: { students: -50, teachers: -3 }, region: { dapodik: dapodik() } },
    { npsn: "10000003", name: "SDN Ok", stage: "SD", status: "N", stats: { students: 100, teachers: 7 }, region: { dapodik: dapodik() } },
  ];
  await writeFile(path.join(raw, "schools", "regencies", "026600.json"), JSON.stringify({ schools }));
  await buildSchoolsStaticApi({ rawDir: raw, distDir: dist, includeReleases: false });
  const res = await buildAnalyticsApi({ distDir: dist });
  assert.equal(res.totals.students, 100);
  assert.equal(res.totals.teachers, 7);
  const nat = JSON.parse(await readFile(path.join(dist, "v1", "analytics", "national.json"), "utf8"));
  assert.equal(nat.totals.students, 100);
  assert.equal(typeof nat.totals.students, "number");
  assert.equal(nat.by_stage["__proto__"], 1);
});

test("r16: pt by-code simpan kode __proto__ sebagai own key (tak hilang)", async () => {
  const { raw, dist } = await freshDirs("r16-pt-");
  await mkdir(path.join(raw, "universities"), { recursive: true });
  await writeFile(
    path.join(raw, "universities", "universities-national.json"),
    JSON.stringify({
      origin: "test",
      data: [
        { code: "__proto__", name: "Kampus Proto", province_name: "Jawa Barat" },
        { code: "000001", name: "Kampus Normal", province_name: "Jawa Barat" },
      ],
    })
  );
  await buildUniversitiesStaticApi({ rawDir: raw, distDir: dist });
  const byCode = JSON.parse(await readFile(path.join(dist, "v1", "universities", "by-code.json"), "utf8"));
  assert.ok(Object.hasOwn(byCode, "__proto__"));
  assert.equal(byCode["__proto__"].name, "Kampus Proto");
  assert.ok(Object.hasOwn(byCode, "000001"));
});

test("r16: crosswalk simpan kode __proto__ (tak hilang dimakan prototype)", async () => {
  const { raw, dist } = await freshDirs("r16-cw-");
  await mkdir(path.join(raw, "wilayah"), { recursive: true });
  await writeFile(path.join(raw, "wilayah", "provinces-national.json"), JSON.stringify({
    data: [{ dapodik_code: "020000", kemendagri_code: "__proto__", bps_code: "32", name: "X", slug: "x" }],
  }));
  await writeFile(path.join(raw, "wilayah", "regencies-national.json"), JSON.stringify({
    data: [{ dapodik_code: "026600", kemendagri_code: "32.76", province_dapodik_code: "020000", name: "Y", slug: "y", type: "Kota" }],
  }));
  await writeFile(path.join(raw, "wilayah", "provinces.geojson"), JSON.stringify({ features: [] }));
  await writeFile(path.join(raw, "wilayah", "regencies.geojson"), JSON.stringify({ features: [] }));
  await buildWilayahStaticApi({ rawDir: raw, distDir: dist, includeReleases: false });
  const cw = JSON.parse(await readFile(path.join(dist, "v1", "wilayah", "crosswalk.json"), "utf8"));
  assert.ok(Object.hasOwn(cw.provinces_kemendagri_to_dapodik, "__proto__"));
  assert.equal(cw.provinces_kemendagri_to_dapodik["__proto__"], "020000");
});

test("r16: geo tolak koordinat luar GPS global, terima sekolah luar negeri (SILN)", async () => {
  const { dist } = await freshDirs("r16-geo-");
  const shardDir = path.join(dist, "v1", "schools", "district", "020000");
  await mkdir(shardDir, { recursive: true });
  await writeFile(path.join(shardDir, "d1.json"), JSON.stringify({
    data: [
      { npsn: "1", name: "Absurd", coordinates: { lat: 1e100, lng: 1e100 }, region: { dapodik: { province_code: "020000" } } },
      { npsn: "2", name: "StringRusak", coordinates: { lat: "abc", lng: null }, region: { dapodik: {} } },
      { npsn: "3", name: "SILN Singapura", coordinates: { lat: 1.35, lng: 103.82 }, region: { dapodik: { province_code: "020000" } } },
    ],
  }));
  const res = await buildGeoSpatialAndPostal({ distDir: dist });
  assert.equal(res.geo.totals.indexed_schools, 1);
  const tiles = await readdir(path.join(dist, "v1", "geo-index", "tiles"));
  assert.ok(tiles.every((f) => !f.includes("e+") && !f.includes("Infinity")));
  assert.equal(tiles.length, 1);
});

test("r16: diff baseline duplikat NPSN tak crash, hitung unik", async () => {
  const { root, dist } = await freshDirs("r16-diff-");
  const shardDir = path.join(dist, "v1", "schools", "district", "020000");
  await mkdir(shardDir, { recursive: true });
  await writeFile(path.join(shardDir, "d1.json"), JSON.stringify({
    data: [{ npsn: "10000001", accreditation: "A", name: "X" }],
  }));
  const dataDir = path.join(root, "data");
  await mkdir(path.join(dataDir, "baselines"), { recursive: true });
  await writeFile(path.join(dataDir, "baselines", "schools-baseline.json"), JSON.stringify({
    npsn_list: ["10000001", "10000001", { npsn: "10000002" }, { npsn: "10000002" }],
  }));
  const diff = await buildDiffAndChangelog({ dataDir, distDir: dist, updateBaseline: false });
  assert.equal(diff.totals.previous_schools, 2);
  assert.equal(diff.totals.removed, 1);
});

test("r16: CLI -- jadikan operan mentah (normalize -- --help tak cetak help)", async () => {
  const res = await runCli(["normalize", "--", "--help"]);
  assert.equal(res.code, 0);
  assert.match(res.stdout, /Input\s+:\s*--help/);
});

test("r16: CLI strip unicode beri petunjuk ASCII (exit 2 salah-pakai)", async () => {
  const res = await runCli(["—help"]);
  assert.equal(res.code, 2);
  assert.match(`${res.stdout}\n${res.stderr}`, /Petunjuk.*ASCII/);
});

test("r16: overlay-enriched argumen salah exit 2 (tak makan flag sbg nilai)", async () => {
  const bad = await execFileAsync(process.execPath, ["scripts/overlay-enriched.mjs", "--fresh", "--enriched", "X"], { cwd: ROOT }).then(
    () => null,
    (e) => e
  );
  assert.ok(bad, "harus gagal");
  assert.equal(bad.code, 2);
  const extra = await execFileAsync(process.execPath, ["scripts/overlay-enriched.mjs", "--fresh", "A", "--enriched", "B", "sisa"], { cwd: ROOT }).then(
    () => null,
    (e) => e
  );
  assert.ok(extra, "argumen berlebih harus gagal");
  assert.equal(extra.code, 2);
});

test("r16: convert-pt argumen salah exit 2 (tak unduh diam-diam)", async () => {
  const noVal = await execFileAsync(process.execPath, ["scripts/convert-pt-datagoid.mjs", "--src"], { cwd: ROOT }).then(
    () => null,
    (e) => e
  );
  assert.ok(noVal, "flag tanpa nilai harus gagal");
  assert.equal(noVal.code, 2);
  const positional = await execFileAsync(process.execPath, ["scripts/convert-pt-datagoid.mjs", "data.xlsx"], { cwd: ROOT }).then(
    () => null,
    (e) => e
  );
  assert.ok(positional, "argumen posisi harus gagal");
  assert.equal(positional.code, 2);
});
