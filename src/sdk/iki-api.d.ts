export interface Coordinates {
  lat: number;
  lng: number;
}

export interface SchoolSummary {
  npsn: string;
  name: string;
  stage: string | null;
  status: "N" | "S" | null;
  accreditation: string | null;
  address: string | null;
  postal_code: string | null;
  coordinates: Coordinates | null;
  province_code: string | null;
  province_name: string | null;
  regency_code: string | null;
  regency_name: string | null;
  district_code: string | null;
  district_name: string | null;
  stats?: {
    students: number | null;
    teachers: number | null;
  } | null;
}

export interface NearbySchool extends SchoolSummary {
  distance_km: number;
}

export interface SearchSchoolsOptions {
  /** Kueri teks. Angka/digit dinormalisasi via String(); null/undefined sama dengan kosong. */
  q?: string | number | null;
  npsn?: string | number | null;
  provinceCode?: string | number | null;
  regencyCode?: string | number | null;
  districtCode?: string | number | null;
  stage?: string | number | null;
  status?: "N" | "S" | "";
  accreditation?: string | number | null;
  hasCoordinates?: boolean;
  /** 1-based. Non-numerik/NaN/Infinity jatuh ke 1; 0/negatif dijepit 1; string-angka diterima. */
  page?: number | string;
  /** Dijepit 1..100; non-numerik jatuh ke 20; string-angka diterima. */
  limit?: number | string;
}

export interface NearbySchoolsOptions {
  /** Desimal ketat: "0x10"/"1_0"/"" ditolak; string-angka dan angka diterima. */
  lat: number | string;
  lng: number | string;
  /** Dijepit 0.1..100; non-numerik jatuh ke 5. */
  radiusKm?: number | string;
  stage?: string | number | null;
  status?: "N" | "S" | "";
  accreditation?: string | number | null;
  /** Dijepit 1..200; non-numerik jatuh ke 30. */
  limit?: number | string;
}

export interface SearchSchoolsResponse {
  ok: boolean;
  meta: {
    total: number;
    page: number;
    limit: number;
    total_pages: number;
    shards_scanned: number;
    shards_requested: number;
    shards_capped: boolean;
    truncated: boolean;
  };
  data: SchoolSummary[];
}

export interface NearbySchoolsResponse {
  ok: boolean;
  meta: {
    origin: Coordinates;
    radius_km: number;
    total_within_radius: number;
    returned: number;
    tiles_scanned: number;
    tiles_total_available: number;
    tiles_truncated: boolean;
  };
  data: NearbySchool[];
}

export interface UniversityRecord {
  code: string;
  name: string;
  type: string | null;
  status: string | null;
  accreditation: string | null;
  address: string | null;
  province_name: string | null;
  regency_name: string | null;
  website: string | null;
}

export interface UniversitiesResponse {
  generated_at: string;
  origin: string;
  total: number;
  data: UniversityRecord[];
}

export interface UniversityProvinceEntry {
  province_name: string;
  slug: string;
  total: number;
}

export interface SearchUniversitiesResponse {
  ok: boolean;
  meta: {
    total: number;
    limit: number;
  };
  data: UniversityRecord[];
}

export interface VillageRecord {
  code: string;
  name: string;
  district_name?: string;
  district_code?: string | null;
  regency_name?: string | null;
  regency_code?: string | null;
}

export interface SearchVillagesResponse {
  ok: boolean;
  meta: {
    total: number;
    limit: number;
    shards_scanned: number;
  };
  data: VillageRecord[];
}

// Cermin shard nyata v1/postal/{p3}.json (getPostalCode passthrough mentah).
export interface PostalCodeRecord {
  code: string;
  total_schools: number;
  province_name: string | null;
  regency_name: string | null;
  districts: string[];
  sample_schools: Array<{
    npsn: string;
    name: string;
    stage: string | null;
  }>;
}

/**
 * Galat transport/decode bertipe. status null untuk timeout/batal/jaringan;
 * url selalu terisi shard yang gagal; cause membawa AbortError/TimeoutError/
 * TypeError/SyntaxError asli. Validasi param melempar Error biasa (bukan ini).
 */
export class IkiApiError extends Error {
  status: number | null;
  url: string;
  constructor(message?: string, options?: { status?: number | null; url?: string; cause?: unknown });
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number;

/**
 * Desimal ketat bersama (dipakai server dan edge agar tidak drift salinan).
 * Angka dikembalikan apa adanya; boolean/null/undefined, string kosong,
 * heksadesimal, underscore, dan bentuk non-desimal mengembalikan NaN.
 */
export function strictDecimal(value: unknown): number;

export interface IkiApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  maxCacheEntries?: number;
  /** Batas waktu per request dalam ms. 0 atau negatif berarti tanpa batas. Default 15000. */
  timeoutMs?: number;
}

