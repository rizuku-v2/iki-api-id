import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeSchoolName,
  normalizeNpsn,
  normalizeWilayahCode,
  normalizeWilayahName,
  normalizeStatus,
  normalizeAccreditation,
  normalizeCoordinate,
  normalizeAddress,
  escapeCsvCell,
  slugify,
} from "../src/utils/normalizer.js";

test("normalizeSchoolName menjaga singkatan pendidikan & hindari salah kapital kata tempat", () => {
  assert.equal(normalizeSchoolName("SDN 01 HARJAMUKTI"), "SDN 01 Harjamukti");
  assert.equal(normalizeSchoolName("SMKN 2 KOTA DEPOK"), "SMKN 2 Kota Depok");
  assert.equal(normalizeSchoolName("MTSN 1 JAKARTA SELATAN"), "MTsN 1 Jakarta Selatan");
  assert.equal(normalizeSchoolName("SLB-B YPAC DKI JAKARTA"), "SLB-B YPAC DKI Jakarta");
  assert.equal(normalizeSchoolName("SMPIT AL-AZHAR IV CIMANGGIS"), "SMPIT Al-Azhar IV Cimanggis");
  assert.equal(normalizeSchoolName("MAS AL-FALAH DEPOK"), "MAS Al-Falah Depok");
  assert.equal(normalizeSchoolName("SDN PANCORAN MAS 1"), "SDN Pancoran Mas 1");
  assert.equal(normalizeSchoolName("  sd   negeri   12   di   bandung  "), "SD Negeri 12 di Bandung");
});

test("normalizeNpsn mendukung formal 8 digit & non-formal alfanumerik (PKBM/LKP)", () => {
  assert.equal(normalizeNpsn("20228801"), "20228801");
  assert.equal(normalizeNpsn(" 2022-8801 "), "20228801");
  assert.equal(normalizeNpsn("p9984383"), "P9984383");
  assert.equal(normalizeNpsn("K5667890"), "K5667890");
  assert.equal(normalizeNpsn("12345"), null);
  assert.equal(normalizeNpsn("ABCDEFGH"), null);
});

test("normalizeWilayahCode & normalizeWilayahName (termasuk fix Kec. Pancoran Mas)", () => {
  assert.equal(normalizeWilayahCode("026601  "), "026601");
  assert.equal(normalizeWilayahCode("02"), "020000");
  assert.equal(normalizeWilayahName("PROV. D.K.I. JAKARTA"), "Prov. DKI Jakarta");
  assert.equal(normalizeWilayahName("PROV. D.I. YOGYAKARTA"), "Prov. DI Yogyakarta");
  assert.equal(normalizeWilayahName("KEC. PANCORAN MAS"), "Kec. Pancoran Mas");
  assert.equal(normalizeWilayahName("KEC. CIMANGGIS"), "Kec. Cimanggis");
  assert.equal(normalizeWilayahName("KABUPATEN ADM. KEP. SERIBU"), "Kabupaten Adm. Kep. Seribu");
});

test("normalizeStatus & normalizeAccreditation", () => {
  assert.equal(normalizeStatus("Negeri"), "N");
  assert.equal(normalizeStatus("SWASTA"), "S");
  assert.equal(normalizeStatus("unknown"), null);
  assert.equal(normalizeAccreditation("a"), "A");
  assert.equal(normalizeAccreditation("Belum Terakreditasi"), null);
});

test("normalizeCoordinate mendukung bounding box Indonesia & opsi allowGlobal (SILN)", () => {
  assert.equal(normalizeCoordinate("-6.3738123", "lat"), -6.373812);
  assert.equal(normalizeCoordinate("106.8901234", "lng"), 106.890123);
  assert.equal(normalizeCoordinate("0", "lat"), null);
  assert.equal(normalizeCoordinate("35.6762", "lat"), null);
  assert.equal(normalizeCoordinate("35.6762", "lat", { allowGlobal: true }), 35.6762);
  assert.equal(normalizeCoordinate("139.6503", "lng", { allowGlobal: true }), 139.6503);
  assert.equal(normalizeCoordinate("200", "lng", { allowGlobal: true }), null);
});

test("escapeCsvCell: RFC 4180 + anti formula-injection", () => {
  assert.equal(escapeCsvCell(null), "");
  assert.equal(escapeCsvCell("SMAN 1 Depok"), "SMAN 1 Depok");
  assert.equal(escapeCsvCell('a"b,c\nd'), '"a""b,c\nd"');
  assert.equal(escapeCsvCell("=1+1"), "'=1+1");
  assert.equal(escapeCsvCell("+62812"), "'+62812");
  assert.equal(escapeCsvCell("-2"), "'-2");
  assert.equal(escapeCsvCell("@x"), "'@x");
  assert.equal(escapeCsvCell(16432), "16432");
});

test("normalizeAddress & slugify", () => {
  assert.equal(
    normalizeAddress("JL. RAYA BOGOR NO 12 KM 30 RT 01 RW 02"),
    "Jl. Raya Bogor No. 12 KM 30 RT 01 RW 02"
  );
  assert.equal(normalizeAddress("GG. MELATI"), "Gg. Melati");
  assert.equal(normalizeAddress("-"), null);
  assert.equal(slugify("Kab. Kepulauan Seribu"), "kab-kepulauan-seribu");
});
