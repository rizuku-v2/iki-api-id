import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { PddiktiAdapter } from "../src/scrapers/pddikti-adapter.js";
import { KemendikdasmenAdapter } from "../src/scrapers/kemendikdasmen-adapter.js";
import { SchoolsScraperRunner } from "../src/scrapers/schools-runner.js";
import { UniversitiesScraperRunner } from "../src/scrapers/pt-runner.js";
import { CheckpointManager } from "../src/core/checkpoint.js";

test("r14 pddikti tahan payload objek tunggal", async () => {
  const stub = {
    getText: async (url) =>
      url.includes("list_provinsi")
        ? JSON.stringify({ data: { kode: "01", nama: "Jawa Barat" } })
        : JSON.stringify({ data: { kode_pt: "001", nama_pt: "Univ X" } }),
  };
  const adapter = new PddiktiAdapter({ httpClient: stub });
  const univs = await adapter.searchUniversities("x");
  assert.equal(univs.length, 1);
  assert.equal(univs[0].code, "001");
  const provs = await adapter.listProvinces();
  assert.equal(provs.length, 1);
  assert.equal(provs[0].code, "01");
});

test("r14 checkpoint tahan file korup", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iki-r14-cp-"));
  try {
    await writeFile(path.join(dir, "rusak.checkpoint.json"), "{korup");
    await writeFile(
      path.join(dir, "sehat.checkpoint.json"),
      JSON.stringify({ job: "sehat", completedKeys: ["a"], failedKeys: {}, stats: {} })
    );
    const manager = new CheckpointManager(dir);
    const loaded = await manager.load("rusak");
    assert.deepEqual(loaded.completedKeys, []);
    const jobs = await manager.listJobs();
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].job, "sehat");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("r14 kandidat gagal tidak bunuh kandidat sehat", async () => {
  let calls = 0;
  const stub = {
    request: async () => {
      calls += 1;
      if (calls === 1) throw Object.assign(new Error("HTTP 500"), { status: 500 });
      return { total: 3, data: [], raw: {} };
    },
  };
  const adapter = new KemendikdasmenAdapter({ httpClient: stub });
  const res = await adapter.searchRegencyFirstPage("Kabupaten Bogor");
  assert.equal(res.total, 3);
  assert.ok(calls > 1);
});

test("r14 pageSize NaN dijaga ke 100", () => {
  const stub = { request: async () => ({ total: 0, data: [] }) };
  const adapter = new KemendikdasmenAdapter({ httpClient: stub, pageSize: NaN });
  assert.equal(adapter.pageSize, 100);
});

test("r14 seed eksplisit hilang beri error jelas", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iki-r14-pt-"));
  try {
    const runner = new UniversitiesScraperRunner({
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
    });
    await assert.rejects(() => runner.run({ seedCsvPath: path.join(dir, "hilang.csv") }), /Seed CSV tidak ditemukan/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("r14 cache regency korup tidak gagalkan index", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "iki-r14-sch-"));
  try {
    const rawDir = path.join(dir, "raw");
    await mkdir(path.join(rawDir, "schools", "regencies"), { recursive: true });
    await writeFile(path.join(rawDir, "schools", "regencies", "320100.json"), "{korup");
    const adapter = {
      searchRegencyFirstPage: async () => ({ total: 1, rows: [{ npsn: "20100001", nama: "SDN Satu" }], queryUsed: "Kab. Bogor" }),
      searchSchoolsPage: async () => ({ total: 1, rows: [], raw: {} }),
    };
    const runner = new SchoolsScraperRunner({
      adapter,
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir,
    });
    const res = await runner.crawlRegencyIndex({ code: "320100", name: "Kab. Bogor" }, null);
    assert.equal(res.schools.length, 1);
    assert.equal(res.schools[0].npsn, "20100001");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
