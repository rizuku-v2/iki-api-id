import {
  cleanField,
  normalizeAccreditation,
  normalizeAddress,
  normalizeCoordinate,
  normalizeNonNegativeInt,
  normalizeNpsn,
  normalizeSchoolName,
  normalizeStatus,
  normalizeWilayahCode,
  normalizeWilayahName,
} from "../utils/normalizer.js";

export const DEFAULT_SEMESTER_CANDIDATES = Object.freeze([
  "20262",
  "20261",
  "20252",
  "20251",
  "20242",
]);

function isOverseasProvince(provCode, provName) {
  const code = String(provCode || "");
  return (
    code === "350000" ||
    code === "990000" ||
    /luar negeri/i.test(String(provName || ""))
  );
}

export function mapWilayahRow(row, expectedLevel = null) {
  // Elemen null di larik upstream (JSON [null]/[42]) dulu meledak TypeError
  // dan membunuh seluruh fetch; baris non-objek cukup dibuang.
  if (!row || typeof row !== "object") return null;
  const code = normalizeWilayahCode(row.kode_wilayah ?? row.kode);
  if (!code) return null;

  const parentCode = normalizeWilayahCode(row.mst_kode_wilayah ?? row.induk_kode_wilayah);
  const nameRaw = cleanField(row.nama ?? row.nama_wilayah ?? "");
  const name = normalizeWilayahName(nameRaw);
  const level = Number.parseInt(String(row.id_level_wilayah ?? expectedLevel ?? 0), 10) || 0;

  return {
    code,
    parent_code: parentCode,
    level,
    name,
    name_raw: nameRaw,
    is_overseas: level === 1 ? isOverseasProvince(code, name) : false,
    counts: {
      tk: normalizeNonNegativeInt(row.tk),
      kb: normalizeNonNegativeInt(row.kb),
      tpa: normalizeNonNegativeInt(row.tpa),
      sps: normalizeNonNegativeInt(row.sps),
      pkbm: normalizeNonNegativeInt(row.pkbm),
      skb: normalizeNonNegativeInt(row.skb),
      sd: normalizeNonNegativeInt(row.sd),
      smp: normalizeNonNegativeInt(row.smp),
      sma: normalizeNonNegativeInt(row.sma),
      smk: normalizeNonNegativeInt(row.smk),
      slb: normalizeNonNegativeInt(row.slb),
    },
  };
}

export function mapSchoolRow(row, context = {}) {
  if (!row || typeof row !== "object") return null;
  const npsn = normalizeNpsn(row.npsn);
  const rawName = cleanField(row.nama ?? row.sekolah ?? "");
  if (!npsn || !rawName) return null;

  const provinceCode =
    normalizeWilayahCode(row.kode_wilayah_induk_provinsi ?? row.kode_prop ?? context.provinceCode) ||
    null;
  const regencyCode =
    normalizeWilayahCode(row.kode_wilayah_induk_kabupaten ?? row.kode_kab_kota ?? context.regencyCode) ||
    null;
  const districtCode =
    normalizeWilayahCode(row.kode_wilayah_induk_kecamatan ?? row.kode_kec ?? context.districtCode) ||
    null;

  const provinceName = normalizeWilayahName(cleanField(row.induk_provinsi ?? row.propinsi ?? context.provinceName ?? ""));
  const regencyName = normalizeWilayahName(cleanField(row.induk_kabupaten ?? row.kabupaten_kota ?? context.regencyName ?? ""));
  const districtName = normalizeWilayahName(cleanField(row.induk_kecamatan ?? row.kecamatan ?? context.districtName ?? ""));
  const overseas = isOverseasProvince(provinceCode, provinceName);

  const stage = cleanField(row.bentuk_pendidikan ?? row.bentuk ?? "").toUpperCase() || null;
  const status = normalizeStatus(cleanField(row.status_sekolah ?? row.status ?? ""));
  const accreditation = normalizeAccreditation(cleanField(row.akreditasi ?? ""));
  const address = normalizeAddress(cleanField(row.alamat_jalan ?? row.alamat ?? ""));
  const lat = normalizeCoordinate(row.lintang, "lat", { allowGlobal: overseas });
  const lng = normalizeCoordinate(row.bujur, "lng", { allowGlobal: overseas });

  return {
    npsn,
    name: normalizeSchoolName(rawName),
    name_raw: rawName,
    stage,
    status,
    accreditation,
    address,
    coordinates: lat !== null && lng !== null ? { lat, lng } : null,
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
    stats: {
      students: normalizeNonNegativeInt(row.pd),
      teachers: normalizeNonNegativeInt(row.ptk),
      staff: normalizeNonNegativeInt(row.pegawai),
      classrooms: normalizeNonNegativeInt(row.jml_rk),
      study_groups: normalizeNonNegativeInt(row.rombel),
      labs: normalizeNonNegativeInt(row.jml_lab),
      libraries: normalizeNonNegativeInt(row.jml_perpus),
    },
    source: {
      provider: "dapodik-kemendikdasmen",
      semester_id: context.semesterId || null,
      school_id: cleanField(row.sekolah_id || "") || null,
      school_id_encrypted: cleanField(row.sekolah_id_enkrip || "") || null,
      last_sync: cleanField(row.sinkron_terakhir || "") || null,
    },
  };
}

