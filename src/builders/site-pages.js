// Isi 9 halaman situs IkiApi. Logika demo diport setia dari Studio satu-halaman:
// ID elemen dipertahankan agar perilaku identik, hanya wadah & gaya yang baru.

function pagehead(crumb, title, desc) {
  return '<div class="pagehead"><p class="crumb">' + crumb + "</p><h1>" + title + "</h1><p>" + desc + "</p></div>";
}

// ---------------------------------------------------------------- index ---
function pageIndex() {
  const body =
    '<section class="bleed hero-dark"><div class="bleed-in hero-grid">' +
    '<div>' +
    '<p class="dateline" id="hero-date">Memuat tanggal data…</p>' +
    '<h1 class="display">Data Indonesia, <span class="grad-word">siap query.</span></h1>' +
    '<p class="hero-sub"><strong>Iki</strong> berarti <em>ini</em> dalam bahasa Jawa (ꦲꦶꦏꦶ). ' +
    'IkiApi menghimpun sekolah, wilayah, desa, kampus, dan peta Indonesia jadi file JSON statis. ' +
    'Ambil lewat SDK, widget, atau curl langsung. Tanpa server, kunci API, atau biaya.</p>' +
    '<div class="hero-cta"><a class="btn btn-light btn-lg" href="./sekolah.html">Cari sekolah</a>' +
    '<a class="btn btn-ghost btn-lg" href="#konsol">Coba konsol</a></div>' +
    '</div>' +
    '<aside class="ledger" aria-label="Petikan data langsung">' +
    '<h2>Petikan langsung</h2>' +
    '<div class="ledger-row"><span class="k">Sekolah</span><div class="v" id="lg-sekolah">Memuat…</div></div>' +
    '<div class="ledger-row"><span class="k">Desa</span><div class="v" id="lg-desa">Memuat…</div></div>' +
    '<div class="ledger-row"><span class="k">Kampus</span><div class="v" id="lg-kampus">Memuat…</div></div>' +
    '<p class="ledger-foot">Diambil langsung dari file statis saat halaman dibuka.</p>' +
    '</aside>' +
    "</div></section>" +
    '<section class="bleed"><div class="bleed-in section">' +
    '<h2 class="sec-title">Isi pangkalan data</h2>' +
    '<p class="sec-sub">Enam modul, satu pola: file JSON per kode, dibaca langsung tanpa server.</p>' +
    '<nav class="index-list" aria-label="Daftar modul">' +
    '<a class="index-row featured" href="./sekolah.html"><span class="no">01</span><h3>Sekolah</h3><span class="count" id="inv-sekolah">…</span><p>Cari per kab/kota. Filter jenjang, status, akreditasi. Ekspor CSV dan GeoJSON.</p></a>' +
    '<a class="index-row" href="./wilayah.html"><span class="no">02</span><h3>Wilayah dan desa</h3><span class="count" id="inv-wilayah">…</span><p>38 provinsi, 514 kab/kota, 83 ribu desa terpetakan, 14 ribu kode pos.</p></a>' +
    '<a class="index-row" href="./kampus.html"><span class="no">03</span><h3>Kampus</h3><span class="count" id="inv-kampus">…</span><p>Direktori Kemdiktisaintek 2025. Cari nama, saring provinsi.</p></a>' +
    '<a class="index-row" href="./peta.html"><span class="no">04</span><h3>Peta dan GPS</h3><span class="count" id="inv-peta">…</span><p>552 poligon GeoJSON. Cari sekolah dalam radius kilometer.</p></a>' +
    '<a class="index-row" href="./analitik.html"><span class="no">05</span><h3>Analitik</h3><span class="count" id="inv-analitik">…</span><p>Akreditasi, rasio guru siswa, listrik PLN, internet.</p></a>' +
    '<a class="index-row" href="./kualitas.html"><span class="no">06</span><h3>Kualitas</h3><span class="count" id="inv-kualitas">…</span><p>Skor validitas, kelengkapan field, diff antar snapshot.</p></a>' +
    "</nav></div></section>" +
    '<section class="bleed" id="konsol"><div class="bleed-in section">' +
    '<h2 class="sec-title">Konsol</h2>' +
    '<p class="sec-sub">Pilih endpoint, lihat JSON aslinya. Sama persis dengan yang diterima aplikasimu.</p>' +
    '<div class="console"><div class="console-bar"><span class="curlabel">GET</span>' +
    '<button class="console-btn" data-kx="/v1/catalog.json" aria-pressed="true">/v1/catalog.json</button>' +
    '<button class="console-btn" data-kx="/v1/analytics/national.json" aria-pressed="false">/v1/analytics/national.json</button>' +
    '<button class="console-btn" data-kx="/v1/wilayah/national/provinces.json" aria-pressed="false">/v1/wilayah/national/provinces.json</button>' +
    '<button class="console-btn" data-kx="/v1/postal/164.json" aria-pressed="false">/v1/postal/164.json</button>' +
    '<button class="console-btn" data-kx="/v1/universities/provinces.json" aria-pressed="false">/v1/universities/provinces.json</button>' +
    '<button class="console-btn" data-kx="/v1/quality-report.json" aria-pressed="false">/v1/quality-report.json</button>' +
    '</div><div class="console-bar"><span class="console-url" id="kx-url"></span><span class="console-meta"><a id="kx-open" href="#" target="_blank" rel="noopener">Buka URL</a><button class="console-btn" id="kx-copy" aria-label="Salin JSON konsol">Salin</button></span></div>' +
    "<pre id=\"kx-out\">Memuat…</pre></div>" +
    "</div></section>" +
    '<section class="bleed"><div class="bleed-in section">' +
    '<h2 class="sec-title">Tiga SDK, masing-masing satu file</h2>' +
    '<p class="sec-sub">Nol dependensi. Salin perintahnya, jalan.</p>' +
    '<div class="sdk-rows">' +
 '<div class="sdk-row"><code>iki-api.mjs</code><span class="cmd">import { createIkiApiClient } from "…/sdk/iki-api.mjs"</span><button class="btn" data-sdk="js" aria-label="Salin perintah SDK JS">Salin</button><a class="btn" href="./sdk/iki-api.mjs" download>Unduh</a></div>' +
 '<div class="sdk-row"><code>iki_api.py</code><span class="cmd">curl -O …/sdk/iki_api.py</span><button class="btn" data-sdk="py" aria-label="Salin perintah SDK Python">Salin</button><a class="btn" href="./sdk/iki_api.py" download>Unduh</a></div>' +
 '<div class="sdk-row"><code>IkiApiClient.php</code><span class="cmd">curl -O …/sdk/IkiApiClient.php</span><button class="btn" data-sdk="php" aria-label="Salin perintah SDK PHP">Salin</button><a class="btn" href="./sdk/IkiApiClient.php" download>Unduh</a></div>' +
    "</div></div></section>" +
    '<section class="bleed"><div class="bleed-in section">' +
    '<p class="src-line">Sumber: Kemendikdasmen, Kemdiktisaintek, dan cahyadsn. <a href="./sumber.html">Daftar lengkap dan API pembanding</a>.</p>' +
    "</div></section>" +
    '<section class="bleed"><div class="bleed-in" style="padding-bottom:56px">' +
    '<div class="cta-band"><h2>Ambil dataset penuh, atau mulai dari satu endpoint.</h2>' +
    "<p>Dump SQLite, CSV, dan GeoJSON di GitHub Releases. MIT untuk kode, atribusi untuk data.</p>" +
    '<div class="row"><a class="btn btn-light btn-lg" href="./unduh.html">Unduh dataset</a><a class="btn btn-ghost btn-lg" href="./peta.html">Lihat peta</a></div></div>' +
    "</div></section>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var fmt = Iki.fmt, esc = Iki.esc, $ = Iki.$;\n" +
    "client.getSchoolByNpsn('20223819').then(function (s) {\n" +
    "  $('lg-sekolah').innerHTML = s ? '<strong>' + esc(s.name) + '</strong><span>' + esc(s.npsn + ' · ' + (s.stage || '-') + ' · ' + (s.regency_name || '')) + '</span>' : 'Tidak ketemu.';\n" +
    "}).catch(function (e) { $('lg-sekolah').textContent = 'Gagal: ' + e.message + '. Muat ulang halaman untuk mencoba lagi.'; });\n" +
    "client.fetchJson('/v1/wilayah/villages/regency/3276.json').then(function (r) {\n" +
    "  var d = (r.districts || [])[0] || {};\n" +
    "  $('lg-desa').innerHTML = '<strong>' + esc(d.name || '-') + '</strong><span>' + esc((d.village_count || 0) + ' desa · ' + (r.regency_name || '')) + '</span>';\n" +
    "}).catch(function (e) { $('lg-desa').textContent = 'Gagal: ' + e.message + '. Muat ulang halaman untuk mencoba lagi.'; });\n" +
    "client.fetchJson('/v1/universities/provinces.json').then(function (list) {\n" +
    "  var n = Array.isArray(list) ? list.length : 0;\n" +
    "  var tot = Array.isArray(list) ? list.reduce(function (a, p) { return a + (p.total || 0); }, 0) : 0;\n" +
    "  $('lg-kampus').innerHTML = '<strong>' + esc(fmt(tot) + ' kampus') + '</strong><span>' + esc(n + ' provinsi terdaftar') + '</span>';\n" +
    "}).catch(function (e) { $('lg-kampus').textContent = 'Gagal: ' + e.message + '. Muat ulang halaman untuk mencoba lagi.'; });\n" +
    "Iki.catalog().then(function (c) {\n" +
    "  var m = c.modules || {};\n" +
    "  var t = function (k) { return (((m[k] || {}).totals) || {}); };\n" +
    "  var nSch = t('schools').schools || 0;\n" +
    "  $('hero-date').textContent = 'Data ' + String(c.generated_at || '').slice(0, 10) + ' · ' + fmt(nSch) + ' sekolah';\n" +
    "  Iki.countUp($('inv-sekolah'), nSch, '');\n" +
    "  Iki.countUp($('inv-wilayah'), t('villages').villages || 0, '');\n" +
    "  Iki.countUp($('inv-kampus'), t('universities').universities || 0, '');\n" +
    "  Iki.countUp($('inv-peta'), t('geo_spatial').indexed_schools || 0, '');\n" +
    "  Iki.countUp($('inv-analitik'), t('analytics').schools || 0, '');\n" +
    "  return client.getQualityReport().catch(function () { return null; });\n" +
    "}).then(function (q) {\n" +
    "  var qs = (q && q.schools) || null;\n" +
    "  if (qs && typeof qs.validity_rate_pct !== 'undefined') $('inv-kualitas').textContent = qs.validity_rate_pct + '% · ' + (q.overall_status || '-');\n" +
    "  else $('inv-kualitas').textContent = '-';\n" +
    "}).catch(function () { $('hero-date').textContent = 'Data luring. Muat ulang saat daring.'; ['inv-sekolah', 'inv-wilayah', 'inv-kampus', 'inv-peta', 'inv-analitik', 'inv-kualitas'].forEach(function (id) { $(id).textContent = '-'; }); });\n" +
    "var KX = {};\n" +
    "var KXSEQ = 0;\n" +
    "function kxShow(path, btn) {\n" +
    "  var mySeq = ++KXSEQ;\n" +
    "  var out = $('kx-out');\n" +
    "  document.querySelectorAll('[data-kx]').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });\n" +
    "  $('kx-url').textContent = path;\n" +
    "  $('kx-open').href = '.' + path;\n" +
    "  out.textContent = 'Memuat ' + path + '…';\n" +
    "  client.fetchJson(path, { useCache: false }).then(function (j) {\n" +
    "    if (mySeq !== KXSEQ) return;\n" +
    "    var text = JSON.stringify(j, null, 2);\n" +
    "    KX.text = text;\n" +
    "    out.textContent = text.length > 3000 ? text.slice(0, 3000) + '\\n… (dipotong, buka URL untuk penuh)' : text;\n" +
    "  }).catch(function (e) { if (mySeq === KXSEQ) out.textContent = 'Gagal memuat: ' + e.message + '. Periksa koneksi lalu pilih endpoint lagi.'; });\n" +
    "}\n" +
    "document.querySelectorAll('[data-kx]').forEach(function (btn) {\n" +
    "  btn.addEventListener('click', function () { kxShow(btn.getAttribute('data-kx'), btn); });\n" +
    "});\n" +
    "kxShow('/v1/catalog.json', document.querySelector('[data-kx]'));\n" +
    "$('kx-copy').addEventListener('click', function () {\n" +
    "  var btn = $('kx-copy');\n" +
    "  var reset = function () { setTimeout(function () { btn.textContent = 'Salin'; }, 1400); };\n" +
    "  if (!navigator.clipboard || !KX.text) { btn.textContent = 'Gagal'; reset(); return; }\n" +
    "  navigator.clipboard.writeText(KX.text).then(function () {\n" +
    "    btn.textContent = 'Tersalin!'; reset();\n" +
    "  }, function () { btn.textContent = 'Gagal'; reset(); });\n" +
    "});\n" +
    "var SDK_COPY = {\n" +
    "  js: 'import { createIkiApiClient } from \"__PAGES_BASE_URL__/sdk/iki-api.mjs\";',\n" +
    "  py: 'curl -O __PAGES_BASE_URL__/sdk/iki_api.py',\n" +
    "  php: 'curl -O __PAGES_BASE_URL__/sdk/IkiApiClient.php'\n" +
    "};\n" +
    "document.querySelectorAll('[data-sdk]').forEach(function (btn) {\n" +
    "  btn.addEventListener('click', function () {\n" +
    "    var reset = function () { setTimeout(function () { btn.textContent = 'Salin'; }, 1400); };\n" +
    "    if (!navigator.clipboard) { btn.textContent = 'Gagal'; reset(); return; }\n" +
    "    navigator.clipboard.writeText(SDK_COPY[btn.getAttribute('data-sdk')] || '').then(function () {\n" +
    "      btn.textContent = 'Tersalin!'; reset();\n" +
    "    }, function () { btn.textContent = 'Gagal'; reset(); });\n" +
    "  });\n" +
    "});\n" +
    "</script>";

  // schema.org Dataset: mesin pencari memahami ini sebagai dataset, bukan sekadar halaman.
  const head =
    '<script type="application/ld+json">' +
    JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: "IkiApi: Pangkalan Data Indonesia",
      description: "Data terbuka Indonesia: 561 ribu sekolah (NPSN), 38 provinsi, 514 kab/kota, 83 ribu desa, 4.303 kampus, kode pos, 552 poligon GeoJSON, analitik. JSON statis + SQLite.",
      url: "__PAGES_BASE_URL__/",
      inLanguage: "id",
      keywords: "sekolah indonesia, NPSN, wilayah administratif, desa, kampus, kode pos, GeoJSON, open data",
      license: "https://github.com/__REPO_SLUG__/blob/main/LICENSE.md",
      creator: { "@type": "Person", name: "RizukiDesz", url: "https://www.rizuku.my.id/" },
      distribution: [
        { "@type": "DataDownload", name: "schools-full.ndjson.gz", contentUrl: "__RELEASE_BASE__/schools-full.ndjson.gz", encodingFormat: "application/gzip" },
        { "@type": "DataDownload", name: "iki-api.sqlite.gz", contentUrl: "__RELEASE_BASE__/iki-api.sqlite.gz", encodingFormat: "application/gzip" },
        { "@type": "DataDownload", name: "regencies-indonesia.geojson.gz", contentUrl: "__RELEASE_BASE__/regencies-indonesia.geojson.gz", encodingFormat: "application/gzip" },
      ],
    }).replace(/</g, "\\u003c") +
    "</script>";

  return {
    file: "index.html",
    title: "IkiApi: Pangkalan Data Indonesia (Sekolah, Wilayah, Desa, Kampus, Peta)",
    desc: "IkiApi: pangkalan data terbuka Indonesia. Sekolah, wilayah, desa, kampus, kode pos, GeoJSON, analitik. File JSON statis, tanpa kunci API.",
    body, script, head,
  };
}

