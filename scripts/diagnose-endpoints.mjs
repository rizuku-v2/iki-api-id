#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const LOG_PATH = path.join(ROOT_DIR, "logs", "endpoint-diagnose.json");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const TIMEOUT_MS = 18000;

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, " ").trim().slice(0, 120) : null;
}

function detectWafOrType(status, contentType, text) {
  const lower = text.toLowerCase();
  if (lower.includes("just a moment") || lower.includes("cf-browser-verification") || lower.includes("challenge-platform")) {
    return "CLOUDFLARE_CHALLENGE";
  }
  if (lower.includes("captcha") || lower.includes("g-recaptcha") || lower.includes("turnstile")) {
    return "CAPTCHA_DETECTED";
  }
  if (lower.includes("maintenance") || lower.includes("sedang dalam perbaikan")) {
    return "MAINTENANCE";
  }
  if (contentType.includes("json")) return "JSON";
  if (lower.includes("__next_data__") || lower.includes("/_next/static")) return "NEXTJS_APP";
  if (lower.includes("__nuxt__") || lower.includes("/_nuxt/")) return "NUXT_APP";
  if (lower.includes('id="root"') || lower.includes('id="app"')) return "SPA_FRONTEND";
  if (lower.includes("<table")) return "SERVER_HTML_TABLE";
  if (status === 404 || lower.includes("404") || lower.includes("not found")) return "NOT_FOUND_HTML";
  return "HTML_OTHER";
}

