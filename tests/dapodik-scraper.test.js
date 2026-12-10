import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { HttpClient } from "../src/core/http-client.js";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { readJsonSafe } from "../src/core/fs-utils.js";
import {
  buildRegencyQueryCandidates,
  KemendikdasmenAdapter,
  mergeFullDetailIntoSchool,
  mapSekolahKitaRow,
} from "../src/scrapers/kemendikdasmen-adapter.js";
import { SchoolsScraperRunner } from "../src/scrapers/schools-runner.js";

function createMock2026Fetch({ failRegencyOnce = null } = {}) {
  let failedOnce = false;
  return async (urlStr, init = {}) => {
    const url = new URL(urlStr);

    if (url.pathname.endsWith("/v2/districts")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          districts: [
            { kodeWilayah: "360", parentKodeWilayah: "", namaWilayah: "Indonesia", levelWilayah: 0 },
            { kodeWilayah: "020000", parentKodeWilayah: "360", namaWilayah: "Jawa Barat", levelWilayah: 1, kodeWilayahBps: "32" },
            { kodeWilayah: "020500", parentKodeWilayah: "020000", namaWilayah: "Kabupaten Bogor", levelWilayah: 2, kodeWilayahBps: "3201" },
            { kodeWilayah: "026600", parentKodeWilayah: "020000", namaWilayah: "Kota Depok", levelWilayah: 2, kodeWilayahBps: "3276" },
          ],
        }),
      };
    }

    if (url.pathname.endsWith("/referensi/bentuk-pendidikan")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          status_code: 200,
          message: "success",
          data: [{ bentuk_pendidikan_id: 5, nama: "SD" }, { bentuk_pendidikan_id: 13, nama: "SMA" }],
        }),
      };
    }

    if (url.pathname.endsWith("/sekolah/cari-sekolah")) {
      const body = JSON.parse(init.body || "{}");
      const kab = body.kabupaten_kota || "";

      if (failRegencyOnce && kab === failRegencyOnce && !failedOnce) {
        failedOnce = true;
        return { ok: false, status: 503, headers: new Headers(), body: { cancel: async () => {} } };
      }

      if (kab === "" && body.keyword === "") {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({
            status_code: 200,
            message: "success",
            total: 560629,
            data: [
              {
                npsn: "20223819",
                nama: "SMA NEGERI 1 DEPOK",
                bentuk_pendidikan: "SMA",
                status_sekolah: "NEGERI",
                akreditasi: "A",
                provinsi: "Prov. Jawa Barat",
                kabupaten: "Kota Depok",
                kecamatan: "Kec. Pancoran Mas",
                sekolah_id: "UUID-DEPOK-1",
              },
            ],
          }),
        };
      }

      if (kab === "Kab. Bogor") {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({
            status_code: 200,
            message: "success",
            total: 1,
            data: [
              {
                npsn: "20231336",
                nama: "SMAN 1 CIBINONG",
                bentuk_pendidikan: "SMA",
                status_sekolah: "NEGERI",
                akreditasi: "A",
                alamat_jalan: "JL. MAYOR OKING JAYAATMAJA NO. 73",
                provinsi: "Prov. Jawa Barat",
                kabupaten: "Kab. Bogor",
                kecamatan: "Kec. Cibinong",
                sekolah_id: "UUID-BOGOR-1",
              },
            ],
          }),
        };
      }

      if (kab === "Kota Depok") {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({
            status_code: 200,
            message: "success",
            total: 2,
            data: [
              {
                npsn: "20223819",
                nama: "SMA NEGERI 1 DEPOK",
                bentuk_pendidikan: "SMA",
                status_sekolah: "NEGERI",
                akreditasi: "A",
                alamat_jalan: "JL. NUSANTARA RAYA NO. 317",
                provinsi: "Prov. Jawa Barat",
                kabupaten: "Kota Depok",
                kecamatan: "Kec. Pancoran Mas",
                sekolah_id: "UUID-DEPOK-1",
              },
              {
                npsn: "20229166",
                nama: "SMAN 2 DEPOK",
                bentuk_pendidikan: "SMA",
                status_sekolah: "NEGERI",
                akreditasi: "A",
                alamat_jalan: "JL. GEMA INSANI",
                provinsi: "Prov. Jawa Barat",
                kabupaten: "Kota Depok",
                kecamatan: "Kec. Sukmajaya",
                sekolah_id: "UUID-DEPOK-2",
              },
            ],
          }),
        };
      }

      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ status_code: 200, message: "success", total: 0, data: [] }),
      };
    }

    if (url.pathname.includes("/sekolah/full-detail/")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          status_code: 200,
          message: "success",
          data: {
            sekolah: [
              {
                semester_id: "20261",
                semester_keterangan: "2026/2027 Gasal",
                kode_pos: "16432",
                lintang: -6.394123,
                bujur: 106.822456,
                nomor_telepon: "0217520137",
                email: "INFO@SMAN1DEPOK.SCH.ID",
                website: "https://sman1depok.sch.id",
                waktu_penyelenggaraan: "Sehari Penuh/5 hari",
                sumber_listrik: "PLN",
                daya_listrik: 33000,
                akses_internet: "Telkom Astinet",
                luas_tanah_milik: 12000,
                akreditasi: "A",
              },
            ],
            ptk: [{ ptk_guru_l: 25, ptk_guru_p: 40 }],
            kurikulum: [{ semester_id: "20261", kurikulum: "Kurikulum SMA Merdeka" }],
            rasio_siswa: [{ jml_pd: 1180, jml_pd_l: 560, jml_pd_p: 620, jml_rombel: 33, rasio_siswa_rombel: 35.8 }],
            rasio_siswa_guru: [{ rasio_siswa_guru: 18.2 }],
            rasio_rombel_ruang_kelas: [{ rasio_rombel_ruang_kelas: 1 }],
            persentase_guru: [{ persentase_guru_sertifikasi: 88.5, persentase_guru_ASN: 76.9 }],
            persentase_ruang_kelas_layak: [{ rasio: 100 }],
            foto_sekolah: [{ path_file: "https://file.data.kemendikdasmen.go.id/sekolahkita/20/2022/20223819-1.jpg" }],
          },
        }),
      };
    }

    return { ok: false, status: 404, headers: new Headers(), body: { cancel: async () => {} } };
  };
}

