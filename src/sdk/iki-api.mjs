export class IkiApiError extends Error {
  // cause opsional (cermin HttpClientError): bungkus transport/JSON agar
  // stack dan nama error asli tidak hilang saat rethrow bertipe.
  constructor(message, { status = null, url = "", cause = null } = {}) {
    super(message);
    this.name = "IkiApiError";
    this.status = status;
    this.url = url;
    if (cause) this.cause = cause;
  }
}

// Huruf tanpa dekomposisi NFKD (ß, ø, æ, ...) dipetakan eksplisit agar sama
// di JS/Python/PHP; tanpa ini ß hilang di JS tapi jadi "ss" via iconv PHP.
const NORMALIZE_EXTRA = {
  "ß": "ss",
  "æ": "ae",
  "œ": "oe",
  "ø": "o",
  "ł": "l",
  "đ": "d",
  "ð": "d",
  "þ": "th",
  "ı": "i",
  "ŋ": "n",
};

// Regex hot-loop di-hoist ke konstanta modul agar tiap panggil tidak membuat
// objek RegExp baru (pemindaian 561rb baris memanggil normalize tiap item).
// Pola /g aman dipakai ulang di sini karena String.replace selalu mulai dari 0.
const EXTRA_CHAR_RE = /[ßæœøłđðþıŋ]/g;
const COMBINING_MARK_RE = /[\u0300-\u036f]/g;
const NON_ALNUM_RE = /[^a-z0-9]+/g;
const STRICT_DECIMAL_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

// Memo haystack ternormalisasi per item: hay hanya bergantung pada field item
// (bukan query), jadi query ke-2 dan seterusnya atas shard yang sama tidak
// menormalisasi ulang. WeakMap mengikuti umur shard di cache LRU; begitu shard
// dievikt, entrinya terkoleksi GC. Satu cache per komposisi hay agar tidak tabrakan.
const searchHayCache = new WeakMap();
const univHayCache = new WeakMap();
const univProvCache = new WeakMap();
const wilayahHayCache = new WeakMap();
const postalHayCache = new WeakMap();
const villageHayCache = new WeakMap();

function memoHay(cache, item, raw) {
  // Kunci non-objek (item korup null/string) tidak bisa masuk WeakMap:
  // hitung langsung tanpa cache, perilaku sama seperti tanpa memo.
  if (item === null || (typeof item !== "object" && typeof item !== "function")) {
    return normalizeQuery(raw);
  }
  let h = cache.get(item);
  if (h === undefined) {
    h = normalizeQuery(raw);
    cache.set(item, h);
  }
  return h;
}