function extractApiHints(text) {
  const hints = new Set();
  const patterns = [
    /https?:\/\/[a-z0-9.-]*kemendikdasmen\.go\.id[a-z0-9_./-]*/gi,
    /https?:\/\/[a-z0-9.-]*kemdikbud\.go\.id[a-z0-9_./-]*/gi,
    /["'`](\/(?:api|rekap|pencarian|pendidikan|v1|v2)[a-z0-9_./-]*)["'`]/gi,
    /semester_id["'=: ]+(202\d[12])/gi,
  ];

  for (const regex of patterns) {
    let match;
    while ((match = regex.exec(text)) !== null) {
      const val = (match[1] || match[0]).trim();
      if (val.length >= 4 && val.length <= 140) {
        hints.add(val);
      }
      if (hints.size >= 20) break;
    }
    if (hints.size >= 20) break;
  }
  return Array.from(hints);
}

function extractSemesters(text) {
  const found = new Set();
  const matches = text.match(/\b202[3-7][12]\b/g) || [];
  for (const m of matches) found.add(m);
  return Array.from(found).sort().reverse();
}

function extractCookies(headers) {
  const rawList = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  const pairs = [];
  const names = [];
  for (const item of rawList) {
    const first = item.split(";")[0]?.trim();
    if (first && first.includes("=")) {
      pairs.push(first);
      names.push(first.split("=")[0].trim());
    }
  }
  return {
    cookieHeader: pairs.join("; "),
    cookieNames: names,
  };
}

async function probeTarget(label, url, extraHeaders = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();

  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
        ...extraHeaders,
      },
    });

    const contentType = res.headers.get("content-type") || "";
    const text = await res.text();
    const elapsedMs = Date.now() - started;
    const { cookieHeader, cookieNames } = extractCookies(res.headers);

    let isJson = false;
    let jsonSummary = null;
    try {
      const parsed = JSON.parse(text);
      isJson = true;
      if (Array.isArray(parsed)) {
        jsonSummary = {
          type: "array",
          length: parsed.length,
          firstKeys: parsed[0] && typeof parsed[0] === "object" ? Object.keys(parsed[0]).slice(0, 12) : null,
          sample: parsed[0] ?? null,
        };
      } else if (parsed && typeof parsed === "object") {
        jsonSummary = {
          type: "object",
          keys: Object.keys(parsed).slice(0, 15),
        };
      }
    } catch {
      isJson = false;
    }

    return {
      label,
      url,
      ok: res.ok,
      status: res.status,
      redirected: res.redirected,
      finalUrl: res.url,
      elapsedMs,
      contentType,
      bodyLength: text.length,
      cookieNames,
      _cookieHeader: cookieHeader,
      isJson,
      jsonSummary,
      pageType: isJson ? "JSON" : detectWafOrType(res.status, contentType, text),
      title: isJson ? null : extractTitle(text),
      semestersFound: extractSemesters(text),
      apiHints: isJson ? [] : extractApiHints(text),
      snippet: text.replace(/\s+/g, " ").trim().slice(0, 260),
    };
  } catch (err) {
    return {
      label,
      url,
      ok: false,
      status: null,
      elapsedMs: Date.now() - started,
      error: err?.name === "AbortError" ? `Timeout ${TIMEOUT_MS}ms` : String(err?.message || err),
      _cookieHeader: "",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  console.log("=== IkiApi Live Endpoint Diagnostics ===");
  console.log("Menguji portal resmi Kemendikdasmen dengan Browser UA + Cookie session...\n");

  const results = [];

  const dapoSp = await probeTarget("dapo_sp_page", "https://dapo.kemendikdasmen.go.id/sp");
  results.push(dapoSp);

  const detectedSemester = dapoSp.semestersFound?.[0] || "20252";
  const dapoHeaders = {
    Accept: "application/json, text/javascript, */*; q=0.01",
    Referer: "https://dapo.kemendikdasmen.go.id/sp",
    "X-Requested-With": "XMLHttpRequest",
  };
  if (dapoSp._cookieHeader) {
    dapoHeaders.Cookie = dapoSp._cookieHeader;
  }

  results.push(
    await probeTarget(
      "dapo_rekap_with_cookie",
      `https://dapo.kemendikdasmen.go.id/rekap/dataSekolah?id_level_wilayah=0&kode_wilayah=000000&semester_id=${detectedSemester}`,
      dapoHeaders
    )
  );

  results.push(
    await probeTarget(
      "dapo_pencarian",
      "https://dapo.kemendikdasmen.go.id/pencarian"
    )
  );

  results.push(
    await probeTarget(
      "referensi_dikdas",
      "https://referensi.data.kemendikdasmen.go.id/pendidikan/dikdas"
    )
  );

  results.push(
    await probeTarget(
      "referensi_dikmen",
      "https://referensi.data.kemendikdasmen.go.id/pendidikan/dikmen"
    )
  );

  results.push(
    await probeTarget(
      "referensi_paud",
      "https://referensi.data.kemendikdasmen.go.id/pendidikan/paud"
    )
  );

  results.push(
    await probeTarget(
      "sekolah_kita",
      "https://sekolah.data.kemendikdasmen.go.id/sekolah"
    )
  );

  results.push(
    await probeTarget(
      "data_kemendikdasmen",
      "https://data.kemendikdasmen.go.id/"
    )
  );

  const sanitized = results.map(({ _cookieHeader, ...rest }) => rest);

  await mkdir(path.dirname(LOG_PATH), { recursive: true });
  await writeFile(LOG_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), results: sanitized }, null, 2) + "\n", "utf8");

  for (const r of sanitized) {
    console.log(`[${r.label}] status=${r.status ?? "ERR"} | type=${r.pageType ?? "ERR"} | len=${r.bodyLength ?? 0} | ${r.elapsedMs}ms`);
    if (r.error) {
      console.log(`   error   : ${r.error}`);
      continue;
    }
    if (r.redirected) console.log(`   finalUrl: ${r.finalUrl}`);
    if (r.title) console.log(`   title   : ${r.title}`);
    if (r.cookieNames?.length) console.log(`   cookies : ${r.cookieNames.join(", ")}`);
    if (r.semestersFound?.length) console.log(`   semesters: ${r.semestersFound.join(", ")}`);
    if (r.isJson) console.log(`   json    : ${JSON.stringify(r.jsonSummary)}`);
    if (r.apiHints?.length) console.log(`   hints   : ${r.apiHints.slice(0, 6).join(" | ")}`);
    console.log(`   snippet : ${r.snippet.slice(0, 140)}`);
  }

  console.log(`\nLaporan lengkap tersimpan di: ${path.relative(ROOT_DIR, LOG_PATH)}`);
}

// Guard impor: tanpa ini, mengimpor modul (mis. dari test atau tooling)
// langsung menembak API live, menulis logs/, dan mendaftarkan handler SIGINT.
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const USAGE = "Pakai: node scripts/diagnose-endpoints.mjs [--help]\nKode keluar: 0 sukses, 1 error runtime, 2 salah pakai, 130 dibatalkan.";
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
