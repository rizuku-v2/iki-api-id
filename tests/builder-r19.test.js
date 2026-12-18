import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { writeJsonAtomic, readJsonSafe, writeGzipJsonAtomic, writeGzipLinesAtomic } from "../src/core/fs-utils.js";
import { buildTimestamp } from "../src/builders/read-lenient.js";
import { buildGeoSpatialAndPostal } from "../src/builders/geo-spatial-builder.js";
import { buildAnalyticsApi } from "../src/builders/analytics-builder.js";
import { buildSearchAndSdk } from "../src/builders/search-builder.js";
import { buildDiffAndChangelog } from "../src/builders/diff-builder.js";
import { buildValidationAndQuality } from "../src/builders/quality-builder.js";
import { buildUniversitiesStaticApi } from "../src/builders/pt-builder.js";
import { buildDocsSite } from "../src/builders/docs-builder.js";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIXED_TIME = "2026-06-01T00:00:00.000Z";

function withFixedTime(fn) {
  const prevIki = process.env.IKI_BUILD_TIME;
  const prevEpoch = process.env.SOURCE_DATE_EPOCH;
  process.env.IKI_BUILD_TIME = FIXED_TIME;
  delete process.env.SOURCE_DATE_EPOCH;
  return fn().finally(() => {
    if (prevIki === undefined) delete process.env.IKI_BUILD_TIME;
    else process.env.IKI_BUILD_TIME = prevIki;
    if (prevEpoch === undefined) delete process.env.SOURCE_DATE_EPOCH;
    else process.env.SOURCE_DATE_EPOCH = prevEpoch;
  });
}

function mkSchool(npsn, extra = {}) {
  return {
    npsn,
    name: `Sekolah ${npsn}`,
    stage: "SD",
    status: "N",
    accreditation: "A",
    address: `Jl Merdeka ${npsn}`,
    postal_code: "16452",
    coordinates: { lat: -6.4, lng: 106.8 },
    photo_url: null,
    region: {
      dapodik: {
        province_code: "020000",
        province_name: "Jawa Barat",
        regency_code: "026600",
        regency_name: "Kota Depok",
        district_code: "026600-kec-a",
        district_name: "Kec A",
      },
    },
    contact: { phone: "021", email: null, website: null },
    curriculum: "Merdeka",
    stats: { students: 100, teachers: 10, study_groups: 4 },
    ...extra,
  };
}

async function writeDistrictShard(distDir, prov, distCode, schools) {
  await writeJsonAtomic(path.join(distDir, "v1", "schools", "district", prov, `${distCode}.json`), {
    province_code: prov,
    province_name: "Jawa Barat",
    regency_code: "026600",
    regency_name: "Kota Depok",
    district_code: distCode,
    district_name: distCode,
    total: schools.length,
    data: schools,
  });
}

async function collectFiles(dir) {
  const out = [];
  async function walk(d) {
    let entries = [];
    try {
      entries = (await readdir(d, { withFileTypes: true })).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0
      );
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else out.push(path.relative(dir, p));
    }
  }
  await walk(dir);
  return out.sort();
}

async function assertByteIdentical(dirA, dirB) {
  const aFiles = await collectFiles(dirA);
  const bFiles = await collectFiles(dirB);
  assert.deepEqual(bFiles, aFiles);
  for (const f of aFiles) {
    const a = await readFile(path.join(dirA, f));
    const b = await readFile(path.join(dirB, f));
    assert.ok(a.equals(b), `byte beda: ${f}`);
  }
}

