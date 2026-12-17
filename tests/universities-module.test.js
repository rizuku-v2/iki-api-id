import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { HttpClient } from "../src/core/http-client.js";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { PddiktiAdapter, mapPddiktiRow, isGatewayBlockPayload } from "../src/scrapers/pddikti-adapter.js";
import { UniversitiesScraperRunner } from "../src/scrapers/pt-runner.js";
import { buildUniversitiesStaticApi } from "../src/builders/pt-builder.js";
import { readJsonSafe } from "../src/core/fs-utils.js";

test("mapPddiktiRow memetakan kode dan nama kampus, menolak baris kosong", () => {
  const row = mapPddiktiRow({ kode_pt: "001001", nama_pt: "Universitas Indonesia", jenis: "Universitas", status: "NEGERI", akreditasi: "A", provinsi: "DKI Jakarta" });
  assert.equal(row.code, "001001");
  assert.equal(row.name, "Universitas Indonesia");
  assert.equal(row.status, "NEGERI");
  assert.equal(mapPddiktiRow({}), null);
  assert.equal(mapPddiktiRow(null), null);
});

test("isGatewayBlockPayload mendeteksi halaman blokir gateway", () => {
  assert.equal(isGatewayBlockPayload("<title>403 - Permintaan Diblokir</title>"), true);
  assert.equal(isGatewayBlockPayload('{"data":[]}'), false);
});

test("PddiktiAdapter.probe melaporkan blocked tanpa melempar saat gateway menolak", async () => {
  const blockedFetch = async (url) => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () => "<title>403 - Permintaan Diblokir</title>",
    json: async () => ({}),
  });
  const http = new HttpClient({ minDelayMs: 0, maxRetries: 0, fetchImpl: blockedFetch });
  const adapter = new PddiktiAdapter({ httpClient: http });
  const res = await adapter.probe();
  assert.equal(res.apiStatus, "blocked");
});

test("UniversitiesScraperRunner fallback ke seed resmi saat gateway diblokir (bukan snapshot kosong)", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ikiapi-pt-"));
  try {
    const blockedFetch = async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => "<title>403 - Permintaan Diblokir</title>",
      json: async () => ({}),
    });
    const http = new HttpClient({ minDelayMs: 0, maxRetries: 0, fetchImpl: blockedFetch });
    const adapter = new PddiktiAdapter({ httpClient: http });
    const checkpoints = new CheckpointManager(path.join(tmpDir, "cp"));
    const runner = new UniversitiesScraperRunner({ adapter, checkpoints, rawDir: path.join(tmpDir, "raw") });
    const res = await runner.run({ keyword: "universitas" });
    assert.equal(res.origin, "seed-csv-default");
    assert.ok(res.total > 100, `total fallback ${res.total} <= 100`);

    const { meta } = await buildUniversitiesStaticApi({
      rawDir: path.join(tmpDir, "raw"),
      distDir: path.join(tmpDir, "dist"),
    });
    assert.ok(meta.totals.universities > 100);
    const all = await readJsonSafe(path.join(tmpDir, "dist", "v1", "universities", "all.json"));
    assert.equal(all.total, res.total);
    assert.equal(all.data.length, res.total);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("buildUniversitiesStaticApi mengelompokkan kampus per provinsi dan by-code", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ikiapi-pt2-"));
  try {
    const { writeJsonAtomic } = await import("../src/core/fs-utils.js");
    const { ensureDir } = await import("../src/core/fs-utils.js");
    await ensureDir(path.join(tmpDir, "raw", "universities"));
    await writeJsonAtomic(path.join(tmpDir, "raw", "universities", "universities-national.json"), {
      scraped_at: new Date().toISOString(),
      origin: "seed-csv",
      total: 2,
      data: [
        { code: "001001", name: "Universitas Indonesia", type: "Universitas", status: "NEGERI", accreditation: "A", province_name: "DKI Jakarta", website: "https://ui.ac.id" },
        { code: "001002", name: "Institut Teknologi Bandung", type: "Institut", status: "NEGERI", accreditation: "A", province_name: "Jawa Barat" },
      ],
    });
    const { meta } = await buildUniversitiesStaticApi({
      rawDir: path.join(tmpDir, "raw"),
      distDir: path.join(tmpDir, "dist"),
    });
    assert.equal(meta.totals.universities, 2);
    assert.equal(meta.totals.provinces, 2);
    const byCode = await readJsonSafe(path.join(tmpDir, "dist", "v1", "universities", "by-code.json"));
    assert.equal(byCode["001001"].name, "Universitas Indonesia");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
