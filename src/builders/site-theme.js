// Tema situs IkiApi: gaya GitHub Primer (terang, ringkas) + aksen merah-putih.
// Dipakai semua halaman; CSS/JS ditulis sekali ke dist/assets/.

export const SITE_NAV = [
  ["index.html", "Beranda", "index"],
  ["sekolah.html", "Sekolah", "sekolah"],
  ["wilayah.html", "Wilayah", "wilayah"],
  ["kampus.html", "Kampus", "kampus"],
  ["peta.html", "Peta", "peta"],
  ["analitik.html", "Analitik", "analitik"],
  ["kualitas.html", "Kualitas", "kualitas"],
  ["unduh.html", "Unduh", "unduh"],
  ["sumber.html", "Sumber", "sumber"],
];

export function siteCss() {
  return [
    ":root {",
    "  --bg: #ffffff; --canvas: #f6f8fa; --border: #d0d7de; --border-muted: #e5e9ef;",
    "  --fg: #1f2328; --muted: #59636e; --faint: #818c98;",
    "  --accent: #0969da; --accent-hover: #0550ae;",
    "  --brand: #b91c1c; --brand-dark: #991b1b;",
    "  --success: #1a7f37; --success-bg: #dafbe1;",
    "  --warn: #9a6700; --warn-bg: #fff8c5;",
    "  --sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif;",
    "  --mono: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;",
    "  --jav: 'Javanese Text','Noto Sans Javanese','Noto Serif Javanese',sans-serif;",
    "}",
    "* { box-sizing: border-box; }",
    "html { scroll-behavior: smooth; }",
    "body { margin: 0; font-family: var(--sans); background: var(--bg); color: var(--fg);",
    "  font-size: 15px; line-height: 1.6; min-height: 100vh; overflow-x: clip; }",
    "a { color: var(--accent); text-decoration: none; }",
    "a:hover { text-decoration: underline; }",
    ".container { max-width: 1012px; margin: 0 auto; padding: 0 16px; }",
    "@media (min-width: 768px) { .container { padding: 0 24px; } }",
    "main.container { padding-top: 28px; padding-bottom: 56px; }",
    "",
    "/* Header ala GitHub */",
    ".site-header { position: sticky; top: 0; z-index: 100; background: var(--bg); border-bottom: 1px solid var(--border); }",
    ".flag-line { height: 4px; background: linear-gradient(to right, var(--brand) 0 50%, var(--brand-dark) 50% 100%); }",
    ".header-in { display: flex; align-items: center; gap: 14px; padding: 10px 0; flex-wrap: wrap; }",
    ".brand { display: flex; align-items: center; gap: 10px; color: var(--fg); font-weight: 700; font-size: 1.02rem; white-space: nowrap; }",
    ".brand:hover { text-decoration: none; }",
    ".brand small { display: block; font-size: 0.72rem; font-weight: 400; color: var(--muted); line-height: 1.2; }",
    ".aksara { display: inline-flex; align-items: center; justify-content: center; min-width: 36px; height: 36px;",
    "  padding: 0 7px; border-radius: 8px; background: var(--brand); color: #fff;",
    "  font-family: var(--jav); font-size: 1rem; font-weight: 700; border-bottom: 3px solid var(--brand-dark); }",
    ".site-nav { display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; flex: 1 1 auto; }",
    ".site-nav::-webkit-scrollbar { display: none; }",
    ".site-nav a { color: var(--fg); font-size: 0.9rem; font-weight: 500; padding: 6px 10px;",
    "  border-radius: 6px; white-space: nowrap; }",
    ".site-nav a:hover { background: var(--canvas); text-decoration: none; }",
    ".site-nav a[aria-current='page'] { background: var(--canvas); box-shadow: inset 0 -2px 0 var(--brand); font-weight: 700; }",
    ".header-meta { display: flex; align-items: center; gap: 8px; margin-left: auto; }",
    ".gh-link { display: inline-flex; align-items: center; gap: 6px; font-size: 0.85rem; font-weight: 600;",
    "  color: var(--fg); border: 1px solid var(--border); border-radius: 6px; padding: 4px 12px; background: var(--canvas); }",
    ".gh-link:hover { background: #eff1f3; text-decoration: none; }",
    "",
    "/* Hero landing */",
    ".hero { padding: 40px 0 8px; }",
    ".eyebrow { display: inline-block; font-size: 0.8rem; font-weight: 600; color: var(--brand-dark);",
    "  background: #fef2f2; border: 1px solid #fecaca; border-radius: 2em; padding: 3px 12px; margin: 0 0 12px; }",
    ".hero h1 { font-size: 2rem; line-height: 1.2; letter-spacing: -0.02em; margin: 0 0 12px; max-width: 22ch; }",
    ".hero .lead { font-size: 1.08rem; color: var(--muted); max-width: 62ch; margin: 0 0 20px; }",
    ".hero-cta { display: flex; gap: 10px; flex-wrap: wrap; }",
    "@media (min-width: 768px) { .hero h1 { font-size: 2.6rem; } }",
    "",
    "/* Kepala halaman dalam */",
    ".pagehead { border-bottom: 1px solid var(--border-muted); padding: 8px 0 16px; margin-bottom: 20px; }",
    ".pagehead h1 { font-size: 1.5rem; letter-spacing: -0.01em; margin: 0 0 6px; }",
    ".pagehead p { color: var(--muted); margin: 0; max-width: 70ch; }",
    "",
    "/* Tombol, form */",
    ".btn { display: inline-block; cursor: pointer; font-family: inherit; font-size: 0.9rem; font-weight: 600;",
    "  padding: 6px 16px; border-radius: 6px; border: 1px solid var(--border);",
    "  background: var(--canvas); color: var(--fg); line-height: 1.5; }",
    ".btn:hover { background: #eff1f3; text-decoration: none; }",
    ".btn-primary { background: var(--brand); border-color: var(--brand-dark); color: #fff; }",
    ".btn-primary:hover { background: var(--brand-dark); }",
    ".btn-lg { padding: 9px 22px; font-size: 1rem; }",
    "input, select { font-family: inherit; font-size: 0.9rem; color: var(--fg); background: var(--bg);",
    "  border: 1px solid var(--border); border-radius: 6px; padding: 6px 10px; max-width: 100%; }",
    "input:focus, select:focus, .btn:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }",
    ".field { display: grid; gap: 5px; margin-bottom: 12px; }",
    ".field label { font-size: 0.85rem; font-weight: 600; }",
    ".field .hint { font-size: 0.78rem; color: var(--muted); }",
    ".form-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: end; }",
    ".form-row > * { flex: 1 1 150px; min-width: 0; }",
    ".form-row > .btn, .form-row > button { flex: 0 0 auto; }",
    "",
    "/* Kartu & grid */",
    ".card { border: 1px solid var(--border); border-radius: 8px; padding: 18px; background: var(--bg); margin-bottom: 16px; }",
    ".card > h2 { font-size: 1.05rem; margin: 0 0 10px; }",
    ".card > h2 .oct { color: var(--brand); margin-right: 6px; }",
    ".card p.sub { color: var(--muted); font-size: 0.9rem; margin: 0 0 12px; }",
    ".grid-2 { display: grid; grid-template-columns: 1fr; gap: 16px; }",
    "@media (min-width: 768px) { .grid-2 { grid-template-columns: 1fr 1fr; } }",
    ".stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin: 24px 0; }",
    "@media (min-width: 768px) { .stats { grid-template-columns: repeat(5, 1fr); } }",
    ".stat { border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; border-top: 3px solid var(--brand); }",
    ".stat:nth-child(2) { border-top-color: var(--accent); }",
    ".stat:nth-child(3) { border-top-color: var(--success); }",
    ".stat:nth-child(4) { border-top-color: var(--warn); }",
    ".stat:nth-child(5) { border-top-color: var(--faint); }",
    ".stat .k { font-size: 0.72rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }",
    ".stat .v { font-size: 1.3rem; font-weight: 700; margin-top: 2px; }",
    ".mod-grid { display: grid; grid-template-columns: 1fr; gap: 12px; margin: 16px 0 8px; }",
    "@media (min-width: 768px) { .mod-grid { grid-template-columns: 1fr 1fr; } }",
    ".mod-card { display: block; border: 1px solid var(--border); border-radius: 8px; padding: 16px; color: var(--fg); }",
    ".mod-card:hover { border-color: var(--brand); text-decoration: none; box-shadow: 0 3px 12px rgba(185,28,28,0.08); }",
    ".mod-card h3 { font-size: 1rem; margin: 0 0 4px; }",
    ".mod-card p { font-size: 0.87rem; color: var(--muted); margin: 0 0 8px; }",
    ".mod-card .go { font-size: 0.85rem; font-weight: 600; color: var(--brand-dark); }",
    "",
    "/* Label, tabel, kode */",
    ".lbl { display: inline-block; font-size: 0.72rem; font-weight: 600; padding: 2px 10px;",
    "  border-radius: 2em; border: 1px solid var(--border); background: var(--canvas); color: var(--muted);",
    "  vertical-align: middle; white-space: nowrap; }",
    ".lbl-ok { background: var(--success-bg); border-color: #9eebcf; color: #116329; }",
    ".lbl-warn { background: var(--warn-bg); border-color: #e8d189; color: #7a5c00; }",
    ".lbl-brand { background: #fef2f2; border-color: #fecaca; color: var(--brand-dark); }",
    "pre { font-family: var(--mono); font-size: 0.78rem; line-height: 1.5; background: var(--canvas);",
    "  border: 1px solid var(--border-muted); border-radius: 6px; padding: 12px;",
    "  overflow: auto; max-height: 440px; margin: 10px 0 0; white-space: pre-wrap; word-break: break-word; }",
    "code { font-family: var(--mono); font-size: 0.85em; }",
    "p code, li code, td code { background: var(--canvas); border-radius: 4px; padding: 1px 5px; }",
    ".tbl-wrap { overflow-x: auto; border: 1px solid var(--border-muted); border-radius: 6px; margin-top: 10px; }",
    "table.tbl { width: 100%; border-collapse: collapse; font-size: 0.85rem; }",
    ".tbl th, .tbl td { text-align: left; padding: 8px 12px; border-bottom: 1px solid var(--border-muted); vertical-align: top; }",
    ".tbl th { background: var(--canvas); font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--muted); }",
    ".tbl tr:last-child td { border-bottom: 0; }",
    ".meta-line { font-size: 0.83rem; color: var(--muted); margin: 10px 0 0; }",
    ".bar-row { display: grid; grid-template-columns: 150px 1fr 64px; gap: 8px; align-items: center;",
    "  font-size: 0.82rem; margin-bottom: 6px; }",
    ".bar-track { height: 10px; background: var(--canvas); border: 1px solid var(--border-muted); border-radius: 2em; overflow: hidden; }",
    ".bar-fill { height: 100%; background: var(--brand); border-radius: 2em; }",
    ".bar-fill.blue { background: var(--accent); } .bar-fill.green { background: var(--success); }",
    "@media (max-width: 560px) { .bar-row { grid-template-columns: 110px 1fr 52px; } }",
    "",
    "/* Unduhan & sumber */",
    ".dl-grid { display: grid; grid-template-columns: 1fr; gap: 10px; margin-top: 12px; }",
    "@media (min-width: 768px) { .dl-grid { grid-template-columns: 1fr 1fr; } }",
    ".dl-btn { display: flex; justify-content: space-between; align-items: center; gap: 10px;",
    "  border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; color: var(--fg); }",
    ".dl-btn:hover { border-color: var(--accent); text-decoration: none; }",
    ".dl-btn strong { font-size: 0.9rem; display: block; }",
    ".dl-btn span { font-size: 0.78rem; color: var(--muted); }",
    ".src-grid { display: grid; grid-template-columns: 1fr; gap: 12px; margin-top: 12px; }",
    "@media (min-width: 768px) { .src-grid { grid-template-columns: 1fr 1fr; } }",
    ".src-card { background: var(--canvas); border: 1px solid var(--border-muted); border-radius: 8px;",
    "  padding: 14px; display: grid; gap: 7px; align-content: start; }",
    ".src-card.primary { border-top: 3px solid var(--brand); }",
    ".src-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }",
    ".src-name { font-weight: 700; font-size: 0.9rem; overflow-wrap: anywhere; }",
    ".src-flags { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }",
    ".src-desc { font-size: 0.83rem; color: var(--muted); margin: 0; }",
    ".src-links { display: flex; gap: 12px; flex-wrap: wrap; font-size: 0.83rem; font-weight: 600; }",
    ".ext-list { margin: 10px 0 0; padding: 0; list-style: none; display: grid; gap: 8px; }",
    ".ext-list li { font-size: 0.83rem; background: var(--canvas); border: 1px solid var(--border-muted);",
    "  border-radius: 6px; padding: 8px 12px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }",
    ".ext-list code { color: var(--brand-dark); overflow-wrap: anywhere; }",
    ".ext-list .lnk { margin-left: auto; font-weight: 700; white-space: nowrap; }",
    "",
    "/* Peta */",
    "#map { height: 440px; width: 100%; border-radius: 8px; border: 1px solid var(--border);",
    "  background: #e9eef2; isolation: isolate; z-index: 0; }",
    "@media (max-width: 640px) { #map { height: 330px; } .form-row > .btn { flex: 1 1 100%; } }",
    ".leaflet-container { font-family: var(--sans); }",
    "",
    "/* Footer ala GitHub */",
    ".site-footer { border-top: 1px solid var(--border-muted); margin-top: 24px; padding: 24px 0 40px;",
    "  color: var(--muted); font-size: 0.82rem; }",
    ".footer-in { display: flex; gap: 8px 24px; flex-wrap: wrap; align-items: center; }",
    ".footer-in .sep { flex: 1 1 100%; }",
    "@media (min-width: 768px) { .footer-in .sep { display: none; } .footer-in .right { margin-left: auto; } }",
    ".footer-in code { font-size: 0.78rem; }",
    "",
    "/* Util */",
    ".mt-0 { margin-top: 0; } .mb-0 { margin-bottom: 0; }",
    ".callout { border: 1px solid var(--border); border-left: 4px solid var(--accent); border-radius: 6px;",
    "  padding: 10px 14px; font-size: 0.88rem; background: var(--canvas); margin: 12px 0; }",
    ".callout.brand { border-left-color: var(--brand); }",
    ".tabs { display: flex; gap: 4px; flex-wrap: wrap; margin-bottom: 10px; }",
    ".tabs .btn[aria-pressed='true'] { background: var(--fg); border-color: var(--fg); color: #fff; }",
    "section[id] { scroll-margin-top: 76px; }",
  ].join("\n");
}

