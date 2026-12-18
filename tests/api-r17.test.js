import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { request as httpRequest } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { IkiApiClient, strictDecimal } from "../src/sdk/iki-api.mjs";
import { createIkiApiServer, startIkiApiServer, SlidingWindowLimiter } from "../src/server/api-server.js";
import edgeWorker from "../workers/iki-edge.js";
import { IkiApiRegionPicker, IkiApiSchoolPicker } from "../src/widgets/iki-api-widgets.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

test("r17: resolveCandidate mengambil shard prefix paralel, peringkat sama", async () => {
  let live = 0;
  let maxLive = 0;
  const routes = [
    ["/v1/search/manifest.json", { regencies: Array.from({ length: 20 }, (_, i) => ({ code: `c${i}`, province_code: "p" })) }],
    ["/v1/search/tokens/sm.json", { sman: ["c1"], smk: ["c2"] }],
    ["/v1/search/tokens/ja.json", { jakarta: ["c3"] }],
    ["/v1/search/tokens/de.json", { depok: ["c1", "c3"] }],
  ];
  const client = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (url) => {
      live += 1;
      maxLive = Math.max(maxLive, live);
      try {
        await sleep(30);
        const u = String(url);
        for (const [suffix, body] of routes) {
          if (u.endsWith(suffix)) return { ok: true, status: 200, json: async () => body };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      } finally {
        live -= 1;
      }
    },
  });
  const codes = await client.resolveCandidateRegencyCodes({ q: "sman jakarta depok" });
  assert.ok(maxLive >= 2, `prefix diambil serial, maxLive=${maxLive}`);
  assert.deepEqual(codes, ["c1", "c3"]);
});

test("r17: resolveCandidate tanpa argumen tidak melempar (paritas py/php)", async () => {
  const client = mockClient([
    ["/v1/search/manifest.json", { regencies: Array.from({ length: 20 }, (_, i) => ({ code: `c${i}`, province_code: "p" })) }],
  ]);
  const codes = await client.resolveCandidateRegencyCodes();
  assert.equal(codes.length, 12);
});

test("r17: searchVillages batch paralel, urutan stabil, early-exit per batch", async () => {
  let live = 0;
  let maxLive = 0;
  let villageFetches = 0;
  const regs = Array.from({ length: 20 }, (_, i) => ({ kemendagri_code: `36${String(i).padStart(2, "0")}` }));
  const client = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes("/v1/wilayah/villages/regency/")) {
        villageFetches += 1;
        live += 1;
        maxLive = Math.max(maxLive, live);
        try {
          await sleep(25);
          const code = u.match(/regency\/(\d+)\.json/)[1];
          return {
            ok: true,
            status: 200,
            json: async () => ({
              regency_name: `Reg${code}`,
              districts: [{ name: "KecA", kemendagri_code: `${code}01`, villages: [1, 2, 3, 4, 5].map((n) => ({ code: `${code}-v${n}`, name: `Desa Suka Maju ${n}` })) }],
            }),
          };
        } finally {
          live -= 1;
        }
      }
      if (u.endsWith("/v1/wilayah/national/regencies-all.json")) {
        return { ok: true, status: 200, json: async () => regs };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
  const full = await client.searchVillages("suka", { limit: 500 });
  assert.ok(maxLive >= 2, `shard desa diambil serial, maxLive=${maxLive}`);
  assert.equal(full.meta.total, 60);
  assert.ok(full.data.every((v, i, arr) => i === 0 || v.regency_code >= arr[i - 1].regency_code), "urutan shard berubah");

  villageFetches = 0;
  const early = await client.searchVillages("zzz-tidak-ada", { limit: 500, regencyCode: "3601" });
  assert.equal(early.meta.total, 0);

  const client2 = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes("/v1/wilayah/villages/regency/")) {
        villageFetches += 1;
        const code = u.match(/regency\/(\d+)\.json/)[1];
        return {
          ok: true, status: 200,
          json: async () => ({
            regency_name: `Reg${code}`,
            districts: [{ name: "KecA", kemendagri_code: `${code}01`, villages: [{ code: `${code}-v1`, name: "Desa Suka Maju" }] }],
          }),
        };
      }
      if (u.endsWith("/v1/wilayah/national/regencies-all.json")) {
        return { ok: true, status: 200, json: async () => regs };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
  const capped = await client2.searchVillages("suka", { limit: 1 });
  assert.equal(capped.meta.total, 1);
  assert.equal(villageFetches, 4, "early-exit harus berhenti setelah batch pertama");
});