test("r19 buildTimestamp: IKI_BUILD_TIME dan SOURCE_DATE_EPOCH valid, fallback jam dinding", () => {
  const prevIki = process.env.IKI_BUILD_TIME;
  const prevEpoch = process.env.SOURCE_DATE_EPOCH;
  try {
    process.env.IKI_BUILD_TIME = "2026-01-02T03:04:05.000Z";
    delete process.env.SOURCE_DATE_EPOCH;
    assert.equal(buildTimestamp(), "2026-01-02T03:04:05.000Z");
    delete process.env.IKI_BUILD_TIME;
    process.env.SOURCE_DATE_EPOCH = "1780272000";
    assert.equal(buildTimestamp(), new Date(1780272000 * 1000).toISOString());
    process.env.IKI_BUILD_TIME = "bukan-tanggal";
    assert.equal(buildTimestamp(), new Date(1780272000 * 1000).toISOString());
    delete process.env.IKI_BUILD_TIME;
    delete process.env.SOURCE_DATE_EPOCH;
    const fallback = buildTimestamp();
    assert.match(fallback, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  } finally {
    if (prevIki === undefined) delete process.env.IKI_BUILD_TIME;
    else process.env.IKI_BUILD_TIME = prevIki;
    if (prevEpoch === undefined) delete process.env.SOURCE_DATE_EPOCH;
    else process.env.SOURCE_DATE_EPOCH = prevEpoch;
  }
});

test("r19 determinisme: geo 2x dari shard sama byte-identik + satu stempel", async () => {
  const mkDist = async () => {
    const d = await mkdtemp(path.join(os.tmpdir(), "iki-r19-geo-"));
    await writeDistrictShard(d, "020000", "026600-kec-a", [
      mkSchool("20228801", { postal_code: "99999" }),
      mkSchool("20228802", { postal_code: "11111" }),
    ]);
    return d;
  };
  const a = await mkDist();
  const b = await mkDist();
  try {
    await withFixedTime(async () => {
      await buildGeoSpatialAndPostal({ distDir: a });
      await buildGeoSpatialAndPostal({ distDir: b });
    });
    await assertByteIdentical(path.join(a, "v1", "geo-index"), path.join(b, "v1", "geo-index"));
    await assertByteIdentical(path.join(a, "v1", "postal"), path.join(b, "v1", "postal"));
    const geo = await readJsonSafe(path.join(a, "v1", "geo-index", "manifest.json"));
    const postal = await readJsonSafe(path.join(a, "v1", "postal", "index.json"));
    assert.equal(geo.generated_at, FIXED_TIME);
    assert.equal(postal.generated_at, FIXED_TIME);
    assert.equal(geo.generated_at, postal.generated_at);
    const shard111 = await readJsonSafe(path.join(a, "v1", "postal", "111.json"));
    const shard999 = await readJsonSafe(path.join(a, "v1", "postal", "999.json"));
    assert.deepEqual(Object.keys(shard111), ["11111"]);
    assert.deepEqual(Object.keys(shard999), ["99999"]);
    const tileSum = Object.values(geo.tiles).reduce((n, c) => n + c, 0);
    assert.equal(tileSum, geo.totals.indexed_schools);
  } finally {
    await rm(a, { recursive: true, force: true });
    await rm(b, { recursive: true, force: true });
  }
});

test("r19 determinisme: search 2x byte-identik + token shard kunci terurut", async () => {
  const mkDist = async () => {
    const d = await mkdtemp(path.join(os.tmpdir(), "iki-r19-search-"));
    await writeDistrictShard(d, "020000", "026600-kec-a", [
      mkSchool("20228801", { name: "Zebra Harapan Bangsa" }),
      mkSchool("20228802", { name: "Abadi Harapan Bangsa" }),
    ]);
    return d;
  };
  const a = await mkDist();
  const b = await mkDist();
  try {
    await withFixedTime(async () => {
      await buildSearchAndSdk({ distDir: a });
      await buildSearchAndSdk({ distDir: b });
    });
    const manA = await readFile(path.join(a, "v1", "search", "manifest.json"));
    const manB = await readFile(path.join(b, "v1", "search", "manifest.json"));
    assert.ok(manA.equals(manB));
    const manifest = JSON.parse(manA.toString("utf8"));
    assert.equal(manifest.generated_at, FIXED_TIME);
    const wil = await readJsonSafe(path.join(a, "v1", "search", "wilayah.json"));
    assert.equal(wil.generated_at, FIXED_TIME);
    let checked = 0;
    const tokenDir = path.join(a, "v1", "search", "tokens");
    for (const f of (await readdir(tokenDir)).sort()) {
      if (!f.endsWith(".json")) continue;
      const obj = await readJsonSafe(path.join(tokenDir, f));
      const keys = Object.keys(obj);
      assert.deepEqual([...keys].sort(), keys, `token shard tak terurut: ${f}`);
      checked += 1;
    }
    assert.ok(checked > 0);
    let regSum = 0;
    for (const r of manifest.regencies) regSum += r.total;
    assert.equal(regSum, manifest.totals.indexed_schools);
  } finally {
    await rm(a, { recursive: true, force: true });
    await rm(b, { recursive: true, force: true });
  }
});

test("r19 determinisme: analytics 2x byte-identik + tie-break stabil + pretty konsisten", async () => {
  const mkDist = async () => {
    const d = await mkdtemp(path.join(os.tmpdir(), "iki-r19-ana-"));
    await writeDistrictShard(d, "020000", "026600-kec-a", [
      mkSchool("20228801", { stage: "ZZZ" }),
      mkSchool("20228802", { stage: "AAA" }),
    ]);
    return d;
  };
  const a = await mkDist();
  const b = await mkDist();
  try {
    await withFixedTime(async () => {
      await buildAnalyticsApi({ distDir: a });
      await buildAnalyticsApi({ distDir: b });
    });
    await assertByteIdentical(path.join(a, "v1", "analytics"), path.join(b, "v1", "analytics"));
    const national = await readJsonSafe(path.join(a, "v1", "analytics", "national.json"));
    assert.equal(national.generated_at, FIXED_TIME);
    assert.deepEqual(Object.keys(national.by_stage), ["AAA", "ZZZ"]);
    const provRaw = await readFile(path.join(a, "v1", "analytics", "province", "020000.json"), "utf8");
    assert.ok(provRaw.endsWith("\n"), "shard provinsi analytics pretty + newline");
    assert.ok(provRaw.includes("\n  "), "shard provinsi analytics pretty indent");
    const prov = JSON.parse(provRaw);
    assert.equal(prov.generated_at, FIXED_TIME);
    assert.equal(prov.totals.schools, national.totals.schools);
  } finally {
    await rm(a, { recursive: true, force: true });
    await rm(b, { recursive: true, force: true });
  }
});

test("r19 determinisme: diff 2x byte-identik + sampel terurut", async () => {
  const mkDist = async () => {
    const d = await mkdtemp(path.join(os.tmpdir(), "iki-r19-diff-"));
    await writeDistrictShard(d, "020000", "026600-kec-a", [
      mkSchool("20228803"),
      mkSchool("20228801"),
      mkSchool("20228802"),
    ]);
    return d;
  };
  const a = await mkDist();
  const b = await mkDist();
  try {
    await withFixedTime(async () => {
      await buildDiffAndChangelog({ distDir: a, dataDir: a, updateBaseline: false });
      await buildDiffAndChangelog({ distDir: b, dataDir: b, updateBaseline: false });
    });
    const diffA = await readFile(path.join(a, "v1", "diff-latest.json"));
    const diffB = await readFile(path.join(b, "v1", "diff-latest.json"));
    assert.ok(diffA.equals(diffB));
    const diff = JSON.parse(diffA.toString("utf8"));
    assert.deepEqual(diff.samples.added, ["20228801", "20228802", "20228803"]);
    assert.equal(diff.totals.net_delta, diff.totals.added - diff.totals.removed);
    assert.equal(diff.totals.current_schools, 3);
  } finally {
    await rm(a, { recursive: true, force: true });
    await rm(b, { recursive: true, force: true });
  }
});

test("r19 determinisme: quality 2x byte-identik + tier konsisten", async () => {
  const mkDist = async () => {
    const d = await mkdtemp(path.join(os.tmpdir(), "iki-r19-q-"));
    await writeDistrictShard(d, "020000", "026600-kec-a", [mkSchool("20228801"), mkSchool("20228802")]);
    return d;
  };
  const a = await mkDist();
  const b = await mkDist();
  try {
    await withFixedTime(async () => {
      await buildValidationAndQuality({ distDir: a });
      await buildValidationAndQuality({ distDir: b });
    });
    const repA = await readFile(path.join(a, "v1", "quality-report.json"));
    const repB = await readFile(path.join(b, "v1", "quality-report.json"));
    assert.ok(repA.equals(repB));
    const report = JSON.parse(repA.toString("utf8"));
    const t = report.schools.tiers;
    assert.equal(t.verified + t.indexed + t.flagged, report.schools.valid);
    assert.equal(report.schools.valid + report.schools.invalid, report.schools.total);
  } finally {
    await rm(a, { recursive: true, force: true });
    await rm(b, { recursive: true, force: true });
  }
});

test("r19 determinisme: PT 2x byte-identik + satu stempel + shard sum konsisten", async () => {
  const mkDirs = async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), "iki-r19-pt-"));
    const rawDir = path.join(base, "raw");
    const distDir = path.join(base, "dist");
    await writeJsonAtomic(path.join(rawDir, "universities", "universities-national.json"), {
      origin: "seed",
      data: [
        { code: "0002", name: "Kampus B", province_name: "Jawa Barat" },
        { code: "0001", name: "Kampus A", province_name: "Jawa Barat" },
      ],
    });
    return { base, rawDir, distDir };
  };
  const a = await mkDirs();
  const b = await mkDirs();
  try {
    await withFixedTime(async () => {
      await buildUniversitiesStaticApi({ rawDir: a.rawDir, distDir: a.distDir });
      await buildUniversitiesStaticApi({ rawDir: b.rawDir, distDir: b.distDir });
    });
    await assertByteIdentical(path.join(a.distDir, "v1", "universities"), path.join(b.distDir, "v1", "universities"));
    const all = await readJsonSafe(path.join(a.distDir, "v1", "universities", "all.json"));
    const meta = await readJsonSafe(path.join(a.distDir, "v1", "universities", "meta.json"));
    assert.equal(all.generated_at, FIXED_TIME);
    assert.equal(meta.generated_at, FIXED_TIME);
    const provs = await readJsonSafe(path.join(a.distDir, "v1", "universities", "provinces.json"));
    const sum = provs.reduce((n, p) => n + p.total, 0);
    assert.equal(sum, meta.totals.universities);
    assert.equal(all.total, meta.totals.universities);
  } finally {
    await rm(a.base, { recursive: true, force: true });
    await rm(b.base, { recursive: true, force: true });
  }
});

