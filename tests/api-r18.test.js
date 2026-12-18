import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { IkiApiClient, IkiApiError } from "../src/sdk/iki-api.mjs";
import { startIkiApiServer } from "../src/server/api-server.js";
import edgeWorker from "../workers/iki-edge.js";
import { IkiApiRegionPicker } from "../src/widgets/iki-api-widgets.mjs";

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

test("r18: M1 hasil cache dibekukan, mutasi melempar dan tidak meracuni", async () => {
  const client = mockClient([["/v1/x.json", { items: [1, 2] }]]);
  const a = await client.fetchJson("/v1/x.json");
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a.items));
  assert.throws(() => { a.items.push(999); }, TypeError);
  assert.throws(() => { a.baru = 1; }, TypeError);
  const b = await client.fetchJson("/v1/x.json");
  assert.deepEqual(b, { items: [1, 2] });
  // useCache:false milik pemanggil, tetap mutable.
  const m = await client.fetchJson("/v1/x.json", { useCache: false });
  m.items.push(3);
  assert.deepEqual(m.items, [1, 2, 3]);
});

test("r18: M1 sub-objek getter tidak bocor referensi hidup", async () => {
  const client = mockClient([
    ["/v1/postal/164.json", { 16432: { code: "16432", districts: ["a"] } }],
    ["/v1/universities/by-code.json", { U1: { code: "U1", name: "Univ" } }],
  ]);
  const rec = await client.getPostalCode("16432");
  assert.throws(() => { rec.districts.push("POISON"); }, TypeError);
  assert.deepEqual((await client.getPostalCode("16432")).districts, ["a"]);
  const uni = await client.getUniversityByCode("U1");
  assert.throws(() => { uni.name = "POISON"; }, TypeError);
  assert.equal((await client.getUniversityByCode("U1")).name, "Univ");
});

test("r18: S1 memo hay konsisten karena cache tak bisa dimutasi", async () => {
  const client = mockClient([
    ["/v1/universities/all.json", { data: [{ code: "U1", name: "Univ A", province_name: "Jawa Barat", regency_name: "Depok" }] }],
  ]);
  const r1 = await client.searchUniversities("univ");
  assert.equal(r1.data.length, 1);
  assert.throws(() => { r1.data[0].name = "ZZZ QQQ"; }, TypeError);
  const r2 = await client.searchUniversities("univ");
  assert.equal(r2.data[0].name, "Univ A");
  assert.equal((await client.searchUniversities("zzz")).data.length, 0);
});

test("r18: C1 IkiApiError membawa cause transport dan JSON", async () => {
  const boom = new TypeError("fetch gagal simulasi");
  const c1 = new IkiApiClient({ baseUrl: "https://uji.local", fetchImpl: async () => { throw boom; } });
  const e1 = await c1.fetchJson("/v1/x.json", { useCache: false }).then(() => null, (e) => e);
  assert.ok(e1 instanceof IkiApiError);
  assert.equal(e1.cause, boom);
  const c2 = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("json rusak"); } }),
  });
  const e2 = await c2.fetchJson("/v1/y.json", { useCache: false }).then(() => null, (e) => e);
  assert.ok(e2 instanceof IkiApiError);
  assert.ok(e2.cause instanceof SyntaxError);
  const plain = new IkiApiError("x");
  assert.equal(plain.cause, undefined);
});

test("r18: signal abort pemanggil dibedakan dari timeout + timeout per-request", async () => {
  const cAbort = new IkiApiClient({
    baseUrl: "https://uji.local",
    timeoutMs: 0,
    fetchImpl: (u, init) => new Promise((_, rej) => {
      init.signal.addEventListener("abort", () => { const e = new Error("batal"); e.name = "AbortError"; rej(e); });
    }),
  });
  const ctrl = new AbortController();
  const p = cAbort.fetchJson("/v1/x.json", { signal: ctrl.signal, useCache: false });
  ctrl.abort();
  await assert.rejects(p, /dibatalkan/);
  const ctrl2 = new AbortController();
  ctrl2.abort();
  await assert.rejects(cAbort.fetchJson("/v1/y.json", { signal: ctrl2.signal }), /dibatalkan/);

  const cHang = new IkiApiClient({
    baseUrl: "https://uji.local",
    timeoutMs: 0,
    fetchImpl: (u, init) => new Promise((_, rej) => {
      init.signal.addEventListener("abort", () => { const e = new Error("t"); e.name = "TimeoutError"; rej(e); });
    }),
  });
  const et = await cHang.fetchJson("/v1/h.json", { timeoutMs: 25, useCache: false }).then(() => null, (e) => e);
  assert.ok(et instanceof IkiApiError);
  assert.match(et.message, /Timeout \(25ms\)/);
  assert.equal(et.cause?.name, "TimeoutError");
});

