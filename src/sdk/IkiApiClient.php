<?php
declare(strict_types=1);

/**
 * Official Zero-Dependency PHP 8+ Client for IkiApi Open API (GitHub Pages / jsDelivr).
 * Maintained by RizukiDesz (https://www.rizuku.my.id/) - MIT License.
 */

// Error bertipe selaras IkiApiError (JS) / IkiApiError (Python).
// extends RuntimeException agar tangkapan lama tetap jalan.
class IkiApiException extends RuntimeException
{
    public ?int $status;
    public string $url;

    public function __construct(string $message = "", ?int $status = null, string $url = "")
    {
        parent::__construct($message);
        $this->status = $status;
        $this->url = $url;
    }
}

class IkiApiClient
{
    private string $baseUrl;
    private float $timeoutSec;
    private int $maxCacheEntries;
    /** @var array<string, mixed> */
    private array $cache = [];

    public function __construct(
        string $baseUrl = 'https://rizuku-v2.github.io/iki-api-id',
        int|float $timeoutSec = 15,
        int|string $maxCacheEntries = 120
    ) {
        // Pangkas spasi dan buang query/fragment bawaan, selaras JS r16.
        $cleaned = trim((string) $baseUrl);
        $cleaned = explode('?', $cleaned, 2)[0];
        $cleaned = explode('#', $cleaned, 2)[0];
        $this->baseUrl = rtrim(trim($cleaned), '/');
        // 0/negatif = tanpa batas eksplisit (default_socket_timeout), selaras
        // timeoutMs 0 JS dan timeout None Python. Properti float agar 2.5 valid.
        $this->timeoutSec = $timeoutSec <= 0 ? 0.0 : max(1, $timeoutSec);
        $this->maxCacheEntries = max(10, self::toInt($maxCacheEntries, 120));
    }

    public function clearCache(): void
    {
        $this->cache = [];
    }

    // Koersi defensif selaras parseInt JS dan _safe_int Python: awalan digit
    // dipakai ("10abc" -> 10, "0x10" -> 0), bool/null/Inf jatuh ke default.
    // is_numeric mentah menolak spasi akhir ("42 ") yang diterima JS/Python.
    private static function toInt(mixed $value, int $default): int
    {
        if (is_int($value)) {
            return $value;
        }
        if (is_float($value)) {
            return is_finite($value) ? (int) $value : $default;
        }
        if (is_bool($value) || $value === null) {
            return $default;
        }
        $s = trim((string) $value);
        if (preg_match('/^[+-]?\d+/', $s, $m)) {
            return (int) $m[0];
        }
        return $default;
    }

    private static function toFloat(mixed $value, float $default): float
    {
        if (is_bool($value) || $value === null) {
            return $default;
        }
        if (is_int($value) || is_float($value)) {
            $out = (float) $value;
            return is_finite($out) ? $out : $default;
        }
        $s = trim((string) $value);
        if ($s === '' || str_contains($s, '_')) {
            return $default;
        }
        if (!preg_match('/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/', $s)) {
            return $default;
        }
        $out = (float) $s;
        return is_finite($out) ? $out : $default;
    }