// --------------------------------------------------------------- sekolah ---
function pageSekolah() {
  const body =
    pagehead("Modul 1 · Sekolah", "Cari Sekolah", "561 ribu sekolah per kab/kota. Filter jenjang, status, akreditasi. NPSN 8 karakter bisa dicari langsung tanpa pilih wilayah.") +
    '<section class="card"><h2>Filter pencarian</h2>' +
    '<div class="form-row">' +
    '<div class="field"><label for="f-reg">Kabupaten/Kota</label><select id="f-reg"><option value="">Pilih dulu</option></select></div>' +
    '<div class="field"><label for="f-stage">Jenjang</label><select id="f-stage"><option value="">Semua</option></select></div>' +
    '<div class="field"><label for="f-status">Status</label><select id="f-status"><option value="">Semua</option><option value="N">Negeri</option><option value="S">Swasta</option></select></div>' +
    '<div class="field"><label for="f-acc">Akreditasi</label><select id="f-acc"><option value="">Semua</option><option>A</option><option>B</option><option>C</option><option>TT</option><option>TERAKREDITASI</option></select></div>' +
    "</div>" +
    '<div class="form-row" style="margin-top:10px">' +
    '<div class="field" style="flex:2 1 220px"><label for="f-q">Nama / NPSN</label><input id="f-q" placeholder="mis. sman 1 depok atau 20223819" maxlength="200" /></div>' +
    '<button class="btn btn-primary" id="btn-search">Cari Sekolah</button>' +
 '<button class="btn" id="btn-prev">← Sebelumnya</button>' +
 '<button class="btn" id="btn-next">Berikutnya →</button>' +
    "</div>" +
    '<p class="meta-line" id="search-meta" role="status">Memuat indeks pencarian…</p>' +
    '<div class="tbl-wrap"><table class="tbl"><caption>Hasil pencarian sekolah</caption><thead><tr><th scope="col">NPSN</th><th scope="col">Nama &amp; Alamat</th><th scope="col">Jenjang</th><th scope="col">Status</th><th scope="col">Akred</th><th scope="col">GPS</th></tr></thead><tbody id="search-results"><tr><td colspan="6">Belum ada hasil.</td></tr></tbody></table></div>' +
    '<div class="form-row" style="margin-top:10px"><button class="btn" id="btn-export-csv">Ekspor CSV (100 baris)</button><button class="btn" id="btn-export-geo">Ekspor GeoJSON</button></div>' +
    "</section>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var fmt = Iki.fmt, esc = Iki.esc, $ = Iki.$;\n" +
    "var currentPage = 1;\n" +
    "var searchSeq = 0;\n" +
    "var searchBusy = false;\n" +
    "var exportBusy = false;\n" +
    "function filters() {\n" +
    "  return { q: $('f-q').value, regencyCode: $('f-reg').value, stage: $('f-stage').value, status: $('f-status').value, accreditation: $('f-acc').value };\n" +
    "}\n" +
    "function schoolRows(rows) {\n" +
    "  return rows.map(function (s) {\n" +
    "    var st = s.status === 'N' ? 'Negeri' : s.status === 'S' ? 'Swasta' : '-';\n" +
    "    var gps = s.coordinates ? s.coordinates.lat + ', ' + s.coordinates.lng : '-';\n" +
    "    var addr = [s.address, s.district_name, s.regency_name, s.province_name].filter(Boolean).join(', ');\n" +
    "    var stat = (s.stats && s.stats.students !== null) ? ' · Siswa ' + fmt(s.stats.students) : '';\n" +
    "    return '<tr><td><code>' + esc(s.npsn) + '</code></td><td><strong>' + esc(s.name) + '</strong><br/><span style=\"color:var(--muted)\">' + esc(addr + stat) + '</span></td><td>' + esc(s.stage || '-') + '</td><td>' + esc(st) + '</td><td>' + esc(s.accreditation || '-') + '</td><td>' + esc(gps) + '</td></tr>';\n" +
    "  }).join('');\n" +
    "}\n" +
    "function runSearch(page) {\n" +
    "  if (searchBusy) return;\n" +
    "  var wantPage = Math.max(1, page || 1);\n" +
    "  var metaEl = $('search-meta'), listEl = $('search-results');\n" +
    "  var pre = filters();\n" +
    "  var qRaw = String(pre.q || '').trim();\n" +
    "  var isNpsn = /^(\\d{8}|[A-Z]\\d{7})$/i.test(qRaw);\n" +
    "  if (!pre.regencyCode && !isNpsn) {\n" +
    "    metaEl.textContent = 'Pilih kabupaten/kota dulu sebelum mencari. Isi NPSN 8 karakter kalau mau langsung tanpa pilih wilayah.';\n" +
    "    listEl.innerHTML = '<tr><td colspan=\"6\">Belum ada hasil.</td></tr>';\n" +
    "    return;\n" +
    "  }\n" +
    "  var prevPage = currentPage;\n" +
    "  currentPage = wantPage;\n" +
    "  var mySeq = ++searchSeq;\n" +
    "  searchBusy = true;\n" +
    "  $('btn-search').disabled = true; $('btn-prev').disabled = true; $('btn-next').disabled = true;\n" +
    "  metaEl.textContent = 'Mencari di file statis…';\n" +
    "  client.searchSchools({ q: pre.q, regencyCode: pre.regencyCode, stage: pre.stage, status: pre.status, accreditation: pre.accreditation, page: currentPage, limit: 12 }).then(function (res) {\n" +
    "    if (mySeq !== searchSeq) return;\n" +
    "    currentPage = res.meta.page || currentPage;\n" +
    "    searchBusy = false;\n" +
    "    metaEl.textContent = 'Ditemukan ' + fmt(res.meta.total) + ' sekolah | Halaman ' + res.meta.page + '/' + Math.max(1, res.meta.total_pages) + ' (' + res.meta.shards_scanned + ' file dipindai)';\n" +
    "    $('btn-search').disabled = false;\n" +
    "    $('btn-prev').disabled = res.meta.page <= 1;\n" +
    "    $('btn-next').disabled = res.meta.page >= res.meta.total_pages;\n" +
    "    listEl.innerHTML = res.data.length === 0 ? '<tr><td colspan=\"6\">Tidak ada sekolah yang cocok dengan filter ini.</td></tr>' : schoolRows(res.data);\n" +
 "    metaEl.setAttribute('tabindex', '-1'); metaEl.focus();\n" +
    "  }).catch(function (err) { if (mySeq !== searchSeq) return; searchBusy = false; currentPage = prevPage; $('btn-search').disabled = false; $('btn-prev').disabled = currentPage <= 1; $('btn-next').disabled = false; metaEl.textContent = 'Gagal mencari: ' + err.message + '. Periksa koneksi lalu tekan Cari lagi.'; listEl.innerHTML = '<tr><td colspan=\"6\">Gagal mencari: ' + esc(err.message) + '. Periksa koneksi lalu tekan Cari lagi.</td></tr>'; metaEl.setAttribute('tabindex', '-1'); metaEl.focus(); });\n" +
    "}\n" +
    "function downloadBlob(filename, mimeType, text) {\n" +
    "  var blob = new Blob([text], { type: mimeType });\n" +
    "  var url = URL.createObjectURL(blob);\n" +
    "  var a = document.createElement('a');\n" +
    "  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();\n" +
    "  URL.revokeObjectURL(url);\n" +
    "}\n" +
    "function exportFiltered(format) {\n" +
    "  if (exportBusy) return;\n" +
    "  exportBusy = true;\n" +
    "  var done = function () { exportBusy = false; };\n" +
    "  var f = filters();\n" +
    "  var qExp = String(f.q || '').trim();\n" +
    "  if (!f.regencyCode && !/^(\\d{8}|[A-Z]\\d{7})$/i.test(qExp)) { done(); $('search-meta').textContent = 'Pilih kabupaten/kota dulu sebelum mengekspor. Isi NPSN 8 karakter kalau mau langsung tanpa pilih wilayah.'; return; }\n" +
    "  client.searchSchools({ q: f.q, regencyCode: f.regencyCode, stage: f.stage, status: f.status, accreditation: f.accreditation, page: 1, limit: 100 }).then(function (res) {\n" +
    "    var rows = res.data || [];\n" +
    "    if (rows.length === 0) { done(); $('search-meta').textContent = 'Tidak ada data sekolah untuk diekspor dengan filter saat ini.'; return; }\n" +
    "    if (format === 'csv') {\n" +
    "      var csvEsc = function (v) { var s = String(v ?? ''); if (/^[=+\\-@\\t\\r]/.test(s) || /^[\\s\\uFEFF]+[=+\\-@\\t\\r]/.test(s)) s = \"'\" + s; return /[\",\\r\\n]/.test(s) ? '\"' + s.replace(/\"/g, '\"\"') + '\"' : s; };\n" +
    "      var header = 'npsn,name,stage,status,accreditation,address,postal_code,lat,lng,district_name,regency_name,province_name';\n" +
    "      var lines = rows.map(function (s) {\n" +
    "        return [s.npsn, s.name, s.stage, s.status, s.accreditation, s.address, s.postal_code, s.coordinates ? s.coordinates.lat : '', s.coordinates ? s.coordinates.lng : '', s.district_name, s.regency_name, s.province_name].map(csvEsc).join(',');\n" +
    "      });\n" +
    "      downloadBlob('iki-api-filtered-schools.csv', 'text/csv;charset=utf-8', '\\uFEFF' + header + '\\n' + lines.join('\\n') + '\\n');\n" +
    "      done();\n" +
    "      return;\n" +
    "    }\n" +
    "    var geo = { type: 'FeatureCollection', features: rows.filter(function (s) { return s.coordinates && typeof s.coordinates.lat === 'number' && typeof s.coordinates.lng === 'number' && Number.isFinite(s.coordinates.lat) && Number.isFinite(s.coordinates.lng) && s.coordinates.lat >= -90 && s.coordinates.lat <= 90 && s.coordinates.lng >= -180 && s.coordinates.lng <= 180; }).map(function (s) {\n" +
    "      return { type: 'Feature', properties: { npsn: s.npsn, name: s.name, stage: s.stage, status: s.status, accreditation: s.accreditation, address: s.address, district_name: s.district_name }, geometry: { type: 'Point', coordinates: [s.coordinates.lng, s.coordinates.lat] } };\n" +
    "    }) };\n" +
    "    if (geo.features.length === 0) { $('search-meta').textContent = 'Hasil filter ada ' + rows.length + ' sekolah, tapi tidak ada yang berkoordinat. Berkas GeoJSON kosong tetap diunduh.'; }\n" +
    "    downloadBlob('iki-api-filtered-schools.geojson', 'application/geo+json;charset=utf-8', JSON.stringify(geo, null, 2));\n" +
    "    done();\n" +
    "  }).catch(function (err) { done(); $('search-meta').textContent = 'Gagal mengekspor: ' + err.message + '. Periksa filter lalu coba lagi.'; });\n" +
    "}\n" +
    "$('btn-search').addEventListener('click', function () { runSearch(1); });\n" +
    "$('f-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') runSearch(1); });\n" +
    "$('btn-prev').addEventListener('click', function () { runSearch(Math.max(1, currentPage - 1)); });\n" +
    "$('btn-next').addEventListener('click', function () { runSearch(currentPage + 1); });\n" +
    "$('btn-export-csv').addEventListener('click', function () { exportFiltered('csv'); });\n" +
    "$('btn-export-geo').addEventListener('click', function () { exportFiltered('geojson'); });\n" +
    "client.fetchJson('/v1/search/manifest.json').then(function (m) {\n" +
    "  var regSel = $('f-reg');\n" +
    "  var regFrag = document.createDocumentFragment();\n" +
    "  (m.regencies || []).forEach(function (r) {\n" +
    "    var opt = document.createElement('option'); opt.value = r.code;\n" +
    "    opt.textContent = (r.name || r.code) + ' (' + fmt(r.total) + ')'; regFrag.appendChild(opt);\n" +
    "  });\n" +
    "  regSel.appendChild(regFrag);\n" +
    "  var stageSel = $('f-stage');\n" +
    "  var stageFrag = document.createDocumentFragment();\n" +
    "  ((m.facets || {}).stages || []).forEach(function (st) {\n" +
    "    var opt = document.createElement('option'); opt.value = st; opt.textContent = st; stageFrag.appendChild(opt);\n" +
    "  });\n" +
    "  stageSel.appendChild(stageFrag);\n" +
    "  $('search-meta').textContent = 'Pilih kabupaten/kota dulu, lalu tekan Cari. NPSN 8 karakter bisa langsung.';\n" +
    "}).catch(function (err) { $('search-meta').textContent = 'Mode pratinjau luring (' + err.message + '). Muat ulang halaman untuk mencoba lagi.'; });\n" +
    "</script>";

  return {
    file: "sekolah.html",
    title: "Cari Sekolah · IkiApi",
    desc: "Cari 561 ribu sekolah Indonesia per kab/kota: filter jenjang, status, akreditasi. Ekspor CSV dan GeoJSON.",
    body, script,
  };
}

