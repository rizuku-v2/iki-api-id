import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { allPages, extraPages } from "../src/builders/site-pages.js";
import { escAttr, shell, siteCss, siteJs } from "../src/builders/site-theme.js";
import { buildSitePages } from "../src/builders/site-builder.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = {
  repoSlug: "rizuku-v2/iki-api-id",
  pagesBaseUrl: "https://rizuku-v2.github.io/iki-api-id",
};
const byFile = (f) => [...allPages(), ...extraPages()].find((p) => p.file === f);
// ID milik kerangka shell (di luar body tiap halaman).
const CHROME_IDS = new Set(["main", "ft-date", "gh-widget", "gh-stars", "gh-forks"]);

function scriptBodies(page) {
  const out = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(page.script || "")) !== null) out.push({ attrs: m[1], code: m[2] });
  if (out.length === 0 && (page.script || "").trim()) out.push({ attrs: "", code: page.script });
  return out;
}

async function buildAll(base = BASE) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r18-"));
  const res = await buildSitePages({ distDir: tmp, ...base });
  const htmls = {};
  for (const p of [...allPages(), ...extraPages()]) {
    htmls[p.file] = await readFile(path.join(tmp, p.file), "utf8");
  }
  return { tmp, htmls, files: res.files };
}

function loadIki(fetchImpl) {
  const sandbox = {
    document: {
      readyState: "complete",
      addEventListener() {},
      getElementById() { return null; },
      querySelectorAll() { return []; },
      body: { getAttribute() { return null; } },
    },
    window: {},
    navigator: {},
    AbortSignal: {},
    fetch: fetchImpl,
  };
  vm.createContext(sandbox);
  vm.runInContext(siteJs(), sandbox, { filename: "site.js" });
  return sandbox.window.Iki;
}

