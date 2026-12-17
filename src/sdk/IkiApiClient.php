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
}

class IkiApiClient
{
    private string $baseUrl;
    private int $timeoutSec;
    /** @var array<string, mixed> */
    private array $cache = [];

    public function __construct(
        string $baseUrl = 'https://rizuku-v2.github.io/iki-api-id',
        int $timeoutSec = 15
    ) {
        $this->baseUrl = rtrim($baseUrl, '/');
        $this->timeoutSec = max(1, $timeoutSec);
    }

    public function clearCache(): void
    {
        $this->cache = [];
    }

    // Koersi defensif: nilai $_GET selalu string, SDK JS/Python fallback ke
    // default saat sampah. Tanpa ini strict_types melempar TypeError.
    private static function toInt(mixed $value, int $default): int
    {
        return is_numeric($value) ? (int) $value : $default;
    }

    private static function toFloat(mixed $value, float $default): float
    {
        if (!is_numeric($value)) {
            return $default;
        }
        $out = (float) $value;
        return is_finite($out) ? $out : $default;
    }

    /**
     * @return mixed
     */
    public function fetchJson(string $relativePath, bool $useCache = true)
    {
        $clean = str_starts_with($relativePath, '/') ? $relativePath : '/' . $relativePath;
        $url = $this->baseUrl . $clean;

        if ($useCache && array_key_exists($url, $this->cache)) {
            return $this->cache[$url];
        }

        $context = stream_context_create([
            'http' => [
                'method' => 'GET',
                'timeout' => $this->timeoutSec,
                'ignore_errors' => true,
                'header' => "Accept: application/json\r\nUser-Agent: IkiApiPHPSDK/1.2\r\n",
            ],
        ]);

        $raw = @file_get_contents($url, false, $context);
        if ($raw === false) {
            throw new IkiApiException("Gagal mengambil URL: {$url}");
        }

        $statusCode = 200;
        if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) {
            $statusCode = (int) $m[1];
        }

        if ($statusCode === 404) {
            return null;
        }
        if ($statusCode < 200 || $statusCode >= 300) {
            throw new IkiApiException("HTTP {$statusCode} pada {$clean}");
        }