function normalizeQuery(str) {
  // Urutan NFKD dulu lalu lowercase: dekomposisi kompatibilitas yang
  // menghasilkan kapital (ᴬ menjadi A, ᵑ menjadi ŋ, Ǣ menjadi Æ) harus
  // direndahkan dan dipetakan EXTRA sesudahnya; urutan lama membuangnya.
  return String(str ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(EXTRA_CHAR_RE, (ch) => NORMALIZE_EXTRA[ch])
    .replace(COMBINING_MARK_RE, "")
    .replace(NON_ALNUM_RE, " ")
    .trim();
}

// parseInt awalan dengan fallback eksplisit: 0 adalah nilai valid (lalu di-clamp),
// bukan pemicu fallback seperti operator ||. Selaras _safe_int Python / toInt PHP.
function safeInt(value, fallback) {
  if (typeof value === "number") return Number.isFinite(value) ? Math.trunc(value) : fallback;
  const v = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(v) ? v : fallback;
}

// Desimal ketat untuk lat/lng/radius: heksadesimal ("0x10"), underscore ("1_0")
// dan string kosong ditolak agar selaras Python (float strict) dan PHP (is_numeric).
// Diekspor agar server dan edge memakai satu implementasi (anti drift salinan).
export function strictDecimal(value) {
  if (typeof value === "number") return value;
  if (typeof value === "boolean" || value == null) return NaN;
  const s = String(value).trim();
  if (!STRICT_DECIMAL_RE.test(s)) return NaN;
  return Number(s);
}

function safeFloat(value, fallback) {
  const v = strictDecimal(value);
  return Number.isFinite(v) ? v : fallback;
}

// Bekukan payload cache secara rekursif: pemanggil yang memutasi hasil
// (push/sort/assign) dulu meracuni cache untuk semua pemakai client yang sama
// sekaligus membuat memo hay WeakMap basi (hasil pencarian salah diam-diam).
// Biaya sekali saat insert O(n); baca internal tetap referensi yang sama
// sehingga memo lintas-query tidak mati. useCache:false tetap mutable (milik pemanggil).
function deepFreeze(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  const seen = new Set();
  const rec = (o) => {
    if (o === null || typeof o !== "object" || Object.isFrozen(o) || seen.has(o)) return;
    seen.add(o);
    for (const k of Object.keys(o)) rec(o[k]);
    Object.freeze(o);
  };
  {
    // Kickoff rekursi; blok sendiri agar daftar method runtime (uji d.ts r16
    // yang memindai pemanggilan indent-2) tidak mengira "rec" method publik.
    rec(value);
  }
  return value;
}

// Salin lalu bekukan untuk isi cache: objek milik fetchImpl tidak boleh
// dibekukan in-place (fetchImpl berbagi/memakai-ulang objek akan ikut beku,
// dan jalur useCache:false yang mengembalikan objek asli jadi beku semu).
function freezeCopy(value) {
  if (value === null || typeof value !== "object") return value;
  if (typeof structuredClone === "function") {
    try {
      return deepFreeze(structuredClone(value));
    } catch {
      // Objek eksotik (fungsi/siklus aneh): jatuh ke salinan JSON.
    }
  }
  try {
    return deepFreeze(JSON.parse(JSON.stringify(value)));
  } catch {
    return deepFreeze(value);
  }
}

// Gabung signal pemanggil dengan signal timeout agar keduanya bisa
// membatalkan. AbortSignal.any dipakai bila ada, else penggabung manual
// untuk runtime lama.
function combineSignals(first, second) {
  if (!first) return second;
  if (!second) return first;
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function") {
    return AbortSignal.any([first, second]);
  }
  const ctrl = new AbortController();
  const fire = () => {
    if (!ctrl.signal.aborted) ctrl.abort(first.aborted ? first.reason : second.reason);
  };
  if (first.aborted || second.aborted) {
    fire();
  } else {
    first.addEventListener("abort", fire, { once: true });
    second.addEventListener("abort", fire, { once: true });
  }
  return ctrl.signal;
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function expandSearchItem(item, meta) {
  return {
    npsn: item.n,
    name: item.m,
    stage: item.g,
    status: item.s,
    accreditation: item.a,
    district_code: item.dc,
    district_name: item.dn,
    address: item.ad,
    postal_code: item.pc,
    coordinates:
      item.lt !== null && item.lg !== null ? { lat: item.lt, lng: item.lg } : null,
    stats:
      item.st !== null || item.tc !== null
        ? { students: item.st, teachers: item.tc }
        : null,
    province_code: meta.province_code,
    province_name: meta.province_name,
    regency_code: meta.regency_code,
    regency_name: meta.regency_name,
  };
}

function expandTileItem(item, distanceKm) {
  return {
    npsn: item.n,
    name: item.m,
    stage: item.g,
    status: item.s,
    accreditation: item.a,
    address: item.ad,
    postal_code: item.zp,
    coordinates: { lat: item.lt, lng: item.lg },
    province_code: item.pc,
    province_name: item.pn,
    regency_code: item.rc,
    regency_name: item.rn,
    district_code: item.dc,
    district_name: item.dn,
    distance_km: Number(distanceKm.toFixed(3)),
  };
}

export class IkiApiClient {
  constructor(options = {}) {
    const defaultBase =
      typeof options === "string"
        ? options
        : options.baseUrl || "https://rizuku-v2.github.io/iki-api-id";
    // Kupas SEMUA trailing slash tanpa regex (hindari ReDoS ala CodeQL js/polynomial-redos).
    // "/" -> "" agar fetch "${base}/v1/..." tetap valid; selaras SDK Python/PHP.
    // Pangkas spasi dan buang query/fragment bawaan: "?token=x" menelan path
    // gabungan (".../base?token=x/v1/...") dan "#frag" memotong path di fetch.
    let base = String(defaultBase).trim().split(/[?#]/, 1)[0].trim();
    while (base.endsWith("/")) base = base.slice(0, -1);
    this.baseUrl = base;
    this.fetchImpl = (typeof options === "object" && options.fetchImpl) || globalThis.fetch;
    this.maxCacheEntries =
      typeof options === "object" && Number.isInteger(options.maxCacheEntries)
        ? Math.max(10, options.maxCacheEntries)
        : 120;
    // Batas waktu per request, selaras SDK Python/PHP (15 detik). 0/negatif = tanpa batas.
    this.timeoutMs =
      typeof options === "object" && Number.isFinite(options.timeoutMs)
        ? options.timeoutMs
        : 15000;
    this.cache = new Map();
    this.inflight = new Map();

    if (typeof this.fetchImpl !== "function") {
      throw new Error("fetch API tidak tersedia di runtime ini.");
    }
  }

  clearCache() {
    this.cache.clear();
  }

  // Hasil useCache dibekukan (deepFreeze): mutasi pemanggil melempar TypeError
  // alih-alih meracuni cache/memo. Butuh mutable? structuredClone sendiri atau
  // pakai useCache:false. signal/timeoutMs per-request hanya berlaku saat fetch
  // jaringan (cache-hit dan penumpangan inflight mengabaikannya).
  async fetchJson(relativePath, options = {}) {
    const { useCache = true, signal = null, timeoutMs = null } = options || {};
    const cleanRel = relativePath.startsWith("/") ? relativePath : `/${relativePath}`;
    const url = `${this.baseUrl}${cleanRel}`;

    if (useCache && this.cache.has(url)) {
      const cached = this.cache.get(url);
      this.cache.delete(url);
      this.cache.set(url, cached);
      return cached;
    }

    if (signal?.aborted) {
      throw new IkiApiError(`Request dibatalkan pada ${cleanRel}`, { status: null, url, cause: signal.reason });
    }

    // Anti stampede: request konkuren URL sama menumpang 1 fetch; gagal-tunggal
    // tidak meracuni cache maupun request berikut (penanda dihapus saat settle).
    if (useCache) {
      const ongoing = this.inflight.get(url);
      if (ongoing) return ongoing;
      const task = this.fetchRemote(url, cleanRel, true, { signal, timeoutMs });
      this.inflight.set(url, task);
      const forget = () => {
        if (this.inflight.get(url) === task) this.inflight.delete(url);
      };
      task.then(forget, forget);
      return task;
    }
    return this.fetchRemote(url, cleanRel, false, { signal, timeoutMs });
  }

  async fetchRemote(url, cleanRel, useCache = true, options = {}) {
    const { signal = null, timeoutMs = null } = options || {};
    const fetchFn = this.fetchImpl;
    // timeoutMs per-request menimpa client (null/undefined = pakai client);
    // 0/negatif = tanpa batas, selaras semantik konstruktor.
    const effectiveTimeout = timeoutMs ?? this.timeoutMs;
    const timeout = Number.isFinite(effectiveTimeout) && effectiveTimeout > 0 ? effectiveTimeout : 0;
    const timeoutSignal =
      timeout > 0 && typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(timeout)
        : null;
    const combined = combineSignals(signal || null, timeoutSignal);
    let res;
    try {
      res = await fetchFn(
        url,
        combined
          ? { headers: { Accept: "application/json" }, signal: combined }
          : { headers: { Accept: "application/json" } }
      );
    } catch (err) {
      if (err && (err.name === "AbortError" || err.name === "TimeoutError")) {
        // Batal pemanggil dibedakan dari timeout agar pesan tidak menuduh latensi.
        if (signal?.aborted && !timeoutSignal?.aborted) {
          throw new IkiApiError(`Request dibatalkan pada ${cleanRel}`, { status: null, url, cause: err });
        }
        throw new IkiApiError(`Timeout (${timeout}ms) pada ${cleanRel}`, { status: null, url, cause: err });
      }
      // Selaras SDK Python/PHP: kegagalan transport dibungkus error bertipe,
      // bukan TypeError mentah dari fetch.
      throw new IkiApiError(`Network error pada ${cleanRel}: ${err?.message || err}`, { status: null, url, cause: err });
    }

    if (!res.ok) {
      throw new IkiApiError(`HTTP ${res.status} pada ${cleanRel}`, {
        status: res.status,
        url,
      });
    }

    let data;
    try {
      data = await res.json();
    } catch (err) {
      throw new IkiApiError(`Invalid JSON pada ${cleanRel}: ${err.message}`, { status: res.status, url, cause: err });
    }
    if (useCache) {
      if (this.cache.size >= this.maxCacheEntries) {
        const oldestKey = this.cache.keys().next().value;
        this.cache.delete(oldestKey);
      }
      this.cache.set(url, freezeCopy(data));
      return this.cache.get(url);
    }
    return data;
  }

  getCatalog() {
    return this.fetchJson("/v1/catalog.json");
  }

  getSummary() {
    return this.fetchJson("/v1/summary.json");
  }

  getQualityReport() {
    return this.fetchJson("/v1/quality-report.json");
  }

  getDiffLatest() {
    return this.fetchJson("/v1/diff-latest.json");
  }

  getChangelog() {
    return this.fetchJson("/v1/changelog.json");
  }

  getNationalAnalytics() {
    return this.fetchJson("/v1/analytics/national.json");
  }

  getRankings() {
    return this.fetchJson("/v1/analytics/rankings.json");
  }

  getProvinceAnalytics(provinceCode) {
    if (provinceCode == null || String(provinceCode).trim() === "") throw new Error("provinceCode wajib diisi.");
    return this.fetchJson(
      `/v1/analytics/province/${encodeURIComponent(String(provinceCode).trim())}.json`
    );
  }

  getCrosswalk() {
    return this.fetchJson("/v1/wilayah/crosswalk.json");
  }

  getProvinces(options = {}) {
    const { national = true } = options || {};
    return this.fetchJson(
      national ? "/v1/wilayah/national/provinces.json" : "/v1/wilayah/provinces.json"
    );
  }

  getRegencies(provinceCode, options = {}) {
    const { by = "dapodik" } = options || {};
    if (provinceCode == null || String(provinceCode).trim() === "") {
      return this.fetchJson("/v1/wilayah/national/regencies-all.json");
    }
    const clean = encodeURIComponent(String(provinceCode).trim());
    if (by === "kemendagri" || by === "dagri") {
      return this.fetchJson(`/v1/wilayah/by-dagri/regencies/${clean}.json`);
    }
    return this.fetchJson(`/v1/wilayah/national/regencies/${clean}.json`);
  }

  getDistricts(regencyCode) {
    if (regencyCode == null || String(regencyCode).trim() === "") throw new Error("regencyCode wajib diisi.");
    return this.fetchJson(`/v1/wilayah/districts/${encodeURIComponent(String(regencyCode).trim())}.json`);
  }

  getProvinceGeoJson(kemendagriCode = null) {
    if (kemendagriCode == null || String(kemendagriCode).trim() === "") {
      return this.fetchJson("/v1/geojson/provinces.geojson");
    }
    return this.fetchJson(
      `/v1/geojson/provinsi/${encodeURIComponent(String(kemendagriCode).trim())}.geojson`
    );
  }

  getRegencyGeoJson(provinceKemendagriCode) {
    if (provinceKemendagriCode == null || String(provinceKemendagriCode).trim() === "") throw new Error("provinceKemendagriCode wajib diisi.");
    return this.fetchJson(
      `/v1/geojson/kabupaten/${encodeURIComponent(String(provinceKemendagriCode).trim())}.geojson`
    );
  }

  async getPostalCode(rawPostalCode) {
    const code = String(rawPostalCode ?? "").replace(/\D+/g, "");
    if (code.length !== 5) return null;
    try {
      const shard = await this.fetchJson(`/v1/postal/${code.slice(0, 3)}.json`);
      if (!shard || typeof shard !== "object") return null;
      return shard[code] || null;
    } catch (err) {
      if (err instanceof IkiApiError && err.status === 404) return null;
      throw err;
    }
  }

  async searchPostalCodes(query, options = {}) {
    const { limit = 20 } = options || {};
    const idx = await this.fetchJson("/v1/postal/index.json");
    const q = normalizeQuery(query);
    const maxItems = Math.max(1, Math.min(200, safeInt(limit, 20)));
    const results = [];
    if (!idx || typeof idx !== "object" || !Array.isArray(idx.items)) return results;
    for (const item of idx.items) {
      if (!item || typeof item !== "object") continue;
      const hay = memoHay(
        postalHayCache,
        item,
        `${item.code} ${item.regency_name || ""} ${item.province_name || ""} ${(item.districts || []).join(" ")}`
      );
      if (!q || hay.includes(q)) {
        results.push(item);
        if (results.length >= maxItems) break;
      }
    }
    return results;
  }

  async getSchoolByNpsn(rawNpsn) {
    const npsn = String(rawNpsn ?? "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "");
    if (npsn.length !== 8) return null;

    const p2 = npsn.slice(0, 2);
    const p5 = npsn.slice(0, 5);
    try {
      const shard = await this.fetchJson(`/v1/schools/npsn/${p2}/${p5}.json`);
      if (!shard || typeof shard !== "object") return null;
      const entry = shard[npsn];
      if (!entry) return null;
      // pointer-v2: [province_code, district_code] -> resolve 1 fetch tambahan.
      if (Array.isArray(entry)) {
        const dist = await this.getSchoolsByDistrict(entry[0], entry[1]);
        const list = Array.isArray(dist?.data) ? dist.data : [];
        return list.find((s) => s?.npsn === npsn) || null;
      }
      return entry; // shard lama (full record inline) tetap didukung.
    } catch (err) {
      if (err instanceof IkiApiError && err.status === 404) return null;
      throw err;
    }
  }

  getSchoolsByDistrict(provinceCode, districtCode) {
    return this.fetchJson(
      `/v1/schools/district/${encodeURIComponent(String(provinceCode ?? "").trim())}/${encodeURIComponent(String(districtCode ?? "").trim())}.json`
    );
  }

  getUniversities() {
    return this.fetchJson("/v1/universities/all.json");
  }

  getUniversityProvinces() {
    return this.fetchJson("/v1/universities/provinces.json");
  }

  getUniversitiesByProvince(provinceSlug) {
    return this.fetchJson(`/v1/universities/by-province/${encodeURIComponent(String(provinceSlug).trim())}.json`);
  }

  async getUniversityByCode(rawCode) {
    const code = String(rawCode ?? "").trim();
    if (!code) return null;
    try {
      const mapObj = await this.fetchJson("/v1/universities/by-code.json");
      if (!mapObj || typeof mapObj !== "object") return null;
      // Guard prototype: "__proto__"/"constructor" tanpa hasOwn mengembalikan
      // Object.prototype/fungsi, bukan null, lalu server menjawab 200 semu.
      if (!Object.prototype.hasOwnProperty.call(mapObj, code)) return null;
      return mapObj[code] || null;
    } catch (err) {
      if (err instanceof IkiApiError && err.status === 404) return null;
      throw err;
    }
  }

  getVillageIndex() {
    return this.fetchJson("/v1/wilayah/villages/index.json");
  }

  getVillagesByRegency(regencyKemendagriCode) {
    const code = String(regencyKemendagriCode ?? "").replace(/\D+/g, "");
    if (!code) throw new Error("regencyKemendagriCode wajib diisi.");
    return this.fetchJson(`/v1/wilayah/villages/regency/${encodeURIComponent(code)}.json`);
  }

  async searchVillages(query = "", options = {}) {
    const { regencyCode = "", limit = 50 } = options || {};
    const maxItems = Math.max(1, Math.min(500, safeInt(limit, 50)));
    const qNorm = normalizeQuery(String(query ?? "").slice(0, 500));
    const qTerms = qNorm ? qNorm.split(" ").slice(0, 10) : [];
    const regFilter = String(regencyCode ?? "").replace(/\D+/g, "");
    const regs = [];
    if (regFilter) {
      regs.push(regFilter);
    } else {
      const manifest = await this.fetchJson("/v1/wilayah/national/regencies-all.json").catch(() => []);
      for (const r of Array.isArray(manifest) ? manifest : []) {
        if (r && r.kemendagri_code && regs.length < 12) regs.push(r.kemendagri_code);
      }
    }
    const matched = [];
    // Shard diambil paralel per batch 4 (12 shard = 3xRTT, bukan 12xRTT);
    // pindaian tetap berurutan di dalam batch agar urutan hasil dan early-exit
    // stabil. Batch terakhir bisa mengambil sedikit shard ekstra, wajar demi latensi.
    const VILLAGE_BATCH = 4;
    let done = false;
    for (let i = 0; i < regs.length && !done; i += VILLAGE_BATCH) {
      const batchCodes = regs.slice(i, i + VILLAGE_BATCH);
      const batchShards = await Promise.all(
        batchCodes.map((rc) =>
          this.fetchJson(`/v1/wilayah/villages/regency/${encodeURIComponent(rc)}.json`).catch(() => null)
        )
      );
      for (let b = 0; b < batchCodes.length; b += 1) {
        const rc = batchCodes[b];
        const shard = batchShards[b];
        if (!shard || !Array.isArray(shard.districts)) continue;
        for (const d of shard.districts) {
          // Kecamatan/desa korup (null/string) dilewati; tanpa ini d.villages melempar.
          if (!d || typeof d !== "object") continue;
          for (const v of Array.isArray(d.villages) ? d.villages : []) {
            if (!v || typeof v !== "object") continue;
            if (qTerms.length > 0) {
              const hay = memoHay(villageHayCache, v, `${v.name} ${d.name} ${shard.regency_name || ""}`);
              if (!qTerms.every((term) => hay.includes(term))) continue;
            }
            matched.push({ ...v, district_name: d.name, district_code: d.kemendagri_code, regency_name: shard.regency_name, regency_code: rc });
            if (matched.length >= maxItems) {
              done = true;
              break;
            }
          }
          if (done) break;
        }
        if (done) break;
      }
    }
    return { ok: true, meta: { total: matched.length, limit: maxItems, shards_scanned: regs.length }, data: matched };
  }

  async searchUniversities(query = "", options = {}) {
    const { province = "", limit = 50 } = options || {};
    const maxItems = Math.max(1, Math.min(500, safeInt(limit, 50)));
    const all = await this.getUniversities();
    const qNorm = normalizeQuery(String(query ?? "").slice(0, 500));
    const qTerms = qNorm ? qNorm.split(" ").slice(0, 10) : [];
    const provNorm = normalizeQuery(String(province ?? "").slice(0, 200));
    const items = Array.isArray(all?.data) ? all.data : [];
    const matched = items.filter((u) => {
      if (!u || typeof u !== "object") return false;
      if (provNorm && memoHay(univProvCache, u, u.province_name || "") !== provNorm) return false;
      if (qTerms.length === 0) return true;
      const hay = memoHay(univHayCache, u, `${u.name} ${u.code} ${u.province_name || ""} ${u.regency_name || ""}`);
      return qTerms.every((term) => hay.includes(term));
    });
    return { ok: true, meta: { total: matched.length, limit: maxItems }, data: matched.slice(0, maxItems) };
  }

  async findNearbySchools(options = {}) {
    const { lat, lng, radiusKm = 5, stage = "", status = "", accreditation = "", limit = 30 } = options || {};
    const latNum = strictDecimal(lat);
    const lngNum = strictDecimal(lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      throw new Error("Parameter lat dan lng numerik wajib diisi.");
    }
    const radius = Math.max(0.1, Math.min(100, safeFloat(radiusKm, 5)));
    const maxItems = Math.max(1, Math.min(200, safeInt(limit, 30)));

    const manifest = await this.fetchJson("/v1/geo-index/manifest.json");
    // Manifest null/rusak tidak boleh TypeError; step non-positif/aneh jatuh
    // ke 0.25 selaras PHP (guard <= 0) dan Python.
    const stepRaw = safeFloat(manifest?.step_deg, 0.25);
    const step = stepRaw > 0 ? stepRaw : 0.25;
    const availableTiles = manifest?.tiles || {};

    const latDelta = radius / 111.0;
    const cosLat = Math.max(0.1, Math.cos((latNum * Math.PI) / 180));
    const lngDelta = radius / (111.32 * cosLat);

    const minLatIdx = Math.floor((latNum - latDelta) / step);
    const maxLatIdx = Math.floor((latNum + latDelta) / step);
    const minLngIdx = Math.floor((lngNum - lngDelta) / step);
    const maxLngIdx = Math.floor((lngNum + lngDelta) / step);

    const tileKeys = [];
    for (let la = minLatIdx; la <= maxLatIdx; la += 1) {
      for (let ln = minLngIdx; ln <= maxLngIdx; ln += 1) {
        const key = `${la}_${ln}`;
        if (availableTiles[key]) {
          const cLa = (la + 0.5) * step;
          const cLn = (ln + 0.5) * step;
          const dLat = (cLa - latNum) * 111.0;
          const dLng = (cLn - lngNum) * 111.32 * Math.cos((latNum * Math.PI) / 180);
          tileKeys.push({ key, approx: dLat * dLat + dLng * dLng });
        }
      }
    }
    tileKeys.sort((a, b) => a.approx - b.approx);
    const MAX_TILES_PER_QUERY = 36;
    const tilesTotalAvailable = tileKeys.length;
    const cappedKeys = tileKeys.slice(0, MAX_TILES_PER_QUERY).map((t) => t.key);
    const tilesTruncated = tilesTotalAvailable > cappedKeys.length;

    const tiles = [];
    const TILE_BATCH = 8;
    for (let i = 0; i < cappedKeys.length; i += TILE_BATCH) {
      const batch = cappedKeys.slice(i, i + TILE_BATCH);
      const got = await Promise.all(
        batch.map((k) => this.fetchJson(`/v1/geo-index/tiles/${k}.json`).catch(() => null))
      );
      tiles.push(...got);
    }

    const stageUpper = String(stage ?? "").trim().toUpperCase();
    const statusUpper = String(status ?? "").trim().toUpperCase();
    const accUpper = String(accreditation ?? "").trim().toUpperCase();

    const hits = [];
    for (const tile of tiles) {
      if (!tile || !Array.isArray(tile.items)) continue;
      for (const item of tile.items) {
        // Entri korup (null/string) dilewati; tanpa ini item.g melempar.
        if (!item || typeof item !== "object") continue;
        // Tanpa n/m baris tak beridentitas; dilewati selaras guard PHP/Python.
        if (item.n == null || item.m == null) continue;
        if (stageUpper && String(item.g || "").toUpperCase() !== stageUpper) continue;
        if (statusUpper && String(item.s || "").toUpperCase() !== statusUpper) continue;
        if (accUpper && String(item.a || "").toUpperCase() !== accUpper) continue;

        // Tile korup (lt/lg null/string) dilewati; selaras SDK Python/PHP.
        // Number(null) adalah 0 sehingga cek null eksplisit wajib ada.
        if (item.lt == null || item.lg == null) continue;
        const itemLat = Number(item.lt);
        const itemLng = Number(item.lg);
        if (!Number.isFinite(itemLat) || !Number.isFinite(itemLng)) continue;

        const dist = haversineKm(latNum, lngNum, itemLat, itemLng);
        if (dist <= radius) {
          hits.push(expandTileItem(item, dist));
        }
      }
    }

    // Tiebreak unit-kode deterministik lintas locale ICU; localeCompare tanpa
    // locale bisa mengurut beda antar server untuk NPSN alfanumerik.
    hits.sort((a, b) => a.distance_km - b.distance_km || (a.npsn < b.npsn ? -1 : a.npsn > b.npsn ? 1 : 0));

    return {
      ok: true,
      meta: {
        origin: { lat: latNum, lng: lngNum },
        radius_km: radius,
        total_within_radius: hits.length,
        returned: Math.min(hits.length, maxItems),
        tiles_scanned: tiles.filter(Boolean).length,
        tiles_total_available: tilesTotalAvailable,
        tiles_truncated: tilesTruncated,
      },
      data: hits.slice(0, maxItems),
    };
  }

  async searchWilayah(query, options = {}) {
    const { level = "all", limit = 20 } = options || {};
    const index = await this.fetchJson("/v1/search/wilayah.json");
    // Indeks hilang tetap melempar (paritas Python); hanya bentuk korup
    // yang degradasi ke hasil kosong, bukan TypeError.
    if (!index || typeof index !== "object") return [];
    const q = normalizeQuery(query);
    const maxItems = Math.max(1, Math.min(200, safeInt(limit, 20)));
    const matches = [];

    const checkList = (arr, typeName) => {
      if (!Array.isArray(arr)) return false;
      for (const item of arr) {
        if (!item || typeof item !== "object") continue;
        const haystack = memoHay(wilayahHayCache, item, `${item.n} ${item.ns || ""} ${item.c} ${item.d || ""} ${item.b || ""}`);
        if (!q || haystack.includes(q)) {
          matches.push({
            level: typeName,
            code: item.c,
            kemendagri_code: item.d || null,
            bps_code: item.b || null,
            name: item.n,
            province_code: item.pc || null,
            province_name: item.pn || null,
            regency_code: item.rc || null,
            school_count: item.sc ?? null,
          });
          if (matches.length >= maxItems) return true;
        }
      }
      return false;
    };

    if (level === "all" || level === "province") {
      if (checkList(index.provinces, "province")) return matches;
    }
    if (level === "all" || level === "regency") {
      if (checkList(index.regencies, "regency")) return matches;
    }
    if (level === "all" || level === "district") {
      checkList(index.districts, "district");
    }
    return matches;
  }

  async resolveCandidateRegencyCodes(options = {}) {
    const { q, regencyCode, provinceCode, districtCode = "" } = options || {};
    const rcTrim = regencyCode == null ? "" : String(regencyCode).trim();
    if (rcTrim !== "") return [rcTrim];

    // Kode kecamatan selalu diawali kode kab/kota 6 digit (7260/7260 shard).
    // Tanpa ini, districtCode saja jatuh ke routing nasional 12 shard yang tidak lengkap.
    const distMatch = String(districtCode || "").trim().match(/^(\d{6})-/);
    if (distMatch) return [distMatch[1]];

    const manifest = await this.fetchJson("/v1/search/manifest.json");
    // Manifest hilang tetap melempar (paritas Python); hanya bentuk korup
    // yang degradasi. Entri null disaring selaras guard isinstance Python/PHP.
    const available = (Array.isArray(manifest?.regencies) ? manifest.regencies : []).filter(
      (r) => r && r.code
    );
    const availableSet = new Set(available.map((r) => r.code));

    const pClean = provinceCode == null ? "" : String(provinceCode).trim();
    if (pClean !== "") {
      // Tanpa cap: 1 provinsi terbatas alamiah (maks 38 kab/kota di Jatim),
      // selaras SDK Python/PHP. Cap 12 hanya untuk query nasional tanpa filter.
      return available.filter((r) => r.province_code === pClean).map((r) => r.code);
    }

    if (available.length <= 6) {
      return available.map((r) => r.code);
    }

    // Token >32 karakter tak pernah cocok (kunci shard maks belasan huruf);
    // membuangnya menghindari perbandingan 10KB per kunci saat q raksasa.
    const tokens = normalizeQuery(String(q ?? "").slice(0, 500))
      .split(" ")
      .filter((t) => t.length >= 3 && t.length <= 32 && !/^\d+$/.test(t));

    if (tokens.length > 0) {
      const counts = new Map();
      // Prefix unik diambil paralel: 3 prefix berbeda = 1xRTT, bukan 3xRTT.
      // Skor tetap dihitung dalam urutan token agar peringkat identik serial.
      const wanted = [];
      for (const tok of tokens.slice(0, 3)) {
        const p2 = tok.slice(0, 2);
        if (!wanted.includes(p2)) wanted.push(p2);
      }
      const fetched = await Promise.all(
        wanted.map((p2) => this.fetchJson(`/v1/search/tokens/${p2}.json`).catch(() => null))
      );
      const prefixCache = new Map(wanted.map((p2, i) => [p2, fetched[i]]));
      for (const tok of tokens.slice(0, 3)) {
        const p2 = tok.slice(0, 2);
        // Token ke-2 dengan prefix sama (mis. "sma smk") tetap dicocokkan
        // ke shard yang sudah diambil; tanpa ini suaranya hilang diam-diam.
        const mapObj = prefixCache.get(p2);
        if (!mapObj) continue;
        for (const [k, regs] of Object.entries(mapObj)) {
          if (k.startsWith(tok)) {
            // regs korup (angka/string) dilewati; tanpa guard for..of melempar.
            if (!Array.isArray(regs)) continue;
            for (const rc of regs) {
              if (availableSet.has(rc)) {
                counts.set(rc, (counts.get(rc) || 0) + 1);
              }
            }
          }
        }
      }
      if (counts.size > 0) {
        return Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 12)
          .map(([rc]) => rc);
      }
    }

    return available.slice(0, 12).map((r) => r.code);
  }

  async searchSchools(options = {}) {
    const { q = "", npsn = "", provinceCode = "", regencyCode = "", districtCode = "", stage = "", status = "", accreditation = "", hasCoordinates = false, page = 1, limit = 20 } = options || {};
    const safePage = Math.max(1, safeInt(page, 1));
    const safeLimit = Math.max(1, Math.min(100, safeInt(limit, 20)));

    const cleanNpsn = String(npsn ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
    const qAsNpsn = !cleanNpsn && /^(\d{8}|[A-Z]\d{7})$/i.test(String(q).trim())
      ? String(q).trim().toUpperCase()
      : "";
    const exactNpsn = cleanNpsn.length === 8 ? cleanNpsn : qAsNpsn;

    if (exactNpsn) {
      const one = await this.getSchoolByNpsn(exactNpsn);
      const list = one ? [one] : [];
      return {
        ok: true,
        meta: {
          total: list.length,
          page: 1,
          limit: safeLimit,
          total_pages: list.length ? 1 : 0,
          shards_scanned: 1,
          shards_requested: 1,
          shards_capped: false,
          truncated: false,
        },
        data: list,
      };
    }

    const candidateCodes = await this.resolveCandidateRegencyCodes({
      districtCode,
      q,
      regencyCode,
      provinceCode,
    });
    // Cap 12 hanya untuk nasional tanpa filter (token routing).
    // Query 1 provinsi tidak di-cap: Jatim punya 38 kab/kota dan
    // tetap aman (~570k scan worst-case), selaras SDK Python/PHP.
    const hasProv = provinceCode != null && String(provinceCode).trim() !== "";
    const hasReg = regencyCode != null && String(regencyCode).trim() !== "";
    const MAX_SHARDS_PER_QUERY = hasProv && !hasReg ? Infinity : 12;
    const cappedCodes = candidateCodes.slice(0, MAX_SHARDS_PER_QUERY);
    const shardsCapped = candidateCodes.length > cappedCodes.length;

    const shards = [];
    const SHARD_BATCH = 4;
    for (let i = 0; i < cappedCodes.length; i += SHARD_BATCH) {
      const batch = cappedCodes.slice(i, i + SHARD_BATCH);
      const got = await Promise.all(
        batch.map((code) =>
          this.fetchJson(`/v1/search/regency/${encodeURIComponent(code)}.json`).catch(() => null)
        )
      );
      shards.push(...got);
    }

    // Cap 10 suku pertama: q 10KB ("a " x 5000) tanpa cap berarti 5000
    // includes per item per shard (ratusan juta operasi). Kueri normal <10 kata.
    const qNorm = normalizeQuery(String(q ?? "").slice(0, 500));
    const qTerms = qNorm ? qNorm.split(" ").slice(0, 10) : [];
    const stageUpper = String(stage ?? "").trim().toUpperCase();
    const statusUpper = String(status ?? "").trim().toUpperCase();
    const accUpper = String(accreditation ?? "").trim().toUpperCase();
    const distFilter = String(districtCode ?? "").trim();

    const matched = [];
    const MAX_MATCHED = 5000;
    let truncated = false;

    for (const shard of shards) {
      if (!shard || !Array.isArray(shard.items)) continue;
      for (const item of shard.items) {
        // Guard bentuk di awal: item korup (null/string) membuat item.g melempar.
        if (!item || typeof item !== "object" || item.n == null || item.m == null) continue;
        if (stageUpper && String(item.g || "").toUpperCase() !== stageUpper) continue;
        if (statusUpper && String(item.s || "").toUpperCase() !== statusUpper) continue;
        if (accUpper && String(item.a || "").toUpperCase() !== accUpper) continue;
        if (distFilter && item.dc !== distFilter) continue;
        if (hasCoordinates && (item.lt == null || item.lg == null)) continue;

        if (qTerms.length > 0) {
          const hay = memoHay(searchHayCache, item, `${item.n} ${item.m} ${item.dn || ""} ${item.ad || ""}`);
          let allHit = true;
          for (const term of qTerms) {
            if (!hay.includes(term)) {
              allHit = false;
              break;
            }
          }
          if (!allHit) continue;
        }

        matched.push(expandSearchItem(item, shard));
        if (matched.length >= MAX_MATCHED) {
          truncated = true;
          break;
        }
      }
      if (truncated) break;
    }

    const total = matched.length;
    const totalPages = Math.ceil(total / safeLimit);
    const offset = (safePage - 1) * safeLimit;
    const pageData = matched.slice(offset, offset + safeLimit);

    return {
      ok: true,
      meta: {
        total,
        page: safePage,
        limit: safeLimit,
        total_pages: totalPages,
        shards_scanned: shards.filter(Boolean).length,
        shards_requested: candidateCodes.length,
        shards_capped: shardsCapped,
        truncated,
      },
      data: pageData,
    };
  }
}

export function createIkiApiClient(options = {}) {
  return new IkiApiClient(options);
}

// Kompatibilitas mundur: nama lama sebelum rebrand.
export const NusaDataError = IkiApiError;
export const NusaDataClient = IkiApiClient;
export const createNusaDataClient = createIkiApiClient;
