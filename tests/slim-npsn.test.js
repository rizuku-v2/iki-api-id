import test from "node:test";
import assert from "node:assert/strict";
import { IkiApiClient } from "../src/sdk/iki-api.mjs";

const SCHOOL = {
  npsn: "20223819",
  name: "SMAN 1 Kota Depok",
  stage: "SMA",
  status: "N",
  accreditation: "A",
};

function mockClient(routes) {
  return new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (url) => {
      const u = String(url);
      for (const [suffix, body] of routes) {
        if (u.endsWith(suffix)) {
          return { ok: true, status: 200, json: async () => body };
        }
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
}

test("getSchoolByNpsn resolve pointer-v2 dua langkah", async () => {
  const client = mockClient([
    ["/v1/schools/npsn/20/20223.json", { "20223819": ["020000", "026600-kec-beji"] }],
    ["/v1/schools/district/020000/026600-kec-beji.json", { total: 1, data: [SCHOOL] }],
  ]);
  const res = await client.getSchoolByNpsn("20223819");
  assert.deepEqual(res, SCHOOL);
});

test("getSchoolByNpsn null bila pointer hilang / record hilang", async () => {
  const noPtr = mockClient([["/v1/schools/npsn/20/20223.json", {}]]);
  assert.equal(await noPtr.getSchoolByNpsn("20223819"), null);

  const noRec = mockClient([
    ["/v1/schools/npsn/20/20223.json", { "20223819": ["020000", "026600-kec-beji"] }],
    ["/v1/schools/district/020000/026600-kec-beji.json", { total: 1, data: [{ npsn: "99999999" }] }],
  ]);
  assert.equal(await noRec.getSchoolByNpsn("20223819"), null);
});

test("getSchoolByNpsn tetap dukung shard lama full-record", async () => {
  const client = mockClient([
    ["/v1/schools/npsn/20/20223.json", { "20223819": SCHOOL }],
  ]);
  const res = await client.getSchoolByNpsn("20223819");
  assert.deepEqual(res, SCHOOL);
});

test("getSchoolByNpsn validasi + 404 -> null", async () => {
  const client = mockClient([]);
  assert.equal(await client.getSchoolByNpsn("123"), null);
  assert.equal(await client.getSchoolByNpsn("00000000"), null);
});
