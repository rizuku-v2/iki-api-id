import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { IkiApiClient, IkiApiError } from "../src/sdk/iki-api.mjs";
import { createIkiApiServer, startIkiApiServer } from "../src/server/api-server.js";
import edgeWorker from "../workers/iki-edge.js";
import {
  IkiApiRegionPicker,
  IkiApiSchoolPicker,
} from "../src/widgets/iki-api-widgets.mjs";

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
  regency_code: "026600",
  regency_name: "Kota Depok",
  province_code: "020000",
  province_name: "Jawa Barat",
  items: [
    { n: "20223819", m: "SMAN 1 Kota Depok", g: "SMA", s: "N", a: "A", dc: "026600-kec-beji", dn: "Beji", ad: "Jl. Merdeka", pc: "16432", lt: -6.39, lg: 106.82 },
    { n: "20223820", m: "SMA Strasse Depok", g: "SMA", s: "S", a: "B", dc: "026600-kec-beji", dn: "Beji", ad: "Jl. Merdeka", pc: "16432" },
  ],
};

test("r15: limit/page 0 dan sampah di-clamp, bukan fallback default (selaras PY/PHP)", async () => {
  const client = mockClient([["/v1/search/regency/026600.json", SHARD]]);
  const zero = await client.searchSchools({ q: "sma", regencyCode: "026600", limit: 0 });
  assert.equal(zero.meta.limit, 1);
  const prefix = await client.searchSchools({ q: "sma", regencyCode: "026600", limit: "10abc" });
  assert.equal(prefix.meta.limit, 10);
  const garbage = await client.searchSchools({ q: "sma", regencyCode: "026600", page: "abc", limit: "xyz" });
  assert.equal(garbage.meta.page, 1);
  assert.equal(garbage.meta.limit, 20);
  const huge = await client.searchSchools({ q: "sma", regencyCode: "026600", limit: 999999 });
  assert.equal(huge.meta.limit, 100);
});

test("r15: limit sampah tidak membuat postal/wilayah tak terbatas", async () => {
  const items = Array.from({ length: 30 }, (_, i) => ({
    code: `164${String(i).padStart(2, "0")}`.slice(0, 5),
    regency_name: "Depok",
    province_name: "Jawa Barat",
    districts: ["Beji"],
  }));
  const postal = mockClient([["/v1/postal/index.json", { items }]]);
  assert.equal((await postal.searchPostalCodes("", { limit: "abc" })).length, 20);
  assert.equal((await postal.searchPostalCodes("", { limit: 0 })).length, 1);
  const wilayah = mockClient([[
    "/v1/search/wilayah.json",
    { provinces: items.map((x) => ({ n: x.code, c: x.code })), regencies: [], districts: [] },
  ]]);
  assert.equal((await wilayah.searchWilayah("", { limit: "abc" })).length, 20);
});

test("r15: radius 0/negatif/raksasa/aneh dijepit selaras PY/PHP", async () => {
  const client = mockClient([["/v1/geo-index/manifest.json", { step_deg: 0.5, tiles: {} }]]);
  const cases = [
    [0, 0.1],
    [-5, 0.1],
    [500, 100],
    [Infinity, 5],
    ["jumbo", 5],
    [NaN, 5],
  ];
  for (const [input, expect] of cases) {
    const r = await client.findNearbySchools({ lat: 0, lng: 0, radiusKm: input });
    assert.equal(r.meta.radius_km, expect, `radius ${String(input)}`);
  }
});

test("r15: lat/lng ketat tolak heksadesimal/underscore/bool (selaras PY/PHP)", async () => {
  const client = mockClient([["/v1/geo-index/manifest.json", { step_deg: 0.5, tiles: {} }]]);
  for (const bad of ["0x10", "1_0", true, NaN, Infinity, "x", null, undefined]) {
    await assert.rejects(() => client.findNearbySchools({ lat: bad, lng: 0 }), /lat dan lng numerik/, `lat=${String(bad)}`);
  }
  const ok = await client.findNearbySchools({ lat: " -6.39 ", lng: "1e2" });
  assert.equal(ok.meta.origin.lat, -6.39);
  assert.equal(ok.meta.origin.lng, 100);
});

