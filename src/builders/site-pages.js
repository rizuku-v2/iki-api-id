// Isi 9 halaman situs IkiApi. Logika demo diport setia dari Studio satu-halaman:
// ID elemen dipertahankan agar perilaku identik, hanya wadah & gaya yang baru.

function pagehead(crumb, title, desc) {
  return '<div class="pagehead"><p class="crumb">' + crumb + "</p><h1>" + title + "</h1><p>" + desc + "</p></div>";
}

// ---------------------------------------------------------------- index ---
function pageIndex() {
  const ico = (paths) => '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + "</svg>";
  const ICO = {
    sekolah: ico('<rect x="2" y="7" width="12" height="7" rx="1"/><path d="M2 7l6-4.5L14 7"/><path d="M7 14v-3h2v3"/>'),
    wilayah: ico('<path d="M8 1.5C5.2 1.5 3 3.7 3 6.3c0 3.9 5 8.2 5 8.2s5-4.3 5-8.2C13 3.7 10.8 1.5 8 1.5z"/><circle cx="8" cy="6.2" r="2"/>'),
    kampus: ico('<path d="M1.5 6L8 2.5 14.5 6 8 9.5z"/><path d="M4.5 7.8v3.4L8 13l3.5-1.8V7.8"/><path d="M13.5 6.5V11"/>'),
    peta: ico('<path d="M1.5 4L6 2l4 2 4.5-2v10L10 14l-4-2-4.5 2z"/><path d="M6 2v10M10 4v10"/>'),
    analitik: ico('<path d="M2.5 13.5h11"/><path d="M4.5 13V9M8 13V4.5M11.5 13V6.5"/>'),
    kualitas: ico('<circle cx="8" cy="8" r="6.2"/><path d="M5.5 8.3l1.8 1.8 3.4-3.8"/>'),
  };
  const body =
    '<section class="bleed hero-dark"><div class="bleed-in hero-in">' +
    '<a class="announce" href="./kampus.html"><span class="new">Baru</span><span>4.303 kampus Kemdiktisaintek · GPS nasional 429rb →</span></a>' +
    '<h1 class="display">Data Indonesia, <span class="grad-word">siap query.</span></h1>' +
    '<p class="hero-sub"><strong style="color:#fff">Iki</strong> (ꦲꦶꦏꦶ, Bhs. Jawa: <em>ini</em>) + <strong style="color:#fff">API</strong> penarik data: ' +
    "561 ribu sekolah, 83 ribu desa, 4.303 kampus, 552 poligon GeoJSON — sebagai JSON statis. " +
    "Gratis, tanpa server, tanpa API key.</p>" +
    '<div class="hero-cta"><a class="btn btn-light btn-lg" href="./sekolah.html">Mulai Cari →</a>' +
    '<a class="btn btn-ghost btn-lg" href="./openapi.json">Spesifikasi API</a></div>' +
    '<div class="codewin half"><div class="codewin-bar"><span class="cdot" style="background:#ff5f57"></span><span class="cdot" style="background:#febc2e"></span><span class="cdot" style="background:#28c840"></span>' +
    '<div class="codewin-tabs"><button data-cw="js" aria-pressed="true">JavaScript</button><button data-cw="python" aria-pressed="false">Python</button><button data-cw="curl" aria-pressed="false">cURL</button></div>' +
    '<button class="codewin-copy" id="cw-copy">Salin</button></div>' +
    "<pre id=\"cw-pre\"></pre></div>" +
    '<div class="hero-stats">' +
    '<div class="hs"><div class="hsv" id="hs-schools">…</div><div class="hsk">Sekolah</div></div>' +
    '<div class="hs"><div class="hsv" id="hs-gps">…</div><div class="hsk">GPS Terindeks</div></div>' +
    '<div class="hs"><div class="hsv" id="hs-desa">…</div><div class="hsk">Desa Terpetakan</div></div>' +
    '<div class="hs"><div class="hsv" id="hs-kampus">…</div><div class="hsk">Kampus</div></div>' +
    "</div>" +
    "</div></section>" +
    '<section class="bleed"><div class="bleed-in logos rv">' +
    "<p>Sumber resmi &amp; komunitas</p>" +
    '<div class="logo-row"><a class="logo-pill" href="./sumber.html">Kemendikdasmen</a><a class="logo-pill" href="./sumber.html">Kemdiktisaintek</a>' +
    '<a class="logo-pill" href="https://github.com/cahyadsn/wilayah" target="_blank" rel="noopener">cahyadsn ★1369</a>' +
    '<a class="logo-pill" href="https://github.com/emsifa/api-wilayah-indonesia" target="_blank" rel="noopener">emsifa ★782</a>' +
    '<a class="logo-pill" href="./sumber.html">+ 7 sumber lain →</a></div>' +
    "</div></section>" +
    '<section class="bleed"><div class="bleed-in">' +
    '<div class="stats rv">' +
    '<div class="stat"><div class="k">Sekolah Tervalidasi</div><div class="v" id="st-schools">…</div></div>' +
    '<div class="stat"><div class="k">Skor Validitas</div><div class="v" id="st-validity">…</div></div>' +
    '<div class="stat"><div class="k">Provinsi / Kab-Kota</div><div class="v" id="st-wilayah">…</div></div>' +
    '<div class="stat"><div class="k">Kode Pos / GPS Terindeks</div><div class="v" id="st-postal-geo">…</div></div>' +
    '<div class="stat"><div class="k">Update Terakhir</div><div class="v" id="st-updated" style="font-size:1rem">…</div></div>' +
    "</div>" +
    "</div></section>" +
    '<section class="bleed"><div class="bleed-in section">' +
    '<div class="sec-head rv"><span class="sec-eyebrow">Jelajahi modul</span><h2>Semua data, satu pola akses</h2>' +
    "<p>Setiap modul punya endpoint, shard, dan SDK sendiri. Klik kartu mana pun untuk demo live.</p></div>" +
    '<div class="bento">' +
    '<div class="bcell b4 rv"><h3>Coba langsung: lookup NPSN</h3><p>Query live ke file statis — tanpa daftar, tanpa key.</p>' +
    '<div class="pg-try"><input id="pg-q" value="20223819" inputmode="numeric" maxlength="8" aria-label="NPSN sekolah" /><button class="btn btn-primary" id="pg-btn">Coba</button></div>' +
    '<div class="pg-out" id="pg-out">Tekan Coba untuk lookup SMAN 1 Kota Depok.</div></div>' +
    '<a class="bcell b2 rv" href="./kualitas.html"><h3><span class="b-ico" style="color:#7ee787;background:rgba(63,185,80,0.12);border-color:rgba(63,185,80,0.4)">' + ICO.kualitas + '</span>Kualitas</h3><div class="ring" id="ring-valid" data-v="…" style="--p:0"></div><span class="go" id="m-kualitas">…</span></a>' +
    '<a class="bcell b2 rv" href="./sekolah.html"><h3><span class="b-ico" style="color:var(--brand-dark)">' + ICO.sekolah + '</span>Sekolah</h3><p>Filter jenjang, status, akreditasi. Export CSV/GeoJSON.</p><div class="big" id="m-sekolah">…</div></a>' +
    '<a class="bcell b2 rv" href="./wilayah.html"><h3><span class="b-ico" style="color:#79b8ff;background:rgba(68,147,248,0.12);border-color:rgba(68,147,248,0.4)">' + ICO.wilayah + '</span>Wilayah</h3><p>38 provinsi, desa, dan kode pos.</p><div class="big" id="m-wilayah">…</div></a>' +
    '<a class="bcell b2 rv" href="./kampus.html"><h3><span class="b-ico" style="color:#e3b341;background:rgba(210,153,34,0.12);border-color:rgba(210,153,34,0.4)">' + ICO.kampus + '</span>Kampus</h3><p>Direktori PT Kemdiktisaintek.</p><div class="big" id="m-kampus">…</div></a>' +
    '<a class="bcell b3 rv" href="./peta.html"><h3><span class="b-ico" style="color:var(--brand-dark)">' + ICO.peta + '</span>Peta &amp; GPS</h3><p>552 poligon + radius search Haversine.</p><div class="big" id="m-peta">…</div></a>' +
    '<a class="bcell b3 rv" href="./analitik.html"><h3><span class="b-ico" style="color:#79b8ff;background:rgba(68,147,248,0.12);border-color:rgba(68,147,248,0.4)">' + ICO.analitik + '</span>Analitik</h3><p>Akreditasi, rasio guru-siswa, PLN &amp; internet.</p><div class="minibars" aria-hidden="true"><i style="height:38%"></i><i style="height:62%"></i><i style="height:45%"></i><i style="height:80%"></i><i style="height:55%"></i><i style="height:92%"></i><i style="height:70%"></i><i style="height:100%"></i></div><span class="go" id="m-analitik">…</span></a>' +
    "</div>" +
    "</div></section>" +
    '<section class="bleed"><div class="bleed-in" style="padding-bottom:56px">' +
    '<div class="cta-band rv"><h2>Bangun dengan data Indonesia hari ini.</h2>' +
    "<p>SDK 1 file, widget 1 baris, atau curl langsung. MIT untuk kode, atribusi untuk data.</p>" +
    '<div class="row"><a class="btn btn-light btn-lg" href="./unduh.html">Unduh &amp; SDK</a><a class="btn btn-ghost btn-lg" href="./sumber.html">Lihat Sumber Data</a></div></div>' +
    "</div></section>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var fmt = Iki.fmt, esc = Iki.esc, $ = Iki.$;\n" +
    "var CW = {\n" +
    "  js: 'import { createIkiApiClient } from \"__PAGES_BASE_URL__/sdk/iki-api.mjs\";\\n\\n' +\n" +
    "    'const api = createIkiApiClient();\\n' +\n" +
    "    'const s = await api.getSchoolByNpsn(\"20223819\"); // SMAN 1 Kota Depok\\n' +\n" +
    "    'const n = await api.findNearbySchools({ lat: -6.1754, lng: 106.8272, radiusKm: 3 });',\n" +
    "  python: 'from iki_api import IkiApiClient  # curl -O __PAGES_BASE_URL__/sdk/iki_api.py\\n\\n' +\n" +
    "    'api = IkiApiClient()\\n' +\n" +
    "    'print(api.get_school_by_npsn(\"20223819\")[\"name\"])',\n" +
    "  curl: 'PTR=$(curl -s \"__PAGES_BASE_URL__/v1/schools/npsn/20/20223.json\" | jq -r \\'.\"20223819\" | join(\"/\")\\')\\n' +\n" +
    "    'curl -s \"__PAGES_BASE_URL__/v1/schools/district/$PTR.json\" | jq \\'.data[] | select(.npsn==\"20223819\") | .name\\'\\n' +\n" +
    "    '# => \"SMAN 1 Kota Depok\"',\n" +
    "};\n" +
    "function showCw(lang, btn) {\n" +
    "  $('cw-pre').textContent = CW[lang] || CW.js;\n" +
    "  document.querySelectorAll('[data-cw]').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });\n" +
    "}\n" +
    "document.querySelectorAll('[data-cw]').forEach(function (btn) {\n" +
    "  btn.addEventListener('click', function () { showCw(btn.getAttribute('data-cw'), btn); });\n" +
    "});\n" +
    "showCw('js', document.querySelector('[data-cw=\"js\"]'));\n" +
    "$('cw-copy').addEventListener('click', function () {\n" +
    "  var btn = $('cw-copy');\n" +
    "  if (!navigator.clipboard) { btn.textContent = 'Gagal'; return; }\n" +
    "  navigator.clipboard.writeText($('cw-pre').textContent).then(function () {\n" +
    "    btn.textContent = 'Tersalin!'; setTimeout(function () { btn.textContent = 'Salin'; }, 1400);\n" +
    "  });\n" +
    "});\n" +
    "function tryPlayground() {\n" +
    "  var out = $('pg-out'), raw = $('pg-q').value.trim();\n" +
    "  out.textContent = 'Mencari NPSN ' + raw + '...';\n" +
    "  client.getSchoolByNpsn(raw).then(function (s) {\n" +
    "    if (!s) { out.textContent = 'NPSN ' + raw + ' tidak ditemukan. Coba 20223819.'; return; }\n" +
    "    var gps = s.coordinates ? ' · GPS ' + s.coordinates.lat + ', ' + s.coordinates.lng : '';\n" +
    "    out.innerHTML = '<strong>' + esc(s.name) + '</strong><span>' + esc((s.stage || '-') + ' · ' + (s.accreditation || '-') + ' · ' + (s.regency_name || '') + gps) + '</span>';\n" +
    "  }).catch(function (err) { out.textContent = 'Gagal: ' + err.message; });\n" +
    "}\n" +
    "$('pg-btn').addEventListener('click', tryPlayground);\n" +
    "$('pg-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') tryPlayground(); });\n" +
    "Iki.catalog().then(function (c) {\n" +
    "  var sch = (c.modules || {}).schools || {};\n" +
    "  var wil = (c.modules || {}).wilayah_geojson || {};\n" +
    "  var post = (c.modules || {}).postal || {};\n" +
    "  var geo = (c.modules || {}).geo_spatial || {};\n" +
    "  var ana = (c.modules || {}).analytics || {};\n" +
    "  var qua = (c.modules || {}).quality || {};\n" +
    "  var uni = (c.modules || {}).universities || {};\n" +
    "  var vil = (c.modules || {}).villages || {};\n" +
    "  var nSch = (sch.totals || {}).schools || 0;\n" +
    "  var nGps = (geo.totals || {}).indexed_schools || 0;\n" +
    "  Iki.countUp($('hs-schools'), nSch, '+');\n" +
    "  Iki.countUp($('hs-gps'), nGps, '+');\n" +
    "  Iki.countUp($('hs-desa'), (vil.totals || {}).villages || 0, '+');\n" +
    "  Iki.countUp($('hs-kampus'), (uni.totals || {}).universities || 0, '');\n" +
    "  Iki.countUp($('st-schools'), nSch, '');\n" +
    "  $('st-wilayah').textContent = fmt((wil.totals || {}).provinces) + ' / ' + fmt((wil.totals || {}).regencies);\n" +
    "  $('st-postal-geo').textContent = fmt((post.totals || {}).unique_postal_codes) + ' / ' + fmt(nGps);\n" +
    "  $('st-updated').textContent = String(c.generated_at || '').slice(0, 19).replace('T', ' ') + ' UTC';\n" +
    "  Iki.countUp($('m-sekolah'), nSch, '+');\n" +
    "  var vTotal = (vil.totals || {}).villages;\n" +
    "  $('m-wilayah').textContent = vTotal ? fmt(vTotal) + '+' : fmt((wil.totals || {}).regencies);\n" +
    "  var uTotal = (uni.totals || {}).universities || 0;\n" +
    "  $('m-kampus').textContent = uTotal > 0 ? fmt(uTotal) : 'Segera';\n" +
    "  Iki.countUp($('m-peta'), nGps, '+');\n" +
    "  $('m-analitik').textContent = fmt((ana.totals || {}).schools) + ' sekolah →';\n" +
    "  return client.getQualityReport().catch(function () { return null; });\n" +
    "}).then(function (q) {\n" +
    "  if (!q) return;\n" +
    "  $('st-validity').textContent = q.schools.validity_rate_pct + '%';\n" +
    "  var ring = $('ring-valid');\n" +
    "  ring.style.setProperty('--p', q.schools.validity_rate_pct);\n" +
    "  ring.setAttribute('data-v', q.schools.validity_rate_pct + '%');\n" +
    "  $('m-kualitas').textContent = q.overall_status === 'passed' ? 'VALIDATED PASS →' : 'Lihat laporan →';\n" +
    "}).catch(function (err) {\n" +
    "  $('st-schools').textContent = 'offline (' + err.message + ')';\n" +
    "});\n" +
    "</script>";

  return {
    file: "index.html",
    title: "IkiApi: Pangkalan Data Indonesia (Sekolah, Wilayah, Desa, Kampus, Peta)",
    desc: "IkiApi: pangkalan data terbuka Indonesia. Sekolah, wilayah, desa, kampus, kode pos, GeoJSON, analitik. File JSON statis, tanpa API key.",
    body, script,
  };
}

