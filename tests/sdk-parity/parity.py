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

    print(f"\n{len(FAILURES)} gagal" if FAILURES else "\nSemua paritas Python lolos.")
    return 1 if FAILURES else 0


if __name__ == "__main__":
    sys.exit(main())
