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
