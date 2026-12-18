import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getConfig } from "../src/config/env.js";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { PddiktiAdapter } from "../src/scrapers/pddikti-adapter.js";
import {
  KemendikdasmenAdapter,
  mapSekolahKitaRow,
  mergeFullDetailIntoSchool,
} from "../src/scrapers/kemendikdasmen-adapter.js";
import { UniversitiesScraperRunner } from "../src/scrapers/pt-runner.js";
import { SchoolsScraperRunner, sliceItemsByShard } from "../src/scrapers/schools-runner.js";
import { WilayahScraperRunner } from "../src/scrapers/wilayah-runner.js";
import { parseCsvRows } from "../src/utils/csv.js";
import { cleanWhitespace } from "../src/utils/normalizer.js";

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

test("r18 M2: sliceItemsByShard tanpa spec kembalikan salinan, bukan ref input", () => {
  const input = [{ code: "a" }, { code: "b" }];
  const out = sliceItemsByShard(input, null);
  assert.deepEqual(out, input);
  assert.notEqual(out, input);
  out.push({ code: "c" });
  assert.equal(input.length, 2);
});

test("r18 C2: rawGet non-JSON rantai cause + cuplikan body", async () => {
  const body = "<html>\nblokir total bukan json";
  const adapter = new PddiktiAdapter({ httpClient: { getText: async () => body } });
  await assert.rejects(adapter.rawGet("/api/x"), (err) => {
    assert.equal(err.code, "PDDIKTI_BAD_RESPONSE");
    assert.match(err.message, /\/api\/x/);
    assert.match(err.message, /blokir total bukan json/);
    assert.ok(!/[\r\n]/.test(err.message));
    assert.ok(err.cause instanceof SyntaxError);
    return true;
  });
});

test("r18 C3: seed CSV hilang rantai cause ENOENT", async () => {
  const dir = tmpDir("r18-c3-");
  try {
    const runner = new UniversitiesScraperRunner({
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
    });
    await assert.rejects(runner.run({ seedCsvPath: path.join(dir, "tak-ada.csv") }), (err) => {
      assert.match(err.message, /Seed CSV tidak ditemukan/);
      assert.equal(err.cause?.code, "ENOENT");
      return true;
    });
  } finally {
    rmDir(dir);
  }
});

test("r18 C4: enrich tanpa direktori raw rantai cause ENOENT", async () => {
  const dir = tmpDir("r18-c4-");
  try {
    const runner = new SchoolsScraperRunner({
      adapter: {},
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
    });
    await assert.rejects(runner.enrichExistingRawFiles({}), (err) => {
      assert.match(err.message, /Belum ada data mentah/);
      assert.equal(err.cause?.code, "ENOENT");
      return true;
    });
  } finally {
    rmDir(dir);
  }
});

test("r18 F1: hasil kosong pertahankan snapshot lama, bukan menimpa", async () => {
  const dir = tmpDir("r18-f1-");
  try {
    const outDir = path.join(dir, "raw", "universities");
    fs.mkdirSync(outDir, { recursive: true });
    const snapPath = path.join(outDir, "universities-national.json");
    const prevData = [{ code: "a", name: "A" }, { code: "b", name: "B" }];
    fs.writeFileSync(snapPath, JSON.stringify({ scraped_at: "lama", origin: "seed-csv-default", total: 2, data: prevData }));
    const dead = { searchUniversities: async () => { const e = new Error("mati"); e.code = "X"; throw e; } };
    const runner = new UniversitiesScraperRunner({
      adapter: dead,
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
      defaultSeedCsvPath: path.join(dir, "seed-hilang.csv"),
    });
    const res = await runner.run({});
    assert.equal(res.total, 2);
    assert.equal(res.origin, "seed-csv-default");
    const after = JSON.parse(fs.readFileSync(snapPath, "utf8"));
    assert.deepEqual(after.data, prevData);
  } finally {
    rmDir(dir);
  }
});

test("r18 F1: tanpa snapshot lama, hasil kosong tetap tulis file penanda", async () => {
  const dir = tmpDir("r18-f1b-");
  try {
    const dead = { searchUniversities: async () => { const e = new Error("mati"); e.code = "X"; throw e; } };
    const runner = new UniversitiesScraperRunner({
      adapter: dead,
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
      defaultSeedCsvPath: path.join(dir, "seed-hilang.csv"),
    });
    const res = await runner.run({});
    assert.equal(res.total, 0);
    const snap = JSON.parse(fs.readFileSync(path.join(dir, "raw", "universities", "universities-national.json"), "utf8"));
    assert.equal(snap.total, 0);
    assert.match(snap.origin, /gateway-X/);
  } finally {
    rmDir(dir);
  }
});

test("r18 F2: full-detail objek tunggal ikut di-merge, bukan diam-diam kosong", () => {
  const base = mapSekolahKitaRow({ npsn: "12345678", nama: "SDN 01", sekolah_id: "u1" }, {});
  const out = mergeFullDetailIntoSchool(base, {
    data: {
      sekolah: { lintang: -6.5, bujur: 106.8, nomor_telepon: "0211" },
      rasio_siswa: { jml_pd: 500, jml_rombel: 12 },
      foto_sekolah: { path_file: "foto-1.jpg" },
    },
  });
  assert.equal(out.source.enriched, true);
  assert.equal(out.stats.students, 500);
  assert.equal(out.stats.study_groups, 12);
  assert.deepEqual(out.coordinates, { lat: -6.5, lng: 106.8 });
  assert.deepEqual(out.photos, ["foto-1.jpg"]);
  assert.equal(base.stats.students, null);
});

