import path from "node:path";
import { ensureDir, readJsonSafe, writeJsonAtomic } from "../core/fs-utils.js";
import { cleanWhitespace, normalizeWilayahName } from "../utils/normalizer.js";

const SOURCE_BASE = "https://raw.githubusercontent.com/edwardsamuel/Wilayah-Administratif-Indonesia/master/csv";
const FILES = ["provinces.csv", "regencies.csv", "districts.csv", "villages.csv"];
const ATTRIBUTION = "Edward Samuel Pasaribu (MIT) via edwardsamuel/Wilayah-Administratif-Indonesia";

function parseCsv(text) {
  const rows = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        quoted = !quoted;
      } else if (ch === "," && !quoted) {
        cols.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    rows.push(cols.map((c) => cleanWhitespace(c).replace(/^"|"$/g, "")));
  }
  return rows;
}

export function shortKecamatanName(name) {
  return normalizeWilayahName(name)
    .replace(/^Kec\.?\s+/i, "")
    .trim();
}

export function matchDistrictName(dapodikName, dagriName) {
  const squish = (s) => shortKecamatanName(s).toLowerCase().replace(/[^a-z0-9]/g, "");
  const a = squish(dapodikName);
  const b = squish(dagriName);
  return a.length > 0 && a === b;
}

export class VillagesScraperRunner {
  constructor({ httpClient = null, checkpoints, rawDir, logger = null, jobName = "wilayah-villages-2026", sourceBase = SOURCE_BASE } = {}) {
    if (!checkpoints || !rawDir) {
      throw new Error("checkpoints dan rawDir wajib diisi untuk VillagesScraperRunner.");
    }
    this.httpClient = httpClient;
    this.checkpoints = checkpoints;
    this.rawDir = rawDir;
    this.logger = logger;
    this.jobName = jobName;
    this.sourceBase = String(sourceBase).replace(/\/+$/, "");
  }

  getVillagesRawDir() {
    return path.join(this.rawDir, "wilayah-villages");
  }

  async run({ fresh = false } = {}) {
    const outDir = this.getVillagesRawDir();
    await ensureDir(outDir);
    if (fresh) {
      await this.checkpoints.reset(this.jobName);
    }
    await this.checkpoints.markStarted(this.jobName, { provider: "edwardsamuel-wilayah-csv-mit" });

    if (!this.httpClient) {
      throw new Error("httpClient wajib diisi untuk unduh CSV desa. Sediakan seed manual bila offline.");
    }

    const tables = {};
    for (const file of FILES) {
      const text = await this.httpClient.getText(`${this.sourceBase}/${file}`, {});
      tables[file] = parseCsv(text);
      this.logger?.info(`Unduh ${file}: ${tables[file].length} baris.`);
    }

    // Tolak baris header CSV bila upstream menambahkannya suatu saat (code/name bukan kode valid).
    const isDataRow = (r) => r.code && r.name && !/^(code|kode)$/i.test(r.code);
    const provinces = tables["provinces.csv"].map(([code, name]) => ({ code, name: normalizeWilayahName(name) })).filter(isDataRow);
    const regencies = tables["regencies.csv"].map(([code, provCode, name]) => ({ code, province_code: provCode, name: normalizeWilayahName(name) })).filter(isDataRow);
    const districts = tables["districts.csv"].map(([code, regCode, name]) => ({ code, regency_code: regCode, name: normalizeWilayahName(name), name_short: shortKecamatanName(name) })).filter(isDataRow);
    const villages = tables["villages.csv"].map(([code, distCode, name]) => ({ code, district_code: distCode, name: normalizeWilayahName(name) })).filter(isDataRow);

    const scrapedAt = new Date().toISOString();
    await writeJsonAtomic(path.join(outDir, "villages-national.json"), {
      scraped_at: scrapedAt,
      source: "edwardsamuel/Wilayah-Administratif-Indonesia (MIT)",
      attribution: ATTRIBUTION,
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
      checkpointStatus: state.status,
      scrapedAt,
    };
  }
}

export { parseCsv, ATTRIBUTION };
