import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { allPages, extraPages, LEAFLET_CSS_SRI, LEAFLET_JS_SRI } from "../src/builders/site-pages.js";
import { shell, siteCss, siteJs } from "../src/builders/site-theme.js";
import { buildSitePages } from "../src/builders/site-builder.js";

const BASE = {
  repoSlug: "rizuku-v2/iki-api-id",
  pagesBaseUrl: "https://rizuku-v2.github.io/iki-api-id",
};

const byFile = (f) => [...allPages(), ...extraPages()].find((p) => p.file === f);

function scriptBodies(page) {
  const out = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(page.script || "")) !== null) out.push({ attrs: m[1], code: m[2] });
  if (out.length === 0 && (page.script || "").trim()) out.push({ attrs: "", code: page.script });
  return out;
}

test("index: quality-report berubah bentuk tidak merusak tanggal hero", () => {
  const s = byFile("index.html").script;
  assert.ok(s.includes("var qs = (q && q.schools) || null;"), "q.schools dibaca defensif");
  assert.ok(!s.includes("q.schools.validity_rate_pct"), "tanpa akses langsung q.schools");
});

test("index: JSON-LD lisensi mengikuti repoSlug build", async () => {
  assert.ok(byFile("index.html").head.includes("__REPO_SLUG__"), "head memakai placeholder repo");
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r15-"));
  try {
    await buildSitePages({ distDir: tmp, ...BASE });
    const idx = await readFile(path.join(tmp, "index.html"), "utf8");
    assert.ok(idx.includes("https://github.com/" + BASE.repoSlug + "/blob/main/LICENSE.md"), "lisensi menunjuk repo build");
    assert.ok(!idx.includes("__REPO_SLUG__") && !idx.includes("__PAGES_BASE_URL__"), "tanpa placeholder tersisa");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("sekolah: double-submit diblokir, validasi tidak menggeser halaman", () => {
  const s = byFile("sekolah.html").script;
  assert.ok(s.includes("var searchBusy = false;"), "bendera sibuk cari ada");
  assert.ok(s.includes("var exportBusy = false;"), "bendera sibuk ekspor ada");
  assert.ok(s.includes("if (searchBusy) return;"), "cari ganda ditolak");
  assert.ok(s.includes("if (exportBusy) return;"), "ekspor ganda ditolak");
  assert.ok(s.includes("var wantPage = Math.max(1, page || 1);"), "halaman divalidasi dulu");
  assert.ok(s.indexOf("currentPage = wantPage;") > s.indexOf("if (!pre.regencyCode"), "currentPage hanya berubah lolos validasi");
  assert.ok(s.includes("currentPage = res.meta.page || currentPage;"), "halaman ikut server (jepit total_pages)");
  assert.ok(!s.includes("alert("), "tanpa alert pemblokir UI");
  assert.ok(s.includes("tidak ada yang berkoordinat"), "ekspor GeoJSON kosong memberi kabar");
});

test("wilayah dan kampus: Enter tiap input, kampus tahan balap", () => {
  const w = byFile("wilayah.html").script;
  for (const id of ["w-q", "v-kec", "p-q"]) {
    assert.ok(w.includes("$('" + id + "').addEventListener('keydown'"), "Enter di " + id);
  }
  const k = byFile("kampus.html").script;
  assert.ok(k.includes("var uniSeq = 0;"), "penghitung kampus ada");
  assert.ok(k.includes("if (mySeq !== uniSeq) return;"), "respons basi kampus dibuang");
});

test("tabel: th memakai scope kolom", () => {
  for (const f of ["sekolah.html", "kampus.html"]) {
    const body = byFile(f).body;
    assert.ok(!/<th[\s>](?![^>]*scope=)/.test(body), f + " semua th berscope");
    assert.ok(body.includes('scope="col"'), f + " scope col ada");
  }
});

test("peta: layer tahan balap, GeoJSON kosong tidak crash", () => {
  const s = byFile("peta.html").script;
  assert.ok(s.includes("var polySeq = 0, nearSeq = 0;"), "penghitung poligon dan radius ada");
  assert.ok(s.includes("if (mySeq !== polySeq) return;"), "poligon basi dibuang");
  assert.ok(s.includes("if (mySeq !== nearSeq"), "radius basi dibuang");
  assert.ok(s.includes("var nFeat = (fc.features || []).length;"), "hitung fitur provinsi");
  assert.ok(s.includes("var nKab = (fc.features || []).length;"), "hitung fitur kabkota");
  assert.ok(!/mapInstance\.fitBounds\(geoLayer\.getBounds\(\), \{ padding/.test(s.replace(/try \{ mapInstance\.fitBounds/g, "GUARDED")), "fitBounds selalu terjaga fitur dan try");
  assert.ok(s.includes("typeof s.coordinates.lat === 'number'"), "marker disaring koordinat valid");
});

test("peta: selamat tanpa Leaflet, radius bisa tanpa klik kanan", () => {
  const p = byFile("peta.html");
  assert.ok(p.body.includes('id="btn-map-center"'), "tombol tengah peta ada");
  assert.ok(p.script.includes("$('btn-map-center').addEventListener('click'"), "tombol tengah peta terpasang");
  assert.ok(p.script.includes("Pilih provinsi tidak bisa ditampilkan"), "ganti provinsi offline tidak crash");
  assert.ok(p.script.includes("\nclient.getProvinces("), "daftar provinsi dimuat tanpa Leaflet");
  assert.ok(p.script.includes('integrity="' + LEAFLET_JS_SRI + '"'), "SRI JS Leaflet terpasang");
  assert.ok(p.head.includes('integrity="' + LEAFLET_CSS_SRI + '"'), "SRI CSS Leaflet terpasang");
});

test("analitik dan kualitas: status kosong mengisi semua panel", () => {
  const a = byFile("analitik.html").script;
  assert.ok(a.includes("$('out-analytics').textContent = 'Analitik belum tersedia"), "pre analitik tidak menggantung");
  const q = byFile("kualitas.html").script;
  assert.ok(q.includes("$('out-quality').textContent = 'Laporan kualitas belum tersedia.'"), "pre kualitas tidak menggantung");
  assert.ok(q.includes("b0.textContent = 'BELUM TERSEDIA'"), "lencana kualitas eksplisit saat 404");
});

test("sumber: Enter param, Coba ganda dibatalkan, URL valid", () => {
  const s = byFile("sumber.html").script;
  assert.ok(s.includes("$('x-param')") || s.includes("getElementById('x-param').addEventListener('keydown'"), "Enter di x-param");
  assert.ok(s.includes("if (e.key === 'Enter') runExternalTry();"), "Enter memicu Coba");
  assert.ok(s.includes("var xSeq = 0, xCtrl = null;"), "penghitung coba ada");
  assert.ok(s.includes("xCtrl.abort()"), "coba lama dibatalkan");
  const bases = [...s.matchAll(/base: '(https:\/\/[^']+)'/g)].map((m) => m[1]);
  assert.ok(bases.length >= 3, "semua basis API tercatat");
  for (const b of bases) {
    assert.ok(!/\s/.test(b), b + " tanpa spasi");
    assert.ok(b.startsWith("https://"), b + " https");
  }
  const paths = [...s.matchAll(/path: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(paths.length > 5, "endpoint tercatat");
  for (const p of paths) assert.ok(p.startsWith("/"), p + " diawali garis miring");
});

test("SEO: judul dan deskripsi unik, kanonis dan OG absolut", () => {
  const pages = allPages();
  assert.equal(new Set(pages.map((p) => p.title)).size, pages.length, "judul unik");
  assert.equal(new Set(pages.map((p) => p.desc)).size, pages.length, "deskripsi unik");
  for (const p of pages) {
    const html = shell({ page: p.file, title: p.title, desc: p.desc, body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
    const want = BASE.pagesBaseUrl + (p.file === "index.html" ? "/" : "/" + p.file);
    assert.ok(html.includes('<link rel="canonical" href="' + want + '" />'), p.file + " kanonis");
    assert.ok(html.includes('property="og:image" content="' + BASE.pagesBaseUrl + "/"), p.file + " OG image absolut");
  }
});

test("a11y: panah unduh dekoratif, skip-link valid", () => {
  const u = byFile("unduh.html").body;
  assert.ok(!u.includes("<span>↓</span>"), "panah disembunyikan dari AT");
  assert.ok(u.includes('<span aria-hidden="true">↓</span>'), "panah aria-hidden");
  const html = shell({ page: "index.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  assert.ok(html.includes('href="#main"') && html.includes('id="main"'), "skip-link menunjuk #main");
  assert.ok(siteJs().includes("setAttribute('aria-label', 'Salin isi blok')"), "tombol salin berlabel");
});

test("CSS: cetak didukung, tabel tidak remuk di 360px", () => {
  const css = siteCss();
  assert.ok(css.includes("@media print"), "blok print ada");
  assert.ok(css.includes(".tbl-wrap table.tbl { min-width: 620px; }"), "tabel menggulir bukan remuk");
  assert.ok(!css.includes("—") && !css.includes("–"), "tanpa em/en dash");
});

test("404: aset absolut agar tampil dari subpath mana pun", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r15-"));
  try {
    await buildSitePages({ distDir: tmp, ...BASE });
    const nf = await readFile(path.join(tmp, "404.html"), "utf8");
    assert.ok(!nf.includes('href="./') && !nf.includes('src="./'), "404 tanpa relatif ./");
    assert.ok(nf.includes('href="' + BASE.pagesBaseUrl + '/assets/site.css"'), "CSS 404 absolut");
    assert.ok(nf.includes('register("' + BASE.pagesBaseUrl + '/sw.js")'), "SW 404 absolut");
    assert.ok(nf.includes('<meta name="robots" content="noindex" />'), "404 tetap noindex");
    const idx = await readFile(path.join(tmp, "index.html"), "utf8");
    assert.ok(idx.includes('href="./assets/site.css"'), "halaman isi tetap relatif");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("offline: reload hanya dari aksi pengguna, tanpa loop timer", () => {
  const s = byFile("offline.html").script;
  assert.equal((s.match(/location\.reload\(\)/g) || []).length, 2, "tepat dua reload");
  assert.ok(!/set(Timeout|Interval)/.test(s), "tanpa timer reload");
});

test("semua skrip inline lolos node --check dan vm.Script", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r15-vm-"));
  try {
    const jobs = [];
    for (const page of [...allPages(), ...extraPages()]) {
      for (const [i, s] of scriptBodies(page).entries()) {
        if (!s.code.trim()) continue;
        const isModule = /type\s*=\s*["']module["']/.test(s.attrs) || /^\s*import\s/m.test(s.code);
        jobs.push({ file: path.join(tmp, page.file + "-" + i + (isModule ? ".mjs" : ".cjs")), code: s.code, isModule });
      }
    }
    const reg = shell({ page: "x.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
    const m = reg.match(/<script>if \("serviceWorker"[\s\S]*?<\/script>/);
    assert.ok(m, "cuplikan registrasi SW ada");
    jobs.push({ file: path.join(tmp, "swreg.cjs"), code: m[0].replace(/^<script>|<\/script>$/g, ""), isModule: false });
    assert.ok(jobs.length >= 11, "mencakup skrip mentah offline dan registrasi SW, dapat " + jobs.length);
    for (const j of jobs) await writeFile(j.file, j.code);
    for (const j of jobs) execFileSync(process.execPath, ["--check", j.file], { stdio: "pipe" });
    for (const j of jobs) {
      const code = j.isModule ? j.code.replace(/^\s*import\s[^;]+;?\s*$/gm, ";") : j.code;
      new vm.Script(code, { filename: path.basename(j.file) });
    }
    new vm.Script(siteJs(), { filename: "site.js" });
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("kontrak: tanpa alert dan tanpa em/en dash di skrip situs", () => {
  for (const p of [...allPages(), ...extraPages()]) {
    assert.ok(!(p.script || "").includes("alert("), p.file + " tanpa alert");
    assert.ok(!(p.script || "").includes("—") && !(p.script || "").includes("–"), p.file + " tanpa em/en dash");
    assert.ok(!(p.body || "").includes("—") && !(p.body || "").includes("–"), p.file + " body tanpa em/en dash");
  }
});