        $decoded = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
        if ($useCache) {
            if (count($this->cache) >= 120) {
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

    public function getRegencies(?string $provinceCode = null, string $by = 'dapodik'): array
    {
        if ($provinceCode === null || trim($provinceCode) === '') {
            return $this->fetchJson('/v1/wilayah/national/regencies-all.json') ?? [];
        }
        $clean = rawurlencode(trim($provinceCode));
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
            $dist = $this->fetchJson("/v1/schools/district/{$entry[0]}/{$entry[1]}.json");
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
        float|string $lat,
        float|string $lng,
        float|string $radiusKm = 5.0,
        string $stage = '',
        int|string $limit = 30,
        string $status = '',
        string $accreditation = ''
    ): array {
        if (!is_numeric($lat) || !is_numeric($lng) || !is_finite((float) $lat) || !is_finite((float) $lng)) {
            throw new InvalidArgumentException('Parameter lat dan lng numerik wajib diisi.');
        }
        $lat = (float) $lat;
        $lng = (float) $lng;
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
        $cands = array_slice($cands, 0, 36);

        foreach ($cands as $c) {
            $key = $c['key'];
                $tile = $this->fetchJson("/v1/geo-index/tiles/{$key}.json");
                if (!is_array($tile) || empty($tile['items'])) {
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
                            'regency_code' => $item['rc'] ?? null,
                            'district_name' => $item['dn'] ?? null,
                            'distance_km' => round($dist, 3),
                        ];
                    }
                }
        }

        usort($hits, static fn(array $a, array $b): int => $a['distance_km'] <=> $b['distance_km']);
        return [
            'ok' => true,
            'meta' => [
                'origin' => ['lat' => $lat, 'lng' => $lng],
                'radius_km' => $radius,
                'total_within_radius' => count($hits),
                'returned' => min(count($hits), $maxItems),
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

    public function getDistricts(string $regencyCode): array
    {
        $clean = rawurlencode(trim($regencyCode));
        return $this->fetchJson("/v1/wilayah/districts/{$clean}.json") ?? [];
    }

    public function getRankings(): ?array
    {
        return $this->fetchJson('/v1/analytics/rankings.json');
    }

    public function getProvinceAnalytics(string $provinceCode): ?array
    {
        $clean = rawurlencode(trim($provinceCode));
        return $this->fetchJson("/v1/analytics/province/{$clean}.json");
    }

    public function searchWilayah(string $q = '', string $level = 'all', int|string $limit = 20): array
    {
        $index = $this->fetchJson('/v1/search/wilayah.json') ?? [];
        $norm = static function (string $s): string {
            $s = strtolower($s);
            $s = (string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s);
            return trim(preg_replace('/[^a-z0-9]+/', ' ', $s) ?? '');
        };
        $qn = $norm($q);
        $out = [];
        $maxItems = max(1, min(200, self::toInt($limit, 20)));
        $scan = function (array $arr) use (&$out, $qn, $norm, $maxItems): bool {
            foreach ($arr as $it) {
                $hay = $norm(($it['n'] ?? '') . ' ' . ($it['ns'] ?? '') . ' ' . ($it['c'] ?? ''));
                if ($qn === '' || str_contains($hay, $qn)) {
                    $out[] = $it;
                    if (count($out) >= $maxItems) return true;
                }
            }
            return false;
        };
        if ($level === 'all' || $level === 'province') {
            if ($scan($index['provinces'] ?? [])) return $out;
        }
        if ($level === 'all' || $level === 'regency') {
            if ($scan($index['regencies'] ?? [])) return $out;
        }
        if ($level === 'all' || $level === 'district') {
            $scan($index['districts'] ?? []);
        }
        return $out;
    }

    public function getVillageIndex(): ?array
    {
        return $this->fetchJson('/v1/wilayah/villages/index.json');
    }

    public function getVillagesByRegency(string $regencyCode): ?array
    {
        $code = preg_replace('/\D+/', '', $regencyCode);
        if ($code === null || $code === '') return null;
        return $this->fetchJson('/v1/wilayah/villages/regency/' . rawurlencode($code) . '.json');
    }

    public function searchPostalCodes(string $q = '', int|string $limit = 20): array
    {
        $maxItems = max(1, min(200, self::toInt($limit, 20)));
        $idx = $this->fetchJson('/v1/postal/index.json') ?? [];
        $items = $idx['items'] ?? [];
        if (trim($q) === '') return array_slice($items, 0, $maxItems);
        $out = [];
        foreach ($items as $it) {
            $hay = strtolower(($it['code'] ?? '') . ' ' . ($it['regency_name'] ?? '') . ' ' . ($it['province_name'] ?? ''));
            if (str_contains($hay, strtolower($q))) {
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

    public function getUniversityByCode(string $rawCode): ?array
    {
        $code = trim($rawCode);
        if ($code === '') return null;
        $map = $this->fetchJson('/v1/universities/by-code.json');
        if (!is_array($map)) return null;
        return $map[$code] ?? null;
    }

    public function searchUniversities(string $q = '', string $province = '', int|string $limit = 50): array
    {
        $maxItems = max(1, min(500, self::toInt($limit, 50)));
        $payload = $this->fetchJson('/v1/universities/all.json') ?? [];
        $items = $payload['data'] ?? [];
        $out = [];
        foreach ($items as $u) {
            if (trim($province) !== '' && strcasecmp((string)($u['province_name'] ?? ''), trim($province)) !== 0) continue;
            if (trim($q) !== '' && stripos(($u['name'] ?? '') . ' ' . ($u['code'] ?? ''), trim($q)) === false) continue;
            $out[] = $u;
            if (count($out) >= $maxItems) break;
        }
        return ['ok' => true, 'meta' => ['total' => count($out)], 'data' => $out];
    }

    public function searchSchools(string $q = '', string $regencyCode = '', string $provinceCode = '', string $stage = '', int|string $page = 1, int|string $limit = 20, string $status = '', string $accreditation = ''): array
    {
        if (preg_match('/^(\d{8}|[A-Z]\d{7})$/i', trim($q))) {
            $one = $this->getSchoolByNpsn(trim($q));
            $list = $one ? [$one] : [];
            return ['ok' => true, 'meta' => ['total' => count($list), 'page' => 1], 'data' => $list];
        }
        $codes = [];
        if (trim($regencyCode) !== '') {
            $codes = [trim($regencyCode)];
        } else {
            $manifest = $this->fetchJson('/v1/search/manifest.json') ?? [];
            $regs = $manifest['regencies'] ?? [];
            if (trim($provinceCode) !== '') {
                foreach ($regs as $r) {
                    if (($r['province_code'] ?? '') === trim($provinceCode)) $codes[] = $r['code'];
                }
            } else {
                $codes = array_slice(array_column($regs, 'code'), 0, 12);
            }
        }
        $safePage = max(1, self::toInt($page, 1));
        $safeLimit = max(1, min(100, self::toInt($limit, 20)));
        $matched = [];
        foreach ($codes as $rc) {
            $shard = $this->fetchJson('/v1/search/regency/' . rawurlencode($rc) . '.json');
            if (!is_array($shard) || empty($shard['items'])) continue;
            foreach ($shard['items'] as $it) {
                if (!is_array($it) || !isset($it['n'], $it['m'])) continue;
                if ($stage !== '' && strtoupper((string)($it['g'] ?? '')) !== strtoupper($stage)) continue;
                if ($status !== '' && strtoupper((string)($it['s'] ?? '')) !== strtoupper($status)) continue;
                if ($accreditation !== '' && strtoupper((string)($it['a'] ?? '')) !== strtoupper($accreditation)) continue;
                if (trim($q) !== '' && stripos(($it['m'] ?? '') . ' ' . ($it['n'] ?? ''), trim($q)) === false) continue;
                $matched[] = $it;
            }
        }
        $total = count($matched);
        $offset = ($safePage - 1) * $safeLimit;
        return ['ok' => true, 'meta' => ['total' => $total, 'page' => $safePage, 'limit' => $safeLimit], 'data' => array_slice($matched, $offset, $safeLimit)];
    }
}

// Kompatibilitas mundur: nama lama sebelum rebrand.
if (!class_exists('NusaDataClient')) {
    class_alias('IkiApiClient', 'NusaDataClient');
}
if (!class_exists('NusaDataException')) {
    class_alias('IkiApiException', 'NusaDataException');
}
