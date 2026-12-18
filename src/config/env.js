import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, "..", "..");

const DEFAULT_BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function parseDotEnv(content) {
  const result = {};
  const cleaned = String(content || "").replace(/^\uFEFF/, "");

  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eqIndex = normalized.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = normalized.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = normalized.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

export function loadEnvFile(envPath = path.join(ROOT_DIR, ".env"), targetEnv = process.env) {
  if (!existsSync(envPath)) return {};
  const parsed = parseDotEnv(readFileSync(envPath, "utf8"));
  for (const [key, value] of Object.entries(parsed)) {
    if (targetEnv[key] === undefined) {
      targetEnv[key] = value;
    }
  }
  return parsed;
}

function toPositiveInt(value, fallback) {
  const num = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function toNonNegativeInt(value, fallback) {
  const num = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

export function getConfig({ envPath = path.join(ROOT_DIR, ".env"), env = process.env } = {}) {
  // Objek env milik pemanggil tidak boleh dimutasi (bisa frozen atau dipakai
  // ulang lintas panggilan): .env hanya ditulis ke process.env; env kustom
  // dibaca lewat salinan gabungan dengan semantik isi-yang-kosong yang sama.
  let view = env;
  if (env === process.env) {
    loadEnvFile(envPath, env);
  } else {
    const fileVars = existsSync(envPath) ? parseDotEnv(readFileSync(envPath, "utf8")) : {};
    view = { ...fileVars };
    for (const [key, value] of Object.entries(env)) {
      if (value !== undefined) view[key] = value;
    }
  }
  // Kompatibel mundur: dukung prefix baru IKI_ dengan fallback lama NUSADATA_
  const pick = (ikiKey, legacyKey) => view[ikiKey] ?? view[legacyKey];

  // Nilai spasi-kosong ("   ") itu truthy: tanpa trim, dataDir menjadi direktori
  // bernama spasi dan URL upstream menjadi string kosong (fetch gagal samar).
  const pickText = (ikiKey, legacyKey, fallback) => {
    const trimmed = String(pick(ikiKey, legacyKey) ?? "").trim();
    return trimmed || fallback;
  };
  const dataDir = path.resolve(ROOT_DIR, pickText("IKI_DATA_DIR", "NUSADATA_DATA_DIR", "data"));
  const checkpointDir = path.resolve(ROOT_DIR, pickText("IKI_CHECKPOINT_DIR", "NUSADATA_CHECKPOINT_DIR", "checkpoints"));
  const distDir = path.resolve(ROOT_DIR, pickText("IKI_DIST_DIR", "NUSADATA_DIST_DIR", "dist"));

  const sekolahKitaUrl = pickText(
    "IKI_SEKOLAH_KITA_URL",
    "NUSADATA_SEKOLAH_KITA_URL",
    "https://sekolah.data.kemendikdasmen.go.id"
  ).replace(/\/+$/, "");

  const portalDataUrl = pickText(
    "IKI_PORTAL_DATA_URL",
    "NUSADATA_PORTAL_DATA_URL",
    "https://api.data.belajar.id/data-portal-backend"
  ).replace(/\/+$/, "");

  const rawPageSize = toPositiveInt(pick("IKI_PAGE_SIZE", "NUSADATA_PAGE_SIZE"), 100);

  return Object.freeze({
    env: pickText("IKI_ENV", "NUSADATA_ENV", "development"),
    logLevel: pickText("IKI_LOG_LEVEL", "NUSADATA_LOG_LEVEL", "info").toLowerCase(),
    http: Object.freeze({
      concurrency: toPositiveInt(pick("IKI_CONCURRENCY", "NUSADATA_CONCURRENCY"), 4),
      minDelayMs: toNonNegativeInt(pick("IKI_MIN_DELAY_MS", "NUSADATA_MIN_DELAY_MS"), 180),
      maxRetries: toNonNegativeInt(pick("IKI_MAX_RETRIES", "NUSADATA_MAX_RETRIES"), 4),
      timeoutMs: toPositiveInt(pick("IKI_TIMEOUT_MS", "NUSADATA_TIMEOUT_MS"), 20000),
      userAgent: pickText("IKI_USER_AGENT", "NUSADATA_USER_AGENT", DEFAULT_BROWSER_UA),
    }),
    sources: Object.freeze({
      sekolahKitaUrl,
      portalDataUrl,
      pageSize: Math.min(100, rawPageSize),
    }),
    paths: Object.freeze({
      root: ROOT_DIR,
      dataDir,
      rawDir: path.join(dataDir, "raw"),
      processedDir: path.join(dataDir, "processed"),
      checkpointDir,
      distDir,
    }),
  });
}
