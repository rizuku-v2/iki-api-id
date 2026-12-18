import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { allPages, extraPages } from "../src/builders/site-pages.js";
import { shell, siteCss, siteJs } from "../src/builders/site-theme.js";
import { buildSitePages } from "../src/builders/site-builder.js";

const BASE = {
  repoSlug: "rizuku-v2/iki-api-id",
  pagesBaseUrl: "https://rizuku-v2.github.io/iki-api-id",
};

function scriptBodies(page) {
  const out = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(page.script || "")) !== null) out.push({ attrs: m[1], code: m[2] });
  return out;
}

test("situs punya 9 halaman navigasi + 404/offline di luar sitemap", () => {
  const pages = allPages();
  assert.equal(pages.length, 9);
  assert.deepEqual(
    pages.map((p) => p.file),
    ["index.html", "sekolah.html", "wilayah.html", "kampus.html", "peta.html", "analitik.html", "kualitas.html", "unduh.html", "sumber.html"]
  );
  for (const p of pages) {
    assert.ok(p.title && p.desc && p.body, p.file + " wajib punya title/desc/body");
    assert.ok(!p.body.includes("<main"), p.file + " body tidak boleh membawa <main> sendiri");
  }
  const extra = extraPages();
  assert.deepEqual(extra.map((p) => p.file).sort(), ["404.html", "offline.html"]);
  for (const p of extra) {
    assert.ok(!p.body.includes("<main"), p.file + " tidak boleh main bersarang");
    assert.ok(!p.body.includes('id="main"'), p.file + " tidak boleh id main ganda");
  }
});

