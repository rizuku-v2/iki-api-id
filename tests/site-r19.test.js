import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { allPages, extraPages } from "../src/builders/site-pages.js";
import { shell, siteCss, siteJs } from "../src/builders/site-theme.js";
import { buildSitePages } from "../src/builders/site-builder.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = {
  repoSlug: "rizuku-v2/iki-api-id",
  pagesBaseUrl: "https://rizuku-v2.github.io/iki-api-id",
};
const byFile = (f) => [...allPages(), ...extraPages()].find((p) => p.file === f);
const PAGES = () => [...allPages(), ...extraPages()];

let shared = null;
async function buildOnce() {
  if (shared) return shared;
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r19-"));
  await buildSitePages({ distDir: tmp, ...BASE });
  const htmls = {};
  for (const p of PAGES()) htmls[p.file] = await readFile(path.join(tmp, p.file), "utf8");
  shared = { tmp, htmls };
  return shared;
}
test.after(async () => {
  if (shared) await rm(shared.tmp, { recursive: true, force: true });
});

function luminance(hex) {
  const c = [1, 3, 5].map((o) => {
    const v = parseInt(hex.slice(o, o + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(fg, bg) {
  const a = luminance(fg), b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("r19: glosarium Indonesia konsisten, tanpa bocoran Inggris di 11 halaman", async () => {
  const { htmls } = await buildOnce();
  // Istilah baku: kab/kota ringkas di prosa, Kabupaten/Kota di label form.
  const banned = [
    ">Prev<", "Next →", ">Export ", ">Reset<", ">Tier data<", ">GPS Nearby<",
    "preview", "coba live", "dicoba live", "butuh key", "tanpa key", "butuh API key",
    "mode offline", "match 99", "per kabupaten", "Data offline", "link saja",
    "Desa by ", "tanpa auth", "req/dtk", "Demo Radius", "99,6%", ">docs</a>",
    "38 prov,", "7.285 kec,", ", polygon.", "REST live ", "fallback</span>",
    "dan website.", "API key", "Diambil live", ">Live</a>", "application\" aria-label=\"Peta",
  ];
  for (const [file, html] of Object.entries(htmls)) {
    for (const b of banned) assert.ok(!html.includes(b), file + " tanpa '" + b + "'");
    assert.ok(!html.includes("..."), file + " elipsis memakai … bukan ...");
  }
  for (const p of PAGES()) {
    for (const b of banned) {
      assert.ok(!(p.script || "").includes(b), p.file + " skrip tanpa '" + b + "'");
      assert.ok(!(p.body || "").includes(b), p.file + " body tanpa '" + b + "'");
    }
  }
  // Kanonis hadir di tempatnya.
  const idx = byFile("index.html").body;
  assert.ok(idx.includes("Cari per kab/kota."), "index memakai kab/kota");
  const sek = byFile("sekolah.html").body;
  assert.ok(sek.includes("← Sebelumnya") && sek.includes("Berikutnya →"), "paginasi Indonesia");
  assert.ok(sek.includes(">Ekspor CSV (100 baris)<") && sek.includes(">Ekspor GeoJSON<"), "ekspor Indonesia");
  assert.ok(byFile("sekolah.html").desc.includes("Ekspor CSV"), "desc selaras body");
  assert.ok(byFile("peta.html").body.includes(">Atur ulang<"), "reset Indonesia");
  assert.ok(byFile("peta.html").body.includes("Contoh radius Jakarta (Monas)"), "demo Indonesia");
  assert.ok(byFile("unduh.html").body.includes(">GPS Terdekat<"), "tab GPS Indonesia");
  assert.ok(byFile("kualitas.html").script.includes("<h3>Tingkat data</h3>"), "tingkat Indonesia");
  const src = byFile("sumber.html").body;
  assert.ok(src.includes("coba langsung") && src.includes("tautan saja"), "bendera Indonesia");
  assert.ok(src.includes("butuh kunci API") && src.includes("tanpa kunci API"), "kunci API Indonesia");
  assert.ok(src.includes(">buka</a>") && !src.includes(">docs</a>"), "aksi tautan seragam buka");
  // Kunci wire SDK/metode HTTP tidak ikut diganti.
  assert.ok(byFile("sekolah.html").script.includes("res.meta.shards_scanned"), "kunci meta utuh");
});

test("r19: angka konsisten (ribuan titik, desimal titik, tanpa strip campur)", async () => {
  const { htmls } = await buildOnce();
  assert.ok(htmls["sumber.html"].includes("★ 1.369"), "bintang cahyadsn bertitik");
  assert.ok(!htmls["sumber.html"].includes("★ 1369"), "tanpa ribuan polos");
  assert.ok(htmls["wilayah.html"].includes("(kecocokan 99.6%)"), "persen wilayah titik");
  assert.ok(htmls["sumber.html"].includes("(99.6%)"), "persen cahyadsn titik");
  for (const [file, html] of Object.entries(htmls)) {
    assert.ok(!/99,6%/.test(html), file + " tanpa koma desimal campur");
  }
  assert.ok(siteJs().includes("toLocaleString('id-ID')"), "fmt id-ID utuh");
});

test("r19: keyboard-only (fokus terlihat, fokus ke hasil, ESC menutup)", async () => {
  const { htmls } = await buildOnce();
  assert.ok(siteCss().includes("button:focus-visible"), "semua tombol dapat outline fokus");
  for (const f of ["sekolah.html", "kampus.html"]) {
    assert.ok(byFile(f).script.includes("metaEl.setAttribute('tabindex', '-1'); metaEl.focus();"), f + " fokus ke status hasil");
  }
  for (const f of ["wilayah.html", "sumber.html"]) {
    assert.ok(byFile(f).script.includes("out.setAttribute('tabindex', '-1'); out.focus();"), f + " fokus ke keluaran");
  }
  for (const [file, html] of Object.entries(htmls)) {
    assert.ok(html.includes('c.textContent = "Tutup"'), file + " banner punya tombol tutup");
    assert.ok(html.includes('e.key === "Escape"'), file + " ESC menutup banner");
  }
  assert.ok(!PAGES().some((p) => (p.script || "").includes("alert(")), "tanpa jebakan alert");
});

test("r19: screen-reader (live region, label, peran status, dekoratif bisu)", async () => {
  const { htmls } = await buildOnce();
  assert.ok(siteJs().includes("pre.setAttribute('aria-live', 'polite')"), "semua pre keluaran diumumkan");
  assert.ok(siteJs().includes("setAttribute('aria-label', 'Salin isi blok')"), "label salin utuh");
  assert.ok(siteJs().includes("setAttribute('aria-label', s + ' stars, '"), "widget bintang berlabel hitung");
  assert.ok(byFile("kualitas.html").body.includes('id="badge-status" role="status"'), "lencana kualitas berstatus");
  assert.ok(byFile("offline.html").body.includes('id="net-state" role="status"'), "status luring berstatus");
  assert.ok(byFile("peta.html").body.includes('role="region" aria-label="Peta Indonesia"'), "peta region berlabel");
  for (const f of ["sekolah.html", "kampus.html", "peta.html"]) {
    assert.ok(byFile(f).body.includes('role="status"'), f + " meta hasil berstatus");
  }
  for (const [file, html] of Object.entries(htmls)) {
    const brands = html.match(/<span class="aksara" aria-hidden="true"/g) || [];
    assert.equal(brands.length, 2, file + " aksara header+footer bisu (" + brands.length + ")");
    assert.ok(!html.includes('<span class="aksara">'), file + " tanpa aksara tanpa label");
  }
  const idx = byFile("index.html").body;
  assert.ok(idx.includes('aria-label="Salin perintah SDK JS"'), "salin JS berkonteks");
  assert.ok(idx.includes('aria-label="Salin perintah SDK Python"'), "salin Python berkonteks");
  assert.ok(idx.includes('aria-label="Salin perintah SDK PHP"'), "salin PHP berkonteks");
  assert.ok(idx.includes('id="kx-copy" aria-label="Salin JSON konsol"'), "salin konsol berkonteks");
  const wil = byFile("wilayah.html").body;
  assert.ok(wil.includes('id="btn-w-search" aria-label="Cari wilayah"'), "cari ganda dibedakan 1");
  assert.ok(wil.includes('id="btn-p-search" aria-label="Cari kode pos"'), "cari ganda dibedakan 2");
  assert.ok(byFile("sumber.html").body.includes('id="btn-x-try" aria-label="Coba API eksternal"'), "coba berkonteks");
  for (const f of ["analitik.html", "kualitas.html"]) {
    assert.ok(byFile(f).script.includes('bar-track" aria-hidden="true"'), f + " trek bar dekoratif");
  }
  // Tiap input teks/select tetap punya label for/id.
  for (const p of PAGES()) {
    for (const m of p.body.matchAll(/<(?:input|select)[^>]*id="([^"]+)"[^>]*>/g)) {
      if (/type="hidden"/.test(m[0])) continue;
      assert.ok(p.body.includes('<label for="' + m[1] + '"'), p.file + " #" + m[1] + " berlabel");
    }
  }
});

test("r19: tiap galat menyebut apa, kenapa, dan apa-selanjutnya", () => {
  const must = [
    ["index.html", "'. Muat ulang halaman untuk mencoba lagi.'; });", 3],
    ["index.html", "Gagal memuat: ", 1],
    ["index.html", "Periksa koneksi lalu pilih endpoint lagi.", 1],
    ["sekolah.html", "Periksa koneksi lalu tekan Cari lagi.", 2],
    ["sekolah.html", "Periksa filter lalu coba lagi.", 1],
    ["sekolah.html", "Mode pratinjau luring (", 1],
    ["wilayah.html", "Gagal mencari wilayah: ", 1],
    ["wilayah.html", "Gagal mencari kode pos: ", 2],
    ["wilayah.html", "Gagal memuat crosswalk: ", 1],
    ["wilayah.html", "Periksa koneksi lalu tekan Cari lagi.", 3],
    ["kampus.html", "Periksa koneksi lalu tekan Cari lagi.", 1],
    ["peta.html", "Pilih provinsi lain atau muat ulang halaman.", 1],
    ["peta.html", "Coba titik atau radius lain.", 1],
    ["peta.html", "Gagal memuat poligon provinsi: ", 1],
    ["analitik.html", "Gagal merender analitik: ", 2],
    ["kualitas.html", "Gagal merender laporan kualitas: ", 2],
  ];
  for (const [file, frag, count] of must) {
    const n = byFile(file).script.split(frag).length - 1;
    assert.equal(n, count, file + " '" + frag.slice(0, 42) + "' x" + count + " (dapat " + n + ")");
  }
  assert.ok(byFile("analitik.html").script.includes("Muat ulang halaman untuk mencoba lagi."), "analitik ada aksi");
  assert.ok(byFile("kualitas.html").script.includes("Muat ulang halaman untuk mencoba lagi."), "kualitas ada aksi");
  assert.ok(byFile("peta.html").script.includes("File GeoJSON tetap tersedia di /v1/geojson/provinces.geojson."), "peta luring ada jalan keluar");
  for (const p of PAGES()) {
    assert.ok(!(p.script || "").includes("Error: "), p.file + " tanpa pesan Inggris Error:");
  }
});

test("r19: gerak, kontras cetak, dan zum 200% tanpa luber", () => {
  assert.ok(siteJs().includes("prefers-reduced-motion"), "count-up hormat gerak");
  const peta = byFile("peta.html").script;
  assert.ok(peta.includes("prefers-reduced-motion"), "peta baca preferensi gerak");
  assert.ok(peta.includes("fadeAnimation: !RM, zoomAnimation: !RM"), "animasi ubin/zoom dimatikan");
  assert.equal((peta.match(/animate: !RM/g) || []).length, 3, "fitBounds x2 dan setView x1 tanpa animasi");
  const css = siteCss();
  assert.ok(css.includes("--brand-dark: #b91c1c;"), "cetak menimpa aksen merah");
  assert.ok(css.includes("pre, .console pre { background: #fff; color: #000;"), "cetak pre terang");
  assert.ok(css.includes(".grad-word { background: none; color: #000;"), "cetak gradien jadi teks");
  assert.ok(css.includes(".cta-band h2, .cta-band p { text-shadow: none; }"), "cetak CTA tanpa bayang");
  assert.ok(css.includes(".ledger-row .v, .dl-btn > span:first-child { min-width: 0; overflow-wrap: anywhere; }"), "teks panjang membungkus");
  for (const [fg, bg, label] of [["#b91c1c", "#ffffff", "aksen cetak"], ["#333333", "#ffffff", "redup cetak"], ["#000000", "#ffffff", "isi cetak"]]) {
    const r = ratio(fg, bg);
    assert.ok(r >= 4.5, label + " " + fg + "/" + bg + " = " + r.toFixed(2) + " < 4.5");
  }
});

test("r19: kerangka 11 halaman identik, judul berseri · IkiApi", async () => {
  const { htmls } = await buildOnce();
  const part = (html, tag, cls) => {
    const m = html.match(new RegExp("<" + tag + '[^>]*class="' + cls + '"[\\s\\S]*?</' + tag + ">"));
    assert.ok(m, tag + "." + cls + " ada");
    return m[0];
  };
  const norm = (html) => html.split(BASE.pagesBaseUrl + "/").join("./");
  const ref = norm(htmls["index.html"]);
  for (const f of Object.keys(htmls)) {
    const h = norm(htmls[f]);
    assert.equal(part(h, "header", "site-header"), part(ref, "header", "site-header"), f + " header identik");
    assert.equal(part(h, "nav", "site-nav"), part(ref, "nav", "site-nav"), f + " nav identik");
    assert.equal(part(h, "footer", "site-footer"), part(ref, "footer", "site-footer"), f + " footer identik");
    assert.equal((h.match(/<h1[\s>]/g) || []).length, 1, f + " satu h1");
    assert.ok(h.includes('<html lang="id">'), f + " lang id");
  }
  assert.equal(new Set(PAGES().map((p) => p.title)).size, 11, "11 judul unik");
  for (const p of PAGES()) {
    if (p.file === "index.html") {
      assert.ok(p.title.startsWith("IkiApi:"), "beranda memakai prefiks IkiApi:");
    } else {
      assert.ok(p.title.includes("· IkiApi"), p.file + " pemisah judul ·");
    }
    assert.ok(!p.title.includes("|"), p.file + " tanpa pemisah pipa");
  }
});

test("r19: skrip inline dan aset lolos vm.Script", () => {
  new vm.Script(siteJs(), { filename: "site.js" });
  const reg = shell({ page: "x.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  const m = reg.match(/<script>if \("serviceWorker"[\s\S]*?<\/script>/);
  assert.ok(m, "cuplikan registrasi SW ada");
  new vm.Script(m[0].replace(/^<script>|<\/script>$/g, ""), { filename: "swreg.cjs" });
  let n = 0;
  for (const p of PAGES()) {
    const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
    let s;
    while ((s = re.exec(p.script || "")) !== null) {
      if (!s[2].trim() || !/<|=|\(/.test(s[2])) continue;
      const code = /type\s*=\s*["']module["']/.test(s[1]) || /^\s*import\s/m.test(s[2])
        ? s[2].replace(/^\s*import\s[^;]+;?\s*$/gm, ";")
        : s[2];
      new vm.Script(code, { filename: p.file });
      n += 1;
    }
  }
  assert.ok(n >= 10, "mencakup semua skrip isi (2 src-only dikecualikan), dapat " + n);
});

test("r19: anggaran byte tetap lolos setelah perbaikan", async () => {
  const { htmls } = await buildOnce();
  let total = 0;
  for (const [file, html] of Object.entries(htmls)) {
    const n = Buffer.byteLength(html, "utf8");
    total += n;
    assert.ok(n < 24576, file + " " + n + " byte melebihi 24 KB");
  }
  assert.ok(total < 150000, "total " + total + " byte melebihi 150 KB");
  assert.ok(Buffer.byteLength(siteCss(), "utf8") < 24576, "site.css melebihi 24 KB");
  assert.ok(Buffer.byteLength(siteJs(), "utf8") < 8192, "site.js melebihi 8 KB");
});

test("r19: deterministik (2x build byte identik)", async () => {
  const a = await buildOnce();
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r19-b-"));
  try {
    await buildSitePages({ distDir: tmp, ...BASE });
    for (const p of PAGES()) {
      const h = await readFile(path.join(tmp, p.file), "utf8");
      assert.equal(h, a.htmls[p.file], p.file + " byte identik antar build");
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  void HERE;
});