export function siteJs() {
  return [
    "(function () {",
    "  'use strict';",
    "  function $(id) { return document.getElementById(id); }",
    "  function esc(v) {",
    "    return String(v ?? '').replace(/[&<>\"']/g, function (c) {",
    "      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c];",
    "    });",
    "  }",
    "  function fmt(n) {",
    "    if (n === null || n === undefined || n === '') return '-';",
    "    return Number(n).toLocaleString('id-ID');",
    "  }",
    "  async function getJSON(url) {",
    "    const res = await fetch(url, { headers: { Accept: 'application/json' } });",
    "    if (!res.ok) throw new Error('HTTP ' + res.status + ' untuk ' + url);",
    "    return res.json();",
    "  }",
    "  let catalogPromise = null;",
    "  function catalog() {",
    "    if (!catalogPromise) catalogPromise = getJSON('./v1/catalog.json');",
    "    return catalogPromise;",
    "  }",
    "  // Tandai nav aktif dari <body data-page>.",
    "  function markNav() {",
    "    const page = document.body.getAttribute('data-page');",
    "    if (!page) return;",
    "    const links = document.querySelectorAll('.site-nav a');",
    "    for (const a of links) {",
    "      if (a.getAttribute('data-nav') === page) a.setAttribute('aria-current', 'page');",
    "    }",
    "  }",
    "  window.Iki = { $, esc: esc, fmt: fmt, getJSON: getJSON, catalog: catalog };",
    "  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', markNav);",
    "  else markNav();",
    "})();",
  ].join("\n");
}

