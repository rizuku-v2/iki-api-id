import path from "node:path";
import { ensureDir, readJsonSafe, writeJsonAtomic } from "../core/fs-utils.js";
import { cleanWhitespace } from "../utils/normalizer.js";

function seedFromCsv(content) {
  const lines = String(content || "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const header = lines[0].split(",").map((h) => cleanWhitespace(h).toLowerCase());
  const idx = (name) => header.indexOf(name);
  const out = [];
  for (const line of lines.slice(1)) {
    const cols = line.split(",").map((c) => cleanWhitespace(c).replace(/^"|"$/g, ""));
    const code = cols[idx("kode_pt")] || cols[idx("kode")] || "";
    const name = cols[idx("nama_pt")] || cols[idx("nama")] || "";
    if (!code || !name) continue;
    out.push({
      code,
      name,
      name_raw: name,
      type: cols[idx("jenis")] || null,
      status: (cols[idx("status")] || "").toUpperCase() || null,
      accreditation: (cols[idx("akreditasi")] || "").toUpperCase() || null,
      address: cols[idx("alamat")] || null,
      province_name: cols[idx("provinsi")] || null,
      regency_name: cols[idx("kab_kota")] || cols[idx("kabupaten_kota")] || null,
      website: cols[idx("website")] || null,
      source: { provider: "pddikti-seed-csv", enriched: false },
    });
  }
  return out;
}

export class UniversitiesScraperRunner {
  constructor({ adapter = null, checkpoints, rawDir, logger = null, jobName = "pt-pddikti-2026" } = {}) {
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

    let rows = [];
    let origin = "none";
    if (seedCsvPath) {
      const { readFile } = await import("node:fs/promises");
      const content = await readFile(seedCsvPath, "utf8");
      rows = seedFromCsv(content);
      origin = "seed-csv";
      this.logger?.info(`Seed CSV: ${rows.length} kampus dari ${seedCsvPath}.`);
    } else if (this.adapter) {
      try {
        rows = await this.adapter.searchUniversities(keyword, { limit: 5000 });
        origin = "gateway-api";
      } catch (err) {
        this.logger?.warn(`Scrape gateway gagal (${err.message}). Tulis snapshot kosong + instruksi seed.`);
        rows = [];
        origin = `gateway-${err.code || "error"}`;
      }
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
