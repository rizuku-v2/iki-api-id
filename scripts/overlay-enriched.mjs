// Overlay enrich → scrape segar TANPA menimpa: field enrich (GPS, foto, stats, …)
// disalin hanya bila nilai segar masih null. Sekolah baru upstream tetap ada,
// sekolah yang hilang upstream tetap hilang. Mencegah tarball enrich basi
// menghapus hasil scrape segar (kasus: Jakpus/Pangkep/Halut 2026-12-17).
import { readdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Field yang hanya diisi jalur enrich (mergeFullDetailIntoSchool). Nilai segar
// selalu menang; enrich hanya mengisi kekosongan.
const ENRICH_FIELDS = [
  "accreditation", "address", "rt", "rw", "hamlet", "postal_code",
  "coordinates", "photo_url", "photos", "contact", "foundation",
  "curriculum", "schedule", "infrastructure", "stats", "source",
];

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

// Kembalikan jumlah field yang terisi.
export function mergeEnrichedSchool(fresh, enriched) {
  let filled = 0;
  for (const f of ENRICH_FIELDS) {
    const ev = enriched?.[f];
    if (ev === null || ev === undefined) continue;
    const fv = fresh?.[f];
    if (fv === null || fv === undefined) {
      fresh[f] = ev;
      filled += 1;
    } else if (isPlainObject(fv) && isPlainObject(ev)) {
      for (const [k, v] of Object.entries(ev)) {
        if ((fv[k] === null || fv[k] === undefined) && v !== null && v !== undefined) {
          fv[k] = v;
          filled += 1;
        }
      }
    }
  }
  return filled;
}

export function overlayEnriched({ freshDir, enrichedDir, write = true } = {}) {
  const stats = { files: 0, matched: 0, fieldsFilled: 0, freshOnly: 0, enrichedOnly: 0 };
  const freshFiles = readdirSync(freshDir).filter((f) => f.endsWith(".json")).sort();
  for (const file of freshFiles) {
    const freshPath = path.join(freshDir, file);
    const enrichedPath = path.join(enrichedDir, file);
    let freshDoc;
    try {
      freshDoc = JSON.parse(readFileSync(freshPath, "utf8"));
    } catch (err) {
      throw new Error(`File segar rusak, overlay dibatalkan: ${file} (${err.message})`);
    }
    // JSON valid tapi bukan objek (mis. "null") dulu lolos lalu crash
    // TypeError di freshDoc.schools: gagalkan eksplisit dengan nama file.
    if (!freshDoc || typeof freshDoc !== "object") {
      throw new Error(`File segar rusak, overlay dibatalkan: ${file} (dokumen bukan objek sekolah)`);
    }
    if (!Array.isArray(freshDoc.schools)) continue;
    let enrichedDoc = null;
    try {
      enrichedDoc = JSON.parse(readFileSync(enrichedPath, "utf8"));
    } catch {
      stats.freshOnly += freshDoc.schools.length;
      continue;
    }
    if (!enrichedDoc || !Array.isArray(enrichedDoc.schools)) {
      stats.freshOnly += freshDoc.schools.length;
      continue;
    }
    stats.files += 1;
    const byNpsn = new Map();
    for (const s of enrichedDoc.schools) {
      if (!s || typeof s !== "object" || s.npsn == null) continue;
      if (!byNpsn.has(s.npsn)) byNpsn.set(s.npsn, s);
    }
    const freshNpsn = new Set();
    for (const s of freshDoc.schools) {
      if (!s || typeof s !== "object" || s.npsn == null) {
        stats.freshOnly += 1;
        continue;
      }
      freshNpsn.add(s.npsn);
      const e = byNpsn.get(s.npsn);
      if (!e) {
        stats.freshOnly += 1;
        continue;
      }
      stats.matched += 1;
      const filled = mergeEnrichedSchool(s, e);
      stats.fieldsFilled += filled;
      // Sekolah yang menerima field enrich kini valid berlabel enriched
      // (penting untuk counter katalog + skip enrich ulang).
      if (filled > 0 && e?.source?.enriched) {
        s.source = {
          ...(s.source && typeof s.source === "object" ? s.source : {}),
          enriched: true,
          enriched_at: e.source.enriched_at || new Date().toISOString(),
        };
      }
    }
    for (const npsn of byNpsn.keys()) {
      if (!freshNpsn.has(npsn)) stats.enrichedOnly += 1;
    }
    freshDoc.enriched_overlay = {
      applied_at: new Date().toISOString(),
      enriched_source: enrichedDoc.scraped_at || enrichedDoc.source || null,
    };
    if (write) {
      // Tulis atomik: crash di tengah tulis tak boleh menghancurkan raw.
      const tmpPath = `${freshPath}.${process.pid}.tmp`;
      try {
        writeFileSync(tmpPath, JSON.stringify(freshDoc));
        renameSync(tmpPath, freshPath);
      } catch (err) {
        try { unlinkSync(tmpPath); } catch { /* abaikan */ }
        throw err;
      }
    }
  }
  return stats;
}

// fileURLToPath wajib: URL.pathname mentah (/C:/...) tidak cocok dengan argv (C:\...)
// di Windows sehingga CLI diam-diam tidak jalan (exit 0 tanpa kerja).
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const USAGE = "Pakai: node scripts/overlay-enriched.mjs --fresh <dir-regencies-segar> --enriched <dir-regencies-enrich>";
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`${USAGE}\nKode keluar: 0 sukses, 1 error runtime, 2 salah pakai.`);
    process.exit(0);
  }
  // Ketat berurutan: get() lama memakan flag berikut sebagai nilai
  // (--fresh --enriched X dibaca freshDir="--enriched") lalu crash ENOENT samar.
  let freshDir = null;
  let enrichedDir = null;
  let bad = null;
  for (let i = 0; i < args.length; i += 1) {
    const t = args[i];
    const v = args[i + 1];
    if ((t === "--fresh" || t === "--enriched") && v !== undefined && !v.startsWith("--")) {
      if (t === "--fresh") freshDir = v;
      else enrichedDir = v;
      i += 1;
    } else {
      bad = t;
      break;
    }
  }
  if (bad || !freshDir || !enrichedDir) {
    if (bad) console.error(`Argumen salah: ${bad}`);
    console.error(USAGE);
    process.exit(2);
  }
  try {
    const stats = overlayEnriched({ freshDir, enrichedDir });
    console.log(`Overlay enrich: ${stats.files} file, ${stats.matched} sekolah cocok, ${stats.freshOnly} hanya-segar (dipertahankan), ~${stats.enrichedOnly} hanya-enrich (dilewati, sudah hilang upstream).`);
  } catch (err) {
    console.error(`Gagal: ${err.message}`);
    process.exit(1);
  }
}
