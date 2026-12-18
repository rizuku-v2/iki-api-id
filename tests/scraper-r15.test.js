import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { HttpClient, HttpClientError } from "../src/core/http-client.js";
import { readJsonSafe } from "../src/core/fs-utils.js";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { cleanField, cleanWhitespace } from "../src/utils/normalizer.js";
import { KemendikdasmenAdapter, mapSekolahKitaRow } from "../src/scrapers/kemendikdasmen-adapter.js";
import { mapSchoolRow, mapWilayahRow } from "../src/scrapers/dapodik-adapter.js";
import { mapPddiktiRow, PddiktiAdapter } from "../src/scrapers/pddikti-adapter.js";
import { SchoolsScraperRunner } from "../src/scrapers/schools-runner.js";
import { seedFromCsv, UniversitiesScraperRunner } from "../src/scrapers/pt-runner.js";
import { VillagesScraperRunner, parseCsv } from "../src/scrapers/villages-runner.js";

function http500() {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: false, status: 500, headers: { get: () => null }, body: { cancel: async () => {} } };
  };
  return { fetchImpl, calls: () => calls };
}

test("r15 http: maxRetries liar tidak lagi throw null", async () => {
  for (const bad of [-1, -100, NaN]) {
    const h = http500();
    const client = new HttpClient({ fetchImpl: h.fetchImpl, maxRetries: bad, minDelayMs: 0, baseBackoffMs: 1 });
    assert.equal(client.maxRetries, 4);
    await assert.rejects(client.request("http://uji/invalid"), (err) => {
      assert.ok(err instanceof HttpClientError, `bukan HttpClientError: ${String(err)}`);
      assert.equal(err.status, 500);
      return true;
    });
    assert.equal(h.calls(), 5);
  }
  const c0 = new HttpClient({ fetchImpl: http500().fetchImpl, maxRetries: 0, minDelayMs: 0 });
  assert.equal(c0.maxRetries, 0);
  const h2 = http500();
  const c2 = new HttpClient({ fetchImpl: h2.fetchImpl, maxRetries: "3", minDelayMs: 0, baseBackoffMs: 1 });
  assert.equal(c2.maxRetries, 3);
  await assert.rejects(c2.request("http://uji/s", { maxRetries: "sampah" }), HttpClientError);
  assert.equal(h2.calls(), 4);
});

test("r15 http: timeout dijepit ke batas setTimeout", () => {
  const c = new HttpClient({ fetchImpl: async () => ({}), timeoutMs: 5e12 });
  assert.equal(c.timeoutMs, 2147483647);
  const c2 = new HttpClient({ fetchImpl: async () => ({}), timeoutMs: 0 });
  assert.equal(c2.timeoutMs, 20000);
  const c3 = new HttpClient({ fetchImpl: async () => ({}), timeoutMs: NaN });
  assert.equal(c3.timeoutMs, 20000);
  const c4 = new HttpClient({ fetchImpl: async () => ({}), timeoutMs: "1500" });
  assert.equal(c4.timeoutMs, 1500);
});

test("r15 http: jam mundur tidak bikin tidur berjam-jam", async () => {
  const client = new HttpClient({ fetchImpl: async () => ({}), minDelayMs: 100 });
  client.nextAllowedTime = Date.now() + 3600_000;
  const started = Date.now();
  await client.waitRateLimitSlot();
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 1000, `tidur ${elapsed}ms setelah jam mundur`);
  assert.ok(client.nextAllowedTime - Date.now() < 5000);
});

test("r15 http: body raksasa ditolak sebelum di-buffer", async () => {
  let buffered = false;
  let cancelled = false;
  let calls = 0;
  const client = new HttpClient({
    fetchImpl: async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (k === "content-length" ? "999999999" : null) },
        body: { cancel: async () => { cancelled = true; } },
        json: async () => { buffered = true; return {}; },
        text: async () => { buffered = true; return ""; },
      };
    },
    minDelayMs: 0,
  });
  await assert.rejects(client.getJson("http://uji/raksasa"), /melebihi batas/);
  assert.equal(buffered, false);
  assert.equal(cancelled, true);
  assert.equal(calls, 1);
});

