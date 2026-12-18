import { copyFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ensureDir,
  writeJsonAtomic,
} from "../core/fs-utils.js";
import { buildTimestamp, compareKeys, readJsonLenient } from "./read-lenient.js";
import { cleanWhitespace } from "../utils/normalizer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SDK_SOURCE_PATH = path.resolve(__dirname, "..", "sdk", "iki-api.mjs");
const SDK_TYPES_PATH = path.resolve(__dirname, "..", "sdk", "iki-api.d.ts");
const SDK_PYTHON_PATH = path.resolve(__dirname, "..", "sdk", "iki-api.py");
const SDK_PHP_PATH = path.resolve(__dirname, "..", "sdk", "IkiApiClient.php");
const WIDGETS_SOURCE_PATH = path.resolve(__dirname, "..", "widgets", "iki-api-widgets.mjs");

const TOKEN_STOPWORDS = new Set([
  "sd", "sdn", "sds", "sdit", "sdk", "sdi",
  "smp", "smpn", "smps", "smpit", "smpk", "smpi",
  "sma", "sman", "smas", "smait", "smak", "smai",
  "smk", "smkn", "smks", "smkit", "smkk", "smki",
  "tk", "tkn", "tks", "tkit", "kb", "sps", "tpa", "paud", "paudq",
  "ra", "mi", "min", "mis", "mts", "mtsn", "mtss", "ma", "man", "mas",
  "slb", "slbn", "pkbm", "skb", "lkp", "kursus",
  "negeri", "swasta", "islam", "terpadu", "kristen", "katolik",
  "yayasan", "jalan", "jl", "no", "rt", "rw", "kec", "kab", "kota", "prov",
  "di", "ke", "dan", "yang", "al", "an", "ar", "as", "at", "az",
]);