test("r15: normalisasi ß/ligatur/diakritik selaras lintas SDK", async () => {
  const client = mockClient([["/v1/search/regency/026600.json", SHARD]]);
  // "ß" -> "ss": tidak lagi query kosong (match-all total 2), tapi filter "ss"
  // yang hanya cocok dengan item "Strasse".
  const eszett = await client.searchSchools({ q: "ß", regencyCode: "026600" });
  assert.equal(eszett.meta.total, 1);
  assert.equal(eszett.data[0]?.npsn, "20223820");
  // "straße" -> "strasse": cocok dengan haystack "SMA Strasse Depok".
  const de = await client.searchSchools({ q: "straße", regencyCode: "026600" });
  assert.equal(de.meta.total, 1);
  assert.equal(de.data[0]?.npsn, "20223820");
});

test("r15: step_deg rusak/negatif jatuh ke 0.25 (selaras PHP)", async () => {
  for (const step of [-1, 0, "rusak", Infinity, null]) {
    const seen = [];
    const client = mockClient(
      [
        ["/v1/geo-index/manifest.json", { step_deg: step, tiles: { "-26_427": true } }],
        ["/v1/geo-index/tiles/-26_427.json", { items: [] }],
      ],
      (u) => seen.push(u)
    );
    const r = await client.findNearbySchools({ lat: -6.39, lng: 106.82, radiusKm: 5 });
    assert.equal(r.meta.tiles_total_available, 1, `step=${String(step)}`);
    assert.ok(seen.some((u) => u.endsWith("/v1/geo-index/tiles/-26_427.json")), `step=${String(step)}`);
  }
  // Manifest null tidak TypeError.
  const nul = mockClient([["/v1/geo-index/manifest.json", null]]);
  const r = await nul.findNearbySchools({ lat: 0, lng: 0 });
  assert.equal(r.meta.tiles_total_available, 0);
});

test("r15: hasCoordinates mengecualikan item tanpa kunci lt/lg (selaras PY/PHP)", async () => {
  const client = mockClient([["/v1/search/regency/026600.json", SHARD]]);
  const r = await client.searchSchools({ regencyCode: "026600", hasCoordinates: true });
  assert.equal(r.meta.total, 1);
  assert.equal(r.data[0]?.npsn, "20223819");
});

test("r15: getSchoolsByDistrict memangkas spasi (selaras PY/PHP)", async () => {
  const seen = [];
  const client = mockClient(
    [["/v1/schools/district/020000/026600-kec-beji.json", { total: 0, data: [] }]],
    (u) => seen.push(u)
  );
  await client.getSchoolsByDistrict(" 020000 ", " 026600-kec-beji ");
  assert.equal(seen[0], "https://uji.local/v1/schools/district/020000/026600-kec-beji.json");
});

test("r15: fetch konkuren menumpang 1 request; gagal tidak meracuni", async () => {
  let calls = 0;
  const client = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });
  await Promise.all([client.getCatalog(), client.getCatalog(), client.getCatalog()]);
  assert.equal(calls, 1);

  let failCalls = 0;
  const flaky = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async () => {
      failCalls += 1;
      await new Promise((r) => setTimeout(r, 10));
      if (failCalls === 1) throw new TypeError("putus");
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });
  const settled = await Promise.allSettled([flaky.getCatalog(), flaky.getCatalog()]);
  assert.equal(failCalls, 1);
  assert.ok(settled.every((s) => s.status === "rejected" && s.reason instanceof IkiApiError));
  assert.deepEqual(await flaky.getCatalog(), { ok: true });
  assert.equal(failCalls, 2);
});

test("r15: hit nearby membawa nama provinsi/kabupaten + kode kecamatan (selaras JS)", async () => {
  const tile = {
    items: [{
      n: "20223819", m: "SMAN 1", g: "SMA", s: "N", a: "A", ad: "Jl", zp: "16432",
      lt: -6.39, lg: 106.82, pc: "020000", pn: "Jawa Barat", rc: "026600", rn: "Kota Depok",
      dc: "026600-kec-beji", dn: "Beji",
    }],
  };
  const client = mockClient([
    ["/v1/geo-index/manifest.json", { step_deg: 0.5, tiles: { "-13_213": true } }],
    ["/v1/geo-index/tiles/-13_213.json", tile],
  ]);
  const r = await client.findNearbySchools({ lat: -6.39, lng: 106.82, radiusKm: 5 });
  assert.equal(r.meta.total_within_radius, 1);
  assert.equal(r.data[0]?.province_name, "Jawa Barat");
  assert.equal(r.data[0]?.regency_name, "Kota Depok");
  assert.equal(r.data[0]?.district_code, "026600-kec-beji");
});

