import { rm } from "node:fs/promises";
import path from "node:path";
import { ensureDir, readJsonSafe, writeJsonAtomic } from "../core/fs-utils.js";

function safeCode(val, fallback = "00") {
  const cleaned = String(val ?? "").replace(/[^A-Za-z0-9_-]+/g, "");
  return cleaned || fallback;
}

export async function buildVillagesStaticApi({ rawDir, distDir, clean = true, logger = null } = {}) {
  if (!rawDir || !distDir) {
    throw new Error("rawDir dan distDir wajib diisi untuk buildVillagesStaticApi.");
  }
  const payload = await readJsonSafe(path.join(rawDir, "wilayah-villages", "villages-national.json"), null);
  if (!payload?.villages) {
    throw new Error("Data desa mentah belum ada. Jalankan 'npm run scrape:villages' dulu.");
  }

  const v1Dir = path.join(distDir, "v1");
  const outDir = path.join(v1Dir, "wilayah", "villages");
  if (clean) {
    await rm(outDir, { recursive: true, force: true });
  }
  await ensureDir(path.join(outDir, "regency"));

  const crosswalk = await readJsonSafe(path.join(v1Dir, "wilayah", "crosswalk.json"), null);
  const regDapodikToDagri = crosswalk?.regencies_dapodik_to_kemendagri || {};
  const provDapodikToDagri = crosswalk?.provinces_dapodik_to_kemendagri || {};

  // Nama kab/kota + provinsi (shard districts hanya bawa kode, bukan nama).
  const regencyNames = new Map();
  const regencyToProvince = new Map();
  const provinceNames = new Map();
  try {
    const { readdir } = await import("node:fs/promises");
    const natRegs = (await readJsonSafe(path.join(v1Dir, "wilayah", "national", "regencies-all.json"), [])) || [];
    for (const r of natRegs) {
      if (r?.dapodik_code) {
        regencyNames.set(r.dapodik_code, r.name || null);
        if (r.province_dapodik_code) regencyToProvince.set(r.dapodik_code, r.province_dapodik_code);
      }
    }
    const natProvs = (await readJsonSafe(path.join(v1Dir, "wilayah", "national", "provinces.json"), [])) || [];
    for (const p of natProvs) {
      if (p?.dapodik_code) provinceNames.set(p.dapodik_code, p.name || null);
    }
    if (regencyNames.size === 0) {
      const provFilesDir = path.join(v1Dir, "wilayah", "regencies");
      for (const f of (await readdir(provFilesDir)).filter((x) => x.endsWith(".json"))) {
        const list = await readJsonSafe(path.join(provFilesDir, f), []);
        for (const r of Array.isArray(list) ? list : []) {
          if (r?.code && !regencyNames.has(r.code)) regencyNames.set(r.code, r.name || null);
          if (r?.code && r?.province_code) regencyToProvince.set(r.code, r.province_code);
        }
      }
    }
    if (provinceNames.size === 0) {
      const provs = (await readJsonSafe(path.join(v1Dir, "wilayah", "provinces.json"), [])) || [];
      for (const p of provs) {
        if (p?.code) provinceNames.set(p.code, p.name || null);
      }
    }
  } catch {
    // fallback: nama tetap null daripada gagal build
  }

  // Daftar kecamatan versi sekolah (Dapodik), dikelompokkan per kode Dapodik kab/kota
  const schoolRegs = new Map();
  try {
    const { readdir } = await import("node:fs/promises");
    const distIdxDir = path.join(v1Dir, "wilayah", "districts");
    const files = (await readdir(distIdxDir)).filter((f) => f.endsWith(".json"));
    for (const f of files) {
      const list = await readJsonSafe(path.join(distIdxDir, f), []);
      for (const d of Array.isArray(list) ? list : []) {
        if (!d?.regency_code) continue;
        if (!schoolRegs.has(d.regency_code)) {
          // Fallback: nama file = kode kab/kota, petakan ke provinsi via indeks (bukan dipakai langsung).
          const provCode = d.province_code || regencyToProvince.get(d.regency_code) || null;
          schoolRegs.set(d.regency_code, {
            regency_code: d.regency_code,
            province_code: provCode,
            regency_name: d.regency_name || regencyNames.get(d.regency_code) || null,
            province_name: d.province_name || provinceNames.get(provCode) || null,
            districts: [],
          });
        }
        schoolRegs.get(d.regency_code).districts.push({ code: d.code, name: d.name });
      }
    }
  } catch {
    // dist sekolah belum ada, matching dilewati
  }

  // Indeks kecamatan versi Kemendagri per provinsi: (prov2, namaRapat) -> [entries]
  const dagriByProvName = new Map();
  for (const d of payload.districts || []) {
    const prov2 = String(d.regency_code || "").slice(0, 2);
    const key = `${prov2}|${String(d.name || "").toLowerCase().replace(/[^a-z0-9]/g, "")}`;
    if (!dagriByProvName.has(key)) dagriByProvName.set(key, []);
    dagriByProvName.get(key).push(d);
  }
  const villagesByDist = new Map();
  for (const v of payload.villages) {
    if (!villagesByDist.has(v.district_code)) villagesByDist.set(v.district_code, []);
    villagesByDist.get(v.district_code).push({ code: v.code, name: v.name });
  }
  for (const list of villagesByDist.values()) {
    list.sort((a, b) => a.code.localeCompare(b.code));
  }
  const squish = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  let matchedDistricts = 0;
  let ambiguousDistricts = 0;
  let totalVillages = 0;
  const unplacedDagriDistricts = [];
  const byProvince = new Map();

  const sortedDapodikRegs = Array.from(schoolRegs.keys()).sort();
  for (const dapodikReg of sortedDapodikRegs) {
    const sreg = schoolRegs.get(dapodikReg);
    const dagriReg = regDapodikToDagri[dapodikReg] || null;
    const dagriProv = provDapodikToDagri[sreg.province_code] || String(dagriReg || "").slice(0, 2) || null;
    const usedDagri = new Set();
    const districtsOut = [];

    for (const sd of sreg.districts.sort((a, b) => a.code.localeCompare(b.code))) {
      const key = `${dagriProv}|${squish(sd.name.replace(/^Kec\.?\s+/i, ""))}`;
      const candidates = (dagriByProvName.get(key) || []).filter((c) => !usedDagri.has(c.code));
      let chosen = candidates[0] || null;
      if (candidates.length > 1) {
        ambiguousDistricts += 1;
        chosen = candidates.sort((a, b) => a.code.localeCompare(b.code))[0];
      }
      const villList = chosen ? villagesByDist.get(chosen.code) || [] : [];
      if (chosen) {
        usedDagri.add(chosen.code);
        matchedDistricts += 1;
        totalVillages += villList.length;
      }
      districtsOut.push({
        kemendagri_code: chosen?.code || null,
        dapodik_district_code: sd.code,
        name: sd.name,
        name_short: sd.name,
        village_count: villList.length,
        villages: villList,
      });
    }

    const outKey = safeCode(dagriReg || dapodikReg);
    await writeJsonAtomic(path.join(outDir, "regency", `${outKey}.json`), {
      regency_kemendagri_code: dagriReg,
      regency_dapodik_code: dapodikReg,
      regency_name: sreg.regency_name,
      province_kemendagri_code: dagriProv,
      province_name: sreg.province_name,
      total_districts: districtsOut.length,
      matched_districts: districtsOut.filter((d) => d.kemendagri_code).length,
      total_villages: districtsOut.reduce((n, d) => n + d.village_count, 0),
      districts: districtsOut,
    });

    const pkey = dagriProv || sreg.province_code;
    if (!byProvince.has(pkey)) {
      byProvince.set(pkey, { province_kemendagri_code: dagriProv, province_name: sreg.province_name, regencies: 0, villages: 0 });
    }
    const pe = byProvince.get(pkey);
    pe.regencies += 1;
    pe.villages += districtsOut.reduce((n, d) => n + d.village_count, 0);
  }

  const districtTotal = (payload.districts || []).length;
  const index = {
    generated_at: new Date().toISOString(),
    totals: {
      villages: totalVillages,
      districts: districtTotal,
      regencies: sortedDapodikRegs.length,
      provinces_covered: byProvince.size,
      matched_districts: matchedDistricts,
      ambiguous_districts: ambiguousDistricts,
      match_rate_pct: districtTotal ? Number(((matchedDistricts / districtTotal) * 100).toFixed(2)) : 0,
    },
    by_province: Array.from(byProvince.values()).sort((a, b) => String(a.province_kemendagri_code).localeCompare(String(b.province_kemendagri_code))),
  };
  await writeJsonAtomic(path.join(outDir, "index.json"), index, { pretty: true });

  const meta = {
    module: "wilayah-villages",
    version: "v1",
    generated_at: new Date().toISOString(),
    source: "edwardsamuel/Wilayah-Administratif-Indonesia (MIT, atribusi Edward Samuel Pasaribu)",
    coverage_note: "Snapshot komunitas 34 provinsi. Provinsi hasil pemekaran Papua mungkin belum tercakup penuh dan dilaporkan di quality.",
    join_strategy: "Kecamatan dicocokkan per nama dalam provinsi (kode kab komunitas bisa drift, mis. DKI). Shard dikunci ke kode Kemendagri Dapodik agar konsisten dengan modul wilayah.",
    totals: index.totals,
    endpoints: {
      index: "/v1/wilayah/villages/index.json",
      by_regency: "/v1/wilayah/villages/regency/{regency_kemendagri_code}.json",
    },
  };
  await writeJsonAtomic(path.join(outDir, "meta.json"), meta, { pretty: true });
  logger?.info(`Build Desa/Kelurahan selesai: ${totalVillages} desa via ${matchedDistricts} kecamatan cocok (${index.totals.match_rate_pct}%).`);
  return { meta };
}
