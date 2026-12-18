<?php
// Runner paritas PHP: vektor yang sama dengan parity.test.js / parity.py.
// Pakai: php tests/sdk-parity/parity.php   (stdlib saja, exit 1 bila gagal)
declare(strict_types=1);

require __DIR__ . '/../../src/sdk/IkiApiClient.php';

$vectors = json_decode(file_get_contents(__DIR__ . '/vectors.json'), true);
$fail = 0;

function check(string $name, bool $cond, string $detail = ''): void
{
    global $fail;
    echo ($cond ? 'PASS ' : 'FAIL ') . $name . ($cond || $detail === '' ? '' : " ($detail)") . "\n";
    if (!$cond) {
        $fail++;
    }
}

class ParityMockClient extends IkiApiClient
{
    /** @var array<string, mixed> */
    public array $routes;
    /** @var string[] */
    public array $seen = [];

    public function __construct(array $routes)
    {
        parent::__construct('https://uji.local');
        $this->routes = $routes;
    }

    public function fetchJson(string $relativePath, bool $useCache = true)
    {
        $url = 'https://uji.local' . $relativePath;
        $this->seen[] = $url;
        foreach ($this->routes as $suffix => $body) {
            if (str_ends_with($url, $suffix)) {
                return $body;
            }
        }
        return null; // = HTTP 404
    }
}

function readBaseUrl(IkiApiClient $c): string
{
    $prop = new ReflectionProperty(IkiApiClient::class, 'baseUrl');
    $prop->setAccessible(true);
    return $prop->getValue($c);
}

class PoisonRawClient extends IkiApiClient
{
    protected function fetchRaw(string $url): array
    {
        return ['<html>bukan json</html>', 200];
    }
}

try {
    (new PoisonRawClient('https://uji.local'))->fetchJson('/v1/catalog.json', false);
    check('json racun bertipe', false, 'tidak melempar');
} catch (IkiApiException $e) {
    check('json racun bertipe', str_contains($e->getMessage(), 'Invalid JSON'), substr($e->getMessage(), 0, 80));
} catch (Throwable $e) {
    check('json racun bertipe', false, 'tipe mentah ' . $e::class);
}

foreach ($vectors['haversine'] as $v) {
    $got = IkiApiClient::haversineKm(...$v['args']);
    check('haversine ' . json_encode($v['args']), abs($got - $v['expect']) <= 1e-6, "got $got");
}

foreach ($vectors['baseurl'] as $v) {
    $c = new IkiApiClient($v['in']);
    check('baseurl ' . $v['in'], readBaseUrl($c) === $v['expect'], 'got ' . readBaseUrl($c));
}

$n = $vectors['npsn'];
$client = new ParityMockClient([
    '/v1/schools/npsn/20/20223.json' => $n['pointer_shard'],
    '/v1/schools/district/020000/026600-kec-beji.json' => $n['district_shard'],
]);
$res = $client->getSchoolByNpsn($n['input']);
check('npsn pointer', ($res['name'] ?? null) === 'SMAN 1 Kota Depok');
$legacy = new ParityMockClient(['/v1/schools/npsn/20/20223.json' => $n['legacy_shard']]);
check('npsn legacy', ($legacy->getSchoolByNpsn($n['input'])['npsn'] ?? null) === $n['input']);
$empty = new ParityMockClient([]);
foreach ($n['invalid'] as $bad) {
    check("npsn invalid $bad", $empty->getSchoolByNpsn($bad) === null);
}
check('npsn missing', $empty->getSchoolByNpsn($n['missing']) === null);

$p = $vectors['postal'];
$pclient = new ParityMockClient(["/v1/postal/{$p['prefix']}.json" => $p['shard']]);
check('postal', (($pclient->getPostalCode($p['input']) ?? [])['district'] ?? null) === 'Beji');
foreach ($p['invalid'] as $bad) {
    check("postal invalid $bad", $empty->getPostalCode($bad) === null);
}