test("shell: kanonis per halaman, noindex hanya untuk 404/offline", () => {
  const idx = shell({ page: "index.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  assert.ok(idx.includes('<html lang="id">'), "lang id");
  assert.ok(idx.includes('<link rel="canonical" href="' + BASE.pagesBaseUrl + '/" />'), "kanonis beranda");
  assert.ok(idx.includes('property="og:url" content="' + BASE.pagesBaseUrl + '/"'), "og url beranda");
  assert.ok(!idx.includes("noindex"), "halaman isi tidak noindex");
  const sek = shell({ page: "sekolah.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  assert.ok(sek.includes('<link rel="canonical" href="' + BASE.pagesBaseUrl + '/sekolah.html" />'), "kanonis halaman dalam");
  const notFound = shell({ page: "404.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl, noindex: true });
  assert.ok(notFound.includes('<meta name="robots" content="noindex" />'), "404 noindex");
  assert.equal(notFound.match(/<main/g).length, 1, "tepat satu landmark main");
});

test("sekolah: paginasi tahan balap, ekspor selalu memberi kabar", () => {
  const page = allPages().find((p) => p.file === "sekolah.html");
  assert.ok(page.script.includes("var searchSeq = 0;"), "penghitung sekuens ada");
  assert.ok(page.script.includes("var mySeq = ++searchSeq;"), "setiap cari menaikkan sekuens");
  assert.ok(page.script.includes("if (mySeq !== searchSeq) return;"), "respons basi dibuang");
  assert.ok(page.script.includes("$('search-meta').textContent = 'Gagal mengekspor: '"), "gagal ekspor tampil di meta");
});

test("sekolah: ekspor CSV aman formula dan terbaca Excel", () => {
  const page = allPages().find((p) => p.file === "sekolah.html");
  assert.ok(page.script.includes("/^[=+\\-@\\t\\r]/"), "awat '=' '+' '-' '@' tab CR");
  assert.ok(page.script.includes("'\\uFEFF' + header"), "BOM di depan header CSV");
});

test("wilayah: pesan galat desa tidak tertukar laporan kualitas", () => {
  const page = allPages().find((p) => p.file === "wilayah.html");
  assert.ok(page.script.includes("Gagal memuat desa ("), "pesan menyebut desa");
  assert.ok(!page.script.includes("laporan kualitas"), "tidak ada sisa pesan kualitas");
  assert.ok(page.script.includes("\\d{6}"), "validasi 6 digit kecamatan");
});

test("peta: aman saat Leaflet CDN mati, atribusi dikutip", () => {
  const page = allPages().find((p) => p.file === "peta.html");
  assert.ok(
    page.script.includes("if (!mapInstance || typeof window.L === 'undefined')"),
    "plotNearbyAt berhenti sopan tanpa peta"
  );
  assert.ok(page.script.includes('href="https://www.openstreetmap.org/copyright"'), "atribusi href dikutip");
  assert.ok(page.script.includes('target="_blank"'), "atribusi target dikutip");
});

test("kualitas: tahan saat blob schools hilang", () => {
  const page = allPages().find((p) => p.file === "kualitas.html");
  assert.ok(page.script.includes("var schools = quality.schools || {};"), "schools selalu objek");
  assert.ok(!page.script.includes("quality.schools."), "tidak ada akses langsung quality.schools");
});

test("offline: tidak reload berulang saat daring", () => {
  const page = extraPages().find((p) => p.file === "offline.html");
  assert.ok(page.script.includes("window.addEventListener('online'"), "reload hanya saat event online");
  assert.ok(page.script.includes("btn-retry"), "tombol coba lagi ada");
  const reloads = (page.script.match(/location\.reload\(\)/g) || []).length;
  assert.equal(reloads, 2, "tepat dua reload: event online dan tombol");
  assert.ok(!/if\s*\(navigator\.onLine\)[^{]*\{[^}]*reload/.test(page.script), "tanpa reload langsung saat daring");
});

test("tema: CSS label bar dan kepala sumber aman di 360px", () => {
  const css = siteCss();
  assert.ok(css.includes(".bar-row > span:first-child"), "label bar boleh patah baris");
  assert.ok(css.includes("overflow-wrap: anywhere"), "teks panjang tidak meluber");
  assert.ok(css.includes(".src-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }"), "kepala sumber membungkus");
  assert.ok(!css.includes("—") && !css.includes("–"), "tanpa em/en dash");
});

test("tema: getJSON tidak pecah di WebView lama", () => {
  const js = siteJs();
  assert.ok(js.includes("typeof AbortSignal.timeout === 'function'"), "ada jalan pintas saat timeout absen");
  assert.ok(js.includes("window.Iki ="), "namespace Iki diekspor");
});

test("semua skrip inline lolos node --check", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-site-r14-"));
  try {
    const jobs = [];
    for (const page of [...allPages(), ...extraPages()]) {
      for (const [i, s] of scriptBodies(page).entries()) {
        const isModule = /type\s*=\s*["']module["']/.test(s.attrs) || /^\s*import\s/m.test(s.code);
        const file = path.join(tmp, page.file + "-" + i + (isModule ? ".mjs" : ".cjs"));
        jobs.push({ file, code: s.code });
      }
    }
    assert.ok(jobs.length >= 11, "semua halaman berkontribusi skrip, dapat " + jobs.length);
    for (const j of jobs) await writeFile(j.file, j.code);
    await writeFile(path.join(tmp, "site.js"), siteJs());
    for (const j of jobs) execFileSync(process.execPath, ["--check", j.file], { stdio: "pipe" });
    execFileSync(process.execPath, ["--check", path.join(tmp, "site.js")], { stdio: "pipe" });
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("buildSitePages: 404 noindex dan satu main di dist", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-site-dist-"));
  try {
    const { files } = await buildSitePages({ distDir: tmp, ...BASE });
    assert.ok(files.includes("404.html") && files.includes("offline.html"), "ekstra ikut dibangun");
    assert.ok(files.includes("sitemap.xml"), "sitemap ikut dibangun");
    const sitemap = await readFile(path.join(tmp, "sitemap.xml"), "utf8");
    assert.ok(!sitemap.includes("404.html") && !sitemap.includes("offline.html"), "ekstra di luar sitemap");
    const notFound = await readFile(path.join(tmp, "404.html"), "utf8");
    assert.ok(notFound.includes('<meta name="robots" content="noindex" />'), "404 dist noindex");
    assert.equal(notFound.match(/<main/g).length, 1, "dist 404 satu main");
    const index = await readFile(path.join(tmp, "index.html"), "utf8");
    assert.ok(!index.includes("noindex"), "dist index boleh diindeks");
    assert.ok(index.includes("application/ld+json"), "JSON-LD dataset ada");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
