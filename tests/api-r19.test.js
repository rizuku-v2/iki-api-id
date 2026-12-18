import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { IkiApiClient, IkiApiError, strictDecimal } from "../src/sdk/iki-api.mjs";
import { startIkiApiServer } from "../src/server/api-server.js";
import edgeWorker from "../workers/iki-edge.js";
import { IkiApiRegionPicker, IkiApiSchoolPicker } from "../src/widgets/iki-api-widgets.mjs";

function mockClient(routes, onFetch) {
  return new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (url) => {
      onFetch?.(String(url));
      const u = String(url);
      for (const [suffix, body] of routes) {
        if (u.endsWith(suffix)) return { ok: true, status: 200, json: async () => body };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
}

const SHARD = {
  province_code: "p", province_name: "P", regency_code: "c1", regency_name: "R",
  items: [{ n: "1", m: "SMA Alpha", g: "SMA", s: "N", a: "A", dc: "d", dn: "Delta", ad: "Jl Beta", pc: "1", lt: -6.3, lg: 106.8 }],
};

test("r19: matriks batas page/limit JS", async () => {
  const c = mockClient([
    ["/v1/search/regency/c1.json", SHARD],
    ["/v1/search/manifest.json", { regencies: [{ code: "c1", province_code: "p" }] }],
  ]);
  const cases = [
    [0, 1, 1], [-1, 1, 1], ["", 1, 20], ["   ", 1, 20],
    [null, 1, 20], [undefined, 1, 20], [NaN, 1, 20], [Infinity, 1, 20],
    ["5", 5, 5], ["5.9", 5, 5], ["10abc", 10, 10], ["0x10", 1, 1],
    ["\u0665", 1, 20], ["x".repeat(10240), 1, 20], [true, 1, 20], [false, 1, 20],
  ];
  for (const [v, ep, el] of cases) {
    const r = await c.searchSchools({ regencyCode: "c1", page: v, limit: v });
    assert.equal(r.meta.page, ep, `page=${String(v).slice(0, 12)}`);
    assert.equal(r.meta.limit, el, `limit=${String(v).slice(0, 12)}`);
  }
  const big = await c.searchSchools({ regencyCode: "c1", page: 1e100, limit: 1e100 });
  assert.equal(big.meta.limit, 100);
  assert.ok(big.meta.page >= 1e100, "page 1e100 numerik tidak boleh jadi 1 via parseInt eksponen");
  const huge = await c.searchSchools({ regencyCode: "c1", page: "9".repeat(10000), limit: "9".repeat(10000) });
  assert.equal(huge.meta.page, 1);
  assert.equal(huge.meta.limit, 20);
});

test("r19: strictDecimal menolak heksa/underscore/kosong/bool", () => {
  assert.equal(strictDecimal(" -6.39 "), -6.39);
  assert.equal(strictDecimal("1e100"), 1e100);
  assert.equal(strictDecimal(0), 0);
  for (const v of ["", "   ", null, undefined, true, false, "0x10", "1_0", "10abc", "\u0665", "Infinity", "nan"]) {
    assert.ok(Number.isNaN(strictDecimal(v)), `strictDecimal(${JSON.stringify(v)}) harus NaN`);
  }
  assert.equal(strictDecimal(Infinity), Infinity);
});

test("r19: opsi null tidak crash (TypeError jadi default/validasi)", async () => {
  const c = mockClient([
    ["/v1/search/regency/c1.json", SHARD],
    ["/v1/search/manifest.json", { regencies: [{ code: "c1", province_code: "p" }] }],
    ["/v1/search/wilayah.json", { provinces: [], regencies: [], districts: [] }],
    ["/v1/postal/index.json", { items: [] }],
    ["/v1/wilayah/national/provinces.json", []],
    ["/v1/geo-index/manifest.json", { step_deg: 0.25, tiles: {} }],
    ["/v1/universities/all.json", { data: [] }],
  ]);
  assert.ok((await c.searchSchools(null)).meta);
  assert.ok((await c.searchWilayah("x", null)) !== undefined);
  assert.ok((await c.searchPostalCodes("x", null)) !== undefined);
  assert.ok((await c.searchVillages("x", null)).meta);
  assert.ok((await c.searchUniversities("x", null)).meta);
  assert.ok((await c.getProvinces(null)) !== undefined);
  assert.ok((await c.resolveCandidateRegencyCodes(null)) !== undefined);
  await assert.rejects(c.findNearbySchools(null), /lat dan lng numerik/);
  await assert.rejects(c.fetchJson("/v1/x.json", null), (e) => e instanceof IkiApiError && e.status === 404);
});

test("r19: regency/province spasi-dan-nol konsisten", async () => {
  const c = mockClient([
    ["/v1/search/manifest.json", { regencies: [{ code: "c1", province_code: "p" }, { code: "c2", province_code: "p" }] }],
  ]);
  assert.deepEqual(await c.resolveCandidateRegencyCodes({ regencyCode: "   " }), ["c1", "c2"]);
  assert.deepEqual(await c.resolveCandidateRegencyCodes({ regencyCode: 0 }), ["0"]);
  assert.deepEqual(await c.resolveCandidateRegencyCodes({ regencyCode: "0" }), ["0"]);
  assert.deepEqual(await c.resolveCandidateRegencyCodes({ provinceCode: "   " }), ["c1", "c2"]);
  const r = await mockClient([
    ["/v1/search/regency/c1.json", SHARD],
    ["/v1/search/manifest.json", { regencies: [{ code: "c1", province_code: "p" }] }],
  ]).searchSchools({ q: 0, regencyCode: "c1" });
  assert.equal(r.meta.total, 0, "q=0 mencari token 0, bukan match-all");
  const rf = await mockClient([
    ["/v1/search/regency/c1.json", SHARD],
    ["/v1/search/manifest.json", { regencies: [{ code: "c1", province_code: "p" }] }],
  ]).searchSchools({ q: false, regencyCode: "c1" });
  assert.equal(rf.meta.total, 0, "q=false mencari token false, bukan match-all");
});

test("r19: validasi kode kosong vs fetch 404", async () => {
  const c = mockClient([]);
  for (const v of ["", "   ", null]) {
    assert.throws(() => c.getDistricts(v), /wajib diisi/);
    assert.throws(() => c.getProvinceAnalytics(v), /wajib diisi/);
  }
  const e0 = await c.getDistricts(0).then(() => null, (e) => e);
  assert.ok(e0 instanceof IkiApiError && e0.status === 404, "getDistricts(0) fetch 0.json jadi 404");
  const ep = await c.getProvinceAnalytics(0).then(() => null, (e) => e);
  assert.ok(ep instanceof IkiApiError && ep.status === 404);
});

test("r19: kontrak 404-vs-null-vs-throw per method", async () => {
  const c404 = mockClient([]);
  assert.equal(await c404.getSchoolByNpsn("12345678"), null);
  assert.equal(await c404.getPostalCode("16432"), null);
  assert.equal(await c404.getUniversityByCode("U1"), null);
  assert.equal(await c404.getSchoolByNpsn("pendek"), null);
  assert.equal(await c404.getPostalCode("abc"), null);
  await assert.rejects(c404.getProvinces(), (e) => e instanceof IkiApiError && e.status === 404);
  await assert.rejects(c404.searchWilayah("x"), (e) => e instanceof IkiApiError && e.status === 404);
  await assert.rejects(c404.searchPostalCodes("x"), (e) => e instanceof IkiApiError && e.status === 404);
  const c500 = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.endsWith("/v1/schools/npsn/12/12345.json")) return { ok: false, status: 500, json: async () => ({}) };
      if (u.endsWith("/v1/postal/123.json")) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
  await assert.rejects(c500.getSchoolByNpsn("12345678"), (e) => e instanceof IkiApiError && e.status === 500 && e.url.includes("/v1/schools/npsn/"));
  await assert.rejects(c500.getPostalCode("12345"), (e) => e instanceof IkiApiError && e.status === 500);
  const boom = new TypeError("putus");
  const cNet = new IkiApiClient({ baseUrl: "https://uji.local", fetchImpl: async () => { throw boom; } });
  const en = await cNet.fetchJson("/v1/a.json", { useCache: false }).then(() => null, (e) => e);
  assert.ok(en instanceof IkiApiError && en.status === null && en.url.includes("/v1/a.json") && en.cause === boom);
  const cBad = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("rusak"); } }),
  });
  const ej = await cBad.fetchJson("/v1/b.json", { useCache: false }).then(() => null, (e) => e);
  assert.ok(ej instanceof IkiApiError && ej.status === 200 && ej.cause instanceof SyntaxError);
});

