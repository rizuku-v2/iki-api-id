import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { expandDistrictTokens, levenshtein, squishName, stripDistrictPrefix, suffixMatch } from "../src/utils/normalizer.js";
import {
  VillagesScraperRunner,
  matchDistrictName,
  parseCahyadsnSql,
} from "../src/scrapers/villages-runner.js";
import { buildVillagesStaticApi } from "../src/builders/villages-builder.js";
import { writeJsonAtomic } from "../src/core/fs-utils.js";

test("stripDistrictPrefix mengupas Kec/Distrik/Kapanewon/Kemantren", () => {
  assert.equal(stripDistrictPrefix("Kec. Beji"), "Beji");
  assert.equal(stripDistrictPrefix("Kecamatan Beji"), "Beji");
  assert.equal(stripDistrictPrefix("Distrik Abepura"), "Abepura");
  assert.equal(stripDistrictPrefix("Kapanewon Mlati"), "Mlati");
  assert.equal(stripDistrictPrefix("Kemantren Gondokusuman"), "Gondokusuman");
  assert.equal(stripDistrictPrefix("Kota Kisaran Barat"), "Kisaran Barat");
  assert.equal(stripDistrictPrefix("Kec. Kota Sigli"), "Sigli");
  assert.equal(stripDistrictPrefix("Kota"), "Kota");
  assert.equal(stripDistrictPrefix("Beji"), "Beji");
  assert.equal(squishName("Kec. Bua Ponrang (Bupon)"), "buaponrang");
  assert.equal(squishName("Kec. Ilir Barat II"), "ilirbaratdua");
  assert.equal(squishName("Ilir Barat Dua"), "ilirbaratdua");
  assert.equal(squishName("IV Nagari Bayang Utara"), "ivnagaribayangutara");
  assert.equal(squishName("Kec. Sei Lala"), "sungailala");
  assert.equal(squishName("Kec. Gn. Bintang Awai"), "gunungbintangawai");
  assert.equal(squishName("Kec. Kep. Sangkarrang"), "kepulauansangkarrang");
  assert.equal(squishName("Kec. Wae Ri'i"), "waerii");
  assert.equal(squishName("Kec. S. Tualang Raso"), "sungaitualangraso");
  assert.equal(squishName("Sei Tualang Raso"), "sungaitualangraso");
  assert.equal(expandDistrictTokens("Kota"), "kota");
  assert.equal(suffixMatch("Padangsidimpuan Batunadua", "Batu Nadua"), true);
  assert.equal(suffixMatch("IV Nagari Bayang Utara", "Bayang Utara"), true);
  assert.equal(suffixMatch("Beji", "Beji Timur"), false);
  assert.equal(suffixMatch("Abc", "Xyz Abc"), false);
  assert.equal(squishName("Kec. Pancoran Mas"), "pancoranmas");
});

test("levenshtein berjarak benar dan berhenti dini", () => {
  assert.equal(levenshtein("beji", "beji"), 0);
  assert.equal(levenshtein("cibinong", "cibinnong", 2), 1);
  assert.equal(levenshtein("beji", "depok", 2) > 2, true);
  assert.equal(levenshtein("a", "abcdefgh", 2) > 2, true);
});

test("matchDistrictName dua sisi tanpa prefiks", () => {
  assert.equal(matchDistrictName("Kec. Pancoran Mas", "PANCORAN MAS"), true);
  assert.equal(matchDistrictName("Distrik Abepura", "Abepura"), true);
  assert.equal(matchDistrictName("Kec. Beji", "PANCORAN MAS"), false);
});

test("parseCahyadsnSql memetakan level kode bertitik + apostrof", () => {
  const sql = [
    "CREATE TABLE IF NOT EXISTS wilayah (kode varchar(13), nama varchar(100));",
    "INSERT INTO wilayah (kode, nama) VALUES",
    "('32','Jawa Barat'),",
    "('32.76','Kota Depok'),",
    "('32.76.01','Beji'),",
    "('32.76.01.1007','Beji'),",
    "('11.01.02.2018','Pasi Kuala Ba''u'),",
    "('9.9.9.9','Digit Kurang'),",
    "('99.99.99.99.99','Terlalu Dalam');",
  ].join("\n");
  const p = parseCahyadsnSql(sql);
  assert.equal(p.provinces.length, 1);
  assert.equal(p.regencies.length, 1);
  assert.equal(p.regencies[0].code, "3276");
  assert.equal(p.districts.length, 1);
  assert.equal(p.districts[0].code, "327601");
  assert.equal(p.districts[0].regency_code, "3276");
  assert.equal(p.villages.length, 2);
  assert.equal(p.villages[1].name, "Pasi Kuala Ba'u");
  assert.equal(p.skipped, 2);
});