test("r19 openapi: endpoint statis publik Kontrak19 terdokumentasi tanpa servers", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-r19-openapi-"));
  try {
    await writeJsonAtomic(path.join(tmpDir, "v1", "catalog.json"), {
      name: "IkiApi Validated Open API",
      generated_at: "2026-12-03T12:00:00.000Z",
      modules: {},
    });
    await buildDocsSite({ distDir: tmpDir });
    const openapi = await readJsonSafe(path.join(tmpDir, "openapi.json"));
    const expected = [
      "/v1/search/tokens/{prefix2}.json",
      "/v1/wilayah/provinces.json",
      "/v1/wilayah/regencies/{province_code}.json",
      "/v1/wilayah/districts/{regency_code}.json",
      "/v1/wilayah/national/regencies-all.json",
      "/v1/referensi/bentuk-pendidikan.json",
      "/v1/universities/by-province/{province_slug}.json",
      "/v1/universities/provinces.json",
      "/sdk/iki-api.d.ts",
      "/v1/meta.json",
      "/v1/badges/schools.json",
      "/v1/badges/wilayah.json",
      "/v1/badges/quality.json",
      "/v1/db-meta.json",
      "/v1/anomalies-sample.json",
    ];
    for (const p of expected) {
      assert.ok(openapi.paths[p]?.get, `path ${p} terdokumentasi`);
      assert.ok(!("servers" in openapi.paths[p].get), `statis tanpa servers: ${p}`);
    }
    for (const p of ["/v1/wilayah/regencies/{province_code}.json", "/v1/universities/by-province/{province_slug}.json"]) {
      assert.ok(Array.isArray(openapi.paths[p].get.parameters), `parameter path ${p}`);
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("r19 cli: --help memuat semua flag KNOWN_FLAGS tiap perintah", async () => {
  const { stdout, stderr } = await execFileAsync("node", ["src/cli/index.js", "--help"], { cwd: ROOT, timeout: 15000 });
  const help = `${stdout}\n${stderr}`;
  const mustContain = [
    "--province", "--regency", "--shard", "--regency-concurrency", "--limit-regencies",
    "--limit", "--enrich", "--limit-enrich", "--concurrency", "--delay", "--retry-failed", "--fresh",
    "--no-kabupaten-geo", "--source", "--keyword", "--seed-csv",
    "--no-releases", "--no-sqlite", "--strict", "--no-baseline",
    "--host", "--port", "--api-key", "--rate-limit",
    "--doctor", "--status", "--normalize", "--reset",
  ];
  for (const f of mustContain) assert.ok(help.includes(f), `help memuat ${f}`);
});

test("r19 cli: salah pakai keluar 2, bukan 1", async () => {
  const cases = [
    ["perintah-tak-ada-r19"],
    ["scrape", "bogu-target-r19"],
    ["enrich", "bogu-target-r19"],
    ["build", "bogu-target-r19"],
    ["normalize"],
    ["reset"],
  ];
  for (const args of cases) {
    let code = null;
    try {
      await execFileAsync("node", ["src/cli/index.js", ...args], { cwd: ROOT, timeout: 15000 });
    } catch (err) {
      code = err.code;
    }
    assert.equal(code, 2, `exit 2 untuk: ${args.join(" ")}`);
  }
});

test("r19 skrip: --help keluar 0 + argumen salah keluar 2 tanpa sentuh jaringan", async () => {
  const scripts = [
    "scripts/build-icons.mjs",
    "scripts/convert-pt-datagoid.mjs",
    "scripts/overlay-enriched.mjs",
    "scripts/diagnose-endpoints.mjs",
    "scripts/inspect-bundles.mjs",
    "scripts/inspect-full-schema.mjs",
    "scripts/probe-2026-apis.mjs",
    "scripts/probe-school-details.mjs",
  ];
  for (const s of scripts) {
    const { stdout } = await execFileAsync("node", [s, "--help"], { cwd: ROOT, timeout: 15000 });
    assert.ok(stdout.includes("Pakai:"), `${s} --help mencetak Pakai:`);
    assert.ok(stdout.includes("Kode keluar"), `${s} --help memuat kode keluar`);
  }
  const badCases = [
    ["scripts/overlay-enriched.mjs", ["--bogus-r19"]],
    ["scripts/convert-pt-datagoid.mjs", ["--bogus-r19"]],
    ["scripts/build-icons.mjs", ["--bogus-r19"]],
    ["scripts/probe-2026-apis.mjs", ["--bogus-r19"]],
    ["scripts/diagnose-endpoints.mjs", ["--bogus-r19"]],
  ];
  for (const [s, args] of badCases) {
    let code = null;
    try {
      await execFileAsync("node", [s, ...args], { cwd: ROOT, timeout: 15000 });
    } catch (err) {
      code = err.code;
    }
    assert.equal(code, 2, `exit 2 untuk ${s} ${args.join(" ")}`);
  }
});

test("r19: gzip artefak deterministik (mtime 0, hash stabil)", async () => {
  const { createHash } = await import("node:crypto");
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-r19-gz-"));
  try {
    const hash = async (p) => createHash("sha256").update(await readFile(p)).digest("hex");
    await writeGzipJsonAtomic(path.join(tmp, "a.json.gz"), { a: 1 });
    await writeGzipJsonAtomic(path.join(tmp, "b.json.gz"), { a: 1 });
    assert.equal(await hash(path.join(tmp, "a.json.gz")), await hash(path.join(tmp, "b.json.gz")));
    await writeGzipLinesAtomic(path.join(tmp, "a.nd.gz"), ["x\n"]);
    await writeGzipLinesAtomic(path.join(tmp, "b.nd.gz"), ["x\n"]);
    assert.equal(await hash(path.join(tmp, "a.nd.gz")), await hash(path.join(tmp, "b.nd.gz")));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
