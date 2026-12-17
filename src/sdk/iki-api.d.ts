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
  };
  data: NearbySchool[];
}

export interface PostalCodeRecord {
  postal_code: string;
  province_code: string | null;
  province_name: string | null;
  regency_code: string | null;
  regency_name: string | null;
  districts: string[];
  school_count: number;
  schools: Array<{
    npsn: string;
    name: string;
    stage: string | null;
    status: "N" | "S" | null;
    accreditation: string | null;
    district_name: string | null;
  }>;
}

export interface IkiApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  maxCacheEntries?: number;
}

export class IkiApiError extends Error {
  status: number | null;
  url: string;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number;

export interface IkiApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  maxCacheEntries?: number;
  /** Batas waktu per request dalam ms. 0 atau negatif berarti tanpa batas. Default 15000. */
  timeoutMs?: number;
}

export class IkiApiClient {
  constructor(options?: string | IkiApiClientOptions);
  clearCache(): void;
  fetchJson<T = unknown>(relativePath: string, options?: { useCache?: boolean }): Promise<T>;
  getCatalog(): Promise<Record<string, unknown>>;
  getSummary(): Promise<Record<string, unknown>>;
  getQualityReport(): Promise<Record<string, unknown>>;
  getDiffLatest(): Promise<Record<string, unknown>>;
  getChangelog(): Promise<Record<string, unknown>>;
  getNationalAnalytics(): Promise<Record<string, unknown>>;
  getRankings(): Promise<Record<string, unknown>>;
  getProvinceAnalytics(provinceCode: string): Promise<Record<string, unknown>>;
  getCrosswalk(): Promise<Record<string, unknown>>;
  getProvinces(options?: { national?: boolean }): Promise<Array<Record<string, unknown>>>;
  getRegencies(provinceCode?: string, options?: { by?: "dapodik" | "kemendagri" | "dagri" }): Promise<Array<Record<string, unknown>>>;
  getDistricts(regencyCode: string): Promise<Array<Record<string, unknown>>>;
  getProvinceGeoJson(kemendagriCode?: string | null): Promise<Record<string, unknown>>;
  getRegencyGeoJson(provinceKemendagriCode: string): Promise<Record<string, unknown>>;
  getPostalCode(rawPostalCode: string): Promise<PostalCodeRecord | null>;
  searchPostalCodes(query: string, options?: { limit?: number }): Promise<Array<Record<string, unknown>>>;
  getSchoolByNpsn(rawNpsn: string): Promise<SchoolSummary | null>;
  getSchoolsByDistrict(provinceCode: string, districtCode: string): Promise<Record<string, unknown>>;
  findNearbySchools(options: NearbySchoolsOptions): Promise<NearbySchoolsResponse>;
  searchWilayah(query: string, options?: { level?: "all" | "province" | "regency" | "district"; limit?: number }): Promise<Array<Record<string, unknown>>>;
  searchSchools(options?: SearchSchoolsOptions): Promise<SearchSchoolsResponse>;
}

export function createIkiApiClient(options?: string | IkiApiClientOptions): IkiApiClient;
