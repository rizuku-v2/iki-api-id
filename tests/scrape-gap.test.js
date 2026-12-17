import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import {
  buildRegencyQueryCandidates,
  deriveRegencyKeyword,
  KemendikdasmenAdapter,
  mapSekolahKitaRow,
  titleCaseRegencyQuery,
} from "../src/scrapers/kemendikdasmen-adapter.js";
import { SchoolsScraperRunner } from "../src/scrapers/schools-runner.js";

function fakeHttp(handler) {
  return {
    request: async (_url, opts) => handler(JSON.parse(opts.body)),
    getJson: async () => ({}),
  };
}

function schoolRow(overrides = {}) {
  return {
    npsn: "12345678",
    nama: "SDN UJI 01",
    bentuk_pendidikan: "SD",
    status_sekolah: "NEGERI",
    provinsi: "Prov. Uji",
    kabupaten: "Kab. Uji",
    kecamatan: "Kec. Uji",
    sekolah_id: "UUID-UJI-1",
    ...overrides,
  };
}

test("buildRegencyQueryCandidates menambahkan varian Title Case generik (tanpa mengubah kandidat lama)", () => {
  assert.deepEqual(buildRegencyQueryCandidates("Kabupaten Bogor"), ["Kab. Bogor", "Kabupaten Bogor"]);
  assert.deepEqual(buildRegencyQueryCandidates("Kota Adm. Jakarta Selatan"), [
    "Kota Jakarta Selatan",
    "Kota Adm. Jakarta Selatan",
  ]);
  const pangkep = buildRegencyQueryCandidates("Kabupaten Pangkajene dan Kepulauan");
  assert.ok(pangkep.includes("Kab. Pangkajene Dan Kepulauan"));
  assert.equal(titleCaseRegencyQuery("Kab. Pangkajene dan Kepulauan"), "Kab. Pangkajene Dan Kepulauan");
  assert.equal(deriveRegencyKeyword("Kabupaten Halmahera Utara"), "Halmahera Utara");
  assert.equal(deriveRegencyKeyword("Kota Adm. Jakarta Pusat"), "Jakarta Pusat");
});

test("searchRegencyFirstPage memenangkan kandidat bertotal terbesar, bukan hit pertama", async () => {
  const http = fakeHttp((body) => {
    if (body.keyword) return { total: 0, data: [] };
    if (body.kabupaten_kota === "Kota Jakarta Pusat") {
      return {
        total: 1,
        data: [
          {
            npsn: "036002  ",
            nama: "Akademi Komunitas Bisnis Internasional",
            kabupaten: "Kota Jakarta Pusat",
            bentuk_pendidikan: "Akademi Komunitas",
          },
        ],
      };
    }
    if (body.kabupaten_kota === "Kota Adm. Jakarta Pusat") {
      return { total: 1159, data: [schoolRow({ kabupaten: "Kota Adm. Jakarta Pusat" })] };
    }
    return { total: 0, data: [] };
  });
  const adapter = new KemendikdasmenAdapter({ httpClient: http });

  const res = await adapter.searchRegencyFirstPage("Kota Adm. Jakarta Pusat");
  assert.equal(res.total, 1159);
  assert.equal(res.queryUsed, "Kota Adm. Jakarta Pusat");
});

test("searchRegencyFirstPage fallback keyword menemukan ejaan kapitalisasi persis upstream", async () => {
  const http = fakeHttp((body) => {
    if (body.keyword === "Halmahera Utara" && !body.kabupaten_kota) {
      return {
        total: 64,
        data: [schoolRow({ npsn: "70050382", kabupaten: "Kab. halmahera Utara" })],
      };
    }
    if (body.kabupaten_kota === "Kab. halmahera Utara") {
      return { total: 830, data: [schoolRow({ npsn: "70050382", kabupaten: "Kab. halmahera Utara" })] };
    }
    return { total: 0, data: [] };
  });
  const adapter = new KemendikdasmenAdapter({ httpClient: http });

  const res = await adapter.searchRegencyFirstPage("Kabupaten Halmahera Utara");
  assert.equal(res.total, 830);
  assert.equal(res.queryUsed, "Kab. halmahera Utara");
});

test("mapSekolahKitaRow membuang baris NPSN invalid tapi memetakan baris valid", () => {
  assert.equal(
    mapSekolahKitaRow({ npsn: "036002  ", nama: "Akademi Komunitas Bisnis Internasional" }),
    null
  );
  const mapped = mapSekolahKitaRow(schoolRow());
  assert.equal(mapped.npsn, "12345678");
});

test("crawlRegencyIndex menghitung duplikat NPSN terpisah dari baris terbuang", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-gap-"));
  try {
    const rows = [
      schoolRow({ npsn: "11111111", nama: "SDN A" }),
      schoolRow({ npsn: "22222222", nama: "SDN B" }),
      schoolRow({ npsn: "11111111", nama: "SDN A GANDA" }),
      { npsn: "036002  ", nama: "AKADEMI LIAR" },
    ];
    const stubAdapter = {
      searchRegencyFirstPage: async () => ({ total: rows.length, rows, queryUsed: "Kab. Uji" }),
      searchSchoolsPage: async () => ({ total: rows.length, rows: [] }),
    };
    const runner = new SchoolsScraperRunner({ adapter: stubAdapter, checkpoints: {}, rawDir: tmpDir });
    const res = await runner.crawlRegencyIndex(
      { code: "999900", name: "Kab. Uji", parent_code: "990000", bps_code: "9999" },
      { code: "990000", name: "Prov. Uji" }
    );
    assert.equal(res.reportedTotal, 4);
    assert.equal(res.schools.length, 2);
    assert.equal(res.duplicateRows, 1);
    assert.equal(res.droppedRows, 1);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