export function shell({ page, title, desc, body, head = "", script = "", pagesBaseUrl }) {
  const nav = SITE_NAV.map(([href, label, key]) =>
    '<a href="./' + href + '" data-nav="' + key + '">' + label + "</a>"
  ).join("");
  return "<!DOCTYPE html>\n" +
    '<html lang="id">\n<head>\n' +
    '  <meta charset="utf-8" />\n' +
    '  <meta name="viewport" content="width=device-width, initial-scale=1" />\n' +
    '  <meta name="theme-color" content="#B91C1C" />\n' +
    '  <meta name="description" content="' + desc + '" />\n' +
    '  <link rel="canonical" href="' + pagesBaseUrl + "/" + page + '" />\n' +
    '  <meta property="og:type" content="website" />\n' +
    '  <meta property="og:site_name" content="IkiApi" />\n' +
    '  <meta property="og:title" content="' + title + '" />\n' +
    '  <meta property="og:description" content="' + desc + '" />\n' +
    '  <meta property="og:url" content="' + pagesBaseUrl + "/" + page + '" />\n' +
    '  <meta property="og:image" content="' + pagesBaseUrl + '/icon-512.svg" />\n' +
    '  <meta name="twitter:card" content="summary" />\n' +
    '  <link rel="icon" type="image/svg+xml" href="./favicon.svg" />\n' +
    '  <link rel="apple-touch-icon" href="./apple-touch-icon.svg" />\n' +
    '  <link rel="manifest" href="./manifest.webmanifest" />\n' +
    '  <link rel="stylesheet" href="./assets/site.css" />\n' +
    "  <title>" + title + "</title>\n" +
    head +
    "</head>\n" +
    '<body data-page="' + page.replace(/\.html$/, "") + '">\n' +
    '<noscript><div class="container"><p class="callout brand">Halaman ini butuh JavaScript untuk demo interaktif. Data mentah: <a href="./v1/catalog.json">v1/catalog.json</a>.</p></div></noscript>\n' +
    '<header class="site-header"><div class="flag-line" aria-hidden="true"></div><div class="container header-in">\n' +
    '  <a class="brand" href="./index.html"><span class="aksara" title="dibaca iki: ini (Bhs. Jawa)">ꦲꦶꦏꦶ</span><span>IkiApi<small>Pangkalan Data Indonesia</small></span></a>\n' +
    '  <nav class="site-nav" aria-label="Navigasi utama">' + nav + "</nav>\n" +
    '  <div class="header-meta"><span class="lbl">v1</span><a class="gh-link" href="https://github.com/__REPO_SLUG__" target="_blank" rel="noopener">GitHub</a></div>\n' +
    "</div></header>\n" +
    '<main class="container">\n' + body + "\n</main>\n" +
    '<footer class="site-footer"><div class="container footer-in">\n' +
    '  <span>ꦲꦶꦏꦶ IkiApi · <a href="https://www.rizuku.my.id/" target="_blank" rel="noopener">RizukiDesz</a> · <a href="https://github.com/__REPO_SLUG__/blob/main/LICENSE.md" target="_blank" rel="noopener">MIT</a></span>\n' +
    '  <span>Sumber: Kemendikdasmen 2026 · Seed desa MIT Edward Samuel Pasaribu</span>\n' +
    '  <span class="sep"></span>\n' +
    '  <span class="right">Base URL: <code>__PAGES_BASE_URL__</code></span>\n' +
    "</div></footer>\n" +
    '<script src="./assets/site.js"></script>\n' +
    script +
    '<script>if ("serviceWorker" in navigator) { window.addEventListener("load", function () { navigator.serviceWorker.register("./sw.js").catch(function () {}); }); }</script>\n' +
    "</body>\n</html>\n";
}