test("r18: shard korup (null/entri liar) degradasi, indeks hilang tetap melempar", async () => {
  const nul = mockClient([]);
  nul.fetchImpl = async () => ({ ok: true, status: 200, json: async () => null });
  assert.deepEqual(await nul.resolveCandidateRegencyCodes({ q: "sma" }), []);
  assert.deepEqual(await nul.searchWilayah("x"), []);
  assert.deepEqual(await nul.searchPostalCodes("x"), []);
  assert.equal(await nul.getSchoolByNpsn("12345678"), null);
  assert.equal(await nul.getPostalCode("16432"), null);

  const wild = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (u) => {
      const s = String(u);
      if (s.endsWith("/v1/search/manifest.json")) return { ok: true, status: 200, json: async () => ({ regencies: [null, "x", { code: "c1", province_code: "p" }] }) };
      if (s.endsWith("/v1/search/tokens/sm.json")) return { ok: true, status: 200, json: async () => ({ sman: 5, smk: ["c1"] }) };
      if (s.endsWith("/v1/geo-index/manifest.json")) return { ok: true, status: 200, json: async () => ({ step_deg: 0.25, tiles: { "-26_427": 1 } }) };
      if (s.includes("/v1/geo-index/tiles/")) {
        return { ok: true, status: 200, json: async () => ({ items: [null, "x", { lt: -6.3, lg: 106.8 }, { n: "1", m: "S", g: "SMA", s: "N", a: "A", ad: "", zp: "", pc: "", pn: "", rc: "", rn: "", dc: "", dn: "", lt: -6.3, lg: 106.8 }] }) };
      }
      if (s.endsWith("/v1/universities/all.json")) return { ok: true, status: 200, json: async () => ({ data: [null, "x", { code: "U1", name: "Univ A", province_name: "Jawa Barat", regency_name: "Depok" }] }) };
      if (s.includes("regencies-all")) return { ok: true, status: 200, json: async () => [null, { kemendagri_code: "3601" }] };
      if (s.includes("/v1/wilayah/villages/regency/")) return { ok: true, status: 200, json: async () => ({ regency_name: "R", districts: [null, { name: "K", kemendagri_code: "360101", villages: [null, { code: "v1", name: "Desa A" }] }] }) };
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
  assert.deepEqual(await wild.resolveCandidateRegencyCodes({ q: "sman" }), ["c1"]);
  const nb = await wild.findNearbySchools({ lat: -6.3, lng: 106.8, radiusKm: 5 });
  assert.equal(nb.meta.total_within_radius, 1);
  assert.equal((await wild.searchUniversities("univ")).meta.total, 1);
  assert.equal((await wild.searchVillages("desa")).meta.total, 1);
  await assert.rejects(wild.searchWilayah("x"), IkiApiError);
  await assert.rejects(wild.searchPostalCodes("x"), IkiApiError);
});

test("r18: d.ts memuat cause, signal, dan timeoutMs per-request", () => {
  const dts = fs.readFileSync("src/sdk/iki-api.d.ts", "utf8");
  assert.match(dts, /cause\?: unknown/);
  assert.match(dts, /signal\?: AbortSignal/);
  assert.match(dts, /timeoutMs\?: number \| null/);
});

async function withTmpDist(files) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "r18-api-"));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(tmp, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, typeof body === "string" ? body : JSON.stringify(body));
  }
  return tmp;
}

const SEARCH_SHARD = {
  province_code: "p", province_name: "P", regency_code: "c1", regency_name: "R",
  items: [
    { n: "1", m: "SMA A", g: "SMA", s: "N", a: "A", dc: "d", dn: "D", ad: "A", pc: "1", lt: null, lg: null },
    { n: "2", m: "SMA B", g: "SMA", s: "N", a: "A", dc: "d", dn: "D", ad: "A", pc: "1", lt: -6.3, lg: 106.8 },
  ],
};

