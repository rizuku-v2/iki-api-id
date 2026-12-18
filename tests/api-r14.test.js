import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { IkiApiClient, IkiApiError } from "../src/sdk/iki-api.mjs";
import { startIkiApiServer } from "../src/server/api-server.js";
import edgeWorker from "../workers/iki-edge.js";
import { registerIkiApiWidgets } from "../src/widgets/iki-api-widgets.mjs";

function mockClient(routes) {
  return new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (url) => {
      const u = String(url);
      for (const [suffix, body] of routes) {
        if (u.endsWith(suffix)) return { ok: true, status: 200, json: async () => body };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
}

test("r14: network gagal dibungkus IkiApiError bertipe (bukan TypeError mentah)", async () => {
  const boom = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async () => {
      throw new TypeError("fetch failed");
    },
  });
  await assert.rejects(() => boom.getCatalog(), (err) => {
    assert.ok(err instanceof IkiApiError, `harap IkiApiError, dapat ${err?.constructor?.name}`);
    assert.match(err.message, /Network error pada \/v1\/catalog\.json/);
    assert.equal(err.url, "https://uji.local/v1/catalog.json");
    return true;
  });
});

test("r14: nearby melewati tile korup (lt/lg null) alih-alih terhitung jarak 0", async () => {
  const routes = [
    ["/v1/geo-index/manifest.json", { step_deg: 0.5, tiles: { "0_0": true } }],
    ["/v1/geo-index/tiles/0_0.json", { items: [
      { n: "RUSAK1", m: "Tanpa Koordinat", g: "SMA", s: "N", a: "A", lt: null, lg: null },
      { n: "RUSAK2", m: "Koordinat String", g: "SMA", s: "N", a: "A", lt: "rusak", lg: "rusak" },
    ] }],
  ];
  const res = await mockClient(routes).findNearbySchools({ lat: 0, lng: 0, radiusKm: 100 });
  assert.equal(res.meta.total_within_radius, 0, "tanpa guard null luruh jadi 0 dan ikut terhitung");
  assert.deepEqual(res.data, []);
});

test("r14: searchSchools meta lengkap 8 kunci + exact-NPSN", async () => {
  const shard = {
    regency_code: "026600", regency_name: "Kota Depok",
    province_code: "020000", province_name: "Jawa Barat",
    items: [{ n: "20223819", m: "SMAN 1 Kota Depok", g: "SMA", s: "N", a: "A", dc: "026600-kec-beji", dn: "Kec. Beji", ad: "Jl. Merdeka", pc: "16432", lt: -6.39, lg: 106.82 }],
  };
  const client = mockClient([
    ["/v1/search/regency/026600.json", shard],
    ["/v1/schools/npsn/20/20223.json", { 20223819: ["020000", "026600-kec-beji"] }],
    ["/v1/schools/district/020000/026600-kec-beji.json", { total: 1, data: [{ npsn: "20223819", name: "SMAN 1 Kota Depok" }] }],
  ]);
  const res = await client.searchSchools({ q: "sman", regencyCode: "026600" });
  for (const k of ["total", "page", "limit", "total_pages", "shards_scanned", "shards_requested", "shards_capped", "truncated"]) {
    assert.ok(k in res.meta, `meta.${k} hilang`);
  }
  assert.equal(res.meta.shards_scanned, 1);
  assert.equal(res.meta.shards_requested, 1);
  assert.equal(res.meta.shards_capped, false);
  const exact = await client.searchSchools({ npsn: "20223819" });
  assert.equal(exact.meta.total, 1);
  assert.equal(exact.meta.shards_scanned, 1);
  assert.equal(exact.meta.shards_requested, 1);
});