async function withTmpDist(files) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "r19-api-"));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(tmp, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, typeof body === "string" ? body : JSON.stringify(body));
  }
  return tmp;
}

test("r19: server districts-spasi 400, prioritas 405-401-404, duplikat first-wins", async () => {
  const tmp = await withTmpDist({
    "v1/catalog.json": { generated_at: "x" },
    "v1/search/manifest.json": { regencies: [{ code: "c1", province_code: "p" }] },
    "v1/search/regency/c1.json": SHARD,
  });
  const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0, rateLimitPerMinute: 0, apiKey: "s3cr3t" });
  try {
    const base = `http://127.0.0.1:${started.port}`;
    const k = { "x-api-key": "s3cr3t" };
    assert.equal((await fetch(`${base}/v1/wilayah/districts?regency_code=%20%20`, { headers: k })).status, 400);
    assert.equal((await fetch(`${base}/v1/wilayah/districts?regency_code=`, { headers: k })).status, 400);
    assert.equal((await fetch(`${base}/v1/tidak-ada`)).status, 401);
    assert.equal((await fetch(`${base}/v1/schools`, { method: "POST" })).status, 405);
    assert.equal((await fetch(`${base}/v1/schools?regency_code=c1`)).status, 401);
    assert.equal((await fetch(`${base}/v1/schools`, { method: "OPTIONS" })).status, 204);
    assert.equal((await fetch(`${base}/v1/health`)).status, 200);
    const d1 = await (await fetch(`${base}/v1/schools?regency_code=c1&limit=1&limit=100`, { headers: k })).json();
    const d2 = await (await fetch(`${base}/v1/schools?regency_code=c1&limit=100&limit=1`, { headers: k })).json();
    assert.equal(d1.meta.limit, 1);
    assert.equal(d2.meta.limit, 100);
  } finally {
    await new Promise((r) => started.server.close(r));
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r19: edge paritas pesan-auth, health, districts-spasi", async () => {
  const m405 = await edgeWorker.fetch(new Request("https://e.test/v1/schools", { method: "POST" }), {});
  assert.equal(m405.status, 405);
  assert.match(await m405.text(), /Method Not Allowed/);
  const m401 = await edgeWorker.fetch(new Request("https://e.test/v1/schools"), { IKI_API_KEY: "s" });
  assert.equal(m401.status, 401);
  assert.match(await m401.text(), /X-API-Key/);
  const h = await edgeWorker.fetch(new Request("https://e.test/v1/health"), {});
  const hj = await h.json();
  assert.equal(hj.version, "1.2.0");
  assert.ok(Array.isArray(hj.endpoints) && hj.endpoints.length > 10);
  const d = await edgeWorker.fetch(new Request("https://e.test/v1/wilayah/districts?regency_code=%20"), {});
  assert.equal(d.status, 400);
});

