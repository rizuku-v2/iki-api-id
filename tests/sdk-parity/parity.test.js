import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { IkiApiClient, IkiApiError, haversineKm } from "../../src/sdk/iki-api.mjs";

const VECTORS = JSON.parse(
  readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "vectors.json"), "utf8")
);

function mockClient(routes, onFetch) {
  return new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async (url) => {
      onFetch?.(String(url));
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

test("paritas: haversine sama di semua SDK", () => {
  for (const v of VECTORS.haversine) {
    const got = haversineKm(...v.args);
    assert.ok(Math.abs(got - v.expect) <= 1e-6, `${v.args} -> ${got}, harap ${v.expect}`);
  }
});

test("paritas: baseUrl kupas trailing slash", async () => {
  for (const v of VECTORS.baseurl) {
    let seen = "";
    const c = new IkiApiClient({
      baseUrl: v.in,
      fetchImpl: async (url) => {
        seen = String(url);
        return { ok: true, status: 200, json: async () => ({}) };
      },
    });
    assert.equal(c.baseUrl, v.expect);
    await c.getCatalog();
    assert.equal(seen, `${v.expect}/v1/catalog.json`);
  }
});

test("paritas: NPSN pointer resolve + legacy + null", async () => {
  const n = VECTORS.npsn;
  const client = mockClient([
    ["/v1/schools/npsn/20/20223.json", n.pointer_shard],
    ["/v1/schools/district/020000/026600-kec-beji.json", n.district_shard],
  ]);
  const res = await client.getSchoolByNpsn(n.input);
  assert.equal(res?.name, "SMAN 1 Kota Depok");

  const legacy = mockClient([["/v1/schools/npsn/20/20223.json", n.legacy_shard]]);
  assert.equal((await legacy.getSchoolByNpsn(n.input))?.npsn, n.input);

  const empty = mockClient([]);
  for (const bad of n.invalid) {
    assert.equal(await empty.getSchoolByNpsn(bad), null, `invalid ${bad}`);
  }
  assert.equal(await empty.getSchoolByNpsn(n.missing), null);
});

test("paritas: lookup kode pos + invalid", async () => {
  const p = VECTORS.postal;
  const client = mockClient([[`/v1/postal/${p.prefix}.json`, p.shard]]);
  assert.equal((await client.getPostalCode(p.input))?.district, "Beji");
  const empty = mockClient([]);
  for (const bad of p.invalid) {
    assert.equal(await empty.getPostalCode(bad), null, `invalid ${bad}`);
  }
});

test("input sampah tidak crash: page/limit/coords fallback aman", async () => {
  const n = VECTORS.npsn;
  const client = mockClient([
    ["/v1/schools/npsn/20/20223.json", n.pointer_shard],
    ["/v1/schools/district/020000/026600-kec-beji.json", n.district_shard],
  ]);
  const res = await client.searchSchools({ q: "sma", regencyCode: "026600", page: "abc", limit: "xyz" });
  assert.equal(res.meta.page, 1);
  assert.equal(res.meta.limit, 20);
  await assert.rejects(() => client.findNearbySchools({ lat: "x", lng: NaN }), /lat dan lng numerik/);

  const nb = VECTORS.nearby;
  // step rusak -> fallback 0.25: kunci tile grid 0.25 untuk Monas r=3 adalah -25_427.
  const routes = [["/v1/geo-index/manifest.json", { step_deg: "rusak", tiles: { "-25_427": true } }]];
  routes.push(["/v1/geo-index/tiles/-25_427.json", nb.tiles["-13_213"]]);
  const res2 = await mockClient(routes).findNearbySchools({ lat: nb.lat, lng: nb.lng, radiusKm: "jumbo", limit: "banyak" });
  assert.equal(res2.meta.total_within_radius, nb.expect_within);
});

test("fetchJson HTML/block page 200 melempar IkiApiError, bukan SyntaxError mentah", async () => {
  const poisoned = new IkiApiClient({
    baseUrl: "https://uji.local",
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    }),
  });
  await assert.rejects(() => poisoned.getCatalog(), (err) => {
    assert.ok(err instanceof IkiApiError);
    assert.match(err.message, /Invalid JSON/);
    assert.equal(err.status, 200);
    return true;
  });
});

test("timeout request selaras Python/PHP (default 15 detik)", async () => {
  const hanging = new IkiApiClient({
    baseUrl: "https://uji.local",
    timeoutMs: 50,
    fetchImpl: (url, init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener("abort", () => {
          const e = new Error("aborted");
          e.name = "AbortError";
          reject(e);
        });
      }),
  });
  await assert.rejects(() => hanging.getCatalog(), (err) => {
    assert.ok(err instanceof IkiApiError);
    assert.match(err.message, /Timeout \(50ms\)/);
    return true;
  });

  let seenInit = null;
  const unbounded = new IkiApiClient({
    baseUrl: "https://uji.local",
    timeoutMs: 0,
    fetchImpl: async (url, init) => {
      seenInit = init;
      return { ok: true, status: 200, json: async () => ({}) };
    },
  });
  await unbounded.getCatalog();
  assert.ok(seenInit && !("signal" in seenInit));
  assert.equal(new IkiApiClient({}).timeoutMs, 15000);
});