test("r14: server kode universitas ber-encoding rusak tetap 404 (bukan 500)", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-r14-"));
  try {
    await writeFile(path.join(tmp, "v1-dummy.json"), "{}");
    const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0 });
    try {
      const r = await fetch(`http://127.0.0.1:${started.port}/v1/universities/%E0%A4%A`);
      assert.equal(r.status, 404);
      const body = await r.json();
      assert.equal(body.ok, false);
    } finally {
      await new Promise((resolve) => started.server.close(resolve));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r14: edge alias keyword + decode aman + auth 401", async () => {
  const seen = [];
  const shard = {
    regency_code: "026600", regency_name: "Kota Depok",
    province_code: "020000", province_name: "Jawa Barat",
    items: [{ n: "20223819", m: "SMAN 1 Kota Depok", g: "SMA", s: "N", a: "A" }],
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (urlStr) => {
    seen.push(String(urlStr));
    const u = String(urlStr);
    if (u.endsWith("/v1/search/regency/026600.json")) {
      return { ok: true, status: 200, json: async () => shard };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  try {
    const okRes = await edgeWorker.fetch(
      new Request("https://edge.test/v1/schools?keyword=sman&regency_code=026600"),
      {}
    );
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.meta.total, 1);
    assert.equal(okBody.data[0]?.npsn, "20223819");

    const badRes = await edgeWorker.fetch(new Request("https://edge.test/v1/universities/%E0%A4%A"), {});
    assert.equal(badRes.status, 404);

    const authRes = await edgeWorker.fetch(new Request("https://edge.test/v1/quality"), { IKI_API_KEY: "rahasia" });
    assert.equal(authRes.status, 401);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("r14: widget register tanpa DOM tidak crash", () => {
  assert.equal(typeof globalThis.customElements, "undefined");
  assert.equal(registerIkiApiWidgets(), false);
});

function findPython() {
  const candidates = process.platform === "win32" ? ["py", "python", "python3"] : ["python3", "python", "py"];
  for (const bin of candidates) {
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore" });
      return bin;
    } catch {
      // coba kandidat berikut
    }
  }
  return null;
}

test("r14: paritas Python search_universities (regency hay) + meta + token routing", (t, done) => {
  const py = findPython();
  if (!py) {
    t.skip("tidak ada interpreter python di PATH");
    return done();
  }
  const script = `
import importlib.util, json
spec = importlib.util.spec_from_file_location("iki_api_sdk", "src/sdk/iki-api.py")
sdk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sdk)

class MockClient(sdk.IkiApiClient):
    def __init__(self, routes):
        super().__init__(base_url="https://uji.local")
        self.routes = routes
        self.seen = []
    def fetch_json(self, relative_path, use_cache=True):
        url = self.base_url + relative_path
        self.seen.append(url)
        for suffix, body in self.routes.items():
            if url.endswith(suffix):
                return body
        raise sdk.IkiApiError("HTTP 404 pada " + relative_path, status=404, url=url)

uni_all = {"data": [
    {"code": "U1", "name": "Kampus A", "province_name": "Jawa Barat", "regency_name": "Kota Depok"},
    {"code": "U2", "name": "Kampus B", "province_name": "Jawa Barat", "regency_name": "Kota Bogor"},
]}
ures = MockClient({"/v1/universities/all.json": uni_all}).search_universities(q="depok")
assert ures["meta"]["total"] == 1, ures
assert ures["data"][0]["code"] == "U1", ures

shard = {"regency_code": "026600", "regency_name": "Kota Depok", "province_code": "020000",
    "province_name": "Jawa Barat", "items": [
    {"n": "20223819", "m": "SMAN 1 Kota Depok", "g": "SMA", "s": "N", "a": "A"}]}
res = MockClient({"/v1/search/regency/026600.json": shard}).search_schools(q="sman", regency_code="026600")
for k in ["total", "page", "limit", "total_pages", "shards_scanned", "shards_requested", "shards_capped", "truncated"]:
    assert k in res["meta"], res["meta"]
assert res["meta"]["shards_scanned"] == 1 and res["meta"]["shards_requested"] == 1, res["meta"]

manifest = {"regencies": [{"code": "0%d0000" % i, "province_code": "0%d0000" % i} for i in range(1, 11)]}
tokens = {"bekasi": ["010000"], "beji": ["020000"]}
mc = MockClient({"/v1/search/manifest.json": manifest, "/v1/search/tokens/be.json": tokens})
codes = mc._resolve_candidate_regency_codes(q="bekasi beji")
assert codes == ["010000", "020000"], codes
assert sum(1 for u in mc.seen if "/v1/search/tokens/" in u) == 1, mc.seen

nres = MockClient({
    "/v1/schools/npsn/20/20223.json": {"20223819": ["020000", "026600-kec-beji"]},
    "/v1/schools/district/020000/026600-kec-beji.json": {"total": 1, "data": [{"npsn": "20223819", "name": "SMAN 1 Kota Depok"}]},
}).search_schools(npsn="20223819")
assert nres["meta"]["total"] == 1 and nres["meta"]["shards_requested"] == 1, nres["meta"]
print("PY PARITY OK")
`;
  let out;
  try {
    out = execFileSync(py, ["-c", script], { encoding: "utf8" });
  } catch (err) {
    assert.fail(`paritas python gagal: ${err.stdout || err.message}`);
  }
  assert.match(String(out), /PY PARITY OK/);
  done();
});
