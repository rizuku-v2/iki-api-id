import path from "node:path";
import { ensureDir, readJsonSafe, writeJsonAtomic } from "../core/fs-utils.js";
import { cleanWhitespace, normalizeWilayahName, squishName, stripDistrictPrefix } from "../utils/normalizer.js";

const SOURCE_BASE = "https://raw.githubusercontent.com/edwardsamuel/Wilayah-Administratif-Indonesia/master/csv";
const FILES = ["provinces.csv", "regencies.csv", "districts.csv", "villages.csv"];
const ATTRIBUTION = "Edward Samuel Pasaribu (MIT) via edwardsamuel/Wilayah-Administratif-Indonesia";
// Sumber primer (Kepmendagri 300.2.2-2430/2025: 38 prov, 514 kab/kota, 7.285 kec, 83.762 desa).
const CAHYADSN_SQL_URL = "https://raw.githubusercontent.com/cahyadsn/wilayah/master/db/wilayah.sql";
const CAHYADSN_SOURCE = "cahyadsn/wilayah db/wilayah.sql (MIT, Kepmendagri 300.2.2-2430/2025)";
const CAHYADSN_ATTRIBUTION = "cahyadsn/wilayah (MIT) + Kepmendagri 300.2.2-2430/2025";

function parseCsv(text) {
  const rows = [];
  const clean = String(text || "").replace(/^\uFEFF/, "");
  for (const line of clean.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = [];
    // Akumulasi larik: `cur += ch` per karakter itu O(n^2) sehingga satu baris
    // hostile 10MB menggantung parser; push+join tetap linear.
    const cur = [];
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur.push('"');
          i += 1;
        } else {
          quoted = !quoted;
        }
      } else if (ch === "," && !quoted) {
        cols.push(cur.join(""));
        cur.length = 0;
      } else {
        cur.push(ch);
      }
    }
    cols.push(cur.join(""));
    rows.push(cols.map((c) => cleanWhitespace(c).replace(/^"|"$/g, "")));
  }
  return rows;
}

export function shortKecamatanName(name) {
  return stripDistrictPrefix(normalizeWilayahName(name));
}

export function matchDistrictName(dapodikName, dagriName) {
  const a = squishName(dapodikName);
  const b = squishName(dagriName);
  return a.length > 0 && a === b;
}

// Parser dump MySQL satu-tabel `wilayah(kode, nama)` milik cahyadsn.
// Kode bertitik: 11 (prov) | 11.01 (kab) | 11.01.01 (kec) | 11.01.01.2001 (desa).
// Apostrof MySQL ('') dikembalikan jadi '. Baris malformasi dilewati + dihitung.
export function parseCahyadsnSql(text) {
  const provinces = [];
  const regencies = [];
  const districts = [];
  const villages = [];
  let skipped = 0;
  const tupleRe = /\('([0-9.]+)','((?:[^']|'')+)'\)/g;
  let m;
  while ((m = tupleRe.exec(String(text || ""))) !== null) {
    const dotted = m[1];
    const name = normalizeWilayahName(m[2].replace(/''/g, "'"));
    const parts = dotted.split(".");
    if (parts.some((p) => !/^\d+$/.test(p)) || !name) {
      skipped += 1;
      continue;
    }
    const digits = parts.join("");
    if (parts.length === 1 && digits.length === 2) {
      provinces.push({ code: digits, name });
    } else if (parts.length === 2 && digits.length === 4) {
      regencies.push({ code: digits, province_code: parts[0], name });
    } else if (parts.length === 3 && digits.length === 6) {
      districts.push({ code: digits, regency_code: digits.slice(0, 4), name, name_short: stripDistrictPrefix(name) });
    } else if (parts.length === 4 && digits.length === 10) {
      villages.push({ code: digits, district_code: digits.slice(0, 6), name });
    } else {
      skipped += 1;
    }
  }
  return { provinces, regencies, districts, villages, skipped };
}

export class VillagesScraperRunner {
  constructor({ httpClient = null, checkpoints, rawDir, logger = null, jobName = "wilayah-villages-2027", sourceBase = SOURCE_BASE, source = "cahyadsn" } = {}) {
    if (!checkpoints || !rawDir) {
      throw new Error("checkpoints dan rawDir wajib diisi untuk VillagesScraperRunner.");
    }
    this.httpClient = httpClient;
    this.checkpoints = checkpoints;
    this.rawDir = rawDir;
    this.logger = logger;
    this.jobName = jobName;
    this.sourceBase = String(sourceBase).replace(/\/+$/, "");
    this.source = source;
  }

  getVillagesRawDir() {
    return path.join(this.rawDir, "wilayah-villages");
  }