test("r18 F3: probe Kemendikdasmen lapor ok:false, bukan melempar", async () => {
  const boom = {
    getJson: async () => { throw new Error("ECONNREFUSED"); },
    request: async () => { throw new Error("ECONNREFUSED"); },
  };
  const res = await new KemendikdasmenAdapter({ httpClient: boom }).probe();
  assert.equal(res.ok, false);
  assert.match(res.error, /ECONNREFUSED/);
  assert.ok(typeof res.elapsedMs === "number");
});

test("r18 F4: getConfig tidak mutasi env pemanggil dan tahan frozen", () => {
  const dir = tmpDir("r18-f4-");
  try {
    const envFile = path.join(dir, ".env");
    fs.writeFileSync(envFile, "IKI_CONCURRENCY=9\nIKI_LOG_LEVEL=file\n");
    const mine = { IKI_LOG_LEVEL: "warn" };
    const before = { ...mine };
    const cfg = getConfig({ envPath: envFile, env: mine });
    assert.deepEqual(mine, before);
    assert.equal(cfg.http.concurrency, 9);
    assert.equal(cfg.logLevel, "warn");
    const frozen = getConfig({ envPath: envFile, env: Object.freeze({}) });
    assert.equal(frozen.http.concurrency, 9);
  } finally {
    rmDir(dir);
  }
});

test("r18 F5: stats checkpoint non-angka dinormalisasi, bukan concat string", async () => {
  const dir = tmpDir("r18-f5-");
  try {
    const manager = new CheckpointManager(dir);
    await manager.save("jobx", { completedKeys: [], failedKeys: {}, stats: { processed: "abc", succeeded: "z", failed: null } });
    const st = await manager.markKeyDone("jobx", "k1");
    assert.equal(st.stats.processed, 1);
    assert.equal(st.stats.succeeded, 1);
    assert.equal(st.stats.failed, 0);
  } finally {
    rmDir(dir);
  }
});

test("r18 F6: geo provinsi kosong/non-larik beri peringatan, bukan sunyi/crash", async () => {
  for (const geo of [[], { bukan: "larik" }]) {
    const dir = tmpDir("r18-f6-");
    try {
      const warns = [];
      const adapter = {
        fetchPortalWilayah: async () => ({
          provinces: [{ code: "110000", name: "Aceh", name_raw: "Aceh", slug: "aceh", is_overseas: false, bps_code: "11" }],
          regencies: [],
        }),
        fetchProvinceGeoJson: async () => geo,
      };
      const runner = new WilayahScraperRunner({
        adapter,
        checkpoints: new CheckpointManager(path.join(dir, "cp")),
        rawDir: path.join(dir, "raw"),
        logger: { info() {}, warn(m) { warns.push(m); } },
      });
      const res = await runner.run({ includeKabupatenGeo: false });
      assert.equal(res.geoProvincesCount, 0);
      assert.ok(warns.some((w) => /GeoJSON provinsi upstream kosong/.test(w)), JSON.stringify(warns));
    } finally {
      rmDir(dir);
    }
  }
});

test("r18 F8: cleanWhitespace kupas sekuens OSC utuh", () => {
  assert.equal(cleanWhitespace("A\x1b]0;title\x07B"), "AB");
  assert.equal(cleanWhitespace("SMA\x1b[2JN 1"), "SMAN 1");
});

test("r18 F9: split >10k simpan baris halaman pertama + beri warning selisih", async () => {
  const dir = tmpDir("r18-f9-");
  try {
    const warns = [];
    const mk = (npsn) => ({ npsn, nama: `S ${npsn}`, bentuk_pendidikan: "SD", status_sekolah: "NEGERI", provinsi: "Jawa Barat", kabupaten: "Kota X", kecamatan: "Kec. Y" });
    const adapter = {
      searchRegencyFirstPage: async () => ({ total: 15000, rows: [mk("10000001")], queryUsed: "Kota X" }),
      searchSchoolsPage: async ({ statusSekolah }) => ({
        total: statusSekolah ? 10 : 15000,
        rows: statusSekolah ? [mk(statusSekolah === "NEGERI" ? "10000002" : "10000003")] : [mk("10000001")],
      }),
    };
    const runner = new SchoolsScraperRunner({
      adapter,
      checkpoints: new CheckpointManager(path.join(dir, "cp")),
      rawDir: path.join(dir, "raw"),
      logger: { info() {}, warn(m) { warns.push(m); } },
    });
    const res = await runner.crawlRegencyIndex({ code: "010000", name: "Kota X", parent_code: "010000" }, { code: "010000", name: "Prov X" });
    assert.deepEqual(res.schools.map((s) => s.npsn), ["10000001", "10000002", "10000003"]);
    assert.ok(warns.some((w) => /Selisih cakupan/.test(w)), JSON.stringify(warns));
  } finally {
    rmDir(dir);
  }
});

test("r18 F10: parser CSV dukung delimiter titik-koma locale id-ID", () => {
  assert.deepEqual(parseCsvRows("kode_pt;nama_pt\n001;Univ X\n"), [["kode_pt", "nama_pt"], ["001", "Univ X"]]);
  assert.deepEqual(parseCsvRows('kode,nama\n001,"Univ; X"\n'), [["kode", "nama"], ["001", "Univ; X"]]);
  assert.deepEqual(parseCsvRows("a,b;c", { delimiter: ";" }), [["a,b", "c"]]);
});