test("r18: server ?by=dagri, has_coordinates longgar, kecamatan trim", async () => {
  const tmp = await withTmpDist({
    "v1/catalog.json": { generated_at: "x" },
    "v1/wilayah/national/regencies/11.json": [{ code: "DAPODIK" }],
    "v1/wilayah/by-dagri/regencies/11.json": [{ code: "DAGRI" }],
    "v1/search/regency/c1.json": SEARCH_SHARD,
    "v1/wilayah/villages/regency/3601.json": {
      regency_name: "R", total_villages: 1,
      districts: [{ kemendagri_code: "360101", village_count: 1, villages: [{ code: "v1", name: "Desa A" }] }],
    },
  });
  try {
    const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0, rateLimitPerMinute: 0 });
    try {
      const base = `http://127.0.0.1:${started.port}`;
      const dagri = await (await fetch(`${base}/v1/wilayah/regencies?province_code=11&by=dagri`)).json();
      assert.equal(dagri.data[0].code, "DAGRI");
      const kem = await (await fetch(`${base}/v1/wilayah/regencies?province_code=11&by=kemendagri`)).json();
      assert.equal(kem.data[0].code, "DAGRI");
      for (const v of ["1", "True", "YES"]) {
        const r = await (await fetch(`${base}/v1/schools?regency_code=c1&has_coordinates=${v}`)).json();
        assert.equal(r.meta.total, 1, `has_coordinates=${v} harus memfilter`);
      }
      const off = await (await fetch(`${base}/v1/schools?regency_code=c1&has_coordinates=false`)).json();
      assert.equal(off.meta.total, 2);
      const kec = await (await fetch(`${base}/v1/wilayah/villages?kecamatan=%20360101%20`)).json();
      assert.equal(kec.total, 1);
    } finally {
      await new Promise((r) => started.server.close(r));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r18: C5 log 500 memuat stack+cause, respons tetap generik + CORS", async () => {
  const tmp = await withTmpDist({
    "v1/catalog.json": { generated_at: "x" },
    "v1/wilayah/national/provinces.json": "{rusak",
  });
  const logs = [];
  try {
    const started = await startIkiApiServer({
      distDir: tmp, host: "127.0.0.1", port: 0, rateLimitPerMinute: 0,
      logger: { error: (m) => logs.push(String(m)), warn: () => {}, info: () => {} },
    });
    try {
      const base = `http://127.0.0.1:${started.port}`;
      const res = await fetch(`${base}/v1/wilayah/provinces`);
      assert.equal(res.status, 500);
      assert.deepEqual(await res.json(), { ok: false, error: "Internal server error." });
      assert.equal(logs.length, 1);
      assert.match(logs[0], /Invalid JSON/);
      assert.match(logs[0], /at /);
      // clientError mentah tetap CORS.
      let chunk = "";
      started.server.emit("clientError", new Error("boom"), { end: (c) => { chunk = String(c); } });
      assert.match(chunk, /Access-Control-Allow-Origin: \*/);
      // CORS + charset di semua bentuk respons.
      const nf = await fetch(`${base}/v1/tidak-ada`);
      assert.equal(nf.status, 404);
      assert.equal(nf.headers.get("access-control-allow-origin"), "*");
      const ok = await fetch(`${base}/v1/health`);
      assert.ok((ok.headers.get("content-type") || "").includes("charset=utf-8"));
    } finally {
      await new Promise((r) => started.server.close(r));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r18: edge paritas ?by=dagri, has_coordinates, kecamatan trim", async () => {
  const origFetch = globalThis.fetch;
  const routes = [
    ["/v1/wilayah/by-dagri/regencies/11.json", [{ code: "DAGRI" }]],
    ["/v1/wilayah/national/regencies/11.json", [{ code: "DAPODIK" }]],
    ["/v1/search/regency/c1.json", SEARCH_SHARD],
    ["/v1/wilayah/villages/regency/3601.json", {
      regency_name: "R", total_villages: 1,
      districts: [{ kemendagri_code: "360101", village_count: 1, villages: [{ code: "v1", name: "Desa A" }] }],
    }],
  ];
  globalThis.fetch = async (url) => {
    const u = String(url);
    for (const [suffix, body] of routes) {
      if (u.endsWith(suffix)) return new Response(JSON.stringify(body), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };
  try {
    const call = (p) => edgeWorker.fetch(new Request(`https://edge.local${p}`), {});
    assert.equal((await (await call("/v1/wilayah/regencies?province_code=11&by=dagri")).json()).data[0].code, "DAGRI");
    assert.equal((await (await call("/v1/schools?regency_code=c1&has_coordinates=1")).json()).meta.total, 1);
    assert.equal((await (await call("/v1/schools?regency_code=c1&has_coordinates=false")).json()).meta.total, 2);
    assert.equal((await (await call("/v1/wilayah/villages?kecamatan=%20360101%20")).json()).total, 1);
    const nf = await call("/v1/tidak-ada");
    assert.equal(nf.status, 404);
    assert.equal(nf.headers.get("access-control-allow-origin"), "*");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("r18: widget base-url ganti mereset pilihan hilir basi", async () => {
  const picker = new IkiApiRegionPicker();
  const provSel = { innerHTML: "", appendChild() {}, addEventListener() {}, disabled: false };
  const regSel = { innerHTML: "<option>basi</option>", addEventListener() {}, disabled: false };
  const distSel = { innerHTML: "<option>basi</option>", addEventListener() {}, disabled: false };
  const els = { prov: provSel, reg: regSel, dist: distSel, st: { textContent: "" } };
  picker.shadowRoot = { innerHTML: "", getElementById: (id) => els[id] };
  picker.state = { province: { dapodik_code: "01" }, regency: { dapodik_code: "0101" }, district: { code: "x" } };
  picker._provs = [{ dapodik_code: "01", name: "Lama" }];
  picker._regs = [{ dapodik_code: "0101", name: "Lama" }];
  picker._dists = [{ code: "x", name: "Lama" }];
  let emitted = 0;
  picker.dispatchEvent = () => { emitted += 1; return true; };
  let provCalls = 0;
  picker.getClient = () => ({
    getProvinces: async () => { provCalls += 1; return [{ dapodik_code: "02", name: "Baru" }]; },
  });
  globalThis.document = { createElement: () => ({ value: "", textContent: "" }) };
  try {
    picker.attributeChangedCallback("base-url", "https://lama.local", "https://baru.local");
    assert.deepEqual(picker.state, { province: null, regency: null, district: null });
    assert.deepEqual(picker._regs, []);
    assert.deepEqual(picker._dists, []);
    assert.equal(regSel.disabled, true);
    assert.equal(distSel.disabled, true);
    assert.ok(!regSel.innerHTML.includes("basi"));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(provCalls, 1);
    assert.ok(emitted >= 1);
  } finally {
    delete globalThis.document;
  }
});

function pickPython() {
  for (const bin of ["python3", "python"]) {
    try {
      const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
      if (r.status === 0) return bin;
    } catch { /* lanjut */ }
  }
  return null;
}

const PY_BIN = pickPython();

test("r18: SDK Python isolasi cache, cause 404, falsy, guard, alias", { skip: !PY_BIN }, () => {
  const script = `
import importlib.util, sys
spec = importlib.util.spec_from_file_location("sdk", "src/sdk/iki-api.py")
sdk = importlib.util.module_from_spec(spec); sys.modules["sdk"] = sdk; spec.loader.exec_module(sdk)
# P3 isolasi cache
c = sdk.IkiApiClient(fetcher=lambda url: {"items": [1, 2]})
a = c.fetch_json("/v1/x.json"); a["items"].append(999)
assert c.fetch_json("/v1/x.json") == {"items": [1, 2]}, "cache Python teracuni"
# P1 hanya 404 yang jadi None
def boom(url): raise sdk.IkiApiError("HTTP 500", status=500, url=url)
c500 = sdk.IkiApiClient(fetcher=boom)
try:
    c500.get_university_by_code("U1"); raise SystemExit("500 tertelan")
except sdk.IkiApiError as e:
    assert e.status == 500
def nf(url): raise sdk.IkiApiError("HTTP 404", status=404, url=url)
assert sdk.IkiApiClient(fetcher=nf).get_university_by_code("U1") is None
# P2 falsy selaras JS
assert sdk._normalize_query(0) == "0", repr(sdk._normalize_query(0))
assert sdk._normalize_query(False) == "false"
assert sdk._code_digits(0) == "0"
assert sdk._normalize_query(None) == ""
# P4 korup degradasi
cn = sdk.IkiApiClient(fetcher=lambda url: None)
assert cn._resolve_candidate_regency_codes(q="sma") == []
assert cn.search_wilayah("x") == []
assert cn.search_postal_codes("x") == []
assert cn.get_school_by_npsn("12345678") is None
assert cn.get_postal_code("16432") is None
assert cn.get_university_by_code("U1") is None
# P5 alias
assert sdk.NusaDataClient is sdk.IkiApiClient
assert sdk.NusaDataError is sdk.IkiApiError
print("PY-ALL-OK")
`;
  const r = spawnSync(PY_BIN, ["-c", script], { encoding: "utf8" });
  assert.equal(r.status, 0, `python gagal: ${r.stderr}`);
  assert.match(r.stdout, /PY-ALL-OK/);
});