test("r15 http: DNS gagal dan body kosong 200 dipetakan rapi", async () => {
  const dns = new HttpClient({
    fetchImpl: async () => { throw new TypeError("fetch failed"); },
    maxRetries: 2,
    minDelayMs: 0,
    baseBackoffMs: 1,
  });
  let dnsCalls = 0;
  const origFetch = dns.fetchImpl;
  dns.fetchImpl = async (...a) => { dnsCalls += 1; return origFetch(...a); };
  await assert.rejects(dns.getJson("http://uji/dns"), /Network error/);
  assert.equal(dnsCalls, 3);

  let emptyCalls = 0;
  const empty = new HttpClient({
    fetchImpl: async () => {
      emptyCalls += 1;
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => { throw new SyntaxError("Unexpected end of JSON input"); },
      };
    },
    maxRetries: 1,
    minDelayMs: 0,
    baseBackoffMs: 1,
  });
  await assert.rejects(empty.getJson("http://uji/kosong"), /Invalid JSON/);
  assert.equal(emptyCalls, 2);
});

test("r15 runner: pageSize/konkurensi liar disanitasi", () => {
  const base = { adapter: {}, checkpoints: {}, rawDir: "/tmp/iki-r15" };
  for (const bad of [0, -5, NaN, "sampah", null]) {
    const r = new SchoolsScraperRunner({ ...base, pageSize: bad });
    assert.equal(r.pageSize, 100, `pageSize ${String(bad)}`);
  }
  assert.equal(new SchoolsScraperRunner({ ...base, pageSize: "50" }).pageSize, 50);
  assert.equal(new SchoolsScraperRunner({ ...base, pageSize: 500 }).pageSize, 100);
  assert.equal(new SchoolsScraperRunner({ ...base, pageSize: 2.7 }).pageSize, 2);
  assert.equal(new SchoolsScraperRunner({ ...base, concurrency: NaN }).concurrency, 4);
  assert.equal(new SchoolsScraperRunner({ ...base, concurrency: "6" }).concurrency, 6);
  assert.equal(new SchoolsScraperRunner({ ...base, regencyConcurrency: 0 }).regencyConcurrency, 1);
});

function esEmulator(total) {
  const calls = [];
  const rowsFor = (from, size) => {
    const rows = [];
    const end = Math.min(from + size, total);
    for (let i = from; i < end; i += 1) {
      rows.push({ npsn: String(20000000 + i), nama: `Sekolah ${i}` });
    }
    return rows;
  };
  return {
    calls,
    async searchRegencyFirstPage() {
      return { total, rows: rowsFor(0, 30), queryUsed: "Kab. Uji" };
    },
    async searchSchoolsPage({ page, size }) {
      calls.push({ page, size });
      if (page * size + size > 10000) {
        throw new Error("ES 400: Result window is too large");
      }
      return { total, rows: rowsFor(page * size, size) };
    },
  };
}

