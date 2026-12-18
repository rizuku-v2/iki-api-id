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

// Komparator kunci antar-builder: urutan unit-kode (seperti Array.prototype.sort
// bawaan), deterministik antar mesin/versi ICU. String.prototype.localeCompare
// tanpa locale mengikuti collation runtime sehingga byte shard/index bisa beda
// antar OS; semua sort kunci publik (NPSN, kode wilayah, token) wajib pakai ini.
export function compareKeys(a, b) {
  const x = String(a ?? "");
  const y = String(b ?? "");
  return x < y ? -1 : x > y ? 1 : 0;
}

// Stempel build deterministik: tanpa env ini sama persis dengan
// new Date().toISOString(). Bila IKI_BUILD_TIME (ISO) atau SOURCE_DATE_EPOCH
// (detik unix) diset dan valid, nilai tetap itu dipakai sehingga build 2x
// dari raw sama menghasilkan byte identik (reproducible build, uji r19).
export function buildTimestamp() {
  const iki = process.env.IKI_BUILD_TIME;
  if (iki) {
    const d = new Date(String(iki));
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const epoch = process.env.SOURCE_DATE_EPOCH;
  if (epoch !== undefined && epoch !== null && String(epoch).trim() !== "") {
    const n = Number(String(epoch).trim());
    if (Number.isFinite(n)) {
      const d = new Date(n * 1000);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
  }
  return new Date().toISOString();
}