test("r17: searchSchools identik kedua = 0 fetch, deep-equal, urutan key stabil", async () => {
  let fetches = 0;
  const shard = {
    province_code: "01", province_name: "P", regency_code: "0101", regency_name: "R",
    items: [
      { n: "20223819", m: "SMAN 1 Depok", g: "SMA", s: "N", a: "A", dc: "d", dn: "Beji", ad: "Jl A", pc: "16411", lt: -6.39, lg: 106.81, st: 500, tc: 30 },
      { n: "20223820", m: "SMKN 2 Depok", g: "SMK", s: "N", a: "B", dc: "d", dn: "Beji", ad: "Jl B", pc: "16412", lt: null, lg: null, st: null, tc: null },
    ],
  };
  const client = mockClient([["/v1/search/regency/0101.json", shard]], () => { fetches += 1; });
  const q = { q: "depok", regencyCode: "0101", limit: 20 };
  const r1 = await client.searchSchools(q);
  const afterFirst = fetches;
  assert.ok(afterFirst > 0);
  const r2 = await client.searchSchools({ ...q });
  assert.equal(fetches, afterFirst, "panggilan identik kedua harus cache-hit penuh");
  assert.deepEqual(r1, r2);
  assert.deepEqual(Object.keys(r1.data[0]), Object.keys(r2.data[0]));
  assert.deepEqual(Object.keys(r1.meta), Object.keys(r2.meta));
});

test("r17: nearby identik kedua deep-equal, float deterministik", async () => {
  const manifest = { step_deg: 0.25, tiles: { "0_0": 1 } };
  const tile = {
    items: [
      { n: "20223819", m: "SMAN 1", g: "SMA", s: "N", a: "A", ad: "A", zp: "1", lt: 0.01, lg: 0.01, pc: "p", pn: "P", rc: "r", rn: "R", dc: "d", dn: "D" },
      { n: "20223820", m: "SMKN 2", g: "SMK", s: "N", a: "B", ad: "B", zp: "2", lt: 0.02, lg: -0.01, pc: "p", pn: "P", rc: "r", rn: "R", dc: "d", dn: "D" },
    ],
  };
  const client = mockClient([
    ["/v1/geo-index/manifest.json", manifest],
    ["/v1/geo-index/tiles/0_0.json", tile],
  ]);
  const r1 = await client.findNearbySchools({ lat: 0, lng: 0, radiusKm: 5 });
  const r2 = await client.findNearbySchools({ lat: 0, lng: 0, radiusKm: 5 });
  assert.deepEqual(r1, r2);
  for (const s of r1.data) {
    assert.ok(Number.isFinite(s.distance_km), "jarak harus finite");
    assert.equal(s.distance_km, Number(s.distance_km.toFixed(3)), "jarak harus 3 desimal stabil");
  }
});

test("r17: nearby radius besar dibatasi 36 tile", async () => {
  let tileFetches = 0;
  const tiles = {};
  for (let la = -4; la <= 3; la += 1) {
    for (let ln = -4; ln <= 3; ln += 1) {
      tiles[`${la}_${ln}`] = 1;
    }
  }
  const client = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.endsWith("/v1/geo-index/manifest.json")) {
        return { ok: true, status: 200, json: async () => ({ step_deg: 0.25, tiles }) };
      }
      if (u.includes("/v1/geo-index/tiles/")) {
        tileFetches += 1;
        return { ok: true, status: 200, json: async () => ({ items: [] }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
  });
  const res = await client.findNearbySchools({ lat: 0, lng: 0, radiusKm: 100 });
  assert.equal(res.meta.tiles_total_available, 64);
  assert.equal(res.meta.tiles_truncated, true);
  assert.ok(tileFetches <= 36, `tile fetch ${tileFetches} melebihi cap 36`);
});

