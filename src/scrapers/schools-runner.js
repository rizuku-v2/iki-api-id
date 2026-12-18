import { readdir } from "node:fs/promises";
import path from "node:path";
import { ensureDir, readJsonSafe, writeJsonAtomic } from "../core/fs-utils.js";
import {
  mapSekolahKitaRow,
  mergeFullDetailIntoSchool,
  normalizeRegencyMatchKey,
} from "./kemendikdasmen-adapter.js";
import { normalizeWilayahCode } from "../utils/normalizer.js";

const MAX_ES_WINDOW = 10000;
const AUTO_SAVE_BATCH = 50;

// Integer positif toleran: string numerik ("50") dikoersi, 0/negatif/NaN/
// sampah jatuh ke fallback. Mencegah crash RangeError (pageSize 0) dan
// kegagalan sunyi (NaN bikin paginasi 1 halaman / pool 0 worker).
function toPositiveIntOr(value, fallback) {
  const num = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof num === "number" && Number.isFinite(num) && num >= 1 ? Math.floor(num) : fallback;
}

export function parseShardSpec(rawSpec) {
  if (!rawSpec || typeof rawSpec !== "string") return null;
  const match = rawSpec.trim().match(/^(\d+)\/(\d+)$/);
  if (!match) {
    throw new Error(`Format --shard tidak valid: '${rawSpec}'. Gunakan format <index>/<total>, contoh: 1/8`);
  }
  const index = Number.parseInt(match[1], 10);
  const total = Number.parseInt(match[2], 10);
  if (total < 1 || index < 1 || index > total) {
    throw new Error(`Nilai --shard di luar jangkauan: '${rawSpec}'. Index harus antara 1 sampai ${total}.`);
  }
  return { index, total, label: `${index}/${total}` };
}

export function sliceItemsByShard(sortedItems, shardSpec) {
  // Tanpa spec: kembalikan SALINAN, bukan ref input, agar pemanggil bebas
  // memfilter/mengurutkan hasil tanpa merusak larik milik pemanggil lain.
  if (!shardSpec) return [...sortedItems];
  const { index, total } = shardSpec;
  return sortedItems.filter((_, idx) => idx % total === index - 1);
}

function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "-";
  const s = Math.round(seconds);
  if (s < 60) return `${s}dtk`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return `${m}m ${remS}dtk`;
  const h = Math.floor(m / 60);
  return `${h}j ${m % 60}m`;
}

