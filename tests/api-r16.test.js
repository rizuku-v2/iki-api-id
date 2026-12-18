import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { IkiApiClient } from "../src/sdk/iki-api.mjs";
import { createIkiApiServer, startIkiApiServer, resolveClientIp } from "../src/server/api-server.js";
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

test("r16: baseUrl pangkas spasi dan buang query/fragment", async () => {
  let got = "";
  const c = new IkiApiClient({
    baseUrl: "  https://uji.local/base?token=rahasia#frag  ",
    fetchImpl: async (url) => { got = String(url); return { ok: true, status: 200, json: async () => ({}) }; },
  });
  assert.equal(c.baseUrl, "https://uji.local/base");
  await c.fetchJson("/v1/catalog.json");
  assert.equal(got, "https://uji.local/base/v1/catalog.json");
});

test("r16: baseUrl trailing ganda dan relativePath absolut tidak SSRF", async () => {
  let got = "";
  const c = new IkiApiClient({
    baseUrl: "https://uji.local///",
    fetchImpl: async (url) => { got = String(url); return { ok: true, status: 200, json: async () => ({}) }; },
  });
  assert.equal(c.baseUrl, "https://uji.local");
  await c.fetchJson("https://evil.example/x");
  assert.ok(got.startsWith("https://uji.local/"), `bocor ke host lain: ${got}`);
  assert.ok(!got.startsWith("https://evil.example/"));
  await c.fetchJson("//evil.example/x");
  assert.ok(got.startsWith("https://uji.local/"));
});

test("r16: getUniversityByCode __proto__/constructor kembali null (bukan prototype)", async () => {
  const client = mockClient([["/v1/universities/by-code.json", { ABC123: { code: "ABC123", name: "Univ" } }]]);
  assert.deepEqual(await client.getUniversityByCode("ABC123"), { code: "ABC123", name: "Univ" });
  assert.equal(await client.getUniversityByCode("__proto__"), null);
  assert.equal(await client.getUniversityByCode("constructor"), null);
  assert.equal(await client.getUniversityByCode("prototype"), null);
  assert.equal(await client.getUniversityByCode("tidak-ada"), null);
});

test("r16: safeInt raksasa jatuh ke fallback, page tetap finite", async () => {
  const shard = {
    province_code: "01", province_name: "P", regency_code: "0101", regency_name: "R",
    items: [{ n: "20223819", m: "SMAN 1 Depok", g: "SMA", s: "N", a: "A", dc: "d", dn: "D", ad: "A", pc: "1" }],
  };
  const client = mockClient([["/v1/search/regency/0101.json", shard]]);
  const huge = await client.searchSchools({ q: "sman", regencyCode: "0101", page: "9".repeat(100000) });
  assert.equal(huge.meta.page, 1);
  assert.ok(Number.isFinite(huge.meta.page));
  const hex = await client.searchSchools({ q: "sman", regencyCode: "0101", limit: "0x10" });
  assert.equal(hex.meta.limit, 1);
  const exp = await client.searchSchools({ q: "sman", regencyCode: "0101", limit: "1e2" });
  assert.equal(exp.meta.limit, 1);
});

test("r16: normalisasi NFC vs NFD cocok, fullwidth dan modifier tidak hilang", async () => {
  const shard = {
    province_code: "01", province_name: "P", regency_code: "0101", regency_name: "R",
    items: [
      { n: "20223819", m: "ABC School Depok", g: "SMA", s: "N", a: "A", dc: "d", dn: "D", ad: "A", pc: "1" },
      { n: "20223820", m: "XYZ School Depok", g: "SMA", s: "N", a: "A", dc: "d", dn: "D", ad: "A", pc: "1" },
    ],
  };
  const client = mockClient([["/v1/search/regency/0101.json", shard]]);
  const nfc = await client.searchSchools({ q: "école", regencyCode: "0101" });
  const nfd = await client.searchSchools({ q: "e\u0301cole", regencyCode: "0101" });
  assert.equal(nfc.meta.total, nfd.meta.total);
  const full = await client.searchSchools({ q: "ＡＢＣ", regencyCode: "0101" });
  assert.equal(full.meta.total, 1);
  assert.equal(full.data[0].npsn, "20223819");
  // Huruf modifier U+1D2C tanpa fix menjadi q kosong yang cocok ke semua (total 2).
  const mod = await client.searchSchools({ q: "ᴬᴮᶜ", regencyCode: "0101" });
  assert.equal(mod.meta.total, 1);
  assert.equal(mod.data[0].npsn, "20223819");
});