test("r17: memo haystack tidak mengubah hasil semua search", async () => {
  const client = mockClient([
    ["/v1/search/regency/0101.json", {
      province_code: "01", province_name: "P", regency_code: "0101", regency_name: "R",
      items: [{ n: "20223819", m: "SMAN 1 Depok", g: "SMA", s: "N", a: "A", dc: "d", dn: "Beji", ad: "Jl A", pc: "1" }],
    }],
    ["/v1/universities/all.json", { data: [{ code: "U1", name: "Universitas Maju", province_name: "Jawa Barat", regency_name: "Depok" }] }],
    ["/v1/search/wilayah.json", { provinces: [{ n: "Jawa Barat", ns: "", c: "01", d: "32", b: "32", sc: 5 }], regencies: [], districts: [] }],
    ["/v1/postal/index.json", { items: [{ code: "16411", regency_name: "Depok", province_name: "Jawa Barat", districts: ["Beji"] }] }],
  ]);
  const s1 = await client.searchSchools({ q: "depok", regencyCode: "0101" });
  const s2 = await client.searchSchools({ q: "beji", regencyCode: "0101" });
  assert.equal(s1.meta.total, 1);
  assert.equal(s2.meta.total, 1);
  assert.deepEqual(await client.searchSchools({ q: "depok", regencyCode: "0101" }), s1);
  const u1 = await client.searchUniversities("maju");
  assert.equal(u1.meta.total, 1);
  assert.deepEqual(await client.searchUniversities("universitas", { province: "Jawa Barat" }), u1);
  assert.deepEqual(await client.searchUniversities("maju"), u1);
  const w1 = await client.searchWilayah("barat");
  assert.equal(w1.length, 1);
  assert.deepEqual(await client.searchWilayah("jawa"), w1);
  const p1 = await client.searchPostalCodes("depok");
  assert.equal(p1.length, 1);
  assert.deepEqual(await client.searchPostalCodes("beji"), p1);
});

test("r17: strictDecimal satu implementasi bersama SDK-server-edge", () => {
  assert.equal(strictDecimal("0x10"), NaN);
  assert.equal(strictDecimal(" -6.39 "), -6.39);
  assert.ok(Number.isNaN(strictDecimal("")));
  const serverSrc = fs.readFileSync("src/server/api-server.js", "utf8");
  const edgeSrc = fs.readFileSync("workers/iki-edge.js", "utf8");
  assert.ok(!serverSrc.includes("strictDecimalLocal"), "salinan lokal server harus hilang");
  assert.ok(!edgeSrc.includes("strictDecimalEdge"), "salinan lokal edge harus hilang");
  assert.match(serverSrc, /import\s*\{[^}]*strictDecimal[^}]*\}\s*from\s*"\.\.\/sdk\/iki-api\.mjs"/);
  assert.match(edgeSrc, /import\s*\{[^}]*strictDecimal[^}]*\}\s*from\s*"\.\.\/src\/sdk\/iki-api\.mjs"/);
});

