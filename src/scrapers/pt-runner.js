import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { ensureDir, readJsonSafe, writeJsonAtomic } from "../core/fs-utils.js";
import { cleanWhitespace } from "../utils/normalizer.js";

// Seed resmi Kemdiktisaintek (tracked). Dipakai otomatis bila gateway mati
// dan pemanggil tidak memberi seed eksplisit, agar scrape tak snapshot kosong.
const DEFAULT_SEED_CSV = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "data",
  "seed",
  "universities-national.csv"
);

function parseCsvRows(content) {
  // CSV simpanan Excel diawali BOM: tanpa dikupas, header pertama
  // ("\uFEFFkode_pt") tak cocok sehingga SEMUA baris terbuang sunyi.
  const text = String(content || "").replace(/^\uFEFF/, "");
  const rows = [];
  let cur = [];
  const field = [];
  let quoted = false;
  let i = 0;
  const pushField = () => { cur.push(field.join("")); field.length = 0; };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field.push('"'); i += 2; continue; }
        quoted = false;
        i += 1;
        continue;
      }
      field.push(ch);
      i += 1;
      continue;
    }
    if (ch === '"') { quoted = true; i += 1; continue; }
    if (ch === ",") { pushField(); i += 1; continue; }
    if (ch === "\r" || ch === "\n") {
      pushField();
      if (cur.some((c) => c.trim() !== "")) rows.push(cur);
      cur = [];
      if (ch === "\r" && text[i + 1] === "\n") i += 2; else i += 1;
      continue;
    }
    field.push(ch);
    i += 1;
  }
  pushField();
  if (cur.some((c) => c.trim() !== "")) rows.push(cur);
  return rows;
}

function seedFromCsv(content) {
  const rows = parseCsvRows(content);
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => cleanWhitespace(h).toLowerCase());
  const idx = (...names) => {
    for (const n of names) {
      const at = header.indexOf(n);
      if (at !== -1) return at;
    }
    return -1;
  };
  const iCode = idx("kode_pt", "kode", "code", "npsn");
  const iName = idx("nama_pt", "nama", "name");
  const iType = idx("jenis", "type", "bentuk", "nm_bp");
  const iStatus = idx("status");
  const iAccr = idx("akreditasi", "accreditation");
  const iAddr = idx("alamat", "address", "jln");
  const iProv = idx("provinsi", "province_name", "province");
  const iReg = idx("kab_kota", "kabupaten_kota", "regency_name", "regency");
  const iWeb = idx("website");
  const cell = (cols, at) => (at === -1 ? "" : cleanWhitespace(cols[at] || ""));
  const out = [];
  for (const cols of rows.slice(1)) {
    const code = cell(cols, iCode);
    const name = cell(cols, iName);
    if (!code || !name) continue;
    out.push({
      code,
      name,
      name_raw: name,
      type: cell(cols, iType) || null,
      status: cell(cols, iStatus).toUpperCase() || null,
      accreditation: cell(cols, iAccr).toUpperCase() || null,
      address: cell(cols, iAddr) || null,
      province_name: cell(cols, iProv) || null,
      regency_name: cell(cols, iReg) || null,
      website: cell(cols, iWeb) || null,
      source: { provider: "pddikti-seed-csv", enriched: false },
    });
  }
  return out;
}

export class UniversitiesScraperRunner {
  constructor({ adapter = null, checkpoints, rawDir, logger = null, jobName = "pt-pddikti-2027" } = {}) {
    if (!checkpoints || !rawDir) {
      throw new Error("checkpoints dan rawDir wajib diisi untuk UniversitiesScraperRunner.");
    }
    this.adapter = adapter;
    this.checkpoints = checkpoints;
    this.rawDir = rawDir;
    this.logger = logger;
    this.jobName = jobName;
  }

  getUniversitiesRawDir() {
    return path.join(this.rawDir, "universities");
  }

