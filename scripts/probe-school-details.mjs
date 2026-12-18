#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const LOG_PATH = path.join(ROOT_DIR, "logs", "probe-school-details.json");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const TIMEOUT_MS = 20000;
const SK_BASE = "https://sekolah.data.kemendikdasmen.go.id";
const PORTAL_BASE = "https://api.data.belajar.id/data-portal-backend";

function previewValue(val, depth = 0) {
  if (val === null || val === undefined) return val;
  if (typeof val === "string") return val.length > 200 ? val.slice(0, 200) + "..." : val;
  if (typeof val !== "object") return val;
  if (depth >= 2) {
    return Array.isArray(val) ? `[Array(${val.length})]` : `{Object(${Object.keys(val).length} keys)}`;
  }
  if (Array.isArray(val)) {
    return {
      _type: "array",
      length: val.length,
      first: val.length > 0 ? previewValue(val[0], depth + 1) : null,
    };
  }
  const out = {};
  for (const k of Object.keys(val).slice(0, 25)) {
    out[k] = previewValue(val[k], depth + 1);
  }
  return out;
}

async function fetchJsonOrText(label, { method = "GET", url, headers = {}, body = null }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();

  try {
    const init = {
      method,
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "application/json, text/html, */*",
        "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8",
        ...headers,
      },
    };
    if (body !== null) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    const res = await fetch(url, init);
    const text = await res.text();
    const elapsedMs = Date.now() - started;

    let parsed = null;
    let isJson = false;
    try {
      parsed = JSON.parse(text);
      isJson = true;
    } catch {
      isJson = false;
    }

    return {
      label,
      method,
      url,
      ok: res.ok,
      status: res.status,
      elapsedMs,
      bytes: text.length,
      isJson,
      dataPreview: isJson ? previewValue(parsed, 0) : null,
      rawParsed: isJson ? parsed : null,
      snippet: isJson ? null : text.replace(/\s+/g, " ").trim().slice(0, 280),
    };
  } catch (err) {
    return {
      label,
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

async function inspectSkBundleParams() {
  const page = await fetchJsonOrText("sk_page", { url: `${SK_BASE}/sekolah` });
  if (!page.ok) return { ok: false };
  const mainMatch = (await (await fetch(`${SK_BASE}/sekolah`, { headers: { "User-Agent": BROWSER_UA } })).text()).match(
    /src=["']([^"']*main-[^"']+\.js)["']/i
  );
  if (!mainMatch) return { ok: false, reason: "main bundle not found" };
  const bundleUrl = new URL(mainMatch[1], `${SK_BASE}/`).toString();
  const jsText = await (await fetch(bundleUrl, { headers: { "User-Agent": BROWSER_UA } })).text();

  const snippets = {};
  for (const key of [
    "cari-sekolah",
    "cari-sekolah-by-location",
    "full-detail",
    "peserta-didik",
    "sarana-prasarana",
    "referensi/wilayah",
  ]) {
    const idx = jsText.indexOf(key);
    if (idx !== -1) {
      snippets[key] = jsText.slice(Math.max(0, idx - 180), Math.min(jsText.length, idx + 420));
    }
  }
  return { ok: true, bundleUrl, snippets };
}

async function main() {
  console.log("=== IkiApi Deep Field & Rich Detail Prober ===\n");

  const skHeaders = {
    Origin: SK_BASE,
    Referer: `${SK_BASE}/sekolah`,
  };
  const portalHeaders = {
    Origin: "https://data.kemendikdasmen.go.id",
    Referer: "https://data.kemendikdasmen.go.id/",
  };

  // 1. Cari 1 sekolah formal (SMAN 1 Depok) untuk dapat sekolah_id UUID asli
  const formalSearch = await fetchJsonOrText("sk_search_sman1_depok", {
    method: "POST",
    url: `${SK_BASE}/v1/sekolah-service/sekolah/cari-sekolah`,
    headers: skHeaders,
    body: { page: 0, size: 3, keyword: "SMA NEGERI 1 DEPOK" },
  });

  const sampleFormal = formalSearch.rawParsed?.data?.[0] || null;
  const schoolUuid = sampleFormal?.sekolah_id || "CD0BD8BE-CEDD-4251-8B1E-20CF1184E87A";
  const schoolNpsn = sampleFormal?.npsn || "20223819";
  console.log(`Sample sekolah formal: ${sampleFormal?.nama ?? "fallback"} | NPSN=${schoolNpsn} | UUID=${schoolUuid}`);

  // 2. Uji berbagai pola endpoint detail & rich data di Sekolah Kita
  const probes = [
    formalSearch,
    await fetchJsonOrText("sk_full_detail_by_uuid", {
      url: `${SK_BASE}/v1/sekolah-service/sekolah/full-detail/${encodeURIComponent(schoolUuid)}`,
      headers: skHeaders,
    }),
    await fetchJsonOrText("sk_detail_by_uuid", {
      url: `${SK_BASE}/v1/sekolah-service/sekolah/detail/${encodeURIComponent(schoolUuid)}`,
      headers: skHeaders,
    }),
    await fetchJsonOrText("sk_peserta_didik_by_uuid", {
      url: `${SK_BASE}/v1/sekolah-service/sekolah/peserta-didik/${encodeURIComponent(schoolUuid)}`,
      headers: skHeaders,
    }),
    await fetchJsonOrText("sk_ptk_by_uuid", {
      url: `${SK_BASE}/v1/sekolah-service/sekolah/ptk/${encodeURIComponent(schoolUuid)}`,
      headers: skHeaders,
    }),
    await fetchJsonOrText("sk_sarpras_by_uuid", {
      url: `${SK_BASE}/v1/sekolah-service/sekolah/sarana-prasarana/${encodeURIComponent(schoolUuid)}`,
      headers: skHeaders,
    }),
    await fetchJsonOrText("sk_akreditasi_by_uuid", {
      url: `${SK_BASE}/v1/sekolah-service/sekolah/akreditasi/${encodeURIComponent(schoolUuid)}`,
      headers: skHeaders,
    }),
    // 3. Uji max page size (apakah 500 atau 1000 diterima?)
    await fetchJsonOrText("sk_max_size_500", {
      method: "POST",
      url: `${SK_BASE}/v1/sekolah-service/sekolah/cari-sekolah`,
      headers: skHeaders,
      body: { page: 0, size: 500, keyword: "" },
    }),
    // 4. Uji cari-sekolah-by-location (cek apakah mengembalikan koordinat lat/lng)
    await fetchJsonOrText("sk_by_location_post", {
      method: "POST",
      url: `${SK_BASE}/v1/sekolah-service/sekolah/cari-sekolah-by-location`,
      headers: skHeaders,
      body: { lat: -6.39, lng: 106.82, radius: 5, page: 0, size: 3 },
    }),
    // 5. Cek format nama kab/kota asli di Portal Data v2/districts (untuk fix 75% regency_code null)
    await fetchJsonOrText("portal_districts_sample", {
      url: `${PORTAL_BASE}/v2/districts`,
      headers: portalHeaders,
    }),
    // 6. Cek halaman profil Referensi per NPSN
    await fetchJsonOrText("referensi_npsn_page", {
      url: `https://referensi.data.kemendikdasmen.go.id/pendidikan/npsn/${encodeURIComponent(schoolNpsn)}`,
    }),
  ];

  // Ekstrak contoh nama kabupaten dari portal_districts_sample
  const portalRes = probes.find((p) => p.label === "portal_districts_sample");
  let regencySamples = [];
  if (portalRes?.rawParsed?.districts) {
    regencySamples = portalRes.rawParsed.districts
      .filter((d) => d.levelWilayah === 2)
      .slice(0, 15)
      .map((d) => ({ kode: d.kodeWilayah, parent: d.parentKodeWilayah, nama: d.namaWilayah, bps: d.kodeWilayahBps }));
  }

  // Ekstrak potongan kode pemanggilan API dari bundle Sekolah Kita
  console.log("\nMembongkar parameter body/path resmi dari bundle Sekolah Kita...");
  const bundleHints = await inspectSkBundleParams();

  // Ringkasan terminal
  console.log("");
  for (const r of probes) {
    const tag = r.ok && r.isJson ? "OK JSON" : r.ok ? "OK HTML" : `FAIL ${r.status ?? "ERR"}`;
    const sizeInfo =
      r.label === "sk_max_size_500" && Array.isArray(r.rawParsed?.data)
        ? `returned=${r.rawParsed.data.length} items`
        : `${r.bytes ?? 0}B`;
    console.log(`[${tag.padEnd(8)}] ${r.label.padEnd(26)} (${r.elapsedMs}ms, ${sizeInfo})`);
  }

  const sanitizedProbes = probes.map(({ rawParsed, ...rest }) => {
    if (rest.label === "portal_districts_sample") {
      return { ...rest, regencySamples };
    }
    if (rest.label === "sk_max_size_500" && Array.isArray(rawParsed?.data)) {
      return {
        ...rest,
        returnedCount: rawParsed.data.length,
        totalReported: rawParsed.total,
        dataPreview: previewValue(rawParsed.data[0], 0),
      };
    }
    return rest;
  });

  await mkdir(path.dirname(LOG_PATH), { recursive: true });
  await writeFile(
    LOG_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        sampleFormal: { npsn: schoolNpsn, uuid: schoolUuid, name: sampleFormal?.nama ?? null },
        probes: sanitizedProbes,
        bundleHints,
      },
      null,
      2
    ) + "\n",
    "utf8"
  );

  console.log(`\nLaporan detail tersimpan di: ${path.relative(ROOT_DIR, LOG_PATH)}`);
}

// Guard impor: tanpa ini, mengimpor modul (mis. dari test atau tooling)
// langsung menembak API live, menulis logs/, dan mendaftarkan handler SIGINT.
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const USAGE = "Pakai: node scripts/probe-school-details.mjs [--help]\nKode keluar: 0 sukses, 1 error runtime, 2 salah pakai, 130 dibatalkan.";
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