// --------------------------------------------------------------- wilayah ---
function pageWilayah() {
  const body =
    pagehead("Modul 2 · Wilayah", "Wilayah, Desa & Kode Pos", "38 provinsi, 514 kab/kota, 7.285 kecamatan, 83 ribu desa (kecocokan 99.6%), dan 14 ribu kode pos. Semua dari file statis.") +
    '<div class="grid-2">' +
    '<section class="card"><h2>Cari Wilayah</h2><p class="sub">Provinsi, kab/kota, kecamatan sekaligus. Contoh: <code>depok</code>, <code>beji</code>.</p>' +
    '<div class="form-row"><div class="field" style="flex:2 1 180px"><label for="w-q">Kata kunci</label><input id="w-q" value="Depok" maxlength="200" /></div><button class="btn btn-primary" id="btn-w-search" aria-label="Cari wilayah">Cari</button></div>' +
    "<pre id=\"out-w-search\">Tekan Cari untuk melihat hasil.</pre></section>" +
    '<section class="card"><h2>Desa per Kecamatan</h2><p class="sub">6 digit kode kecamatan Kemendagri. Contoh: <code>327606</code> (Beji, Depok).</p>' +
    '<div class="form-row"><div class="field" style="flex:2 1 180px"><label for="v-kec">Kode kecamatan</label><input id="v-kec" value="327606" inputmode="numeric" maxlength="24" /></div><button class="btn btn-primary" id="btn-v-search">Muat Desa</button></div>' +
    "<pre id=\"out-v-search\">Tekan Muat Desa untuk melihat hasil.</pre></section>" +
    "</div>" +
    '<div class="grid-2">' +
    '<section class="card"><h2>Lookup Kode Pos</h2><p class="sub">5 digit untuk lookup langsung, atau nama daerah untuk pencarian. Contoh: <code>16432</code>.</p>' +
    '<div class="form-row"><div class="field" style="flex:2 1 180px"><label for="p-q">Kode pos / nama</label><input id="p-q" value="16432" maxlength="200" /></div><button class="btn btn-primary" id="btn-p-search" aria-label="Cari kode pos">Cari</button></div>' +
    "<pre id=\"out-p-search\">Tekan Cari untuk melihat hasil.</pre></section>" +
    '<section class="card"><h2>Crosswalk Kode</h2><p class="sub">Pemetaan Dapodik ↔ Kemendagri ↔ BPS (sampel 6 provinsi &amp; kab/kota).</p>' +
    "<pre id=\"out-crosswalk\">Memuat crosswalk…</pre></section>" +
    "</div>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var $ = Iki.$;\n" +
    "var wSeq = 0, vSeq = 0, pSeq = 0;\n" +
    "function runWilayahSearch() {\n" +
    "  var out = $('out-w-search'); out.textContent = 'Mencari…';\n" +
    "  var mySeq = ++wSeq;\n" +
    "  client.searchWilayah($('w-q').value, { limit: 25 }).then(function (rows) { if (mySeq !== wSeq) return; out.textContent = (rows && rows.length > 0) ? JSON.stringify(rows, null, 2) : 'Tidak ada wilayah yang cocok. Coba kata kunci lain.'; out.setAttribute('tabindex', '-1'); out.focus(); })\n" +
 "    .catch(function (err) { if (mySeq !== wSeq) return; out.textContent = 'Gagal mencari wilayah: ' + err.message + '. Periksa koneksi lalu tekan Cari lagi.'; out.setAttribute('tabindex', '-1'); out.focus(); });\n" +
    "}\n" +
    "function runDesaSearch() {\n" +
    "  var raw = $('v-kec').value.replace(/\\D+/g, '');\n" +
    "  var out = $('out-v-search');\n" +
    "  if (!/^\\d{6}$/.test(raw)) { out.textContent = 'Format harus 6 digit kode kecamatan Kemendagri, mis. 327606.'; return; }\n" +
    "  out.textContent = 'Memuat file desa…';\n" +
    "  var mySeq = ++vSeq;\n" +
    "  Iki.getJSON('./v1/wilayah/villages/regency/' + raw.slice(0, 4) + '.json').then(function (res) {\n" +
    "    if (mySeq !== vSeq) return;\n" +
    "  var dist = (res.districts || []).find(function (d) { return String(d.kemendagri_code || '') === raw; });\n" +
 "    if (!dist) { out.textContent = 'Kecamatan ' + raw + ' tidak ketemu di file ini.'; out.setAttribute('tabindex', '-1'); out.focus(); return; }\n" +
    "    out.textContent = JSON.stringify({ kecamatan: dist.name, total_desa: dist.village_count, desa: (dist.villages || []).map(function (v) { return v.code + ' ' + v.name; }) }, null, 2);\n" +
 "    out.setAttribute('tabindex', '-1'); out.focus();\n" +
    "  }).catch(function (err) { if (mySeq !== vSeq) return; out.textContent = 'Gagal memuat desa (' + err.message + '). Periksa koneksi lalu muat ulang.'; out.setAttribute('tabindex', '-1'); out.focus(); });\n" +
    "}\n" +
    "function runPostalSearch() {\n" +
    "  var raw = $('p-q').value.trim();\n" +
    "  var out = $('out-p-search'); out.textContent = 'Mencari…';\n" +
    "  var mySeq = ++pSeq;\n" +
    "  if (/^\\d{5}$/.test(raw)) {\n" +
    "    client.getPostalCode(raw).then(function (rec) { if (mySeq !== pSeq) return; out.textContent = rec ? JSON.stringify(rec, null, 2) : 'Kode pos ' + raw + ' belum tercatat.'; out.setAttribute('tabindex', '-1'); out.focus(); })\n" +
 "      .catch(function (err) { if (mySeq !== pSeq) return; out.textContent = 'Gagal mencari kode pos: ' + err.message + '. Periksa koneksi lalu tekan Cari lagi.'; out.setAttribute('tabindex', '-1'); out.focus(); });\n" +
    "  } else {\n" +
    "    client.searchPostalCodes(raw, { limit: 20 }).then(function (list) { if (mySeq !== pSeq) return; out.textContent = (list && list.length > 0) ? JSON.stringify(list, null, 2) : 'Tidak ada kode pos yang cocok. Coba kata kunci lain.'; out.setAttribute('tabindex', '-1'); out.focus(); })\n" +
 "      .catch(function (err) { if (mySeq !== pSeq) return; out.textContent = 'Gagal mencari kode pos: ' + err.message + '. Periksa koneksi lalu tekan Cari lagi.'; out.setAttribute('tabindex', '-1'); out.focus(); });\n" +
    "  }\n" +
    "}\n" +
    "$('btn-w-search').addEventListener('click', runWilayahSearch);\n" +
    "$('w-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') runWilayahSearch(); });\n" +
    "$('btn-v-search').addEventListener('click', runDesaSearch);\n" +
    "$('v-kec').addEventListener('keydown', function (e) { if (e.key === 'Enter') runDesaSearch(); });\n" +
    "$('btn-p-search').addEventListener('click', runPostalSearch);\n" +
    "$('p-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') runPostalSearch(); });\n" +
    "client.getCrosswalk().then(function (cw) {\n" +
    "  $('out-crosswalk').textContent = JSON.stringify({ totals: cw.totals,\n" +
    "    sample_prov_dapodik_to_dagri: Object.fromEntries(Object.entries(cw.provinces_dapodik_to_kemendagri || {}).slice(0, 6)),\n" +
    "    sample_reg_dapodik_to_dagri: Object.fromEntries(Object.entries(cw.regencies_dapodik_to_kemendagri || {}).slice(0, 6)) }, null, 2);\n" +
    "}).catch(function (err) { $('out-crosswalk').textContent = 'Gagal memuat crosswalk: ' + err.message + '. Muat ulang halaman untuk mencoba lagi.'; });\n" +
    "</script>";

  return {
    file: "wilayah.html",
    title: "Wilayah, Desa & Kode Pos · IkiApi",
    desc: "38 provinsi, 514 kab/kota, 83 ribu desa, 14 ribu kode pos Indonesia. Cari wilayah, desa per kecamatan, lookup kode pos.",
    body, script,
  };
}