export function tokenizeForSearch(text) {
  const clean = cleanWhitespace(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  if (!clean) return [];
  const tokens = [];
  for (const part of clean.split(" ")) {
    if (part.length < 3) continue;
    if (/^\d+$/.test(part)) continue;
    if (TOKEN_STOPWORDS.has(part)) continue;
    tokens.push(part);
  }
  return Array.from(new Set(tokens));
}

export async function buildSearchAndSdk({
  distDir,
  clean = true,
  logger = null,
} = {}) {
  if (!distDir) {
    throw new Error("distDir wajib diisi untuk buildSearchAndSdk.");
  }

  const v1Dir = path.join(distDir, "v1");
  const searchDir = path.join(v1Dir, "search");
  const regencySearchDir = path.join(searchDir, "regency");
  const tokenSearchDir = path.join(searchDir, "tokens");
  const sdkOutDir = path.join(distDir, "sdk");
  const widgetsOutDir = path.join(distDir, "widgets");

  if (clean) {
    await rm(searchDir, { recursive: true, force: true });
  }

  await ensureDir(regencySearchDir);
  await ensureDir(tokenSearchDir);
  await ensureDir(sdkOutDir);
  await ensureDir(widgetsOutDir);

  // 1. Copy official multi-language SDKs & embeddable Web Components
  await copyFile(SDK_SOURCE_PATH, path.join(sdkOutDir, "iki-api.mjs"));
  await copyFile(SDK_TYPES_PATH, path.join(sdkOutDir, "iki-api.d.ts"));
  await copyFile(SDK_PYTHON_PATH, path.join(sdkOutDir, "iki-api.py"));
  // Alias importable: `iki-api.py` tidak bisa di-import (strip ilegal di Python),
  // jadi sediakan `iki_api.py` sebagai file kanonis untuk `from iki_api import ...`.
  await copyFile(SDK_PYTHON_PATH, path.join(sdkOutDir, "iki_api.py"));
  await copyFile(SDK_PHP_PATH, path.join(sdkOutDir, "IkiApiClient.php"));
  await copyFile(WIDGETS_SOURCE_PATH, path.join(widgetsOutDir, "iki-api-widgets.mjs"));

  // 2. Build compact wilayah autocomplete index (provinces + regencies + scraped districts)
  const natProvs = (await readJsonLenient(path.join(v1Dir, "wilayah", "national", "provinces.json"), [], logger)) || [];
  const natRegs = (await readJsonLenient(path.join(v1Dir, "wilayah", "national", "regencies-all.json"), [], logger)) || [];

  const scrapedDistricts = [];
  const distIndexDir = path.join(v1Dir, "wilayah", "districts");
  try {
    const distFiles = (await readdir(distIndexDir)).filter((f) => f.endsWith(".json")).sort();
    for (const f of distFiles) {
      const list = await readJsonLenient(path.join(distIndexDir, f), [], logger);
      if (Array.isArray(list)) scrapedDistricts.push(...list);
    }
  } catch (err) {
    if (!err || err.code !== "ENOENT") throw err;
  }

  const generatedAt = buildTimestamp();
  const wilayahSearchIndex = {
    generated_at: generatedAt,
    provinces: natProvs.map((p) => ({
      c: p.dapodik_code,
      d: p.kemendagri_code || null,
      b: p.bps_code || null,
      n: p.name,
      s: p.slug,
      sc: p.school_count ?? null,
    })),
    regencies: natRegs.map((r) => ({
      c: r.dapodik_code,
      d: r.kemendagri_code || null,
      b: r.bps_code || null,
      pc: r.province_dapodik_code,
      pd: r.province_kemendagri_code || null,
      pn: r.province_name || null,
      n: r.name,
      ns: r.name_short || r.name,
      s: r.slug,
      sc: r.school_count ?? null,
    })),
    districts: scrapedDistricts.map((d) => ({
      c: d.code,
      rc: d.regency_code,
      pc: d.province_code,
      n: d.name,
      sc: d.school_count ?? 0,
    })),
  };

  await writeJsonAtomic(path.join(searchDir, "wilayah.json"), wilayahSearchIndex);

  // 3. Build sharded regency search indexes & 2-char token -> regencies routing index
  const schoolsDistrictRoot = path.join(v1Dir, "schools", "district");
  const byRegency = new Map();
  const tokenToRegencies = new Map();
  const stageSet = new Set();
  const accSet = new Set();

  try {
    const provDirs = (await readdir(schoolsDistrictRoot)).sort();
    for (const provFolder of provDirs) {
      const provPath = path.join(schoolsDistrictRoot, provFolder);
      let shardFiles = [];
      try {
        shardFiles = (await readdir(provPath)).filter((f) => f.endsWith(".json")).sort();
      } catch {
        continue;
      }

      for (const sf of shardFiles) {
        const shard = await readJsonLenient(path.join(provPath, sf), null, logger);
        if (!shard || !Array.isArray(shard.data)) continue;

        for (const s of shard.data) {
          if (!s || typeof s !== "object") continue;
          const regCode = s.regency_code || shard.regency_code || "unknown";
          const provCode = s.province_code || shard.province_code || provFolder;

          if (!byRegency.has(regCode)) {
            byRegency.set(regCode, {
              regency_code: regCode,
              regency_name: s.regency_name || shard.regency_name || null,
              province_code: provCode,
              province_name: s.province_name || shard.province_name || null,
              items: [],
            });
          }

          if (s.stage) stageSet.add(s.stage);
          if (s.accreditation) accSet.add(s.accreditation);

          byRegency.get(regCode).items.push({
            n: s.npsn,
            m: s.name,
            g: s.stage || null,
            s: s.status || null,
            a: s.accreditation || null,
            dc: s.district_code || shard.district_code || null,
            dn: s.district_name || shard.district_name || null,
            ad: s.address || null,
            pc: s.postal_code || null,
            lt: s.coordinates?.lat ?? null,
            lg: s.coordinates?.lng ?? null,
            st: s.stats?.students ?? null,
            tc: s.stats?.teachers ?? null,
          });

          const tokens = tokenizeForSearch(`${s.name || ""} ${s.district_name || ""}`);
          for (const tok of tokens) {
            let regMap = tokenToRegencies.get(tok);
            if (!regMap) {
              regMap = new Map();
              tokenToRegencies.set(tok, regMap);
            }
            regMap.set(regCode, (regMap.get(regCode) || 0) + 1);
          }
        }
      }
    }
  } catch (err) {
    if (!err || err.code !== "ENOENT") throw err;
  }

  const regencyManifest = [];
  let totalIndexedSchools = 0;

  const sortedRegEntries = Array.from(byRegency.values()).sort((a, b) =>
    compareKeys(a.regency_code, b.regency_code)
  );

  for (const bucket of sortedRegEntries) {
    bucket.items.sort((a, b) => compareKeys(a?.n, b?.n));
    await writeJsonAtomic(path.join(regencySearchDir, `${bucket.regency_code}.json`), {
      regency_code: bucket.regency_code,
      regency_name: bucket.regency_name,
      province_code: bucket.province_code,
      province_name: bucket.province_name,
      total: bucket.items.length,
      items: bucket.items,
    });
    totalIndexedSchools += bucket.items.length;
    regencyManifest.push({
      code: bucket.regency_code,
      name: bucket.regency_name,
      province_code: bucket.province_code,
      province_name: bucket.province_name,
      total: bucket.items.length,
    });
  }

  // Group token -> top 20 regencies into 2-char prefix buckets (e.g., tokens/ha.json)
  const tokenBuckets = new Map();
  for (const [token, regCountMap] of tokenToRegencies.entries()) {
    const p2 = token.slice(0, 2);
    if (!/^[a-z0-9]{2}$/.test(p2)) continue;
    const topRegs = Array.from(regCountMap.entries())
      .sort((a, b) => (b[1] - a[1]) || compareKeys(a[0], b[0]))
      .slice(0, 20)
      .map(([rCode]) => rCode);

    if (!tokenBuckets.has(p2)) tokenBuckets.set(p2, {});
    tokenBuckets.get(p2)[token] = topRegs;
  }

  let tokenShardFiles = 0;
  for (const p2 of Array.from(tokenBuckets.keys()).sort()) {
    const rawObj = tokenBuckets.get(p2);
    const mapObj = {};
    for (const tok of Object.keys(rawObj).sort()) mapObj[tok] = rawObj[tok];
    await writeJsonAtomic(path.join(tokenSearchDir, `${p2}.json`), mapObj);
    tokenShardFiles += 1;
  }

  const manifest = {
    module: "zero-backend-search",
    version: "v1",
    generated_at: generatedAt,
    totals: {
      indexed_schools: totalIndexedSchools,
      regency_shards: regencyManifest.length,
      token_shards: tokenShardFiles,
      unique_tokens: tokenToRegencies.size,
      wilayah_provinces: wilayahSearchIndex.provinces.length,
      wilayah_regencies: wilayahSearchIndex.regencies.length,
      wilayah_districts: wilayahSearchIndex.districts.length,
    },
    facets: {
      stages: Array.from(stageSet).sort(),
      statuses: ["N", "S"],
      accreditations: Array.from(accSet).sort(),
    },
    endpoints: {
      sdk_esm: "/sdk/iki-api.mjs",
      sdk_types: "/sdk/iki-api.d.ts",
      sdk_python: "/sdk/iki_api.py",
      sdk_python_legacy: "/sdk/iki-api.py",
      sdk_php: "/sdk/IkiApiClient.php",
      widgets_esm: "/widgets/iki-api-widgets.mjs",
      manifest: "/v1/search/manifest.json",
      wilayah_index: "/v1/search/wilayah.json",
      regency_shard: "/v1/search/regency/{regency_code}.json",
      token_shard: "/v1/search/tokens/{prefix2}.json",
    },
    regencies: regencyManifest,
  };

  await writeJsonAtomic(path.join(searchDir, "manifest.json"), manifest, { pretty: true });

  logger?.info(
    `Build Search Index & SDK selesai: ${totalIndexedSchools} sekolah (${regencyManifest.length} shard kab/kota, ${tokenShardFiles} shard token) + dist/sdk/iki-api.mjs`
  );

  return manifest;
}