export class IkiApiClient {
  baseUrl: string;
  timeoutMs: number;
  maxCacheEntries: number;
  fetchImpl: typeof fetch;
  cache: Map<string, any>;
  inflight: Map<string, Promise<any>>;
  /**
   * Hasil useCache dibekukan rekursif (Object.freeze): mutasi melempar TypeError
   * alih-alih meracuni cache. Clone sendiri bila butuh mutable, atau useCache:false.
   * signal/timeoutMs per-request hanya berlaku saat fetch jaringan.
   * Melempar IkiApiError (status/url/cause terisi) untuk HTTP gagal dan JSON racun.
   */
  fetchJson<T = any>(relativePath: string, options?: { useCache?: boolean; signal?: AbortSignal | null; timeoutMs?: number | null } | null): Promise<T>;
  /** Sama dengan fetchJson tetapi untuk URL absolut. Melempar IkiApiError. */
  fetchRemote<T = any>(url: string, cleanRel: string, useCache?: boolean, options?: { signal?: AbortSignal | null; timeoutMs?: number | null } | null): Promise<T>;
  /** Token routing shard. Melempar IkiApiError bila manifest hilang; null options sama dengan default. */
  resolveCandidateRegencyCodes(options?: { q?: string | number | null; regencyCode?: string | number | null; provinceCode?: string | number | null; districtCode?: string | number | null } | null): Promise<string[]>;
  constructor(options?: string | IkiApiClientOptions);
  clearCache(): void;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getCatalog(): Promise<Record<string, unknown>>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getSummary(): Promise<Record<string, unknown>>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getQualityReport(): Promise<Record<string, unknown>>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getDiffLatest(): Promise<Record<string, unknown>>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getChangelog(): Promise<Array<Record<string, unknown>>>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getNationalAnalytics(): Promise<Record<string, unknown>>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getRankings(): Promise<Record<string, unknown>>;
  /** Melempar Error bila kode kosong/spasi; IkiApiError bila shard hilang. */
  getProvinceAnalytics(provinceCode: string | number): Promise<Record<string, unknown>>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getCrosswalk(): Promise<Record<string, unknown>>;
  getProvinces(options?: { national?: boolean } | null): Promise<Array<Record<string, unknown>>>;
  /** Kode kosong/null/spasi mengembalikan indeks nasional. Melempar IkiApiError bila shard hilang. */
  getRegencies(provinceCode?: string | number | null, options?: { by?: "dapodik" | "kemendagri" | "dagri" } | null): Promise<Array<Record<string, unknown>>>;
  /** Melempar Error bila kode kosong/spasi/null; IkiApiError (404) bila shard hilang. */
  getDistricts(regencyCode: string | number): Promise<Array<Record<string, unknown>>>;
  /** Tanpa kode mengembalikan geojson nasional. Melempar IkiApiError bila shard hilang. */
  getProvinceGeoJson(kemendagriCode?: string | number | null): Promise<Record<string, unknown>>;
  /** Melempar Error bila kode kosong/spasi/null; IkiApiError bila shard hilang. */
  getRegencyGeoJson(provinceKemendagriCode: string | number): Promise<Record<string, unknown>>;
  /** Null bila format salah (bukan 5 digit) atau shard 404; melempar IkiApiError untuk jaringan/500. */
  getPostalCode(rawPostalCode: string | number | null): Promise<PostalCodeRecord | null>;
  /** Melempar IkiApiError bila indeks hilang; bentuk korup degradasi ke []. */
  searchPostalCodes(query: string | number | null, options?: { limit?: number | string } | null): Promise<Array<Record<string, unknown>>>;
  /** Null bila format salah (bukan 8 alnum) atau shard 404; melempar IkiApiError untuk jaringan/500. */
  getSchoolByNpsn(rawNpsn: string | number | null): Promise<SchoolSummary | null>;
  /** Melempar IkiApiError (404) bila shard hilang. */
  getSchoolsByDistrict(provinceCode: string | number, districtCode: string | number): Promise<Record<string, unknown>>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getUniversities(): Promise<UniversitiesResponse>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getUniversityProvinces(): Promise<Array<UniversityProvinceEntry>>;
  /** Melempar IkiApiError (404) bila shard hilang. */
  getUniversitiesByProvince(provinceSlug: string | number): Promise<Record<string, unknown>>;
  /** Null bila kode kosong atau peta 404; melempar IkiApiError untuk jaringan/500. */
  getUniversityByCode(rawCode: string | number | null): Promise<UniversityRecord | null>;
  /** Melempar IkiApiError bila indeks hilang. */
  searchUniversities(query?: string | number | null, options?: { province?: string | number | null; limit?: number | string } | null): Promise<SearchUniversitiesResponse>;
  /** Melempar IkiApiError bila shard hilang (404) atau jaringan gagal. */
  getVillageIndex(): Promise<Record<string, unknown>>;
  /** Melempar Error bila kode tanpa digit; IkiApiError bila shard hilang. */
  getVillagesByRegency(regencyKemendagriCode: string | number): Promise<Record<string, unknown>>;
  /** Tanpa filter memindai maksimal 12 shard; shard gagal dilewati. */
  searchVillages(query?: string | number | null, options?: { regencyCode?: string | number | null; limit?: number | string } | null): Promise<SearchVillagesResponse>;
  /** Melempar Error bila lat/lng tidak numerik; IkiApiError bila manifest hilang. radius/limit dijepit. */
  findNearbySchools(options: NearbySchoolsOptions | null): Promise<NearbySchoolsResponse>;
  /** Melempar IkiApiError bila indeks hilang; bentuk korup degradasi ke []. */
  searchWilayah(query: string | number | null, options?: { level?: "all" | "province" | "regency" | "district"; limit?: number | string } | null): Promise<Array<Record<string, unknown>>>;
  /** page/limit dijepit; NPSN 8 karakter short-circuit; shard gagal dilewati. */
  searchSchools(options?: SearchSchoolsOptions | null): Promise<SearchSchoolsResponse>;
}

export function createIkiApiClient(options?: string | IkiApiClientOptions): IkiApiClient;

// Kompatibilitas mundur: nama lama sebelum rebrand (cermin runtime).
export const NusaDataError: typeof IkiApiError;
export const NusaDataClient: typeof IkiApiClient;
export const createNusaDataClient: typeof createIkiApiClient;