// ---------------------------------------------------------------- kampus ---
function pageKampus() {
  const body =
    pagehead("Modul 3 · Kampus", "Direktori Kampus", "4.303 perguruan tinggi Kemdiktisaintek: cari nama, filter provinsi, lihat bentuk dan status.") +
    '<section class="card"><h2>Cari kampus</h2>' +
    '<div class="form-row">' +
    '<div class="field" style="flex:2 1 220px"><label for="u-q">Nama kampus</label><input id="u-q" placeholder="mis. universitas indonesia" maxlength="200" /></div>' +
    '<div class="field"><label for="u-prov">Provinsi</label><select id="u-prov"><option value="">Semua provinsi</option></select></div>' +
    '<button class="btn btn-primary" id="btn-u-search">Cari Kampus</button>' +
    "</div>" +
    '<p class="meta-line" id="u-meta" role="status">Memuat indeks kampus…</p>' +
    '<div class="tbl-wrap"><table class="tbl"><caption>Hasil pencarian kampus</caption><thead><tr><th scope="col">Kode PT</th><th scope="col">Nama &amp; Alamat</th><th scope="col">Bentuk</th><th scope="col">Akred</th></tr></thead><tbody id="u-results"><tr><td colspan="4">Belum ada hasil.</td></tr></tbody></table></div>' +
    "</section>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var fmt = Iki.fmt, esc = Iki.esc, $ = Iki.$;\n" +
    "var uniSeq = 0;\n" +
    "function runUniversitySearch() {\n" +
    "  var metaEl = $('u-meta'), listEl = $('u-results');\n" +
    "  var mySeq = ++uniSeq;\n" +
    "  metaEl.textContent = 'Mencari kampus…';\n" +
    "  client.searchUniversities($('u-q').value, { province: $('u-prov').value, limit: 20 }).then(function (res) {\n" +
    "    if (mySeq !== uniSeq) return;\n" +
    "    metaEl.textContent = 'Ditemukan ' + fmt(res.meta.total) + ' kampus.';\n" +
 "    metaEl.setAttribute('tabindex', '-1'); metaEl.focus();\n" +
    "    if (res.data.length === 0) { listEl.innerHTML = '<tr><td colspan=\"4\">Belum ada kampus yang cocok.</td></tr>'; return; }\n" +
    "    listEl.innerHTML = res.data.map(function (u) {\n" +
    "      var addr = [u.address, u.regency_name, u.province_name].filter(Boolean).join(', ') || 'Alamat belum tersedia';\n" +
    "      return '<tr><td><code>' + esc(u.code) + '</code></td><td><strong>' + esc(u.name) + '</strong><br/><span style=\"color:var(--muted)\">' + esc(addr) + '</span></td><td>' + esc(u.type || '-') + '</td><td>' + esc(u.accreditation || '-') + '</td></tr>';\n" +
    "    }).join('');\n" +
    "  }).catch(function (err) { if (mySeq !== uniSeq) return; metaEl.textContent = 'Gagal mencari kampus: ' + err.message; listEl.innerHTML = '<tr><td colspan=\"4\">Gagal mencari kampus: ' + esc(err.message) + '. Periksa koneksi lalu tekan Cari lagi.</td></tr>'; metaEl.setAttribute('tabindex', '-1'); metaEl.focus(); });\n" +
    "}\n" +
    "$('btn-u-search').addEventListener('click', runUniversitySearch);\n" +
    "$('u-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') runUniversitySearch(); });\n" +
    "client.getUniversityProvinces().then(function (provs) {\n" +
    "  var sel = $('u-prov');\n" +
    "  var selFrag = document.createDocumentFragment();\n" +
    "  (provs || []).forEach(function (pr) {\n" +
    "    var opt = document.createElement('option');\n" +
    "    opt.value = pr.province_name || pr.slug || ''; opt.textContent = (pr.province_name || pr.slug || '-') + ' (' + fmt(pr.total) + ')';\n" +
    "    selFrag.appendChild(opt);\n" +
    "  });\n" +
    "  sel.appendChild(selFrag);\n" +
    "  $('u-meta').textContent = 'Indeks kampus siap. Ketik nama lalu tekan Cari.';\n" +
    "}).catch(function (err) { $('u-meta').textContent = 'Gagal memuat indeks kampus (' + err.message + '). Muat ulang halaman untuk mencoba lagi.'; });\n" +
    "</script>";

  return {
    file: "kampus.html",
    title: "Direktori Kampus · IkiApi",
    desc: "Direktori perguruan tinggi Indonesia PDDikti: cari nama kampus, filter provinsi, akreditasi.",
    body, script,
  };
}

// ------------------------------------------------------------------ peta ---
export const LEAFLET_CSS_SRI = "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H";
export const LEAFLET_JS_SRI = "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH";

function pagePeta() {
  const body =
    pagehead("Spasial · GPS", "Peta Interaktif & Cari Sekolah Terdekat", "552 poligon GeoJSON provinsi dan kab/kota. Klik poligon untuk zoom, klik kanan atau tombol tengah peta untuk cari sekolah dalam radius GPS.") +
    '<section class="card"><h2 class="mt-0">Jelajahi peta</h2>' +
    '<div class="form-row" style="margin-bottom:10px">' +
    '<div class="field"><label for="map-prov">Fokus provinsi</label><select id="map-prov"><option value="">38 Provinsi (Nasional)</option></select></div>' +
    '<div class="field"><label for="map-radius">Radius GPS</label><select id="map-radius"><option value="1">Radius 1 km</option><option value="3">Radius 3 km</option><option value="5" selected>Radius 5 km</option><option value="10">Radius 10 km</option></select></div>' +
 '<button class="btn btn-primary" id="btn-map-jakarta">Contoh radius Jakarta (Monas)</button>' +
    '<button class="btn" id="btn-map-center">Cari di tengah peta</button>' +
 '<button class="btn" id="btn-map-reset">Atur ulang</button>' +
    "</div>" +
 '<div id="map" role="region" aria-label="Peta Indonesia"></div>' +
    '<p class="meta-line" id="map-info" role="status">Memuat peta…</p>' +
    "</section>";

  const head =
    '  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="' + LEAFLET_CSS_SRI + '" crossorigin="anonymous" />\n';

  const script =
    '  <script defer src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="' + LEAFLET_JS_SRI + '" crossorigin="anonymous"></script>\n' +
    '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var fmt = Iki.fmt, esc = Iki.esc, $ = Iki.$;\n" +
 "var mapInstance = null, geoLayer = null, nearbyLayer = null;\n" +
 "var RM = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;\n" +
    "var polySeq = 0, nearSeq = 0;\n" +
    "function loadProvincePolygons() {\n" +
    "  var mySeq = ++polySeq;\n" +
    "  $('map-info').textContent = 'Memuat poligon provinsi…';\n" +
    "  return client.getProvinceGeoJson().then(function (fc) {\n" +
    "    if (mySeq !== polySeq) return;\n" +
    "    if (geoLayer) geoLayer.remove();\n" +
    "    if (nearbyLayer) nearbyLayer.remove();\n" +
    "    geoLayer = window.L.geoJSON(fc, { style: { color: '#B91C1C', weight: 1.2, fillColor: '#B91C1C', fillOpacity: 0.1 },\n" +
    "      onEachFeature: function (feat, layer) {\n" +
    "        var p = feat.properties || {};\n" +
    "        layer.bindTooltip(esc(p.name || '-') + ' (Dagri: ' + esc(p.kemendagri_code || '-') + ')');\n" +
    "        layer.on('click', function () { if (p.kemendagri_code) loadKabupatenPolygons(p.kemendagri_code, p.name); });\n" +
    "      } }).addTo(mapInstance);\n" +
    "    var nFeat = (fc.features || []).length;\n" +
    "    if (nFeat > 0) { try { mapInstance.fitBounds(geoLayer.getBounds(), { padding: [16, 16], animate: !RM }); } catch (e) {} }\n" +
    "    $('map-info').textContent = nFeat > 0 ? 'Menampilkan ' + nFeat + ' poligon provinsi. Klik poligon untuk zoom kab/kota.' : 'GeoJSON provinsi kosong: tidak ada poligon untuk ditampilkan.';\n" +
    "  });\n" +
    "}\n" +
    "function loadKabupatenPolygons(dagriCode, labelName) {\n" +
    "  var infoEl = $('map-info');\n" +
    "  var mySeq = ++polySeq;\n" +
    "  infoEl.textContent = 'Memuat batas kab/kota kode Kemendagri ' + dagriCode + '…';\n" +
    "  client.getRegencyGeoJson(dagriCode).then(function (fc) {\n" +
    "    if (mySeq !== polySeq) return;\n" +
    "    if (geoLayer) geoLayer.remove();\n" +
    "    geoLayer = window.L.geoJSON(fc, { style: { color: '#991B1B', weight: 1.3, fillColor: '#1D4ED8', fillOpacity: 0.14 },\n" +
    "      onEachFeature: function (feat, layer) {\n" +
    "        var p = feat.properties || {};\n" +
    "        layer.bindPopup('<strong>' + esc(p.name || '-') + '</strong><br/>Dapodik: ' + esc(p.dapodik_code || '-') + '<br/>Kemendagri: ' + esc(p.kemendagri_code || '-') + '<br/>BPS: ' + esc(p.bps_code || '-'));\n" +
    "      } }).addTo(mapInstance);\n" +
    "    var nKab = (fc.features || []).length;\n" +
    "    if (nKab > 0) { try { mapInstance.fitBounds(geoLayer.getBounds(), { padding: [18, 18], animate: !RM }); } catch (e) {} }\n" +
    "    infoEl.textContent = nKab > 0 ? 'Menampilkan ' + nKab + ' poligon kab/kota di ' + (labelName || dagriCode) + '.' : 'GeoJSON ' + (labelName || dagriCode) + ' kosong: tidak ada poligon kab/kota.';\n" +
    "  }).catch(function (err) { if (mySeq !== polySeq) return; infoEl.textContent = 'Gagal memuat GeoJSON kab/kota: ' + err.message + '. Pilih provinsi lain atau muat ulang halaman.'; });\n" +
    "}\n" +
    "function plotNearbyAt(lat, lng) {\n" +
    "  var radiusKm = Number($('map-radius').value || 5);\n" +
    "  var infoEl = $('map-info');\n" +
    "  if (!mapInstance || typeof window.L === 'undefined') { infoEl.textContent = 'Peta Leaflet belum termuat (mode luring). File GeoJSON tetap tersedia di /v1/geojson/provinces.geojson.'; return; }\n" +
    "  var mySeq = ++nearSeq;\n" +
    "  infoEl.textContent = 'Mencari sekolah dalam radius ' + radiusKm + ' km…';\n" +
    "  client.findNearbySchools({ lat: lat, lng: lng, radiusKm: radiusKm, limit: 60 }).then(function (res) {\n" +
    "    if (mySeq !== nearSeq || !mapInstance || typeof window.L === 'undefined') return;\n" +
    "    if (nearbyLayer) nearbyLayer.remove();\n" +
    "    nearbyLayer = window.L.layerGroup().addTo(mapInstance);\n" +
    "    window.L.circle([lat, lng], { radius: radiusKm * 1000, color: '#B91C1C', weight: 1.5, fillColor: '#B91C1C', fillOpacity: 0.08 }).addTo(nearbyLayer);\n" +
    "    (res.data || []).filter(function (s) { return s.coordinates && typeof s.coordinates.lat === 'number' && typeof s.coordinates.lng === 'number' && Number.isFinite(s.coordinates.lat) && Number.isFinite(s.coordinates.lng) && s.coordinates.lat >= -90 && s.coordinates.lat <= 90 && s.coordinates.lng >= -180 && s.coordinates.lng <= 180; }).forEach(function (s) {\n" +
    "      window.L.circleMarker([s.coordinates.lat, s.coordinates.lng], { radius: 5, color: '#991B1B', fillColor: '#DC2626', fillOpacity: 0.9 })\n" +
    "        .bindPopup('<strong>' + esc(s.name) + '</strong><br/>NPSN: ' + esc(s.npsn) + ' (' + esc(s.stage || '-') + ')<br/>Jarak: ' + esc(s.distance_km) + ' km')\n" +
    "        .addTo(nearbyLayer);\n" +
    "    });\n" +
    "    mapInstance.setView([lat, lng], radiusKm <= 5 ? 13 : 11, { animate: !RM });\n" +
    "    infoEl.textContent = 'Ditemukan ' + fmt(res.meta.total_within_radius) + ' sekolah dalam radius ' + radiusKm + ' km (' + res.meta.tiles_scanned + ' ubin).';\n" +
    "  }).catch(function (err) { if (mySeq !== nearSeq) return; infoEl.textContent = 'Gagal mencari radius GPS: ' + err.message + '. Coba titik atau radius lain.'; });\n" +
    "}\n" +
    "function reloadProvinces() { var p = loadProvincePolygons(); var s = polySeq; p.catch(function (err) { if (s !== polySeq) return; $('map-info').textContent = 'Gagal memuat poligon provinsi: ' + err.message + '. Muat ulang halaman untuk mencoba lagi.'; }); }\n" +
    "$('map-prov').addEventListener('change', function (e) {\n" +
    "  if (!mapInstance) { $('map-info').textContent = 'Peta Leaflet belum termuat (mode luring). Pilih provinsi tidak bisa ditampilkan.'; return; }\n" +
    "  if (!e.target.value) reloadProvinces();\n" +
    "  else loadKabupatenPolygons(e.target.value, e.target.options[e.target.selectedIndex].text);\n" +
    "});\n" +
    "$('btn-map-reset').addEventListener('click', function () { $('map-prov').value = ''; if (!mapInstance) { $('map-info').textContent = 'Peta Leaflet belum termuat (mode luring).'; return; } reloadProvinces(); });\n" +
    "$('btn-map-jakarta').addEventListener('click', function () { plotNearbyAt(-6.1754, 106.8272); });\n" +
    "$('btn-map-center').addEventListener('click', function () {\n" +
    "  if (!mapInstance) { $('map-info').textContent = 'Peta Leaflet belum termuat (mode luring).'; return; }\n" +
    "  var c = mapInstance.getCenter(); plotNearbyAt(c.lat, c.lng);\n" +
    "});\n" +
    "if (typeof window.L === 'undefined') {\n" +
    "  $('map-info').textContent = 'Leaflet CDN tidak termuat (mode luring). File GeoJSON tetap tersedia di /v1/geojson/provinces.geojson.';\n" +
    "} else {\n" +
    "  mapInstance = window.L.map('map', { fadeAnimation: !RM, zoomAnimation: !RM }).setView([-2.5, 118.0], 5);\n" +
    "  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href=\"https://www.openstreetmap.org/copyright\" target=\"_blank\" rel=\"noopener\">OpenStreetMap</a>', maxZoom: 18 }).addTo(mapInstance);\n" +
    "  mapInstance.on('contextmenu', function (ev) { plotNearbyAt(ev.latlng.lat, ev.latlng.lng); });\n" +
    "  reloadProvinces();\n" +
    "}\n" +
    "client.getProvinces({ national: true }).then(function (provs) {\n" +
    "  var sel = $('map-prov');\n" +
    "  var selFrag = document.createDocumentFragment();\n" +
    "  (provs || []).forEach(function (p) {\n" +
    "    if (!p.kemendagri_code) return;\n" +
    "    var opt = document.createElement('option'); opt.value = p.kemendagri_code;\n" +
    "    opt.textContent = p.name + ' (' + p.kemendagri_code + ')'; selFrag.appendChild(opt);\n" +
    "  });\n" +
    "  sel.appendChild(selFrag);\n" +
    "}).catch(function () {});\n" +
    "</script>";

  return {
    file: "peta.html",
    title: "Peta & GPS · IkiApi",
    desc: "Peta interaktif Indonesia: 552 poligon GeoJSON provinsi dan kab/kota, cari sekolah terdekat dalam radius GPS.",
    body, script, head,
  };
}