test("r17: logger parsial tidak crash server (boot, event, dan path 500)", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "r17-log-"));
  try {
    // Shard search korup dilewati anggun (200, total 0); pemicu 500 yang andal
    // adalah file provinces korup via route yang tak menangkap Invalid JSON.
    await mkdir(path.join(tmp, "v1", "wilayah", "national"), { recursive: true });
    await writeFile(path.join(tmp, "v1", "catalog.json"), JSON.stringify({ generated_at: "x" }));
    await writeFile(path.join(tmp, "v1", "wilayah", "national", "provinces.json"), "{rusak");
    const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0, rateLimitPerMinute: 0, logger: {} });
    try {
      assert.doesNotThrow(() => started.server.emit("clientError", new Error("boom"), { end() {} }));
      assert.doesNotThrow(() => started.server.emit("error", new Error("sock")));
      const res = await fetch(`http://127.0.0.1:${started.port}/v1/wilayah/provinces`);
      assert.equal(res.status, 500);
      assert.deepEqual(await res.json(), { ok: false, error: "Internal server error." });
    } finally {
      await new Promise((r) => started.server.close(r));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r17: limiter evict buang stale dulu, size terbatas", async () => {
  const lim = new SlidingWindowLimiter({ windowMs: 40, maxRequests: 100 });
  lim.check("active-1");
  lim.check("stale-1");
  await sleep(60);
  lim.check("active-1");
  for (let i = 0; i < 4998; i += 1) lim.check(`fill-${i}`);
  assert.equal(lim.buckets.size, 5000);
  lim.check("overflow-1");
  assert.ok(!lim.buckets.has("stale-1"), "bucket stale harus dibuang duluan");
  assert.ok(lim.buckets.has("active-1"), "bucket aktif tertua jangan ikut dibuang");
  assert.ok(lim.buckets.has("overflow-1"));
  lim.check("overflow-2");
  assert.ok(!lim.buckets.has("active-1"), "fallback tetap buang key tertua saat semua aktif");
  assert.ok(lim.buckets.size <= 5001);
});