  async run({ keyword = "universitas", fresh = false, seedCsvPath = null } = {}) {
    const outDir = this.getUniversitiesRawDir();
    await ensureDir(outDir);
    if (fresh) {
      await this.checkpoints.reset(this.jobName);
    }
    await this.checkpoints.markStarted(this.jobName, { provider: "pddikti-kemdiktisaintek" });

    const { readFile } = await import("node:fs/promises");
    const loadSeed = async (csvPath, label) => {
      let content = null;
      try {
        content = await readFile(csvPath, "utf8");
      } catch (err) {
        if (err && err.code === "ENOENT") {
          throw new Error(`Seed CSV tidak ditemukan: ${csvPath} (${label}).`);
        }
        throw err;
      }
      const parsed = seedFromCsv(content);
      if (parsed.length === 0) {
        throw new Error(`Seed CSV kosong/tidak terbaca: ${csvPath} (${label}).`);
      }
      this.logger?.info(`Seed CSV: ${parsed.length} kampus dari ${csvPath} (${label}).`);
      return parsed;
    };

    let rows = [];
    let origin = "none";
    if (seedCsvPath) {
      rows = await loadSeed(seedCsvPath, "eksplisit");
      origin = "seed-csv";
    } else if (this.adapter) {
      try {
        rows = await this.adapter.searchUniversities(keyword, { limit: 5000 });
        origin = "gateway-api";
        // Gateway hanya pencarian keyword (bukan sensus): hasilnya sampel yang
        // tak boleh memusnahkan snapshot nasional bila ternyata lebih kecil.
        const snapPath = path.join(outDir, "universities-national.json");
        // Snapshot lama korup bukan alasan membuang hasil gateway segar.
        let existing = null;
        try {
          existing = await readJsonSafe(snapPath, null);
        } catch {
          this.logger?.warn(`Snapshot lama korup, diabaikan: ${snapPath}.`);
          existing = null;
        }
        const existingCount = Array.isArray(existing?.data) ? existing.data.length : 0;
        let seedRows = null;
        if (existsSync(DEFAULT_SEED_CSV)) {
          seedRows = seedFromCsv(await readFile(DEFAULT_SEED_CSV, "utf8"));
        }
        const seedCount = seedRows ? seedRows.length : 0;
        if (rows.length < existingCount && existingCount >= seedCount) {
          this.logger?.warn(`Gateway hanya ${rows.length} kampus < snapshot ${existingCount}: snapshot dipertahankan.`);
          rows = existing.data;
          origin = existing.origin || "snapshot-pertahankan";
        } else if (rows.length < seedCount) {
          this.logger?.warn(`Gateway hanya ${rows.length} kampus < seed ${seedCount}: pakai seed resmi.`);
          rows = seedRows;
          origin = "seed-csv-default";
        }
      } catch (err) {
        if (existsSync(DEFAULT_SEED_CSV)) {
          rows = await loadSeed(DEFAULT_SEED_CSV, "fallback gateway mati");
          origin = "seed-csv-default";
        } else {
          this.logger?.warn(`Scrape gateway gagal (${err.message}). Tulis snapshot kosong + instruksi seed.`);
          rows = [];
          origin = `gateway-${err.code || "error"}`;
        }
      }
    } else if (existsSync(DEFAULT_SEED_CSV)) {
      rows = await loadSeed(DEFAULT_SEED_CSV, "tanpa adapter");
      origin = "seed-csv-default";
    }

    const byCode = new Map();
    for (const r of rows) {
      if (!r?.code || byCode.has(r.code)) continue;
      byCode.set(r.code, r);
    }
    const list = Array.from(byCode.values()).sort((a, b) => a.code.localeCompare(b.code));
    const scrapedAt = new Date().toISOString();
    await writeJsonAtomic(path.join(outDir, "universities-national.json"), {
      scraped_at: scrapedAt,
      origin,
      total: list.length,
      data: list,
    }, { pretty: true });

    await this.checkpoints.markKeyDone(this.jobName, "universities-national");
    const state = await this.checkpoints.markCompleted(this.jobName);
    return { total: list.length, origin, checkpointStatus: state.status, scrapedAt };
  }
}

export { seedFromCsv };