test("buildRegencyQueryCandidates mengonversi format Portal Data ke Sekolah Kita", () => {
  assert.deepEqual(buildRegencyQueryCandidates("Kabupaten Bogor"), ["Kab. Bogor", "Kabupaten Bogor"]);
  assert.deepEqual(buildRegencyQueryCandidates("Kota Adm. Jakarta Selatan"), [
    "Kota Jakarta Selatan",
    "Kota Adm. Jakarta Selatan",
  ]);
});

test("KemendikdasmenAdapter probe mengembalikan total nasional akurat & sampel full-detail", async () => {
  const http = new HttpClient({ minDelayMs: 0, maxRetries: 0, fetchImpl: createMock2026Fetch() });
  const adapter = new KemendikdasmenAdapter({ httpClient: http });

  const res = await adapter.probe();
  assert.equal(res.ok, true);
  assert.equal(res.totalSchoolsAvailable, 560629);
  assert.equal(res.depokFilterCount, 2);
  assert.equal(res.sampleSchool.source.enriched, true);
  assert.equal(res.sampleSchool.stats.students, 1180);
});

test("mergeFullDetailIntoSchool memperkaya koordinat, siswa, guru, kontak, & kurikulum", () => {
  const base = mapSekolahKitaRow({
    npsn: "20223819",
    nama: "SMA NEGERI 1 DEPOK",
    bentuk_pendidikan: "SMA",
    status_sekolah: "NEGERI",
    provinsi: "Prov. Jawa Barat",
    kabupaten: "Kota Depok",
    kecamatan: "Kec. Pancoran Mas",
    sekolah_id: "UUID-DEPOK-1",
  });
  const enriched = mergeFullDetailIntoSchool(base, {
    data: {
      sekolah: [{ lintang: -6.394123, bujur: 106.822456, nomor_telepon: "0217520137", email: "TEST@SCH.ID" }],
      ptk: [{ ptk_guru_l: 20, ptk_guru_p: 30 }],
      rasio_siswa: [{ jml_pd: 1000, jml_pd_l: 480, jml_pd_p: 520, jml_rombel: 30 }],
      kurikulum: [{ kurikulum: "Kurikulum SMA Merdeka" }],
    },
  });

  assert.deepEqual(enriched.coordinates, { lat: -6.394123, lng: 106.822456 });
  assert.equal(enriched.stats.students, 1000);
  assert.equal(enriched.stats.teachers, 50);
  assert.equal(enriched.contact.email, "test@sch.id");
  assert.equal(enriched.curriculum, "Kurikulum SMA Merdeka");
  assert.equal(enriched.source.enriched, true);
});

test("SchoolsScraperRunner mendukung limit-enrich, auto-save parsial, dan resume enrich", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-v041-"));
  try {
    const http = new HttpClient({
      minDelayMs: 0,
      maxRetries: 0,
      fetchImpl: createMock2026Fetch(),
    });
    const adapter = new KemendikdasmenAdapter({ httpClient: http, pageSize: 100 });
    const checkpoints = new CheckpointManager(path.join(tmpDir, "checkpoints"));
    const runner = new SchoolsScraperRunner({
      adapter,
      checkpoints,
      rawDir: path.join(tmpDir, "raw"),
      concurrency: 2,
    });

    // Tarik Depok + enrich 1 sekolah saja dulu
    const run1 = await runner.run({ province: "020000", regency: "026600", enrich: true, limitEnrich: 1 });
    assert.equal(run1.schoolsScrapedNow, 2);
    assert.equal(run1.schoolsEnrichedNow, 1);

    const depokAfter1 = await readJsonSafe(path.join(tmpDir, "raw", "schools", "regencies", "026600.json"));
    assert.equal(depokAfter1.total, 2);
    assert.equal(depokAfter1.enriched_count, 1);
    assert.equal(depokAfter1.enriched, false);

    // Resume enrich sisanya lewat enrichExistingRawFiles
    const enrich2 = await runner.enrichExistingRawFiles({ regency: "026600" });
    assert.equal(enrich2.schoolsEnriched, 1);

    const depokAfter2 = await readJsonSafe(path.join(tmpDir, "raw", "schools", "regencies", "026600.json"));
    assert.equal(depokAfter2.enriched_count, 2);
    assert.equal(depokAfter2.enriched, true);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
