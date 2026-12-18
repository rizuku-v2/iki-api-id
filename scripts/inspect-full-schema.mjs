#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const LOG_PATH = path.join(ROOT_DIR, "logs", "full-schema-report.json");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SK_BASE = "https://sekolah.data.kemendikdasmen.go.id";
const TIMEOUT_MS = 20000;

const SK_HEADERS = {
  "User-Agent": BROWSER_UA,
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8",
  Origin: SK_BASE,
  Referer: `${SK_BASE}/sekolah`,
};

async function reqJson(method, url, body = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();
  try {
    const init = {
      method,
      redirect: "follow",
      signal: controller.signal,
      headers: { ...SK_HEADERS },
    };
    if (body !== null) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const res = await fetch(url, init);
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { _raw: text.slice(0, 300) };
    }
    return {
      ok: res.ok,
      status: res.status,
      elapsedMs: Date.now() - started,
      bytes: text.length,
      data: parsed,
    };
  } catch (err) {
    return {
      ok: false,
      status: null,
      elapsedMs: Date.now() - started,
      error: err?.name === "AbortError" ? `Timeout ${TIMEOUT_MS}ms` : String(err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function extractCallerSnippets() {
  const html = await (await fetch(`${SK_BASE}/sekolah`, { headers: { "User-Agent": BROWSER_UA } })).text();
  const mainMatch = html.match(/src=["']([^"']*main-[^"']+\.js)["']/i);
  if (!mainMatch) return { ok: false };
  const bundleUrl = new URL(mainMatch[1], `${SK_BASE}/`).toString();
  const js = await (await fetch(bundleUrl, { headers: { "User-Agent": BROWSER_UA } })).text();

  const keys = [
    "cariSekolah",
    "cariSekolahByLocation",
    "SekolahFullDetail",
    "wilayah",
    "bentukPendidikan",
    "sekolahSanitasi",
    "sekolahTik",
    "sekolahRapor",
    "sekolahRombonganBelajar",
  ];

  const found = {};
  for (const key of keys) {
    const matches = [];
    let pos = 0;
    while (matches.length < 4) {
      const idx = js.indexOf(`.${key}`, pos);
      if (idx === -1) break;
      const snippet = js.slice(Math.max(0, idx - 120), Math.min(js.length, idx + 380));
      if (!snippet.includes(`this.${key}="/v1/`)) {
        matches.push(snippet);
      }
      pos = idx + key.length + 1;
    }
    found[key] = matches;
  }
  return { ok: true, bundleUrl, found };
}

async function main() {
  console.log("=== IkiApi Full Schema, Pagination & Filter Inspector ===\n");

  // 1. Cari sekolah terakreditasi A (SMA Negeri 1 Depok / Bandung) untuk lihat field paling lengkap
  const searchRes = await reqJson("POST", `${SK_BASE}/v1/sekolah-service/sekolah/cari-sekolah`, {
    page: 0,
    size: 20,
    keyword: "SMA NEGERI 1 DEPOK",
  });

  const rows = Array.isArray(searchRes.data?.data) ? searchRes.data.data : [];
  const bestSchool =
    rows.find((r) => r.akreditasi === "A" && /DEPOK/i.test(r.kabupaten || "")) ||
    rows.find((r) => r.akreditasi === "A") ||
    rows[0];

  if (!bestSchool) {
    throw new Error("Gagal menemukan sample sekolah dari cari-sekolah.");
  }

  const uuid = bestSchool.sekolah_id;
  console.log(`Sample Terpilih : ${bestSchool.nama} (NPSN=${bestSchool.npsn}, Akreditasi=${bestSchool.akreditasi}, Kab=${bestSchool.kabupaten})`);
  console.log(`UUID            : ${uuid}\n`);

  // 2. Ambil FULL un-truncated payload dari endpoint detail utama + sub-endpoint
  const [
    fullDetail,
    basicDetail,
    akreditasi,
    sarpras,
    sanitasi,
    tik,
    rapor,
    rombel,
    size200,
    size500,
    deepPage105,
    deepPage5000,
    wilayahPost,
  ] = await Promise.all([
    reqJson("GET", `${SK_BASE}/v1/sekolah-service/sekolah/full-detail/${encodeURIComponent(uuid)}`),
    reqJson("GET", `${SK_BASE}/v1/sekolah-service/sekolah/detail/${encodeURIComponent(uuid)}`),
    reqJson("GET", `${SK_BASE}/v1/sekolah-service/sekolah/akreditasi/${encodeURIComponent(uuid)}`),
    reqJson("GET", `${SK_BASE}/v1/sekolah-service/sekolah/sarana-prasarana/${encodeURIComponent(uuid)}`),
    reqJson("GET", `${SK_BASE}/v1/sekolah-service/sekolah/sanitasi/${encodeURIComponent(uuid)}`),
    reqJson("GET", `${SK_BASE}/v1/sekolah-service/sekolah/tik/${encodeURIComponent(uuid)}`),
    reqJson("GET", `${SK_BASE}/v1/sekolah-service/sekolah/rapor/${encodeURIComponent(uuid)}`),
    reqJson("GET", `${SK_BASE}/v1/sekolah-service/sekolah/rombongan-belajar/${encodeURIComponent(uuid)}`),
    reqJson("POST", `${SK_BASE}/v1/sekolah-service/sekolah/cari-sekolah`, { page: 0, size: 200, keyword: "" }),
    reqJson("POST", `${SK_BASE}/v1/sekolah-service/sekolah/cari-sekolah`, { page: 0, size: 500, keyword: "" }),
    reqJson("POST", `${SK_BASE}/v1/sekolah-service/sekolah/cari-sekolah`, { page: 105, size: 100, keyword: "" }),
    reqJson("POST", `${SK_BASE}/v1/sekolah-service/sekolah/cari-sekolah`, { page: 5000, size: 100, keyword: "" }),
    reqJson("POST", `${SK_BASE}/v1/sekolah-service/referensi/wilayah`, { kode_wilayah: "000000" }),
  ]);

  console.log(`full-detail      : status=${fullDetail.status} (${fullDetail.bytes}B, ${fullDetail.elapsedMs}ms)`);
  console.log(`detail           : status=${basicDetail.status} (${basicDetail.bytes}B, ${basicDetail.elapsedMs}ms)`);
  console.log(`akreditasi       : status=${akreditasi.status} (${akreditasi.bytes}B)`);
  console.log(`sarpras          : status=${sarpras.status} (${sarpras.bytes}B)`);
  console.log(`sanitasi         : status=${sanitasi.status} (${sanitasi.bytes}B)`);
  console.log(`tik              : status=${tik.status} (${tik.bytes}B)`);
  console.log(`rapor            : status=${rapor.status} (${rapor.bytes}B)`);
  console.log(`rombel           : status=${rombel.status} (${rombel.bytes}B)`);
  console.log(`size=200 test    : status=${size200.status} | returned=${size200.data?.data?.length ?? JSON.stringify(size200.data?.errors ?? size200.data?.message)}`);
  console.log(`size=500 error   : status=${size500.status} | ${JSON.stringify(size500.data?.errors ?? size500.data?.message)}`);
  console.log(`page=105 (10.5k) : status=${deepPage105.status} | returned=${deepPage105.data?.data?.length ?? JSON.stringify(deepPage105.data)}`);
  console.log(`page=5000 (500k) : status=${deepPage5000.status} | returned=${deepPage5000.data?.data?.length ?? JSON.stringify(deepPage5000.data)}`);
  console.log(`POST wilayah     : status=${wilayahPost.status} (${wilayahPost.bytes}B)`);

  console.log("\nMembongkar pemanggilan filter & wilayah di main bundle...");
  const callerSnippets = await extractCallerSnippets();

  const report = {
    generatedAt: new Date().toISOString(),
    sampleSchoolSummary: bestSchool,
    fullDetail: fullDetail.data,
    basicDetail: basicDetail.data,
    akreditasi: akreditasi.data,
    sarpras: sarpras.data,
    sanitasi: sanitasi.data,
    tik: tik.data,
    rapor: rapor.data,
    rombel: rombel.data,
    paginationTests: {
      size200: { status: size200.status, count: size200.data?.data?.length ?? null, error: size200.data?.errors ?? null },
      size500: { status: size500.status, error: size500.data?.errors ?? size500.data },
      deepPage105: {
        status: deepPage105.status,
        count: deepPage105.data?.data?.length ?? null,
        firstNpsn: deepPage105.data?.data?.[0]?.npsn ?? null,
        error: deepPage105.ok ? null : deepPage105.data,
      },
      deepPage5000: {
        status: deepPage5000.status,
        count: deepPage5000.data?.data?.length ?? null,
        firstNpsn: deepPage5000.data?.data?.[0]?.npsn ?? null,
        error: deepPage5000.ok ? null : deepPage5000.data,
      },
    },
    wilayahPost: {
      status: wilayahPost.status,
      preview: Array.isArray(wilayahPost.data?.data)
        ? { count: wilayahPost.data.data.length, first3: wilayahPost.data.data.slice(0, 3) }
        : wilayahPost.data,
    },
    callerSnippets,
  };

  await mkdir(path.dirname(LOG_PATH), { recursive: true });
  await writeFile(LOG_PATH, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(`\nLaporan schema lengkap tersimpan di: ${path.relative(ROOT_DIR, LOG_PATH)}`);
}

// Guard impor: tanpa ini, mengimpor modul (mis. dari test atau tooling)
// langsung menembak API live, menulis logs/, dan mendaftarkan handler SIGINT.
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const USAGE = "Pakai: node scripts/inspect-full-schema.mjs [--help]\nKode keluar: 0 sukses, 1 error runtime, 2 salah pakai, 130 dibatalkan.";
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
