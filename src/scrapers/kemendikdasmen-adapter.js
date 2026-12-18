import {
  cleanField,
  cleanWhitespace,
  isOverseasProvince,
  normalizeAccreditation,
  normalizeAddress,
  normalizeCoordinate,
  normalizeNonNegativeInt,
  normalizeNpsn,
  normalizeSchoolName,
  normalizeStatus,
  normalizeWilayahCode,
  normalizeWilayahName,
  slugify,
} from "../utils/normalizer.js";

function toBoundedInt(value, min, max, fallback) {
  const num = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof num !== "number" || !Number.isFinite(num) || num < min) return fallback;
  return Math.min(max, Math.floor(num));
}

function cleanNullableText(val) {
  const s = cleanField(val);
  if (!s || s === "-" || s === "0" || s.toLowerCase() === "tidak ada") return null;
  return s;
}

function cleanNullableCodeSegment(val) {
  const s = cleanField(val);
  if (!s || s === "-" || s === "0" || s === "00" || s === "000") return null;
  return s;
}

export function normalizeRegencyMatchKey(rawName) {
  return cleanWhitespace(rawName)
    .toLowerCase()
    .replace(/^(kabupaten|kab\.?|kota)\s+/i, "")
    .replace(/\badm\.?\s+/gi, "")
    .replace(/\bkepulauan\b/gi, "kep")
    .replace(/\bkep\.?\b/gi, "kep")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function titleCaseRegencyQuery(rawQuery) {
  const clean = cleanWhitespace(rawQuery);
  if (!clean) return "";
  return clean
    .split(" ")
    .map((token) => {
      const match = token.match(/^([^A-Za-zÀ-ÿ]*)([A-Za-zÀ-ÿ]+)(.*)$/);
      if (!match) return token;
      return `${match[1]}${match[2].charAt(0).toUpperCase()}${match[2].slice(1).toLowerCase()}${match[3]}`;
    })
    .join(" ");
}

export function deriveRegencyKeyword(portalRegencyName) {
  const clean = cleanWhitespace(portalRegencyName);
  if (!clean) return "";
  const tokens = clean.split(" ").filter(Boolean);
  const prefixTokens = new Set(["kabupaten", "kab", "kota", "adm", "kep"]);
  let idx = 0;
  while (idx < tokens.length) {
    const normalized = tokens[idx].toLowerCase().replace(/\.+$/, "");
    if (prefixTokens.has(normalized)) idx += 1;
    else break;
  }
  const rest = tokens.slice(idx).join(" ");
  return rest || clean;
}

export function buildRegencyQueryCandidates(portalRegencyName) {
  const clean = cleanWhitespace(portalRegencyName);
  if (!clean) return [];

  const candidates = [];
  const add = (val) => {
    const v = cleanWhitespace(val);
    if (v && !candidates.includes(v)) candidates.push(v);
  };

  const skStyle = clean
    .replace(/^Kabupaten\s+Adm\.?\s+Kep\.?\s+/i, "Kab. Kepulauan ")
    .replace(/^Kabupaten\s+/i, "Kab. ")
    .replace(/^Kota\s+Adm\.?\s+/i, "Kota ");
  add(skStyle);

  add(clean.replace(/^Kabupaten\s+/i, "Kab. "));
  add(clean);

  // Upstream `kabupaten_kota` cocok persis kapitalisasi ("Pangkajene Dan Kepulauan"
  // vs "Pangkajene dan Kepulauan" di Portal Data), jadi sertakan varian Title Case generik.
  for (const base of [...candidates]) {
    add(titleCaseRegencyQuery(base));
  }

  return candidates;
}

export function mapPortalDistrict(row) {
  if (!row || typeof row !== "object") return null;
  const code = normalizeWilayahCode(row.kodeWilayah);
  if (!code) return null;
  const level = Number.parseInt(String(row.levelWilayah ?? 0), 10) || 0;
  const parentCode = row.parentKodeWilayah ? normalizeWilayahCode(row.parentKodeWilayah) : null;
  const nameRaw = cleanField(row.namaWilayah || "");
  const name = normalizeWilayahName(nameRaw);

  return {
    code,
    parent_code: parentCode,
    bps_code: cleanField(row.kodeWilayahBps || "") || null,
    level,
    name,
    name_raw: nameRaw,
    slug: cleanField(row.slugNamaWilayah || "") || slugify(name),
    is_overseas: level === 1 ? isOverseasProvince(code, name) : false,
  };
}

export function mapSekolahKitaRow(row, context = {}) {
  if (!row || typeof row !== "object") return null;
  const npsn = normalizeNpsn(row.npsn);
  const rawName = cleanField(row.nama ?? row.sekolah ?? "");
  if (!npsn || !rawName) return null;

  const provinceName = normalizeWilayahName(cleanField(row.provinsi ?? context.provinceName ?? ""));
  const regencyName = normalizeWilayahName(cleanField(row.kabupaten ?? context.regencyName ?? ""));
  const districtName = normalizeWilayahName(cleanField(row.kecamatan ?? context.districtName ?? ""));

  const provinceCode = normalizeWilayahCode(row.kode_provinsi ?? context.provinceCode) || null;
  const regencyCode = normalizeWilayahCode(row.kode_kabupaten ?? context.regencyCode) || null;
  const districtCode =
    normalizeWilayahCode(row.kode_kecamatan ?? context.districtCode) ||
    (regencyCode && districtName ? `${regencyCode}-${slugify(districtName)}` : null);

  const overseas = isOverseasProvince(provinceCode, provinceName);
  const lat = normalizeCoordinate(row.lintang ?? row.lat, "lat", { allowGlobal: overseas });
  const lng = normalizeCoordinate(row.bujur ?? row.lng, "lng", { allowGlobal: overseas });

  const postalCode = cleanField(row.kode_pos || "").replace(/\D+/g, "");
  const primaryPhoto = cleanField(row.path_file || "") || null;

  return {
    npsn,
    name: normalizeSchoolName(rawName),
    name_raw: rawName,
    stage: cleanField(row.bentuk_pendidikan ?? row.bentuk ?? "").toUpperCase() || null,
    status: normalizeStatus(cleanField(row.status_sekolah ?? row.status ?? "")),
    accreditation: normalizeAccreditation(cleanField(row.akreditasi ?? "")),
    address: normalizeAddress(cleanField(row.alamat_jalan ?? row.alamat ?? "")),
    rt: cleanNullableCodeSegment(row.rt),
    rw: cleanNullableCodeSegment(row.rw),
    hamlet: cleanNullableText(row.nama_dusun),
    postal_code: postalCode.length === 5 ? postalCode : null,
    coordinates: lat !== null && lng !== null ? { lat, lng } : null,
    photo_url: primaryPhoto,
    photos: primaryPhoto ? [primaryPhoto] : [],
    region: {
      dapodik: {
        province_code: provinceCode,
        province_name: provinceName || null,
        regency_code: regencyCode,
        regency_name: regencyName || null,
        district_code: districtCode,
        district_name: districtName || null,
      },
    },
    contact: {
      phone: null,
      email: null,
      website: null,
    },
    foundation: {
      id: null,
      name: null,
    },
    curriculum: null,
    schedule: null,
    infrastructure: {
      land_owned_m2: null,
      land_unowned_m2: null,
      electricity_watt: null,
      electricity_source: null,
      internet_primary: null,
      internet_secondary: null,
      feasible_classrooms_pct: null,
    },
    stats: {
      students: null,
      students_male: null,
      students_female: null,
      teachers: null,
      teachers_male: null,
      teachers_female: null,
      study_groups: null,
      student_teacher_ratio: null,
      student_rombel_ratio: null,
      rombel_classroom_ratio: null,
      certified_teachers_pct: null,
      asn_teachers_pct: null,
    },
    source: {
      provider: "sekolah-kita-kemendikdasmen-2027",
      semester_id: null,
      semester_label: null,
      school_id: cleanField(row.sekolah_id || "") || null,
      enriched: false,
    },
  };
}

// Baris seksi detail bisa larik 1-elemen ([{...}]) atau objek tunggal ({...})
// tergantung bentuk respons upstream; keduanya diterima agar merger tak
// diam-diam kosong (dulu objek tunggal dibuang tetapi enriched=true).
function firstDetailRow(value) {
  if (Array.isArray(value)) return value[0] && typeof value[0] === "object" ? value[0] : {};
  if (value && typeof value === "object") return value;
  return {};
}

// Merger enrich: nilai DETAIL menang bila hadir (non-null); bila kosong/rusak,
// nilai dasar dipertahankan. Selalu kembalikan objek BARU (input tak dimutasi);
// koordinat hanya diganti sebagai pasangan utuh (lat+lng) agar tak campur aduk.
export function mergeFullDetailIntoSchool(baseSchool, fullDetailPayload) {
  const data = fullDetailPayload?.data ?? fullDetailPayload ?? {};
  const sp = firstDetailRow(data.sekolah);
  const ptk = firstDetailRow(data.ptk);
  const rasioSiswa = firstDetailRow(data.rasio_siswa);
  const rasioGuru = firstDetailRow(data.rasio_siswa_guru);
  const rasioRk = firstDetailRow(data.rasio_rombel_ruang_kelas);
  const pctGuru = firstDetailRow(data.persentase_guru);
  const pctRk = firstDetailRow(data.persentase_ruang_kelas_layak);
  const kur = firstDetailRow(data.kurikulum);
  const fotoRaw = Array.isArray(data.foto_sekolah) ? data.foto_sekolah : [data.foto_sekolah];
  const fotoList = fotoRaw.map((f) => cleanField(f?.path_file || "")).filter(Boolean);

  const provCode = baseSchool.region?.dapodik?.province_code || null;
  const provName = baseSchool.region?.dapodik?.province_name || sp.provinsi || null;
  const overseas = isOverseasProvince(provCode, provName);

  const lat = normalizeCoordinate(sp.lintang, "lat", { allowGlobal: overseas });
  const lng = normalizeCoordinate(sp.bujur, "lng", { allowGlobal: overseas });
  const coordinates =
    lat !== null && lng !== null ? { lat, lng } : baseSchool.coordinates ?? null;

  const postalRaw = cleanField(sp.kode_pos || "").replace(/\D+/g, "");
  const postalCode = postalRaw.length === 5 ? postalRaw : baseSchool.postal_code ?? null;

  const guruL = normalizeNonNegativeInt(ptk.ptk_guru_l);
  const guruP = normalizeNonNegativeInt(ptk.ptk_guru_p);
  const totalTeachers =
    guruL !== null || guruP !== null ? (guruL ?? 0) + (guruP ?? 0) : baseSchool.stats?.teachers ?? null;

  const mergedPhotos = Array.from(
    new Set([...(baseSchool.photos || []), ...fotoList].filter(Boolean))
  );

  const toNumberOrNull = (v) => {
    if (v === null || v === undefined) return null;
    // Number("   ") === 0 dan Number(true) === 1: tanpa pagar ini rasio kosong
    // upstream (" ") tersimpan sebagai 0 (korup sunyi: 0% vs tak-diketahui).
    if (typeof v === "boolean") return null;
    if (typeof v === "string" && v.trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  return {
    ...baseSchool,
    accreditation: normalizeAccreditation(sp.akreditasi) ?? baseSchool.accreditation ?? null,
    address: normalizeAddress(sp.alamat_jalan) ?? baseSchool.address ?? null,
    rt: cleanNullableCodeSegment(sp.rt) ?? baseSchool.rt ?? null,
    rw: cleanNullableCodeSegment(sp.rw) ?? baseSchool.rw ?? null,
    hamlet: cleanNullableText(sp.nama_dusun) ?? cleanNullableText(baseSchool.hamlet),
    postal_code: postalCode,
    coordinates,
    photo_url: mergedPhotos[0] || baseSchool.photo_url || null,
    photos: mergedPhotos,
    contact: {
      phone: cleanNullableText(sp.nomor_telepon),
      email: cleanNullableText(sp.email)?.toLowerCase() ?? null,
      website: cleanNullableText(sp.website),
    },
    foundation: {
      id: cleanNullableText(sp.yayasan_id),
      name: sp.yayasan ? normalizeSchoolName(cleanField(sp.yayasan)) : null,
    },
    curriculum: cleanNullableText(kur.kurikulum),
    schedule: cleanNullableText(sp.waktu_penyelenggaraan),
    infrastructure: {
      land_owned_m2: normalizeNonNegativeInt(sp.luas_tanah_milik),
      land_unowned_m2: normalizeNonNegativeInt(sp.luas_tanah_bukan_milik),
      electricity_watt: normalizeNonNegativeInt(sp.daya_listrik),
      electricity_source: cleanField(sp.sumber_listrik || "") || null,
      internet_primary: cleanField(sp.akses_internet || "") || null,
      internet_secondary: cleanField(sp.akses_internet_2 || "") || null,
      feasible_classrooms_pct: toNumberOrNull(pctRk.rasio),
    },
    stats: {
      students: normalizeNonNegativeInt(rasioSiswa.jml_pd),
      students_male: normalizeNonNegativeInt(rasioSiswa.jml_pd_l),
      students_female: normalizeNonNegativeInt(rasioSiswa.jml_pd_p),
      teachers: totalTeachers,
      teachers_male: guruL,
      teachers_female: guruP,
      study_groups: normalizeNonNegativeInt(rasioSiswa.jml_rombel),
      student_teacher_ratio: toNumberOrNull(rasioGuru.rasio_siswa_guru),
      student_rombel_ratio: toNumberOrNull(rasioSiswa.rasio_siswa_rombel),
      rombel_classroom_ratio: toNumberOrNull(rasioRk.rasio_rombel_ruang_kelas),
      certified_teachers_pct: toNumberOrNull(pctGuru.persentase_guru_sertifikasi),
      asn_teachers_pct: toNumberOrNull(pctGuru.persentase_guru_ASN),
    },
    source: {
      ...baseSchool.source,
      semester_id: cleanField(sp.semester_id || kur.semester_id || "") || null,
      semester_label: cleanField(sp.semester_keterangan || "") || null,
      enriched: true,
      enriched_at: new Date().toISOString(),
    },
  };
}

export class KemendikdasmenAdapter {
  constructor({
    httpClient,
    sekolahKitaUrl = "https://sekolah.data.kemendikdasmen.go.id",
    portalDataUrl = "https://api.data.belajar.id/data-portal-backend",
    pageSize = 100,
    logger = null,
  } = {}) {
    if (!httpClient) {
      throw new Error("httpClient wajib diisi untuk KemendikdasmenAdapter.");
    }
    this.http = httpClient;
    this.sekolahKitaUrl = sekolahKitaUrl.replace(/\/+$/, "");
    this.portalDataUrl = portalDataUrl.replace(/\/+$/, "");
    this.pageSize = toBoundedInt(pageSize, 1, 100, 100);
    this.logger = logger;
  }

  getPortalHeaders() {
    return {
      Origin: "https://data.kemendikdasmen.go.id",
      Referer: "https://data.kemendikdasmen.go.id/",
    };
  }

  getSekolahKitaHeaders() {
    return {
      Origin: this.sekolahKitaUrl,
      Referer: `${this.sekolahKitaUrl}/sekolah`,
      "Content-Type": "application/json",
    };
  }

  async fetchPortalWilayah() {
    const url = `${this.portalDataUrl}/v2/districts`;
    const payload = await this.http.getJson(url, { headers: this.getPortalHeaders() });
    const rawList = Array.isArray(payload?.districts) ? payload.districts : [];
    const mapped = rawList.map(mapPortalDistrict).filter(Boolean);

    const provinces = mapped.filter((w) => w.level === 1);
    const regencies = mapped.filter((w) => w.level === 2);
    return { provinces, regencies, all: mapped, raw: rawList };
  }

  async fetchProvinceGeoJson() {
    const url = `${this.portalDataUrl}/v2/geojson/provinsi`;
    const payload = await this.http.getJson(url, { headers: this.getPortalHeaders() });
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload?.features)) return payload.features;
    if (Array.isArray(payload?.data)) return payload.data;
    return [];
  }

  async fetchRegencyGeoJson(provinceDapodikCode = null) {
    const url = provinceDapodikCode
      ? `${this.portalDataUrl}/v2/geojson/kabupaten?kode_provinsi=${encodeURIComponent(provinceDapodikCode)}`
      : `${this.portalDataUrl}/v2/geojson/kabupaten`;
    const payload = await this.http.getJson(url, {
      headers: this.getPortalHeaders(),
      maxRetries: 1,
    });
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload?.features)) return payload.features;
    if (Array.isArray(payload?.data)) return payload.data;
    return [];
  }

  async fetchBentukPendidikan() {
    const url = `${this.sekolahKitaUrl}/v1/sekolah-service/referensi/bentuk-pendidikan`;
    const payload = await this.http.getJson(url, { headers: this.getSekolahKitaHeaders() });
    return Array.isArray(payload?.data) ? payload.data : [];
  }

  async searchSchoolsPage({
    page = 0,
    size = this.pageSize,
    keyword = "",
    kabupatenKota = "",
    bentukPendidikan = "",
    statusSekolah = "",
  } = {}) {
    const url = `${this.sekolahKitaUrl}/v1/sekolah-service/sekolah/cari-sekolah`;
    // page/size liar (NaN/negatif/string sampah) dulu lolos mentah ke body
    // (NaN -> null via JSON) sehingga upstream merespons tak terduga.
    const body = {
      page: toBoundedInt(page, 0, Number.MAX_SAFE_INTEGER, 0),
      size: toBoundedInt(size, 1, 100, this.pageSize),
      keyword,
      kabupaten_kota: kabupatenKota,
      bentuk_pendidikan: bentukPendidikan,
      status_sekolah: statusSekolah,
    };

    const payload = await this.http.request(url, {
      method: "POST",
      headers: this.getSekolahKitaHeaders(),
      body: JSON.stringify(body),
      responseType: "json",
    });

    const total = Number.parseInt(String(payload?.total ?? 0), 10) || 0;
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    return { total, rows, raw: payload };
  }

  async searchRegencyFirstPage(portalRegencyName, extraFilters = {}) {
    const candidates = buildRegencyQueryCandidates(portalRegencyName);
    let best = { total: 0, rows: [], queryUsed: candidates[0] || portalRegencyName };

    // Kandidat pertama yang cocok belum tentu ejaan kanonis upstream (mis. "Kota Jakarta
    // Pusat" hanya cocok 1 baris liar sementara "Kota Adm. Jakarta Pusat" yang benar memuat
    // ribuan). Pindai SEMUA kandidat, menangkan total terbesar.
    // Satu kandidat yang gagal transien tidak boleh membunuh kandidat sehat lain.
    let candidateErrors = 0;
    for (const candidate of candidates) {
      let res = null;
      try {
        res = await this.searchSchoolsPage({
          page: 0,
          size: this.pageSize,
          kabupatenKota: candidate,
          ...extraFilters,
        });
      } catch {
        candidateErrors += 1;
        continue;
      }
      if (res.total > best.total || (res.total === best.total && res.rows.length > best.rows.length)) {
        best = { ...res, queryUsed: candidate };
      }
    }
    if (best.total > 0) return best;
    if (candidateErrors === candidates.length && candidates.length > 0) {
      throw new Error(`Semua ${candidates.length} kandidat query kab/kota gagal untuk '${portalRegencyName}'.`);
    }

    // Fallback: ejaan kapitalisasi upstream bisa berbeda total dari Portal Data
    // ("Kab. halmahera Utara" vs "Kab. Halmahera Utara") sehingga semua kandidat persis
    // mengembalikan 0. Temukan ejaan persis upstream lewat pencarian keyword, lalu
    // tanyakan ulang memakai tiap nilai `kabupaten` berbeda yang ditemukan.
    const keyword = deriveRegencyKeyword(portalRegencyName);
    if (keyword) {
      const kabFrequency = new Map();
      for (let page = 0; page < 2; page += 1) {
        let res = null;
        try {
          res = await this.searchSchoolsPage({
            page,
            size: 100,
            keyword,
            ...extraFilters,
          });
        } catch {
          break;
        }
        for (const row of res.rows) {
          const kab = cleanField(row.kabupaten);
          if (kab) kabFrequency.set(kab, (kabFrequency.get(kab) || 0) + 1);
        }
        if (res.rows.length < 100) break;
      }
      const ranked = [...kabFrequency.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([kab]) => kab)
        .slice(0, 5);
      for (const kab of ranked) {
        let res = null;
        try {
          res = await this.searchSchoolsPage({
            page: 0,
            size: this.pageSize,
            kabupatenKota: kab,
            ...extraFilters,
          });
        } catch {
          continue;
        }
        if (res.total > best.total) {
          best = { ...res, queryUsed: kab };
        }
      }
    }
    return best;
  }

  async fetchSchoolFullDetail(schoolUuid) {
    if (!schoolUuid) {
      throw new Error("schoolUuid wajib diisi untuk fetchSchoolFullDetail.");
    }
    const url = `${this.sekolahKitaUrl}/v1/sekolah-service/sekolah/full-detail/${encodeURIComponent(
      schoolUuid
    )}`;
    return this.http.getJson(url, {
      headers: {
        Origin: this.sekolahKitaUrl,
        Referer: `${this.sekolahKitaUrl}/profil-sekolah/${encodeURIComponent(schoolUuid)}`,
      },
    });
  }

  async probe() {
    const started = Date.now();
    try {
      const [wilayah, bentuk, nationalCountRes, depokRes, geoProvinces] = await Promise.all([
        this.fetchPortalWilayah(),
        this.fetchBentukPendidikan(),
        this.searchSchoolsPage({ page: 0, size: 1, keyword: "" }),
        this.searchSchoolsPage({ page: 0, size: 5, kabupatenKota: "Kota Depok" }),
        this.fetchProvinceGeoJson().catch(() => []),
      ]);

      const pickedRow =
        depokRes.rows.find((r) => r.akreditasi === "A") ||
        depokRes.rows[0] ||
        nationalCountRes.rows[0] ||
        null;

      const baseSample = pickedRow ? mapSekolahKitaRow(pickedRow) : null;
      let enrichedSample = baseSample;
      if (baseSample?.source?.school_id) {
        const detailPayload = await this.fetchSchoolFullDetail(baseSample.source.school_id);
        enrichedSample = mergeFullDetailIntoSchool(baseSample, detailPayload);
      }

      return {
        ok: wilayah.provinces.length > 0 && nationalCountRes.total > 0,
        elapsedMs: Date.now() - started,
        portalDataUrl: this.portalDataUrl,
        sekolahKitaUrl: this.sekolahKitaUrl,
        provincesCount: wilayah.provinces.length,
        regenciesCount: wilayah.regencies.length,
        geoProvincesCount: geoProvinces.length,
        bentukCount: bentuk.length,
        totalSchoolsAvailable: nationalCountRes.total,
        depokFilterCount: depokRes.total,
        sampleSchool: enrichedSample,
      };
    } catch (err) {
      // Probe adalah diagnosis: kegagalan jaringan dilaporkan sebagai ok:false
      // (seperti probe Dapodik/PDDikti), bukan lemparan yang men-crash CLI.
      return { ok: false, elapsedMs: Date.now() - started, error: err?.message || String(err) };
    }
  }
}
