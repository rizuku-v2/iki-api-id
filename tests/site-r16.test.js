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

function scriptBodies(page) {
  const out = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(page.script || "")) !== null) out.push({ attrs: m[1], code: m[2] });
  if (out.length === 0 && (page.script || "").trim()) out.push({ attrs: "", code: page.script });
  return out;
}

// Jalankan site.js asli di vm dengan DOM palsu minimal, kembalikan window.Iki.
function loadIki() {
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
  };
  vm.createContext(sandbox);
  vm.runInContext(siteJs(), sandbox, { filename: "site.js" });
  return sandbox.window.Iki;
}

test("r16: esc() menetralkan nama sekolah hostile, loloskan unicode sah", () => {
  const { esc } = loadIki();
  const evil = "<script>alert(1)</script><img src=x onerror=alert(1)><svg onload=alert(1)>"
    + "\" onmouseover=\"alert(1)\" 'breakout' javascript:alert(1)\nbaris-dua";
  const out = esc(evil);
  assert.ok(!/[<>"']/.test(out), "tanpa kurung sudut dan kutip mentah: " + out);
  assert.ok(out.includes("&lt;script&gt;") && out.includes("&quot;") && out.includes("&#39;"), "entitas hadir");
  assert.ok(out.includes("\n"), "baris baru dipertahankan sebagai teks");
  assert.equal(esc("Taman Kanak \u{1F600} \u65E5\u672C\u8A9E"), "Taman Kanak \u{1F600} \u65E5\u672C\u8A9E", "emoji 4-byte dan CJK utuh");
  assert.equal(esc("\u202BSMA Negeri 1"), "\u202BSMA Negeri 1", "penanda RTL tidak merusak escape");
  const big = "A".repeat(10000);
  const t0 = Date.now();
  assert.equal(esc(big), big, "nama 10000 karakter pulang pergi");
  assert.ok(Date.now() - t0 < 1000, "esc linear, tanpa backtracking");
  assert.equal(esc(null), "", "null aman");
  assert.equal(esc(20223819), "20223819", "angka aman");
});

test("r16: fmt() tahan NaN dan 2^53 tanpa throw", () => {
  const { fmt } = loadIki();
  assert.equal(fmt(NaN), "-", "NaN jadi strip");
  assert.equal(fmt(null), "-", "null jadi strip");
  assert.doesNotThrow(() => fmt(2 ** 53 + 1), "bilangan di atas MAX_SAFE_INTEGER tidak throw");
  assert.ok(fmt("50").length > 0, "string angka diformat");
});

test("r16: tidak ada href/src yang dibangun dari data (javascript: tidak bisa lolos)", () => {
  for (const f of ["sekolah.html", "kampus.html", "peta.html"]) {
    const s = byFile(f).script;
    assert.ok(!/innerHTML[^;]*href\s*=/.test(s), f + " innerHTML tanpa href dari data");
    assert.ok(!/innerHTML[^;]*src\s*=/.test(s), f + " innerHTML tanpa src dari data");
  }
  assert.ok(byFile("index.html").script.includes("$('kx-open').href = '.' + path;"), "kx-open diawali ./ sehingga relatif");
});

test("r16: csvEsc shipped menandai formula termasuk yang diawali spasi", () => {
  const s = byFile("sekolah.html").script;
  const m = s.match(/var csvEsc = function \(v\) \{[^}]*\};/);
  assert.ok(m, "csvEsc terekstrak dari skrip shipped");
  const csvEsc = vm.runInNewContext("(" + m[0].replace(/^var csvEsc = /, "").replace(/;$/, "") + ")");
  assert.equal(csvEsc("=1+1"), "'=1+1", "formula langsung ditandai");
  assert.equal(csvEsc("  =2+2"), "'  =2+2", "formula ber-spasi depan ditandai");
  assert.equal(csvEsc("\t@cmd"), "'\t@cmd", "tab lalu @ ditandai");
  assert.equal(csvEsc("-5"), "'-5", "minus depan ditandai");
  assert.equal(csvEsc("SMAN 1 Depok"), "SMAN 1 Depok", "teks normal utuh");
  assert.equal(csvEsc("a\"b\nc"), "\"a\"\"b\nc\"", "kutip dan baris baru dikutip CSV");
  assert.equal(csvEsc("\u65E5\u672C\u8A9E,\u30C6\u30B9\u30C8"), "\"\u65E5\u672C\u8A9E,\u30C6\u30B9\u30C8\"", "CJK berkoma dikutip");
  assert.equal(csvEsc(null), "", "null jadi string kosong");
});

test("r16: filter koordinat shipped menolak NaN, Infinity, string, dan luar rentang", () => {
  const sek = byFile("sekolah.html").script;
  const m1 = sek.match(/rows\.filter\(function \(s\) \{ return ([^;]+); \}\)/);
  assert.ok(m1, "predikat ekspor GeoJSON terekstrak");
  const rowsCode = "var rows = ["
    + "{ npsn: 'a', coordinates: { lat: NaN, lng: 106.8 } },"
    + "{ npsn: 'b', coordinates: { lat: -6.1, lng: Infinity } },"
    + "{ npsn: 'c', coordinates: { lat: '-6.1', lng: 106.8 } },"
    + "{ npsn: 'd' },"
    + "{ npsn: 'e', coordinates: { lat: -6.1, lng: 106.8 } }"
    + "];";
  const kept1 = vm.runInNewContext("(function () { " + rowsCode
    + " return rows.filter(function (s) { return " + m1[1] + "; }).map(function (s) { return s.npsn; }); })()");
  assert.equal(JSON.stringify(kept1), '["e"]', "ekspor hanya koordinat finite");

  const peta = byFile("peta.html").script;
  const m2 = peta.match(/\(res\.data \|\| \[\]\)\.filter\(function \(s\) \{ return ([^;]+); \}\)/);
  assert.ok(m2, "predikat marker peta terekstrak");
  const kept2 = vm.runInNewContext("(function () { " + rowsCode
    + " rows.push({ npsn: 'f', coordinates: { lat: -6.1, lng: 999 } }, { npsn: 'g', coordinates: { lat: 95, lng: 106 } });"
    + " return rows.filter(function (s) { return " + m2[1] + "; }).map(function (s) { return s.npsn; }); })()");
  assert.equal(JSON.stringify(kept2), '["e"]', "marker menolak luar rentang lat/lng");
});

test("r16: lebar bar analitik/kualitas dijepit 0..100 untuk data hostile", () => {
  const cases = [
    [byFile("analitik.html").script, "analitik"],
    [byFile("kualitas.html").script, "kualitas"],
  ];
  for (const [code, label] of cases) {
    const m = code.match(/width:' \+ (.+?) \+ '%/);
    assert.ok(m, label + " ekspresi lebar terekstrak");
    const expr = m[1];
    const run = (lit) => vm.runInNewContext(
      label === "analitik"
        ? "(function () { var v = " + lit + "; return (" + expr + "); })()"
        : "(function () { var kv = ['k', " + lit + "]; return (" + expr + "); })()"
    );
    assert.equal(run("'abc'"), 0, label + " string non-angka jadi 0");
    assert.equal(run("-50"), 0, label + " negatif dijepit 0");
    assert.equal(run("250"), 100, label + " raksasa dijepit 100");
    assert.equal(run("1e30"), 100, label + " 1e30 dijepit 100");
    assert.equal(run("'50'"), 50, label + " string angka tetap jalan");
    assert.equal(run("33.3"), 33.3, label + " desimal utuh");
    assert.equal(run("null"), 0, label + " null jadi 0");
  }
  assert.ok(!byFile("analitik.html").script.includes("Math.min(100, v)"), "bentuk lama analitik hilang");
  assert.ok(!byFile("kualitas.html").script.includes("Math.min(100, kv[1])"), "bentuk lama kualitas hilang");
});

test("r16: wilayah tahan spam-klik, input dibatasi, tabel ber-caption", () => {
  const w = byFile("wilayah.html").script;
  assert.ok(w.includes("var wSeq = 0, vSeq = 0, pSeq = 0;"), "penghitung tiap panel ada");
  assert.ok(w.includes("if (mySeq !== wSeq) return;"), "cari wilayah basi dibuang");
  assert.ok(w.includes("if (mySeq !== vSeq) return;"), "muat desa basi dibuang");
  assert.ok(w.includes("if (mySeq !== pSeq) return;"), "kode pos basi dibuang");
  for (const [file, id, max] of [["sekolah.html", "f-q", "200"], ["wilayah.html", "w-q", "200"],
    ["wilayah.html", "v-kec", "24"], ["wilayah.html", "p-q", "200"], ["kampus.html", "u-q", "200"],
    ["sumber.html", "x-param", "200"]]) {
    const body = byFile(file).body;
    const tag = body.match(new RegExp("<input[^>]*id=\"" + id + "\"[^>]*>"));
    assert.ok(tag && tag[0].includes('maxlength="' + max + '"'), file + " #" + id + " maxlength " + max);
  }
  assert.ok(byFile("sekolah.html").body.includes("<table class=\"tbl\"><caption>Hasil pencarian sekolah</caption>"), "caption sekolah");
  assert.ok(byFile("kampus.html").body.includes("<table class=\"tbl\"><caption>Hasil pencarian kampus</caption>"), "caption kampus");
  assert.ok(siteCss().includes(".tbl caption { text-align: left;"), "caption ditata CSS");
});

test("r16: shell meng-escape judul, deskripsi, dan base URL aneh", () => {
  const evilBase = "https://x.test/s?a=1&b=2";
  const html = shell({ page: "sekolah.html", title: "T\" <script>alert(1)</script>", desc: "D&\"<>", body: "B", pagesBaseUrl: evilBase });
  assert.ok(html.includes("<title>T&quot; &lt;script&gt;alert(1)&lt;/script&gt;</title>"), "title lolos sebagai teks");
  assert.ok(html.includes('<meta name="description" content="D&amp;&quot;&lt;&gt;" />'), "meta deskripsi utuh satu atribut");
  assert.ok(html.includes('<link rel="canonical" href="https://x.test/s?a=1&amp;b=2/sekolah.html" />'), "kanonis & jadi &amp;");
  assert.ok(!/<script>alert\(1\)<\/script>/.test(html), "tanpa script mentah dari data");
  const normal = shell({ page: "sekolah.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  assert.ok(normal.includes('<link rel="canonical" href="' + BASE.pagesBaseUrl + '/sekolah.html" />'), "identitas untuk input normal");
  assert.equal(escAttr("a&b\"c<d>e'f"), "a&amp;b&quot;c&lt;d&gt;e&#39;f", "escAttr menutup semua reseptor atribut");
});

test("r16: buildSitePages menolak repoSlug dan pagesBaseUrl hostile", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r16-"));
  try {
    for (const repoSlug of ["evil\"/x", "a/b\n", "tanpa-slash", "../x", "a/b c"]) {
      await assert.rejects(buildSitePages({ distDir: tmp, repoSlug, pagesBaseUrl: BASE.pagesBaseUrl }), /repoSlug tidak valid/, repoSlug);
    }
    for (const pagesBaseUrl of ["javascript:alert(1)", "https://x.test/\"onmouseover=\"x", "https://x.test/a\nb", "https://x test/", "ftp://x.test/"]) {
      await assert.rejects(buildSitePages({ distDir: tmp, repoSlug: BASE.repoSlug, pagesBaseUrl }), /pagesBaseUrl tidak valid/, pagesBaseUrl);
    }
    await assert.rejects(buildSitePages({ distDir: tmp, repoSlug: BASE.repoSlug, pagesBaseUrl: "https://x.test/a<b" }), /tidak valid/, "kurung sudut ditolak");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r16: sitemap dan 404 sah untuk base URL ber-query (& di-escape)", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r16-"));
  try {
    const pagesBaseUrl = "https://x.test/s?a=1&b=2";
    await buildSitePages({ distDir: tmp, repoSlug: BASE.repoSlug, pagesBaseUrl });
    const sitemap = await readFile(path.join(tmp, "sitemap.xml"), "utf8");
    assert.ok(sitemap.includes("https://x.test/s?a=1&amp;b=2/sekolah.html"), "loc memakai &amp;");
    assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;)/.test(sitemap), "tanpa & mentah di XML");
    const nf = await readFile(path.join(tmp, "404.html"), "utf8");
    assert.ok(nf.includes('href="https://x.test/s?a=1&amp;b=2/assets/site.css"'), "aset absolut 404 di-escape");
    assert.ok(!nf.includes('href="./'), "404 tanpa relatif ./");
    const idx = await readFile(path.join(tmp, "index.html"), "utf8");
    const ld = idx.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ld, "JSON-LD hadir");
    assert.doesNotThrow(() => JSON.parse(ld[1]), "JSON-LD terurai setelah render");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r16: JSON-LD kebal </script> di dalam string data", async () => {
  const src = await readFile(path.join(HERE, "..", "src", "builders", "site-pages.js"), "utf8");
  assert.ok(src.includes('.replace(/</g, "\\\\u003c")'), "pembangun JSON-LD menetralkan <");
  const shipped = JSON.stringify({ x: "</script><script>alert(1)</script>" }).replace(/</g, "\\u003c");
  assert.ok(!shipped.includes("</script"), "teknik shipped menutup breakout");
  assert.equal(JSON.parse(shipped).x, "</script><script>alert(1)</script>", "pulang pergi JSON utuh");
});

