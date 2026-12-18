import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { allPages, extraPages } from "../src/builders/site-pages.js";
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

async function buildAll() {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r17-"));
  await buildSitePages({ distDir: tmp, ...BASE });
  const htmls = {};
  for (const p of [...allPages(), ...extraPages()]) {
    htmls[p.file] = await readFile(path.join(tmp, p.file), "utf8");
  }
  return { tmp, htmls };
}

test("r17: skrip offline terbungkus script, tidak tampil sebagai teks", async () => {
  const { tmp, htmls } = await buildAll();
  try {
    const off = htmls["offline.html"];
    assert.ok(!off.includes(">window.addEventListener"), "JS offline bukan teks body");
    assert.ok(off.includes("<script>\nwindow.addEventListener('online'"), "logika retry dieksekusi");
    assert.ok(off.includes('id="btn-retry"'), "tombol retry ada");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r17: semua skrip inline lolos node --check dan vm.Script", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-site-r17-vm-"));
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
    assert.ok(jobs.some((j) => j.file.includes("offline.html-")), "skrip offline ikut diperiksa");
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

test("r17: satu h1 dan satu main per halaman, urutan heading wajar", async () => {
  const { tmp, htmls } = await buildAll();
  try {
    for (const [file, html] of Object.entries(htmls)) {
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, file + " tepat satu h1");
      assert.equal((html.match(/<main[\s>]/g) || []).length, 1, file + " tepat satu main");
      assert.ok(html.includes("<header") && html.includes("<footer"), file + " header+footer");
    }
    for (const p of [...allPages(), ...extraPages()]) {
      const heads = [...p.body.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
      assert.ok(heads.length > 0 && heads[0] === 1, p.file + " diawali h1");
      const firstH3 = heads.indexOf(3);
      if (firstH3 !== -1) assert.ok(heads.slice(0, firstH3).includes(2), p.file + " h3 tidak melompati h2");
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r17: status pencarian diumumkan ke pembaca layar", () => {
  for (const [file, id] of [["sekolah.html", "search-meta"], ["kampus.html", "u-meta"], ["peta.html", "map-info"]]) {
    const tag = byFile(file).body.match(new RegExp('<p[^>]*id="' + id + '"[^>]*>'));
    assert.ok(tag && tag[0].includes('role="status"'), file + " #" + id + " live region");
  }
});

test("r17: OG image berdimensi 512 dan ber-alt di semua halaman", () => {
  for (const p of allPages()) {
    const html = shell({ page: p.file, title: p.title, desc: p.desc, body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
    assert.ok(html.includes('property="og:image:width" content="512"'), p.file + " lebar OG");
    assert.ok(html.includes('property="og:image:height" content="512"'), p.file + " tinggi OG");
    assert.ok(html.includes('property="og:image:alt"'), p.file + " alt OG");
    assert.ok(html.includes('name="twitter:card" content="summary"'), p.file + " twitter card");
  }
});

test("r17: JSON-LD terurai dan properti wajib absolut", async () => {
  const { tmp, htmls } = await buildAll();
  try {
    const ld = htmls["index.html"].match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ld, "JSON-LD hadir");
    const j = JSON.parse(ld[1]);
    assert.equal(j["@type"], "Dataset");
    assert.ok(j.name && j.description && j.url, "name/description/url ada");
    assert.ok(j.url.startsWith("https://"), "url absolut");
    assert.ok(String(j.license).startsWith("https://github.com/" + BASE.repoSlug + "/"), "lisensi menunjuk repo build");
    assert.ok(Array.isArray(j.distribution) && j.distribution.length >= 3, "distribusi tercatat");
    for (const d of j.distribution) {
      assert.ok(String(d.contentUrl).startsWith("https://github.com/" + BASE.repoSlug + "/releases/download/"), d.name + " contentUrl absolut");
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r17: SW memberi tahu versi baru tanpa merusak pin registrasi", async () => {
  const reg = shell({ page: "x.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  const m = reg.match(/<script>if \("serviceWorker"[\s\S]*?<\/script>/);
  assert.ok(m, "awalan cuplikan pin r15/r16 utuh");
  assert.ok(m[0].includes('register("./sw.js")'), "literal register untuk rewrite 404 utuh");
  assert.ok(m[0].includes("controllerchange"), "update terdeteksi");
  assert.ok(m[0].includes("Versi baru IkiApi tersedia"), "pengguna diberi tahu");
  assert.ok(m[0].includes("location.reload()"), "tawaran muat ulang ada");
  assert.ok(m[0].includes("navigator.serviceWorker.controller"), "instalasi pertama tidak dikira update");
  assert.ok(m[0].includes('setAttribute("role", "status")'), "banner diumumkan ke AT");
  assert.ok(!m[0].slice(8, -9).includes("</script"), "tanpa breakout tag");
  const { tmp, htmls } = await buildAll();
  try {
    assert.ok(!htmls["404.html"].includes('href="./') && !htmls["404.html"].includes('src="./'), "404 tetap tanpa relatif");
    assert.ok(htmls["404.html"].includes('register("' + BASE.pagesBaseUrl + '/sw.js")'), "register 404 absolut");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("r17: preconnect CDN peta hanya di halaman peta", () => {
  const peta = shell({ page: "peta.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  assert.ok(peta.includes("https://unpkg.com") && peta.includes("https://tile.openstreetmap.org"), "peta tetap preconnect");
  const idx = shell({ page: "index.html", title: "T", desc: "D", body: "B", pagesBaseUrl: BASE.pagesBaseUrl });
  assert.ok(!idx.includes("unpkg.com") && !idx.includes("tile.openstreetmap.org"), "beranda tanpa preconnect peta");
  assert.ok(idx.includes("https://api.github.com"), "widget bintang tetap preconnect");
});

test("r17: catalog() gagal sekali boleh coba lagi", async () => {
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
    calls: 0,
    fetch() {
      sandbox.calls += 1;
      if (sandbox.calls === 1) return Promise.reject(new Error("offline sesaat"));
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ generated_at: "2026-01-01" }) });
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(siteJs(), sandbox, { filename: "site.js" });
  const Iki = sandbox.window.Iki;
  await assert.rejects(Iki.catalog(), /offline sesaat/);
  const c = await Iki.catalog();
  assert.equal(c.generated_at, "2026-01-01", "panggilan kedua fetch ulang dan sukses");
  assert.equal(sandbox.calls, 2, "tepat dua fetch");
});

test("r17: analitik dan kualitas tidak menggantung saat render throw", () => {
  const a = byFile("analitik.html").script;
  assert.ok(a.includes("}).catch(function (err) {"), "catch luar analitik ada");
  assert.ok(a.includes("Gagal merender analitik: "), "pesan menyebut panel analitik");
  const q = byFile("kualitas.html").script;
  assert.ok(q.includes("}).catch(function (err) {"), "catch luar kualitas ada");
  assert.ok(q.includes("Gagal merender laporan kualitas: "), "pesan menyebut panel kualitas");
  assert.ok(q.includes("bE.textContent = 'RENDER GAGAL'"), "lencana ikut tandai gagal render");
});

test("r17: dropdown ratusan opsi dibangun sekali via fragment", () => {
  for (const f of ["sekolah.html", "kampus.html", "peta.html"]) {
    const s = byFile(f).script;
    assert.ok(s.includes("document.createDocumentFragment()"), f + " memakai fragment");
    const direct = [...s.matchAll(/(\w+)\.appendChild\(opt\)/g)].filter((m) => !m[1].endsWith("Frag"));
    assert.equal(direct.length, 0, f + " tanpa append per-opsi ke DOM: " + JSON.stringify(direct.map((m) => m[0])));
  }
});

test("r17: setiap sink HTML dinetralkan esc()", () => {
  const RAW_OK = ["schoolRows(res.data)", "+ tiers;", "Belum ada hasil", "Tidak ada sekolah", "Belum ada kampus", "Belum ada metrik", "innerHTML = '';"];
  const depth = (s) => (s.match(/\(/g) || []).length - (s.match(/\)/g) || []).length;
  for (const p of [...allPages(), ...extraPages()]) {
    const lines = (p.script || "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!/innerHTML|bindPopup|bindTooltip/.test(lines[i])) continue;
      let stmt = lines[i];
      for (let j = i + 1; j < lines.length && depth(stmt) > 0 && j - i < 6; j++) stmt += "\n" + lines[j];
      if (stmt.includes("esc(")) continue;
      assert.ok(RAW_OK.some((s) => stmt.includes(s)), p.file + " sink tanpa esc: " + lines[i].slice(0, 120));
    }
  }
  const rows = byFile("sekolah.html").script;
  for (const cell of ["esc(s.npsn)", "esc(s.name)", "esc(addr + stat)", "esc(s.stage", "esc(st)", "esc(s.accreditation", "esc(gps)"]) {
    assert.ok(rows.includes(cell), "sel sekolah " + cell);
  }
  const ku = byFile("kampus.html").script;
  for (const cell of ["esc(u.code)", "esc(u.name)", "esc(addr)", "esc(u.type", "esc(u.accreditation"]) {
    assert.ok(ku.includes(cell), "sel kampus " + cell);
  }
});

test("r17: index tahan 1 fetch gagal dari rantai paralel", () => {
  const s = byFile("index.html").script;
  assert.equal((s.match(/\.catch\(function/g) || []).length >= 6, true, "setiap rantai ledger/katalog/konsol punya catch");
  for (const id of ["lg-sekolah", "lg-desa", "lg-kampus"]) {
    assert.ok(s.includes("$('" + id + "').textContent = 'Gagal: '"), id + " gagal mandiri tanpa matikan panel lain");
  }
});

test("r17: localStorage hanya diakses dalam try", () => {
  const lines = siteJs().split("\n");
  const hits = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.includes("localStorage") && !l.includes("//"));
  assert.equal(hits.length, 2, "tepat dua akses (get+set widget bintang)");
  for (const { l, i } of hits) {
    const win = lines.slice(Math.max(0, i - 4), i + 1).join("\n");
    assert.ok(win.includes("try {"), "akses localStorage baris " + i + " berada dalam try");
  }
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

test("r17: kontras pasangan warna teks lolos WCAG AA", () => {
  const pairs = [
    ["#e6edf3", "#0d1117", "teks isi di latar"],
    ["#9aa4b2", "#0d1117", "teks redup di latar"],
    ["#8b949e", "#0d1117", "teks samar di latar"],
    ["#ff7b72", "#0d1117", "aksen merah di latar"],
    ["#4493f8", "#0d1117", "tautan di latar"],
    ["#ffffff", "#da3633", "putih di tombol primer"],
    ["#7ee787", "#0d1117", "label ok di latar"],
    ["#e3b341", "#0d1117", "label peringatan di latar"],
    ["#9aa4b2", "#161b22", "teks redup di kartu"],
    ["#dbe4ee", "#0d1117", "konsol di latar"],
    ["#e6edf3", "#161b22", "banner update"],
  ];
  for (const [fg, bg, label] of pairs) {
    const r = ratio(fg, bg);
    assert.ok(r >= 4.5, label + " " + fg + "/" + bg + " = " + r.toFixed(2) + " < 4.5");
  }
});

test("r17: anggaran byte halaman dan aset bersama", async () => {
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

test("r17: tanpa em/en dash di keluaran slice", () => {
  for (const p of [...allPages(), ...extraPages()]) {
    const html = shell({ page: p.file, title: p.title, desc: p.desc, body: p.body, head: p.head || "", script: p.script || "", pagesBaseUrl: BASE.pagesBaseUrl });
    assert.ok(!html.includes("—") && !html.includes("–"), p.file + " bersih dari em/en dash");
  }
  assert.ok(!siteCss().includes("—") && !siteJs().includes("—"), "aset bersih");
});
