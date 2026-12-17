import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { UniversitiesScraperRunner, seedFromCsv } from "../src/scrapers/pt-runner.js";
import { buildUniversitiesStaticApi } from "../src/builders/pt-builder.js";
import { readJsonSafe } from "../src/core/fs-utils.js";

const SEED = path.join(process.cwd(), "data", "seed", "universities-national.csv");

test("seed CSV tracked tersedia dengan header kontrak Inggris", async () => {
  const content = await readFile(SEED, "utf8");
  const header = content.split("\n")[0].trim();
  assert.equal(header, "code,name,type,status,accreditation,address,province_name,regency_name,website");
  const lines = content.trim().split("\n");
  assert.ok(lines.length > 500, `seed hanya ${lines.length - 1} baris`);
});

test("seedFromCsv mendukung header Inggris + field ber-koma dalam kutip", () => {
  const rows = seedFromCsv(
    'code,name,type,status,accreditation,address,province_name,regency_name,website\n' +
    '001001,"Universitas Gadjah Mada",Universitas,NEGERI,,"Bulaksumur, Caturtunggal",DI Yogyakarta,Kab. Sleman,https://www.ugm.ac.id\n' +
    "001002,Institut Teknologi Bandung,Institut,NEGERI,,Ganesha 10,Jawa Barat,Kota Bandung,https://www.itb.ac.id\n",
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].address, "Bulaksumur, Caturtunggal");
  assert.equal(rows[0].province_name, "DI Yogyakarta");
  assert.equal(rows[1].code, "001002");
});

test("seed -> runner -> builder: all.json total > 100 dan by-code bisa lookup", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ikiapi-ptseed-"));
  try {
    const checkpoints = new CheckpointManager(path.join(tmpDir, "cp"));
    const runner = new UniversitiesScraperRunner({
      adapter: null,
      checkpoints,
      rawDir: path.join(tmpDir, "raw"),
    });
    const res = await runner.run({ seedCsvPath: SEED });
    assert.ok(res.total > 100, `total runner ${res.total} <= 100`);
    assert.equal(res.origin, "seed-csv");

    const { meta } = await buildUniversitiesStaticApi({
      rawDir: path.join(tmpDir, "raw"),
      distDir: path.join(tmpDir, "dist"),
    });
    assert.ok(meta.totals.universities > 100);
    assert.ok(meta.totals.provinces > 10);

    const all = await readJsonSafe(path.join(tmpDir, "dist", "v1", "universities", "all.json"));
    assert.ok(all.total > 100);
    assert.equal(all.data.length, all.total);

    const byCode = await readJsonSafe(path.join(tmpDir, "dist", "v1", "universities", "by-code.json"));
    const firstCode = all.data[0].code;
    assert.equal(byCode[firstCode].name, all.data[0].name);
    assert.equal(byCode["001001"]?.name, "Universitas Gadjah Mada");
    assert.equal(byCode["001002"]?.name, "Universitas Indonesia");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("runner tanpa seed eksplisit fallback ke seed resmi bila gateway mati", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-pt-fallback-"));
  try {
    const checkpoints = new CheckpointManager(path.join(tmpDir, "checkpoints"));
    const runner = new UniversitiesScraperRunner({
      checkpoints,
      rawDir: path.join(tmpDir, "raw"),
    });
    runner.adapter = {
      searchUniversities: async () => {
        throw Object.assign(new Error("diblokir"), { code: 403 });
      },
    };
    const res = await runner.run({ keyword: "universitas" });
    assert.equal(res.origin, "seed-csv-default");
    assert.ok(res.total > 100, `total fallback ${res.total} <= 100`);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
