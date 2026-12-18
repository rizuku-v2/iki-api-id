import { readdir } from "node:fs/promises";
import path from "node:path";
import { ensureDir, writeJsonAtomic } from "../core/fs-utils.js";
import { buildTimestamp, compareKeys, readJsonLenient } from "./read-lenient.js";

async function collectCurrentMap(distDir) {
  const map = new Map(); // npsn -> { accreditation, name }
  const root = path.join(distDir, "v1", "schools", "district");
  let provDirs = [];
  try {
    provDirs = (await readdir(root)).sort();
  } catch {
    return map;
  }
  for (const prov of provDirs) {
    let files = [];
    try {
      files = (await readdir(path.join(root, prov))).filter((f) => f.endsWith(".json")).sort();
    } catch {
      continue;
    }
    for (const f of files) {
      const shard = await readJsonLenient(path.join(root, prov, f), null);
      if (!shard || !Array.isArray(shard.data)) continue;
      for (const s of shard.data) {
        if (!s?.npsn) continue;
        map.set(String(s.npsn), {
          accreditation: s.accreditation || null,
          name: s.name || null,
          stage: s.stage || null,
        });
      }
    }
  }
  return map;
}

export async function buildDiffAndChangelog({ dataDir, distDir, updateBaseline = true, logger = null } = {}) {
  if (!distDir) {
    throw new Error("distDir wajib diisi untuk buildDiffAndChangelog.");
  }

  const v1Dir = path.join(distDir, "v1");
  const baseDir = dataDir ? path.join(dataDir, "baselines") : path.join(distDir, "baselines");
  await ensureDir(baseDir);
  const baselinePath = path.join(baseDir, "schools-baseline.json");

  const currentMap = await collectCurrentMap(distDir);
  const currentNpsn = new Set(currentMap.keys());

  // Baseline korup = diperlakukan sebagai snapshot awal (jujur via
  // is_initial_snapshot=true), bukan crash yang menghentikan build.
  const baseline = await readJsonLenient(baselinePath, null, logger);
  const isInitial = !baseline || !Array.isArray(baseline.npsn_list);

  let added = 0;
  let removed = 0;
  let previousCount = 0;
  let accreditationChanged = 0;
  const addedSample = [];
  const removedSample = [];
  const accChangedSample = [];

  if (isInitial) {
    added = currentMap.size;
    for (const npsn of Array.from(currentNpsn).sort().slice(0, 50)) {
      addedSample.push(npsn);
    }
  } else {
    const prevMap = new Map();
    for (const entry of baseline.npsn_list) {
      if (typeof entry === "string" || typeof entry === "number") prevMap.set(String(entry), {});
      else if (entry && entry.npsn != null) prevMap.set(String(entry.npsn), entry);
    }
    const prevSet = new Set(prevMap.keys());
    previousCount = prevSet.size;

    for (const npsn of currentNpsn) {
      if (!prevSet.has(npsn)) {
        added += 1;
        if (addedSample.length < 50) addedSample.push(npsn);
      } else {
        const prevAcc = prevMap.get(npsn)?.accreditation || null;
        const curAcc = currentMap.get(npsn)?.accreditation || null;
        if (prevAcc !== curAcc && (prevAcc || curAcc)) {
          accreditationChanged += 1;
          if (accChangedSample.length < 50) {
            accChangedSample.push({ npsn, from: prevAcc, to: curAcc });
          }
        }
      }
    }
    for (const npsn of prevSet) {
      if (!currentNpsn.has(npsn)) {
        removed += 1;
        if (removedSample.length < 50) removedSample.push(npsn);
      }
    }
  }

  // Sampel diurut agar byte stabil: urutan temuan mengikuti iterasi Map
  // (tergantung urutan shard) sehingga build ulang bisa beda tanpa sort.
  addedSample.sort(compareKeys);
  removedSample.sort(compareKeys);
  accChangedSample.sort((a, b) => compareKeys(a?.npsn, b?.npsn));
  const netDelta = added - removed;
  const generatedAt = buildTimestamp();

  const diff = {
    generated_at: generatedAt,
    is_initial_snapshot: isInitial,
    totals: {
      current_schools: currentMap.size,
      previous_schools: isInitial ? 0 : previousCount,
      added,
      removed,
      accreditation_changed: accreditationChanged,
      net_delta: netDelta,
    },
    samples: {
      added: addedSample,
      removed: removedSample,
      accreditation_changed: accChangedSample,
    },
    diff_endpoint: "/v1/diff-latest.json",
    changelog_endpoint: "/v1/changelog.json",
  };

  await writeJsonAtomic(path.join(v1Dir, "diff-latest.json"), diff, { pretty: true });

  // Changelog: prepend entry, simpan max 20
  const changelogPath = path.join(v1Dir, "changelog.json");
  const prevLog = await readJsonLenient(changelogPath, [], logger);
  const prevEntries = Array.isArray(prevLog) ? prevLog : prevLog?.entries;
  const entries = (Array.isArray(prevEntries) ? prevEntries : []).filter((e) => e && typeof e === "object");
  const newEntry = {
    date: generatedAt.slice(0, 10),
    generated_at: generatedAt,
    ...diff.totals,
    is_initial_snapshot: isInitial,
  };
  const next = [newEntry, ...entries].slice(0, 20);
  await writeJsonAtomic(changelogPath, next, { pretty: true });

  // Build katastrofik (0 sekolah, mis. dist kosong) tidak boleh menimpa baseline:
  // riwayat removed musnah dan sync berikut melaporkan added=all palsu.
  // Diff + changelog tetap ditulis apa adanya (jujur), baseline dipertahankan.
  if (updateBaseline && currentMap.size > 0) {
    const list = Array.from(currentMap.entries())
      .map(([npsn, v]) => ({ npsn, accreditation: v.accreditation }))
      .sort((a, b) => compareKeys(a.npsn, b.npsn));
    await writeJsonAtomic(baselinePath, { updated_at: generatedAt, total: list.length, npsn_list: list }, {});
  } else if (updateBaseline) {
    logger?.warn("Diff: 0 sekolah terpetakan, baseline dipertahankan (tidak ditimpa kosong).");
  }

  logger?.info(
    `Diff selesai: current=${currentMap.size} (+${added}/-${removed}, akreditasi berubah=${accreditationChanged}, initial=${isInitial})`
  );
  return diff;
}
