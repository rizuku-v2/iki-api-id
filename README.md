<div align="center">

# ꦲꦶꦏꦶ IkiApi

Pangkalan Data Terbuka Indonesia. *Iki* (Bhs. Jawa: *ini*) + *API* penarik data.

[![Schools](https://img.shields.io/endpoint?url=https://rizuku-v2.github.io/iki-api-id/v1/badges/schools.json)](https://rizuku-v2.github.io/iki-api-id/sekolah.html)
[![Wilayah](https://img.shields.io/endpoint?url=https://rizuku-v2.github.io/iki-api-id/v1/badges/wilayah.json)](https://rizuku-v2.github.io/iki-api-id/wilayah.html)
[![Quality](https://img.shields.io/endpoint?url=https://rizuku-v2.github.io/iki-api-id/v1/badges/quality.json)](https://rizuku-v2.github.io/iki-api-id/kualitas.html)
[![License: MIT](https://img.shields.io/badge/license-MIT-b91c1c)](LICENSE.md)

[Website](https://rizuku-v2.github.io/iki-api-id/) · [OpenAPI](https://rizuku-v2.github.io/iki-api-id/openapi.json) · [Releases](https://github.com/rizuku-v2/iki-api-id/releases/tag/latest) · [Peta](https://rizuku-v2.github.io/iki-api-id/peta.html)

File JSON statis semua. Tidak butuh server, kunci API, atau biaya.

> Mirror CDN: `https://cdn.jsdelivr.net/gh/rizuku-v2/iki-api-id@gh-pages/…`
> Salinan 1:1 situs ini lewat branch `gh-pages`, diperbarui tiap deploy.
> Pakai ini kalau GitHub Pages lambat.

</div>

---

## Data dalam angka

| Dataset | Jumlah | Endpoint |
|---|---|---|
| Sekolah (PAUD sampai SMA/SMK, madrasah, PKBM) | **561.512** | [`/v1/schools/…`](https://rizuku-v2.github.io/iki-api-id/sekolah.html) |
| GPS terindeks (radius search) | **471.452** | [`/v1/geo-index/…`](https://rizuku-v2.github.io/iki-api-id/peta.html) |
| Provinsi / Kab-Kota / Kecamatan | **38 / 514 / 7.285** | [`/v1/wilayah/…`](https://rizuku-v2.github.io/iki-api-id/wilayah.html) |
| Desa/kelurahan (Kepmendagri 2025, match 99,6%) | **83.548** | `/v1/wilayah/villages/…` |
| Kampus (Kemdiktisaintek 2025) | **4.303** | [`/v1/universities/…`](https://rizuku-v2.github.io/iki-api-id/kampus.html) |
| Kode pos | **14.672** | `/v1/postal/…` |
| Poligon GeoJSON + crosswalk Dapodik, Kemendagri, BPS | **552** | `/v1/geojson/…` |
| Skor validitas quality gate | **100%** | [`/v1/quality-report.json`](https://rizuku-v2.github.io/iki-api-id/v1/quality-report.json) |

## Pakai dalam 30 detik

```js
import { createIkiApiClient } from "https://rizuku-v2.github.io/iki-api-id/sdk/iki-api.mjs";

const api = createIkiApiClient();

// 1. Lookup sekolah by NPSN
const sman1 = await api.getSchoolByNpsn("20223819");

// 2. SMA negeri akreditasi A di Depok
const sma = await api.searchSchools({ regencyCode: "026600", stage: "SMA", accreditation: "A" });

// 3. Sekolah dalam radius 3 km dari Monas (tanpa backend!)
const nearby = await api.findNearbySchools({ lat: -6.1754, lng: 106.8272, radiusKm: 3 });

// 4. Kode pos, desa, kampus, analitik
const pos = await api.getPostalCode("16432");
const kampus = await api.searchUniversities("gadjah mada");
const analitik = await api.getNationalAnalytics();
```

```bash
# Tanpa SDK juga bisa, curl langsung ke file statis
PTR=$(curl -s "https://rizuku-v2.github.io/iki-api-id/v1/schools/npsn/20/20223.json" | jq -r '."20223819" | join("/")')
curl -s "https://rizuku-v2.github.io/iki-api-id/v1/schools/district/$PTR.json" | jq '.data[] | select(.npsn=="20223819") | .name'
curl -s "https://rizuku-v2.github.io/iki-api-id/v1/analytics/national.json" | jq '.rates_pct'
```

## SDK resmi (1 file, zero-dependency)

| Bahasa | File | Cara ambil |
|---|---|---|
| JavaScript / TypeScript | `sdk/iki-api.mjs` + `iki-api.d.ts` | `import` langsung dari CDN |
| Python 3 (stdlib) | `sdk/iki_api.py` | `curl -O …/sdk/iki_api.py` |
| PHP 8+ (stdlib) | `sdk/IkiApiClient.php` | `curl -O …/sdk/IkiApiClient.php` |

```python
from iki_api import IkiApiClient
api = IkiApiClient()
print(api.get_school_by_npsn("20223819")["name"])  # SMAN 1 Kota Depok
```

```php
<?php
require_once "IkiApiClient.php";
$api = new IkiApiClient();
print_r($api->findNearbySchools(-6.1754, 106.8272, 3.0, "SMA"));
```

## Tempel di website apa saja (1 baris)

```html
<script type="module" src="https://rizuku-v2.github.io/iki-api-id/widgets/iki-api-widgets.mjs"></script>

<iki-api-region-picker theme="dark"></iki-api-region-picker>
<iki-api-school-picker regency-code="026600" stage="SMA"></iki-api-school-picker>
```

Web Components terisolasi Shadow DOM, jadi jalan di HTML, React, Vue, Laravel, dan PHP native. Contoh per framework ada di [halaman Unduh](https://rizuku-v2.github.io/iki-api-id/unduh.html).

## Unduh dataset penuh

| File | Isi |
|---|---|
| `schools-full.ndjson.gz` / `.csv.gz` | Seluruh sekolah |
| `wilayah-indonesia.json.gz` / `.csv.gz` | Wilayah 4 level + crosswalk |
| `provinces/regencies-indonesia.geojson.gz` | 552 poligon |
| `iki-api.sqlite.gz` | SQLite + FTS5 siap query |
| `iki-api-seed.sql.gz` | Seed Postgres/MySQL |
| `SHA256SUMS.txt` | Verifikasi integritas |

Semuanya di [GitHub Releases](https://github.com/rizuku-v2/iki-api-id/releases/tag/latest) (tag `latest` = dump nasional penuh; rilis `prov-*` hanya arsip GPS per provinsi), diperbarui tiap sync nasional.

## Self-host (opsional)

GitHub Pages statis cukup untuk hampir semua kasus. Kalau butuh REST dinamis:

```bash
npm run serve                        # REST zero-dependency :8787
docker compose up -d --build         # Docker di VPS
npx wrangler deploy -c workers/wrangler.toml  # Edge Cloudflare (gratis)
```

## Kembangkan pipeline

```bash
npm ci                               # sekali saja (devDependencies build)
npm run doctor                       # cek environment
npm test                             # 308 test
npm run scrape:wilayah               # wilayah + crosswalk + GeoJSON
npm run scrape:schools:sample        # sampel Depok (offline-friendly)
# npm run scrape:schools:national    # 514 kab/kota
npm run enrich -- --province 020000  # GPS/akreditasi per provinsi
npm run build:all                    # semua artefak dist/
npm run validate:strict              # quality gate ketat
```

Alurnya `scrape` (adapter upstream + checkpoint), lalu `build` (shard per kode, hemat memori), lalu `validate` (quality gate), terbit ke GitHub Pages + Releases. Tanpa database dan tanpa server build khusus.

## Sumber data dan atribusi

| Sumber | Dipakai untuk | Lisensi |
|---|---|---|
| [Sekolah Kita & Portal Data Kemendikdasmen 2027](https://sekolah.data.kemendikdasmen.go.id/) | 561rb sekolah, wilayah, GeoJSON | Data publik pemerintah |
| [Kemdiktisaintek via data.go.id](https://data.go.id/dataset/dataset/data-perguruan-tinggi-tahun-2025) | 4.303 kampus | Satu Data Indonesia |
| [cahyadsn/wilayah](https://github.com/cahyadsn/wilayah) ★1369 | Seed 83.762 desa (Kepmendagri 300.2.2-2430/2025) + rujukan silang kode | MIT |
| [edwardsamuel/Wilayah-Administratif-Indonesia](https://github.com/edwardsamuel/Wilayah-Administratif-Indonesia) | Fallback seed desa (`--source edwardsamuel`) | MIT |
| [emsifa/api-wilayah-indonesia](https://github.com/emsifa/api-wilayah-indonesia) ★782 | Endpoint pelengkap (coba live di situs) | Ikuti ketentuan repo |
| [kodewilayah.web.id](https://kodewilayah.web.id/) · [kodepos.api.hizb.or.id](https://kodepos.api.hizb.or.id/docs) | Endpoint pelengkap | Gratis, tanpa kunci |
| [guzfirdaus](https://github.com/guzfirdaus/Wilayah-Administrasi-Indonesia) · [bahrye](https://github.com/bahrye/api-wilayah-indonesia) · [wilayah.id](https://wilayah.id/) · [carikodepos.id](https://carikodepos.id/api/docs) | Tautan ekosistem | Beragam |
| [Permendagri 58/2021](https://peraturan.bpk.go.id/Details/196233/permendagri-no-58-tahun-2021) · [BIG TanahAir](https://tanahair.indonesia.go.id/portal-web/unduh) | Referensi resmi | Dokumen publik |
| [Noto Sans Javanese](https://github.com/notofonts/javanese) | Ikon PNG + subset webfont aksara ꦲꦶꦏꦶ | OFL 1.1 (`src/assets/fonts/OFL.txt`) |

Daftar lengkap dan explorer API eksternal ada di [halaman Sumber](https://rizuku-v2.github.io/iki-api-id/sumber.html).

## Lisensi

Kode (scraper, builder, SDK, widget, situs) memakai [MIT](LICENSE.md). Data berasal dari publikasi pemerintah (Satu Data Indonesia) dan seed komunitas MIT, bebas dipakai dengan atribusi. Detail per sumber ada di [LICENSE.md](LICENSE.md).

Maintained by **RizukiDesz** ([rizuku.my.id](https://www.rizuku.my.id/)).
