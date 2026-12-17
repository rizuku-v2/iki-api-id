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

    public function __construct(array $routes)
    {
        parent::__construct('https://uji.local');
        $this->routes = $routes;
    }

    public function fetchJson(string $relativePath, bool $useCache = true)
    {
        $url = 'https://uji.local' . $relativePath;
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

echo $fail > 0 ? "\n$fail gagal\n" : "\nSemua paritas PHP lolos.\n";
exit($fail > 0 ? 1 : 0);