test("r17: server TRACE/HEAD 405 ber-Allow, Range diabaikan", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "r17-ht-"));
  try {
    await mkdir(path.join(tmp, "v1"), { recursive: true });
    await writeFile(path.join(tmp, "v1", "catalog.json"), JSON.stringify({ generated_at: "x" }));
    const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0, rateLimitPerMinute: 0 });
    try {
      const base = `http://127.0.0.1:${started.port}`;
      // fetch (undici) menolak method TRACE, jadi pakai node:http mentah.
      const rawRequest = (method) =>
        new Promise((resolve, reject) => {
          const req = httpRequest(`${base}/v1/health`, { method }, (res) => {
            res.resume();
            res.on("end", () => resolve(res));
          });
          req.on("error", reject);
          req.end();
        });
      for (const method of ["TRACE", "HEAD"]) {
        const res = await rawRequest(method);
        assert.equal(res.statusCode, 405, method);
        assert.equal(res.headers.allow, "GET, OPTIONS", method);
      }
      const ranged = await fetch(`${base}/v1/health`, { headers: { Range: "bytes=0-10" } });
      assert.equal(ranged.status, 200);
      assert.equal(ranged.headers.get("content-range"), null);
      assert.deepEqual((await ranged.json()).ok, true);
    } finally {
      await new Promise((r) => started.server.close(r));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r17: edge OPTIONS Max-Age dan pesan error selaras server", async () => {
  const opt = await edgeWorker.fetch(new Request("https://w.dev/v1/health", { method: "OPTIONS" }), {});
  assert.equal(opt.status, 204);
  assert.equal(opt.headers.get("Access-Control-Max-Age"), "86400");

  const near = await edgeWorker.fetch(new Request("https://w.dev/v1/schools/nearby?lng=106"), {});
  assert.equal(near.status, 400);
  assert.match((await near.json()).error, /Contoh: \?lat=-6\.3951/);

  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  try {
    const miss = await edgeWorker.fetch(new Request("https://w.dev/v1/schools/20223819"), {});
    assert.equal(miss.status, 404);
    assert.match((await miss.json()).error, /20223819/);
    const zp = await edgeWorker.fetch(new Request("https://w.dev/v1/postal/16411"), {});
    assert.equal(zp.status, 404);
    assert.match((await zp.json()).error, /16411/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("r17: edge subrequest province-wide di bawah limit CF 50", async () => {
  let calls = 0;
  const realFetch = globalThis.fetch;
  const regencies = Array.from({ length: 38 }, (_, i) => ({ code: `c${i}`, province_code: "01" }));
  globalThis.fetch = async (url) => {
    calls += 1;
    const u = String(url);
    if (u.endsWith("/v1/search/manifest.json")) {
      return { ok: true, status: 200, json: async () => ({ regencies }) };
    }
    if (u.includes("/v1/search/regency/")) {
      return { ok: true, status: 200, json: async () => ({ province_code: "01", province_name: "P", regency_code: "x", regency_name: "R", items: [] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  try {
    const res = await edgeWorker.fetch(new Request("https://w.dev/v1/schools?province_code=01&q=sman"), {});
    assert.equal(res.status, 200);
    assert.ok(calls <= 50, `subrequest ${calls} melebihi limit CF 50`);
    assert.ok(calls >= 38, `seharusnya memindai 38 shard, hanya ${calls} call`);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("r17: d.ts mencakup export, field, dan strictDecimal runtime", () => {
  const mjs = fs.readFileSync("src/sdk/iki-api.mjs", "utf8");
  const dts = fs.readFileSync("src/sdk/iki-api.d.ts", "utf8");
  assert.match(mjs, /export function strictDecimal/);
  assert.match(dts, /export function strictDecimal\(value: unknown\): number;/);
  for (const name of ["fetchImpl", "cache", "inflight", "baseUrl", "timeoutMs", "maxCacheEntries"]) {
    assert.match(dts, new RegExp(`\\b${name}\\b`), `field ${name} hilang di d.ts`);
  }
  for (const name of ["IkiApiError", "haversineKm", "createIkiApiClient", "NusaDataError", "NusaDataClient", "createNusaDataClient"]) {
    assert.match(dts, new RegExp(`\\b${name}\\b`), `export ${name} hilang di d.ts`);
  }
  assert.match(dts, /resolveCandidateRegencyCodes\(options\?:/);
});

test("r17: widget connect ulang tidak me-render ulang dan tidak fetch ulang", async () => {
  const picker = new IkiApiRegionPicker();
  let renders = 0;
  const provSel = { innerHTML: "", appendChild() {}, addEventListener() {}, disabled: false };
  const regSel = { innerHTML: "", addEventListener() {}, disabled: true };
  const distSel = { innerHTML: "", addEventListener() {}, disabled: true };
  const els = { prov: provSel, reg: regSel, dist: distSel, st: { textContent: "" } };
  picker.shadowRoot = {
    _html: "",
    set innerHTML(v) { renders += 1; this._html = v; },
    get innerHTML() { return this._html; },
    getElementById: (id) => els[id],
  };
  let provCalls = 0;
  picker.getClient = () => ({
    getProvinces: async () => {
      provCalls += 1;
      return [{ dapodik_code: "01", name: "Jabar" }];
    },
  });
  globalThis.document = { createElement: () => ({ value: "", textContent: "" }) };
  try {
    picker.connectedCallback();
    await sleep(10);
    picker.connectedCallback();
    await sleep(10);
    assert.equal(renders, 1, "render ulang menghapus pilihan pengguna");
    assert.equal(provCalls, 1, "fetch ulang provinsi saat connect ke-2");
  } finally {
    delete globalThis.document;
  }

  const sp = new IkiApiSchoolPicker();
  sp.getAttribute = () => null;
  let renders2 = 0;
  const input = { value: "", placeholder: "", addEventListener() {} };
  sp.shadowRoot = {
    _html: "",
    set innerHTML(v) { renders2 += 1; this._html = v; },
    get innerHTML() { return this._html; },
    getElementById: (id) => (id === "q" ? input : { textContent: "", innerHTML: "" }),
  };
  sp.connectedCallback();
  input.value = "SMAN 1";
  sp.connectedCallback();
  assert.equal(renders2, 1, "render ulang menghapus query terketik");
  assert.equal(input.value, "SMAN 1");
});

test("r17: createIkiApiServer tanpa distDir tetap melempar", () => {
  assert.throws(() => createIkiApiServer({}), /distDir wajib diisi/);
});