// -------------------------------------------------------------- analitik ---
function pageAnalitik() {
  const body =
    pagehead("Agregat · Nasional", "Analitik Nasional", "Agregat 561 ribu sekolah: akreditasi, status negeri/swasta, GPS, listrik, internet, dan rasio guru-siswa.") +
    '<div class="grid-2">' +
    '<section class="card"><h2>Indikator utama (%)</h2><div id="analytics-bars">Memuat analitik…</div></section>' +
    '<section class="card"><h2>Detail agregat</h2><p class="sub">Total, rasio, sebaran akreditasi, dan 8 kab/kota teratas.</p><pre id="out-analytics">Memuat /v1/analytics/national.json …</pre></section>' +
    "</div>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var esc = Iki.esc, $ = Iki.$;\n" +
    "Promise.all([client.getNationalAnalytics().catch(function () { return null; }), client.getRankings().catch(function () { return null; })]).then(function (pair) {\n" +
    "  var analytics = pair[0], rankings = pair[1];\n" +
    "  if (!analytics) { $('analytics-bars').textContent = 'Analitik belum tersedia (berkas analitik tidak termuat). Muat ulang halaman untuk mencoba lagi.'; $('out-analytics').textContent = 'Analitik belum tersedia (berkas analitik tidak termuat). Muat ulang halaman untuk mencoba lagi.'; return; }\n" +
    "  var rates = analytics.rates_pct || {};\n" +
    "  var entries = [['Akreditasi A', rates.accreditation_a_pct], ['Terakreditasi (A/B/C)', rates.accredited_abc_pct], ['Sekolah Negeri', rates.negeri_pct], ['Sekolah Swasta', rates.swasta_pct], ['Punya Koordinat GPS', rates.coordinates_pct], ['Listrik PLN', rates.pln_pct], ['Akses Internet', rates.internet_pct]];\n" +
    "  $('analytics-bars').innerHTML = entries.map(function (e) {\n" +
    "    var v = e[1] ?? 0;\n" +
    "    var miss = e[1] === null || e[1] === undefined || e[1] === '';\n" +
    "    return '<div class=\"bar-row\"><span>' + esc(e[0]) + '</span><div class=\"bar-track\" aria-hidden=\"true\"><div class=\"bar-fill\" style=\"width:' + Math.min(100, Math.max(0, Number(v) || 0)) + '%\"></div></div><span>' + (miss ? '-' : esc(v) + '%') + '</span></div>';\n" +
    "  }).join('');\n" +
    "  $('out-analytics').textContent = JSON.stringify({ totals: analytics.totals, ratios: analytics.ratios, by_accreditation: analytics.by_accreditation, top_regencies: ((rankings || {}).top_regencies_by_schools || []).slice(0, 8) }, null, 2);\n" +
    "}).catch(function (err) {\n" +
    "  $('analytics-bars').textContent = 'Gagal merender analitik: ' + err.message + '. Muat ulang halaman untuk mencoba lagi.';\n" +
    "  $('out-analytics').textContent = 'Gagal merender analitik: ' + err.message + '. Muat ulang halaman untuk mencoba lagi.';\n" +
    "});\n" +
    "</script>";

  return {
    file: "analitik.html",
    title: "Analitik Nasional · IkiApi",
    desc: "Analitik 561 ribu sekolah Indonesia: akreditasi, negeri/swasta, GPS, listrik, internet, rasio guru-siswa.",
    body, script,
  };
}

// -------------------------------------------------------------- kualitas ---
function pageKualitas() {
  const body =
    pagehead("Quality Gate", "Kualitas & Validasi", "Setiap rilis melewati quality gate: skor validitas, kelengkapan field, sampel anomali, dan diff antar snapshot. Status: <span class=\"lbl\" id=\"badge-status\" role=\"status\">…</span>") +
    '<div class="grid-2">' +
    '<section class="card"><h2>Kelengkapan field (%)</h2><div id="quality-bars">Memuat laporan validasi…</div></section>' +
    '<section class="card"><h2>Ringkasan &amp; diff terbaru</h2><pre id="out-quality">Memuat /v1/quality-report.json …</pre></section>' +
    "</div>" +
    '<section class="card"><h2>Artefak kualitas</h2><p class="sub">File mentah untuk audit independen.</p>' +
    '<div class="form-row"><a class="btn" href="./v1/quality-report.json">quality-report.json</a><a class="btn" href="./v1/diff-latest.json">diff-latest.json</a><a class="btn" href="./v1/changelog.json">changelog.json</a><a class="btn" href="./v1/anomalies-sample.json">anomalies-sample.json</a></div>' +
    "</section>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var esc = Iki.esc, $ = Iki.$, fmt = Iki.fmt;\n" +
    "Promise.all([client.getQualityReport().catch(function () { return null; }), client.getDiffLatest().catch(function () { return null; })]).then(function (pair) {\n" +
    "  var quality = pair[0], diff = pair[1];\n" +
    "  if (!quality) { $('quality-bars').textContent = 'Laporan kualitas belum tersedia.'; $('out-quality').textContent = 'Laporan kualitas belum tersedia.'; var b0 = $('badge-status'); b0.textContent = 'BELUM TERSEDIA'; b0.className = 'lbl lbl-warn'; return; }\n" +
    "  var schools = quality.schools || {};\n" +
    "  var badge = $('badge-status');\n" +
    "  badge.textContent = quality.overall_status === 'passed' ? 'LOLOS VALIDASI' : 'ADA PERINGATAN';\n" +
    "  badge.className = 'lbl ' + (quality.overall_status === 'passed' ? 'lbl-ok' : 'lbl-warn');\n" +
    "  var bars = Object.entries(schools.completeness_pct || {}).map(function (kv) {\n" +
    "    return '<div class=\"bar-row\"><span>' + esc(kv[0]) + '</span><div class=\"bar-track\" aria-hidden=\"true\"><div class=\"bar-fill green\" style=\"width:' + Math.min(100, Math.max(0, Number(kv[1]) || 0)) + '%\"></div></div><span>' + (kv[1] === null || kv[1] === undefined || kv[1] === '' ? '-' : esc(kv[1]) + '%') + '</span></div>';\n" +
    "  }).join('');\n" +
    "  $('quality-bars').innerHTML = bars || 'Belum ada metrik sekolah.';\n" +
    "  var tiers = Object.entries(schools.tiers || {}).map(function (kv) {\n" +
    "    var desc = (schools.tiers_desc || {})[kv[0]] || '';\n" +
    "    return '<div class=\"bar-row\"><span>' + esc(kv[0]) + '</span><b>' + fmt(kv[1]) + '</b><span class=\"muted\">' + esc(desc) + '</span></div>';\n" +
    "  }).join('');\n" +
    "  if (tiers) $('quality-bars').innerHTML += '<h3>Tingkat data</h3>' + tiers;\n" +
    "  $('out-quality').textContent = JSON.stringify({ overall_status: quality.overall_status, schools_tiers: schools.tiers, warning_counts: schools.warning_counts, wilayah_geojson: (quality.wilayah_geojson || {}).totals, latest_diff: (diff || {}).totals || null }, null, 2);\n" +
    "}).catch(function (err) {\n" +
    "  $('quality-bars').textContent = 'Gagal merender laporan kualitas: ' + err.message + '. Muat ulang halaman untuk mencoba lagi.';\n" +
    "  $('out-quality').textContent = 'Gagal merender laporan kualitas: ' + err.message + '. Muat ulang halaman untuk mencoba lagi.';\n" +
    "  var bE = $('badge-status'); bE.textContent = 'RENDER GAGAL'; bE.className = 'lbl lbl-warn';\n" +
    "});\n" +
    "</script>";

  return {
    file: "kualitas.html",
    title: "Kualitas & Validasi · IkiApi",
    desc: "Quality gate IkiApi: skor validitas, kelengkapan field, anomali, dan diff antar snapshot data.",
    body, script,
  };
}

