import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { Logger } from "../src/core/logger.js";
import { HttpClient, HttpClientError } from "../src/core/http-client.js";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { atomicWriteFile } from "../src/core/fs-utils.js";
import { getConfig } from "../src/config/env.js";
import {
  cleanWhitespace,
  levenshtein,
  normalizeNonNegativeInt,
  normalizeNpsn,
  normalizeWilayahCode,
} from "../src/utils/normalizer.js";
import {
  mapPortalDistrict,
  mapSekolahKitaRow,
} from "../src/scrapers/kemendikdasmen-adapter.js";
import { mapSchoolRow, mapWilayahRow } from "../src/scrapers/dapodik-adapter.js";
import { computeGeometryStats } from "../src/scrapers/wilayah-runner.js";
import { parseCsv } from "../src/scrapers/villages-runner.js";
import { seedFromCsv } from "../src/scrapers/pt-runner.js";

const ESC = String.fromCharCode(27);
const RLO = String.fromCharCode(0x202e);
const ZWSP = String.fromCharCode(0x200b);

test("r16: Logger.format melipat newline dan mengupas ANSI (anti injeksi log)", () => {
  const logger = new Logger({ scope: "t", level: "debug" });
  const evil = "Depok\n[ERROR] palsu" + ESC + "[31mMERAH" + ESC + "]0;title" + String.fromCharCode(7);
  const out = logger.format("INFO", "green", evil, { nama: evil });
  assert.ok(!out.includes("\n"), "log harus satu baris");
  assert.ok(!out.includes("\r"), "tanpa carriage return");
  assert.ok(!out.includes(ESC), "tanpa karakter ESC");
  assert.ok(out.includes("Depok [ERROR] palsu"), "konten dilipat jadi satu baris: " + out);
});

test("r16: cleanWhitespace menormalkan full-width, bidi, ANSI, C0", () => {
  assert.equal(cleanWhitespace("１２３ ABC"), "123 ABC");
  assert.equal(cleanWhitespace("SDN 01 " + RLO + " eviL"), "SDN 01 eviL");
  assert.equal(cleanWhitespace("A" + ESC + "[2J B"), "A B");
  assert.equal(cleanWhitespace("A" + String.fromCharCode(0, 7, 127) + "B"), "AB");
  assert.equal(cleanWhitespace("a" + ZWSP + "b"), "ab");
  assert.equal(cleanWhitespace("  sd   negeri   12  "), "sd negeri 12");
});

test("r16: NPSN dan kode wilayah full-width tetap terurai", () => {
  assert.equal(normalizeNpsn("１２３４５６７８"), "12345678");
  assert.equal(normalizeWilayahCode("３２００００"), "320000");
  assert.equal(normalizeNpsn("12345678"), "12345678");
});

test("r16: normalizeNonNegativeInt tidak terpotong parseInt dan menolak unsafe", () => {
  assert.equal(normalizeNonNegativeInt("1e5"), 100000);
  assert.equal(normalizeNonNegativeInt(1e21), null);
  assert.equal(normalizeNonNegativeInt("9007199254740993"), null);
  assert.equal(normalizeNonNegativeInt("12"), 12);
  assert.equal(normalizeNonNegativeInt("12.9"), 12);
  assert.equal(normalizeNonNegativeInt(12.9), 12);
  assert.equal(normalizeNonNegativeInt(0), 0);
  assert.equal(normalizeNonNegativeInt(-5), null);
  assert.equal(normalizeNonNegativeInt(""), null);
  assert.equal(normalizeNonNegativeInt(null), null);
});

test("r16: levenshtein dibatasi agar string hostile tak menggantung", () => {
  assert.equal(levenshtein("a".repeat(8000), "a".repeat(7999) + "b", 2), 3);
  assert.equal(levenshtein("kecamatan", "kecamaten", 2), 1);
  assert.equal(levenshtein("sama", "sama"), 0);
});

test("r16: mapper mengembalikan null untuk baris null/non-objek", () => {
  for (const fn of [mapSekolahKitaRow, mapPortalDistrict, mapSchoolRow, mapWilayahRow]) {
    assert.equal(fn(null), null, fn.name);
    assert.equal(fn(undefined), null, fn.name);
    assert.equal(fn(42), null, fn.name);
  }
  const ok = mapSekolahKitaRow({ npsn: "12345678", nama: "SDN 01 Depok" });
  assert.equal(ok.npsn, "12345678");
});

test("r16: nama hostile di mapper terlipat satu baris tanpa ESC", () => {
  const mapped = mapSekolahKitaRow({ npsn: "12345678", nama: "SDN\nX" + ESC + "[31m" + RLO });
  assert.ok(mapped);
  assert.ok(!mapped.name_raw.includes("\n") && !mapped.name_raw.includes(ESC));
  assert.ok(!mapped.name.includes("\n") && !mapped.name.includes(ESC));
});

