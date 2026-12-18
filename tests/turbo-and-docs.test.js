import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import { HttpClient } from "../src/core/http-client.js";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { readJsonSafe, writeJsonAtomic } from "../src/core/fs-utils.js";
import { parseShardSpec, sliceItemsByShard } from "../src/scrapers/schools-runner.js";
import { KemendikdasmenAdapter } from "../src/scrapers/kemendikdasmen-adapter.js";
import { WilayahScraperRunner } from "../src/scrapers/wilayah-runner.js";
import { allPages } from "../src/builders/site-pages.js";
import { buildWilayahStaticApi } from "../src/builders/wilayah-builder.js";
import { buildDocsSite } from "../src/builders/docs-builder.js";

test("halaman wilayah: lookup desa validasi 6 digit + contoh Beji 327606", () => {
  const page = allPages().find((p) => p.file === "wilayah.html");
  assert.ok(page, "halaman wilayah.html ada");
  // Kode kecamatan Kemendagri = 6 digit (PP.KK.DD); validasi 7 digit tidak
  // pernah cocok dengan shard dan membuat widget 100% gagal.
  assert.match(page.script, /d\{6\}/, "validasi regex 6 digit");
  assert.ok(!page.script.includes("\\d{7}"), "tanpa sisa validasi 7 digit");
  assert.ok(page.body.includes("327606"), "contoh Beji Depok valid");
});