test("r18: kerangka identik di 11 halaman (diff mekanis header/nav/footer)", async () => {
  const { tmp, htmls } = await buildAll();
  try {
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
    }
    // Tanpa normalisasi: hanya 404 yang absolut, sisanya relatif.
    for (const f of Object.keys(htmls)) {
      if (f === "404.html") {
        assert.ok(!htmls[f].includes('href="./') && !htmls[f].includes('src="./'), "404 tanpa relatif");
      } else {
        assert.ok(htmls[f].includes('href="./assets/site.css"'), f + " aset relatif");
      }
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r18: SEO dan a11y per halaman (11 halaman, tanpa browser)", async () => {
  const { tmp, htmls } = await buildAll();
  try {
    const pages = [...allPages(), ...extraPages()];
    assert.equal(new Set(pages.map((p) => p.title)).size, 11, "judul unik 11 halaman");
    assert.equal(new Set(pages.map((p) => p.desc)).size, 11, "deskripsi unik 11 halaman");
    for (const [file, html] of Object.entries(htmls)) {
      assert.ok(html.startsWith("<!DOCTYPE html>\n"), file + " doctype");
      assert.ok(html.includes('<html lang="id">'), file + " lang id");
      const head = html.split("</head>")[0];
      const firstMeta = head.match(/<meta[^>]*>/);
      assert.ok(firstMeta && firstMeta[0].includes('charset="utf-8"'), file + " charset pertama");
      assert.ok(head.includes('name="viewport" content="width=device-width, initial-scale=1"'), file + " viewport");
      assert.ok(head.includes('rel="icon"'), file + " favicon");
      assert.ok(head.includes('property="og:title"') && head.includes('property="og:description"'), file + " OG teks");
      assert.ok(head.includes('property="og:image" content="https://'), file + " OG image absolut");
      const can = head.match(/<link rel="canonical" href="([^"]+)" \/>/);
      assert.ok(can, file + " kanonis ada");
      assert.ok(can[1].startsWith("https://"), file + " kanonis absolut");
      assert.ok(!can[1].replace("https://", "").includes("//"), file + " kanonis tanpa dobel garis miring");
      assert.ok(html.includes('<a class="skip" href="#main">') && html.includes('id="main"'), file + " skip-link");
      assert.equal((html.match(/<main[\s>]/g) || []).length, 1, file + " satu main");
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, file + " satu h1");
      assert.ok(!html.includes("__REPO_SLUG__") && !html.includes("__PAGES_BASE_URL__") && !html.includes("__RELEASE_BASE__"), file + " tanpa placeholder");
      assert.ok(!html.includes("—") && !html.includes("–"), file + " tanpa em/en dash");
      assert.ok(!html.includes("\r"), file + " tanpa CR");
      assert.ok(!html.startsWith("﻿"), file + " tanpa BOM");
      assert.ok(html.endsWith("</html>\n"), file + " newline penutup");
      if (file === "404.html" || file === "offline.html") {
        assert.ok(html.includes('content="noindex"'), file + " noindex");
      } else {
        assert.ok(!html.includes("noindex"), file + " boleh diindeks");
      }
    }
    const sitemap = await readFile(path.join(tmp, "sitemap.xml"), "utf8");
    assert.equal((sitemap.match(/<url>/g) || []).length, 9, "sitemap 9 URL");
    assert.ok(!sitemap.includes("404.html") && !sitemap.includes("offline.html"), "ekstra di luar sitemap");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r18: tiap halaman mandiri (tanpa SPA, ID dirujuk hanya milik sendiri)", () => {
  for (const p of [...allPages(), ...extraPages()]) {
    const s = p.script || "";
    assert.ok(!/pushState|replaceState|popstate|hashchange|history\./.test(s), p.file + " tanpa router SPA");
    for (const m of s.matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']/gm)) {
      assert.ok(m[1].startsWith("./"), p.file + " impor relatif: " + m[1]);
    }
    const bodyIds = new Set([...p.body.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    const refs = new Set([
      ...[...s.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]),
      ...[...s.matchAll(/\$\("([^"]+)"\)/g)].map((m) => m[1]),
      ...[...s.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]),
    ]);
    assert.ok(refs.size > 0 || p.file === "404.html", p.file + " merujuk ID atau tanpa skrip");
    for (const id of refs) {
      assert.ok(bodyIds.has(id) || CHROME_IDS.has(id), p.file + " #" + id + " milik halaman sendiri");
    }
  }
});

test("r18: build deterministik dan murni (panggil 2x hasil sama, tanpa shared state)", async () => {
  const a = await buildAll();
  const b = await buildAll();
  try {
    assert.deepEqual(Object.keys(a.htmls).sort(), Object.keys(b.htmls).sort());
    for (const f of Object.keys(a.htmls)) assert.equal(a.htmls[f], b.htmls[f], f + " byte identik antar build");
    assert.deepEqual(a.files.sort(), b.files.sort(), "daftar berkas identik");
    const cssA = await readFile(path.join(a.tmp, "assets", "site.css"), "utf8");
    const cssB = await readFile(path.join(b.tmp, "assets", "site.css"), "utf8");
    assert.equal(cssA, cssB, "site.css identik antar build");
  } finally {
    await rm(a.tmp, { recursive: true, force: true });
    await rm(b.tmp, { recursive: true, force: true });
  }
  const h1 = shell({ page: "sekolah.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  const h2 = shell({ page: "sekolah.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  assert.equal(h1, h2, "shell murni");
  const p1 = allPages();
  const p2 = allPages();
  assert.notEqual(p1[0], p2[0], "allPages objek segar");
  p1[0].title = "DIUBAH";
  assert.notEqual(p2[0].title, "DIUBAH", "mutasi satu hasil tidak bocor");
  const mutTmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r18-mut-"));
  try {
    const args = { distDir: mutTmp, repoSlug: BASE.repoSlug, pagesBaseUrl: BASE.pagesBaseUrl };
    const snap = JSON.stringify(args);
    await buildSitePages(args);
    assert.equal(JSON.stringify(args), snap, "argumen tidak dimutasi");
  } finally {
    await rm(mutTmp, { recursive: true, force: true });
  }
  for (const f of ["site-pages.js", "site-theme.js", "site-builder.js"]) {
    const src = await readFile(path.join(HERE, "..", "src", "builders", f), "utf8");
    assert.ok(!/^(let|var) /m.test(src), f + " tanpa module-level let/var");
  }
  for (const f of ["site-pages.js", "site-builder.js"]) {
    const src = await readFile(path.join(HERE, "..", "src", "builders", f), "utf8");
    assert.ok(!src.includes("Date.now") && !src.includes("Math.random"), f + " deterministik");
  }
});

test("r18: getJSON membedakan timeout vs galat umum", async () => {
  const toErr = Object.assign(new Error("sinyal batal"), { name: "TimeoutError" });
  const ikiT = loadIki(() => Promise.reject(toErr));
  await assert.rejects(ikiT.getJSON("https://x.test/v1/a.json"), /Waktu habis \(20 detik\) untuk https:\/\/x\.test\/v1\/a\.json/);
  const ikiA = loadIki(() => Promise.reject(Object.assign(new Error("batal"), { name: "AbortError" })));
  await assert.rejects(ikiA.getJSON("https://x.test/v1/b.json"), /Waktu habis \(20 detik\)/);
  const ikiE = loadIki(() => Promise.reject(new Error("boom jaringan")));
  await assert.rejects(ikiE.getJSON("https://x.test/v1/c.json"), /boom jaringan/, "galat umum diteruskan utuh");
  const passthrough = await ikiE.getJSON("https://x.test/v1/c.json").then(
    () => "TAK-GAGAL",
    (e) => e.name + "|" + e.message
  );
  assert.equal(passthrough, "Error|boom jaringan", "nama dan pesan galat umum utuh");
  const ikiOk = loadIki(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ a: 1 }) }));
  assert.deepEqual(await ikiOk.getJSON("https://x.test/v1/d.json"), { a: 1 }, "sukses utuh");
  const iki404 = loadIki(() => Promise.resolve({ ok: false, status: 404 }));
  await assert.rejects(iki404.getJSON("https://x.test/v1/e.json"), /HTTP 404/, "HTTP non-ok tetap dilaporkan");
});