test("r16: pesan error font tanpa path absolut mesin build", async () => {
  const src = await readFile(path.join(HERE, "..", "src", "builders", "site-builder.js"), "utf8");
  assert.ok(src.includes("Font aksara hilang (assets/fonts/iki-aksara.woff2)"), "pesan memakai path relatif");
  assert.ok(!src.includes("(${FONT_SRC})"), "tanpa interpolasi path absolut");
  assert.ok(src.includes('.split(FONT_SRC).join("assets/fonts/iki-aksara.woff2")'), "sumber disamarkan");
  assert.ok(src.includes('.split(distDir).join("<dist>")'), "tujuan disamarkan");
});

test("r16: unduh memberi kabar saat widget diblokir, CSS cetak utuh", () => {
  const s = byFile("unduh.html").script;
  assert.ok(s.includes("customElements.get('iki-api-region-picker')"), "deteksi pemblokir region picker");
  assert.ok(s.includes("customElements.get('iki-api-school-picker')"), "deteksi pemblokir school picker");
  assert.ok(s.includes("pemblokir konten memblokir ./widgets/"), "pesan menyebut penyebab dan solusi");
  const css = siteCss();
  assert.ok(css.includes(".tbl-wrap { overflow: visible;"), "tabel tercetak penuh, bukan terpotong gulir");
  assert.ok(css.includes("#map { break-inside: avoid; }"), "peta tidak terbelah halaman");
});

test("r16: semua skrip inline lolos node --check dan vm.Script", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r16-vm-"));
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
    const swm = reg.match(/<script>if \("serviceWorker"[\s\S]*?<\/script>/);
    assert.ok(swm, "cuplikan registrasi SW ada");
    jobs.push({ file: path.join(tmp, "swreg.cjs"), code: swm[0].replace(/^<script>|<\/script>$/g, ""), isModule: false });
    assert.ok(jobs.length >= 11, "mencakup semua skrip, dapat " + jobs.length);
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