async function runPool(items, concurrency, workerFn, shouldStopFn = () => false) {
  const limit = toPositiveIntOr(concurrency, 1);
  let cursor = 0;
  // firstError menghentikan pembagian kerja BARU, tetapi worker in-flight tetap
  // di-drain (semua worker di-join sebelum throw): Promise.all mentah menolak
  // cepat sementara sibling terus menembak HTTP yatim + memutasi state bersama
  // pasca-gagal (baris halaman menempel ke byNpsn milik regency yang sudah gagal).
  let firstError = null;

  async function worker() {
    while (cursor < items.length) {
      if (shouldStopFn() || firstError) return;
      const idx = cursor;
      cursor += 1;
      try {
        await workerFn(items[idx], idx);
      } catch (err) {
        if (!firstError) firstError = err;
        return;
      }
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(runners);
  if (firstError) throw firstError;
}

export class SchoolsScraperRunner {
  constructor({
    adapter,
    checkpoints,
    rawDir,
    concurrency = 4,
    regencyConcurrency = 1,
    pageSize = 100,
    logger = null,
    jobName = "schools-kemendikdasmen-2027",
  } = {}) {
    if (!adapter || !checkpoints || !rawDir) {
      throw new Error("adapter, checkpoints, dan rawDir wajib diisi untuk SchoolsScraperRunner.");
    }
    this.adapter = adapter;
    this.checkpoints = checkpoints;
    this.rawDir = rawDir;
    this.concurrency = toPositiveIntOr(concurrency, 4);
    this.regencyConcurrency = toPositiveIntOr(regencyConcurrency, 1);
    this.pageSize = Math.min(100, toPositiveIntOr(pageSize, 100));
    this.logger = logger;
    this.jobName = jobName;
    this.stopRequested = false;
  }

  requestStop() {
    this.stopRequested = true;
  }

  getSchoolsRawDir() {
    return path.join(this.rawDir, "schools");
  }

  getRegencyFilePath(regencyCode) {
    return path.join(this.getSchoolsRawDir(), "regencies", `${regencyCode}.json`);
  }

  async enrichSchoolsList(schools, { label = "schools", limitEnrich = null, onCheckpointSave = null } = {}) {
    const out = [...schools];
    const targetIndices = [];
    for (let i = 0; i < out.length; i += 1) {
      const s = out[i];
      if (s?.source?.school_id && !s?.source?.enriched) {
        targetIndices.push(i);
        if (limitEnrich && targetIndices.length >= limitEnrich) break;
      }
    }

    if (targetIndices.length === 0) {
      return { schools: out, enrichedNow: 0, failedNow: 0, remainingUnenriched: 0 };
    }

    const totalUnenrichedAll = out.filter((s) => s?.source?.school_id && !s?.source?.enriched).length;
    this.logger?.info(
      `[Enrich ${label}] Memulai full-detail untuk ${targetIndices.length}/${totalUnenrichedAll} sekolah (concurrency=${this.concurrency})...`
    );

    const startedAt = Date.now();
    let doneCount = 0;
    let enrichedNow = 0;
    let failedNow = 0;
    let lastLogTime = startedAt;
    let sinceLastSave = 0;
    let saveChain = Promise.resolve();

    const triggerSave = () => {
      if (!onCheckpointSave) return Promise.resolve();
      const snapshot = [...out];
      // Autosave best-effort: satu tulis gagal (hiccup sesaat) tidak boleh
      // meracuni rantai (save berikut dilewati sunyi) atau menggagalkan enrich
      // yang hampir selesai; rantai tetap hidup + kegagalan di-warn. Tulis
      // otoritatif (savePayload final oleh pemanggil) tetap loud bila gagal.
      const run = saveChain.then(() => onCheckpointSave(snapshot));
      saveChain = run.catch((err) => {
        this.logger?.warn(`[Enrich ${label}] Autosave gagal, dilanjutkan (${err?.message || err}).`);
      });
      return saveChain;
    };

    await runPool(
      targetIndices,
      this.concurrency,
      async (schoolIdx) => {
        const school = out[schoolIdx];
        try {
          const detail = await this.adapter.fetchSchoolFullDetail(school.source.school_id);
          out[schoolIdx] = mergeFullDetailIntoSchool(school, detail);
          enrichedNow += 1;
        } catch (err) {
          failedNow += 1;
          this.logger?.debug(`Detail gagal untuk ${school.npsn}: ${err.message}`);
        } finally {
          doneCount += 1;
          sinceLastSave += 1;

          const now = Date.now();
          if (
            doneCount === targetIndices.length ||
            doneCount % 25 === 0 ||
            now - lastLogTime >= 3000
          ) {
            lastLogTime = now;
            const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
            const rate = doneCount / elapsedSec;
            const etaSec = rate > 0 ? (targetIndices.length - doneCount) / rate : -1;
            const pct = ((doneCount / targetIndices.length) * 100).toFixed(1);
            this.logger?.info(
              `[Enrich ${label}] ${doneCount}/${targetIndices.length} (${pct}%) | ${rate.toFixed(1)} sek/dtk | ETA ${formatEta(etaSec)} | gagal=${failedNow}`
            );
          }

          if (onCheckpointSave && sinceLastSave >= AUTO_SAVE_BATCH) {
            sinceLastSave = 0;
            await triggerSave();
          }
        }
      },
      () => this.stopRequested
    );

    await saveChain;
    if (onCheckpointSave && sinceLastSave > 0) {
      await triggerSave();
    }

    const remainingUnenriched = out.filter((s) => s?.source?.school_id && !s?.source?.enriched).length;
    return { schools: out, enrichedNow, failedNow, remainingUnenriched };
  }

  async crawlRegencyIndex(regency, province) {
    const first = await this.adapter.searchRegencyFirstPage(regency.name);
    const queryUsed = first.queryUsed;

    // Cache regency korup (tulis separuh saat stop paksa) bukan alasan gagal:
    // anggap cache kosong dan scrape ulang.
    let existingRaw = null;
    try {
      existingRaw = await readJsonSafe(this.getRegencyFilePath(regency.code), null);
    } catch (err) {
      this.logger?.warn(`[Index ${regency.name}] Cache regency korup, diabaikan (${err.message}).`);
    }
    const existingEnrichedByNpsn = new Map();
    if (existingRaw && Array.isArray(existingRaw.schools)) {
      for (const s of existingRaw.schools) {
        if (s?.npsn && s?.source?.enriched) {
          existingEnrichedByNpsn.set(s.npsn, s);
        }
      }
    }

    const byNpsn = new Map();
    let droppedRows = 0;
    let droppedSample = null;
    let duplicateRows = 0;
    const addRows = (rows) => {
      for (const rawRow of rows) {
        const mapped = mapSekolahKitaRow(rawRow, {
          provinceCode: province?.code || regency.parent_code,
          provinceName: province?.name || rawRow.provinsi,
          regencyCode: regency.code,
          regencyName: regency.name,
        });
        if (!mapped) {
          droppedRows += 1;
          if (!droppedSample) droppedSample = JSON.stringify(rawRow).slice(0, 300);
          continue;
        }
        if (byNpsn.has(mapped.npsn)) {
          duplicateRows += 1;
          continue;
        }
        const prevEnriched = existingEnrichedByNpsn.get(mapped.npsn);
        byNpsn.set(mapped.npsn, prevEnriched || mapped);
      }
    };

    const paginateSlice = async (initialRes, extraFilters = {}, sliceLabel = "") => {
      addRows(initialRes.rows);
      const isTruncated = initialRes.total > MAX_ES_WINDOW;
      const cappedTotal = Math.min(initialRes.total, MAX_ES_WINDOW);
      if (isTruncated) {
        this.logger?.warn(
          `[Index ${regency.name}${sliceLabel ? ` [${sliceLabel}]` : ""}] TRUNCATED: total ${initialRes.total} > ES window ${MAX_ES_WINDOW}, hanya ${cappedTotal} pertama yang diambil. Butuh split lanjutan per-bentuk.`
        );
      }
      const totalPages = Math.max(1, Math.ceil(cappedTotal / this.pageSize));
      const tag = sliceLabel ? `${regency.name} [${sliceLabel}]` : regency.name;
      if (this.regencyConcurrency === 1) {
        this.logger?.info(
          `[Index ${tag}] ${initialRes.total.toLocaleString("id-ID")} sekolah (${totalPages} hal, query="${queryUsed}")`
        );
      }

      const pageNumbers = Array.from({ length: Math.max(0, totalPages - 1) }, (_, i) => i + 1);
      const innerConcurrency = Math.max(1, Math.ceil(this.concurrency / this.regencyConcurrency));
      // Batas jendela ES: upstream menolak from+size > 10000 (HTTP 400), yang
      // menggagalkan SELURUH kab/kota. Bila pageSize tidak membagi 10000
      // (mis. 30) dan total dekat batas (mis. 9999), halaman terakhir
      // (from=9990, size=30 -> 10020) pasti ditolak. Ekornya dipecah menjadi
      // permintaan size=1 (offset = nomor baris persis) yang selalu sah.
      const lastFrom = (totalPages - 1) * this.pageSize;
      const tailCount =
        totalPages > 1 && lastFrom + this.pageSize > MAX_ES_WINDOW
          ? Math.min(cappedTotal, MAX_ES_WINDOW) - lastFrom
          : 0;
      const fullPages = tailCount > 0 ? pageNumbers.slice(0, -1) : pageNumbers;
      let completedPages = 1;
      let lastLog = Date.now();

      await runPool(
        fullPages,
        innerConcurrency,
        async (pageNum) => {
          const pageRes = await this.adapter.searchSchoolsPage({
            page: pageNum,
            size: this.pageSize,
            kabupatenKota: queryUsed,
            ...extraFilters,
          });
          addRows(pageRes.rows);
          completedPages += 1;
          const now = Date.now();
          if (
            this.regencyConcurrency === 1 &&
            (completedPages === totalPages || completedPages % 5 === 0 || now - lastLog >= 2500)
          ) {
            lastLog = now;
            this.logger?.info(
              `[Index ${tag}] Halaman ${completedPages}/${totalPages} (${byNpsn.size.toLocaleString("id-ID")} sekolah unik)`
            );
          }
        },
        () => this.stopRequested
      );

      if (tailCount > 0 && !this.stopRequested) {
        const tailOffsets = Array.from({ length: tailCount }, (_, i) => lastFrom + i);
        this.logger?.info(`[Index ${tag}] Ekor jendela ES: ${tailCount} baris via permintaan size=1.`);
        await runPool(
          tailOffsets,
          innerConcurrency,
          async (rowIdx) => {
            const pageRes = await this.adapter.searchSchoolsPage({
              page: rowIdx,
              size: 1,
              kabupatenKota: queryUsed,
              ...extraFilters,
            });
            addRows(pageRes.rows);
          },
          () => this.stopRequested
        );
      }
    };

    let usedStatusSplit = false;
    if (first.total <= MAX_ES_WINDOW) {
      await paginateSlice(first);
    } else {
      this.logger?.warn(
        `[Index ${regency.name}] Total ${first.total} > ${MAX_ES_WINDOW}, auto-split NEGERI + SWASTA...`
      );
      // Baris halaman pertama (query tanpa filter) tetap milik kab/kota ini:
      // jangan buang; dedup NPSN menangani tumpang-tindih dengan irisan status.
      addRows(first.rows);
      usedStatusSplit = true;
      for (const statusFilter of ["NEGERI", "SWASTA"]) {
        if (this.stopRequested) break;
        const subFirst = await this.adapter.searchSchoolsPage({
          page: 0,
          size: this.pageSize,
          kabupatenKota: queryUsed,
          statusSekolah: statusFilter,
        });
        await paginateSlice(subFirst, { statusSekolah: statusFilter }, statusFilter);
      }
    }

    const schools = Array.from(byNpsn.values()).sort((a, b) => a.npsn.localeCompare(b.npsn));
    if (usedStatusSplit) {
      // Sekolah berstatus kosong tak masuk filter NEGERI/SWASTA sehingga hilang
      // sistematis dari irisan; selisih cakupan wajib kentara di log, bukan sunyi.
      const gap = first.total - schools.length - droppedRows - duplicateRows;
      if (gap > 0) {
        this.logger?.warn(
          `[Index ${regency.name}] Selisih cakupan: total terlapor ${first.total.toLocaleString("id-ID")} tetapi ${schools.length.toLocaleString("id-ID")} sekolah terambil (selisih ${gap.toLocaleString("id-ID")}).`
        );
      }
    }
    if (droppedRows > 0 || duplicateRows > 0) {
      this.logger?.warn(
        `[Index ${regency.name}] ${droppedRows} baris upstream dibuang (NPSN/nama kosong) + ${duplicateRows} duplikat NPSN. Contoh: ${droppedSample}`
      );
    }
    return {
      queryUsed,
      reportedTotal: first.total,
      droppedRows,
      duplicateRows,
      schools,
    };
  }

  async run(options = {}) {
    const provinceFilter = options.province ? normalizeWilayahCode(options.province) : null;
    const regencyFilter = options.regency ? normalizeWilayahCode(options.regency) : null;
    const shardSpec = options.shard ? parseShardSpec(options.shard) : null;
    const limitRegencies = toPositiveIntOr(
      options.limitRegencies,
      toPositiveIntOr(options.limit, null)
    );
    const limitEnrich = toPositiveIntOr(options.limitEnrich, null);
    const enrich = Boolean(options.enrich);
    const retryFailedOnly = Boolean(options.retryFailedOnly);
    const fresh = Boolean(options.fresh);
    const isPartialScope = Boolean(
      provinceFilter || regencyFilter || limitRegencies || limitEnrich || shardSpec
    );

    const effectiveJobName = shardSpec
      ? `${this.jobName}-shard-${shardSpec.index}-of-${shardSpec.total}`
      : this.jobName;

    const schoolsRawDir = this.getSchoolsRawDir();
    await ensureDir(path.join(schoolsRawDir, "regencies"));

    if (fresh) {
      await this.checkpoints.reset(effectiveJobName);
    }

    if (retryFailedOnly) {
      const existingState = await this.checkpoints.load(effectiveJobName);
      if (Object.keys(existingState.failedKeys || {}).length === 0) {
        this.logger?.info("Tidak ada kab/kota gagal di checkpoint untuk di-retry.");
        return {
          stoppedEarly: false,
          shard: shardSpec?.label || null,
          totalTargetRegencies: 0,
          skippedRegencies: 0,
          processedNow: 0,
          failedNow: 0,
          schoolsScrapedNow: 0,
          schoolsEnrichedNow: 0,
          checkpointStatus: existingState.status,
        };
      }
    }

    this.logger?.info("Mengambil indeks 38 provinsi & 514 kab/kota dari Portal Data Kemendikdasmen...");
    const { provinces, regencies } = await this.adapter.fetchPortalWilayah();
    await writeJsonAtomic(path.join(schoolsRawDir, "provinces.json"), provinces, { pretty: true });
    await writeJsonAtomic(path.join(schoolsRawDir, "regencies.json"), regencies, { pretty: true });

    const provByCode = new Map(provinces.map((p) => [p.code, p]));

    let targetRegencies = [...regencies].sort((a, b) => a.code.localeCompare(b.code));
    if (provinceFilter) {
      targetRegencies = targetRegencies.filter((r) => r.parent_code === provinceFilter);
    }
    if (regencyFilter) {
      targetRegencies = targetRegencies.filter((r) => r.code === regencyFilter);
    }
    if (shardSpec) {
      targetRegencies = sliceItemsByShard(targetRegencies, shardSpec);
    }
    if (limitRegencies) {
      targetRegencies = targetRegencies.slice(0, limitRegencies);
    }

    if (targetRegencies.length === 0) {
      if (shardSpec) {
        this.logger?.info(`Shard ${shardSpec.label} tidak memiliki kab/kota tersisa untuk diproses (selesai).`);
        return {
          stoppedEarly: false,
          shard: shardSpec.label,
          totalTargetRegencies: 0,
          skippedRegencies: 0,
          processedNow: 0,
          failedNow: 0,
          schoolsScrapedNow: 0,
          schoolsEnrichedNow: 0,
          checkpointStatus: "skipped_empty_shard",
        };
      }
      throw new Error("Tidak ada kab/kota yang cocok dengan filter wilayah.");
    }

    let state = await this.checkpoints.markStarted(effectiveJobName, {
      provider: "sekolah-kita-kemendikdasmen-2027-partitioned",
      shard: shardSpec?.label || null,
      enrich,
      regencyConcurrency: this.regencyConcurrency,
      filters: { province: provinceFilter, regency: regencyFilter, limitRegencies, limitEnrich },
    });

    const completedSet = new Set(state.completedKeys || []);
    const failedKeysSet = new Set(Object.keys(state.failedKeys || {}));

    const pendingRegencies = targetRegencies.filter((reg) => {
      if (retryFailedOnly) return failedKeysSet.has(reg.code);
      if (regencyFilter) return true;
      return !completedSet.has(reg.code);
    });

    const skippedRegencies = targetRegencies.length - pendingRegencies.length;
    this.logger?.info(
      `Target kab/kota: ${targetRegencies.length}${shardSpec ? ` (shard ${shardSpec.label})` : ""} | Skip: ${skippedRegencies} | Proses: ${pendingRegencies.length} | regencyParallel=${this.regencyConcurrency} | enrich=${enrich}`
    );

    const startedAt = Date.now();
    let schoolsScrapedNow = 0;
    let schoolsEnrichedNow = 0;
    let regenciesSucceededNow = 0;
    let regenciesFailedNow = 0;

    await runPool(
      pendingRegencies,
      this.regencyConcurrency,
      async (reg) => {
        const prov = provByCode.get(reg.parent_code) || null;
        const targetFilePath = this.getRegencyFilePath(reg.code);

        try {
          const indexRes = await this.crawlRegencyIndex(reg, prov);
          if (this.stopRequested) return;

          const savePayload = async (schoolsList) => {
            const enrichedTotal = schoolsList.filter((s) => s?.source?.enriched).length;
            await writeJsonAtomic(targetFilePath, {
              scraped_at: new Date().toISOString(),
              enriched: schoolsList.length > 0 && enrichedTotal === schoolsList.length,
              enriched_count: enrichedTotal,
              query_used: indexRes.queryUsed,
              province: prov ? { code: prov.code, name: prov.name } : { code: reg.parent_code, name: null },
              regency: { code: reg.code, name: reg.name, bps_code: reg.bps_code },
              reported_total: indexRes.reportedTotal,
              dropped_rows: indexRes.droppedRows ?? 0,
              duplicate_npsn: indexRes.duplicateRows ?? 0,
              total: schoolsList.length,
              schools: schoolsList,
            });
          };

          await savePayload(indexRes.schools);

          let finalSchools = indexRes.schools;
          let fullyCompleted = true;

          if (enrich && finalSchools.length > 0 && !this.stopRequested) {
            const enrichRes = await this.enrichSchoolsList(finalSchools, {
              label: reg.name,
              limitEnrich,
              onCheckpointSave: savePayload,
            });
            finalSchools = enrichRes.schools;
            schoolsEnrichedNow += enrichRes.enrichedNow;
            await savePayload(finalSchools);
            if (this.stopRequested || enrichRes.remainingUnenriched > 0) {
              fullyCompleted = false;
            }
          }

          if (fullyCompleted && !this.stopRequested) {
            await this.checkpoints.markKeyDone(effectiveJobName, reg.code);
          }

          schoolsScrapedNow += finalSchools.length;
          regenciesSucceededNow += 1;

          const doneTotal = regenciesSucceededNow + regenciesFailedNow;
          const elapsedSec = Math.max(0.1, (Date.now() - startedAt) / 1000);
          const rate = doneTotal / elapsedSec;
          const etaSec = rate > 0 ? (pendingRegencies.length - doneTotal) / rate : -1;

          this.logger?.info(
            `[${doneTotal}/${pendingRegencies.length}] ${reg.name} (${reg.code}): ${finalSchools.length.toLocaleString("id-ID")} sek | total=${schoolsScrapedNow.toLocaleString("id-ID")} | ETA ${formatEta(etaSec)}`
          );
        } catch (err) {
          regenciesFailedNow += 1;
          // Pencatatan checkpoint gagal (hiccup disk) tidak boleh membunuh 513
          // kab lain + ringkasan lari: catat error, lanjut ke kab berikut.
          try {
            await this.checkpoints.markKeyFailed(effectiveJobName, reg.code, err.message);
          } catch (cpErr) {
            this.logger?.error(`Checkpoint gagal dicatat untuk ${reg.code}: ${cpErr.message}`);
          }
          this.logger?.warn(`Gagal ${reg.name} (${reg.code}): ${err.message}`);
        }
      },
      () => this.stopRequested
    );

    if (!this.stopRequested) {
      state = await this.checkpoints.markCompleted(effectiveJobName, { partial: isPartialScope });
    } else {
      state = await this.checkpoints.load(effectiveJobName);
      this.logger?.warn("Scraping dihentikan dengan aman. Semua progres terakhir sudah tersimpan di disk.");
    }

    return {
      stoppedEarly: this.stopRequested,
      shard: shardSpec?.label || null,
      totalTargetRegencies: targetRegencies.length,
      skippedRegencies,
      processedNow: regenciesSucceededNow,
      failedNow: regenciesFailedNow,
      schoolsScrapedNow,
      schoolsEnrichedNow,
      checkpointStatus: state.status,
    };
  }

  async enrichExistingRawFiles({
    province = null,
    regency = null,
    shard = null,
    limitFiles = null,
    limitEnrich = null,
  } = {}) {
    const regenciesDir = path.join(this.getSchoolsRawDir(), "regencies");
    const provinceFilter = province ? normalizeWilayahCode(province) : null;
    const regencyFilter = regency ? normalizeWilayahCode(regency) : null;
    const shardSpec = shard ? parseShardSpec(shard) : null;

    let files = [];
    try {
      files = (await readdir(regenciesDir))
        .filter((f) => f.endsWith(".json"))
        .sort();
    } catch (err) {
      if (err && err.code === "ENOENT") {
        throw new Error("Belum ada data mentah di data/raw/schools/regencies/. Jalankan scrape dulu.", { cause: err });
      }
      throw err;
    }

    if (regencyFilter) {
      files = files.filter((f) => f === `${regencyFilter}.json`);
    } else if (provinceFilter) {
      const prefix = provinceFilter.slice(0, 2);
      files = files.filter((f) => f.startsWith(prefix));
    }
    if (shardSpec) {
      files = sliceItemsByShard(files, shardSpec);
    }
    const safeLimitFiles = toPositiveIntOr(limitFiles, null);
    if (safeLimitFiles) {
      files = files.slice(0, safeLimitFiles);
    }
    const safeLimitEnrich = toPositiveIntOr(limitEnrich, null);

    let filesUpdated = 0;
    let schoolsEnriched = 0;

    for (let i = 0; i < files.length; i += 1) {
      if (this.stopRequested) break;
      const filePath = path.join(regenciesDir, files[i]);
      let payload = null;
      try {
        payload = await readJsonSafe(filePath, null);
      } catch (err) {
        this.logger?.warn(`Cache korup dilewati: ${files[i]} (${err.message}).`);
        continue;
      }
      if (!payload || !Array.isArray(payload.schools)) continue;

      const savePayload = async (schoolsList) => {
        const enrichedTotal = schoolsList.filter((s) => s?.source?.enriched).length;
        await writeJsonAtomic(filePath, {
          ...payload,
          enriched: schoolsList.length > 0 && enrichedTotal === schoolsList.length,
          enriched_count: enrichedTotal,
          enriched_at: new Date().toISOString(),
          schools: schoolsList,
        });
      };

      const enrichRes = await this.enrichSchoolsList(payload.schools, {
        label: payload.regency?.name || files[i],
        limitEnrich: safeLimitEnrich,
        onCheckpointSave: savePayload,
      });

      if (enrichRes.enrichedNow > 0) {
        await savePayload(enrichRes.schools);
        filesUpdated += 1;
        schoolsEnriched += enrichRes.enrichedNow;
      }
    }

    return {
      stoppedEarly: this.stopRequested,
      shard: shardSpec?.label || null,
      filesScanned: files.length,
      filesUpdated,
      schoolsEnriched,
    };
  }
}

export { normalizeRegencyMatchKey };