// ----------------------------------------------------------------- unduh ---
function pageUnduh() {
  const body =
    pagehead("Dataset · SDK", "Unduh & SDK", "Dump penuh tervalidasi via GitHub Releases, tiga SDK zero-dependency, dan Web Components siap tempel.") +
    '<section class="card"><h2>Dataset penuh (GitHub Releases)</h2>' +
    '<div class="dl-grid">' +
    '<a class="dl-btn" href="__RELEASE_BASE__/schools-full.ndjson.gz"><span><strong>schools-full.ndjson.gz</strong><span>Seluruh sekolah, 1 baris 1 JSON</span></span><span aria-hidden="true">↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/schools-full.csv.gz"><span><strong>schools-full.csv.gz</strong><span>Seluruh sekolah format CSV</span></span><span aria-hidden="true">↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/wilayah-indonesia.json.gz"><span><strong>wilayah-indonesia.json.gz</strong><span>Wilayah 4 level + crosswalk</span></span><span aria-hidden="true">↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/wilayah-indonesia.csv.gz"><span><strong>wilayah-indonesia.csv.gz</strong><span>Wilayah format CSV</span></span><span aria-hidden="true">↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/provinces-indonesia.geojson.gz"><span><strong>provinces-indonesia.geojson.gz</strong><span>38 poligon provinsi</span></span><span aria-hidden="true">↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/regencies-indonesia.geojson.gz"><span><strong>regencies-indonesia.geojson.gz</strong><span>514 poligon kab/kota</span></span><span aria-hidden="true">↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/iki-api-seed.sql.gz"><span><strong>iki-api-seed.sql.gz</strong><span>Seed SQL Postgres/MySQL</span></span><span aria-hidden="true">↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/iki-api.sqlite.gz"><span><strong>iki-api.sqlite.gz</strong><span>SQLite + FTS5 siap query</span></span><span aria-hidden="true">↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/SHA256SUMS.txt"><span><strong>SHA256SUMS.txt</strong><span>Checksum verifikasi</span></span><span aria-hidden="true">↓</span></a>' +
    "</div></section>" +
    '<section class="card"><h2>Contoh kode</h2>' +
    '<div class="tabs"><button class="btn" data-lang="sdk" aria-pressed="true">JS/TS SDK</button><button class="btn" data-lang="python" aria-pressed="false">Python SDK</button><button class="btn" data-lang="php" aria-pressed="false">PHP SDK</button><button class="btn" data-lang="nearby" aria-pressed="false">GPS Terdekat</button><button class="btn" data-lang="selfhost" aria-pressed="false">Self-Host / Docker</button><button class="btn" data-lang="curl" aria-pressed="false">cURL</button></div>' +
    '<pre id="code-snippet"></pre></section>' +
    '<div class="grid-2">' +
    '<section class="card"><h2>Coba: <code>&lt;iki-api-region-picker&gt;</code></h2>' +
    '<iki-api-region-picker id="demo-region-widget" base-url="."></iki-api-region-picker>' +
    "<pre id=\"out-widget-region\">Pilih wilayah di atas untuk melihat payload event 'iki-api-change'.</pre></section>" +
    '<section class="card"><h2>Coba: <code>&lt;iki-api-school-picker&gt;</code></h2>' +
    '<iki-api-school-picker id="demo-school-widget" base-url="."></iki-api-school-picker>' +
    "<pre id=\"out-widget-school\">Cari &amp; klik sekolah di atas untuk melihat payload event 'iki-api-select'.</pre></section>" +
    "</div>" +
    '<section class="card"><h2>Galeri integrasi per framework</h2>' +
    '<p class="sub">Pola yang sama di semua stack: muat 1 file widget, pasang elemen, dengar event.</p>' +
    '<div class="tabs"><button class="btn" data-fw="html" aria-pressed="true">HTML</button><button class="btn" data-fw="react" aria-pressed="false">React</button><button class="btn" data-fw="vue" aria-pressed="false">Vue</button><button class="btn" data-fw="blade" aria-pressed="false">Laravel Blade</button><button class="btn" data-fw="php" aria-pressed="false">PHP Native</button></div>' +
    '<pre id="fw-snippet"></pre>' +
    '<form action="https://codepen.io/pen/define" method="POST" target="_blank" style="margin-top:10px">' +
    '<input type="hidden" name="data" id="codepen-data" value="" />' +
    '<button class="btn" type="submit">Buka demo HTML di CodePen</button></form></section>';

  const script =
    '  <script type="module" src="./widgets/iki-api-widgets.mjs"></script>\n' +
    "<script>\n" +
    "(function () {\n" +
    "  var SNIPPETS = {\n" +
    "    sdk: 'import { createIkiApiClient } from \"__PAGES_BASE_URL__/sdk/iki-api.mjs\";\\n\\n' +\n" +
    "      'const api = createIkiApiClient();\\n' +\n" +
    "      'const analytics = await api.getNationalAnalytics();\\n' +\n" +
    "      'const sma = await api.searchSchools({ regencyCode: \"026600\", stage: \"SMA\", accreditation: \"A\" });\\n' +\n" +
    "      'console.log(analytics.rates_pct, sma.meta);',\n" +
    "    python: '# Unduh 1 file zero-dependency SDK: curl -O __PAGES_BASE_URL__/sdk/iki_api.py\\n' +\n" +
    "      'from iki_api import IkiApiClient\\n\\n' +\n" +
    "      'api = IkiApiClient()\\n' +\n" +
    "      'school = api.get_school_by_npsn(\"20223819\")\\n' +\n" +
    "      'nearby = api.find_nearby_schools(-6.1754, 106.8272, radius_km=3, stage=\"SMA\")\\n' +\n" +
    "      'print(school[\"name\"], nearby[\"meta\"])',\n" +
    "    php: '<?php\\n// Unduh 1 file zero-dependency SDK: curl -O __PAGES_BASE_URL__/sdk/IkiApiClient.php\\n' +\n" +
    "      'require_once \"IkiApiClient.php\";\\n\\n' +\n" +
    "      '$api = new IkiApiClient();\\n' +\n" +
    "      '$school = $api->getSchoolByNpsn(\"20223819\");\\n' +\n" +
    "      '$nearby = $api->findNearbySchools(-6.1754, 106.8272, 3.0, \"SMA\");\\n' +\n" +
    "      'print_r([$school[\"name\"] ?? null, $nearby[\"total_within_radius\"]]);',\n" +
    "    nearby: 'import { createIkiApiClient } from \"__PAGES_BASE_URL__/sdk/iki-api.mjs\";\\n\\n' +\n" +
    "      'const api = createIkiApiClient();\\n' +\n" +
    "      'const nearby = await api.findNearbySchools({ lat: -6.1754, lng: 106.8272, radiusKm: 3, stage: \"SMA\" });\\n' +\n" +
    "      'console.log(nearby.meta, nearby.data);',\n" +
    "    selfhost: '# Self-Hosted REST API (zero-dependency, port 8787)\\nnpm run serve\\n\\n' +\n" +
    "      '# Docker Compose di VPS\\ndocker compose up -d --build\\n\\n' +\n" +
    "      '# Cloudflare Workers Edge Rp 0\\nnpx wrangler deploy -c workers/wrangler.toml',\n" +
    "    curl: 'curl -s \"__PAGES_BASE_URL__/v1/analytics/national.json\" | jq \".rates_pct\"\\n' +\n" +
    "      'PTR=$(curl -s \"__PAGES_BASE_URL__/v1/schools/npsn/20/20223.json\" | jq -r \".\\\"20223819\\\" | join(\\\"/\\\")\")\\n' +\n" +
    "      'curl -s \"__PAGES_BASE_URL__/v1/schools/district/$PTR.json\" | jq \\'.data[] | select(.npsn==\"20223819\")\\'',\n" +
    "  };\n" +
    "  function show(lang, btn) {\n" +
    "    document.getElementById('code-snippet').textContent = SNIPPETS[lang] || SNIPPETS.sdk;\n" +
    "    document.querySelectorAll('[data-lang]').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });\n" +
    "  }\n" +
    "  document.querySelectorAll('[data-lang]').forEach(function (btn) {\n" +
    "    btn.addEventListener('click', function () { show(btn.dataset.lang, btn); });\n" +
    "  });\n" +
    "  show('sdk', document.querySelector('[data-lang=\"sdk\"]'));\n" +
    "  var FW = {\n" +
    "    html: '<script type=\"module\" src=\"__PAGES_BASE_URL__/widgets/iki-api-widgets.mjs\"><\\/script>\\n\\n' +\n" +
    "      '<iki-api-region-picker theme=\"dark\"><\\/iki-api-region-picker>\\n' +\n" +
    "      '<iki-api-school-picker regency-code=\"026600\" stage=\"SMA\"><\\/iki-api-school-picker>\\n\\n' +\n" +
    "      '<script>\\n' +\n" +
    "      '  document.querySelector(\"iki-api-school-picker\")\\n' +\n" +
    "      '    .addEventListener(\"iki-api-select\", (e) => console.log(e.detail.npsn));\\n' +\n" +
    "      '<\\/script>',\n" +
    "    react: 'import { useEffect, useRef } from \"react\";\\n\\n' +\n" +
    "      'export default function SekolahPicker({ onPilih }) {\\n' +\n" +
    "      '  const ref = useRef(null);\\n' +\n" +
    "      '  useEffect(() => {\\n' +\n" +
    "      '    import(\"__PAGES_BASE_URL__/widgets/iki-api-widgets.mjs\");\\n' +\n" +
    "      '    const el = ref.current;\\n' +\n" +
    "      '    const fn = (e) => onPilih(e.detail);\\n' +\n" +
    "      '    el.addEventListener(\"iki-api-select\", fn);\\n' +\n" +
    "      '    return () => el.removeEventListener(\"iki-api-select\", fn);\\n' +\n" +
    "      '  }, [onPilih]);\\n' +\n" +
    "      '  return <iki-api-school-picker ref={ref} regency-code=\"026600\" stage=\"SMA\" />;\\n' +\n" +
    "      '}',\n" +
    "    vue: '<script setup>\\n' +\n" +
    "      'import { onMounted, ref } from \"vue\";\\n' +\n" +
    "      'const npsn = ref(\"\");\\n' +\n" +
    "      'onMounted(() => import(\"__PAGES_BASE_URL__/widgets/iki-api-widgets.mjs\"));\\n' +\n" +
    "      '<\\/script>\\n\\n' +\n" +
    "      '<template>\\n' +\n" +
    "      '  <iki-api-school-picker regency-code=\"026600\" stage=\"SMA\"\\n' +\n" +
    "      '    @iki-api-select=\"npsn = $event.detail.npsn\" />\\n' +\n" +
    "      '  <p>NPSN terpilih: {{ npsn }}</p>\\n' +\n" +
    "      '<\\/template>',\n" +
    "    blade: '{{-- resources/views/sekolah.blade.php --}}\\n' +\n" +
    "      '<iki-api-region-picker id=\"wil\"></iki-api-region-picker>\\n' +\n" +
    "      '<iki-api-school-picker id=\"sek\" stage=\"SMA\"></iki-api-school-picker>\\n' +\n" +
    "      '<input type=\"hidden\" name=\"npsn\" id=\"npsn\">\\n\\n' +\n" +
    "      '@push(\"scripts\")\\n' +\n" +
    "      '<script type=\"module\" src=\"__PAGES_BASE_URL__/widgets/iki-api-widgets.mjs\"><\\/script>\\n' +\n" +
    "      '<script type=\"module\">\\n' +\n" +
    "      '  const wil = document.getElementById(\"wil\");\\n' +\n" +
    "      '  const sek = document.getElementById(\"sek\");\\n' +\n" +
    "      '  wil.addEventListener(\"iki-api-change\", (e) => { sek.setAttribute(\"regency-code\", e.detail.regency.dapodik_code); });\\n' +\n" +
    "      '  sek.addEventListener(\"iki-api-select\", (e) => { document.getElementById(\"npsn\").value = e.detail.npsn; });\\n' +\n" +
    "      '<\\/script>\\n' +\n" +
    "      '@endpush',\n" +
    "    php: '<?php\\n// Tanpa composer: 1 file SDK stdlib\\n' +\n" +
    "      'require_once __DIR__ . \"/IkiApiClient.php\"; // curl -O __PAGES_BASE_URL__/sdk/IkiApiClient.php\\n\\n' +\n" +
    "      '$api = new IkiApiClient();\\n' +\n" +
    "      '$prov = $api->getProvinces();          // 38 provinsi\\n' +\n" +
    "      '$sma = $api->searchSchools(\"\", \"026600\", \"\", \"SMA\"); // SMA di Depok\\n' +\n" +
    "      '$s = $api->getSchoolByNpsn($_GET[\"npsn\"] ?? \"20223819\");\\n' +\n" +
    "      'echo htmlspecialchars($s[\"name\"] ?? \"tidak ketemu\");',\n" +
    "  };\n" +
    "  function showFw(fw, btn) {\n" +
    "    document.getElementById('fw-snippet').textContent = FW[fw] || FW.html;\n" +
    "    document.querySelectorAll('[data-fw]').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });\n" +
    "  }\n" +
    "  document.querySelectorAll('[data-fw]').forEach(function (btn) {\n" +
    "    btn.addEventListener('click', function () { showFw(btn.dataset.fw, btn); });\n" +
    "  });\n" +
    "  showFw('html', document.querySelector('[data-fw=\"html\"]'));\n" +
    "  document.getElementById('codepen-data').value = JSON.stringify({ title: 'IkiApi Widget Demo', html: FW.html });\n" +
    "  document.getElementById('demo-region-widget').addEventListener('iki-api-change', function (ev) {\n" +
    "    document.getElementById('out-widget-region').textContent = JSON.stringify(ev.detail, null, 2);\n" +
    "  });\n" +
    "  document.getElementById('demo-school-widget').addEventListener('iki-api-select', function (ev) {\n" +
    "    document.getElementById('out-widget-school').textContent = JSON.stringify(ev.detail, null, 2);\n" +
    "  });\n" +
    "  setTimeout(function () {\n" +
    "    var blocked = 'Widget tidak termuat (pemblokir konten memblokir ./widgets/ atau berkas belum ter-build). Muat ulang tanpa pemblokir atau pakai SDK langsung.';\n" +
    "    if (!window.customElements || !customElements.get('iki-api-region-picker')) document.getElementById('out-widget-region').textContent = blocked;\n" +
    "    if (!window.customElements || !customElements.get('iki-api-school-picker')) document.getElementById('out-widget-school').textContent = blocked;\n" +
    "  }, 4000);\n" +
    "})();\n" +
    "</script>";

  return {
    file: "unduh.html",
    title: "Unduh & SDK · IkiApi",
    desc: "Unduh dataset Indonesia: NDJSON, CSV, GeoJSON, SQL, SQLite FTS5. SDK JS, Python, PHP dan Web Components.",
    body, script,
  };
}

