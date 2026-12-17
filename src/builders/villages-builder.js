import { rm } from "node:fs/promises";
import path from "node:path";
import { ensureDir, readJsonSafe, writeJsonAtomic } from "../core/fs-utils.js";
import { levenshtein, squishName, stripDistrictPrefix, suffixMatch } from "../utils/normalizer.js";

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

  // Indeks kecamatan Kemendagri: per kab/kota dulu (tepat), fallback per provinsi,
  // terakhir fuzzy dalam kab/kota. Nama dinormalisasi dua sisi (kupas Kec./Distrik/dsb).
  const dagriByRegName = new Map();
  const dagriByProvName = new Map();
  const dagriByReg = new Map();
  for (const d of payload.districts || []) {
    const reg4 = String(d.regency_code || d.code || "").slice(0, 4);
    const prov2 = reg4.slice(0, 2);
    const sq = squishName(d.name);
    const rk = `${reg4}|${sq}`;
    if (!dagriByRegName.has(rk)) dagriByRegName.set(rk, []);
    dagriByRegName.get(rk).push(d);
    const pk = `${prov2}|${sq}`;
    if (!dagriByProvName.has(pk)) dagriByProvName.set(pk, []);
    dagriByProvName.get(pk).push(d);
    if (!dagriByReg.has(reg4)) dagriByReg.set(reg4, []);
    dagriByReg.get(reg4).push(d);
  }
  const villagesByDist = new Map();
  for (const v of payload.villages) {
    if (!villagesByDist.has(v.district_code)) villagesByDist.set(v.district_code, []);
    villagesByDist.get(v.district_code).push({ code: v.code, name: v.name });
  }
  for (const list of villagesByDist.values()) {
    list.sort((a, b) => a.code.localeCompare(b.code));
  }
  let matchedDistricts = 0;
  let ambiguousDistricts = 0;
  let fuzzyMatches = 0;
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
      const sq = squishName(sd.name);
      // 1. Exact dalam kab/kota yang sama (paling tepat).
      let candidates = dagriReg
        ? (dagriByRegName.get(`${dagriReg}|${sq}`) || []).filter((c) => !usedDagri.has(c.code))
        : [];
      // 2. Exact dalam provinsi (toleransi drift kode kab).
      if (candidates.length === 0 && dagriProv) {
        candidates = (dagriByProvName.get(`${dagriProv}|${sq}`) || []).filter((c) => !usedDagri.has(c.code));
      }
      let chosen = candidates[0] || null;
      let fuzzyUsed = false;
      if (candidates.length > 1) {
        ambiguousDistricts += 1;
        chosen = candidates.sort((a, b) => a.code.localeCompare(b.code))[0];
      }
      // 3. Fuzzy unik dalam kab/kota (typo/singkatan satu-dua huruf).
      if (!chosen && dagriReg && sq.length >= 4) {
        const pool = (dagriByReg.get(dagriReg) || []).filter((c) => !usedDagri.has(c.code));
        const maxDist = sq.length <= 5 ? 1 : 2;
        let best = null;
        let bestD = maxDist + 1;
        let ties = 0;
        for (const c of pool) {
          const dd = levenshtein(sq, squishName(c.name), maxDist);
          if (dd < bestD) {
            best = c;
            bestD = dd;
            ties = 1;
          } else if (dd === bestD) {
            ties += 1;
          }
        }
        if (best && bestD <= maxDist && ties === 1) {
          chosen = best;
          fuzzyUsed = true;
        }
      }
      // 4. Sufiks dalam kab/kota ("Padangsidimpuan Batunadua" vs "Batu Nadua").
      if (!chosen && dagriReg && sq.length >= 6) {
        const pool = (dagriByReg.get(dagriReg) || []).filter((c) => !usedDagri.has(c.code));
        const hits = pool.filter((c) => suffixMatch(sq, squishName(c.name)));
        if (hits.length === 1) {
          chosen = hits[0];
          fuzzyUsed = true;
        }
      }
      const villList = chosen ? villagesByDist.get(chosen.code) || [] : [];
      if (chosen) {
        usedDagri.add(chosen.code);
        matchedDistricts += 1;
        if (fuzzyUsed) fuzzyMatches += 1;
        totalVillages += villList.length;
      }
      districtsOut.push({
        kemendagri_code: chosen?.code || null,
        dapodik_district_code: sd.code,
        name: sd.name,
        name_short: stripDistrictPrefix(sd.name),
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

  // Shard langsung Kemendagri untuk kab/kota yang tak punya distrik Dapodik sama sekali
  // (mis. Jakpus/Pangkep/Halut yang upstream-nya kosong): desanya tetap terbit,
  // hanya kode Dapodik yang null. Tanpa ini 3 kab/kota hilang dari output.
  const dagriRegsCovered = new Set();
  for (const dapodikReg of sortedDapodikRegs) {
    const code = regDapodikToDagri[dapodikReg];
    if (code) dagriRegsCovered.add(code);
  }
  const dagriOnlyRegs = new Map();
  for (const d of payload.districts || []) {
    const reg4 = String(d.regency_code || d.code || "").slice(0, 4);
    if (!reg4 || dagriRegsCovered.has(reg4)) continue;
    if (!dagriOnlyRegs.has(reg4)) dagriOnlyRegs.set(reg4, []);
    dagriOnlyRegs.get(reg4).push(d);
  }
  const dagriRegNames = new Map((payload.regencies || []).map((r) => [r.code, r.name]));
  const dagriProvNames = new Map((payload.provinces || []).map((p) => [p.code, p.name]));
  let dagriOnlyVillages = 0;
  for (const [reg4, dlist] of Array.from(dagriOnlyRegs.entries()).sort()) {
    const districtsOut = dlist
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((d) => {
        const villList = villagesByDist.get(d.code) || [];
        dagriOnlyVillages += villList.length;
        return {
          kemendagri_code: d.code,
          dapodik_district_code: null,
          name: d.name,
          name_short: stripDistrictPrefix(d.name),
          village_count: villList.length,
          villages: villList,
        };
      });
    const prov2 = reg4.slice(0, 2);
    const outKey = safeCode(reg4);
    await writeJsonAtomic(path.join(outDir, "regency", `${outKey}.json`), {
      regency_kemendagri_code: reg4,
      regency_dapodik_code: null,
      regency_name: dagriRegNames.get(reg4) || null,
      province_kemendagri_code: prov2,
      province_name: dagriProvNames.get(prov2) || null,
      total_districts: districtsOut.length,
      matched_districts: districtsOut.length,
      total_villages: districtsOut.reduce((n, d) => n + d.village_count, 0),
      districts: districtsOut,
    });
    totalVillages += districtsOut.reduce((n, d) => n + d.village_count, 0);
    matchedDistricts += districtsOut.length;
    if (!byProvince.has(prov2)) {
      byProvince.set(prov2, { province_kemendagri_code: prov2, province_name: dagriProvNames.get(prov2) || null, regencies: 0, villages: 0 });
    }
    const pe = byProvince.get(prov2);
    pe.regencies += 1;
    pe.villages += districtsOut.reduce((n, d) => n + d.village_count, 0);
  }

  const districtTotal = (payload.districts || []).length;
  const index = {
    generated_at: new Date().toISOString(),
    totals: {
      villages: totalVillages,
      districts: districtTotal,
      regencies: sortedDapodikRegs.length + dagriOnlyRegs.size,
      provinces_covered: byProvince.size,
      matched_districts: matchedDistricts,
      ambiguous_districts: ambiguousDistricts,
      fuzzy_matches: fuzzyMatches,
      match_rate_pct: districtTotal ? Number(((matchedDistricts / districtTotal) * 100).toFixed(2)) : 0,
    },
    by_province: Array.from(byProvince.values()).sort((a, b) => String(a.province_kemendagri_code).localeCompare(String(b.province_kemendagri_code))),
  };
  await writeJsonAtomic(path.join(outDir, "index.json"), index, { pretty: true });

  const meta = {
    module: "wilayah-villages",
    version: "v1",
    generated_at: new Date().toISOString(),
    source: payload.source || "edwardsamuel/Wilayah-Administratif-Indonesia (MIT, atribusi Edward Samuel Pasaribu)",
    coverage_note: `Seed Kemendagri ${payload.totals?.provinces || "?"} provinsi, ${payload.totals?.regencies || "?"} kab/kota. Shard dikunci ke kode Kemendagri Dapodik agar konsisten dengan modul wilayah.`,
    join_strategy: "Exact dalam kab/kota > exact seprovinsi > fuzzy Levenshtein unik (<=2) > sufiks unik dalam kab/kota. Prefiks Kec./Kecamatan/Distrik/Kapanewon/Kemantren/Kota dikupas dua sisi. Kab/kota tanpa distrik Dapodik diterbitkan langsung dari sisi Kemendagri.",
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