test("openapi: path REST dinamis scoped ke Self-Host (bukan Pages statis)", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-openapi-"));
  try {
    await writeJsonAtomic(path.join(tmpDir, "v1", "catalog.json"), {
      name: "IkiApi Validated Open API",
      generated_at: "2026-12-03T12:00:00.000Z",
      modules: {},
    });
    await buildDocsSite({ distDir: tmpDir });
    const openapi = await readJsonSafe(path.join(tmpDir, "openapi.json"));
    // Path dinamis tanpa file statis: generator SDK wajib menembak Self-Host.
    for (const p of ["/v1/schools", "/v1/schools/nearby", "/v1/wilayah/districts", "/v1/postal", "/v1/quality", "/v1/changelog", "/v1/health"]) {
      const op = openapi.paths[p]?.get;
      assert.ok(op, `path ${p} terdokumentasi`);
      assert.ok(Array.isArray(op.servers) && op.servers.length === 1, `servers per-operasi ${p}`);
      assert.match(op.servers[0].url, /127\.0\.0\.1:8787/, `host self-host ${p}`);
    }
    // Path statis tetap warisi servers global (Pages + jsDelivr + self-host).
    assert.ok(!("servers" in (openapi.paths["/v1/catalog.json"]?.get || {})));
    assert.equal(openapi.paths["/v1/catalog.json"].get.responses["200"].description, "JSON catalog");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("buildDocsSite: 404/offline + ikon PNG + font aksara + SW fallback", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-docs-x-"));
  try {
    await writeJsonAtomic(path.join(tmpDir, "v1", "catalog.json"), {
      name: "IkiApi Validated Open API",
      generated_at: "2026-12-03T12:00:00.000Z",
      modules: {},
    });
    const res = await buildDocsSite({ distDir: tmpDir });

    // Extra pages: tema penuh, di luar sitemap.
    for (const f of ["404.html", "offline.html"]) {
      const html = await readFile(path.join(tmpDir, f), "utf8");
      assert.ok(html.includes("site-header"), `header ${f}`);
      assert.ok(html.includes("site-footer"), `footer ${f}`);
      assert.equal(html.match(/data-nav="/g)?.length, 9, `nav ${f}`);
      assert.ok(!html.includes("__REPO_SLUG__") && !html.includes("__PAGES_BASE_URL__"), `placeholder ${f}`);
      assert.ok(!html.includes("—") && !html.includes("–"), `dash ${f}`);
      assert.ok(res.files.includes(f), `files ${f}`);
      for (const m of html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)) {
        new vm.Script(m[1], { filename: f });
      }
    }
    const sitemap = await readFile(path.join(tmpDir, "sitemap.xml"), "utf8");
    assert.ok(!sitemap.includes("404.html") && !sitemap.includes("offline.html"), "extras di luar sitemap");
    const offline = await readFile(path.join(tmpDir, "offline.html"), "utf8");
    assert.ok(offline.includes("btn-retry") && offline.includes("addEventListener('online'"), "logika retry offline");

    // Font aksara selalu dibundel (brand anti-tofu di OS tanpa font Jawa).
    const fontBuf = await readFile(path.join(tmpDir, "assets", "fonts", "iki-aksara.woff2"));
    assert.equal(fontBuf.subarray(0, 4).toString(), "wOF2");
    assert.ok(res.files.includes("assets/fonts/iki-aksara.woff2"));
    const css = await readFile(path.join(tmpDir, "assets", "site.css"), "utf8");
    assert.ok(css.includes("@font-face") && css.includes("IkiAksara"));

    // SW: fallback navigasi luring + font + halaman offline di-cache.
    const sw = await readFile(path.join(tmpDir, "sw.js"), "utf8");
    assert.ok(sw.includes('mode === "navigate"'), "navigate fallback");
    assert.ok(sw.includes("./offline.html"), "offline precache");
    assert.ok(sw.includes("./assets/fonts/iki-aksara.woff2"), "font precache");

    // Ikon PNG bila resvg terinstal, else fallback SVG (nol-dep).
    let hasResvg = false;
    try {
      await import("@resvg/resvg-js");
      hasResvg = true;
    } catch {
      hasResvg = false;
    }
    const manifest = await readJsonSafe(path.join(tmpDir, "manifest.webmanifest"));
    const index = await readFile(path.join(tmpDir, "index.html"), "utf8");
    if (hasResvg) {
      for (const f of ["icon-192.png", "icon-512.png", "icon-maskable.png", "apple-touch-icon.png"]) {
        const buf = await readFile(path.join(tmpDir, f));
        assert.equal(buf.subarray(1, 4).toString(), "PNG", `magic ${f}`);
        assert.ok(res.files.includes(f), `files ${f}`);
      }
      assert.ok(manifest.icons.some((i) => i.src === "./icon-512.png"), "manifest png");
      assert.ok(index.includes("apple-touch-icon.png"), "head png");
      assert.ok(index.includes("/icon-512.png"), "og:image png");
      assert.ok(sw.includes("./icon-192.png"), "sw png");
    } else {
      assert.ok(manifest.icons.some((i) => i.src === "./icon-512.svg"), "manifest svg fallback");
      assert.ok(index.includes("apple-touch-icon.svg"), "head svg fallback");
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("parseShardSpec & sliceItemsByShard mempartisi 514 item tanpa tumpang tindih dan tanpa hilang", () => {
  const items = Array.from({ length: 514 }, (_, i) => i + 1);
  const seen = new Set();

  for (let k = 1; k <= 8; k += 1) {
    const spec = parseShardSpec(`${k}/8`);
    const part = sliceItemsByShard(items, spec);
    assert.ok(part.length >= 64 && part.length <= 65);
    for (const v of part) {
      assert.equal(seen.has(v), false);
      seen.add(v);
    }
  }
  assert.equal(seen.size, 514);

  assert.throws(() => parseShardSpec("0/8"));
  assert.throws(() => parseShardSpec("9/8"));
  assert.throws(() => parseShardSpec("invalid"));
});

test("HttpClient adaptive throttling menaikkan delay saat 429 dan memulihkannya saat sukses", async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    if (calls === 1) {
      return { ok: false, status: 429, headers: new Headers(), body: { cancel: async () => {} } };
    }
    return { ok: true, status: 200, headers: new Headers(), json: async () => ({ ok: true }) };
  };

  const client = new HttpClient({
    minDelayMs: 10,
    maxRetries: 2,
    baseBackoffMs: 5,
    fetchImpl: mockFetch,
  });

  await client.getJson("https://example.local/test");
  assert.equal(client.getMetrics().throttled, 1);
  assert.ok(client.getMetrics().currentMinDelayMs > 10);
});

test("WilayahScraperRunner & builder mengisi 100% kemendagri_code, bbox, centroid, & crosswalk kab/kota", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-v060-wil-"));
  try {
    const mockFetch = async (urlStr) => {
      const url = new URL(urlStr);
      if (url.pathname.endsWith("/v2/districts")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({
            districts: [
              { kodeWilayah: "020000", parentKodeWilayah: "360", namaWilayah: "Jawa Barat", levelWilayah: 1, kodeWilayahBps: "32" },
              { kodeWilayah: "026600", parentKodeWilayah: "020000", namaWilayah: "Kota Depok", levelWilayah: 2, kodeWilayahBps: "3276" },
            ],
          }),
        };
      }
      if (url.pathname.endsWith("/v2/geojson/provinsi")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => [
            {
              kode: "020000",
              nama: "Jawa Barat",
              kodeDagri: "32",
              polygon: { type: "Polygon", coordinates: [[[106.4, -7.8], [108.8, -7.8], [108.8, -5.9], [106.4, -5.9], [106.4, -7.8]]] },
            },
          ],
        };
      }
      if (url.pathname.endsWith("/v2/geojson/kabupaten")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => [
            {
              kode: "026600",
              nama: "Kota Depok",
              kodeDagri: "3276",
              polygon: { type: "Polygon", coordinates: [[[106.72, -6.45], [106.92, -6.45], [106.92, -6.31], [106.72, -6.31], [106.72, -6.45]]] },
            },
          ],
        };
      }
      if (url.pathname.endsWith("/referensi/bentuk-pendidikan")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({ status_code: 200, data: [{ bentuk_pendidikan_id: 1, nama: "TK" }] }),
        };
      }
      return { ok: false, status: 404, headers: new Headers(), body: { cancel: async () => {} } };
    };

    const http = new HttpClient({ minDelayMs: 0, maxRetries: 0, fetchImpl: mockFetch });
    const adapter = new KemendikdasmenAdapter({ httpClient: http });
    const checkpoints = new CheckpointManager(path.join(tmpDir, "cp"));
    const runner = new WilayahScraperRunner({ adapter, checkpoints, rawDir: path.join(tmpDir, "raw") });

    const res = await runner.run();
    assert.equal(res.regenciesWithKemendagri, 1);
    assert.equal(res.bentukCount, 1);

    await buildWilayahStaticApi({ rawDir: path.join(tmpDir, "raw"), distDir: path.join(tmpDir, "dist") });

    const regs = await readJsonSafe(path.join(tmpDir, "dist", "v1", "wilayah", "national", "regencies-all.json"));
    assert.equal(regs[0].kemendagri_code, "3276");
    assert.equal(regs[0].has_geojson, true);
    assert.ok(Array.isArray(regs[0].bbox));

    const cw = await readJsonSafe(path.join(tmpDir, "dist", "v1", "wilayah", "crosswalk.json"));
    assert.equal(cw.regencies_dapodik_to_kemendagri["026600"], "3276");
    assert.equal(cw.regencies_kemendagri_to_dapodik["3276"], "026600");

    const bentuk = await readJsonSafe(path.join(tmpDir, "dist", "v1", "referensi", "bentuk-pendidikan.json"));
    assert.equal(bentuk.length, 1);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("buildDocsSite menghasilkan situs 9 halaman + aset + PWA + openapi 3.1", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-docs-"));
  try {
    await writeJsonAtomic(path.join(tmpDir, "v1", "catalog.json"), {
      name: "IkiApi Validated Open API",
      generated_at: "2026-12-03T12:00:00.000Z",
      modules: {},
    });

    const res = await buildDocsSite({ distDir: tmpDir });
    const pages = ["index", "sekolah", "wilayah", "kampus", "peta", "analitik", "kualitas", "unduh", "sumber"];
    const htmls = {};
    for (const p of pages) {
      htmls[p] = await readFile(path.join(tmpDir, `${p}.html`), "utf8");
      // Tiap halaman: nav 9 link, footer, aset bersama, tanpa sisa placeholder.
      assert.equal(htmls[p].match(/data-nav="/g)?.length, 9, `nav ${p}`);
      assert.ok(htmls[p].includes("site-header"), `header ${p}`);
      assert.ok(htmls[p].includes("site-footer"), `footer ${p}`);
      assert.ok(htmls[p].includes("./assets/site.css"), `css ${p}`);
      assert.ok(htmls[p].includes("./assets/site.js"), `js ${p}`);
      assert.ok(!htmls[p].includes("__PAGES_BASE_URL__"), `placeholder ${p}`);
      assert.ok(!htmls[p].includes("__REPO_SLUG__"), `repo slug ${p}`);
    }
    // Landing + halaman kunci.
    assert.ok(htmls.index.includes("Pangkalan Data Indonesia"));
    assert.ok(htmls.index.includes("RizukiDesz"));
    assert.ok(htmls.index.includes('id="hero-date"'));
    assert.ok(htmls.index.includes("hero-dark"));
    assert.ok(htmls.index.includes('id="kx-out"'));
    assert.ok(htmls.index.includes('id="inv-sekolah"'));
    assert.ok(htmls.index.includes('id="lg-sekolah"'));
    assert.ok(htmls.index.includes("index-list"));
    assert.ok(htmls.index.includes("cta-band"));
    assert.ok(!htmls.index.includes("bento"));
    assert.ok(!htmls.index.includes("cw-pre"));
    for (const p of pages) {
      assert.ok(!htmls[p].includes("—") && !htmls[p].includes("–"), `tanpa em/en dash: ${p}`);
    }
    assert.ok(htmls.index.includes("preconnect"));
    assert.ok(htmls.index.includes("skip"));
    const sitemap = await readFile(path.join(tmpDir, "sitemap.xml"), "utf8");
    assert.ok(sitemap.includes("sekolah.html") && sitemap.includes("sumber.html"));
    assert.ok(res.files.includes("sitemap.xml"));
    assert.ok(htmls.sekolah.includes('id="search-results"'));
    assert.ok(htmls.wilayah.includes('id="out-p-search"'));
    assert.ok(htmls.kampus.includes('id="u-results"'));
    assert.ok(htmls.peta.includes('id="map"'));
    assert.ok(htmls.peta.includes("leaflet"));
    assert.ok(htmls.analitik.includes('id="analytics-bars"'));
    assert.ok(htmls.kualitas.includes('id="badge-status"'));
    assert.ok(htmls.unduh.includes('id="code-snippet"'));
    assert.ok(htmls.unduh.includes("iki-api-widgets.mjs"));
    assert.ok(htmls.sumber.includes("cahyadsn/wilayah"));
    assert.ok(htmls.sumber.includes("EXT_APIS"));
    assert.ok(htmls.sumber.includes('id="x-api"'));
    // Landing menaut ke semua halaman modul.
    for (const p of pages.slice(1)) {
      assert.ok(htmls.index.includes(`./${p}.html`), `link ${p}`);
    }

    const css = await readFile(path.join(tmpDir, "assets", "site.css"), "utf8");
    const js = await readFile(path.join(tmpDir, "assets", "site.js"), "utf8");
    assert.ok(css.includes(".site-nav"));
    assert.ok(js.includes("window.Iki"));

    const openapi = await readJsonSafe(path.join(tmpDir, "openapi.json"));
    const manifest = await readJsonSafe(path.join(tmpDir, "manifest.webmanifest"));
    const sw = await readFile(path.join(tmpDir, "sw.js"), "utf8");
    const favicon = await readFile(path.join(tmpDir, "favicon.svg"), "utf8");
    const nojekyll = await readFile(path.join(tmpDir, ".nojekyll"), "utf8");

    assert.ok(htmls.index.includes("favicon.svg"));
    assert.ok(htmls.index.includes("og:title"));
    assert.ok(htmls.index.includes('id="gh-widget"'));
    assert.ok(htmls.index.includes('id="gh-stars"'));
    assert.ok(htmls.sekolah.includes('id="gh-stars"'));
    assert.ok(htmls.unduh.includes('id="fw-snippet"'));
    assert.ok(htmls.unduh.includes("codepen.io/pen/define"));
    // Regresi: skrip inline tiap halaman harus lolos node --check
    // (pernah ada escape \n ganda yang mematikan seluruh IIFE unduh.html).
    // JSON-LD bukan JS: dikecualikan dari --check, divalidasi sebagai JSON.
    for (const p of pages) {
      const inlines = [...htmls[p].matchAll(/<script(?![^>]*src)(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g)];
      assert.ok(inlines.length > 0, `inline script ${p}`);
      for (let i = 0; i < inlines.length; i += 1) {
        const f = path.join(tmpDir, `${p}-inline-${i}.mjs`);
        await writeFile(f, inlines[i][1]);
        execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
      }
    }
    // JSON-LD Dataset di landing: JSON valid + tautan kanonis (tag latest).
    const ld = [...htmls.index.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(ld.length, 1, "satu blok JSON-LD di landing");
    const dataset = JSON.parse(ld[0][1]);
    assert.equal(dataset["@type"], "Dataset");
    assert.ok(dataset.url.startsWith("https://rizuku-v2.github.io/iki-api-id/"), "url kanonis");
    assert.ok(!JSON.stringify(dataset).includes("__RELEASE_BASE__"), "tanpa placeholder rilis");
    for (const d of dataset.distribution) {
      assert.ok(d.contentUrl.includes("/releases/download/latest/"), `distribusi kanonis ${d.name}`);
    }
    // Unduhan menunjuk tag latest eksplisit, bukan shortcut /latest (prov-* parsial).
    assert.ok(htmls.unduh.includes("/releases/download/latest/"), "unduh tag latest");
    assert.ok(!htmls.unduh.includes("/releases/latest/download/"), "tanpa shortcut latest");
    assert.ok(htmls.sumber.includes("Kemendikdasmen 2027"), "label tahun 2027 di atribusi");
    assert.ok(favicon.includes("ꦲꦶꦏꦶ"));
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 4);
    assert.equal(manifest.theme_color, "#0d1117");
    assert.ok(sw.includes("NEVER_CACHE"));
    assert.ok(sw.includes("sekolah.html"));
    assert.ok(res.files.includes("robots.txt"));
    assert.ok(res.files.includes("assets/site.css"));
    assert.equal(openapi.openapi, "3.1.0");
    assert.ok(openapi.paths["/v1/geojson/provinces.geojson"]);
    assert.ok(openapi.paths["/sdk/iki_api.py"]);
    assert.equal(nojekyll, "");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
