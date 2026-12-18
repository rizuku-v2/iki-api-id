"""Official Zero-Dependency Python Client for IkiApi Open API (GitHub Pages / jsDelivr).

Maintained by RizukiDesz (https://www.rizuku.my.id/) - MIT License.
Compatible with Python 3.9+ using standard library only.
"""

from __future__ import annotations

import copy
import json
import math
import re
import socket
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import OrderedDict
from typing import Any, Callable, Dict, List, Optional


class IkiApiError(Exception):
    def __init__(self, message: str, status: Optional[int] = None, url: str = "") -> None:
        super().__init__(message)
        self.status = status
        self.url = url


_INT_PREFIX_RE = re.compile(r"[+-]?[0-9]+")


def _safe_int(value: Any, default: int) -> int:
    # Selaras parseInt JS: awalan digit dipakai ("10abc" -> 10), bool/None/Inf
    # jatuh ke default. int() mentah melempar OverflowError pada Inf (tak tertangkap
    # kecuali TypeError/ValueError) dan salah memakai True sebagai 1.
    if isinstance(value, bool):
        return default
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value) if math.isfinite(value) else default
    try:
        text = str(value).strip()
    except Exception:
        return default
    match = _INT_PREFIX_RE.match(text)
    if not match:
        return default
    try:
        return int(match.group(0))
    except ValueError:
        return default


def _safe_float(value: Any, default: float) -> float:
    # Garis bawah ("1_0") valid bagi float() tapi ditolak JS Number ketat dan
    # PHP is_numeric; bool juga ditolak agar ketiga SDK searah.
    if isinstance(value, bool):
        return default
    if isinstance(value, str):
        if "_" in value:
            return default
        s = value.strip()
        if not s.isascii():
            return default
        if not re.match(r"^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$", s):
            return default
    try:
        out = float(value)
    except (TypeError, ValueError):
        return default
    return out if math.isfinite(out) else default


# Huruf tanpa dekomposisi NFKD, cermin NORMALIZE_EXTRA JS dan strtr PHP.
_NORMALIZE_EXTRA = {
    "ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "ł": "l",
    "đ": "d", "ð": "d", "þ": "th", "ı": "i", "ŋ": "n",
}
_NORMALIZE_EXTRA_RE = re.compile("[ßæœøłđðþıŋ]")


def _snapshot(data: Any) -> Any:
    # Isolasi cache: pemanggil menerima salinan miliknya sendiri sehingga mutasi
    # tidak meracuni cache (cermin deepFreeze JS; Python tak punya freeze).
    # Gagal deepcopy (fetcher eksotik) kembali ke perilaku lama, bukan crash.
    try:
        return copy.deepcopy(data)
    except Exception:
        return data


def _normalize_query(text: Any) -> str:
    # Urutan NFKD dulu lalu lower, selaras JS r16: huruf modifier (U+1D2C dst)
    # dan ligatur berdiakritik (U+01E2) terbuang bila lower duluan.
    # Hanya None yang jadi string kosong (selaras String(?? "") JS dan ?? PHP);
    # falsy lain (0/False) dulu ikut hilang sehingga norm(0)="" padahal JS "0".
    norm = unicodedata.normalize("NFKD", "" if text is None else str(text))
    raw = norm.lower()
    raw = _NORMALIZE_EXTRA_RE.sub(lambda m: _NORMALIZE_EXTRA[m.group(0)], raw)
    stripped = "".join(ch for ch in raw if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", " ", stripped).strip()


def _code_digits(value: Any) -> str:
    # Float bulat (16432.0 dari JSON angka) dibulatkan dulu; str() mentah
    # menyisakan ".0" menjadi digit palsu ("164320"), selaras JS/PHP.
    if isinstance(value, float) and math.isfinite(value) and value.is_integer():
        value = int(value)
    return re.sub(r"[^0-9]+", "", "" if value is None else str(value))


def _code_alnum_upper(value: Any) -> str:
    if isinstance(value, float) and math.isfinite(value) and value.is_integer():
        value = int(value)
    return re.sub(r"[^A-Z0-9]+", "", ("" if value is None else str(value)).upper())


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2.0) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2.0) ** 2
    )
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


