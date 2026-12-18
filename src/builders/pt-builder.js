import { rm } from "node:fs/promises";
import path from "node:path";
import { ensureDir, readJsonSafe, writeJsonAtomic } from "../core/fs-utils.js";
import { buildTimestamp, compareKeys } from "./read-lenient.js";
import { cleanWhitespace } from "../utils/normalizer.js";

function safeCode(val, fallback = "00") {
  const cleaned = String(val ?? "").replace(/[^A-Za-z0-9_-]+/g, "");
  if (!cleaned) return fallback;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) return `${cleaned}_`;
  return cleaned;
}

export async function buildUniversitiesStaticApi({ rawDir, distDir, clean = true, logger = null } = {}) {
  if (!rawDir || !distDir) {
    throw new Error("rawDir dan distDir wajib diisi untuk buildUniversitiesStaticApi.");
  }
  const payload = await readJsonSafe(path.join(rawDir, "universities", "universities-national.json"), null);
  if (!Array.isArray(payload?.data)) {
    throw new Error(`Data PT belum ada atau bentuk salah (data harus array). Jalankan 'npm run scrape:universities' atau sediakan seed CSV dulu.`);
  }

  const v1Dir = path.join(distDir, "v1");
  const outDir = path.join(v1Dir, "universities");
  if (clean) {
    await rm(outDir, { recursive: true, force: true });
  }
  await ensureDir(path.join(outDir, "by-province"));

  const byProv = new Map();
  const items = [];
  const seenCodes = new Set();
  let invalidSkipped = 0;
  let duplicateSkipped = 0;
  for (const raw of payload.data) {
    if (!raw || typeof raw !== "object") {
      invalidSkipped += 1;
      continue;
    }
    const code = cleanWhitespace(raw.code);
    const name = cleanWhitespace(raw.name);
    if (!code || !name) {
      invalidSkipped += 1;
      continue;
    }
    if (seenCodes.has(code)) {
      duplicateSkipped += 1;
      continue;
    }
    seenCodes.add(code);
    const prov = cleanWhitespace(raw.province_name) || "Tidak Diketahui";
    const item = {
      code,
      name,
      type: raw.type || null,
      status: raw.status || null,
      accreditation: raw.accreditation || null,
      address: raw.address || null,
      province_name: prov,
      regency_name: raw.regency_name || null,
      website: raw.website || null,
    };
    items.push(item);
    if (!byProv.has(prov)) byProv.set(prov, []);
    byProv.get(prov).push(item);
  }
  items.sort((a, b) => compareKeys(a.code, b.code));

  // Snapshot kosong (gateway mati + tanpa seed) tidak boleh terbit sebagai
  // all.json total 0; lempar agar build-all mencatat "dilewati" dan gate modul gagal.
  if (items.length === 0) {
    throw new Error(`Data PT kosong: 0 kampus valid dari ${payload.data.length} baris mentah (invalid=${invalidSkipped}, duplikat=${duplicateSkipped}). Sediakan seed CSV atau periksa gateway.`);
  }

  const generatedAt = buildTimestamp();
  await writeJsonAtomic(path.join(outDir, "all.json"), {
    generated_at: generatedAt,
    origin: payload.origin || "unknown",
    total: items.length,
    data: items,
  });

  const provinces = [];
  const usedSlugs = new Set();
  for (const [prov, list] of Array.from(byProv.entries()).sort((a, b) => compareKeys(a[0], b[0]))) {
    list.sort((a, b) => compareKeys(a.code, b.code));
    // Slug tabrakan = file tertimpa, satu provinsi hilang diam-diam. Sufiks -2, -3, ...
    let key = safeCode(prov.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40));
    if (usedSlugs.has(key)) {
      let n = 2;
      while (usedSlugs.has(`${key}-${n}`)) n += 1;
      logger?.warn(`Slug kampus '${key}' tabrakan, pakai '${key}-${n}' untuk '${prov}'.`);
      key = `${key}-${n}`;
    }
    usedSlugs.add(key);
    await writeJsonAtomic(path.join(outDir, "by-province", `${key}.json`), {
      province_name: prov,
      total: list.length,
      data: list,
    });
    provinces.push({ province_name: prov, slug: key, total: list.length });
  }

  // Null-proto: kode kampus tak-percaya; "__proto__" via assignment biasa
  // bermutasi menjadi prototype (entri hilang dari JSON) alih-alih own key.
  const byCode = Object.create(null);
  for (const u of items) byCode[u.code] = u;
  await writeJsonAtomic(path.join(outDir, "by-code.json"), byCode);

  const meta = {
    module: "universities-pddikti",
    version: "v1",
    generated_at: generatedAt,
    source: "PDDikti Kemdiktisaintek (gateway API atau seed CSV)",
    origin: payload.origin || "unknown",
    totals: {
      universities: items.length,
      provinces: provinces.length,
      invalid_skipped: invalidSkipped,
      duplicates_skipped: duplicateSkipped,
    },
    endpoints: {
      all: "/v1/universities/all.json",
      by_province: "/v1/universities/by-province/{province_slug}.json",
      by_code: "/v1/universities/by-code.json",
      provinces: "/v1/universities/provinces.json",
    },
  };
  await writeJsonAtomic(path.join(outDir, "provinces.json"), provinces);
  await writeJsonAtomic(path.join(outDir, "meta.json"), meta, { pretty: true });
  logger?.info(`Build Universitas selesai: ${items.length} kampus di ${provinces.length} provinsi (origin=${payload.origin}).`);
  return { meta };
}