test("r15: server desa tanpa digit 400 (bukan 500) + 405 ber-Allow + EISDIR 404", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-r15-"));
  try {
    await mkdir(path.join(tmp, "openapi.json"));
    const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0 });
    try {
      const base = `http://127.0.0.1:${started.port}`;
      for (const q of ["kecamatan=ab", "regency=--", "kecamatan=%20"]) {
        const r = await fetch(`${base}/v1/wilayah/villages?${q}`);
        assert.equal(r.status, 400, q);
        assert.equal((await r.json()).ok, false);
      }
      const post = await fetch(`${base}/v1/schools`, { method: "POST" });
      assert.equal(post.status, 405);
      assert.equal(post.headers.get("allow"), "GET, OPTIONS");
      const eisdir = await fetch(`${base}/openapi.json`);
      assert.equal(eisdir.status, 404);
    } finally {
      await new Promise((resolve) => started.server.close(resolve));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15: server uptime tidak negatif saat jam mundur + timeout soket eksplisit", async () => {
  const { server } = createIkiApiServer({ distDir: os.tmpdir() });
  assert.equal(server.headersTimeout, 15000);
  assert.equal(server.requestTimeout, 30000);

  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-r15-"));
  try {
    const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0 });
    try {
      const realNow = Date.now;
      Date.now = () => realNow() - 3600_000;
      try {
        const r = await fetch(`http://127.0.0.1:${started.port}/v1/health`);
        assert.equal(r.status, 200);
        assert.ok((await r.json()).uptime_sec >= 0);
      } finally {
        Date.now = realNow;
      }
    } finally {
      await new Promise((resolve) => started.server.close(resolve));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r15: edge desa tanpa digit 400 + TTL clamp", async () => {
  for (const q of ["kecamatan=ab", "regency=--"]) {
    const r = await edgeWorker.fetch(new Request(`https://e.test/v1/wilayah/villages?${q}`), {});
    assert.equal(r.status, 400, q);
  }
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ openapi: "3.0.0" }) });
  try {
    const neg = await edgeWorker.fetch(new Request("https://e.test/openapi.json"), { IKI_CACHE_TTL: "-5" });
    assert.match(neg.headers.get("cache-control") || "", /max-age=0/);
    const garbage = await edgeWorker.fetch(new Request("https://e.test/openapi.json"), { IKI_CACHE_TTL: "sampah" });
    assert.match(garbage.headers.get("cache-control") || "", /max-age=1800/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("r15: widget aman di SSR + disconnectedCallback + atribut dinamis", () => {
  const school = new IkiApiSchoolPicker();
  const region = new IkiApiRegionPicker();
  assert.doesNotThrow(() => {
    school.connectedCallback();
    region.connectedCallback();
  });
  assert.equal(typeof school.disconnectedCallback, "function");
  assert.equal(typeof region.disconnectedCallback, "function");
  assert.equal(typeof region.attributeChangedCallback, "function");
  // Tanpa shadow DOM semua no-op aman.
  assert.doesNotThrow(() => {
    school.attributeChangedCallback("base-url", "a", "b");
    region.attributeChangedCallback("base-url", "a", "b");
    school.disconnectedCallback();
    region.disconnectedCallback();
  });
  assert.equal(school._timer, null);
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

test("r15: paritas Python koersi/normalisasi/timeout/fetcher", (t, done) => {
  const py = findPython();
  if (!py) {
    t.skip("tidak ada interpreter python di PATH");
    return done();
  }
  const script = `
import importlib.util
spec = importlib.util.spec_from_file_location("iki_api_sdk", "src/sdk/iki-api.py")
sdk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sdk)

# Koersi int: Inf/bool/None -> default, awalan digit dipakai.
assert sdk._safe_int(float("inf"), 30) == 30
assert sdk._safe_int(float("nan"), 30) == 30
assert sdk._safe_int(True, 20) == 20
assert sdk._safe_int(None, 20) == 20
assert sdk._safe_int("10abc", 20) == 10
assert sdk._safe_int("0x10", 20) == 0
assert sdk._safe_int("  30 ", 20) == 30
assert sdk._safe_int(0, 30) == 0
assert sdk._safe_float("1_0", 5.0) == 5.0
assert sdk._safe_float(True, 5.0) == 5.0
assert sdk._safe_float("1e2", 5.0) == 100.0

# Normalisasi: cermin JS.
assert sdk._normalize_query("Stra\\u00dfe") == "strasse", sdk._normalize_query("Stra\\u00dfe")
assert sdk._normalize_query("SMA \\u00d8restad") == "sma orestad"
assert sdk._normalize_query("\\u00c9COLE") == "ecole"
assert sdk._normalize_query("e\\u0301cole") == "ecole"
assert sdk._normalize_query("\\ufb01sh") == "fish"
assert sdk._normalize_query("\\u0130zmir") == "izmir"

class MockClient(sdk.IkiApiClient):
    def __init__(self, routes):
        super().__init__(base_url="https://uji.local")
        self.routes = routes
    def fetch_json(self, relative_path, use_cache=True):
        url = self.base_url + relative_path
        if url in self.routes:
            return self.routes[url]
        raise sdk.IkiApiError("HTTP 404 pada " + relative_path, status=404, url=url)

# Kode float bulat selaras JS/PHP.
p = MockClient({"https://uji.local/v1/postal/164.json": {"16432": {"district": "Beji"}}})
assert p.get_postal_code(16432.0) == {"district": "Beji"}
assert p.get_postal_code(16432) == {"district": "Beji"}

# lat/lng ketat.
nb = MockClient({"https://uji.local/v1/geo-index/manifest.json": {"step_deg": 0.5, "tiles": {}}})
for bad in ("0x10", "1_0", True):
    try:
        nb.find_nearby_schools(lat=bad, lng=0)
    except ValueError:
        pass
    else:
        raise AssertionError(f"lat={bad!r} harus ValueError")

# Hit nearby membawa pn/rn/dc.
tile = {"items": [{"n": "1", "m": "S", "g": "SMA", "s": "N", "a": "A", "ad": "Jl",
    "zp": "1", "lt": 0.0, "lg": 0.0, "pc": "p", "pn": "Prov", "rc": "r",
    "rn": "Reg", "dc": "d", "dn": "Dist"}]}
nb2 = MockClient({
    "https://uji.local/v1/geo-index/manifest.json": {"step_deg": 0.5, "tiles": {"0_0": True}},
    "https://uji.local/v1/geo-index/tiles/0_0.json": tile})
hit = nb2.find_nearby_schools(lat=0.0, lng=0.0, radius_km=5)["data"][0]
assert hit["province_name"] == "Prov" and hit["regency_name"] == "Reg" and hit["district_code"] == "d", hit

# search limit=0 -> 1 selaras JS/PHP.
shard = {"regency_code": "026600", "regency_name": "R", "province_code": "02",
    "province_name": "P", "items": [{"n": "1", "m": "SMA X"}]}
assert MockClient({"/v1/search/regency/026600.json": shard}).search_schools(
    q="sma", regency_code="026600", limit=0)["meta"]["limit"] == 1

# Fetcher kustom melempar mentah -> dibungkus IkiApiError (selaras JS).
def boom(url):
    raise ValueError("pecah")
try:
    sdk.IkiApiClient(base_url="https://uji.local", fetcher=boom).fetch_json("/v1/catalog.json", use_cache=False)
except sdk.IkiApiError as e:
    assert "Network error" in str(e), e
else:
    raise AssertionError("fetcher mentah harus dibungkus")

# timeout 0/negatif/aneh -> None (tanpa batas) saat urlopen, selaras JS.
import urllib.request
seen = {}
orig = urllib.request.urlopen
class Resp:
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def read(self): return b"{}"
def fake(req, timeout=None):
    seen["timeout"] = timeout
    return Resp()
urllib.request.urlopen = fake
try:
    for t in (0, -3, float("nan")):
        sdk.IkiApiClient(base_url="https://uji.local", timeout=t).fetch_json("/v1/x.json", use_cache=False)
        assert seen["timeout"] is None, (t, seen)
    sdk.IkiApiClient(base_url="https://uji.local", timeout="sampah").fetch_json("/v1/x.json", use_cache=False)
    assert seen["timeout"] == 15.0, seen
    sdk.IkiApiClient(base_url="https://uji.local", timeout=7).fetch_json("/v1/x.json", use_cache=False)
    assert seen["timeout"] == 7.0, seen
finally:
    urllib.request.urlopen = orig
print("PY R15 OK")
`;
  let out;
  try {
    out = execFileSync(py, ["-c", script], { encoding: "utf8" });
  } catch (err) {
    assert.fail(`paritas python r15 gagal: ${err.stdout || err.message}`);
  }
  assert.match(String(out), /PY R15 OK/);
  done();
});
