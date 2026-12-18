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
  q?: string;
  npsn?: string;
  provinceCode?: string;
  regencyCode?: string;
  districtCode?: string;
  stage?: string;
  status?: "N" | "S" | "";
  accreditation?: string;
  hasCoordinates?: boolean;
  page?: number;
  limit?: number;
}

export interface NearbySchoolsOptions {
  lat: number;
  lng: number;
  radiusKm?: number;
  stage?: string;
  status?: "N" | "S" | "";
  accreditation?: string;
  limit?: number;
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

export class IkiApiError extends Error {
  status: number | null;
  url: string;
  constructor(message?: string, options?: { status?: number | null; url?: string; cause?: unknown });
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number;

/** Desimal ketat bersama (dipakai server dan edge agar tidak drift salinan). */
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
   */
  fetchJson<T = any>(relativePath: string, options?: { useCache?: boolean; signal?: AbortSignal | null; timeoutMs?: number | null }): Promise<T>;
  fetchRemote<T = any>(url: string, cleanRel: string, useCache?: boolean, options?: { signal?: AbortSignal | null; timeoutMs?: number | null }): Promise<T>;
  resolveCandidateRegencyCodes(options?: { q?: string; regencyCode?: string; provinceCode?: string; districtCode?: string }): Promise<string[]>;
  constructor(options?: string | IkiApiClientOptions);
  clearCache(): void;
  getCatalog(): Promise<Record<string, unknown>>;
  getSummary(): Promise<Record<string, unknown>>;
  getQualityReport(): Promise<Record<string, unknown>>;
  getDiffLatest(): Promise<Record<string, unknown>>;
  getChangelog(): Promise<Array<Record<string, unknown>>>;
  getNationalAnalytics(): Promise<Record<string, unknown>>;
  getRankings(): Promise<Record<string, unknown>>;
  getProvinceAnalytics(provinceCode: string | number): Promise<Record<string, unknown>>;
  getCrosswalk(): Promise<Record<string, unknown>>;
  getProvinces(options?: { national?: boolean }): Promise<Array<Record<string, unknown>>>;
  getRegencies(provinceCode?: string | number, options?: { by?: "dapodik" | "kemendagri" | "dagri" }): Promise<Array<Record<string, unknown>>>;
  getDistricts(regencyCode: string | number): Promise<Array<Record<string, unknown>>>;
  getProvinceGeoJson(kemendagriCode?: string | number | null): Promise<Record<string, unknown>>;
  getRegencyGeoJson(provinceKemendagriCode: string | number): Promise<Record<string, unknown>>;
  getPostalCode(rawPostalCode: string | number): Promise<PostalCodeRecord | null>;
  searchPostalCodes(query: string, options?: { limit?: number }): Promise<Array<Record<string, unknown>>>;
  getSchoolByNpsn(rawNpsn: string | number): Promise<SchoolSummary | null>;
  getSchoolsByDistrict(provinceCode: string | number, districtCode: string | number): Promise<Record<string, unknown>>;
  getUniversities(): Promise<UniversitiesResponse>;
  getUniversityProvinces(): Promise<Array<UniversityProvinceEntry>>;
  getUniversitiesByProvince(provinceSlug: string | number): Promise<Record<string, unknown>>;
  getUniversityByCode(rawCode: string | number): Promise<UniversityRecord | null>;
  searchUniversities(query?: string, options?: { province?: string; limit?: number }): Promise<SearchUniversitiesResponse>;
  getVillageIndex(): Promise<Record<string, unknown>>;
  getVillagesByRegency(regencyKemendagriCode: string | number): Promise<Record<string, unknown>>;
  searchVillages(query?: string, options?: { regencyCode?: string; limit?: number }): Promise<SearchVillagesResponse>;
  findNearbySchools(options: NearbySchoolsOptions): Promise<NearbySchoolsResponse>;
  searchWilayah(query: string, options?: { level?: "all" | "province" | "regency" | "district"; limit?: number }): Promise<Array<Record<string, unknown>>>;
  searchSchools(options?: SearchSchoolsOptions): Promise<SearchSchoolsResponse>;
}

export function createIkiApiClient(options?: string | IkiApiClientOptions): IkiApiClient;

// Kompatibilitas mundur: nama lama sebelum rebrand (cermin runtime).
export const NusaDataError: typeof IkiApiError;
export const NusaDataClient: typeof IkiApiClient;
export const createNusaDataClient: typeof createIkiApiClient;