$nb = $vectors['nearby'];
$routes = ['/v1/geo-index/manifest.json' => $nb['manifest']];
foreach ($nb['tiles'] as $k => $tile) {
    $routes["/v1/geo-index/tiles/$k.json"] = $tile;
}
$out = (new ParityMockClient($routes))->findNearbySchools((float) $nb['lat'], (float) $nb['lng'], (float) $nb['radius_km']);
check('nearby within', ($out['meta']['total_within_radius'] ?? null) === $nb['expect_within']);
check('nearby first', ($out['data'][0]['npsn'] ?? null) === $nb['expect_first_npsn']);
check('nearby dist', ($out['data'][0]['distance_km'] ?? null) === $nb['expect_first_distance_km']);

// Robust: input sampah tidak crash (selaras JS/Python).
$gc = new ParityMockClient([
    '/v1/schools/npsn/20/20223.json' => $n['pointer_shard'],
    '/v1/schools/district/020000/026600-kec-beji.json' => $n['district_shard'],
]);
$gout = $gc->searchSchools('sma', '026600', '', '', 'abc', 'xyz');
check('robust page/limit', ($gout['meta']['page'] ?? 0) === 1 && ($gout['meta']['limit'] ?? 0) === 20);
try {
    $gc->findNearbySchools('x', 'y');
    check('robust lat/lng', false, 'tidak melempar');
} catch (InvalidArgumentException $e) {
    check('robust lat/lng', true);
}
$badRoutes = ['/v1/geo-index/manifest.json' => ['step_deg' => 'rusak', 'tiles' => ['-25_427' => true]]];
$badRoutes['/v1/geo-index/tiles/-25_427.json'] = $nb['tiles']['-13_213'];
$bout = (new ParityMockClient($badRoutes))->findNearbySchools($nb['lat'], $nb['lng'], 'jumbo', '', 'banyak');
check('robust radius/step', ($bout['meta']['total_within_radius'] ?? null) === $nb['expect_within']);
check('npsn int', ($gc->getSchoolByNpsn(20223819)['name'] ?? null) === 'SMAN 1 Kota Depok');
check('postal int', ((new ParityMockClient(["/v1/postal/{$p['prefix']}.json" => $p['shard']]))->getPostalCode(16432)['district'] ?? null) === 'Beji');
try {
    (new ParityMockClient([]))->searchSchools('sma', '026600', '', 'SMA', 1, 20, 'N', 'A');
    check('status/acc filter', true);
} catch (Throwable $e) {
    check('status/acc filter', false, $e->getMessage());
}

$d = $vectors['district'];
$dclient = new ParityMockClient([
    '/v1/search/manifest.json' => $d['manifest'],
    $d['expect_shard'] => $d['shard_026600'],
]);
$dres = $dclient->searchSchools('', '', '', '', 1, 20, '', '', $d['district_code']);
check('district total', ($dres['meta']['total'] ?? null) === $d['expect_total']);
check('district npsn', ($dres['data'][0]['npsn'] ?? null) === $d['expect_npsn']);
check('district shape', ($dres['data'][0]['district_code'] ?? null) === $d['district_code']
    && ($dres['data'][0]['coordinates'] ?? null) === ['lat' => -6.39, 'lng' => 106.82]);
$manifestHit = array_filter($dclient->seen, static fn(string $u): bool => str_ends_with($u, '/v1/search/manifest.json'));
check('district no-manifest', $manifestHit === []);
$shardHit = array_values(array_filter($dclient->seen, static fn(string $u): bool => str_contains($u, '/v1/search/regency/')));
check('district one-shard', $shardHit === ['https://uji.local' . $d['expect_shard']]);
$tres = $dclient->searchSchools($d['terms_query'], '026600');
check('terms total+npsn', ($tres['meta']['total'] ?? null) === $d['expect_terms_total']
    && ($tres['data'][0]['npsn'] ?? null) === $d['expect_terms_npsn']);