test("Runner sumber cahyadsn menulis villages-national.json (mock http)", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-vsql-"));
  try {
    const sql = "INSERT INTO wilayah (kode, nama) VALUES " +
      Array.from({ length: 80001 }, (_, i) => `('32.76.01.${1000 + (i % 9000)}','Desa ${i}')`).join(",") + ";";
    const httpClient = { getText: async () => sql };
    const { CheckpointManager } = await import("../src/core/checkpoint.js");
    const runner = new VillagesScraperRunner({
      httpClient,
      checkpoints: new CheckpointManager(path.join(tmp, "cp")),
      rawDir: path.join(tmp, "raw"),
      source: "cahyadsn",
    });
    const res = await runner.run();
    assert.equal(res.villagesCount, 80001);
    assert.ok(res.source.includes("cahyadsn"));
    const raw = JSON.parse(await readFile(path.join(tmp, "raw", "wilayah-villages", "villages-national.json"), "utf8"));
    assert.equal(raw.villages[0].district_code, "327601");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Runner menolak seed cahyadsn rusak (<80rb desa)", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-vbad-"));
  try {
    const httpClient = { getText: async () => "('32','Jawa Barat')," };
    const { CheckpointManager } = await import("../src/core/checkpoint.js");
    const runner = new VillagesScraperRunner({
      httpClient,
      checkpoints: new CheckpointManager(path.join(tmp, "cp")),
      rawDir: path.join(tmp, "raw"),
      source: "cahyadsn",
    });
    await assert.rejects(() => runner.run(), /tampak rusak/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Builder: exact se-kabupaten + fuzzy unik + tolak fuzzy seri", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-vfuz-"));
  try {
    const rawDir = path.join(tmp, "raw");
    const distDir = path.join(tmp, "dist");
    await writeJsonAtomic(path.join(rawDir, "wilayah-villages", "villages-national.json"), {
      source: "cahyadsn/wilayah db/wilayah.sql (MIT, Kepmendagri 300.2.2-2430/2025)",
      totals: { provinces: 1, regencies: 1, districts: 4, villages: 4 },
      districts: [
        { code: "327601", regency_code: "3276", name: "Beji" },
        { code: "327602", regency_code: "3276", name: "Cibinong" },
        { code: "327603", regency_code: "3276", name: "Semplak" },
        { code: "327604", regency_code: "3276", name: "Semplok" },
        { code: "327605", regency_code: "3276", name: "Depok Batunadua" },
      ],
      villages: [
        { code: "3276010001", district_code: "327601", name: "Beji" },
        { code: "3276020001", district_code: "327602", name: "Cibinong" },
        { code: "3276030001", district_code: "327603", name: "Semplak" },
        { code: "3276040001", district_code: "327604", name: "Semplok" },
        { code: "3276050001", district_code: "327605", name: "Batunadua" },
      ],
    });
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "districts", "026600.json"), [
      { code: "026600-kec-beji", regency_code: "026600", province_code: "020000", name: "Kec. Beji", school_count: 1 },
      // Typo 1 huruf dari "Cibinong" -> fuzzy unik.
      { code: "026600-kec-cibinnong", regency_code: "026600", province_code: "020000", name: "Kec. Cibinnong", school_count: 1 },
      // Jarak 2 ke Semplak DAN Semplok -> seri, harus ditolak.
      { code: "026600-kec-semplx", regency_code: "026600", province_code: "020000", name: "Kec. Semplx", school_count: 1 },
      // Sufiks: "Depok Batunadua" vs "Batunadua".
      { code: "026600-kec-batunadua", regency_code: "026600", province_code: "020000", name: "Kec. Batunadua", school_count: 1 },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "regencies-all.json"), [
      { dapodik_code: "026600", kemendagri_code: "3276", province_dapodik_code: "020000", name: "Kota Depok" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "provinces.json"), [
      { dapodik_code: "020000", kemendagri_code: "32", name: "Jawa Barat" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "crosswalk.json"), {
      regencies_dapodik_to_kemendagri: { "026600": "3276" },
      provinces_dapodik_to_kemendagri: { "020000": "32" },
    });

    const { meta } = await buildVillagesStaticApi({ rawDir, distDir });
    assert.equal(meta.totals.matched_districts, 3);
    assert.equal(meta.totals.fuzzy_matches, 2);
    assert.ok(meta.source.includes("cahyadsn"));
    const shard = JSON.parse(await readFile(path.join(distDir, "v1", "wilayah", "villages", "regency", "3276.json"), "utf8"));
    const byCode = Object.fromEntries(shard.districts.map((d) => [d.dapodik_district_code, d]));
    assert.equal(byCode["026600-kec-beji"].kemendagri_code, "327601");
    assert.equal(byCode["026600-kec-beji"].name_short, "Beji");
    assert.equal(byCode["026600-kec-cibinnong"].kemendagri_code, "327602");
    assert.equal(byCode["026600-kec-batunadua"].kemendagri_code, "327605");
    assert.equal(byCode["026600-kec-semplx"].kemendagri_code, null);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Builder: override manual menang atas nama + kode tak dikenal dilewati", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-vovr-"));
  try {
    const rawDir = path.join(tmp, "raw");
    const distDir = path.join(tmp, "dist");
    const seedDir = path.join(tmp, "seed");
    await writeJsonAtomic(path.join(seedDir, "district-overrides.json"), {
      version: 1,
      overrides: {
        "026600-kec-pelabai": "327699",
        "026600-kec-hantu": "999999",
      },
    });
    await writeJsonAtomic(path.join(rawDir, "wilayah-villages", "villages-national.json"), {
      source: "test",
      totals: { provinces: 1, regencies: 1, districts: 1, villages: 1 },
      districts: [{ code: "327699", regency_code: "3276", name: "Tubei" }],
      villages: [{ code: "3276990001", district_code: "327699", name: "Tubei" }],
    });
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "districts", "026600.json"), [
      { code: "026600-kec-pelabai", regency_code: "026600", province_code: "020000", name: "Kec. Pelabai", school_count: 1 },
      { code: "026600-kec-hantu", regency_code: "026600", province_code: "020000", name: "Kec. Hantu", school_count: 1 },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "regencies-all.json"), [
      { dapodik_code: "026600", kemendagri_code: "3276", province_dapodik_code: "020000", name: "Kota Depok" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "provinces.json"), [
      { dapodik_code: "020000", kemendagri_code: "32", name: "Jawa Barat" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "crosswalk.json"), {
      regencies_dapodik_to_kemendagri: { "026600": "3276" },
      provinces_dapodik_to_kemendagri: { "020000": "32" },
    });

    const { meta } = await buildVillagesStaticApi({ rawDir, distDir, seedDir });
    assert.equal(meta.totals.override_matches, 1);
    assert.deepEqual(meta.totals.overrides_applied, ["026600-kec-pelabai->327699"]);
    assert.deepEqual(meta.totals.overrides_skipped, ["026600-kec-hantu->999999"]);
    const shard = JSON.parse(await readFile(path.join(distDir, "v1", "wilayah", "villages", "regency", "3276.json"), "utf8"));
    const byCode = Object.fromEntries(shard.districts.map((d) => [d.dapodik_district_code, d]));
    assert.equal(byCode["026600-kec-pelabai"].kemendagri_code, "327699");
    assert.equal(byCode["026600-kec-pelabai"].village_count, 1);
    assert.equal(byCode["026600-kec-hantu"].kemendagri_code, null);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Builder: tie-break nama mentah cegah inversi Manna/Kota Manna", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-vtie-"));
  try {
    const rawDir = path.join(tmp, "raw");
    const distDir = path.join(tmp, "dist");
    await writeJsonAtomic(path.join(rawDir, "wilayah-villages", "villages-national.json"), {
      source: "test",
      totals: { provinces: 1, regencies: 1, districts: 2, villages: 2 },
      districts: [
        { code: "170104", regency_code: "1701", name: "Manna" },
        { code: "170105", regency_code: "1701", name: "Kota Manna" },
      ],
      villages: [
        { code: "1701040001", district_code: "170104", name: "A" },
        { code: "1701050001", district_code: "170105", name: "B" },
      ],
    });
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "districts", "260300.json"), [
      { code: "260300-kec-manna", regency_code: "260300", province_code: "260000", name: "Kec. Manna", school_count: 1 },
      { code: "260300-kec-kota-manna", regency_code: "260300", province_code: "260000", name: "Kec. Kota Manna", school_count: 1 },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "regencies-all.json"), [
      { dapodik_code: "260300", kemendagri_code: "1701", province_dapodik_code: "260000", name: "Bengkulu Selatan" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "provinces.json"), [
      { dapodik_code: "260000", kemendagri_code: "17", name: "Bengkulu" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "crosswalk.json"), {
      regencies_dapodik_to_kemendagri: { "260300": "1701" },
      provinces_dapodik_to_kemendagri: { "260000": "17" },
    });

    const { meta } = await buildVillagesStaticApi({ rawDir, distDir, seedDir: path.join(tmp, "empty-seed") });
    assert.equal(meta.totals.ambiguous_districts, 0);
    const shard = JSON.parse(await readFile(path.join(distDir, "v1", "wilayah", "villages", "regency", "1701.json"), "utf8"));
    const byCode = Object.fromEntries(shard.districts.map((d) => [d.dapodik_district_code, d]));
    assert.equal(byCode["260300-kec-manna"].kemendagri_code, "170104");
    assert.equal(byCode["260300-kec-kota-manna"].kemendagri_code, "170105");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Builder: sufiks kota + shard langsung Kemendagri untuk kab tanpa Dapodik", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-vsuf-"));
  try {
    const rawDir = path.join(tmp, "raw");
    const distDir = path.join(tmp, "dist");
    await writeJsonAtomic(path.join(rawDir, "wilayah-villages", "villages-national.json"), {
      source: "cahyadsn test",
      totals: { provinces: 2, regencies: 2, districts: 2, villages: 2 },
      provinces: [
        { code: "32", name: "Jawa Barat" },
        { code: "11", name: "Aceh" },
      ],
      regencies: [
        { code: "3276", province_code: "32", name: "Kota Depok" },
        { code: "1171", province_code: "11", name: "Kota Tanpa Dapodik" },
      ],
      districts: [
        { code: "327601", regency_code: "3276", name: "Kota Beji" },
        { code: "117101", regency_code: "1171", name: "Kec. Hantu" },
      ],
      villages: [
        { code: "3276010001", district_code: "327601", name: "Beji" },
        { code: "1171010001", district_code: "117101", name: "Hantu" },
      ],
    });
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "districts", "026600.json"), [
      { code: "026600-kec-beji", regency_code: "026600", province_code: "020000", name: "Kec. Beji", school_count: 1 },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "regencies-all.json"), [
      { dapodik_code: "026600", kemendagri_code: "3276", province_dapodik_code: "020000", name: "Kota Depok" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "national", "provinces.json"), [
      { dapodik_code: "020000", kemendagri_code: "32", name: "Jawa Barat" },
    ]);
    await writeJsonAtomic(path.join(distDir, "v1", "wilayah", "crosswalk.json"), {
      regencies_dapodik_to_kemendagri: { "026600": "3276" },
      provinces_dapodik_to_kemendagri: { "020000": "32" },
    });

    const { meta } = await buildVillagesStaticApi({ rawDir, distDir });
    assert.equal(meta.totals.villages, 2);
    assert.equal(meta.totals.regencies, 2);
    // "Kota Beji" kupas prefiks Kota -> exact "beji".
    const depok = JSON.parse(await readFile(path.join(distDir, "v1", "wilayah", "villages", "regency", "3276.json"), "utf8"));
    assert.equal(depok.districts[0].kemendagri_code, "327601");
    // Kab tanpa Dapodik terbit langsung dengan nama dari seed.
    const ghost = JSON.parse(await readFile(path.join(distDir, "v1", "wilayah", "villages", "regency", "1171.json"), "utf8"));
    assert.equal(ghost.regency_dapodik_code, null);
    assert.equal(ghost.regency_name, "Kota Tanpa Dapodik");
    assert.equal(ghost.districts[0].dapodik_district_code, null);
    assert.equal(ghost.total_villages, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