class IkiApiClient:
    def __init__(
        self,
        base_url: str = "https://rizuku-v2.github.io/iki-api-id",
        timeout: float = 15.0,
        max_cache_entries: int = 120,
        fetcher: Optional[Callable[[str], Any]] = None,
    ) -> None:
        # Pangkas spasi dan buang query/fragment bawaan, selaras JS r16.
        cleaned = str(base_url or "").strip().split("?", 1)[0].split("#", 1)[0].strip()
        self.base_url = cleaned.rstrip("/") if cleaned else ""
        self.timeout = timeout
        self.max_cache_entries = max(10, _safe_int(max_cache_entries, 120))
        self._fetcher = fetcher
        self._cache: "OrderedDict[str, Any]" = OrderedDict()

    def clear_cache(self) -> None:
        self._cache.clear()

    def fetch_json(self, relative_path: str, use_cache: bool = True) -> Any:
        clean = relative_path if relative_path.startswith("/") else f"/{relative_path}"
        url = f"{self.base_url}{clean}"

        if use_cache and url in self._cache:
            self._cache.move_to_end(url)
            return _snapshot(self._cache[url])

        if self._fetcher is not None:
            try:
                data = self._fetcher(url)
            except IkiApiError:
                raise
            except Exception as exc:
                # Selaras JS: fetcher kustom yang melempar dibungkus bertipe agar
                # penelusuran shard men-skip, bukan bocor mentah ke pemanggil.
                raise IkiApiError(f"Network error pada {clean}: {exc}", url=url) from exc
        else:
            req = urllib.request.Request(
                url,
                headers={
                    "Accept": "application/json",
                    "User-Agent": "IkiApiPythonSDK/1.2 (+https://github.com/rizuku-v2/iki-api-id)",
                },
            )
            # 0/negatif/aneh = tanpa batas (None), selaras timeoutMs JS dan PHP.
            # timeout=0 mentah berarti non-blocking di urlopen, bukan tanpa batas.
            try:
                timeout_f = float(self.timeout)
            except (TypeError, ValueError):
                timeout_f = 15.0
            timeout_arg = timeout_f if (math.isfinite(timeout_f) and timeout_f > 0) else None
            try:
                with urllib.request.urlopen(req, timeout=timeout_arg) as resp:
                    raw_bytes = resp.read()
                    try:
                        resp_status = int(getattr(resp, "status", 200))
                    except (TypeError, ValueError):
                        resp_status = 200
            except urllib.error.HTTPError as exc:
                raise IkiApiError(f"HTTP {exc.code} pada {clean}", status=exc.code, url=url) from exc
            except (TimeoutError, socket.timeout) as exc:
                raise IkiApiError(f"Timeout ({self.timeout}s) pada {clean}", url=url) from exc
            except urllib.error.URLError as exc:
                raise IkiApiError(f"Network error pada {clean}: {exc.reason}", url=url) from exc
            try:
                data = json.loads(raw_bytes.decode("utf-8"))
            except (json.JSONDecodeError, UnicodeDecodeError) as exc:
                # Selaras JS/PHP: JSON racun = IkiApiError, bukan ValueError mentah.
                raise IkiApiError(f"Invalid JSON pada {clean}: {exc}", status=resp_status, url=url) from exc

        if use_cache:
            if len(self._cache) >= self.max_cache_entries:
                self._cache.popitem(last=False)
            self._cache[url] = data
            return _snapshot(data)
        return data

    def get_catalog(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/catalog.json")

    def get_quality_report(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/quality-report.json")

    def get_national_analytics(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/analytics/national.json")

    def get_province_analytics(self, province_code: str) -> Dict[str, Any]:
        if province_code is None or str(province_code).strip() == "":
            raise IkiApiError("provinceCode wajib diisi.")
        code = urllib.parse.quote(str(province_code).strip(), safe="")
        return self.fetch_json(f"/v1/analytics/province/{code}.json")

    def get_rankings(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/analytics/rankings.json")

    def get_provinces(self, national: bool = True) -> List[Dict[str, Any]]:
        path = "/v1/wilayah/national/provinces.json" if national else "/v1/wilayah/provinces.json"
        return self.fetch_json(path)

    def get_regencies(self, province_code: Optional[str] = None, by: str = "dapodik") -> List[Dict[str, Any]]:
        if province_code is None or str(province_code).strip() == "":
            return self.fetch_json("/v1/wilayah/national/regencies-all.json")
        code = urllib.parse.quote(str(province_code).strip(), safe="")
        if by in ("kemendagri", "dagri"):
            return self.fetch_json(f"/v1/wilayah/by-dagri/regencies/{code}.json")
        return self.fetch_json(f"/v1/wilayah/national/regencies/{code}.json")

    def get_school_by_npsn(self, raw_npsn: str) -> Optional[Dict[str, Any]]:
        npsn = _code_alnum_upper(raw_npsn)
        if len(npsn) != 8:
            return None
        try:
            shard = self.fetch_json(f"/v1/schools/npsn/{npsn[:2]}/{npsn[:5]}.json")
            if not isinstance(shard, dict):
                return None
            entry = shard.get(npsn)
            if not entry:
                return None
            # pointer-v2: [province_code, district_code] -> resolve 1 fetch tambahan.
            if isinstance(entry, list):
                if len(entry) < 2:
                    return None
                dist = self.get_schools_by_district(entry[0], entry[1])
                items = dist.get("data") if isinstance(dist, dict) else None
                for s in items or []:
                    if isinstance(s, dict) and s.get("npsn") == npsn:
                        return s
                return None
            return entry  # shard lama (full record inline) tetap didukung.
        except IkiApiError as exc:
            if exc.status == 404:
                return None
            raise

    def get_postal_code(self, raw_postal: str) -> Optional[Dict[str, Any]]:
        code = _code_digits(raw_postal)
        if len(code) != 5:
            return None
        try:
            shard = self.fetch_json(f"/v1/postal/{code[:3]}.json")
            if not isinstance(shard, dict):
                return None
            return shard.get(code)
        except IkiApiError as exc:
            if exc.status == 404:
                return None
            raise

    def find_nearby_schools(
        self,
        lat: float,
        lng: float,
        radius_km: float = 5.0,
        stage: str = "",
        status: str = "",
        accreditation: str = "",
        limit: int = 30,
    ) -> Dict[str, Any]:
        for v in (lat, lng):
            if isinstance(v, bool):
                raise ValueError("Parameter lat dan lng numerik wajib diisi.")
            if isinstance(v, str):
                s = v.strip()
                if "_" in s or not s.isascii():
                    raise ValueError("Parameter lat dan lng numerik wajib diisi.")
                if not re.match(r"^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$", s):
                    raise ValueError("Parameter lat dan lng numerik wajib diisi.")
        try:
            lat = float(lat)
            lng = float(lng)
        except (TypeError, ValueError):
            raise ValueError("Parameter lat dan lng numerik wajib diisi.")
        if not (math.isfinite(lat) and math.isfinite(lng)):
            raise ValueError("Parameter lat dan lng numerik wajib diisi.")
        radius = max(0.1, min(100.0, _safe_float(radius_km, 5.0)))
        max_items = max(1, min(200, _safe_int(limit, 30)))

        manifest = self.fetch_json("/v1/geo-index/manifest.json")
        if not isinstance(manifest, dict):
            manifest = {}
        step = _safe_float(manifest.get("step_deg") or 0.25, 0.25)
        if step <= 0:
            step = 0.25
        tiles_map = manifest.get("tiles") or {}
        if not isinstance(tiles_map, dict):
            tiles_map = {}

        lat_delta = radius / 111.0
        cos_lat = max(0.1, math.cos(math.radians(lat)))
        lng_delta = radius / (111.32 * cos_lat)

        min_la = math.floor((lat - lat_delta) / step)
        max_la = math.floor((lat + lat_delta) / step)
        min_ln = math.floor((lng - lng_delta) / step)
        max_ln = math.floor((lng + lng_delta) / step)

        cands = []
        for la in range(min_la, max_la + 1):
            for ln in range(min_ln, max_ln + 1):
                key = f"{la}_{ln}"
                if not tiles_map.get(key):
                    continue
                c_la = (la + 0.5) * step
                c_ln = (ln + 0.5) * step
                d_la = (c_la - lat) * 111.0
                d_ln = (c_ln - lng) * 111.32 * math.cos(math.radians(lat))
                cands.append((d_la * d_la + d_ln * d_ln, key))
        cands.sort(key=lambda x: x[0])
        MAX_TILES = 36
        keys = [k for _, k in cands[:MAX_TILES]]
        tiles_truncated = len(cands) > len(keys)

        stage_u = ("" if stage is None else str(stage)).strip().upper()
        status_u = ("" if status is None else str(status)).strip().upper()
        acc_u = ("" if accreditation is None else str(accreditation)).strip().upper()

        hits: List[Dict[str, Any]] = []
        scanned = 0
        for key in keys:
            try:
                tile = self.fetch_json(f"/v1/geo-index/tiles/{key}.json")
            except IkiApiError:
                continue
            if not isinstance(tile, dict):
                continue
            scanned += 1
            items = tile.get("items") or []
            if not isinstance(items, list):
                continue
            for item in items:
                if not isinstance(item, dict):
                    continue
                # Tanpa n/m baris tak beridentitas; dilewati selaras guard PHP
                # (JS ikut; kalau tidak sort npsn None-vs-str melempar).
                if "n" not in item or "m" not in item:
                    continue
                if stage_u and str(item.get("g") or "").upper() != stage_u:
                    continue
                if status_u and str(item.get("s") or "").upper() != status_u:
                    continue
                if acc_u and str(item.get("a") or "").upper() != acc_u:
                    continue
                try:
                    item_lat = float(item["lt"])
                    item_lng = float(item["lg"])
                except (KeyError, TypeError, ValueError):
                    continue
                dist = haversine_km(lat, lng, item_lat, item_lng)
                if dist <= radius:
                    hits.append(
                        {
                            "npsn": item["n"],
                            "name": item["m"],
                            "stage": item.get("g"),
                            "status": item.get("s"),
                            "accreditation": item.get("a"),
                            "address": item.get("ad"),
                            "postal_code": item.get("zp"),
                            "coordinates": {"lat": item["lt"], "lng": item["lg"]},
                            "province_code": item.get("pc"),
                            "province_name": item.get("pn"),
                            "regency_code": item.get("rc"),
                            "regency_name": item.get("rn"),
                            "district_code": item.get("dc"),
                            "district_name": item.get("dn"),
                            "distance_km": round(dist, 3),
                        }
                    )

        hits.sort(key=lambda x: (x["distance_km"], x["npsn"]))
        return {
            "ok": True,
            "meta": {
                "origin": {"lat": lat, "lng": lng},
                "radius_km": radius,
                "total_within_radius": len(hits),
                "returned": min(len(hits), max_items),
                "tiles_scanned": scanned,
                "tiles_total_available": len(cands),
                "tiles_truncated": tiles_truncated,
            },
            "data": hits[:max_items],
        }

    def _resolve_candidate_regency_codes(
        self,
        q: str = "",
        regency_code: str = "",
        province_code: str = "",
        district_code: str = "",
    ) -> List[str]:
        # Cermin resolveCandidateRegencyCodes JS: token routing via shard prefix.
        if regency_code is not None and str(regency_code).strip() != "":
            return [str(regency_code).strip()]
        # Kode kecamatan selalu diawali kode kab/kota 6 digit.
        dist_match = re.match(r"^([0-9]{6})-", ("" if district_code is None else str(district_code)).strip())
        if dist_match:
            return [dist_match.group(1)]
        manifest = self.fetch_json("/v1/search/manifest.json")
        if not isinstance(manifest, dict):
            manifest = {"regencies": []}
        avail = manifest.get("regencies") or []
        avail = [r for r in avail if isinstance(r, dict) and r.get("code")]
        avail_set = {r.get("code") for r in avail}
        if province_code is not None and str(province_code).strip() != "":
            p_clean = str(province_code).strip()
            # Tanpa cap: 1 provinsi terbatas alamiah, selaras JS.
            return [r.get("code") for r in avail if r.get("province_code") == p_clean]
        if len(avail) <= 6:
            return [r.get("code") for r in avail]
        tokens = [t for t in _normalize_query(("" if q is None else str(q))[:500]).split() if 3 <= len(t) <= 32 and not t.isdigit()]
        if tokens:
            counts: Dict[str, int] = {}
            prefix_cache: Dict[str, Any] = {}
            for tok in tokens[:3]:
                p2 = tok[:2]
                if p2 not in prefix_cache:
                    try:
                        prefix_cache[p2] = self.fetch_json(f"/v1/search/tokens/{urllib.parse.quote(p2, safe='')}.json")
                    except Exception:
                        # Prefix shard tidak ditemukan: lanjut ke token berikutnya.
                        prefix_cache[p2] = None
                map_obj = prefix_cache.get(p2)
                if not isinstance(map_obj, dict):
                    continue
                for key, regs in map_obj.items():
                    if str(key).startswith(tok):
                        if not isinstance(regs, list):
                            continue
                        for rc in regs:
                            if rc in avail_set:
                                counts[rc] = counts.get(rc, 0) + 1
            if counts:
                ranked = sorted(counts.items(), key=lambda kv: kv[1], reverse=True)
                return [rc for rc, _ in ranked[:12]]
        return [r.get("code") for r in avail[:12]]

    def search_schools(
        self,
        q: str = "",
        regency_code: str = "",
        province_code: str = "",
        stage: str = "",
        status: str = "",
        accreditation: str = "",
        page: int = 1,
        limit: int = 20,
        district_code: str = "",
        npsn: str = "",
        has_coordinates: bool = False,
    ) -> Dict[str, Any]:
        safe_page = max(1, _safe_int(page, 1))
        safe_limit = max(1, min(100, _safe_int(limit, 20)))

        # Selaras JS: param eksplisit menang bila 8 karakter, else sniff dari q.
        clean_npsn = re.sub(r"[^A-Z0-9]+", "", ("" if npsn is None else str(npsn)).upper())
        q_clean = ("" if q is None else str(q)).strip()
        q_as_npsn = q_clean.upper() if (not clean_npsn and re.match(r"^([0-9]{8}|[A-Z][0-9]{7})$", q_clean, re.I)) else ""
        exact_npsn = clean_npsn if len(clean_npsn) == 8 else q_as_npsn
        if exact_npsn:
            one = self.get_school_by_npsn(exact_npsn)
            items = [one] if one else []
            return {
                "ok": True,
                "meta": {
                    "total": len(items),
                    "page": 1,
                    "limit": safe_limit,
                    "total_pages": 1 if items else 0,
                    "shards_scanned": 1,
                    "shards_requested": 1,
                    "shards_capped": False,
                    "truncated": False,
                },
                "data": items,
            }

        dist_f = ("" if district_code is None else str(district_code)).strip()
        candidate_codes = self._resolve_candidate_regency_codes(
            q=q_clean,
            regency_code=regency_code,
            province_code=province_code,
            district_code=district_code,
        )
        # Cap 12 hanya nasional tanpa filter; 1 provinsi tidak di-cap, selaras JS.
        _has_prov = province_code is not None and str(province_code).strip() != ""
        _has_reg = regency_code is not None and str(regency_code).strip() != ""
        if _has_prov and not _has_reg:
            capped_codes = list(candidate_codes)
        else:
            capped_codes = candidate_codes[:12]
        shards_capped = len(candidate_codes) > len(capped_codes)

        q_terms = _normalize_query(("" if q is None else str(q))[:500]).split()[:10] if q_clean else []
        stage_u = ("" if stage is None else str(stage)).strip().upper()
        status_u = ("" if status is None else str(status)).strip().upper()
        acc_u = ("" if accreditation is None else str(accreditation)).strip().upper()

        matched: List[Dict[str, Any]] = []
        shards_scanned = 0
        truncated = False
        max_matched = 5000
        for rc in capped_codes:
            try:
                shard = self.fetch_json(f"/v1/search/regency/{urllib.parse.quote(str(rc), safe='')}.json")
            except IkiApiError:
                continue
            shards_scanned += 1
            if not isinstance(shard, dict):
                continue
            for item in shard.get("items") or []:
                # Guard bentuk di awal: item korup membuat item.get melempar.
                if not isinstance(item, dict) or "n" not in item or "m" not in item:
                    continue
                if stage_u and str(item.get("g") or "").upper() != stage_u:
                    continue
                if status_u and str(item.get("s") or "").upper() != status_u:
                    continue
                if acc_u and str(item.get("a") or "").upper() != acc_u:
                    continue
                if dist_f and item.get("dc") != dist_f:
                    continue
                if has_coordinates and (item.get("lt") is None or item.get("lg") is None):
                    continue
                if q_terms:
                    hay = _normalize_query(f"{item.get('n','')} {item.get('m','')} {item.get('dn','')} {item.get('ad','')}")
                    if not all(t in hay for t in q_terms):
                        continue
                matched.append(
                    {
                        "npsn": item["n"],
                        "name": item["m"],
                        "stage": item.get("g"),
                        "status": item.get("s"),
                        "accreditation": item.get("a"),
                        "district_code": item.get("dc"),
                        "district_name": item.get("dn"),
                        "address": item.get("ad"),
                        "postal_code": item.get("pc"),
                        "coordinates": {"lat": item.get("lt"), "lng": item.get("lg")}
                        if item.get("lt") is not None and item.get("lg") is not None
                        else None,
                        "stats": {"students": item.get("st"), "teachers": item.get("tc")}
                        if item.get("st") is not None or item.get("tc") is not None
                        else None,
                        "regency_code": shard.get("regency_code"),
                        "regency_name": shard.get("regency_name"),
                        "province_code": shard.get("province_code"),
                        "province_name": shard.get("province_name"),
                    }
                )
                if len(matched) >= max_matched:
                    truncated = True
                    break
            if truncated:
                break

        total = len(matched)
        offset = (safe_page - 1) * safe_limit
        return {
            "ok": True,
            "meta": {
                "total": total,
                "page": safe_page,
                "limit": safe_limit,
                "total_pages": math.ceil(total / safe_limit) if total else 0,
                "shards_scanned": shards_scanned,
                "shards_requested": len(candidate_codes),
                "shards_capped": shards_capped,
                "truncated": truncated,
            },
            "data": matched[offset : offset + safe_limit],
        }

    def get_summary(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/summary.json")

    def get_diff_latest(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/diff-latest.json")

    def get_changelog(self) -> List[Any]:
        return self.fetch_json("/v1/changelog.json")

    def get_crosswalk(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/wilayah/crosswalk.json")

    def get_districts(self, regency_code: str) -> List[Dict[str, Any]]:
        if regency_code is None or str(regency_code).strip() == "":
            raise IkiApiError("regencyCode wajib diisi.")
        code = urllib.parse.quote(str(regency_code).strip(), safe="")
        return self.fetch_json(f"/v1/wilayah/districts/{code}.json")

    def get_province_geojson(self, kemendagri_code: Optional[str] = None) -> Dict[str, Any]:
        if kemendagri_code is None or str(kemendagri_code).strip() == "":
            return self.fetch_json("/v1/geojson/provinces.geojson")
        code = urllib.parse.quote(str(kemendagri_code).strip(), safe="")
        return self.fetch_json(f"/v1/geojson/provinsi/{code}.geojson")

    def get_regency_geojson(self, province_kemendagri_code: str) -> Dict[str, Any]:
        if province_kemendagri_code is None or str(province_kemendagri_code).strip() == "":
            raise IkiApiError("province_kemendagri_code wajib diisi.")
        code = urllib.parse.quote(str(province_kemendagri_code).strip(), safe="")
        return self.fetch_json(f"/v1/geojson/kabupaten/{code}.geojson")

    def get_schools_by_district(self, province_code: str, district_code: str) -> Dict[str, Any]:
        pc = urllib.parse.quote(("" if province_code is None else str(province_code)).strip(), safe="")
        dc = urllib.parse.quote(("" if district_code is None else str(district_code)).strip(), safe="")
        return self.fetch_json(f"/v1/schools/district/{pc}/{dc}.json")

    def get_universities(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/universities/all.json")

    def get_university_provinces(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/universities/provinces.json")

    def get_universities_by_province(self, province_slug: str) -> Dict[str, Any]:
        slug = urllib.parse.quote(str(province_slug).strip(), safe="")
        return self.fetch_json(f"/v1/universities/by-province/{slug}.json")

    def get_university_by_code(self, raw_code: str) -> Optional[Dict[str, Any]]:
        code = ("" if raw_code is None else str(raw_code)).strip()
        if not code:
            return None
        try:
            shard = self.fetch_json("/v1/universities/by-code.json")
            if not isinstance(shard, dict):
                return None
            return shard.get(code)
        except IkiApiError as exc:
            # Hanya 404 yang berarti tidak ada (selaras JS/PHP); galat jaringan
            # dan 500 dulu ikut ditelan menjadi None yang menyesatkan.
            if exc.status == 404:
                return None
            raise

    def search_universities(self, q: str = "", province: str = "", limit: int = 50) -> Dict[str, Any]:
        max_items = max(1, min(500, _safe_int(limit, 50)))
        payload = self.get_universities()
        items = payload.get("data") if isinstance(payload, dict) else []
        if not isinstance(items, list):
            items = []
        _q_str = "" if q is None else str(q)
        q_terms = _normalize_query(_q_str[:500]).split()[:10] if _q_str.strip() else []
        prov_norm = _normalize_query(("" if province is None else str(province))[:200])
        matched = []
        for u in items:
            if not isinstance(u, dict):
                continue
            if prov_norm and _normalize_query(u.get("province_name") or "") != prov_norm:
                continue
            if q_terms:
                # Selaras JS/PHP: regency_name ikut diindeks agar query kab/kota kena.
                hay = _normalize_query(f"{u.get('name','')} {u.get('code','')} {u.get('province_name','')} {u.get('regency_name','')}")
                if not all(term in hay for term in q_terms):
                    continue
            matched.append(u)
        return {"ok": True, "meta": {"total": len(matched), "limit": max_items}, "data": matched[:max_items]}

    def search_wilayah(self, query: str = "", level: str = "all", limit: int = 20) -> List[Dict[str, Any]]:
        index = self.fetch_json("/v1/search/wilayah.json")
        if not isinstance(index, dict):
            return []
        q = _normalize_query(query)
        max_items = max(1, min(200, _safe_int(limit, 20)))
        out: List[Dict[str, Any]] = []

        def _scan(arr: List[Dict[str, Any]], type_name: str) -> bool:
            if not isinstance(arr, list):
                return False
            for item in arr:
                if not isinstance(item, dict):
                    continue
                hay = _normalize_query(f"{item.get('n','')} {item.get('ns','')} {item.get('c','')} {item.get('d','')} {item.get('b','')}")
                if (not q) or (q in hay):
                    out.append({
                        "level": type_name,
                        "code": item.get("c"),
                        "kemendagri_code": item.get("d"),
                        "bps_code": item.get("b"),
                        "name": item.get("n"),
                        "province_code": item.get("pc"),
                        "province_name": item.get("pn"),
                        "regency_code": item.get("rc"),
                        "school_count": item.get("sc"),
                    })
                    if len(out) >= max_items:
                        return True
            return False

        if level in ("all", "province"):
            if _scan(index.get("provinces"), "province"):
                return out
        if level in ("all", "regency"):
            if _scan(index.get("regencies"), "regency"):
                return out
        if level in ("all", "district"):
            _scan(index.get("districts"), "district")
        return out

    def get_village_index(self) -> Dict[str, Any]:
        return self.fetch_json("/v1/wilayah/villages/index.json")

    def get_villages_by_regency(self, regency_code: str) -> Dict[str, Any]:
        code = _code_digits(regency_code)
        if not code:
            raise IkiApiError("regency_code wajib diisi.")
        return self.fetch_json(f"/v1/wilayah/villages/regency/{urllib.parse.quote(code, safe='')}.json")

    def search_villages(self, query: str = "", regency_code: str = "", limit: int = 50) -> Dict[str, Any]:
        max_items = max(1, min(500, _safe_int(limit, 50)))
        _qs = "" if query is None else str(query)
        q_terms = _normalize_query(_qs[:500]).split()[:10] if _qs.strip() else []
        reg_filter = re.sub(r"[^0-9]+", "", "" if regency_code is None else str(regency_code))
        regs: List[str] = []
        if reg_filter:
            regs.append(reg_filter)
        else:
            try:
                manifest = self.fetch_json("/v1/wilayah/national/regencies-all.json")
            except IkiApiError:
                manifest = []
            for r in manifest if isinstance(manifest, list) else []:
                if isinstance(r, dict) and r.get("kemendagri_code") and len(regs) < 12:
                    regs.append(str(r["kemendagri_code"]))
        matched: List[Dict[str, Any]] = []
        for rc in regs:
            try:
                shard = self.fetch_json(f"/v1/wilayah/villages/regency/{urllib.parse.quote(str(rc), safe='')}.json")
            except IkiApiError:
                continue
            if not isinstance(shard, dict) or not isinstance(shard.get("districts"), list):
                continue
            for d in shard["districts"]:
                if not isinstance(d, dict):
                    continue
                villages = d.get("villages") or []
                if not isinstance(villages, list):
                    continue
                for v in villages:
                    if not isinstance(v, dict):
                        continue
                    if q_terms:
                        hay = _normalize_query(f"{v.get('name','')} {d.get('name','')} {shard.get('regency_name','')}")
                        if not all(t in hay for t in q_terms):
                            continue
                    row = dict(v)
                    row.update({
                        "district_name": d.get("name"),
                        "district_code": d.get("kemendagri_code"),
                        "regency_name": shard.get("regency_name"),
                        "regency_code": rc,
                    })
                    matched.append(row)
                    if len(matched) >= max_items:
                        break
                if len(matched) >= max_items:
                    break
            if len(matched) >= max_items:
                break
        return {"ok": True, "meta": {"total": len(matched), "limit": max_items, "shards_scanned": len(regs)}, "data": matched}

    def search_postal_codes(self, query: str = "", limit: int = 20) -> List[Dict[str, Any]]:
        idx = self.fetch_json("/v1/postal/index.json")
        if not isinstance(idx, dict):
            return []
        q = _normalize_query(query)
        max_items = max(1, min(200, _safe_int(limit, 20)))
        out: List[Dict[str, Any]] = []
        items = idx.get("items") or []
        if not isinstance(items, list):
            return []
        for item in items:
            if not isinstance(item, dict):
                continue
            districts = item.get("districts") or []
            if not isinstance(districts, list):
                districts = []
            hay = _normalize_query(f"{item.get('code','')} {item.get('regency_name','')} {item.get('province_name','')} {' '.join(str(x) for x in districts)}")
            if (not q) or (q in hay):
                out.append(item)
                if len(out) >= max_items:
                    break
        return out


# Kompatibilitas mundur: nama lama sebelum rebrand (cermin alias JS/PHP).
NusaDataError = IkiApiError
NusaDataClient = IkiApiClient
