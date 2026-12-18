import { readJsonSafe } from "../core/fs-utils.js";

// Baca JSON turunan (shard dist, katalog, baseline, changelog, seed override)
// yang boleh korup: JSON rusak (SyntaxError) kembali ke fallback + peringatan,
// bukan crash yang membunuh build nasional. File hilang tetap fallback via
// readJsonSafe. Error sistem lain (EACCES, ENOTDIR) diteruskan agar gagal keras.
export async function readJsonLenient(filePath, fallback = null, logger = null) {
  try {
    return await readJsonSafe(filePath, fallback);
  } catch (err) {
    if (err instanceof SyntaxError) {
      logger?.warn?.(`Lewati JSON rusak: ${filePath} (${err.message})`);
      return fallback;
    }
    throw err;
  }
}

// Koersi angka ketat untuk stats/koordinat lintas builder: number finite dipakai
// langsung, string berbentuk angka JSON ("123", "-6.38") dikoersi, sisanya null.
// Format lokal ambigu ("1,5"), string kosong, NaN/Infinity ditolak agar total
// analitik dan tile GPS tidak salah hitung diam-diam.
export function toFiniteNumber(val) {
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "string" && /^-?\d+(\.\d+)?$/.test(val.trim())) {
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
