"""Runner paritas Python: vektor yang sama dengan parity.test.js / parity.php.

Pakai: python3 tests/sdk-parity/parity.py   (stdlib saja, exit 1 bila gagal)
"""

import importlib.util
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent

spec = importlib.util.spec_from_file_location("iki_api_sdk", ROOT / "src" / "sdk" / "iki-api.py")
sdk = importlib.util.module_from_spec(spec)
sys.modules["iki_api_sdk"] = sdk
spec.loader.exec_module(sdk)

VECTORS = json.loads((HERE / "vectors.json").read_text(encoding="utf-8"))
FAILURES = []


def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f" ({detail})" if detail and not cond else ""))
    if not cond:
        FAILURES.append(name)


class MockClient(sdk.IkiApiClient):
    def __init__(self, routes):
        super().__init__(base_url="https://uji.local")
        self.routes = routes
        self.seen_urls = []

    def fetch_json(self, relative_path, use_cache=True):
        url = self.base_url + relative_path
        self.seen_urls.append(url)
        for suffix, body in self.routes.items():
            if url.endswith(suffix):
                return body
        raise sdk.IkiApiError(f"HTTP 404 pada {relative_path}", status=404, url=url)


def main():
    for v in VECTORS["haversine"]:
        got = sdk.haversine_km(*v["args"])
        check(f"haversine {v['args']}", abs(got - v["expect"]) <= 1e-6, f"got {got}")

    for v in VECTORS["baseurl"]:
        probe = sdk.IkiApiClient(base_url=v["in"])
        check(f"baseurl {v['in']!r}", probe.base_url == v["expect"], f"got {probe.base_url!r}")
        m = MockClient({"/v1/catalog.json": {}})
        m.base_url = probe.base_url
        m.get_catalog()
        check(f"baseurl-url {v['in']!r}", m.seen_urls == [f"{v['expect']}/v1/catalog.json"], f"got {m.seen_urls}")

    n = VECTORS["npsn"]
    client = MockClient({
        "/v1/schools/npsn/20/20223.json": n["pointer_shard"],
        "/v1/schools/district/020000/026600-kec-beji.json": n["district_shard"],
    })
    res = client.get_school_by_npsn(n["input"])
    check("npsn pointer", (res or {}).get("name") == "SMAN 1 Kota Depok", f"got {res}")
    legacy = MockClient({"/v1/schools/npsn/20/20223.json": n["legacy_shard"]})
    check("npsn legacy", (legacy.get_school_by_npsn(n["input"]) or {}).get("npsn") == n["input"])
    empty = MockClient({})
    for bad in n["invalid"]:
        check(f"npsn invalid {bad!r}", empty.get_school_by_npsn(bad) is None)
    check("npsn missing", empty.get_school_by_npsn(n["missing"]) is None)

    p = VECTORS["postal"]
    pclient = MockClient({f"/v1/postal/{p['prefix']}.json": p["shard"]})
    check("postal", ((pclient.get_postal_code(p["input"]) or {}).get("district")) == "Beji")
    for bad in p["invalid"]:
        check(f"postal invalid {bad!r}", empty.get_postal_code(bad) is None)

    nb = VECTORS["nearby"]
    routes = {"/v1/geo-index/manifest.json": nb["manifest"]}
    for k, tile in nb["tiles"].items():
        routes[f"/v1/geo-index/tiles/{k}.json"] = tile
    out = MockClient(routes).find_nearby_schools(lat=nb["lat"], lng=nb["lng"], radius_km=nb["radius_km"])
    data = out.get("data") or []
    meta = out.get("meta") or {}
    check("nearby within", meta.get("total_within_radius") == nb["expect_within"], f"got {meta}")
    check("nearby first", (data[0].get("npsn") if data else None) == nb["expect_first_npsn"])
    check("nearby dist", (data[0].get("distance_km") if data else None) == nb["expect_first_distance_km"],
          f"got {data[0].get('distance_km') if data else None}")

    gc = MockClient({
        "/v1/schools/npsn/20/20223.json": n["pointer_shard"],
        "/v1/schools/district/020000/026600-kec-beji.json": n["district_shard"],
    })
    gout = gc.search_schools(q="sma", regency_code="026600", page="abc", limit="xyz")
    check("robust page/limit", gout["meta"]["page"] == 1 and gout["meta"]["limit"] == 20, f"got {gout['meta']}")
    try:
        gc.find_nearby_schools(lat="x", lng=float("nan"))
        check("robust lat/lng", False, "tidak raise")
    except ValueError:
        check("robust lat/lng", True)
    # step rusak -> fallback 0.25: kunci tile grid 0.25 untuk Monas r=3 adalah -25_427.
    bad_routes = {"/v1/geo-index/manifest.json": {"step_deg": "rusak", "tiles": {"-25_427": True}}}
    bad_routes["/v1/geo-index/tiles/-25_427.json"] = nb["tiles"]["-13_213"]
    bout = MockClient(bad_routes).find_nearby_schools(lat=nb["lat"], lng=nb["lng"], radius_km="jumbo", limit="banyak")
    check("robust radius/step", (bout.get("meta") or {}).get("total_within_radius") == nb["expect_within"])

    d = VECTORS["district"]
    dclient = MockClient({
        "/v1/search/manifest.json": d["manifest"],
        d["expect_shard"]: d["shard_026600"],
    })
    dres = dclient.search_schools(district_code=d["district_code"])
    check("district total", dres["meta"]["total"] == d["expect_total"], f"got {dres['meta']}")
    check("district npsn", (dres["data"][0].get("npsn") if dres["data"] else None) == d["expect_npsn"])
    check("district shape", (dres["data"][0].get("district_code") if dres["data"] else None) == d["district_code"])
    check("district no-manifest", not any(u.endswith("/v1/search/manifest.json") for u in dclient.seen_urls),
          f"got {dclient.seen_urls}")
    check("district one-shard", [u for u in dclient.seen_urls if "/v1/search/regency/" in u] == [f"https://uji.local{d['expect_shard']}"])
    tres = dclient.search_schools(q=d["terms_query"], regency_code="026600")
    check("district terms", tres["meta"]["total"] == d["expect_terms_total"] and (tres["data"][0].get("npsn") if tres["data"] else None) == d["expect_terms_npsn"])

    g = VECTORS["geo"]
    gclient = MockClient({
        "/v1/geojson/provinces.geojson": g["provinces"],
        "/v1/geojson/provinsi/31.geojson": g["provinsi_31"],
        "/v1/geojson/kabupaten/31.geojson": g["kabupaten_31"],
    })
    check("geo provinces", gclient.get_province_geojson() == g["provinces"])
    check("geo provinsi", gclient.get_province_geojson("31") == g["provinsi_31"])
    check("geo kabupaten", gclient.get_regency_geojson("31") == g["kabupaten_31"])
    try:
        gclient.get_regency_geojson("")
        check("geo wajib", False, "tidak raise")
    except sdk.IkiApiError:
        check("geo wajib", True)

    up = VECTORS["uniprov"]
    uclient = MockClient({
        "/v1/universities/provinces.json": up["provinces"],
        "/v1/universities/by-province/jawa-barat.json": up["by_province"],
    })
    check("uni provinces", uclient.get_university_provinces() == up["provinces"])
    check("uni by-province", uclient.get_universities_by_province("jawa-barat") == up["by_province"])

    v = VECTORS["villages"]
    vclient = MockClient({
        "/v1/wilayah/national/regencies-all.json": v["regencies_all"],
        "/v1/wilayah/villages/regency/3201.json": v["shard_3201"],
    })
    vres = vclient.search_villages(v["query"])
    check("villages total", vres["meta"]["total"] == v["expect_total"], f"got {vres['meta']}")
    check("villages row", (vres["data"][0].get("code") if vres["data"] else None) == v["expect_code"]
          and (vres["data"][0].get("district_name") if vres["data"] else None) == "Cibinong"
          and (vres["data"][0].get("regency_code") if vres["data"] else None) == "3201")

    un = VECTORS["uni"]
    ures = MockClient({"/v1/universities/all.json": un["all"]}).search_universities(q=un["query"], province=un["province"])
    check("uni terms", ures["meta"]["total"] == un["expect_total"] and (ures["data"][0].get("code") if ures["data"] else None) == un["expect_code"],
          f"got {ures['meta']}")

    w = VECTORS["wilayah"]
    wres = MockClient({"/v1/search/wilayah.json": w["index"]}).search_wilayah(w["query"])
    wok = bool(wres) and all(wres[0].get(k) == val for k, val in w["expect"].items())
    check("wilayah shape", wok, f"got {wres[0] if wres else None}")

    c = VECTORS["coords"]
    cclient = MockClient({"/v1/search/regency/026600.json": c["shard"]})
    cres = cclient.search_schools(regency_code="026600")
    check("coords skip-rusak", cres["meta"]["total"] == c["expect_all"], f"got {cres['meta']}")
    gres = cclient.search_schools(regency_code="026600", has_coordinates=True)
    check("coords filter", gres["meta"]["total"] == c["expect_coords"]
          and (gres["data"][0].get("npsn") if gres["data"] else None) == c["expect_coords_npsn"],
          f"got {gres['meta']}")
    nres = MockClient({
        "/v1/schools/npsn/20/20223.json": n["pointer_shard"],
        "/v1/schools/district/020000/026600-kec-beji.json": n["district_shard"],
    }).search_schools(npsn=n["input"])
    check("npsn eksplisit", nres["meta"]["total"] == 1
          and (nres["data"][0].get("npsn") if nres["data"] else None) == n["input"],
          f"got {nres['meta']}")

    # JSON racun + timeout: harus IkiApiError bertipe, bukan ValueError/mentah.
    import urllib.request
    real_urlopen = urllib.request.urlopen

    class _FakeResp:
        def __init__(self, payload: bytes):
            self._payload = payload
        def read(self):
            return self._payload
        def __enter__(self):
            return self
        def __exit__(self, *a):
            return False

    urllib.request.urlopen = lambda req, timeout=None: _FakeResp(b"<html>bukan json</html>")
    try:
        sdk.IkiApiClient(base_url="https://uji.local").fetch_json("/v1/catalog.json", use_cache=False)
        check("json racun bertipe", False, "tidak melempar")
    except sdk.IkiApiError as exc:
        check("json racun bertipe", "Invalid JSON" in str(exc), str(exc)[:80])
    except Exception as exc:  # noqa: BLE001 - justru yang diuji: bukan tipe mentah
        check("json racun bertipe", False, f"tipe mentah {type(exc).__name__}")
    finally:
        urllib.request.urlopen = real_urlopen

    def _boom(req, timeout=None):
        raise TimeoutError("timed out")
    urllib.request.urlopen = _boom
    try:
        sdk.IkiApiClient(base_url="https://uji.local").fetch_json("/v1/catalog.json", use_cache=False)
        check("timeout bertipe", False, "tidak melempar")
    except sdk.IkiApiError as exc:
        check("timeout bertipe", "Timeout" in str(exc), str(exc)[:80])
    except Exception as exc:  # noqa: BLE001
        check("timeout bertipe", False, f"tipe mentah {type(exc).__name__}")
    finally:
        urllib.request.urlopen = real_urlopen

    print(f"\n{len(FAILURES)} gagal" if FAILURES else "\nSemua paritas Python lolos.")
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
