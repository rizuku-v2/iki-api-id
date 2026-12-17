# IkiApi Open API v1.2 (GitHub-Native Pro)

![Schools](https://img.shields.io/endpoint?url=https://rizuku-v2.github.io/iki-api-id/v1/badges/schools.json)
![Wilayah](https://img.shields.io/endpoint?url=https://rizuku-v2.github.io/iki-api-id/v1/badges/wilayah.json)
![Quality](https://img.shields.io/endpoint?url=https://rizuku-v2.github.io/iki-api-id/v1/badges/quality.json)
![License](https://img.shields.io/badge/license-MIT-7ee2b8)

Platform open data **100% GitHub-Native (Rp 0, zero-dependency Node.js ESM)** untuk **Satuan Pendidikan Indonesia (Kemendikdasmen 2026)**, **Wilayah Administratif (38 Provinsi · 514 Kab/Kota · Crosswalk Dapodik/Kemendagri/BPS)**, **Kode Pos**, **552 Poligon GeoJSON**, **Pencarian & Radius GPS Tanpa Backend**, **Analitik Pendidikan**, **Drop-in Web Components**, **Multi-Language SDK (JS/TS/Python/PHP)**, **PWA Studio**, dan **SQLite FTS5 / SQL Dump**.

## Fitur Utama

- **Modul 1, Sekolah Nasional (560rb+ Satuan Pendidikan):** PAUD/TK, SD, SMP, SMA, SMK, SLB, madrasah (RA, MI, MTs, MA), hingga non-formal (PKBM, SKB, Kursus) dengan mode `enrich` full-detail (koordinat GPS, akreditasi, siswa, guru, kurikulum, kontak, infrastruktur, foto).
- **Modul 2, Wilayah & 552 Poligon GeoJSON:** 38 provinsi + 514 kabupaten/kota lengkap dengan konversi silang **Dapodik ↔ Kemendagri ↔ BPS**, `bbox`, `centroid`, dan poligon GeoJSON RFC 7946.
- **Desa/Kelurahan (72rb+ terpetakan, dalam Modul 2):** 72.753 desa/kelurahan terpetakan ke kecamatan Dapodik (dari 80.534 seed komunitas), shard per kab/kota kode Kemendagri, match 87 persen ke kecamatan Dapodik. Seed komunitas MIT oleh Edward Samuel Pasaribu.
- **Modul 3, Perguruan Tinggi (4.303 kampus):** direktori kampus nasional, cari nama, filter provinsi, lookup kode PT. Sumber: "Data Perguruan Tinggi Tahun 2025" Kemdiktisaintek via data.go.id (seed tracked `data/seed/universities-national.csv`, refresh via `npm run convert:pt-datagoid`). Gateway PDDikti lama diblokir, jadi pipeline memakai seed resmi ini (tanpa kolom akreditasi).
- **Analitik Pendidikan (`/v1/analytics/*`):** Statistik nasional, per provinsi, dan peringkat kab/kota (rasio akreditasi A, Negeri vs Swasta, rasio guru-siswa, kesiapan listrik PLN & internet).
- **Zero-Backend Search, GPS Proximity & Kode Pos:** Cari nama/NPSN/filter kombinasi, cari sekolah terdekat dalam radius `km` (Haversine via tile spasial `0.25°`), dan lookup kode pos 5 digit langsung dari GitHub Pages / jsDelivr CDN.
- **Drop-in Web Components (`/widgets/iki-api-widgets.mjs`):** `<iki-api-region-picker>` dan `<iki-api-school-picker>` terisolasi Shadow DOM (dark/light mode), siap pakai di HTML, React, Vue, Laravel, atau PHP native hanya lewat 1 tag `<script>`.
- **Multi-Language Zero-Dependency SDKs (`/sdk/`):**
  - JavaScript / TypeScript ESM: `iki-api.mjs` + `iki-api.d.ts`
  - Python 3 (stdlib only): `iki-api.py`
  - PHP 8+ (stdlib only): `IkiApiClient.php`
- **PWA Offline Studio & One-Click Export:** `index.html` + `manifest.webmanifest` + `sw.js` dengan tombol **Export CSV** & **Export GeoJSON** langsung dari hasil filter.
- **Quality Gate, Diff & SQLite FTS5:** `quality-report.json`, `diff-latest.json`, `changelog.json`, `SHA256SUMS.txt`, `iki-api.sqlite.gz` (FTS5), dan `iki-api-seed.sql.gz`.
- **Opsional Self-Host & Edge:** `npm run serve` (REST API `node:http`), `Dockerfile`/`docker-compose.yml`, dan `workers/iki-api-edge.js` (Cloudflare Workers).

## Quick Start (Lokal)

```bash
npm run doctor
npm test
npm run scrape:wilayah
npm run scrape:schools:sample
# atau nasional: npm run scrape:schools:national
npm run build:all
npm run validate:strict
```

## Embed Widget 1 Baris di Website Apa Saja

```html
<script type="module" src="https://rizuku-v2.github.io/iki-api-id/widgets/iki-api-widgets.mjs"></script>

<iki-api-region-picker theme="dark"></iki-api-region-picker>
<iki-api-school-picker regency-code="026600" stage="SMA"></iki-api-school-picker>
```

## Multi-Language SDK

```js
// JavaScript / TypeScript
import { createIkiApiClient } from "https://rizuku-v2.github.io/iki-api-id/sdk/iki-api.mjs";
const api = createIkiApiClient();
const analytics = await api.getNationalAnalytics();
const nearby = await api.findNearbySchools({ lat: -6.3951, lng: 106.8146, radiusKm: 3, stage: "SMA" });
```

```python
# Python 3 (zero-dependency): curl -O https://rizuku-v2.github.io/iki-api-id/sdk/iki_api.py
from iki_api import IkiApiClient
api = IkiApiClient()
print(api.get_school_by_npsn("20223819")["name"])
```

```php
// PHP 8+ (zero-dependency): curl -O https://rizuku-v2.github.io/iki-api-id/sdk/IkiApiClient.php
require_once "IkiApiClient.php";
$api = new IkiApiClient();
print_r($api->getSchoolByNpsn("20223819"));
```

## Lisensi & Atribusi

Dirilis di bawah lisensi [MIT](LICENSE.md).
Maintained by **RizukiDesz** ([rizuku.my.id](https://www.rizuku.my.id/)).

## Atribusi Data & Ekosistem
- Sekolah & wilayah Dapodik/Kemendagri/BPS: Sekolah Kita & Portal Data Kemendikdasmen 2026.
- Seed desa/kelurahan: `edwardsamuel/Wilayah-Administratif-Indonesia` (MIT, Edward Samuel Pasaribu).
- Data kampus: "Data Perguruan Tinggi Tahun 2025" oleh Kemdiktisaintek via [data.go.id](https://data.go.id/dataset/dataset/data-perguruan-tinggi-tahun-2025) (Satu Data Indonesia).
- Rujukan silang kode Kemendagri: [`cahyadsn/wilayah`](https://github.com/cahyadsn/wilayah) (MIT, ★1369) — Kepmendagri 300.2.2-2430/2025; plus [`wilayah_kodepos`](https://github.com/cahyadsn/wilayah_kodepos), [`wilayah_boundaries`](https://github.com/cahyadsn/wilayah_boundaries), [`wilayah_api`](https://github.com/cahyadsn/wilayah_api) (self-host REST+GraphQL).
- API eksternal pelengkap (halaman Sumber, bisa dicoba live): [`emsifa/api-wilayah-indonesia`](https://github.com/emsifa/api-wilayah-indonesia) v2 (★782, JSON statis + kodepos + polygon), [`kodewilayah.web.id`](https://kodewilayah.web.id/) (REST + `?q=`), [`kodepos.api.hizb.or.id`](https://kodepos.api.hizb.or.id/docs) (kodepos + wilayah v1).
- Tautan API lain: [wilayah.id](https://wilayah.id/) (statis, sumber cahyadsn), [carikodepos.id](https://carikodepos.id/api/docs) (83rb+ kodepos, search + nearby GPS + bulk), [`bahrye/api-wilayah-indonesia`](https://github.com/bahrye/api-wilayah-indonesia) (MIT, Cloudflare), [`guzfirdaus/Wilayah-Administrasi-Indonesia`](https://github.com/guzfirdaus/Wilayah-Administrasi-Indonesia) (MIT, CSV/SQL Permendagri 72/2019).
- Referensi resmi: [Permendagri 58/2021](https://peraturan.bpk.go.id/Details/196233/permendagri-no-58-tahun-2021) (JDIH BPK), [BIG TanahAir](https://tanahair.indonesia.go.id/portal-web/unduh) (batas wilayah), Ditjen Dukcapil (penduduk).
- Alternatif komersial/freemium (bukan sumber, butuh key): [apiindonesia.id](https://apiindonesia.id/produk/wilayah/), [apipedia.id](https://apipedia.id/docs/data-wilayah), [kodepos.dev](https://www.kodepos.dev/dokumentasi/rest-api).