$g = $vectors['geo'];
$gclient = new ParityMockClient([
    '/v1/geojson/provinces.geojson' => $g['provinces'],
    '/v1/geojson/provinsi/31.geojson' => $g['provinsi_31'],
    '/v1/geojson/kabupaten/31.geojson' => $g['kabupaten_31'],
]);
check('geo provinces', $gclient->getProvinceGeojson() === $g['provinces']);
check('geo provinsi', $gclient->getProvinceGeojson('31') === $g['provinsi_31']);
check('geo kabupaten', $gclient->getRegencyGeojson('31') === $g['kabupaten_31']);
try {
    $gclient->getRegencyGeojson('');
    check('geo wajib', false, 'tidak melempar');
} catch (IkiApiException $e) {
    check('geo wajib', true);
}
check('district passthrough', (new ParityMockClient([
    '/v1/schools/district/020000/026600-kec-beji.json' => $n['district_shard'],
]))->getSchoolsByDistrict('020000', '026600-kec-beji') === $n['district_shard']);

$up = $vectors['uniprov'];
$uclient = new ParityMockClient([
    '/v1/universities/provinces.json' => $up['provinces'],
    '/v1/universities/by-province/jawa-barat.json' => $up['by_province'],
]);
check('uni provinces', $uclient->getUniversityProvinces() === $up['provinces']);
check('uni by-province', $uclient->getUniversitiesByProvince('jawa-barat') === $up['by_province']);

$v = $vectors['villages'];
$vres = (new ParityMockClient([
    '/v1/wilayah/national/regencies-all.json' => $v['regencies_all'],
    '/v1/wilayah/villages/regency/3201.json' => $v['shard_3201'],
]))->searchVillages($v['query']);
check('villages total', ($vres['meta']['total'] ?? null) === $v['expect_total']);
check('villages row', ($vres['data'][0]['code'] ?? null) === $v['expect_code']
    && ($vres['data'][0]['district_name'] ?? null) === 'Cibinong'
    && ($vres['data'][0]['regency_code'] ?? null) === '3201');

$un = $vectors['uni'];
$ures = (new ParityMockClient(['/v1/universities/all.json' => $un['all']]))->searchUniversities($un['query'], $un['province']);
check('uni terms', ($ures['meta']['total'] ?? null) === $un['expect_total']
    && ($ures['data'][0]['code'] ?? null) === $un['expect_code']);

$w = $vectors['wilayah'];
$wres = (new ParityMockClient(['/v1/search/wilayah.json' => $w['index']]))->searchWilayah($w['query']);
$wok = isset($wres[0]);
foreach ($w['expect'] as $k => $val) {
    if (($wres[0][$k] ?? null) !== $val) $wok = false;
}
check('wilayah shape', $wok);

$c = $vectors['coords'];
$cclient = new ParityMockClient(['/v1/search/regency/026600.json' => $c['shard']]);
$cres = $cclient->searchSchools('', '026600');
check('coords skip-rusak', ($cres['meta']['total'] ?? null) === $c['expect_all']);
$gres = $cclient->searchSchools('', '026600', '', '', 1, 20, '', '', '', '', true);
check('coords filter', ($gres['meta']['total'] ?? null) === $c['expect_coords']
    && ($gres['data'][0]['npsn'] ?? null) === $c['expect_coords_npsn']);
$nres = (new ParityMockClient([
    '/v1/schools/npsn/20/20223.json' => $n['pointer_shard'],
    '/v1/schools/district/020000/026600-kec-beji.json' => $n['district_shard'],
]))->searchSchools('', '', '', '', 1, 20, '', '', '', $n['input']);
check('npsn eksplisit', ($nres['meta']['total'] ?? null) === 1
    && ($nres['data'][0]['npsn'] ?? null) === $n['input']);

echo $fail > 0 ? "\n$fail gagal\n" : "\nSemua paritas PHP lolos.\n";
exit($fail > 0 ? 1 : 0);