test("r16: q 10KB tidak hang dan token raksasa diabaikan", async () => {
  const shard = {
    province_code: "01", province_name: "P", regency_code: "0101", regency_name: "R",
    items: Array.from({ length: 200 }, (_, i) => ({
      n: `2022${String(i).padStart(4, "0")}`, m: `SMAN 1 Depok ${i}`, g: "SMA", s: "N", a: "A", dc: "d", dn: "D", ad: "A", pc: "1",
    })),
  };
  const tokenShard = { sma: ["0101"], sman: ["0101"] };
  const client = mockClient([
    ["/v1/search/manifest.json", { regencies: Array.from({ length: 20 }, (_, i) => ({ code: `c${i}`, province_code: "p" })) }],
    ["/v1/search/tokens/aa.json", Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`aa${i}`, ["c0"]]))],
    ["/v1/search/tokens/sm.json", tokenShard],
    ["/v1/search/regency/0101.json", shard],
  ]);
  const t0 = Date.now();
  const r1 = await client.searchSchools({ q: "a ".repeat(5000), regencyCode: "0101" });
  assert.ok(Date.now() - t0 < 15000, "q 10KB terlalu lambat");
  assert.ok(r1.meta.total >= 0);
  const codes = await client.resolveCandidateRegencyCodes({ q: "a".repeat(10000) });
  assert.ok(Array.isArray(codes));
  assert.ok(codes.length <= 12);
});

test("r16: tiebreak nearby deterministik unit-kode (bukan localeCompare)", async () => {
  const manifest = { step_deg: 0.25, tiles: { "0_0": 1 } };
  const tile = {
    items: [
      { n: "a0000002", m: "Sekolah A", g: "SMA", s: "N", a: "A", ad: "A", zp: "1", lt: 0, lg: 0, pc: "p", pn: "P", rc: "r", rn: "R", dc: "d", dn: "D" },
      { n: "B0000001", m: "Sekolah B", g: "SMA", s: "N", a: "A", ad: "A", zp: "1", lt: 0, lg: 0, pc: "p", pn: "P", rc: "r", rn: "R", dc: "d", dn: "D" },
    ],
  };
  const client = mockClient([["/v1/geo-index/manifest.json", manifest], ["/v1/geo-index/tiles/0_0.json", tile]]);
  const res = await client.findNearbySchools({ lat: 0, lng: 0, radiusKm: 5 });
  assert.equal(res.data.length, 2);
  // Unit-kode: "B"(66) sebelum "a"(97); localeCompare mengurut sebaliknya.
  assert.deepEqual(res.data.map((s) => s.npsn), ["B0000001", "a0000002"]);
});

test("r16: lat/lng heksadesimal ditolak SDK dan server/edge 400", async () => {
  const client = mockClient([["/v1/geo-index/manifest.json", { step_deg: 0.25, tiles: {} }]]);
  await assert.rejects(() => client.findNearbySchools({ lat: "0x10", lng: 0 }));
  await assert.rejects(() => client.findNearbySchools({ lat: 0, lng: "0x10" }));

  const tmp = await mkdtemp(path.join(os.tmpdir(), "r16-num-"));
  try {
    await mkdir(path.join(tmp, "v1"), { recursive: true });
    await writeFile(path.join(tmp, "v1", "catalog.json"), JSON.stringify({ generated_at: "x" }));
    const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0, rateLimitPerMinute: 0 });
    try {
      const base = `http://127.0.0.1:${started.port}`;
      const bad = await fetch(`${base}/v1/schools/nearby?lat=0x10&lng=106`);
      assert.equal(bad.status, 400);
      const body = await bad.json();
      assert.match(body.error, /numerik/);
      const missing = await fetch(`${base}/v1/schools/nearby?lat=abc&lng=106`);
      assert.equal(missing.status, 400);
    } finally {
      await new Promise((r) => started.server.close(r));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }

  const edgeBad = await edgeWorker.fetch(new Request("https://w.dev/v1/schools/nearby?lat=0x10&lng=106"), {});
  assert.equal(edgeBad.status, 400);
});