// ---------------------------------------------------------------- sumber ---
function pageSumber() {
  const body =
    pagehead("Atribusi · Ekosistem", "Sumber Data & Atribusi", "IkiApi berdiri di atas data pemerintah dan kerja komunitas. Sumber primer dipakai langsung di pipeline; sisanya dirujuk sebagai endpoint pelengkap.") +
    '<section class="card"><h2>Atribusi</h2><div class="src-grid">' +
    '<div class="src-card primary"><div class="src-head"><span class="src-name">Kemendikdasmen 2027</span><span class="src-flags"><span class="lbl lbl-brand">primer</span></span></div>' +
    '<p class="src-desc">Sekolah Kita + Portal Data: 561 ribu sekolah, wilayah Dapodik/Kemendagri/BPS, GeoJSON nasional.</p>' +
    '<div class="src-links"><a href="https://sekolah.data.kemendikdasmen.go.id/" target="_blank" rel="noopener">Sekolah Kita</a><a href="https://api.data.belajar.id/data-portal-backend" target="_blank" rel="noopener">Portal Data</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">edwardsamuel/Wilayah-Administratif-Indonesia</span><span class="src-flags"><span class="lbl">MIT</span><span class="lbl">cadangan</span></span></div>' +
    '<p class="src-desc">Seed CSV 80.534 desa oleh Edward Samuel Pasaribu; dipakai bila sumber primer gagal (<code>--source edwardsamuel</code>).</p>' +
    '<div class="src-links"><a href="https://github.com/edwardsamuel/Wilayah-Administratif-Indonesia" target="_blank" rel="noopener">GitHub</a></div></div>' +
    '<div class="src-card primary"><div class="src-head"><span class="src-name">Kemdiktisaintek via data.go.id</span><span class="src-flags"><span class="lbl lbl-brand">primer</span></span></div>' +
    '<p class="src-desc">"Data Perguruan Tinggi Tahun 2025" (Satu Data Indonesia): 4.303 kampus dengan kode, nama, bentuk, status, alamat, dan situs web. Tanpa akreditasi.</p>' +
    '<div class="src-links"><a href="https://data.go.id/dataset/dataset/data-perguruan-tinggi-tahun-2025" target="_blank" rel="noopener">data.go.id</a><a href="https://data.kemdiktisaintek.go.id/" target="_blank" rel="noopener">Open Data Kemdiktisaintek</a></div></div>' +
    '<div class="src-card primary"><div class="src-head"><span class="src-name">cahyadsn/wilayah</span><span class="src-flags"><span class="lbl">MIT</span><span class="lbl lbl-warn">★ 1.369</span><span class="lbl lbl-brand">primer</span></span></div>' +
    '<p class="src-desc">Seed desa 83.762 (Kepmendagri 300.2.2-2430/2025): 83.548 terpetakan ke kecamatan Dapodik (99.6%). Serta arsip Permendagri 137/2017, 72/2019, 58/2021.</p>' +
    '<div class="src-links"><a href="https://github.com/cahyadsn/wilayah" target="_blank" rel="noopener">GitHub</a><a href="https://wilayah.cahyadsn.com/" target="_blank" rel="noopener">Demo</a><a href="https://github.com/cahyadsn/wilayah_kodepos" target="_blank" rel="noopener">kodepos</a><a href="https://github.com/cahyadsn/wilayah_boundaries" target="_blank" rel="noopener">boundaries</a><a href="https://github.com/cahyadsn/wilayah_api" target="_blank" rel="noopener">API self-host</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">emsifa/api-wilayah-indonesia</span><span class="src-flags"><span class="lbl lbl-warn">★ 782</span><span class="lbl lbl-ok">coba langsung</span></span></div>' +
    '<p class="src-desc">API statis v2 (Muhammad Syifa): 38 provinsi, 514 kab/kota, 7.285 kecamatan, 83.762 desa + kode pos, lat/lng, poligon. Agregator cahyadsn.</p>' +
    '<div class="src-links"><a href="https://github.com/emsifa/api-wilayah-indonesia" target="_blank" rel="noopener">GitHub</a><a href="https://www.emsifa.com/api-wilayah-indonesia/" target="_blank" rel="noopener">Docs</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">guzfirdaus/Wilayah-Administrasi-Indonesia</span><span class="src-flags"><span class="lbl">MIT</span><span class="lbl lbl-warn">★ 247</span></span></div>' +
    '<p class="src-desc">CSV + SQL (MySQL/PostgreSQL) wilayah 4 level berbasis Permendagri 72/2019. Alternatif unduhan massal.</p>' +
    '<div class="src-links"><a href="https://github.com/guzfirdaus/Wilayah-Administrasi-Indonesia" target="_blank" rel="noopener">GitHub</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">wilayah.id</span><span class="src-flags"><span class="lbl">tautan saja</span></span></div>' +
    '<p class="src-desc">API JSON statis per level (sumber: cahyadsn), Kepmendagri 300.2.2-2138/2025. Tanpa header CORS jadi dibuka sebagai tautan.</p>' +
    '<div class="src-links"><a href="https://wilayah.id/" target="_blank" rel="noopener">Docs</a><a href="https://wilayah.id/api/provinces.json" target="_blank" rel="noopener">provinces.json</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">kodewilayah.web.id</span><span class="src-flags"><span class="lbl lbl-ok">coba langsung</span></span></div>' +
    '<p class="src-desc">REST langsung oleh Galih (gratis, tanpa kunci API): 4 endpoint + pencarian ?q=. Kode numerik gaya BPS.</p>' +
    '<div class="src-links"><a href="https://kodewilayah.web.id/" target="_blank" rel="noopener">Docs</a><a href="https://api.kodewilayah.web.id/provinces" target="_blank" rel="noopener">provinces</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">carikodepos.id</span><span class="src-flags"><span class="lbl">tautan saja</span></span></div>' +
    '<p class="src-desc">API 83 ribu+ kode pos: search, nearby GPS, trending, bulk (gratis, tanpa autentikasi, 500 permintaan/dtk). Tanpa CORS jadi dibuka sebagai tautan.</p>' +
    '<div class="src-links"><a href="https://carikodepos.id/api/docs" target="_blank" rel="noopener">API Docs</a><a href="https://carikodepos.id/" target="_blank" rel="noopener">Situs</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">kodepos.api.hizb.or.id</span><span class="src-flags"><span class="lbl lbl-ok">coba langsung</span></span></div>' +
    '<p class="src-desc">API kode pos + wilayah v1 gratis dengan CORS terbuka. Skema ID internal + lookup langsung per kode pos.</p>' +
    '<div class="src-links"><a href="https://kodepos.api.hizb.or.id/docs" target="_blank" rel="noopener">Docs</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">bahrye/api-wilayah-indonesia</span><span class="src-flags"><span class="lbl">MIT</span><span class="lbl">tautan saja</span></span></div>' +
    '<p class="src-desc">API wilayah + kode pos di Cloudflare (Pages + D1), respons Bahasa Indonesia. Tanpa CORS jadi dibuka sebagai tautan.</p>' +
    '<div class="src-links"><a href="https://github.com/bahrye/api-wilayah-indonesia" target="_blank" rel="noopener">GitHub</a><a href="https://api-wilayah-indo.pages.dev/" target="_blank" rel="noopener">Demo</a></div></div>' +
    "</div></section>" +
    '<div class="grid-2">' +
    '<section class="card"><h2>Coba API eksternal langsung</h2><p class="sub">Hanya API bendera <span class="lbl lbl-ok">coba langsung</span> yang bisa dicoba (CORS terbuka, tanpa kunci API).</p>' +
    '<div class="field"><label for="x-api">Penyedia API</label><select id="x-api"></select></div>' +
    '<div class="field"><label for="x-ep">Endpoint</label><select id="x-ep"></select></div>' +
    '<div class="form-row"><div class="field" style="flex:2 1 160px"><label for="x-param">Parameter</label><input id="x-param" placeholder="mis. 32.76.01" maxlength="200" /></div><button class="btn btn-primary" id="btn-x-try" aria-label="Coba API eksternal">Coba</button><button class="btn" id="btn-x-copy">Salin URL</button></div>' +
    "<pre id=\"out-x\">Pilih penyedia dan endpoint, lalu tekan Coba.</pre></section>" +
    '<section class="card"><h2>Endpoint tautan saja</h2><p class="sub">Tanpa CORS atau butuh kunci API: buka langsung di tab baru.</p>' +
    '<ul class="ext-list">' +
    '<li><code>wilayah.id/api/provinces.json</code><a class="lnk" href="https://wilayah.id/api/provinces.json" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>wilayah.id/api/regencies/32.json</code><a class="lnk" href="https://wilayah.id/api/regencies/32.json" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>wilayah.id/api/districts/32.76.json</code><a class="lnk" href="https://wilayah.id/api/districts/32.76.json" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>wilayah.id/api/villages/32.76.01.json</code><a class="lnk" href="https://wilayah.id/api/villages/32.76.01.json" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>carikodepos.id/api/postal-codes?search=depok</code><a class="lnk" href="https://carikodepos.id/api/docs" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>carikodepos.id/api/postal-codes/nearby?lat=&amp;lng=</code><a class="lnk" href="https://carikodepos.id/api/docs" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>api-wilayah-indo.pages.dev/api/provinsi</code><a class="lnk" href="https://api-wilayah-indo.pages.dev/api/provinsi" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>use.apiindonesia.id/api/v1/wilayah/provinsi</code><span class="lbl">butuh kunci API</span><a class="lnk" href="https://docs.apiindonesia.id/" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>api.apipedia.id/v1/kodepos</code><span class="lbl">butuh token</span><a class="lnk" href="https://apipedia.id/docs/kode-pos" target="_blank" rel="noopener">buka</a></li>' +
    "</ul></section>" +
    "</div>" +
    '<section class="card"><h2>Referensi resmi &amp; bacaan</h2><ul class="ext-list">' +
    '<li><span>Permendagri 58/2021: Kode &amp; Data Wilayah Administrasi Pemerintahan + Pulau (JDIH BPK, PDF)</span><a class="lnk" href="https://peraturan.bpk.go.id/Details/196233/permendagri-no-58-tahun-2021" target="_blank" rel="noopener">buka</a></li>' +
    '<li><span>Kepmendagri 300.2.2-2430/2025: pemutakhiran kode wilayah 2025 (via arsip cahyadsn)</span><a class="lnk" href="https://github.com/cahyadsn/wilayah" target="_blank" rel="noopener">buka</a></li>' +
    '<li><span>BIG TanahAir: unduhan resmi Data Batas Wilayah (butuh akun)</span><a class="lnk" href="https://tanahair.indonesia.go.id/portal-web/unduh" target="_blank" rel="noopener">buka</a></li>' +
    '<li><span>Wikipedia: Daftar kecamatan &amp; kelurahan di Indonesia (bacaan)</span><a class="lnk" href="https://id.wikipedia.org/wiki/Daftar_kecamatan_dan_kelurahan_di_Indonesia" target="_blank" rel="noopener">buka</a></li>' +
    "</ul></section>";

  const script = "<script>\n" +
    "(function () {\n" +
    "  var EXT_APIS = {\n" +
    "    emsifa: { label: 'emsifa v2 (JSON statis)', base: 'https://www.emsifa.com/api-wilayah-indonesia/v2', endpoints: [\n" +
    "      { label: 'Statistik nasional', path: '/stats.json' },\n" +
    "      { label: 'Detail provinsi', path: '/provinces/{p}.json', hint: '32', def: '32' },\n" +
    "      { label: 'Kab/kota per provinsi', path: '/regencies/{p}.json', hint: '32', def: '32' },\n" +
    "      { label: 'Detail kab/kota', path: '/regencies/{p}.json', hint: '32.76', def: '32.76' },\n" +
    "      { label: 'Kecamatan per kab/kota', path: '/districts/{p}.json', hint: '32.76', def: '32.76' },\n" +
    "      { label: 'Detail kecamatan', path: '/districts/{p}.json', hint: '32.76.01', def: '32.76.01' },\n" +
    "      { label: 'Desa per kecamatan (+kode pos, lat/lng)', path: '/villages/{p}.json', hint: '32.76.01', def: '32.76.01' },\n" +
    "      { label: 'Detail desa', path: '/villages/{p}.json', hint: '32.76.01.1007', def: '32.76.01.1007' },\n" +
    "      { label: 'Desa per kode pos', path: '/postal-codes/{p}.json', hint: '16432', def: '16432' },\n" +
    "      { label: 'Data belum lengkap', path: '/missings.json' } ] },\n" +
    "    kodewilayah: { label: 'kodewilayah.web.id (REST + ?q=)', base: 'https://api.kodewilayah.web.id', endpoints: [\n" +
    "      { label: 'Semua provinsi', path: '/provinces' },\n" +
    "      { label: 'Cari provinsi', path: '/provinces?q={p}', hint: 'jawa', def: 'jawa' },\n" +
    "      { label: 'Kab/kota per provinsi', path: '/regencies/{p}', hint: '32', def: '32' },\n" +
    "      { label: 'Kecamatan per kab/kota', path: '/districts/{p}', hint: '3276', def: '3276' },\n" +
    "      { label: 'Desa per kecamatan', path: '/villages/{p}', hint: '327601', def: '327601' } ] },\n" +
    "    hizb: { label: 'hizb kode pos API v1', base: 'https://kodepos.api.hizb.or.id', endpoints: [\n" +
    "      { label: 'Semua provinsi', path: '/api/v1/provinces' },\n" +
    "      { label: 'Kab/kota (province_id)', path: '/api/v1/regencies?province_id={p}', hint: '3 = Jabar', def: '3' },\n" +
    "      { label: 'Lookup kode pos', path: '/api/v1/postal-codes/{p}', hint: '16432', def: '16432' } ] },\n" +
    "  };\n" +
    "  function cur() {\n" +
    "    var api = EXT_APIS[document.getElementById('x-api').value] || EXT_APIS.emsifa;\n" +
    "    var ep = api.endpoints[Number(document.getElementById('x-ep').value)] || api.endpoints[0];\n" +
    "    return { api: api, ep: ep };\n" +
    "  }\n" +
    "  function buildUrl() {\n" +
    "    var c = cur();\n" +
    "    var raw = document.getElementById('x-param').value.trim() || c.ep.def || '';\n" +
    "    return c.api.base + c.ep.path.replace('{p}', encodeURIComponent(raw));\n" +
    "  }\n" +
    "  function renderParam() {\n" +
    "    var c = cur(), inp = document.getElementById('x-param');\n" +
    "    if (c.ep.path.indexOf('{p}') === -1) { inp.value = ''; inp.placeholder = 'Endpoint ini tanpa parameter'; inp.disabled = true; }\n" +
    "    else { inp.disabled = false; inp.placeholder = 'Parameter, mis. ' + (c.ep.hint || ''); if (!inp.value) inp.value = c.ep.def || ''; }\n" +
    "  }\n" +
    "  function renderEps() {\n" +
    "    var sel = document.getElementById('x-ep'); sel.innerHTML = '';\n" +
    "    cur().api.endpoints.forEach(function (ep, idx) {\n" +
    "      var opt = document.createElement('option'); opt.value = String(idx); opt.textContent = ep.label; sel.appendChild(opt);\n" +
    "    });\n" +
    "    renderParam();\n" +
    "  }\n" +
    "  document.getElementById('x-api').innerHTML = Object.keys(EXT_APIS).map(function (k) {\n" +
    "    return '<option value=\"' + k + '\">' + Iki.esc(EXT_APIS[k].label) + '</option>';\n" +
    "  }).join('');\n" +
    "  document.getElementById('x-api').addEventListener('change', renderEps);\n" +
    "  document.getElementById('x-ep').addEventListener('change', renderParam);\n" +
    "  renderEps();\n" +
    "  var xSeq = 0, xCtrl = null;\n" +
    "  function runExternalTry() {\n" +
    "    var out = document.getElementById('out-x');\n" +
    "    var url = buildUrl();\n" +
    "    var mySeq = ++xSeq;\n" +
    "    if (xCtrl) { try { xCtrl.abort(); } catch (e) {} }\n" +
    "    out.textContent = 'GET ' + url + '\\n\\nMemuat…';\n" +
    "    var ctrl = new AbortController(); xCtrl = ctrl;\n" +
    "    var timedOut = false;\n" +
    "    var timer = setTimeout(function () { timedOut = true; ctrl.abort(); }, 15000);\n" +
    "    fetch(url, { signal: ctrl.signal }).then(function (res) {\n" +
    "      clearTimeout(timer);\n" +
    "      if (mySeq !== xSeq) return null;\n" +
    "      if (!res.ok) throw new Error('HTTP ' + res.status);\n" +
    "      return res.json();\n" +
    "    }).then(function (json) {\n" +
    "      if (json === null || mySeq !== xSeq) return;\n" +
    "      var text = JSON.stringify(json, null, 2);\n" +
    "      if (text.length > 4000) text = text.slice(0, 4000) + '\\n… (dipotong, buka URL penuh di tab baru)';\n" +
    "      out.textContent = 'GET ' + url + '\\n\\n' + text; out.setAttribute('tabindex', '-1'); out.focus();\n" +
    "    }).catch(function (err) { if (mySeq !== xSeq) return; out.textContent = 'GET ' + url + '\\n\\n' + (timedOut ? 'Waktu habis (15 detik). API eksternal lambat; coba lagi atau buka URL langsung.' : 'Gagal: ' + err.message + ' (API eksternal bisa lambat/mati; coba lagi atau buka URL langsung)'); out.setAttribute('tabindex', '-1'); out.focus(); });\n" +
    "  }\n" +
    "  document.getElementById('btn-x-try').addEventListener('click', runExternalTry);\n" +
    "  document.getElementById('x-param').addEventListener('keydown', function (e) { if (e.key === 'Enter') runExternalTry(); });\n" +
    "  document.getElementById('btn-x-copy').addEventListener('click', function () {\n" +
    "    var out = document.getElementById('out-x');\n" +
    "    var url = buildUrl();\n" +
    "    if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { out.textContent = 'URL tersalin:\\n' + url; }, function () { out.textContent = 'Salin manual:\\n' + url; });\n" +
    "    else out.textContent = 'Salin manual:\\n' + url;\n" +
    "  });\n" +
    "})();\n" +
    "</script>";

  return {
    file: "sumber.html",
    title: "Sumber & API Eksternal · IkiApi",
    desc: "Atribusi data IkiApi: Kemendikdasmen, cahyadsn, emsifa, dan API wilayah publik lain yang bisa dicoba langsung.",
    body, script,
  };
}

