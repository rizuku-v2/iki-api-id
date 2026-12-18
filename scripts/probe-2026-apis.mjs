#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const LOG_PATH = path.join(ROOT_DIR, "logs", "probe-2026-apis.json");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const TIMEOUT_MS = 18000;

function summarizeJson(data) {
  if (Array.isArray(data)) {
    return {
      kind: "array",
      length: data.length,
      sample: data[0] ?? null,
    };
  }
  if (data && typeof data === "object") {
    const keys = Object.keys(data);
    const preview = {};
    for (const k of keys.slice(0, 12)) {
      const val = data[k];
      if (Array.isArray(val)) {
        preview[k] = {
          _type: "array",
          length: val.length,
          firstItem: val[0] ?? null,
        };
      } else if (val && typeof val === "object") {
        preview[k] = {
          _type: "object",
          keys: Object.keys(val).slice(0, 12),
          sample: JSON.stringify(val).slice(0, 300),
        };
      } else {
        preview[k] = val;
      }
    }
    return {
      kind: "object",
      keys,
      preview,
    };
  }
  return { kind: typeof data, value: data };
}

async function testEndpoint({ name, method = "GET", url, headers = {}, body = null }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();

  try {
    const reqInit = {
      method,
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8",
        ...headers,
      },
    };
    if (body !== null) {
      reqInit.headers["Content-Type"] = "application/json";
      reqInit.body = JSON.stringify(body);
    }

    const res = await fetch(url, reqInit);
    const contentType = res.headers.get("content-type") || "";
    const text = await res.text();
    const elapsedMs = Date.now() - started;

    let isJson = false;
    let summary = null;
    try {
      const parsed = JSON.parse(text);
      isJson = true;
      summary = summarizeJson(parsed);
    } catch {
      isJson = false;
    }

    return {
      name,
      method,
      url,
      ok: res.ok,
      status: res.status,
      elapsedMs,
      contentType,
      bytes: text.length,
      isJson,
      summary,
      snippet: isJson ? null : text.replace(/\s+/g, " ").trim().slice(0, 220),
    };
  } catch (err) {
    return {
      name,
      method,
      url,
      ok: false,
      status: null,
      elapsedMs: Date.now() - started,
      error: err?.name === "AbortError" ? `Timeout ${TIMEOUT_MS}ms` : String(err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  console.log("=== IkiApi 2026 Official API Live Probe ===\n");

  const portalHeaders = {
    Origin: "https://data.kemendikdasmen.go.id",
    Referer: "https://data.kemendikdasmen.go.id/",
  };

  const sekolahKitaHeaders = {
    Origin: "https://sekolah.data.kemendikdasmen.go.id",
    Referer: "https://sekolah.data.kemendikdasmen.go.id/sekolah",
  };

  const targets = [
    // 1. Portal Data Kemendikdasmen (api.data.belajar.id/data-portal-backend)
    {
      name: "portal_districts_v2",
      url: "https://api.data.belajar.id/data-portal-backend/v2/districts",
      headers: portalHeaders,
    },
    {
      name: "portal_jenjangs_v2",
      url: "https://api.data.belajar.id/data-portal-backend/v2/jenjangs",
      headers: portalHeaders,
    },
    {
      name: "portal_filters_v2",
      url: "https://api.data.belajar.id/data-portal-backend/v2/master-data/filters",
      headers: portalHeaders,
    },
    {
      name: "portal_satpen_v2",
      url: "https://api.data.belajar.id/data-portal-backend/v2/master-data/satuan-pendidikan?limit=3&offset=0",
      headers: portalHeaders,
    },
    {
      name: "portal_satpen_v1",
      url: "https://api.data.belajar.id/data-portal-backend/v1/master-data/satuan-pendidikan?limit=3&offset=0",
      headers: portalHeaders,
    },
    {
      name: "portal_geojson_provinsi",
      url: "https://api.data.belajar.id/data-portal-backend/v2/geojson/provinsi",
      headers: portalHeaders,
    },
    {
      name: "portal_summary_v2",
      url: "https://api.data.belajar.id/data-portal-backend/v2/summary",
      headers: portalHeaders,
    },

    // 2. Sekolah Kita Service (sekolah.data.kemendikdasmen.go.id/v1/sekolah-service)
    {
      name: "sk_wilayah",
      url: "https://sekolah.data.kemendikdasmen.go.id/v1/sekolah-service/referensi/wilayah",
      headers: sekolahKitaHeaders,
    },
    {
      name: "sk_bentuk_pendidikan",
      url: "https://sekolah.data.kemendikdasmen.go.id/v1/sekolah-service/referensi/bentuk-pendidikan",
      headers: sekolahKitaHeaders,
    },
    {
      name: "sk_cari_get",
      url: "https://sekolah.data.kemendikdasmen.go.id/v1/sekolah-service/sekolah/cari-sekolah?keyword=depok&page=0&size=3",
      headers: sekolahKitaHeaders,
    },
    {
      name: "sk_cari_post",
      method: "POST",
      url: "https://sekolah.data.kemendikdasmen.go.id/v1/sekolah-service/sekolah/cari-sekolah",
      headers: sekolahKitaHeaders,
      body: { page: 0, size: 3, keyword: "depok" },
    },
    {
      name: "sk_full_detail",
      url: "https://sekolah.data.kemendikdasmen.go.id/v1/sekolah-service/sekolah/full-detail/20228801",
      headers: sekolahKitaHeaders,
    },
  ];

  const results = [];
  for (const t of targets) {
    const res = await testEndpoint(t);
    results.push(res);

    const badge = res.ok && res.isJson ? "OK JSON" : res.ok ? "OK NON-JSON" : `FAIL ${res.status ?? "ERR"}`;
    console.log(`[${badge.padEnd(11)}] ${res.name.padEnd(24)} (${res.elapsedMs}ms, ${res.bytes ?? 0}B)`);
    if (res.error) {
      console.log(`              error: ${res.error}`);
    } else if (res.isJson && res.summary) {
      const keysInfo = res.summary.keys ? `keys=[${res.summary.keys.slice(0, 8).join(", ")}]` : `len=${res.summary.length}`;
      console.log(`              ${keysInfo}`);
    } else if (res.snippet) {
      console.log(`              snippet: ${res.snippet.slice(0, 120)}`);
    }
  }

  await mkdir(path.dirname(LOG_PATH), { recursive: true });
  await writeFile(
    LOG_PATH,
    JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2) + "\n",
    "utf8"
  );

  console.log(`\nLaporan detail tersimpan di: ${path.relative(ROOT_DIR, LOG_PATH)}`);
}

// Guard impor: tanpa ini, mengimpor modul (mis. dari test atau tooling)
// langsung menembak API live, menulis logs/, dan mendaftarkan handler SIGINT.
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const USAGE = "Pakai: node scripts/probe-2026-apis.mjs [--help]\nKode keluar: 0 sukses, 1 error runtime, 2 salah pakai, 130 dibatalkan.";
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