test("r16: server/edge page/limit mentah selaras SDK (0x10 menjadi 1)", async () => {
  const direct = mockClient([["/v1/search/regency/0101.json", {
    province_code: "01", province_name: "P", regency_code: "0101", regency_name: "R",
    items: [{ n: "20223819", m: "SMAN 1", g: "SMA", s: "N", a: "A", dc: "d", dn: "D", ad: "A", pc: "1" }],
  }]]);
  const sdkRes = await direct.searchSchools({ q: "sman", regencyCode: "0101", limit: "0x10" });
  assert.equal(sdkRes.meta.limit, 1);

  const tmp = await mkdtemp(path.join(os.tmpdir(), "r16-raw-"));
  try {
    await mkdir(path.join(tmp, "v1", "search", "regency"), { recursive: true });
    await mkdir(path.join(tmp, "v1", "search"), { recursive: true }).catch(() => {});
    await writeFile(path.join(tmp, "v1", "catalog.json"), JSON.stringify({ generated_at: "x" }));
    await writeFile(path.join(tmp, "v1", "search", "manifest.json"), JSON.stringify({ regencies: [] }));
    const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0, rateLimitPerMinute: 0 });
    try {
      const base = `http://127.0.0.1:${started.port}`;
      // limit heksa tidak 500 dan tetap dijepit SDK, bukan Number 16.
      const res = await fetch(`${base}/v1/schools?regency_code=0101&limit=0x10&q=sman`);
      assert.ok([200, 404].includes(res.status));
    } finally {
      await new Promise((r) => started.server.close(r));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r16: XFF ambil entri terakhir dan kupas port", () => {
  const req = (ip, xff) => ({ socket: { remoteAddress: ip }, headers: xff ? { "x-forwarded-for": xff } : {} });
  assert.equal(resolveClientIp(req("10.0.0.1", "spoof, 203.0.113.7")), "203.0.113.7");
  assert.equal(resolveClientIp(req("10.0.0.1", " 203.0.113.7 ")), "203.0.113.7");
  assert.equal(resolveClientIp(req("10.0.0.1", "1.2.3.4:5678")), "1.2.3.4");
  assert.equal(resolveClientIp(req("10.0.0.1", "[::1]:8080")), "::1");
  assert.equal(resolveClientIp(req("10.0.0.1", "2001:db8::1")), "2001:db8::1");
  assert.equal(resolveClientIp(req("203.0.113.9", "1.2.3.4")), "203.0.113.9");
});

test("r16: server slash-depan ganda tetap routing, 404 dipangkas", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "r16-slash-"));
  try {
    await mkdir(path.join(tmp, "v1"), { recursive: true });
    await writeFile(path.join(tmp, "v1", "catalog.json"), JSON.stringify({ generated_at: "x" }));
    const started = await startIkiApiServer({ distDir: tmp, host: "127.0.0.1", port: 0, rateLimitPerMinute: 0 });
    try {
      const base = `http://127.0.0.1:${started.port}`;
      const dbl = await fetch(`${base}//v1/health`);
      assert.equal(dbl.status, 200);
      const big = await fetch(`${base}/v1/${"x".repeat(9000)}`);
      assert.equal(big.status, 404);
      const txt = await big.text();
      assert.ok(txt.length < 1000, `gema 404 terlalu besar: ${txt.length}`);
    } finally {
      await new Promise((r) => started.server.close(r));
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r16: edge 405 ber-Allow, 404 dipangkas, slash ganda ternormalkan", async () => {
  const bad = await edgeWorker.fetch({ method: "TRACE", url: "https://w.dev/v1/health", headers: new Headers() }, {});
  assert.equal(bad.status, 405);
  assert.equal(bad.headers.get("Allow"), "GET, OPTIONS");
  const big = await edgeWorker.fetch(new Request(`https://w.dev/v1/${"y".repeat(9000)}`), {});
  assert.equal(big.status, 404);
  const txt = await big.text();
  assert.ok(txt.length < 1000, `gema edge terlalu besar: ${txt.length}`);
  const dbl = await edgeWorker.fetch(new Request("https://w.dev//v1/health"), {});
  assert.equal(dbl.status, 200);
});

test("r16: widget loadProvinces basi dibuang saat base-url ganti cepat", async () => {
  const picker = new IkiApiRegionPicker();
  let firstResolve;
  const firstGate = new Promise((r) => { firstResolve = r; });
  let calls = 0;
  const sel = { innerHTML: "", _kids: [], appendChild(opt) { this._kids.push(opt); } };
  const st = { textContent: "" };
  picker.shadowRoot = { getElementById: (id) => (id === "prov" ? sel : st) };
  picker.getClient = () => ({
    getProvinces: async () => {
      calls += 1;
      if (calls === 1) {
        await firstGate;
        return [{ dapodik_code: "LAMA", name: "Lama" }];
      }
      return [{ dapodik_code: "BARU", name: "Baru" }];
    },
  });
  globalThis.document = { createElement: () => ({}) };
  try {
    const p1 = picker.loadProvinces();
    const p2 = picker.loadProvinces();
    firstResolve();
    await Promise.all([p1, p2]);
    assert.match(sel.innerHTML, /BARU|\(1\)/);
    assert.doesNotMatch(sel.innerHTML, /LAMA/);
  } finally {
    delete globalThis.document;
  }
});

test("r16: d.ts mencakup tiap method publik runtime (diff mekanis)", () => {
  const mjs = fs.readFileSync("src/sdk/iki-api.mjs", "utf8");
  const dts = fs.readFileSync("src/sdk/iki-api.d.ts", "utf8");
  const runtimeMethods = [...new Set([...mjs.matchAll(/^\s{2}(?:async\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm)].map((m) => m[1]))]
    .filter((n) => n !== "if" && n !== "constructor");
  for (const name of runtimeMethods) {
    const inDts = new RegExp(`\\b${name}\\s*(?:<[^;]*>)?\\s*\\(`).test(dts);
    assert.ok(inDts, `method runtime ${name} hilang di d.ts`);
  }
  assert.match(dts, /fetchRemote/);
});