test("r19: widget base-url invalid fallback aman, Node tidak crash", () => {
  const p = new IkiApiRegionPicker();
  assert.equal(p.getClient().baseUrl, "https://rizuku-v2.github.io/iki-api-id");
  const s = new IkiApiSchoolPicker();
  assert.equal(s.getClient().baseUrl, "https://rizuku-v2.github.io/iki-api-id");
  for (const Cls of [IkiApiRegionPicker, IkiApiSchoolPicker]) {
    const fake = Object.create(Cls.prototype);
    fake.getAttribute = () => "   ";
    assert.equal(fake.getClient().baseUrl, "https://rizuku-v2.github.io/iki-api-id");
    const fake2 = Object.create(Cls.prototype);
    fake2.getAttribute = () => "";
    assert.equal(fake2.getClient().baseUrl, "https://rizuku-v2.github.io/iki-api-id");
    const fake3 = Object.create(Cls.prototype);
    fake3.getAttribute = () => "javascript:alert(1)";
    assert.equal(fake3.getClient().baseUrl, "javascript:alert(1)");
  }
});

test("r19: d.ts mekanis FINAL runtime-vs-deklarasi", () => {
  const dts = fs.readFileSync("src/sdk/iki-api.d.ts", "utf8");
  for (const sym of ["IkiApiError", "haversineKm", "strictDecimal", "IkiApiClient", "createIkiApiClient", "NusaDataError", "NusaDataClient", "createNusaDataClient"]) {
    assert.ok(dts.includes(sym), `d.ts hilang ${sym}`);
  }
  for (const m of ["fetchJson", "fetchRemote", "getCatalog", "getSummary", "getQualityReport", "getDiffLatest", "getChangelog", "getNationalAnalytics", "getRankings", "getProvinceAnalytics", "getCrosswalk", "getProvinces", "getRegencies", "getDistricts", "getProvinceGeoJson", "getRegencyGeoJson", "getPostalCode", "searchPostalCodes", "getSchoolByNpsn", "getSchoolsByDistrict", "getUniversities", "getUniversityProvinces", "getUniversitiesByProvince", "getUniversityByCode", "searchUniversities", "getVillageIndex", "getVillagesByRegency", "searchVillages", "findNearbySchools", "searchWilayah", "resolveCandidateRegencyCodes", "searchSchools"]) {
    assert.ok(dts.includes(`${m}(`) || dts.includes(`${m}<`), `d.ts hilang method ${m}`);
  }
  assert.match(dts, /cause\?: unknown/);
  assert.match(dts, /Null bila format salah/);
  assert.match(dts, /Melempar IkiApiError/);
  assert.match(dts, /Melempar Error bila/);
});

test("r19: paritas statis PY/PHP anti-drift", () => {
  const py = fs.readFileSync("src/sdk/iki-api.py", "utf8");
  assert.ok(py.includes('[+-]?[0-9]+'), "PY _INT_PREFIX_RE harus ASCII");
  assert.ok(py.includes('[^0-9]+'), "PY digit harus ASCII");
  assert.ok(py.includes("is None") && py.includes("resp_status"), "PY null-guard dan status JSON");
  assert.ok(!py.includes('str(q or "")'), "PY q or harus jadi is None");
  const php = fs.readFileSync("src/sdk/IkiApiClient.php", "utf8");
  assert.ok(php.includes("?Throwable $previous"), "PHP cause previous");
  assert.ok(!php.includes("if ($statusCode === 404) {\n            return null;"), "PHP 404 harus melempar");
  assert.ok(php.includes("if ($e->status === 404) return null"), "PHP null hanya untuk lookup kode");
  assert.ok(php.includes("function toStr(mixed"), "PHP toStr bool/null");
  assert.ok(php.includes("mixed $lat"), "PHP lat/lng mixed");
});
