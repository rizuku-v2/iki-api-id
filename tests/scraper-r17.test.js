import test from "node:test";
import assert from "node:assert/strict";
import { PddiktiAdapter } from "../src/scrapers/pddikti-adapter.js";
import {
  KemendikdasmenAdapter,
  mapSekolahKitaRow,
  mergeFullDetailIntoSchool,
} from "../src/scrapers/kemendikdasmen-adapter.js";
import { mapSchoolRow } from "../src/scrapers/dapodik-adapter.js";
import { SchoolsScraperRunner } from "../src/scrapers/schools-runner.js";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { HttpClient } from "../src/core/http-client.js";
import { isOverseasProvince } from "../src/utils/normalizer.js";

test("r17 listProvinces tahan elemen null/non-objek upstream", async () => {
  const stub = {
    getText: async () => JSON.stringify([null, 42, "x", { kode: "01", nama: "Jawa Barat" }, { kode: "", nama: "" }]),
  };
  const adapter = new PddiktiAdapter({ httpClient: stub });
  const provs = await adapter.listProvinces();
  assert.equal(provs.length, 1);
  assert.equal(provs[0].code, "01");
});

test("r17 rawGet PDDikti tahan BOM", async () => {
  const stub = {
    getText: async () => "﻿" + JSON.stringify([{ kode_pt: "001", nama_pt: "Univ X" }]),
  };
  const adapter = new PddiktiAdapter({ httpClient: stub });
  const rows = await adapter.searchUniversities("x");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].code, "001");
});

test("r17 rasio whitespace/boolean upstream jadi null, angka valid utuh", () => {
  const base = mapSekolahKitaRow(
    { npsn: "12345678", nama: "SDN 01 Test", sekolah_id: "uuid-1" },
    {}
  );
  const out = mergeFullDetailIntoSchool(base, {
    data: {
      rasio_siswa: [{ jml_rombel: 30, rasio_siswa_rombel: " " }],
      rasio_siswa_guru: [{ rasio_siswa_guru: true }],
      persentase_guru: [{ persentase_guru_sertifikasi: "   ", persentase_guru_ASN: 76.9 }],
      persentase_ruang_kelas_layak: [{ rasio: 100 }],
    },
  });
  assert.equal(out.stats.student_rombel_ratio, null);
  assert.equal(out.stats.student_teacher_ratio, null);
  assert.equal(out.stats.certified_teachers_pct, null);
  assert.equal(out.stats.asn_teachers_pct, 76.9);
  assert.equal(out.stats.study_groups, 30);
  assert.equal(out.stats.feasible_classrooms_pct ?? out.infrastructure.feasible_classrooms_pct, 100);
  assert.equal(out.source.enriched, true);
});

test("r17 isOverseasProvince satu definisi, kedua adapter konsisten", () => {
  assert.equal(isOverseasProvince("990000", "Jakarta"), true);
  assert.equal(isOverseasProvince("350000", "Jakarta"), true);
  assert.equal(isOverseasProvince("317400", "Luar Negeri"), true);
  assert.equal(isOverseasProvince("317400", "Jakarta"), false);
  const sk = mapSekolahKitaRow(
    { npsn: "12345678", nama: "SILN Test", lintang: 52.5, bujur: 13.4 },
    { provinceCode: "990000", provinceName: "Luar Negeri" }
  );
  const dap = mapSchoolRow(
    { npsn: "12345678", nama: "SILN Test", lintang: 52.5, bujur: 13.4 },
    { provinceCode: "990000", provinceName: "Luar Negeri" }
  );
  assert.deepEqual(sk.coordinates, { lat: 52.5, lng: 13.4 });
  assert.deepEqual(dap.coordinates, { lat: 52.5, lng: 13.4 });
  const skDalam = mapSekolahKitaRow(
    { npsn: "12345678", nama: "SDN Test", lintang: 52.5, bujur: 13.4 },
    { provinceCode: "317400", provinceName: "DKI Jakarta" }
  );
  assert.equal(skDalam.coordinates, null);
});

test("r17 checkpoint tolak nama job kosong dengan pesan menyebut nilai", async () => {
  const manager = new CheckpointManager("/tmp/iki-r17-tak-dipakai");
  assert.throws(() => manager.getFilePath("   "), /tidak valid: "   "/);
  await assert.rejects(manager.load(""), /tidak valid/);
});

test("r17 readBodyBounded melepas reader lock", async () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ halo: "dunia" }));
  let released = 0;
  const body = {
    getReader: () => ({
      read: async () => ({ done: true, value: undefined }),
      cancel: async () => {},
      releaseLock: () => { released += 1; },
    }),
  };
  void bytes;
  const fixed = {
    getReader: () => {
      let n = 0;
      return {
        read: async () => (n++ === 0 ? { done: false, value: bytes } : { done: true, value: undefined }),
        cancel: async () => {},
        releaseLock: () => { released += 1; },
      };
    },
  };
  const client = new HttpClient({
    fetchImpl: async () => ({ ok: true, status: 200, headers: new Headers(), body: fixed }),
    minDelayMs: 0,
  });
  assert.deepEqual(await client.getJson("https://example.local/j"), { halo: "dunia" });
  assert.equal(released, 1);
});

test("r17 ETA enrich memakai satuan dtk, bukan d", async () => {
  const lines = [];
  const runner = new SchoolsScraperRunner({
    adapter: { fetchSchoolFullDetail: async () => ({ data: {} }) },
    checkpoints: {},
    rawDir: "/tmp/iki-r17-tak-dipakai",
    concurrency: 1,
    logger: { info: (m) => lines.push(String(m)), debug: () => {}, warn: () => {} },
  });
  const base = mapSekolahKitaRow(
    { npsn: "12345678", nama: "SDN 01 Test", sekolah_id: "uuid-1" },
    {}
  );
  const res = await runner.enrichSchoolsList([base], { label: "uji" });
  assert.equal(res.enrichedNow, 1);
  const etaLine = lines.find((l) => l.includes("ETA"));
  assert.ok(etaLine, "baris ETA tercatat");
  assert.match(etaLine, /ETA \S*dtk/);
});

test("r17 KemendikdasmenAdapter tetap jalan tanpa definisi lokal isOverseasProvince", async () => {
  const adapter = new KemendikdasmenAdapter({
    httpClient: { getJson: async () => ({ districts: [] }) },
  });
  const res = await adapter.fetchPortalWilayah();
  assert.deepEqual(res.provinces, []);
});
