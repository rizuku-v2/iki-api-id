#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const LOG_PATH = path.join(ROOT_DIR, "logs", "bundle-inspect.json");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const TIMEOUT_MS = 20000;
const MAX_BUNDLE_BYTES = 6 * 1024 * 1024;

function resolveUrl(raw, baseUrl) {
  try {
    return new URL(raw, baseUrl).toString();
  } catch {
    return null;
  }
}

async function fetchText(url, extraHeaders = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8",
        ...extraHeaders,
      },
    });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      finalUrl: res.url,
      contentType: res.headers.get("content-type") || "",
      text,
    };
  } catch (err) {
    return {
      ok: false,
      status: null,
      finalUrl: url,
      contentType: "",
      text: "",
      error: err?.name === "AbortError" ? `Timeout ${TIMEOUT_MS}ms` : String(err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractScriptUrls(html, pageUrl) {
  const urls = new Set();
  const regex = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    const abs = resolveUrl(m[1], pageUrl);
    if (!abs) continue;
    if (/googletagmanager|google-analytics|clarity|hotjar|facebook|gtag/i.test(abs)) continue;
    urls.add(abs);
  }
  const preloadRegex = /<link\b[^>]*\bmodulepreload\b[^>]*\bhref=["']([^"']+\.js[^"']*)["']/gi;
  while ((m = preloadRegex.exec(html)) !== null) {
    const abs = resolveUrl(m[1], pageUrl);
    if (abs) urls.add(abs);
  }
  return Array.from(urls);
}

function extractNavLinks(html, pageUrl) {
  const links = new Set();
  const regex = /<a\b[^>]*\bhref=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    const abs = resolveUrl(m[1], pageUrl);
    if (!abs) continue;
    const text = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (/pendidikan|sekolah|wilayah|data|rekap|pencarian|dikdas|dikmen|paud|yayasan|npsn/i.test(abs + " " + text)) {
      links.add(`${abs} [${text.slice(0, 50)}]`);
    }
    if (links.size >= 40) break;
  }
  return Array.from(links);
}

function extractInlineConfig(html) {
  const configs = [];
  const nextData = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (nextData) {
    configs.push({ type: "__NEXT_DATA__", snippet: nextData[1].slice(0, 600) });
  }
  const ngState = html.match(/<script[^>]*id=["']ng-state["'][^>]*>([\s\S]*?)<\/script>/i);
  if (ngState) {
    configs.push({ type: "ng-state", snippet: ngState[1].slice(0, 600) });
  }
  const envMatches = html.match(/(?:apiUrl|baseUrl|API_URL|NEXT_PUBLIC_[A-Z0-9_]+|VITE_[A-Z0-9_]+)[^<\n]{0,140}/g) || [];
  for (const item of envMatches.slice(0, 12)) {
    configs.push({ type: "inline_env", snippet: item.trim() });
  }
  return configs;
}

function scanBundleForEndpoints(jsText) {
  const fullUrls = new Set();
  const apiPaths = new Set();
  const configSnippets = new Set();
  const semesters = new Set();

  const urlRegex = /https?:\/\/[a-z0-9.-]+(?:kemendikdasmen\.go\.id|kemdikbud\.go\.id|belajar\.id|data\.go\.id)[a-z0-9_./?=&%-]*/gi;
  let m;
  while ((m = urlRegex.exec(jsText)) !== null) {
    const u = m[0].replace(/['",;)}\]\\]+$/, "");
    if (!/\.(?:png|jpg|jpeg|svg|css|woff2?|ico|webp|ttf)$/i.test(u)) {
      fullUrls.add(u);
    }
    if (fullUrls.size >= 60) break;
  }

  const pathRegex = /["'`](\/(?:api|v[123]|rekap|sekolah|satuan[-_]pendidikan|wilayah|provinsi|kabupaten|kecamatan|pencarian|progres|pendidikan|referensi|dashboard|search|detail|sp)[a-z0-9_./:?=&{}$-]*)["'`]/gi;
  while ((m = pathRegex.exec(jsText)) !== null) {
    const p = m[1];
    if (p.length >= 3 && p.length <= 160 && !/\.(?:png|jpg|svg|css|js|ico|webp)$/i.test(p)) {
      apiPaths.add(p);
    }
    if (apiPaths.size >= 80) break;
  }

  const snippetRegex = /(?:baseURL|apiUrl|apiBase|API_BASE|API_URL|VITE_API|NEXT_PUBLIC_API|backendUrl|endpoint|dataSekolah|progresSP|semester_id)\s*[:=]\s*[^,;\n}]{1,120}/gi;
  while ((m = snippetRegex.exec(jsText)) !== null) {
    configSnippets.add(m[0].replace(/\s+/g, " ").trim());
    if (configSnippets.size >= 30) break;
  }

  const semMatches = jsText.match(/\b202[4-7][12]\b/g) || [];
  for (const s of semMatches) semesters.add(s);

  return {
    fullUrls: Array.from(fullUrls),
    apiPaths: Array.from(apiPaths),
    configSnippets: Array.from(configSnippets),
    semesters: Array.from(semesters).sort().reverse(),
  };
}

function prioritizeBundles(urls) {
  const score = (u) => {
    const lower = u.toLowerCase();
    if (/main|index|app|chunk-app|runtime|env|config|sekolah|rekap|pencarian/.test(lower)) return 0;
    if (/vendor|polyfill|prime|tailwind|chunk-/.test(lower)) return 2;
    return 1;
  };
  return [...urls].sort((a, b) => score(a) - score(b));
}

async function inspectSite(name, url, maxBundles = 6) {
  console.log(`\n[${name}] Inspecting ${url} ...`);
  const page = await fetchText(url);
  if (!page.ok) {
    console.log(`  GAGAL load HTML: status=${page.status} err=${page.error || "non-OK"}`);
    return { name, url, ok: false, status: page.status, error: page.error || `HTTP ${page.status}` };
  }

  const scriptUrls = prioritizeBundles(extractScriptUrls(page.text, page.finalUrl));
  const navLinks = extractNavLinks(page.text, page.finalUrl);
  const inlineConfigs = extractInlineConfig(page.text);
  const htmlScan = scanBundleForEndpoints(page.text);

  console.log(`  HTML OK (${page.text.length} bytes) | scripts=${scriptUrls.length} | navLinks=${navLinks.length}`);

  const bundleReports = [];
  const mergedUrls = new Set(htmlScan.fullUrls);
  const mergedPaths = new Set(htmlScan.apiPaths);
  const mergedSnippets = new Set(htmlScan.configSnippets);
  const mergedSemesters = new Set(htmlScan.semesters);

  const selectedBundles = scriptUrls.slice(0, maxBundles);
  for (const bUrl of selectedBundles) {
    const res = await fetchText(bUrl, { Referer: page.finalUrl });
    if (!res.ok) {
      bundleReports.push({ url: bUrl, ok: false, status: res.status, error: res.error });
      continue;
    }
    const text = res.text.length > MAX_BUNDLE_BYTES ? res.text.slice(0, MAX_BUNDLE_BYTES) : res.text;
    const scan = scanBundleForEndpoints(text);
    for (const u of scan.fullUrls) mergedUrls.add(u);
    for (const p of scan.apiPaths) mergedPaths.add(p);
    for (const s of scan.configSnippets) mergedSnippets.add(s);
    for (const sem of scan.semesters) mergedSemesters.add(sem);

    bundleReports.push({
      url: bUrl,
      ok: true,
      bytes: res.text.length,
      foundUrls: scan.fullUrls.length,
      foundPaths: scan.apiPaths.length,
      foundSnippets: scan.configSnippets.length,
    });
  }

  const summary = {
    name,
    url: page.finalUrl,
    ok: true,
    htmlBytes: page.text.length,
    totalScriptsFound: scriptUrls.length,
    scannedBundles: bundleReports,
    inlineConfigs,
    navLinks: navLinks.slice(0, 25),
    semesters: Array.from(mergedSemesters).sort().reverse(),
    fullUrls: Array.from(mergedUrls),
    apiPaths: Array.from(mergedPaths),
    configSnippets: Array.from(mergedSnippets),
  };

  if (summary.fullUrls.length) {
    console.log("  API/Domain URLs:");
    for (const u of summary.fullUrls.slice(0, 12)) console.log(`    - ${u}`);
  }
  if (summary.apiPaths.length) {
    console.log("  API Paths:");
    for (const p of summary.apiPaths.slice(0, 15)) console.log(`    - ${p}`);
  }
  if (summary.configSnippets.length) {
    console.log("  Config Snippets:");
    for (const s of summary.configSnippets.slice(0, 8)) console.log(`    - ${s}`);
  }
  if (summary.navLinks.length) {
    console.log("  Nav Links:");
    for (const l of summary.navLinks.slice(0, 10)) console.log(`    - ${l}`);
  }

  return summary;
}

async function main() {
  console.log("=== IkiApi Frontend Bundle & Endpoint Inspector ===");
  const targets = [
    { name: "dapo_2026", url: "https://dapo.kemendikdasmen.go.id/sp", maxBundles: 6 },
    { name: "sekolah_kita", url: "https://sekolah.data.kemendikdasmen.go.id/sekolah", maxBundles: 8 },
    { name: "referensi_root", url: "https://referensi.data.kemendikdasmen.go.id/", maxBundles: 4 },
    { name: "portal_data", url: "https://data.kemendikdasmen.go.id/", maxBundles: 6 },
  ];

  const reports = [];
  for (const t of targets) {
    reports.push(await inspectSite(t.name, t.url, t.maxBundles));
  }

  await mkdir(path.dirname(LOG_PATH), { recursive: true });
  await writeFile(
    LOG_PATH,
    JSON.stringify({ generatedAt: new Date().toISOString(), reports }, null, 2) + "\n",
    "utf8"
  );

  console.log(`\nSelesai! Laporan detail tersimpan di: ${path.relative(ROOT_DIR, LOG_PATH)}`);
}

// Guard impor: tanpa ini, mengimpor modul (mis. dari test atau tooling)
// langsung menembak API live, menulis logs/, dan mendaftarkan handler SIGINT.
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const USAGE = "Pakai: node scripts/inspect-bundles.mjs [--help]\nKode keluar: 0 sukses, 1 error runtime, 2 salah pakai, 130 dibatalkan.";
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    process.exit(0);
  }
  if (args.length > 0) {
    console.error(`Argumen tak dikenal: ${args[0]}\n${USAGE}`);
    process.exit(2);
  }
  process.on("SIGINT", () => {
    console.log("\n[Dibatalkan - Ctrl+C]");
    process.exit(130);
  });

  main().catch((err) => {
    console.error("Fatal:", err.message);
    process.exit(1);
  });
}