export function allPages() {
  return [
    pageIndex(),
    pageSekolah(),
    pageWilayah(),
    pageKampus(),
    pagePeta(),
    pageAnalitik(),
    pageKualitas(),
    pageUnduh(),
    pageSumber(),
  ];
}

// Halaman non-navigasi: tidak masuk sitemap/nav, tapi memakai shell tema penuh.
export function extraPages() {
  return [
    {
      file: "404.html",
      title: "404 Halaman tidak ada · IkiApi",
      desc: "Halaman yang dicari tidak ada di Pangkalan Data Indonesia.",
      body:
        '<div class="container narrow"><section class="card center">' +
        '<div class="aksara hero-glyph" aria-hidden="true">ꦲꦶꦏꦶ</div>' +
        "<h1>404: halaman tidak ketemu</h1>" +
        '<p class="sub">Tautan salah ketik atau halaman sudah pindah. Data API tidak terpengaruh.</p>' +
        '<p><a class="btn btn-primary" href="./index.html">Kembali ke beranda</a> ' +
        '<a class="btn" href="./sekolah.html">Cari sekolah</a></p>' +
        "</section></div>",
      head: "",
      script: "",
    },
    {
      file: "offline.html",
      title: "Luring · IkiApi",
      desc: "Mode luring: sebagian halaman dan data tersimpan di perangkat.",
      body:
        '<div class="container narrow"><section class="card center">' +
        '<div class="aksara hero-glyph" aria-hidden="true">ꦲꦶꦏꦶ</div>' +
        "<h1>Anda sedang luring</h1>" +
        '<p class="sub">Sambungan terputus. 9 halaman inti + SDK tersimpan di cache dan tetap bisa dibuka.</p>' +
        '<p><button class="btn btn-primary" id="btn-retry">Coba lagi</button> ' +
        '<a class="btn" href="./index.html">Beranda (cache)</a></p>' +
        '<p class="muted" id="net-state" role="status">Menunggu sambungan…</p>' +
        "</section></div>",
      head: "",
      script:
        "<script>\n" +
        "window.addEventListener('online', function () { location.reload(); });\n" +
    "window.addEventListener('offline', function () { document.getElementById('net-state').textContent = 'Masih luring. Periksa koneksi lalu tekan Coba lagi.'; });\n" +
    "document.getElementById('btn-retry').addEventListener('click', function () { location.reload(); });\n" +
    "if (navigator.onLine) { document.getElementById('net-state').textContent = 'Perangkat lapor daring. Tekan Coba lagi untuk memuat ulang.'; }\n" +
    "</script>",
    },
  ];
}