test("r16: checkpoint tahan kunci __proto__ tanpa korup prototipe", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r16-ckpt-"));
  try {
    const cm = new CheckpointManager(dir);
    await cm.markKeyFailed("job1", "__proto__", "boom");
    await cm.markKeyFailed("job1", "__proto__", "boom2");
    const st = await cm.load("job1");
    assert.ok(Object.keys(st.failedKeys).includes("__proto__"));
    assert.equal(st.failedKeys.__proto__.attempts, 2);
    assert.equal({}.attempts, undefined);
    assert.equal(st.stats.failed, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("r16: env spasi-kosong jatuh ke default, bukan direktori spasi/URL kosong", () => {
  const cfg = getConfig({
    envPath: path.join(os.tmpdir(), "iki-r16-tidak-ada.env"),
    env: {
      IKI_DATA_DIR: "   ",
      IKI_SEKOLAH_KITA_URL: "   ",
      IKI_USER_AGENT: "   ",
      IKI_LOG_LEVEL: "  INFO  ",
    },
  });
  assert.ok(cfg.paths.dataDir.endsWith("data"), cfg.paths.dataDir);
  assert.equal(cfg.sources.sekolahKitaUrl, "https://sekolah.data.kemendikdasmen.go.id");
  assert.ok(!cfg.sources.portalDataUrl.includes(" "), cfg.sources.portalDataUrl);
  assert.ok(cfg.http.userAgent.length > 10);
  assert.equal(cfg.logLevel, "info");
});

test("r16: HttpClient menolak skema non-http tanpa memanggil fetch", async () => {
  let calls = 0;
  const client = new HttpClient({
    fetchImpl: async () => {
      calls += 1;
      throw new Error("must-not-fetch");
    },
    minDelayMs: 0,
  });
  for (const url of ["file:///etc/passwd", "ftp://h/x", "javascript:alert(1)", "notaurl"]) {
    await assert.rejects(() => client.getJson(url), HttpClientError);
  }
  assert.equal(calls, 0);
  const okClient = new HttpClient({
    fetchImpl: async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ ok: 1 }) }),
    minDelayMs: 0,
  });
  assert.deepEqual(await okClient.getJson("HTTPS://example.local/A"), { ok: 1 });
});

test("r16: HttpClient menyamarkan userinfo di pesan error dan err.url", async () => {
  const client = new HttpClient({
    fetchImpl: async () => ({ ok: false, status: 500, headers: new Headers(), body: { cancel: async () => {} } }),
    minDelayMs: 0,
    baseBackoffMs: 1,
    maxRetries: 0,
  });
  const err = await client.getJson("https://user:s3cret@example.local/api").then(
    () => null,
    (e) => e
  );
  assert.ok(err instanceof HttpClientError);
  assert.ok(!err.message.includes("s3cret"), err.message);
  assert.ok(!String(err.url).includes("s3cret"), String(err.url));
  assert.ok(err.message.includes("example.local"), err.message);
});

test("r16: HttpClient membaca stream getReader dengan benar (jalur bounded)", async () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ halo: "dunia" }));
  const body = {
    getReader: () => {
      let n = 0;
      return {
        read: async () => (n++ === 0 ? { done: false, value: bytes } : { done: true, value: undefined }),
        cancel: async () => {},
      };
    },
  };
  const client = new HttpClient({
    fetchImpl: async () => ({ ok: true, status: 200, headers: new Headers(), body }),
    minDelayMs: 0,
  });
  assert.deepEqual(await client.getJson("https://example.local/j"), { halo: "dunia" });
});

test("r16: geometri menolak NaN/Infinity dan sarang dalam tanpa crash", () => {
  assert.deepEqual(computeGeometryStats({ type: "Point", coordinates: [NaN, NaN] }), {
    bbox: null,
    centroid: null,
    vertex_count: 0,
  });
  assert.deepEqual(computeGeometryStats({ type: "Point", coordinates: [Infinity, 5] }), {
    bbox: null,
    centroid: null,
    vertex_count: 0,
  });
  let deep = [1, 2];
  for (let i = 0; i < 20000; i += 1) deep = [deep];
  const stats = computeGeometryStats({ type: "X", coordinates: deep });
  assert.equal(stats.vertex_count, 0);
  const sane = computeGeometryStats({
    type: "Polygon",
    coordinates: [[[106, -6], [107, -6], [107, -5], [106, -5], [106, -6]]],
  });
  assert.equal(sane.vertex_count, 5);
  assert.deepEqual(sane.bbox, [106, -6, 107, -5]);
});

test("r16: parser CSV benar untuk kutip dan medan sangat panjang", () => {
  assert.deepEqual(parseCsv('a,"b,c",d\n1,2,3'), [["a", "b,c", "d"], ["1", "2", "3"]]);
  const longField = "x".repeat(200000);
  const rows = parseCsv('kode,nama\n001,"' + longField + '"\n');
  assert.equal(rows[1][1], longField);
  const seed = seedFromCsv('kode_pt,nama_pt\n001,"Univ, X"\n');
  assert.equal(seed[0].name, "Univ, X");
  const seedLong = seedFromCsv('kode_pt,nama_pt\n002,"' + longField + '"\n');
  assert.equal(seedLong[0].name, longField);
});

test("r16: atomicWriteFile gagal tanpa merusak file tujuan lama", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r16-fs-"));
  try {
    const target = path.join(dir, "keep.json");
    await atomicWriteFile(target, "ASLI");
    const blocker = path.join(dir, "blocker");
    fs.writeFileSync(blocker, "bukan-direktori");
    await assert.rejects(atomicWriteFile(path.join(blocker, "x.json"), "BARU"));
    assert.equal(fs.readFileSync(target, "utf8"), "ASLI");
    await atomicWriteFile(target, "BARU");
    assert.equal(fs.readFileSync(target, "utf8"), "BARU");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