  async run({ fresh = false, source = null, minVillages = 80000 } = {}) {
    const useSource = source || this.source || "cahyadsn";
    if (!["cahyadsn", "edwardsamuel"].includes(useSource)) {
      throw new Error(`Sumber desa tidak dikenal: ${useSource} (pilih cahyadsn|edwardsamuel).`);
    }
    // Validasi dulu sebelum menyentuh checkpoint: run yang pasti gagal tidak
    // boleh menghapus progres lama (fresh) atau menandai started.
    if (!this.httpClient) {
      throw new Error("httpClient wajib diisi untuk unduh seed desa. Sediakan seed manual bila offline.");
    }
    const rawMin = typeof minVillages === "string" && minVillages.trim() !== "" ? Number(minVillages) : minVillages;
    const safeMinVillages =
      typeof rawMin === "number" && Number.isFinite(rawMin) && rawMin >= 0
        ? Math.floor(rawMin)
        : 80000;
    const outDir = this.getVillagesRawDir();
    await ensureDir(outDir);
    if (fresh) {
      await this.checkpoints.reset(this.jobName);
    }
    await this.checkpoints.markStarted(this.jobName, { provider: `villages-${useSource}` });

    let provinces;
    let regencies;
    let districts;
    let villages;
    let origin;
    let attribution;
    if (useSource === "cahyadsn") {
      const sql = await this.httpClient.getText(CAHYADSN_SQL_URL, {});
      const parsed = parseCahyadsnSql(sql);
      if (parsed.villages.length < safeMinVillages) {
        throw new Error(`Seed cahyadsn tampak rusak: hanya ${parsed.villages.length} desa (batas minimal ${safeMinVillages.toLocaleString("id-ID")}).`);
      }
      if (parsed.skipped > 0) this.logger?.warn(`Seed cahyadsn: ${parsed.skipped} baris malformasi dilewati.`);
      provinces = parsed.provinces;
      regencies = parsed.regencies;
      districts = parsed.districts;
      villages = parsed.villages;
      origin = CAHYADSN_SOURCE;
      attribution = CAHYADSN_ATTRIBUTION;
      this.logger?.info(`Unduh cahyadsn wilayah.sql: ${villages.length} desa.`);
    } else {
      const tables = {};
      for (const file of FILES) {
        const text = await this.httpClient.getText(`${this.sourceBase}/${file}`, {});
        tables[file] = parseCsv(text);
        this.logger?.info(`Unduh ${file}: ${tables[file].length} baris.`);
      }

      // Tolak baris header CSV bila upstream menambahkannya suatu saat (code/name bukan kode valid).
      const isDataRow = (r) => r.code && r.name && !/^(code|kode)$/i.test(r.code);
      provinces = tables["provinces.csv"].map(([code, name]) => ({ code, name: normalizeWilayahName(name) })).filter(isDataRow);
      regencies = tables["regencies.csv"].map(([code, provCode, name]) => ({ code, province_code: provCode, name: normalizeWilayahName(name) })).filter(isDataRow);
      districts = tables["districts.csv"].map(([code, regCode, name]) => ({ code, regency_code: regCode, name: normalizeWilayahName(name), name_short: shortKecamatanName(name) })).filter(isDataRow);
      villages = tables["villages.csv"].map(([code, distCode, name]) => ({ code, district_code: distCode, name: normalizeWilayahName(name) })).filter(isDataRow);
      if (villages.length < safeMinVillages) {
        throw new Error(`Seed edwardsamuel tampak rusak: hanya ${villages.length} desa (batas minimal ${safeMinVillages.toLocaleString("id-ID")}).`);
      }
      origin = "edwardsamuel/Wilayah-Administratif-Indonesia (MIT)";
      attribution = ATTRIBUTION;
    }

    const scrapedAt = new Date().toISOString();
    await writeJsonAtomic(path.join(outDir, "villages-national.json"), {
      scraped_at: scrapedAt,
      source: origin,
      attribution,
      totals: { provinces: provinces.length, regencies: regencies.length, districts: districts.length, villages: villages.length },
      provinces,
      regencies,
      districts,
      villages,
    }, {});

    await this.checkpoints.markKeyDone(this.jobName, "villages-national");
    const state = await this.checkpoints.markCompleted(this.jobName);
    return {
      provincesCount: provinces.length,
      regenciesCount: regencies.length,
      districtsCount: districts.length,
      villagesCount: villages.length,
      source: origin,
      checkpointStatus: state.status,
      scrapedAt,
    };
  }
}

export { parseCsv, ATTRIBUTION, CAHYADSN_SQL_URL, CAHYADSN_SOURCE };