test("r18: index tidak menggantung saat katalog/quality gagal", () => {
  const s = byFile("index.html").script;
  assert.ok(s.includes("forEach(function (id) { $(id).textContent = '-'; })"), "catch katalog mereset semua count");
  for (const id of ["inv-sekolah", "inv-wilayah", "inv-kampus", "inv-peta", "inv-analitik", "inv-kualitas"]) {
    assert.ok(s.includes("'" + id + "'"), id + " ikut direset");
  }
  assert.ok(s.includes("else $('inv-kualitas').textContent = '-';"), "quality null tidak menggantung …");
});

test("r18: sekolah pulihkan halaman saat gagal dan jaga paritas ekspor", () => {
  const s = byFile("sekolah.html").script;
  assert.ok(s.includes("var prevPage = currentPage;"), "halaman disimpan sebelum fetch");
  assert.ok(s.includes("currentPage = prevPage;"), "gagal mengembalikan halaman tampil");
  assert.ok(s.includes("listEl.innerHTML = '<tr><td colspan=\"6\">Gagal mencari: ' + esc(err.message)"), "tabel tidak basi saat gagal");
  assert.ok(s.includes("sebelum mengekspor"), "ekspor wajib kabupaten/NPSN seperti cari");
  assert.ok((s.match(/\^\(\\d\{8\}/g) || []).length >= 2, "regex NPSN dipakai cari dan ekspor");
  const m = s.match(/rows\.filter\(function \(s\) \{ return ([^;]+); \}\)/);
  assert.ok(m, "predikat ekspor terekstrak");
  const kept = vm.runInNewContext("(function () { var rows = ["
    + "{ npsn: 'ok', coordinates: { lat: -6.1, lng: 106.8 } },"
    + "{ npsn: 'lat-besar', coordinates: { lat: 95, lng: 106 } },"
    + "{ npsn: 'lng-besar', coordinates: { lat: -6.1, lng: 999 } },"
    + "{ npsn: 'nan', coordinates: { lat: NaN, lng: 106.8 } }"
    + "]; return rows.filter(function (s) { return " + m[1] + "; }).map(function (s) { return s.npsn; }); })()");
  assert.equal(JSON.stringify(kept), '["ok"]', "ekspor menolak luar rentang seperti marker peta");
});

test("r18: wilayah konsisten bahasa, empty-state membantu, desa bertimeout", () => {
  for (const p of [...allPages(), ...extraPages()]) {
    assert.ok(!(p.script || "").includes("Error: "), p.file + " tanpa pesan Inggris Error:");
  }
  const s = byFile("wilayah.html").script;
  assert.ok(s.includes("Tidak ada wilayah yang cocok. Coba kata kunci lain."), "wilayah kosong membantu");
  assert.ok(s.includes("Tidak ada kode pos yang cocok. Coba kata kunci lain."), "kodepos kosong membantu");
  assert.ok(s.includes("Iki.getJSON('./v1/wilayah/villages/regency/'"), "desa lewat getJSON bertimeout");
  assert.ok(!s.includes("fetch('./v1/"), "tanpa fetch mentah tanpa timeout");
  assert.ok(s.includes("Gagal memuat desa ("), "pesan desa utuh");
});

test("r18: kampus jujur saat gagal, tanpa jargon pipeline", () => {
  const s = byFile("kampus.html").script;
  assert.ok(s.includes("metaEl.textContent = 'Gagal mencari kampus: ' + err.message;"), "galat cari menyebut kampus");
  assert.ok(!s.includes("Modul kampus belum tersedia"), "tanpa klaim modul hilang");
  assert.ok(s.includes("listEl.innerHTML = '<tr><td colspan=\"4\">Gagal mencari kampus: ' + esc(err.message)"), "tabel tidak basi");
  assert.ok(s.includes("Gagal memuat indeks kampus ("), "indeks gagal jujur beserta sebab");
  assert.ok(s.includes("Muat ulang halaman untuk mencoba lagi."), "ada aksi lanjutan");
  for (const p of [...allPages(), ...extraPages()]) {
    assert.ok(!(p.script || "").includes("Pipeline:"), p.file + " tanpa jargon pipeline");
    assert.ok(!(p.script || "").includes("setelah build"), p.file + " tanpa jargon build");
  }
});

test("r18: peta memberi kabar muat provinsi; bar analitik/kualitas jujur metrik hilang", () => {
  const p = byFile("peta.html").script;
  assert.ok(p.includes("$('map-info').textContent = 'Memuat poligon provinsi"), "loader provinsi berstatus");
  assert.ok(
    p.indexOf("Memuat poligon provinsi") < p.indexOf("return client.getProvinceGeoJson()"),
    "status ditulis sebelum fetch"
  );
  const a = byFile("analitik.html").script;
  assert.ok(a.includes("(miss ? '-' : esc(v) + '%')"), "analitik hilang jadi strip");
  assert.ok(a.includes("Number(v) || 0"), "ekspresi lebar analitik utuh");
  const q = byFile("kualitas.html").script;
  assert.ok(q.includes("? '-' : esc(kv[1]) + '%'"), "kualitas hilang jadi strip");
  assert.ok(q.includes("Number(kv[1]) || 0"), "ekspresi lebar kualitas utuh");
  assert.ok(a.includes("$('out-analytics').textContent = 'Analitik belum tersedia"), "prefiks analitik utuh");
  assert.ok(a.includes("Muat ulang halaman untuk mencoba lagi."), "analitik kosong ada aksi");
  assert.ok(q.includes("LOLOS VALIDASI") && q.includes("ADA PERINGATAN"), "lencana Indonesia");
  assert.ok(!q.includes("VALIDATED PASS") && !q.includes("CHECK WARNINGS"), "tanpa lencana Inggris");
});

test("r18: sumber membedakan timeout 15 detik dari gagal umum", () => {
  const s = byFile("sumber.html").script;
  assert.ok(s.includes("var timedOut = false;"), "bendera timeout ada");
  assert.ok(s.includes("timedOut = true; ctrl.abort();"), "timer menandai timeout");
  assert.ok(s.includes("Waktu habis (15 detik). API eksternal lambat; coba lagi atau buka URL langsung."), "pesan timeout khusus");
  assert.ok(s.includes("Gagal: ' + err.message + ' (API eksternal bisa lambat/mati;"), "pesan umum utuh");
});

test("r18: salinan angka konsisten, tanpa singkatan rb campur", () => {
  for (const p of [...allPages(), ...extraPages()]) {
    const html = shell({ page: p.file, title: p.title, desc: p.desc, body: p.body, head: p.head || "", script: p.script || "", pagesBaseUrl: BASE.pagesBaseUrl });
    assert.ok(!/\d+rb\b/.test(html), p.file + " tanpa singkatan rb");
  }
  assert.ok(byFile("index.html").head.includes("561 ribu sekolah"), "JSON-LD konsisten dengan copy terlihat");
  const js = siteJs();
  assert.ok(js.includes("toLocaleString('id-ID')"), "angka dinamis format id-ID");
  for (const f of ["sekolah.html", "kampus.html", "peta.html", "index.html"]) {
    assert.ok(byFile(f).script.includes("fmt("), f + " count dinamis lewat fmt");
  }
});

test("r18: kanonis tahan base URL ber-garis miring akhir", async () => {
  const slash = shell({ page: "sekolah.html", title: "T", desc: "D", body: "B", pagesBaseUrl: "https://x.test/y/" });
  assert.ok(slash.includes('<link rel="canonical" href="https://x.test/y/sekolah.html" />'), "kanonis tunggal");
  assert.ok(slash.includes('property="og:url" content="https://x.test/y/sekolah.html"'), "og:url tunggal");
  for (const m of slash.matchAll(/<link rel="canonical" href="([^"]+)" \/>/g)) {
    assert.ok(!m[1].replace("https://", "").includes("//"), "kanonis tanpa dobel: " + m[1]);
  }
  for (const m of slash.matchAll(/property="og:(?:url|image)" content="([^"]+)"/g)) {
    assert.ok(!m[1].replace("https://", "").includes("//"), "OG tanpa dobel: " + m[1]);
  }
  const normal = shell({ page: "sekolah.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  assert.ok(normal.includes('<link rel="canonical" href="' + BASE.pagesBaseUrl + '/sekolah.html" />'), "input normal identik");
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r18-slash-"));
  try {
    await buildSitePages({ distDir: tmp, repoSlug: BASE.repoSlug, pagesBaseUrl: "https://x.test/y/" });
    const idx = await readFile(path.join(tmp, "index.html"), "utf8");
    assert.ok(idx.includes('<link rel="canonical" href="https://x.test/y/" />'), "kanonis beranda tunggal");
    assert.ok(!idx.includes("x.test/y//"), "dist tanpa dobel garis miring");
    const sitemap = await readFile(path.join(tmp, "sitemap.xml"), "utf8");
    assert.ok(sitemap.includes("https://x.test/y/sekolah.html"), "sitemap tunggal");
    assert.ok(!sitemap.replace(/https?:\/\//g, "").includes("//"), "sitemap tanpa dobel");
    const nf = await readFile(path.join(tmp, "404.html"), "utf8");
    assert.ok(nf.includes('href="https://x.test/y/assets/site.css"'), "404 absolut tunggal");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r18: artefak ber-newline penutup, tanpa CR/BOM; galat font ber-cause", async () => {
  assert.ok(siteCss().endsWith("\n") && !siteCss().endsWith("\n\n"), "siteCss newline tunggal");
  assert.ok(siteJs().endsWith("\n") && !siteJs().endsWith("\n\n"), "siteJs newline tunggal");
  assert.ok(!siteCss().includes("\r") && !siteJs().includes("\r"), "aset tanpa CR");
  const { tmp } = await buildAll();
  try {
    for (const f of ["assets/site.css", "assets/site.js", "sitemap.xml", "index.html", "404.html"]) {
      const buf = await readFile(path.join(tmp, f));
      assert.equal(buf[buf.length - 1], 10, f + " newline penutup");
      assert.ok(!buf.includes(13), f + " tanpa CR");
      assert.ok(!(buf[0] === 239 && buf[1] === 187 && buf[2] === 191), f + " tanpa BOM");
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  const src = await readFile(path.join(HERE, "..", "src", "builders", "site-builder.js"), "utf8");
  assert.ok(src.includes("Font aksara hilang (assets/fonts/iki-aksara.woff2)"), "pesan font relatif");
  assert.ok(src.includes(", { cause: err });"), "sebab error dipertahankan");
  assert.equal(escAttr("a&b\"c<d>e'f"), "a&amp;b&quot;c&lt;d&gt;e&#39;f", "escAttr utuh");
});

test("r18: semua skrip inline lolos node --check dan vm.Script", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r18-vm-"));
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
    assert.ok(jobs.length >= 11, "mencakup semua skrip + registrasi SW, dapat " + jobs.length);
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

test("r18: anggaran byte tetap lolos setelah perbaikan", async () => {
  const { tmp, htmls } = await buildAll();
  try {
    let total = 0;
    for (const [file, html] of Object.entries(htmls)) {
      const n = Buffer.byteLength(html, "utf8");
      total += n;
      assert.ok(n < 24576, file + " " + n + " byte melebihi 24 KB");
    }
    assert.ok(total < 150000, "total " + total + " byte melebihi 150 KB");
    for (const page of [...allPages(), ...extraPages()]) {
      for (const s of scriptBodies(page)) {
        assert.ok(Buffer.byteLength(s.code, "utf8") < 12288, page.file + " satu blok skrip melebihi 12 KB");
      }
    }
    assert.ok(Buffer.byteLength(siteCss(), "utf8") < 24576, "site.css melebihi 24 KB");
    assert.ok(Buffer.byteLength(siteJs(), "utf8") < 8192, "site.js melebihi 8 KB");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r18: penghitung anti-balap hadir di semua widget async", () => {
  const cases = [
    ["index.html", "var KXSEQ = 0;", "if (mySeq !== KXSEQ) return;"],
    ["sekolah.html", "var searchSeq = 0;", "if (mySeq !== searchSeq) return;"],
    ["wilayah.html", "var wSeq = 0, vSeq = 0, pSeq = 0;", "if (mySeq !== pSeq) return;"],
    ["kampus.html", "var uniSeq = 0;", "if (mySeq !== uniSeq) return;"],
    ["peta.html", "var polySeq = 0, nearSeq = 0;", "if (mySeq !== nearSeq"],
    ["sumber.html", "var xSeq = 0, xCtrl = null;", "if (mySeq !== xSeq) return;"],
  ];
  for (const [f, counter, guard] of cases) {
    const s = byFile(f).script;
    assert.ok(s.includes(counter), f + " penghitung ada");
    assert.ok(s.includes(guard), f + " respons basi dibuang");
  }
});