export class DapodikAdapter {
  constructor({ httpClient, baseUrl, candidateUrls = [], semesterId = "auto", logger = null } = {}) {
    if (!httpClient) {
      throw new Error("httpClient wajib diisi untuk DapodikAdapter.");
    }
    this.http = httpClient;
    this.logger = logger;
    this.baseUrl = (baseUrl || candidateUrls[0] || "https://dapo.kemendikdasmen.go.id").replace(
      /\/+$/,
      ""
    );
    this.candidateUrls = candidateUrls.length > 0 ? candidateUrls : [this.baseUrl];
    this.semesterId = semesterId || "auto";
    this.resolved = false;
  }

  buildUrl(endpointPath, params = {}, overrideBaseUrl = this.baseUrl) {
    const url = new URL(endpointPath, `${overrideBaseUrl}/`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  getHeaders(baseUrl = this.baseUrl) {
    return {
      Referer: `${baseUrl}/sp`,
      Origin: baseUrl,
      "X-Requested-With": "XMLHttpRequest",
    };
  }

  async probe({ semesterCandidates = DEFAULT_SEMESTER_CANDIDATES } = {}) {
    const semestersToTry =
      this.semesterId && this.semesterId !== "auto"
        ? [this.semesterId]
        : [...semesterCandidates];

    const attempts = [];

    for (const candidateBase of this.candidateUrls) {
      for (const sem of semestersToTry) {
        const url = this.buildUrl(
          "/rekap/dataSekolah",
          {
            id_level_wilayah: 0,
            kode_wilayah: "000000",
            semester_id: sem,
          },
          candidateBase
        );

        try {
          const payload = await this.http.getJson(url, {
            headers: this.getHeaders(candidateBase),
            maxRetries: 1,
          });
          if (Array.isArray(payload) && payload.length > 0) {
            this.baseUrl = candidateBase;
            this.semesterId = sem;
            this.resolved = true;
            const provinces = payload.map((row) => mapWilayahRow(row, 1)).filter(Boolean);
            return {
              ok: true,
              baseUrl: candidateBase,
              semesterId: sem,
              provinceCount: provinces.length,
              sampleProvince: provinces[0] || null,
              attempts,
            };
          }
          attempts.push({ baseUrl: candidateBase, semesterId: sem, ok: false, reason: "Empty array" });
        } catch (err) {
          attempts.push({
            baseUrl: candidateBase,
            semesterId: sem,
            ok: false,
            reason: err.message,
          });
        }
      }
    }

    return {
      ok: false,
      baseUrl: this.baseUrl,
      semesterId: this.semesterId,
      provinceCount: 0,
      sampleProvince: null,
      attempts,
    };
  }

  async ensureResolved() {
    if (this.resolved) {
      return { baseUrl: this.baseUrl, semesterId: this.semesterId };
    }
    const needsProbe =
      !this.semesterId || this.semesterId === "auto" || this.candidateUrls.length > 1;
    if (!needsProbe) {
      this.resolved = true;
      return { baseUrl: this.baseUrl, semesterId: this.semesterId };
    }
    const probeRes = await this.probe();
    if (!probeRes.ok) {
      const reasons = probeRes.attempts
        .map((a) => `${a.baseUrl} (${a.semesterId}): ${a.reason}`)
        .join("; ");
      throw new Error(`Gagal mendeteksi endpoint/semester aktif Dapodik. Detail: ${reasons}`);
    }
    this.logger?.info(`Endpoint aktif terdeteksi: ${probeRes.baseUrl} (semester=${probeRes.semesterId})`);
    return { baseUrl: probeRes.baseUrl, semesterId: probeRes.semesterId };
  }

  async fetchWilayah(level, parentCode) {
    await this.ensureResolved();
    const url = this.buildUrl("/rekap/dataSekolah", {
      id_level_wilayah: level,
      kode_wilayah: parentCode,
      semester_id: this.semesterId,
    });
    const payload = await this.http.getJson(url, { headers: this.getHeaders() });
    if (!Array.isArray(payload)) {
      throw new Error(`Format respon wilayah tidak valid untuk kode ${parentCode}`);
    }
    return payload.map((row) => mapWilayahRow(row, level + 1)).filter(Boolean);
  }

  async fetchProvinces() {
    return this.fetchWilayah(0, "000000");
  }

  async fetchRegencies(provinceCode) {
    return this.fetchWilayah(1, provinceCode);
  }

  async fetchDistricts(regencyCode) {
    return this.fetchWilayah(2, regencyCode);
  }

  async fetchSchoolsByDistrict(districtCode, context = {}) {
    await this.ensureResolved();
    const url = this.buildUrl("/rekap/progresSP", {
      id_level_wilayah: 3,
      kode_wilayah: districtCode,
      semester_id: this.semesterId,
    });
    const payload = await this.http.getJson(url, { headers: this.getHeaders() });
    if (!Array.isArray(payload)) {
      throw new Error(`Format respon sekolah tidak valid untuk kecamatan ${districtCode}`);
    }
    return payload
      .map((row) =>
        mapSchoolRow(row, {
          ...context,
          districtCode,
          semesterId: this.semesterId,
        })
      )
      .filter(Boolean);
  }
}