test("r15 runner: ekor jendela ES dipecah size-1 (total 9999, size 30)", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iki-r15-es-"));
  try {
    const fake = esEmulator(9999);
    const runner = new SchoolsScraperRunner({
      adapter: fake,
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
      pageSize: 30,
      concurrency: 4,
      regencyConcurrency: 1,
      logger: null,
    });
    const res = await runner.crawlRegencyIndex(
      { code: "010000", name: "Kab. Uji", parent_code: "010000", bps_code: null },
      { code: "010000", name: "Prov Uji" }
    );
    assert.equal(res.schools.length, 9999);
    assert.equal(new Set(res.schools.map((s) => s.npsn)).size, 9999);
    assert.equal(res.schools[0].npsn, "20000000");
    for (const c of fake.calls) {
      assert.ok(c.page * c.size + c.size <= 10000, `di luar jendela: ${JSON.stringify(c)}`);
    }
    assert.ok(fake.calls.some((c) => c.size === 1), "tanpa permintaan ekor size-1");
    assert.equal(fake.calls.length, 332 + 9);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("r15 runner: batas pas 10000 tidak memicu ekor", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iki-r15-es10000-"));
  try {
    const calls = [];
    const rowsFor = (from, size) => {
      const rows = [];
      for (let i = from; i < Math.min(from + size, 10000); i += 1) {
        rows.push({ npsn: String(20000000 + i), nama: `Sekolah ${i}` });
      }
      return rows;
    };
    const fake = {
      async searchRegencyFirstPage() {
        return { total: 10000, rows: rowsFor(0, 100), queryUsed: "Kab. Penuh" };
      },
      async searchSchoolsPage({ page, size }) {
        calls.push({ page, size });
        if (page * size + size > 10000) throw new Error("ES 400");
        return { total: 10000, rows: rowsFor(page * size, size) };
      },
    };
    const runner = new SchoolsScraperRunner({
      adapter: fake,
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
      pageSize: 100,
      logger: null,
    });
    const res = await runner.crawlRegencyIndex(
      { code: "020000", name: "Kab. Penuh", parent_code: "020000", bps_code: null },
      { code: "020000", name: "Prov Penuh" }
    );
    assert.equal(res.schools.length, 10000);
    assert.ok(calls.every((c) => c.size === 100));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("r15 adapter: page/size liar disanitasi sebelum ke upstream", async () => {
  assert.equal(new KemendikdasmenAdapter({ httpClient: {}, pageSize: "50" }).pageSize, 50);
  assert.equal(new KemendikdasmenAdapter({ httpClient: {}, pageSize: 0 }).pageSize, 100);
  const bodies = [];
  const adapter = new KemendikdasmenAdapter({
    httpClient: {
      request: async (url, opts) => {
        bodies.push(JSON.parse(opts.body));
        return { total: 0, data: [] };
      },
    },
  });
  await adapter.searchSchoolsPage({ page: -1, size: NaN });
  assert.deepEqual([bodies[0].page, bodies[0].size], [0, 100]);
  await adapter.searchSchoolsPage({ page: "3", size: "25" });
  assert.deepEqual([bodies[1].page, bodies[1].size], [3, 25]);
  await adapter.searchSchoolsPage({ size: 500 });
  assert.equal(bodies[2].size, 100);
});

async function writeRegencyFiles(rawDir, files) {
  const regDir = path.join(rawDir, "schools", "regencies");
  await mkdir(regDir, { recursive: true });
  for (const [name, payload] of Object.entries(files)) {
    await writeFile(path.join(regDir, name), JSON.stringify(payload));
  }
}

test("r15 enrich: limitFiles/limitEnrich toleran string dan sampah", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iki-r15-lim-"));
  try {
    await writeRegencyFiles(path.join(dir, "raw"), {
      "010000.json": { regency: { code: "010000", name: "A" }, schools: [] },
      "020000.json": { regency: { code: "020000", name: "B" }, schools: [] },
      "030000.json": { regency: { code: "030000", name: "C" }, schools: [] },
    });
    const runner = new SchoolsScraperRunner({
      adapter: {},
      checkpoints: {},
      rawDir: path.join(dir, "raw"),
      logger: null,
    });
    assert.equal((await runner.enrichExistingRawFiles({ limitFiles: "2" })).filesScanned, 2);
    assert.equal((await runner.enrichExistingRawFiles({ limitFiles: "sampah" })).filesScanned, 3);
    assert.equal((await runner.enrichExistingRawFiles({ limitFiles: 2.7 })).filesScanned, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  for (const [opt, expected] of [["1", 1], ["sampah", 2]]) {
    const dir2 = await mkdtemp(path.join(os.tmpdir(), "iki-r15-enr-"));
    try {
      await writeRegencyFiles(path.join(dir2, "raw"), {
        "010000.json": {
          regency: { code: "010000", name: "A" },
          schools: [
            { npsn: "10000001", name: "S1", source: { school_id: "u1" } },
            { npsn: "10000002", name: "S2", source: { school_id: "u2" } },
          ],
        },
      });
      const runner = new SchoolsScraperRunner({
        adapter: { fetchSchoolFullDetail: async () => ({ data: {} }) },
        checkpoints: {},
        rawDir: path.join(dir2, "raw"),
        logger: null,
      });
      const res = await runner.enrichExistingRawFiles({ limitEnrich: opt });
      assert.equal(res.schoolsEnriched, expected, `limitEnrich ${opt}`);
    } finally {
      await rm(dir2, { recursive: true, force: true });
    }
  }
});

test("r15 enrich: save konkurensi tidak sobek", async () => {
  const schools = Array.from({ length: 60 }, (_, i) => ({
    npsn: String(30000000 + i),
    name: `S${i}`,
    source: { school_id: `u${i}` },
  }));
  const runner = new SchoolsScraperRunner({
    adapter: {
      fetchSchoolFullDetail: async (id) => ({
        data: { sekolah: [{ semester_id: "20251", lintang: "-6,2", bujur: "106,8", sekolah_id: id }] },
      }),
    },
    checkpoints: {},
    rawDir: "/tmp/iki-r15",
    concurrency: 8,
    logger: null,
  });
  const saves = [];
  const res = await runner.enrichSchoolsList(schools, {
    label: "uji",
    onCheckpointSave: async (snap) => { saves.push(snap.map((s) => s.npsn)); },
  });
  assert.equal(res.enrichedNow, 60);
  assert.equal(res.remainingUnenriched, 0);
  assert.ok(saves.length >= 1);
  for (const snap of saves) {
    assert.equal(snap.length, 60);
    assert.ok(snap.every((n) => typeof n === "string" && n.length === 8));
  }
  assert.ok(res.schools.every((s) => s.source.enriched === true));
});

test("r15 csv: BOM tidak lagi menghanguskan seed", () => {
  const withBom = seedFromCsv("\uFEFFkode_pt,nama_pt\n001,Univ X\n");
  assert.equal(withBom.length, 1);
  assert.equal(withBom[0].code, "001");
  const rows = parseCsv("\uFEFF11,Aceh\n11.01,Aceh Besar\n");
  assert.deepEqual(rows[0], ["11", "Aceh"]);
  const quoted = seedFromCsv('kode_pt,nama_pt\n002,"Univ ""Y""\nKampus"\n');
  assert.equal(quoted.length, 1);
  assert.equal(quoted[0].name, 'Univ "Y" Kampus');
});

test("r15 pt: seed kosong melempar, snapshot korup tidak buang gateway", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iki-r15-pt-"));
  try {
    const emptyCsv = path.join(dir, "kosong.csv");
    await writeFile(emptyCsv, "kode_pt,nama_pt\n");
    const runner = new UniversitiesScraperRunner({
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
      logger: null,
    });
    await assert.rejects(runner.run({ seedCsvPath: emptyCsv }), /kosong\/tidak terbaca/);
    const snap = await readJsonSafe(path.join(dir, "raw", "universities", "universities-national.json"), null);
    assert.equal(snap, null);

    const seedPath = path.join("data", "seed", "universities-national.csv");
    const seedCount = seedFromCsv(await readFile(seedPath, "utf8")).length;
    assert.ok(seedCount > 100, "seed rujukan hilang");
    const outDir = path.join(dir, "raw", "universities");
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, "universities-national.json"), "{korup");
    const gatewayRows = Array.from({ length: seedCount + 100 }, (_, i) => ({
      code: `G${String(i).padStart(5, "0")}`,
      name: `Univ ${i}`,
      source: { provider: "pddikti-kemdiktisaintek", enriched: false },
    }));
    const runner2 = new UniversitiesScraperRunner({
      adapter: { searchUniversities: async () => gatewayRows },
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
      logger: null,
    });
    const res = await runner2.run({ keyword: "universitas" });
    assert.equal(res.total, seedCount + 100);
    assert.equal(res.origin, "gateway-api");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("r15 villages: validasi dulu sebelum checkpoint, minVillages waras", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iki-r15-vil-"));
  try {
    const checkpoints = new CheckpointManager(path.join(dir, "cp"));
    await checkpoints.markKeyDone("wilayah-villages-2027", "010000");
    const noHttp = new VillagesScraperRunner({
      checkpoints,
      rawDir: path.join(dir, "raw"),
      logger: null,
    });
    await assert.rejects(noHttp.run({ fresh: true }), /httpClient/);
    const kept = await checkpoints.load("wilayah-villages-2027");
    assert.deepEqual(kept.completedKeys, ["010000"]);

    const sql = "INSERT INTO `wilayah` VALUES ('11','Aceh'),('11.01','Aceh Besar'),"
      + "('11.01.01','Ingin Jaya'),('11.01.01.2001','Lambheu'),('11.01.01.2002','Lamteungoh');";
    const tiny = new VillagesScraperRunner({
      httpClient: { getText: async () => sql },
      checkpoints,
      rawDir: path.join(dir, "raw"),
      logger: null,
    });
    await assert.rejects(tiny.run({ source: "cahyadsn", minVillages: NaN }), /tampak rusak/);
    await assert.rejects(tiny.run({ source: "cahyadsn", minVillages: "3" }), /minimal 3/);
    const ok = await tiny.run({ source: "cahyadsn", minVillages: 0 });
    assert.equal(ok.villagesCount, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("r15 util: BOM json, zero-width, dan cleanField", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iki-r15-util-"));
  try {
    const p = path.join(dir, "bom.json");
    await writeFile(p, "\uFEFF{\"a\":1}");
    assert.deepEqual(await readJsonSafe(p, null), { a: 1 });
    assert.equal(await readJsonSafe(path.join(dir, "hilang.json"), "fb"), "fb");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  assert.equal(cleanWhitespace("a\u200Bb"), "ab");
  assert.equal(cleanWhitespace("\uFEFFKota  Depok"), "Kota Depok");
  assert.equal(cleanField({}), "");
  assert.equal(cleanField(["x"]), "");
  assert.equal(cleanField(true), "");
  assert.equal(cleanField(123), "123");
  assert.equal(cleanField(" a  b "), "a b");
});

test("r15 mapper: baris malformasi ditolak, bukan [object Object]", () => {
  assert.equal(mapSekolahKitaRow({ npsn: "12345678", nama: { x: 1 } }), null);
  assert.equal(mapSekolahKitaRow({ npsn: "12345678", nama: ["S"] }), null);
  const wajar = mapSekolahKitaRow({ npsn: "12345678", nama: "SDN 01", provinsi: {}, kabupaten: "Kota Depok", akreditasi: {} });
  assert.equal(wajar.region.dapodik.province_name, null);
  assert.equal(wajar.region.dapodik.regency_name, "Kota Depok");
  assert.equal(wajar.accreditation, null);
  assert.ok(!JSON.stringify(wajar).includes("object Object"));

  assert.equal(mapSchoolRow({ npsn: "12345678", nama: { x: 1 } }), null);
  const dw = mapWilayahRow({ kode_wilayah: "010000", nama: {} });
  assert.equal(dw.name, "");

  assert.equal(mapPddiktiRow({ kode_pt: {}, nama_pt: "Univ X" }), null);
  assert.equal(mapPddiktiRow({ kode_pt: "001", nama_pt: ["U"] }), null);
  const numId = mapPddiktiRow({ id: 123, nama_pt: "Univ X" });
  assert.equal(numId.code, "123");
  const pdd = mapPddiktiRow({ kode_pt: "001", nama_pt: "Univ X", alamat: {}, website: true });
  assert.equal(pdd.address, null);
  assert.equal(pdd.website, null);

  const adapter = new PddiktiAdapter({
    httpClient: { getText: async () => JSON.stringify([{ kode: {}, nama: "A" }, { kode: "01", nama: "B" }]) },
  });
  return adapter.listProvinces().then((provs) => {
    assert.deepEqual(provs, [{ code: "01", name: "B" }]);
  });
});
