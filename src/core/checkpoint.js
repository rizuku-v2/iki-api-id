import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { ensureDir, readJsonSafe, writeJsonAtomic } from "./fs-utils.js";

// failedKeys[itemKey] = ... dengan itemKey "__proto__" menukar prototipe objek
// (bukan own-prop): kunci hilang dari Object.keys/save JSON dan pembacaan
// berikutnya mengambil dari prototipe. Tulis via defineProperty agar selalu own-prop.
function setFailedKey(failedKeys, itemKey, entry) {
  Object.defineProperty(failedKeys, itemKey, {
    value: entry,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function getFailedEntry(failedKeys, itemKey) {
  if (Object.prototype.hasOwnProperty.call(failedKeys, itemKey)) {
    const prev = failedKeys[itemKey];
    if (prev && typeof prev === "object") return prev;
  }
  return { attempts: 0 };
}

function toFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function sanitizeJobName(jobName) {
  const cleaned = String(jobName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-");
  if (!cleaned) {
    throw new Error(`Nama job checkpoint tidak valid: ${JSON.stringify(String(jobName ?? ""))}.`);
  }
  return cleaned;
}

export class CheckpointManager {
  constructor(baseDir) {
    if (!baseDir) {
      throw new Error("baseDir wajib diisi untuk CheckpointManager.");
    }
    this.baseDir = baseDir;
    this.locks = new Map();
  }

  async withLock(jobName, fn) {
    const key = sanitizeJobName(jobName);
    const prev = this.locks.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => gate);
    this.locks.set(key, tail);

    await prev;
    try {
      return await fn(key);
    } finally {
      release();
      if (this.locks.get(key) === tail) {
        this.locks.delete(key);
      }
    }
  }

  getFilePath(jobName) {
    return path.join(this.baseDir, `${sanitizeJobName(jobName)}.checkpoint.json`);
  }

  async loadUnlocked(cleanJobName) {
    const filePath = path.join(this.baseDir, `${cleanJobName}.checkpoint.json`);
    // Checkpoint korup (tulis separuh, edit-tangan salah) tidak boleh membunuh
    // resume: mulai dari state segar agar scrape bisa jalan lagi.
    let data = null;
    try {
      data = await readJsonSafe(filePath, null);
    } catch {
      data = null;
    }
    // Checkpoint edit-tangan/parsial ({}) dinormalisasi: tanpa ini markKeyDone
    // crash TypeError samar (stats/completedKeys undefined).
    const d = data && typeof data === "object" ? data : {};
    return {
      job: cleanJobName,
      version: 1,
      status: "idle",
      startedAt: null,
      updatedAt: null,
      completedKeys: [],
      failedKeys: {},
      cursor: null,
      stats: {
        processed: 0,
        succeeded: 0,
        failed: 0,
      },
      meta: {},
      ...d,
      job: cleanJobName,
      completedKeys: Array.isArray(d.completedKeys) ? d.completedKeys : [],
      failedKeys: d.failedKeys && typeof d.failedKeys === "object" ? d.failedKeys : {},
      stats: {
        processed: 0,
        succeeded: 0,
        failed: 0,
        ...(d.stats && typeof d.stats === "object" ? d.stats : {}),
        // Kunci angka dinormalisasi ulang: "abc" edit-tangan + 1 = "abc1"
        // (concat string korup) tanpa pagar ini.
        processed: toFiniteNumber(d.stats?.processed),
        succeeded: toFiniteNumber(d.stats?.succeeded),
        failed: toFiniteNumber(d.stats?.failed),
      },
      meta: d.meta && typeof d.meta === "object" ? d.meta : {},
    };
  }

  async saveUnlocked(cleanJobName, state) {
    await ensureDir(this.baseDir);
    const filePath = path.join(this.baseDir, `${cleanJobName}.checkpoint.json`);
    const payload = {
      ...state,
      job: cleanJobName,
      updatedAt: new Date().toISOString(),
    };
    await writeJsonAtomic(filePath, payload, { pretty: true });
    return payload;
  }

  async load(jobName) {
    return this.withLock(jobName, (key) => this.loadUnlocked(key));
  }

  async save(jobName, state) {
    return this.withLock(jobName, (key) => this.saveUnlocked(key, state));
  }

  async markStarted(jobName, meta = {}) {
    return this.withLock(jobName, async (key) => {
      const current = await this.loadUnlocked(key);
      return this.saveUnlocked(key, {
        ...current,
        status: "running",
        startedAt: current.startedAt || new Date().toISOString(),
        meta: { ...current.meta, ...meta },
      });
    });
  }

  async markKeyDone(jobName, itemKey, extraStats = {}) {
    return this.withLock(jobName, async (key) => {
      const current = await this.loadUnlocked(key);
      const completed = new Set(current.completedKeys);
      const isNew = !completed.has(itemKey);
      completed.add(itemKey);
      delete current.failedKeys[itemKey];

      return this.saveUnlocked(key, {
        ...current,
        completedKeys: Array.from(completed),
        stats: {
          ...current.stats,
          ...extraStats,
          processed: current.stats.processed + (isNew ? 1 : 0),
          succeeded: completed.size,
          failed: Object.keys(current.failedKeys).length,
        },
      });
    });
  }

  async markKeyFailed(jobName, itemKey, errorMessage) {
    return this.withLock(jobName, async (key) => {
      const current = await this.loadUnlocked(key);
      const prev = getFailedEntry(current.failedKeys, itemKey);
      setFailedKey(current.failedKeys, itemKey, {
        attempts: (Number.isFinite(prev.attempts) ? prev.attempts : 0) + 1,
        lastError: String(errorMessage || "Unknown error"),
        failedAt: new Date().toISOString(),
      });

      return this.saveUnlocked(key, {
        ...current,
        stats: {
          ...current.stats,
          failed: Object.keys(current.failedKeys).length,
        },
      });
    });
  }

  async markCompleted(jobName, { partial = false } = {}) {
    return this.withLock(jobName, async (key) => {
      const current = await this.loadUnlocked(key);
      const hasErrors = Object.keys(current.failedKeys).length > 0;
      const status = partial
        ? hasErrors
          ? "partial_with_errors"
          : "partial"
        : hasErrors
          ? "completed_with_errors"
          : "completed";
      return this.saveUnlocked(key, {
        ...current,
        status,
      });
    });
  }

  async reset(jobName) {
    return this.withLock(jobName, async (key) => {
      const filePath = path.join(this.baseDir, `${key}.checkpoint.json`);
      await rm(filePath, { force: true });
    });
  }

  async listJobs() {
    try {
      const entries = await readdir(this.baseDir);
      const jobs = [];
      for (const file of entries.sort()) {
        if (!file.endsWith(".checkpoint.json")) continue;
        // Satu file korup tidak boleh menggagalkan daftar seluruh job.
        try {
          const state = await readJsonSafe(path.join(this.baseDir, file), null);
          if (state) jobs.push(state);
        } catch {
          continue;
        }
      }
      return jobs;
    } catch (err) {
      if (err && err.code === "ENOENT") return [];
      throw err;
    }
  }
}