// --------------------------------------------------------------- sekolah ---
function pageSekolah() {
  const body =
    pagehead("Modul 1 · Sekolah", "Cari Sekolah", "561 ribu sekolah per kabupaten. Filter jenjang, status, akreditasi. NPSN 8 karakter bisa dicari langsung tanpa pilih wilayah.") +
    '<section class="card"><h2>Filter pencarian</h2>' +
    '<div class="form-row">' +
    '<div class="field"><label for="f-reg">Kabupaten/Kota</label><select id="f-reg"><option value="">— pilih dulu —</option></select></div>' +
    '<div class="field"><label for="f-stage">Jenjang</label><select id="f-stage"><option value="">Semua</option></select></div>' +
    '<div class="field"><label for="f-status">Status</label><select id="f-status"><option value="">Semua</option><option value="N">Negeri</option><option value="S">Swasta</option></select></div>' +
    '<div class="field"><label for="f-acc">Akreditasi</label><select id="f-acc"><option value="">Semua</option><option>A</option><option>B</option><option>C</option><option>TT</option><option>TERAKREDITASI</option></select></div>' +
    "</div>" +
    '<div class="form-row" style="margin-top:10px">' +
    '<div class="field" style="flex:2 1 220px"><label for="f-q">Nama / NPSN</label><input id="f-q" placeholder="mis. sman 1 depok atau 20223819" /></div>' +
    '<button class="btn btn-primary" id="btn-search">Cari Sekolah</button>' +
    '<button class="btn" id="btn-prev">← Prev</button>' +
    '<button class="btn" id="btn-next">Next →</button>' +
    "</div>" +
    '<p class="meta-line" id="search-meta">Memuat indeks pencarian…</p>' +
    '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>NPSN</th><th>Nama &amp; Alamat</th><th>Jenjang</th><th>Status</th><th>Akred</th><th>GPS</th></tr></thead><tbody id="search-results"><tr><td colspan="6">Belum ada hasil.</td></tr></tbody></table></div>' +
    '<div class="form-row" style="margin-top:10px"><button class="btn" id="btn-export-csv">Export CSV (100 baris)</button><button class="btn" id="btn-export-geo">Export GeoJSON</button></div>' +
    "</section>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var fmt = Iki.fmt, esc = Iki.esc, $ = Iki.$;\n" +
    "var currentPage = 1;\n" +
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
    "  currentPage = page || 1;\n" +
    "  var metaEl = $('search-meta'), listEl = $('search-results');\n" +
    "  var pre = filters();\n" +
    "  var qRaw = String(pre.q || '').trim();\n" +
    "  var isNpsn = /^(\\d{8}|[A-Z]\\d{7})$/i.test(qRaw);\n" +
    "  if (!pre.regencyCode && !isNpsn) {\n" +
    "    metaEl.textContent = 'Pilih kabupaten/kota dulu sebelum mencari. Isi NPSN 8 karakter kalau mau langsung tanpa pilih wilayah.';\n" +
    "    listEl.innerHTML = '<tr><td colspan=\"6\">Belum ada hasil.</td></tr>';\n" +
    "    return;\n" +
    "  }\n" +
    "  metaEl.textContent = 'Mencari di shard statis...';\n" +
    "  client.searchSchools({ q: pre.q, regencyCode: pre.regencyCode, stage: pre.stage, status: pre.status, accreditation: pre.accreditation, page: currentPage, limit: 12 }).then(function (res) {\n" +
    "    metaEl.textContent = 'Ditemukan ' + fmt(res.meta.total) + ' sekolah | Halaman ' + res.meta.page + '/' + Math.max(1, res.meta.total_pages) + ' (' + res.meta.shards_scanned + ' shard dipindai)';\n" +
    "    $('btn-prev').disabled = res.meta.page <= 1;\n" +
    "    $('btn-next').disabled = res.meta.page >= res.meta.total_pages;\n" +
    "    listEl.innerHTML = res.data.length === 0 ? '<tr><td colspan=\"6\">Tidak ada sekolah yang cocok dengan filter ini.</td></tr>' : schoolRows(res.data);\n" +
    "  }).catch(function (err) { metaEl.textContent = 'Gagal mencari: ' + err.message; });\n" +
    "}\n" +
    "function downloadBlob(filename, mimeType, text) {\n" +
    "  var blob = new Blob([text], { type: mimeType });\n" +
    "  var url = URL.createObjectURL(blob);\n" +
    "  var a = document.createElement('a');\n" +
    "  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();\n" +
    "  URL.revokeObjectURL(url);\n" +
    "}\n" +
    "function exportFiltered(format) {\n" +
    "  var f = filters();\n" +
    "  client.searchSchools({ q: f.q, regencyCode: f.regencyCode, stage: f.stage, status: f.status, accreditation: f.accreditation, page: 1, limit: 100 }).then(function (res) {\n" +
    "    var rows = res.data || [];\n" +
    "    if (rows.length === 0) { alert('Tidak ada data sekolah untuk diekspor dengan filter saat ini.'); return; }\n" +
    "    if (format === 'csv') {\n" +
    "      var csvEsc = function (v) { var s = String(v ?? ''); return /[',\\r\\n]/.test(s) ? '\"' + s.replace(/\"/g, '\"\"') + '\"' : s; };\n" +
    "      var header = 'npsn,name,stage,status,accreditation,address,postal_code,lat,lng,district_name,regency_name,province_name';\n" +
    "      var lines = rows.map(function (s) {\n" +
    "        return [s.npsn, s.name, s.stage, s.status, s.accreditation, s.address, s.postal_code, s.coordinates ? s.coordinates.lat : '', s.coordinates ? s.coordinates.lng : '', s.district_name, s.regency_name, s.province_name].map(csvEsc).join(',');\n" +
    "      });\n" +
    "      downloadBlob('iki-api-filtered-schools.csv', 'text/csv;charset=utf-8', header + '\\n' + lines.join('\\n') + '\\n');\n" +
    "      return;\n" +
    "    }\n" +
    "    var geo = { type: 'FeatureCollection', features: rows.filter(function (s) { return s.coordinates && typeof s.coordinates.lat === 'number'; }).map(function (s) {\n" +
    "      return { type: 'Feature', properties: { npsn: s.npsn, name: s.name, stage: s.stage, status: s.status, accreditation: s.accreditation, address: s.address, district_name: s.district_name }, geometry: { type: 'Point', coordinates: [s.coordinates.lng, s.coordinates.lat] } };\n" +
    "    }) };\n" +
    "    downloadBlob('iki-api-filtered-schools.geojson', 'application/geo+json;charset=utf-8', JSON.stringify(geo, null, 2));\n" +
    "  });\n" +
    "}\n" +
    "$('btn-search').addEventListener('click', function () { runSearch(1); });\n" +
    "$('f-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') runSearch(1); });\n" +
    "$('btn-prev').addEventListener('click', function () { runSearch(Math.max(1, currentPage - 1)); });\n" +
    "$('btn-next').addEventListener('click', function () { runSearch(currentPage + 1); });\n" +
    "$('btn-export-csv').addEventListener('click', function () { exportFiltered('csv'); });\n" +
    "$('btn-export-geo').addEventListener('click', function () { exportFiltered('geojson'); });\n" +
    "client.fetchJson('/v1/search/manifest.json').then(function (m) {\n" +
    "  var regSel = $('f-reg');\n" +
    "  (m.regencies || []).forEach(function (r) {\n" +
    "    var opt = document.createElement('option'); opt.value = r.code;\n" +
    "    opt.textContent = (r.name || r.code) + ' (' + fmt(r.total) + ')'; regSel.appendChild(opt);\n" +
    "  });\n" +
    "  var stageSel = $('f-stage');\n" +
    "  ((m.facets || {}).stages || []).forEach(function (st) {\n" +
    "    var opt = document.createElement('option'); opt.value = st; opt.textContent = st; stageSel.appendChild(opt);\n" +
    "  });\n" +
    "  $('search-meta').textContent = 'Pilih kabupaten/kota dulu, lalu tekan Cari. NPSN 8 karakter bisa langsung.';\n" +
    "}).catch(function (err) { $('search-meta').textContent = 'Mode preview offline (' + err.message + ')'; });\n" +
    "</script>";

  return {
    file: "sekolah.html",
    title: "Cari Sekolah · IkiApi",
    desc: "Cari 561 ribu sekolah Indonesia per kabupaten: filter jenjang, status, akreditasi. Export CSV dan GeoJSON.",
    body, script,
  };
}