test("paritas: districtCode saja turunkan regency (tanpa manifest)", async () => {
  const d = VECTORS.district;
  const seen = [];
  const client = mockClient(
    [
      ["/v1/search/manifest.json", d.manifest],
      [d.expect_shard, d.shard_026600],
    ],
    (url) => seen.push(url)
  );
  const res = await client.searchSchools({ districtCode: d.district_code });
  assert.equal(res.meta.total, d.expect_total);
  assert.equal(res.data[0]?.npsn, d.expect_npsn);
  assert.equal(res.data[0]?.district_code, d.district_code);
  assert.ok(!seen.some((u) => u.endsWith("/v1/search/manifest.json")), "manifest tidak boleh diambil");
  assert.deepEqual(
    seen.filter((u) => u.includes("/v1/search/regency/")),
    [`https://uji.local${d.expect_shard}`]
  );

  const terms = await client.searchSchools({ q: d.terms_query, regencyCode: "026600" });
  assert.equal(terms.meta.total, d.expect_terms_total);
  assert.equal(terms.data[0]?.npsn, d.expect_terms_npsn);
});

test("paritas: geo, kampus, desa, wilayah selaras", async () => {
  const g = VECTORS.geo;
  const geo = mockClient([
    ["/v1/geojson/provinces.geojson", g.provinces],
    ["/v1/geojson/provinsi/31.geojson", g.provinsi_31],
    ["/v1/geojson/kabupaten/31.geojson", g.kabupaten_31],
  ]);
  assert.deepEqual(await geo.getProvinceGeoJson(), g.provinces);
  assert.deepEqual(await geo.getProvinceGeoJson("31"), g.provinsi_31);
  assert.deepEqual(await geo.getRegencyGeoJson("31"), g.kabupaten_31);
  assert.throws(() => geo.getRegencyGeoJson(""), /wajib diisi/);

  const u = VECTORS.uniprov;
  const uni = mockClient([
    ["/v1/universities/provinces.json", u.provinces],
    ["/v1/universities/by-province/jawa-barat.json", u.by_province],
  ]);
  assert.deepEqual(await uni.getUniversityProvinces(), u.provinces);
  assert.deepEqual(await uni.getUniversitiesByProvince("jawa-barat"), u.by_province);

  const v = VECTORS.villages;
  const vil = mockClient([
    ["/v1/wilayah/national/regencies-all.json", v.regencies_all],
    ["/v1/wilayah/villages/regency/3201.json", v.shard_3201],
  ]);
  const vres = await vil.searchVillages(v.query);
  assert.equal(vres.meta.total, v.expect_total);
  assert.equal(vres.data[0]?.code, v.expect_code);
  assert.equal(vres.data[0]?.district_name, "Cibinong");
  assert.equal(vres.data[0]?.regency_code, "3201");

  const un = VECTORS.uni;
  const us = mockClient([["/v1/universities/all.json", un.all]]);
  const ures = await us.searchUniversities(un.query, { province: un.province });
  assert.equal(ures.meta.total, un.expect_total);
  assert.equal(ures.data[0]?.code, un.expect_code);

  const w = VECTORS.wilayah;
  const wc = mockClient([["/v1/search/wilayah.json", w.index]]);
  const wres = await wc.searchWilayah(w.query);
  for (const [k, val] of Object.entries(w.expect)) {
    assert.equal(wres[0]?.[k], val, `wilayah.${k}`);
  }
});

test("token routing: 2 token prefix sama tetap dihitung (1 fetch)", async () => {
  // Token sma/smk/sman TIDAK PERNAH diindeks (stopword builder): pakai token
  // realistis berprefix sama agar fixture mencerminkan shard produksi.
  const seen = [];
  const client = mockClient(
    [
      [
        "/v1/search/manifest.json",
        { regencies: Array.from({ length: 10 }, (_, i) => ({ code: `0${i + 1}0000`, province_code: `0${i + 1}0000` })) },
      ],
      ["/v1/search/tokens/be.json", { bekasi: ["010000"], beji: ["020000"], bekasiraya: ["010000"] }],
    ],
    (url) => seen.push(url)
  );
  const codes = await client.resolveCandidateRegencyCodes({ q: "bekasi beji" });
  assert.deepEqual(codes, ["010000", "020000"]);
  assert.equal(
    seen.filter((u) => u.includes("/v1/search/tokens/")).length,
    1,
    "shard be.json hanya diambil sekali"
  );
});

test("paritas: hasCoordinates + item korup dilewati + npsn eksplisit", async () => {
  const c = VECTORS.coords;
  const client = mockClient([["/v1/search/regency/026600.json", c.shard]]);
  const all = await client.searchSchools({ regencyCode: "026600" });
  assert.equal(all.meta.total, c.expect_all);
  const gps = await client.searchSchools({ regencyCode: "026600", hasCoordinates: true });
  assert.equal(gps.meta.total, c.expect_coords);
  assert.equal(gps.data[0]?.npsn, c.expect_coords_npsn);

  const n = VECTORS.npsn;
  const nclient = mockClient([
    ["/v1/schools/npsn/20/20223.json", n.pointer_shard],
    ["/v1/schools/district/020000/026600-kec-beji.json", n.district_shard],
  ]);
  const exact = await nclient.searchSchools({ npsn: n.input });
  assert.equal(exact.meta.total, 1);
  assert.equal(exact.data[0]?.npsn, n.input);
  assert.equal(exact.meta.truncated, false);
});

test("paritas: nearby wiring + jarak sama", async () => {
  const nb = VECTORS.nearby;
  const routes = [["/v1/geo-index/manifest.json", nb.manifest]];
  for (const [k, tile] of Object.entries(nb.tiles)) {
    routes.push([`/v1/geo-index/tiles/${k}.json`, tile]);
  }
  const res = await mockClient(routes).findNearbySchools({
    lat: nb.lat,
    lng: nb.lng,
    radiusKm: nb.radius_km,
  });
  assert.equal(res.meta.total_within_radius, nb.expect_within);
  assert.equal(res.data[0]?.npsn, nb.expect_first_npsn);
  assert.equal(res.data[0]?.distance_km, nb.expect_first_distance_km);
});