    /**
     * Transport mentah (body + status). Protected agar subclass/mock dapat
     * menguji jalur decode tanpa network.
     *
     * @return array{0: string, 1: int}
     */
    protected function fetchRaw(string $url): array
    {
        $httpOpts = [
            'method' => 'GET',
            'ignore_errors' => true,
            'header' => "Accept: application/json\r\nUser-Agent: IkiApiPHPSDK/1.2\r\n",
        ];
        if ($this->timeoutSec > 0) {
            $httpOpts['timeout'] = $this->timeoutSec;
        }
        $context = stream_context_create(['http' => $httpOpts]);

        $raw = @file_get_contents($url, false, $context);
        if ($raw === false) {
            // Selaras JS/Python: timeout ditandai agar pemanggil bisa membedakan
            // dari putus jaringan biasa.
            $last = error_get_last();
            $lastMsg = is_array($last) ? (string) ($last['message'] ?? '') : '';
            if ($lastMsg !== '' && stripos($lastMsg, 'timed out') !== false) {
                throw new IkiApiException("Timeout ({$this->timeoutSec}s) pada {$url}", null, $url);
            }
            throw new IkiApiException("Gagal mengambil URL: {$url}", null, $url);
        }

        $statusCode = 200;
        if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) {
            $statusCode = (int) $m[1];
        }
        return [$raw, $statusCode];
    }

    /**
     * @return mixed
     */
    public function fetchJson(string $relativePath, bool $useCache = true)
    {
        $clean = str_starts_with($relativePath, '/') ? $relativePath : '/' . $relativePath;
        $url = $this->baseUrl . $clean;

        if ($useCache && array_key_exists($url, $this->cache)) {
            // Promosi LRU saat hit, selaras JS/Python: kunci panas tidak digusur duluan.
            $hit = $this->cache[$url];
            unset($this->cache[$url]);
            $this->cache[$url] = $hit;
            return $hit;
        }

        [$raw, $statusCode] = $this->fetchRaw($url);

        if ($statusCode === 404) {
            return null;
        }
        if ($statusCode < 200 || $statusCode >= 300) {
            throw new IkiApiException("HTTP {$statusCode} pada {$clean}", $statusCode, $url);
        }

        try {
            $decoded = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException $e) {
            // Selaras JS/Python: JSON racun = IkiApiException, bukan JsonException mentah.
            throw new IkiApiException("Invalid JSON pada {$clean}: {$e->getMessage()}", $statusCode, $url);
        }
        if ($useCache) {
            if (count($this->cache) >= $this->maxCacheEntries) {
                array_shift($this->cache);
            }
            $this->cache[$url] = $decoded;
        }

        return $decoded;
    }

    public function getCatalog(): ?array
    {
        return $this->fetchJson('/v1/catalog.json');
    }

    public function getNationalAnalytics(): ?array
    {
        return $this->fetchJson('/v1/analytics/national.json');
    }

    public function getProvinces(bool $national = true): array
    {
        $path = $national ? '/v1/wilayah/national/provinces.json' : '/v1/wilayah/provinces.json';
        return $this->fetchJson($path) ?? [];
    }

    public function getRegencies(string|int|null $provinceCode = null, string $by = 'dapodik'): array
    {
        if ($provinceCode === null || trim((string) $provinceCode) === '') {
            return $this->fetchJson('/v1/wilayah/national/regencies-all.json') ?? [];
        }
        $clean = rawurlencode(trim((string) $provinceCode));
        $path = ($by === 'kemendagri' || $by === 'dagri')
            ? "/v1/wilayah/by-dagri/regencies/{$clean}.json"
            : "/v1/wilayah/national/regencies/{$clean}.json";
        return $this->fetchJson($path) ?? [];
    }

    public function getSchoolByNpsn(string|int $rawNpsn): ?array
    {
        $npsn = preg_replace('/[^A-Z0-9]+/', '', strtoupper((string) $rawNpsn));
        if ($npsn === null || strlen($npsn) !== 8) {
            return null;
        }
        $p2 = substr($npsn, 0, 2);
        $p5 = substr($npsn, 0, 5);
        $shard = $this->fetchJson("/v1/schools/npsn/{$p2}/{$p5}.json");
        if (!is_array($shard)) {
            return null;
        }
        $entry = $shard[$npsn] ?? null;
        if ($entry === null) {
            return null;
        }
        // pointer-v2: [province_code, district_code] -> resolve 1 fetch tambahan.
        if (is_array($entry) && isset($entry[0], $entry[1])) {
            $dist = $this->getSchoolsByDistrict((string) $entry[0], (string) $entry[1]);
            $items = is_array($dist) && isset($dist['data']) && is_array($dist['data']) ? $dist['data'] : [];
            foreach ($items as $s) {
                if (is_array($s) && ($s['npsn'] ?? null) === $npsn) {
                    return $s;
                }
            }
            return null;
        }
        return $entry; // shard lama (full record inline) tetap didukung.
    }

    public function getPostalCode(string|int $rawPostal): ?array
    {
        $code = preg_replace('/\D+/', '', (string) $rawPostal);
        if ($code === null || strlen($code) !== 5) {
            return null;
        }
        $p3 = substr($code, 0, 3);
        $shard = $this->fetchJson("/v1/postal/{$p3}.json");
        if (!is_array($shard)) {
            return null;
        }
        return $shard[$code] ?? null;
    }

    public static function haversineKm(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $r = 6371.0;
        $dLat = deg2rad($lat2 - $lat1);
        $dLng = deg2rad($lng2 - $lng1);
        $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;
        return 2 * $r * atan2(sqrt($a), sqrt(1 - $a));
    }

    public function findNearbySchools(
        float|string|int $lat,
        float|string|int $lng,
        float|string|int $radiusKm = 5.0,
        string $stage = '',
        int|string $limit = 30,
        string $status = '',
        string $accreditation = ''
    ): array {
        // is_numeric menolak spasi akhir ("-6.39 ") yang diterima JS/Python.
        $latT = is_string($lat) ? trim($lat) : $lat;
        $lngT = is_string($lng) ? trim($lng) : $lng;
        if (!is_numeric($latT) || !is_numeric($lngT) || !is_finite((float) $latT) || !is_finite((float) $lngT)) {
            throw new InvalidArgumentException('Parameter lat dan lng numerik wajib diisi.');
        }
        $lat = (float) $latT;
        $lng = (float) $lngT;
        $radius = max(0.1, min(100.0, self::toFloat($radiusKm, 5.0)));
        $maxItems = max(1, min(200, self::toInt($limit, 30)));
        $manifest = $this->fetchJson('/v1/geo-index/manifest.json') ?? [];
        // step rusak/nol = DivisionByZeroError di floor() bawah. Fallback 0.25 selaras JS/Python.
        $step = self::toFloat($manifest['step_deg'] ?? 0.25, 0.25);
        if ($step <= 0) {
            $step = 0.25;
        }
        $tilesMap = $manifest['tiles'] ?? [];

        $latDelta = $radius / 111.0;
        $cosLat = max(0.1, cos(deg2rad($lat)));
        $lngDelta = $radius / (111.32 * $cosLat);

        $minLa = (int) floor(($lat - $latDelta) / $step);
        $maxLa = (int) floor(($lat + $latDelta) / $step);
        $minLn = (int) floor(($lng - $lngDelta) / $step);
        $maxLn = (int) floor(($lng + $lngDelta) / $step);

        $stageUpper = strtoupper(trim($stage));
        $statusUpper = strtoupper(trim($status));
        $accUpper = strtoupper(trim($accreditation));
        $hits = [];
        $cands = [];

        for ($la = $minLa; $la <= $maxLa; $la++) {
            for ($ln = $minLn; $ln <= $maxLn; $ln++) {
                $key = "{$la}_{$ln}";
                if (empty($tilesMap[$key])) continue;
                $cLa = ($la + 0.5) * $step;
                $cLn = ($ln + 0.5) * $step;
                $dLa = ($cLa - $lat) * 111.0;
                $dLn = ($cLn - $lng) * 111.32 * cos(deg2rad($lat));
                $cands[] = ['key' => $key, 'd' => $dLa * $dLa + $dLn * $dLn];
            }
        }
        usort($cands, static fn($a, $b) => $a['d'] <=> $b['d']);
        $tilesTotalAvailable = count($cands);
        $cands = array_slice($cands, 0, 36);
        $tilesTruncated = $tilesTotalAvailable > count($cands);

        $tilesScanned = 0;
        foreach ($cands as $c) {
            $key = $c['key'];
                try {
                    $tile = $this->fetchJson("/v1/geo-index/tiles/{$key}.json");
                } catch (IkiApiException $e) {
                    // Satu tile gagal tidak menggugurkan query, selaras JS/Python.
                    continue;
                }
                if (!is_array($tile)) {
                    continue;
                }
                // Dihitung saat fetch sukses walau items kosong, selaras JS/Python.
                $tilesScanned++;
                if (empty($tile['items'])) {
                    continue;
                }
                foreach ($tile['items'] as $item) {
                    if (!is_array($item) || !isset($item['n'], $item['m'])) {
                        continue;
                    }
                    if ($stageUpper !== '' && strtoupper((string) ($item['g'] ?? '')) !== $stageUpper) {
                        continue;
                    }
                    if ($statusUpper !== '' && strtoupper((string) ($item['s'] ?? '')) !== $statusUpper) {
                        continue;
                    }
                    if ($accUpper !== '' && strtoupper((string) ($item['a'] ?? '')) !== $accUpper) {
                        continue;
                    }
                    if (!isset($item['lt'], $item['lg']) || !is_numeric($item['lt']) || !is_numeric($item['lg'])) {
                        continue;
                    }
                    $dist = self::haversineKm($lat, $lng, (float) $item['lt'], (float) $item['lg']);
                    if ($dist <= $radius) {
                        $hits[] = [
                            'npsn' => $item['n'],
                            'name' => $item['m'],
                            'stage' => $item['g'] ?? null,
                            'status' => $item['s'] ?? null,
                            'accreditation' => $item['a'] ?? null,
                            'address' => $item['ad'] ?? null,
                            'postal_code' => $item['zp'] ?? null,
                            'coordinates' => ['lat' => $item['lt'], 'lng' => $item['lg']],
                            'province_code' => $item['pc'] ?? null,
                            'province_name' => $item['pn'] ?? null,
                            'regency_code' => $item['rc'] ?? null,
                            'regency_name' => $item['rn'] ?? null,
                            'district_code' => $item['dc'] ?? null,
                            'district_name' => $item['dn'] ?? null,
                            'distance_km' => round($dist, 3),
                        ];
                    }
                }
        }

        // Jarak lalu NPSN, selaras JS/Python agar urutan seri deterministik.
        usort($hits, static fn(array $a, array $b): int => $a['distance_km'] <=> $b['distance_km'] ?: strcmp((string) $a['npsn'], (string) $b['npsn']));
        return [
            'ok' => true,
            'meta' => [
                'origin' => ['lat' => $lat, 'lng' => $lng],
                'radius_km' => $radius,
                'total_within_radius' => count($hits),
                'returned' => min(count($hits), $maxItems),
                'tiles_scanned' => $tilesScanned,
                'tiles_total_available' => $tilesTotalAvailable,
                'tiles_truncated' => $tilesTruncated,
            ],
            'total_within_radius' => count($hits),
            'data' => array_slice($hits, 0, $maxItems),
        ];
    }

    public function getSummary(): ?array
    {
        return $this->fetchJson('/v1/summary.json');
    }

    public function getQualityReport(): ?array
    {
        return $this->fetchJson('/v1/quality-report.json');
    }

    public function getDiffLatest(): ?array
    {
        return $this->fetchJson('/v1/diff-latest.json');
    }

    public function getChangelog(): ?array
    {
        return $this->fetchJson('/v1/changelog.json');
    }

    public function getCrosswalk(): ?array
    {
        return $this->fetchJson('/v1/wilayah/crosswalk.json');
    }

    public function getDistricts(string|int $regencyCode): array
    {
        $clean = rawurlencode(trim((string) $regencyCode));
        return $this->fetchJson("/v1/wilayah/districts/{$clean}.json") ?? [];
    }

    private static function normQuery(mixed $s): string
    {
        $t = (string) ($s ?? '');
        // Huruf tanpa dekomposisi NFKD dipetakan eksplisit (cermin JS/Python)
        // agar tidak bergantung versi iconv/libc. strtolower byte-based tidak
        // menyentuh multibyte, jadi kedua kasus huruf dicakup di sini.
        $t = strtr($t, [
            'ß' => 'ss', 'ẞ' => 'SS', 'æ' => 'ae', 'Æ' => 'AE',
            'œ' => 'oe', 'Œ' => 'OE', 'ø' => 'o', 'Ø' => 'O',
            'ł' => 'l', 'Ł' => 'L', 'đ' => 'd', 'Đ' => 'D',
            'ð' => 'd', 'Ð' => 'D', 'þ' => 'th', 'Þ' => 'TH',
            'ı' => 'i', 'İ' => 'i', 'ŋ' => 'n', 'Ŋ' => 'N',
        ]);
        if (function_exists('iconv')) {
            $t = (string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $t);
        }
        // Lowercase SESUDAH iconv: transliterasi "É" menghasilkan "E" kapital
        // yang sebelumnya ikut terbuang oleh saringan [^a-z0-9].
        $t = strtolower($t);
        // Sisa combining mark (input NFD) dibuang eksplisit, selaras JS/Python.
        // Gagal regex (byte UTF-8 rusak) mempertahankan input, bukan query kosong.
        $t = preg_replace('/[\x{0300}-\x{036F}]/u', '', $t) ?? $t;
        return trim(preg_replace('/[^a-z0-9]+/', ' ', $t) ?? '');
    }

    private static function allTermsHit(string $hay, array $terms): bool
    {
        foreach ($terms as $t) {
            if (!str_contains($hay, $t)) return false;
        }
        return true;
    }

    public function getProvinceGeojson(string|int|null $kemendagriCode = null): ?array
    {
        if ($kemendagriCode === null || trim((string) $kemendagriCode) === '') {
            return $this->fetchJson('/v1/geojson/provinces.geojson');
        }
        return $this->fetchJson('/v1/geojson/provinsi/' . rawurlencode(trim((string) $kemendagriCode)) . '.geojson');
    }

    public function getRegencyGeojson(string|int $provinceKemendagriCode): ?array
    {
        if (trim((string) $provinceKemendagriCode) === '') {
            throw new IkiApiException('provinceKemendagriCode wajib diisi.');
        }
        return $this->fetchJson('/v1/geojson/kabupaten/' . rawurlencode(trim((string) $provinceKemendagriCode)) . '.geojson');
    }

    // Catatan: nama method PHP tak-peka huruf, jadi pemanggil boleh memakai
    // ejaan JS getProvinceGeoJson/getRegencyGeoJson tanpa alias terpisah
    // (deklarasi ganda beda-kapitalisasi justru fatal di PHP).

    public function getSchoolsByDistrict(string|int $provinceCode, string|int $districtCode): ?array
    {
        $pc = rawurlencode(trim((string) $provinceCode));
        $dc = rawurlencode(trim((string) $districtCode));
        return $this->fetchJson("/v1/schools/district/{$pc}/{$dc}.json");
    }

    public function getRankings(): ?array
    {
        return $this->fetchJson('/v1/analytics/rankings.json');
    }

    public function getProvinceAnalytics(string|int $provinceCode): ?array
    {
        $clean = rawurlencode(trim((string) $provinceCode));
        return $this->fetchJson("/v1/analytics/province/{$clean}.json");
    }

    public function searchWilayah(string|int $q = '', string $level = 'all', int|string $limit = 20): array
    {
        $index = $this->fetchJson('/v1/search/wilayah.json') ?? [];
        $qn = self::normQuery($q);
        $out = [];
        $maxItems = max(1, min(200, self::toInt($limit, 20)));
        $scan = function (array $arr, string $type) use (&$out, $qn, $maxItems): bool {
            foreach ($arr as $it) {
                $hay = self::normQuery(($it['n'] ?? '') . ' ' . ($it['ns'] ?? '') . ' ' . ($it['c'] ?? '') . ' ' . ($it['d'] ?? '') . ' ' . ($it['b'] ?? ''));
                if ($qn === '' || str_contains($hay, $qn)) {
                    $out[] = [
                        'level' => $type,
                        'code' => $it['c'] ?? null,
                        'kemendagri_code' => $it['d'] ?? null,
                        'bps_code' => $it['b'] ?? null,
                        'name' => $it['n'] ?? null,
                        'province_code' => $it['pc'] ?? null,
                        'province_name' => $it['pn'] ?? null,
                        'regency_code' => $it['rc'] ?? null,
                        'school_count' => $it['sc'] ?? null,
                    ];
                    if (count($out) >= $maxItems) return true;
                }
            }
            return false;
        };
        if ($level === 'all' || $level === 'province') {
            if ($scan($index['provinces'] ?? [], 'province')) return $out;
        }
        if ($level === 'all' || $level === 'regency') {
            if ($scan($index['regencies'] ?? [], 'regency')) return $out;
        }
        if ($level === 'all' || $level === 'district') {
            $scan($index['districts'] ?? [], 'district');
        }
        return $out;
    }

    public function getVillageIndex(): ?array
    {
        return $this->fetchJson('/v1/wilayah/villages/index.json');
    }

    public function getVillagesByRegency(string|int $regencyCode): ?array
    {
        $code = preg_replace('/\D+/', '', (string) $regencyCode);
        // Selaras JS/Python: kode kosong melempar, bukan null diam-diam.
        if ($code === null || $code === '') throw new IkiApiException('regencyCode wajib diisi.');
        return $this->fetchJson('/v1/wilayah/villages/regency/' . rawurlencode($code) . '.json');
    }

    public function searchPostalCodes(string|int $q = '', int|string $limit = 20): array
    {
        $maxItems = max(1, min(200, self::toInt($limit, 20)));
        $idx = $this->fetchJson('/v1/postal/index.json') ?? [];
        $items = $idx['items'] ?? [];
        $qn = self::normQuery($q);
        $out = [];
        foreach ($items as $it) {
            $districts = is_array($it['districts'] ?? null) ? implode(' ', $it['districts']) : '';
            $hay = self::normQuery(($it['code'] ?? '') . ' ' . ($it['regency_name'] ?? '') . ' ' . ($it['province_name'] ?? '') . ' ' . $districts);
            if ($qn === '' || str_contains($hay, $qn)) {
                $out[] = $it;
                if (count($out) >= $maxItems) break;
            }
        }
        return $out;
    }

    public function getUniversities(): ?array
    {
        return $this->fetchJson('/v1/universities/all.json');
    }

    public function getUniversityProvinces(): ?array
    {
        return $this->fetchJson('/v1/universities/provinces.json');
    }

    public function getUniversitiesByProvince(string|int $provinceSlug): ?array
    {
        return $this->fetchJson('/v1/universities/by-province/' . rawurlencode(trim((string) $provinceSlug)) . '.json');
    }

    public function getUniversityByCode(string|int $rawCode): ?array
    {
        $code = trim((string) $rawCode);
        if ($code === '') return null;
        $map = $this->fetchJson('/v1/universities/by-code.json');
        if (!is_array($map)) return null;
        return $map[$code] ?? null;
    }

    public function searchUniversities(string|int $q = '', string|int $province = '', int|string $limit = 50): array
    {
        $maxItems = max(1, min(500, self::toInt($limit, 50)));
        $payload = $this->fetchJson('/v1/universities/all.json') ?? [];
        $items = $payload['data'] ?? [];
        $qn = self::normQuery(substr((string) $q, 0, 500));
        $terms = $qn === '' ? [] : array_slice(explode(' ', $qn), 0, 10);
        $provNorm = self::normQuery(substr((string) $province, 0, 200));
        $matched = [];
        foreach ($items as $u) {
            if ($provNorm !== '' && self::normQuery($u['province_name'] ?? '') !== $provNorm) continue;
            if ($terms !== []) {
                $hay = self::normQuery(($u['name'] ?? '') . ' ' . ($u['code'] ?? '') . ' ' . ($u['province_name'] ?? '') . ' ' . ($u['regency_name'] ?? ''));
                if (!self::allTermsHit($hay, $terms)) continue;
            }
            $matched[] = $u;
        }
        return ['ok' => true, 'meta' => ['total' => count($matched), 'limit' => $maxItems], 'data' => array_slice($matched, 0, $maxItems)];
    }

    /**
     * Cermin resolveCandidateRegencyCodes JS: token routing via shard prefix.
     * @return string[]
     */
    public function resolveCandidateRegencyCodes(string|int $q = '', string|int $regencyCode = '', string|int $provinceCode = '', string|int $districtCode = ''): array
    {
        if (trim((string) $regencyCode) !== '') {
            return [trim((string) $regencyCode)];
        }
        $distF = trim((string) $districtCode);
        if ($distF !== '' && preg_match('/^(\d{6})-/', $distF, $dm)) {
            // Kode kecamatan selalu diawali kode kab/kota 6 digit.
            return [$dm[1]];
        }
        $manifest = $this->fetchJson('/v1/search/manifest.json') ?? [];
        $avail = array_values(array_filter($manifest['regencies'] ?? [], static fn($r): bool => is_array($r) && isset($r['code'])));
        $availSet = [];
        foreach ($avail as $r) {
            $availSet[$r['code']] = true;
        }
        if (trim((string) $provinceCode) !== '') {
            // Tanpa cap: 1 provinsi terbatas alamiah, selaras JS.
            $provClean = trim((string) $provinceCode);
            $out = [];
            foreach ($avail as $r) {
                if (($r['province_code'] ?? '') === $provClean) $out[] = $r['code'];
            }
            return $out;
        }
        if (count($avail) <= 6) {
            return array_column($avail, 'code');
        }
        $tokens = array_values(array_filter(explode(' ', self::normQuery(substr((string) $q, 0, 500))), static fn($t): bool => strlen($t) >= 3 && strlen($t) <= 32 && !ctype_digit($t)));
        if ($tokens !== []) {
            $counts = [];
            $prefixCache = [];
            foreach (array_slice($tokens, 0, 3) as $tok) {
                $p2 = substr($tok, 0, 2);
                if (!array_key_exists($p2, $prefixCache)) {
                    try {
                        $prefixCache[$p2] = $this->fetchJson('/v1/search/tokens/' . rawurlencode($p2) . '.json');
                    } catch (IkiApiException $e) {
                        // Prefix shard tidak ditemukan: lanjut ke token berikutnya.
                        $prefixCache[$p2] = null;
                    }
                }
                $mapObj = $prefixCache[$p2];
                if (!is_array($mapObj)) continue;
                foreach ($mapObj as $key => $regs) {
                    if (!str_starts_with((string) $key, $tok)) continue;
                    foreach ((array) $regs as $rc) {
                        if (isset($availSet[$rc])) $counts[$rc] = ($counts[$rc] ?? 0) + 1;
                    }
                }
            }
            if ($counts !== []) {
                arsort($counts);
                return array_slice(array_keys($counts), 0, 12);
            }
        }
        return array_slice(array_column($avail, 'code'), 0, 12);
    }

    public function searchSchools(string|int $q = '', string|int $regencyCode = '', string|int $provinceCode = '', string $stage = '', int|string $page = 1, int|string $limit = 20, string $status = '', string $accreditation = '', string|int $districtCode = '', string|int $npsn = '', bool $hasCoordinates = false): array
    {
        $safePage = max(1, self::toInt($page, 1));
        $safeLimit = max(1, min(100, self::toInt($limit, 20)));
        // Selaras JS: param eksplisit menang bila 8 karakter, else sniff dari q.
        $cleanNpsn = strtoupper((string) preg_replace('/[^A-Z0-9]+/i', '', (string) $npsn));
        $qTrim = trim((string) $q);
        $qAsNpsn = ($cleanNpsn === '' && preg_match('/^(\d{8}|[A-Z]\d{7})$/i', $qTrim)) ? strtoupper($qTrim) : '';
        $exactNpsn = strlen($cleanNpsn) === 8 ? $cleanNpsn : $qAsNpsn;
        if ($exactNpsn !== '') {
            $one = $this->getSchoolByNpsn($exactNpsn);
            $list = $one ? [$one] : [];
            return ['ok' => true, 'meta' => ['total' => count($list), 'page' => 1, 'limit' => $safeLimit, 'total_pages' => count($list) ? 1 : 0, 'shards_scanned' => 1, 'shards_requested' => 1, 'shards_capped' => false, 'truncated' => false], 'data' => $list];
        }
        $distFilter = trim((string) $districtCode);
        $candidateCodes = $this->resolveCandidateRegencyCodes($qTrim, $regencyCode, $provinceCode, $districtCode);
        // Cap 12 hanya nasional tanpa filter; 1 provinsi tidak di-cap, selaras JS.
        if (trim((string) $provinceCode) !== '' && trim((string) $regencyCode) === '') {
            $cappedCodes = $candidateCodes;
        } else {
            $cappedCodes = array_slice($candidateCodes, 0, 12);
        }
        $shardsCapped = count($candidateCodes) > count($cappedCodes);
        $qn = self::normQuery(substr((string) $q, 0, 500));
        $terms = $qn === '' ? [] : array_slice(explode(' ', $qn), 0, 10);
        $stageU = strtoupper(trim($stage));
        $statusU = strtoupper(trim($status));
        $accU = strtoupper(trim($accreditation));
        $matched = [];
        $shardsScanned = 0;
        $truncated = false;
        foreach ($cappedCodes as $rc) {
            try {
                $shard = $this->fetchJson('/v1/search/regency/' . rawurlencode((string) $rc) . '.json');
            } catch (IkiApiException $e) {
                // Satu shard gagal tidak menggugurkan query, selaras JS/Python.
                continue;
            }
            // fetchJson mengembalikan null pada 404; null tidak dihitung,
            // selaras shards.filter(Boolean) JS dan skip-404 Python.
            if ($shard === null) {
                continue;
            }
            $shardsScanned++;
            if (!is_array($shard) || empty($shard['items'])) continue;
            foreach ($shard['items'] as $it) {
                if (!is_array($it) || !isset($it['n'], $it['m'])) continue;
                if ($stageU !== '' && strtoupper((string)($it['g'] ?? '')) !== $stageU) continue;
                if ($statusU !== '' && strtoupper((string)($it['s'] ?? '')) !== $statusU) continue;
                if ($accU !== '' && strtoupper((string)($it['a'] ?? '')) !== $accU) continue;
                if ($distFilter !== '' && ($it['dc'] ?? null) !== $distFilter) continue;
                if ($hasCoordinates && (($it['lt'] ?? null) === null || ($it['lg'] ?? null) === null)) continue;
                if ($terms !== []) {
                    $hay = self::normQuery(($it['n'] ?? '') . ' ' . ($it['m'] ?? '') . ' ' . ($it['dn'] ?? '') . ' ' . ($it['ad'] ?? ''));
                    if (!self::allTermsHit($hay, $terms)) continue;
                }
                $matched[] = [
                    'npsn' => $it['n'],
                    'name' => $it['m'],
                    'stage' => $it['g'] ?? null,
                    'status' => $it['s'] ?? null,
                    'accreditation' => $it['a'] ?? null,
                    'district_code' => $it['dc'] ?? null,
                    'district_name' => $it['dn'] ?? null,
                    'address' => $it['ad'] ?? null,
                    'postal_code' => $it['pc'] ?? null,
                    'coordinates' => (isset($it['lt'], $it['lg']) && $it['lt'] !== null && $it['lg'] !== null) ? ['lat' => $it['lt'], 'lng' => $it['lg']] : null,
                    'stats' => (($it['st'] ?? null) !== null || ($it['tc'] ?? null) !== null) ? ['students' => $it['st'] ?? null, 'teachers' => $it['tc'] ?? null] : null,
                    'province_code' => $shard['province_code'] ?? null,
                    'province_name' => $shard['province_name'] ?? null,
                    'regency_code' => $shard['regency_code'] ?? null,
                    'regency_name' => $shard['regency_name'] ?? null,
                ];
                if (count($matched) >= 5000) {
                    $truncated = true;
                    break;
                }
            }
            if ($truncated) break;
        }
        $total = count($matched);
        $offset = ($safePage - 1) * $safeLimit;
        return ['ok' => true, 'meta' => ['total' => $total, 'page' => $safePage, 'limit' => $safeLimit, 'total_pages' => $total ? (int) ceil($total / $safeLimit) : 0, 'shards_scanned' => $shardsScanned, 'shards_requested' => count($candidateCodes), 'shards_capped' => $shardsCapped, 'truncated' => $truncated], 'data' => array_slice($matched, $offset, $safeLimit)];
    }

    public function searchVillages(string|int $q = '', string|int $regencyCode = '', int|string $limit = 50): array
    {
        $maxItems = max(1, min(500, self::toInt($limit, 50)));
        $qn = self::normQuery(substr((string) $q, 0, 500));
        $terms = $qn === '' ? [] : array_slice(explode(' ', $qn), 0, 10);
        $regFilter = preg_replace('/\D+/', '', (string) $regencyCode) ?? '';
        $regs = [];
        if ($regFilter !== '') {
            $regs[] = $regFilter;
        } else {
            $manifest = $this->fetchJson('/v1/wilayah/national/regencies-all.json');
            if (is_array($manifest)) {
                foreach ($manifest as $r) {
                    if (!empty($r['kemendagri_code']) && count($regs) < 12) $regs[] = $r['kemendagri_code'];
                }
            }
        }
        $matched = [];
        foreach ($regs as $rc) {
            try {
                $shard = $this->fetchJson('/v1/wilayah/villages/regency/' . rawurlencode((string) $rc) . '.json');
            } catch (IkiApiException $e) {
                // Satu shard gagal tidak menggugurkan query, selaras JS/Python.
                continue;
            }
            if (!is_array($shard) || empty($shard['districts']) || !is_array($shard['districts'])) continue;
            foreach ($shard['districts'] as $d) {
                foreach (($d['villages'] ?? []) as $v) {
                    if ($terms !== []) {
                        $hay = self::normQuery(($v['name'] ?? '') . ' ' . ($d['name'] ?? '') . ' ' . ($shard['regency_name'] ?? ''));
                        if (!self::allTermsHit($hay, $terms)) continue;
                    }
                    $row = is_array($v) ? $v : [];
                    $row['district_name'] = $d['name'] ?? null;
                    $row['district_code'] = $d['kemendagri_code'] ?? null;
                    $row['regency_name'] = $shard['regency_name'] ?? null;
                    $row['regency_code'] = $rc;
                    $matched[] = $row;
                    if (count($matched) >= $maxItems) break 3;
                }
            }
        }
        return ['ok' => true, 'meta' => ['total' => count($matched), 'limit' => $maxItems, 'shards_scanned' => count($regs)], 'data' => $matched];
    }
}

// Kompatibilitas mundur: nama lama sebelum rebrand.
if (!class_exists('NusaDataClient')) {
    class_alias('IkiApiClient', 'NusaDataClient');
}
if (!class_exists('NusaDataException')) {
    class_alias('IkiApiException', 'NusaDataException');
}