// --------------------------------------------------------------- wilayah ---
function pageWilayah() {
  const body =
    pagehead("Modul 2 · Wilayah", "Wilayah, Desa & Kode Pos", "38 provinsi, 514 kab/kota, 7.285 kecamatan, 83 ribu desa (match 99,6%), dan 14 ribu kode pos — semua dari file statis.") +
    '<div class="grid-2">' +
    '<section class="card"><h2>Cari Wilayah</h2><p class="sub">Provinsi, kab/kota, kecamatan sekaligus. Contoh: <code>depok</code>, <code>beji</code>.</p>' +
    '<div class="form-row"><div class="field" style="flex:2 1 180px"><label for="w-q">Kata kunci</label><input id="w-q" value="Depok" /></div><button class="btn btn-primary" id="btn-w-search">Cari</button></div>' +
    "<pre id=\"out-w-search\">Tekan Cari untuk melihat hasil.</pre></section>" +
    '<section class="card"><h2>Desa per Kecamatan</h2><p class="sub">7 digit kode kecamatan Kemendagri. Contoh: <code>3276010</code> (Beji, Depok).</p>' +
    '<div class="form-row"><div class="field" style="flex:2 1 180px"><label for="v-kec">Kode kecamatan</label><input id="v-kec" value="3276010" inputmode="numeric" /></div><button class="btn btn-primary" id="btn-v-search">Muat Desa</button></div>' +
    "<pre id=\"out-v-search\">Tekan Muat Desa untuk melihat hasil.</pre></section>" +
    "</div>" +
    '<div class="grid-2">' +
    '<section class="card"><h2>Lookup Kode Pos</h2><p class="sub">5 digit untuk lookup langsung, atau nama daerah untuk pencarian. Contoh: <code>16432</code>.</p>' +
    '<div class="form-row"><div class="field" style="flex:2 1 180px"><label for="p-q">Kode pos / nama</label><input id="p-q" value="16432" /></div><button class="btn btn-primary" id="btn-p-search">Cari</button></div>' +
    "<pre id=\"out-p-search\">Tekan Cari untuk melihat hasil.</pre></section>" +
    '<section class="card"><h2>Crosswalk Kode</h2><p class="sub">Pemetaan Dapodik ↔ Kemendagri ↔ BPS (sampel 6 provinsi &amp; kab/kota).</p>' +
    "<pre id=\"out-crosswalk\">Memuat crosswalk…</pre></section>" +
    "</div>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var $ = Iki.$;\n" +
    "$('btn-w-search').addEventListener('click', function () {\n" +
    "  var out = $('out-w-search'); out.textContent = 'Mencari...';\n" +
    "  client.searchWilayah($('w-q').value, { limit: 25 }).then(function (rows) { out.textContent = JSON.stringify(rows, null, 2); })\n" +
    "    .catch(function (err) { out.textContent = 'Error: ' + err.message; });\n" +
    "});\n" +
    "$('btn-v-search').addEventListener('click', function () {\n" +
    "  var raw = $('v-kec').value.replace(/\\D+/g, '');\n" +
    "  var out = $('out-v-search');\n" +
    "  if (!/^\\d{7}$/.test(raw)) { out.textContent = 'Format harus 7 digit kode kecamatan Kemendagri, mis. 3276010.'; return; }\n" +
    "  out.textContent = 'Memuat shard desa...';\n" +
    "  fetch('./v1/wilayah/villages/regency/' + raw.slice(0, 4) + '.json').then(function (r) {\n" +
    "    if (!r.ok) throw new Error('HTTP ' + r.status); return r.json();\n" +
    "  }).then(function (res) {\n" +
    "    var dist = (res.districts || []).find(function (d) { return d.kemendagri_code === raw; });\n" +
    "    if (!dist) { out.textContent = 'Kecamatan ' + raw + ' tidak ketemu di shard ini.'; return; }\n" +
    "    out.textContent = JSON.stringify({ kecamatan: dist.name, total_desa: dist.village_count, desa: (dist.villages || []).map(function (v) { return v.code + ' ' + v.name; }) }, null, 2);\n" +
    "  }).catch(function (err) { out.textContent = 'Gagal memuat: ' + err.message + ' (modul desa aktif setelah build villages)'; });\n" +
    "});\n" +
    "$('btn-p-search').addEventListener('click', function () {\n" +
    "  var raw = $('p-q').value.trim();\n" +
    "  var out = $('out-p-search'); out.textContent = 'Mencari...';\n" +
    "  if (/^\\d{5}$/.test(raw)) {\n" +
    "    client.getPostalCode(raw).then(function (rec) { out.textContent = rec ? JSON.stringify(rec, null, 2) : 'Kode pos ' + raw + ' belum tercatat.'; })\n" +
    "      .catch(function (err) { out.textContent = 'Error: ' + err.message; });\n" +
    "  } else {\n" +
    "    client.searchPostalCodes(raw, { limit: 20 }).then(function (list) { out.textContent = JSON.stringify(list, null, 2); })\n" +
    "      .catch(function (err) { out.textContent = 'Error: ' + err.message; });\n" +
    "  }\n" +
    "});\n" +
    "client.getCrosswalk().then(function (cw) {\n" +
    "  $('out-crosswalk').textContent = JSON.stringify({ totals: cw.totals,\n" +
    "    sample_prov_dapodik_to_dagri: Object.fromEntries(Object.entries(cw.provinces_dapodik_to_kemendagri || {}).slice(0, 6)),\n" +
    "    sample_reg_dapodik_to_dagri: Object.fromEntries(Object.entries(cw.regencies_dapodik_to_kemendagri || {}).slice(0, 6)) }, null, 2);\n" +
    "}).catch(function (err) { $('out-crosswalk').textContent = 'Gagal memuat: ' + err.message; });\n" +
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
    '<div class="field" style="flex:2 1 220px"><label for="u-q">Nama kampus</label><input id="u-q" placeholder="mis. universitas indonesia" /></div>' +
    '<div class="field"><label for="u-prov">Provinsi</label><select id="u-prov"><option value="">Semua provinsi</option></select></div>' +
    '<button class="btn btn-primary" id="btn-u-search">Cari Kampus</button>' +
    "</div>" +
    '<p class="meta-line" id="u-meta">Memuat indeks kampus…</p>' +
    '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Kode PT</th><th>Nama &amp; Alamat</th><th>Bentuk</th><th>Akred</th></tr></thead><tbody id="u-results"><tr><td colspan="4">Belum ada hasil.</td></tr></tbody></table></div>' +
    "</section>";

  const script = '<script type="module">\n' +
    'import { createIkiApiClient } from "./sdk/iki-api.mjs";\n' +
    "var client = createIkiApiClient({ baseUrl: '.' });\n" +
    "var fmt = Iki.fmt, esc = Iki.esc, $ = Iki.$;\n" +
    "function runUniversitySearch() {\n" +
    "  var metaEl = $('u-meta'), listEl = $('u-results');\n" +
    "  metaEl.textContent = 'Mencari kampus...';\n" +
    "  client.searchUniversities($('u-q').value, { province: $('u-prov').value, limit: 20 }).then(function (res) {\n" +
    "    metaEl.textContent = 'Ditemukan ' + fmt(res.meta.total) + ' kampus.';\n" +
    "    if (res.data.length === 0) { listEl.innerHTML = '<tr><td colspan=\"4\">Belum ada kampus yang cocok.</td></tr>'; return; }\n" +
    "    listEl.innerHTML = res.data.map(function (u) {\n" +
    "      var addr = [u.address, u.regency_name, u.province_name].filter(Boolean).join(', ') || 'Alamat belum tersedia';\n" +
    "      return '<tr><td><code>' + esc(u.code) + '</code></td><td><strong>' + esc(u.name) + '</strong><br/><span style=\"color:var(--muted)\">' + esc(addr) + '</span></td><td>' + esc(u.type || '-') + '</td><td>' + esc(u.accreditation || '-') + '</td></tr>';\n" +
    "    }).join('');\n" +
    "  }).catch(function (err) { metaEl.textContent = 'Modul kampus belum tersedia: ' + err.message; });\n" +
    "}\n" +
    "$('btn-u-search').addEventListener('click', runUniversitySearch);\n" +
    "$('u-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') runUniversitySearch(); });\n" +
    "client.getUniversityProvinces().then(function (provs) {\n" +
    "  var sel = $('u-prov');\n" +
    "  (provs || []).forEach(function (pr) {\n" +
    "    var opt = document.createElement('option');\n" +
    "    opt.value = pr.province_name || pr.slug || ''; opt.textContent = (pr.province_name || pr.slug || '-') + ' (' + fmt(pr.total) + ')';\n" +
    "    sel.appendChild(opt);\n" +
    "  });\n" +
    "  $('u-meta').textContent = 'Indeks kampus siap. Ketik nama lalu tekan Cari.';\n" +
    "}).catch(function () { $('u-meta').textContent = 'Data kampus dalam pengisian. Pipeline: scrape universities lalu build.'; });\n" +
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
    pagehead("Spasial · GPS", "Peta Interaktif & Cari Sekolah Terdekat", "552 poligon GeoJSON provinsi dan kab/kota. Klik poligon untuk zoom, klik kanan di mana saja untuk cari sekolah dalam radius GPS.") +
    '<section class="card"><h2 class="mt-0">Jelajahi peta</h2>' +
    '<div class="form-row" style="margin-bottom:10px">' +
    '<div class="field"><label for="map-prov">Fokus provinsi</label><select id="map-prov"><option value="">38 Provinsi (Nasional)</option></select></div>' +
    '<div class="field"><label for="map-radius">Radius GPS</label><select id="map-radius"><option value="1">Radius 1 km</option><option value="3">Radius 3 km</option><option value="5" selected>Radius 5 km</option><option value="10">Radius 10 km</option></select></div>' +
    '<button class="btn btn-primary" id="btn-map-jakarta">Demo Radius Jakarta (Monas)</button>' +
    '<button class="btn" id="btn-map-reset">Reset</button>' +
    "</div>" +
    '<div id="map" role="application" aria-label="Peta Indonesia"></div>' +
    '<p class="meta-line" id="map-info">Memuat peta…</p>' +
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
    "function loadProvincePolygons() {\n" +
    "  return client.getProvinceGeoJson().then(function (fc) {\n" +
    "    if (geoLayer) geoLayer.remove();\n" +
    "    if (nearbyLayer) nearbyLayer.remove();\n" +
    "    geoLayer = window.L.geoJSON(fc, { style: { color: '#B91C1C', weight: 1.2, fillColor: '#B91C1C', fillOpacity: 0.1 },\n" +
    "      onEachFeature: function (feat, layer) {\n" +
    "        var p = feat.properties || {};\n" +
    "        layer.bindTooltip((p.name || '-') + ' (Dagri: ' + (p.kemendagri_code || '-') + ')');\n" +
    "        layer.on('click', function () { if (p.kemendagri_code) loadKabupatenPolygons(p.kemendagri_code, p.name); });\n" +
    "      } }).addTo(mapInstance);\n" +
    "    mapInstance.fitBounds(geoLayer.getBounds(), { padding: [16, 16] });\n" +
    "    $('map-info').textContent = 'Menampilkan ' + ((fc.features || []).length) + ' poligon provinsi. Klik poligon untuk zoom kab/kota.';\n" +
    "  });\n" +
    "}\n" +
    "function loadKabupatenPolygons(dagriCode, labelName) {\n" +
    "  var infoEl = $('map-info');\n" +
    "  infoEl.textContent = 'Memuat batas kab/kota kode Kemendagri ' + dagriCode + '...';\n" +
    "  client.getRegencyGeoJson(dagriCode).then(function (fc) {\n" +
    "    if (geoLayer) geoLayer.remove();\n" +
    "    geoLayer = window.L.geoJSON(fc, { style: { color: '#991B1B', weight: 1.3, fillColor: '#1D4ED8', fillOpacity: 0.14 },\n" +
    "      onEachFeature: function (feat, layer) {\n" +
    "        var p = feat.properties || {};\n" +
    "        layer.bindPopup('<strong>' + esc(p.name || '-') + '</strong><br/>Dapodik: ' + esc(p.dapodik_code || '-') + '<br/>Kemendagri: ' + esc(p.kemendagri_code || '-') + '<br/>BPS: ' + esc(p.bps_code || '-'));\n" +
    "      } }).addTo(mapInstance);\n" +
    "    mapInstance.fitBounds(geoLayer.getBounds(), { padding: [18, 18] });\n" +
    "    infoEl.textContent = 'Menampilkan ' + ((fc.features || []).length) + ' poligon kab/kota di ' + (labelName || dagriCode) + '.';\n" +
    "  }).catch(function (err) { infoEl.textContent = 'Gagal memuat GeoJSON kab/kota: ' + err.message; });\n" +
    "}\n" +
    "function plotNearbyAt(lat, lng) {\n" +
    "  var radiusKm = Number($('map-radius').value || 5);\n" +
    "  var infoEl = $('map-info');\n" +
    "  infoEl.textContent = 'Mencari sekolah dalam radius ' + radiusKm + ' km...';\n" +
    "  client.findNearbySchools({ lat: lat, lng: lng, radiusKm: radiusKm, limit: 60 }).then(function (res) {\n" +
    "    if (nearbyLayer) nearbyLayer.remove();\n" +
    "    nearbyLayer = window.L.layerGroup().addTo(mapInstance);\n" +
    "    window.L.circle([lat, lng], { radius: radiusKm * 1000, color: '#B91C1C', weight: 1.5, fillColor: '#B91C1C', fillOpacity: 0.08 }).addTo(nearbyLayer);\n" +
    "    (res.data || []).forEach(function (s) {\n" +
    "      window.L.circleMarker([s.coordinates.lat, s.coordinates.lng], { radius: 5, color: '#991B1B', fillColor: '#DC2626', fillOpacity: 0.9 })\n" +
    "        .bindPopup('<strong>' + esc(s.name) + '</strong><br/>NPSN: ' + esc(s.npsn) + ' (' + esc(s.stage || '-') + ')<br/>Jarak: ' + esc(s.distance_km) + ' km')\n" +
    "        .addTo(nearbyLayer);\n" +
    "    });\n" +
    "    mapInstance.setView([lat, lng], radiusKm <= 5 ? 13 : 11);\n" +
    "    infoEl.textContent = 'Ditemukan ' + fmt(res.meta.total_within_radius) + ' sekolah dalam radius ' + radiusKm + ' km (' + res.meta.tiles_scanned + ' tile).';\n" +
    "  }).catch(function (err) { infoEl.textContent = 'Gagal mencari radius GPS: ' + err.message; });\n" +
    "}\n" +
    "$('map-prov').addEventListener('change', function (e) {\n" +
    "  if (!e.target.value) loadProvincePolygons();\n" +
    "  else loadKabupatenPolygons(e.target.value, e.target.options[e.target.selectedIndex].text);\n" +
    "});\n" +
    "$('btn-map-reset').addEventListener('click', function () { $('map-prov').value = ''; loadProvincePolygons(); });\n" +
    "$('btn-map-jakarta').addEventListener('click', function () { plotNearbyAt(-6.1754, 106.8272); });\n" +
    "if (typeof window.L === 'undefined') {\n" +
    "  $('map-info').textContent = 'Leaflet CDN tidak termuat (mode offline). File GeoJSON tetap tersedia di /v1/geojson/provinces.geojson.';\n" +
    "} else {\n" +
    "  mapInstance = window.L.map('map').setView([-2.5, 118.0], 5);\n" +
    "  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href=https://www.openstreetmap.org/copyright target=_blank>OpenStreetMap</a>', maxZoom: 18 }).addTo(mapInstance);\n" +
    "  mapInstance.on('contextmenu', function (ev) { plotNearbyAt(ev.latlng.lat, ev.latlng.lng); });\n" +
    "  loadProvincePolygons();\n" +
    "  client.getProvinces({ national: true }).then(function (provs) {\n" +
    "    var sel = $('map-prov');\n" +
    "    (provs || []).forEach(function (p) {\n" +
    "      if (!p.kemendagri_code) return;\n" +
    "      var opt = document.createElement('option'); opt.value = p.kemendagri_code;\n" +
    "      opt.textContent = p.name + ' (' + p.kemendagri_code + ')'; sel.appendChild(opt);\n" +
    "    });\n" +
    "  }).catch(function () {});\n" +
    "}\n" +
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
    "  if (!analytics) { $('analytics-bars').textContent = 'Analitik belum tersedia (modul aktif setelah build analytics).'; return; }\n" +
    "  var rates = analytics.rates_pct || {};\n" +
    "  var entries = [['Akreditasi A', rates.accreditation_a_pct], ['Terakreditasi (A/B/C)', rates.accredited_abc_pct], ['Sekolah Negeri', rates.negeri_pct], ['Sekolah Swasta', rates.swasta_pct], ['Punya Koordinat GPS', rates.coordinates_pct], ['Listrik PLN', rates.pln_pct], ['Akses Internet', rates.internet_pct]];\n" +
    "  $('analytics-bars').innerHTML = entries.map(function (e) {\n" +
    "    var v = e[1] ?? 0;\n" +
    "    return '<div class=\"bar-row\"><span>' + esc(e[0]) + '</span><div class=\"bar-track\"><div class=\"bar-fill\" style=\"width:' + Math.min(100, v) + '%\"></div></div><span>' + esc(v) + '%</span></div>';\n" +
    "  }).join('');\n" +
    "  $('out-analytics').textContent = JSON.stringify({ totals: analytics.totals, ratios: analytics.ratios, by_accreditation: analytics.by_accreditation, top_regencies: ((rankings || {}).top_regencies_by_schools || []).slice(0, 8) }, null, 2);\n" +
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
    pagehead("Quality Gate", "Kualitas & Validasi", "Setiap rilis melewati quality gate: skor validitas, kelengkapan field, sampel anomali, dan diff antar snapshot. Status: <span class=\"lbl\" id=\"badge-status\">…</span>") +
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
    "var esc = Iki.esc, $ = Iki.$;\n" +
    "Promise.all([client.getQualityReport().catch(function () { return null; }), client.getDiffLatest().catch(function () { return null; })]).then(function (pair) {\n" +
    "  var quality = pair[0], diff = pair[1];\n" +
    "  if (!quality) { $('quality-bars').textContent = 'Laporan kualitas belum tersedia.'; return; }\n" +
    "  var badge = $('badge-status');\n" +
    "  badge.textContent = quality.overall_status === 'passed' ? 'VALIDATED PASS' : 'CHECK WARNINGS';\n" +
    "  badge.className = 'lbl ' + (quality.overall_status === 'passed' ? 'lbl-ok' : 'lbl-warn');\n" +
    "  var bars = Object.entries(quality.schools.completeness_pct || {}).map(function (kv) {\n" +
    "    return '<div class=\"bar-row\"><span>' + esc(kv[0]) + '</span><div class=\"bar-track\"><div class=\"bar-fill green\" style=\"width:' + Math.min(100, kv[1]) + '%\"></div></div><span>' + esc(kv[1]) + '%</span></div>';\n" +
    "  }).join('');\n" +
    "  $('quality-bars').innerHTML = bars || 'Belum ada metrik sekolah.';\n" +
    "  $('out-quality').textContent = JSON.stringify({ overall_status: quality.overall_status, schools_tiers: quality.schools.tiers, warning_counts: quality.schools.warning_counts, wilayah_geojson: (quality.wilayah_geojson || {}).totals, latest_diff: (diff || {}).totals || null }, null, 2);\n" +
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
    '<a class="dl-btn" href="__RELEASE_BASE__/schools-full.ndjson.gz"><span><strong>schools-full.ndjson.gz</strong><span>Seluruh sekolah, 1 baris 1 JSON</span></span><span>↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/schools-full.csv.gz"><span><strong>schools-full.csv.gz</strong><span>Seluruh sekolah format CSV</span></span><span>↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/wilayah-indonesia.json.gz"><span><strong>wilayah-indonesia.json.gz</strong><span>Wilayah 4 level + crosswalk</span></span><span>↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/wilayah-indonesia.csv.gz"><span><strong>wilayah-indonesia.csv.gz</strong><span>Wilayah format CSV</span></span><span>↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/provinces-indonesia.geojson.gz"><span><strong>provinces-indonesia.geojson.gz</strong><span>38 poligon provinsi</span></span><span>↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/regencies-indonesia.geojson.gz"><span><strong>regencies-indonesia.geojson.gz</strong><span>514 poligon kab/kota</span></span><span>↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/iki-api-seed.sql.gz"><span><strong>iki-api-seed.sql.gz</strong><span>Seed SQL Postgres/MySQL</span></span><span>↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/iki-api.sqlite.gz"><span><strong>iki-api.sqlite.gz</strong><span>SQLite + FTS5 siap query</span></span><span>↓</span></a>' +
    '<a class="dl-btn" href="__RELEASE_BASE__/SHA256SUMS.txt"><span><strong>SHA256SUMS.txt</strong><span>Checksum verifikasi</span></span><span>↓</span></a>' +
    "</div></section>" +
    '<section class="card"><h2>Contoh kode</h2>' +
    '<div class="tabs"><button class="btn" data-lang="sdk" aria-pressed="true">JS/TS SDK</button><button class="btn" data-lang="python" aria-pressed="false">Python SDK</button><button class="btn" data-lang="php" aria-pressed="false">PHP SDK</button><button class="btn" data-lang="nearby" aria-pressed="false">GPS Nearby</button><button class="btn" data-lang="selfhost" aria-pressed="false">Self-Host / Docker</button><button class="btn" data-lang="curl" aria-pressed="false">cURL</button></div>' +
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
    '<form action="https://codepen.io/pen/define" method="POST" target="_blank" rel="noopener" style="margin-top:10px">' +
    '<input type="hidden" name="data" id="codepen-data" value="" />' +
    '<button class="btn" type="submit">Buka demo HTML di CodePen →</button></form></section>';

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
    '<div class="src-card primary"><div class="src-head"><span class="src-name">Kemendikdasmen 2026</span><span class="src-flags"><span class="lbl lbl-brand">primer</span></span></div>' +
    '<p class="src-desc">Sekolah Kita + Portal Data: 561rb sekolah, wilayah Dapodik/Kemendagri/BPS, GeoJSON nasional.</p>' +
    '<div class="src-links"><a href="https://sekolah.data.kemendikdasmen.go.id/" target="_blank" rel="noopener">Sekolah Kita</a><a href="https://api.data.belajar.id/data-portal-backend" target="_blank" rel="noopener">Portal Data</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">edwardsamuel/Wilayah-Administratif-Indonesia</span><span class="src-flags"><span class="lbl">MIT</span><span class="lbl">fallback</span></span></div>' +
    '<p class="src-desc">Seed CSV 80.534 desa oleh Edward Samuel Pasaribu; dipakai bila sumber primer gagal (<code>--source edwardsamuel</code>).</p>' +
    '<div class="src-links"><a href="https://github.com/edwardsamuel/Wilayah-Administratif-Indonesia" target="_blank" rel="noopener">GitHub</a></div></div>' +
    '<div class="src-card primary"><div class="src-head"><span class="src-name">Kemdiktisaintek via data.go.id</span><span class="src-flags"><span class="lbl lbl-brand">primer</span></span></div>' +
    '<p class="src-desc">"Data Perguruan Tinggi Tahun 2025" (Satu Data Indonesia): 4.303 kampus — kode, nama, bentuk, negeri/swasta, alamat, website. Tanpa akreditasi.</p>' +
    '<div class="src-links"><a href="https://data.go.id/dataset/dataset/data-perguruan-tinggi-tahun-2025" target="_blank" rel="noopener">data.go.id</a><a href="https://data.kemdiktisaintek.go.id/" target="_blank" rel="noopener">Open Data Kemdiktisaintek</a></div></div>' +
    '<div class="src-card primary"><div class="src-head"><span class="src-name">cahyadsn/wilayah</span><span class="src-flags"><span class="lbl">MIT</span><span class="lbl lbl-warn">★ 1369</span><span class="lbl lbl-brand">primer</span></span></div>' +
    '<p class="src-desc">Seed desa 83.762 (Kepmendagri 300.2.2-2430/2025): 83.548 terpetakan ke kecamatan Dapodik (99,6%). Plus arsip Permendagri 137/2017, 72/2019, 58/2021.</p>' +
    '<div class="src-links"><a href="https://github.com/cahyadsn/wilayah" target="_blank" rel="noopener">GitHub</a><a href="https://wilayah.cahyadsn.com/" target="_blank" rel="noopener">Demo</a><a href="https://github.com/cahyadsn/wilayah_kodepos" target="_blank" rel="noopener">kodepos</a><a href="https://github.com/cahyadsn/wilayah_boundaries" target="_blank" rel="noopener">boundaries</a><a href="https://github.com/cahyadsn/wilayah_api" target="_blank" rel="noopener">API self-host</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">emsifa/api-wilayah-indonesia</span><span class="src-flags"><span class="lbl lbl-warn">★ 782</span><span class="lbl lbl-ok">coba live</span></span></div>' +
    '<p class="src-desc">API statis v2 (Muhammad Syifa): 38 prov, 514 kab/kota, 7.285 kec, 83.762 desa + kodepos, lat/lng, polygon. Agregator cahyadsn.</p>' +
    '<div class="src-links"><a href="https://github.com/emsifa/api-wilayah-indonesia" target="_blank" rel="noopener">GitHub</a><a href="https://www.emsifa.com/api-wilayah-indonesia/" target="_blank" rel="noopener">Docs</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">guzfirdaus/Wilayah-Administrasi-Indonesia</span><span class="src-flags"><span class="lbl">MIT</span><span class="lbl lbl-warn">★ 247</span></span></div>' +
    '<p class="src-desc">CSV + SQL (MySQL/PostgreSQL) wilayah 4 level berbasis Permendagri 72/2019. Alternatif unduhan massal.</p>' +
    '<div class="src-links"><a href="https://github.com/guzfirdaus/Wilayah-Administrasi-Indonesia" target="_blank" rel="noopener">GitHub</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">wilayah.id</span><span class="src-flags"><span class="lbl">link saja</span></span></div>' +
    '<p class="src-desc">API JSON statis per level (sumber: cahyadsn), Kepmendagri 300.2.2-2138/2025. Tanpa header CORS jadi dibuka sebagai tautan.</p>' +
    '<div class="src-links"><a href="https://wilayah.id/" target="_blank" rel="noopener">Docs</a><a href="https://wilayah.id/api/provinces.json" target="_blank" rel="noopener">provinces.json</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">kodewilayah.web.id</span><span class="src-flags"><span class="lbl lbl-ok">coba live</span></span></div>' +
    '<p class="src-desc">REST live oleh Galih (gratis, tanpa key): 4 endpoint + pencarian ?q=. Kode numerik gaya BPS.</p>' +
    '<div class="src-links"><a href="https://kodewilayah.web.id/" target="_blank" rel="noopener">Docs</a><a href="https://api.kodewilayah.web.id/provinces" target="_blank" rel="noopener">provinces</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">carikodepos.id</span><span class="src-flags"><span class="lbl">link saja</span></span></div>' +
    '<p class="src-desc">API 83rb+ kodepos: search, nearby GPS, trending, bulk (gratis, tanpa auth, 500 req/dtk). Tanpa CORS jadi dibuka sebagai tautan.</p>' +
    '<div class="src-links"><a href="https://carikodepos.id/api/docs" target="_blank" rel="noopener">API Docs</a><a href="https://carikodepos.id/" target="_blank" rel="noopener">Situs</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">kodepos.api.hizb.or.id</span><span class="src-flags"><span class="lbl lbl-ok">coba live</span></span></div>' +
    '<p class="src-desc">API kodepos + wilayah v1 gratis dengan CORS terbuka. Skema ID internal + lookup langsung per kodepos.</p>' +
    '<div class="src-links"><a href="https://kodepos.api.hizb.or.id/docs" target="_blank" rel="noopener">Docs</a></div></div>' +
    '<div class="src-card"><div class="src-head"><span class="src-name">bahrye/api-wilayah-indonesia</span><span class="src-flags"><span class="lbl">MIT</span><span class="lbl">link saja</span></span></div>' +
    '<p class="src-desc">API wilayah + kodepos di Cloudflare (Pages + D1), respons Bahasa Indonesia. Tanpa CORS jadi dibuka sebagai tautan.</p>' +
    '<div class="src-links"><a href="https://github.com/bahrye/api-wilayah-indonesia" target="_blank" rel="noopener">GitHub</a><a href="https://api-wilayah-indo.pages.dev/" target="_blank" rel="noopener">Live</a></div></div>' +
    "</div></section>" +
    '<div class="grid-2">' +
    '<section class="card"><h2>Coba API eksternal langsung</h2><p class="sub">Hanya API bendera <span class="lbl lbl-ok">coba live</span> yang bisa dicoba (CORS terbuka, tanpa key).</p>' +
    '<div class="field"><label for="x-api">Penyedia API</label><select id="x-api"></select></div>' +
    '<div class="field"><label for="x-ep">Endpoint</label><select id="x-ep"></select></div>' +
    '<div class="form-row"><div class="field" style="flex:2 1 160px"><label for="x-param">Parameter</label><input id="x-param" placeholder="mis. 32.76.01" /></div><button class="btn btn-primary" id="btn-x-try">Coba</button><button class="btn" id="btn-x-copy">Salin URL</button></div>' +
    "<pre id=\"out-x\">Pilih penyedia dan endpoint, lalu tekan Coba.</pre></section>" +
    '<section class="card"><h2>Endpoint link saja</h2><p class="sub">Tanpa CORS atau butuh API key: buka langsung di tab baru.</p>' +
    '<ul class="ext-list">' +
    '<li><code>wilayah.id/api/provinces.json</code><a class="lnk" href="https://wilayah.id/api/provinces.json" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>wilayah.id/api/regencies/32.json</code><a class="lnk" href="https://wilayah.id/api/regencies/32.json" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>wilayah.id/api/districts/32.76.json</code><a class="lnk" href="https://wilayah.id/api/districts/32.76.json" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>wilayah.id/api/villages/32.76.01.json</code><a class="lnk" href="https://wilayah.id/api/villages/32.76.01.json" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>carikodepos.id/api/postal-codes?search=depok</code><a class="lnk" href="https://carikodepos.id/api/docs" target="_blank" rel="noopener">docs</a></li>' +
    '<li><code>carikodepos.id/api/postal-codes/nearby?lat=&amp;lng=</code><a class="lnk" href="https://carikodepos.id/api/docs" target="_blank" rel="noopener">docs</a></li>' +
    '<li><code>api-wilayah-indo.pages.dev/api/provinsi</code><a class="lnk" href="https://api-wilayah-indo.pages.dev/api/provinsi" target="_blank" rel="noopener">buka</a></li>' +
    '<li><code>use.apiindonesia.id/api/v1/wilayah/provinsi</code><span class="lbl">butuh key</span><a class="lnk" href="https://docs.apiindonesia.id/" target="_blank" rel="noopener">docs</a></li>' +
    '<li><code>api.apipedia.id/v1/kodepos</code><span class="lbl">butuh token</span><a class="lnk" href="https://apipedia.id/docs/kode-pos" target="_blank" rel="noopener">docs</a></li>' +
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
    "      { label: 'Desa per kecamatan (+kodepos, lat/lng)', path: '/villages/{p}.json', hint: '32.76.01', def: '32.76.01' },\n" +
    "      { label: 'Detail desa', path: '/villages/{p}.json', hint: '32.76.01.1007', def: '32.76.01.1007' },\n" +
    "      { label: 'Desa by kodepos', path: '/postal-codes/{p}.json', hint: '16432', def: '16432' },\n" +
    "      { label: 'Data belum lengkap', path: '/missings.json' } ] },\n" +
    "    kodewilayah: { label: 'kodewilayah.web.id (REST + ?q=)', base: 'https://api.kodewilayah.web.id', endpoints: [\n" +
    "      { label: 'Semua provinsi', path: '/provinces' },\n" +
    "      { label: 'Cari provinsi', path: '/provinces?q={p}', hint: 'jawa', def: 'jawa' },\n" +
    "      { label: 'Kab/kota per provinsi', path: '/regencies/{p}', hint: '32', def: '32' },\n" +
    "      { label: 'Kecamatan per kab/kota', path: '/districts/{p}', hint: '3276', def: '3276' },\n" +
    "      { label: 'Desa per kecamatan', path: '/villages/{p}', hint: '327601', def: '327601' } ] },\n" +
    "    hizb: { label: 'hizb kodepos API v1', base: 'https://kodepos.api.hizb.or.id', endpoints: [\n" +
    "      { label: 'Semua provinsi', path: '/api/v1/provinces' },\n" +
    "      { label: 'Kab/kota (province_id)', path: '/api/v1/regencies?province_id={p}', hint: '3 = Jabar', def: '3' },\n" +
    "      { label: 'Lookup kodepos', path: '/api/v1/postal-codes/{p}', hint: '16432', def: '16432' } ] },\n" +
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
    "  document.getElementById('btn-x-try').addEventListener('click', function () {\n" +
    "    var out = document.getElementById('out-x');\n" +
    "    var url = buildUrl();\n" +
    "    out.textContent = 'GET ' + url + '\\n\\nMemuat...';\n" +
    "    var ctrl = new AbortController();\n" +
    "    var timer = setTimeout(function () { ctrl.abort(); }, 15000);\n" +
    "    fetch(url, { signal: ctrl.signal }).then(function (res) {\n" +
    "      clearTimeout(timer);\n" +
    "      if (!res.ok) throw new Error('HTTP ' + res.status);\n" +
    "      return res.json();\n" +
    "    }).then(function (json) {\n" +
    "      var text = JSON.stringify(json, null, 2);\n" +
    "      if (text.length > 4000) text = text.slice(0, 4000) + '\\n... (dipotong, buka URL penuh di tab baru)';\n" +
    "      out.textContent = 'GET ' + url + '\\n\\n' + text;\n" +
    "    }).catch(function (err) { out.textContent = 'GET ' + url + '\\n\\nGagal: ' + err.message + ' (API eksternal bisa lambat/mati; coba lagi atau buka URL langsung)'; });\n" +
    "  });\n" +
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
    desc: "Atribusi data IkiApi: Kemendikdasmen, cahyadsn, emsifa, dan API wilayah publik lain yang bisa dicoba live.",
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
