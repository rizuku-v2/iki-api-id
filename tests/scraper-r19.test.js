import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { HttpClient } from "../src/core/http-client.js";
import { writeJsonAtomic } from "../src/core/fs-utils.js";
import { SchoolsScraperRunner } from "../src/scrapers/schools-runner.js";

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function nullLogger(store = null) {
  return {
    info() {},
    debug() {},
    warn(m) { store?.warns.push(String(m)); },
    error(m) { store?.errors.push(String(m)); },
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function portalFixture(codes) {
  const provinces = [{ code: "110000", name: "Aceh", name_raw: "Aceh", slug: "aceh", is_overseas: false, bps_code: "11" }];
  const regencies = codes.map((code, i) => ({
    code,
    name: `Kab. Uji ${i + 1}`,
    name_raw: `Kab. Uji ${i + 1}`,
    parent_code: "110000",
    bps_code: `110${i + 1}`,
    slug: `kab-uji-${i + 1}`,
  }));
  return { provinces, regencies };
}

function schoolRow(npsn, nama) {
  return { npsn, nama };
}

// r19 F1: pool men-drain worker in-flight + tidak membagi kerja baru pasca-gagal.
// Halaman 1 gagal seketika; halaman 2-4 tertahan di gate. Perilaku benar:
// crawlRegencyIndex BELUM settle (drain, bukan yatim) + halaman 5 tak pernah diminta.
test("r19 F1: gagal 1 halaman tidak yatimkan worker lain dan tidak ambil halaman baru", async () => {
  const requested = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const runner = new SchoolsScraperRunner({
    adapter: {
      searchRegencyFirstPage: async () => ({ total: 600, rows: [], queryUsed: "Kab. Uji" }),
      searchSchoolsPage: async ({ page }) => {
        requested.push(page);
        if (page === 1) throw new Error("ledakan hulu 500");
        await gate;
        return { total: 600, rows: [] };
      },
    },
    checkpoints: {},
    rawDir: tmpDir("r19-f1-"),
    concurrency: 4,
    regencyConcurrency: 1,
    logger: nullLogger(),
  });
  try {
    const reg = { code: "110100", name: "Kab. Uji", parent_code: "110000", bps_code: "1101" };
    let settled = false;
    const pending = runner.crawlRegencyIndex(reg, null).then(
      () => { settled = true; throw new Error("seharusnya menolak"); },
      (err) => { settled = true; throw err; }
    );
    await sleep(50);
    assert.equal(settled, false, "pool harus men-drain in-flight, bukan menolak cepat + yatim");
    assert.ok(requested.includes(2) && requested.includes(3), "pekerja in-flight harus sudah jalan");
    assert.ok(!requested.includes(5), "tidak boleh ada kerja BARU setelah 1 gagal");
    release();
    await assert.rejects(pending, /ledakan hulu 500/);
    await sleep(20);
    assert.ok(!requested.includes(5), "halaman 5 tetap tak diminta setelah drain");
  } finally {
    rmDir(runner.rawDir);
  }
});

// r19 F1: error pertama tetap merambat (fail-regency, bukan sunyi).
test("r19 F1: error halaman merambat sebagai gagal regency", async () => {
  const runner = new SchoolsScraperRunner({
    adapter: {
      searchRegencyFirstPage: async () => ({ total: 250, rows: [], queryUsed: "Q" }),
      searchSchoolsPage: async () => { throw new Error("hulu mati total"); },
    },
    checkpoints: {},
    rawDir: tmpDir("r19-f1b-"),
    logger: nullLogger(),
  });
  try {
    await assert.rejects(
      runner.crawlRegencyIndex({ code: "110100", name: "R", parent_code: "110000" }, null),
      /hulu mati total/
    );
  } finally {
    rmDir(runner.rawDir);
  }
});

// r19 F2: autosave gagal sesaat tidak meracuni rantai dan tidak menggagalkan enrich.
// 60 sekolah = 1 autosave tengah (ke-50) + 1 final; gagalkan yang pertama saja.
test("r19 F2: autosave best-effort, rantai hidup, enrich selesai penuh", async () => {
  const store = { warns: [], errors: [] };
  const schools = Array.from({ length: 60 }, (_, i) => ({
    npsn: String(30000000 + i),
    name: `S${i}`,
    source: { school_id: `u${i}` },
  }));
  const runner = new SchoolsScraperRunner({
    adapter: {
      fetchSchoolFullDetail: async (id) => ({
        data: { sekolah: [{ semester_id: "20251", sekolah_id: id }] },
      }),
    },
    checkpoints: {},
    rawDir: tmpDir("r19-f2-"),
    concurrency: 4,
    logger: nullLogger(store),
  });
  try {
    let calls = 0;
    let oks = 0;
    const res = await runner.enrichSchoolsList(schools, {
      label: "uji",
      onCheckpointSave: async () => {
        calls += 1;
        if (calls === 1) throw new Error("hiccup tulis sesaat");
        oks += 1;
      },
    });
    assert.equal(res.enrichedNow, 60);
    assert.equal(res.failedNow, 0);
    assert.equal(res.remainingUnenriched, 0);
    assert.ok(calls >= 2, "save berikut tetap jalan setelah 1 gagal");
    assert.ok(oks >= 1, "save berikut berhasil");
    assert.ok(store.warns.some((m) => m.includes("Autosave gagal")), "kegagalan di-warn, bukan sunyi");
  } finally {
    rmDir(runner.rawDir);
  }
});

// r19 F3: hiccup pencatatan checkpoint 1 regency tidak membunuh run 514 regency.
test("r19 F3: markKeyFailed melempar, run tetap selesai + ringkasan utuh", async () => {
  const dir = tmpDir("r19-f3-");
  const store = { warns: [], errors: [] };
  try {
    const cp = new CheckpointManager(path.join(dir, "cp"));
    cp.markKeyFailed = async () => { throw new Error("disk checkpoint hiccup"); };
    const { provinces, regencies } = portalFixture(["110100", "110200"]);
    const runner = new SchoolsScraperRunner({
      adapter: {
        fetchPortalWilayah: async () => ({ provinces, regencies }),
        searchRegencyFirstPage: async (name) => {
          if (name.includes("2")) throw new Error("hulu kab 2 mati");
          return { total: 1, rows: [schoolRow("10000001", "SDN Uji Satu")], queryUsed: "Q" };
        },
        searchSchoolsPage: async () => ({ total: 1, rows: [] }),
      },
      checkpoints: cp,
      rawDir: path.join(dir, "raw"),
      regencyConcurrency: 1,
      logger: nullLogger(store),
    });
    const res = await runner.run({});
    assert.equal(res.processedNow, 1);
    assert.equal(res.failedNow, 1);
    assert.equal(res.stoppedEarly, false);
    assert.ok(store.errors.some((m) => m.includes("Checkpoint gagal dicatat")));
  } finally {
    rmDir(dir);
  }
});

// r19 (f): degradasi parsial, 1 dari 3 kab gagal = hasil valid + tercatat di checkpoint.
test("r19 degradasi parsial: 1 kab gagal, 2 sukses, failedKeys + status completed_with_errors", async () => {
  const dir = tmpDir("r19-deg-");
  try {
    const cpDir = path.join(dir, "cp");
    const { provinces, regencies } = portalFixture(["110100", "110200", "110300"]);
    const runner = new SchoolsScraperRunner({
      adapter: {
        fetchPortalWilayah: async () => ({ provinces, regencies }),
        searchRegencyFirstPage: async (name) => {
          if (name.includes("2")) throw new Error("ledakan hulu 500");
          const n = name.includes("1") ? "10000001" : "10000003";
          return { total: 1, rows: [schoolRow(n, `SDN ${n}`)], queryUsed: "Q" };
        },
        searchSchoolsPage: async () => ({ total: 1, rows: [] }),
      },
      checkpoints: new CheckpointManager(cpDir),
      rawDir: path.join(dir, "raw"),
      regencyConcurrency: 2,
      logger: nullLogger(),
      jobName: "r19-deg",
    });
    const res = await runner.run({});
    assert.equal(res.processedNow, 2);
    assert.equal(res.failedNow, 1);
    assert.equal(res.checkpointStatus, "completed_with_errors");
    const state = await new CheckpointManager(cpDir).load("r19-deg");
    assert.deepEqual([...state.completedKeys].sort(), ["110100", "110300"]);
    assert.ok(Object.keys(state.failedKeys).includes("110200"));
    assert.match(state.failedKeys["110200"].lastError, /ledakan hulu 500/);
    assert.ok(fs.existsSync(path.join(dir, "raw", "schools", "regencies", "110100.json")));
    assert.ok(!fs.existsSync(path.join(dir, "raw", "schools", "regencies", "110200.json")));
  } finally {
    rmDir(dir);
  }
});

// r19 (c): urutan hasil enrich stabil = urutan input walau latensi terbalik.
test("r19 urutan enrich stabil mengikuti input (latensi terbalik)", async () => {
  const schools = Array.from({ length: 5 }, (_, i) => ({
    npsn: String(40000000 + i),
    name: `S${i}`,
    source: { school_id: `u${i}` },
  }));
  const runner = new SchoolsScraperRunner({
    adapter: {
      fetchSchoolFullDetail: async (id) => {
        const idx = Number(id.slice(1));
        await sleep((4 - idx) * 15);
        return { data: { sekolah: [{ semester_id: "20251", sekolah_id: id }] } };
      },
    },
    checkpoints: {},
    rawDir: tmpDir("r19-ord-"),
    concurrency: 4,
    logger: nullLogger(),
  });
  try {
    const res = await runner.enrichSchoolsList(schools, { label: "uji" });
    assert.deepEqual(res.schools.map((s) => s.npsn), schools.map((s) => s.npsn));
    assert.ok(res.schools.every((s) => s.source.enriched === true));
  } finally {
    rmDir(runner.rawDir);
  }
});

// r19 (g): maxRetries 0 = tepat 1 percobaan; metrik konsisten.
test("r19 batas: maxRetries 0 tepat 1 hit + metrik konsisten", async () => {
  let hits = 0;
  const client = new HttpClient({
    fetchImpl: async () => {
      hits += 1;
      return { ok: false, status: 500, headers: new Headers(), body: { cancel: async () => {} } };
    },
    maxRetries: 0,
    minDelayMs: 0,
  });
  await assert.rejects(client.getJson("https://hulu/x"), /HTTP 500/);
  assert.equal(hits, 1);
  const m = client.getMetrics();
  assert.equal(m.requests, 1);
  assert.equal(m.retries, 0);
  assert.equal(m.failures, 1);
});

// r19 (g): timeout 1ms membatalkan fetch yang menghormati AbortSignal.
test("r19 batas: timeout 1ms menolak Timeout", async () => {
  const client = new HttpClient({
    fetchImpl: (_url, { signal } = {}) => new Promise((_res, rej) => {
      if (signal?.aborted) {
        rej(Object.assign(new Error("x"), { name: "AbortError" }));
        return;
      }
      signal?.addEventListener("abort", () => rej(Object.assign(new Error("x"), { name: "AbortError" })), { once: true });
    }),
    timeoutMs: 1,
    maxRetries: 0,
    minDelayMs: 0,
  });
  await assert.rejects(client.getJson("https://hulu/lambat"), /Timeout \(1ms\)/);
});

// r19 (g): pagar konstruktor, 0/sampah jatuh ke fallback aman (tak pernah 0 worker).
test("r19 batas: concurrency/pageSize 0 jatuh ke fallback aman", async () => {
  const dir = tmpDir("r19-lim-");
  try {
    const runner = new SchoolsScraperRunner({
      adapter: {},
      checkpoints: {},
      rawDir: dir,
      concurrency: 0,
      regencyConcurrency: 0,
      pageSize: 0,
    });
    assert.equal(runner.concurrency, 4);
    assert.equal(runner.regencyConcurrency, 1);
    assert.equal(runner.pageSize, 100);
    assert.equal(new HttpClient({ concurrency: 0 }).concurrency, 4);
    // concurrency 1 tetap fungsional: enrich sekuensial selesai penuh.
    const seq = new SchoolsScraperRunner({
      adapter: { fetchSchoolFullDetail: async () => ({ data: { sekolah: [{}] } }) },
      checkpoints: {},
      rawDir: dir,
      concurrency: 1,
    });
    const res = await seq.enrichSchoolsList([
      { npsn: "50000001", name: "A", source: { school_id: "u1" } },
      { npsn: "50000002", name: "B", source: { school_id: "u2" } },
    ]);
    assert.equal(res.enrichedNow, 2);
  } finally {
    rmDir(dir);
  }
});

// r19 (g): pageSize 1 memaginasi semua halaman + hasil urut NPSN.
test("r19 batas: pageSize 1 mengambil semua halaman", async () => {
  const seenSizes = [];
  const runner = new SchoolsScraperRunner({
    adapter: {
      searchRegencyFirstPage: async () => ({
        total: 3, rows: [schoolRow("10000002", "SDN Dua")], queryUsed: "Q",
      }),
      searchSchoolsPage: async ({ page, size }) => {
        seenSizes.push(size);
        const rows = page === 1 ? [schoolRow("10000001", "SDN Satu")] : [schoolRow("10000003", "SDN Tiga")];
        return { total: 3, rows };
      },
    },
    checkpoints: {},
    rawDir: tmpDir("r19-p1-"),
    pageSize: 1,
    logger: nullLogger(),
  });
  try {
    const res = await runner.crawlRegencyIndex(
      { code: "110100", name: "R", parent_code: "110000" }, null
    );
    assert.deepEqual(res.schools.map((s) => s.npsn), ["10000001", "10000002", "10000003"]);
    assert.ok(seenSizes.every((s) => s === 1));
  } finally {
    rmDir(runner.rawDir);
  }
});

// r19 (h): stop sebelum run = berhenti dini, tanpa file regency, checkpoint valid.
test("r19 sinyal: requestStop sebelum run berhenti dini dengan checkpoint valid", async () => {
  const dir = tmpDir("r19-stop0-");
  try {
    const cpDir = path.join(dir, "cp");
    const { provinces, regencies } = portalFixture(["110100"]);
    const runner = new SchoolsScraperRunner({
      adapter: {
        fetchPortalWilayah: async () => ({ provinces, regencies }),
        searchRegencyFirstPage: async () => { throw new Error("tak boleh dipanggil"); },
      },
      checkpoints: new CheckpointManager(cpDir),
      rawDir: path.join(dir, "raw"),
      logger: nullLogger(),
      jobName: "r19-stop0",
    });
    runner.requestStop();
    const res = await runner.run({});
    assert.equal(res.stoppedEarly, true);
    assert.equal(res.processedNow, 0);
    assert.ok(!fs.existsSync(path.join(dir, "raw", "schools", "regencies", "110100.json")));
    const state = await new CheckpointManager(cpDir).load("r19-stop0");
    assert.equal(state.status, "running");
    assert.deepEqual(state.completedKeys, []);
  } finally {
    rmDir(dir);
  }
});

// r19 (h): stop tengah-enrich = flag akurat + resume menyelesaikan sisa.
test("r19 sinyal: stop tengah-enrich akurat lalu resume tuntas", async () => {
  const dir = tmpDir("r19-stop1-");
  try {
    let runner;
    let calls = 0;
    runner = new SchoolsScraperRunner({
      adapter: {
        fetchSchoolFullDetail: async (id) => {
          calls += 1;
          if (calls === 2) runner.requestStop();
          return { data: { sekolah: [{ semester_id: "20251", sekolah_id: id }] } };
        },
      },
      checkpoints: {},
      rawDir: dir,
      concurrency: 1,
      logger: nullLogger(),
    });
    const schools = Array.from({ length: 5 }, (_, i) => ({
      npsn: String(60000000 + i),
      name: `S${i}`,
      source: { school_id: `u${i}` },
    }));
    const snapshots = [];
    const part = await runner.enrichSchoolsList(schools, {
      label: "uji",
      onCheckpointSave: async (snap) => { snapshots.push(snap); },
    });
    assert.equal(part.enrichedNow, 2);
    assert.equal(part.remainingUnenriched, 3);
    assert.deepEqual(part.schools.map((s) => s.npsn), schools.map((s) => s.npsn));
    assert.equal(snapshots.length, 1);
    assert.equal(snapshots[0].filter((s) => s.source.enriched).length, 2);
    // Resume tanpa stop: 3 sisa selesai, total 5.
    const fresh = new SchoolsScraperRunner({
      adapter: {
        fetchSchoolFullDetail: async (id) => ({ data: { sekolah: [{ semester_id: "20251", sekolah_id: id }] } }),
      },
      checkpoints: {},
      rawDir: dir,
      concurrency: 2,
      logger: nullLogger(),
    });
    const done = await fresh.enrichSchoolsList(part.schools, { label: "uji" });
    assert.equal(done.enrichedNow, 3);
    assert.equal(done.remainingUnenriched, 0);
  } finally {
    rmDir(dir);
  }
});

// r19 (d): crash-stop antara indeks dan checkpoint = indeks parsial dibuang, resume aman.
test("r19 konsistensi: stop saat indeks kab 2 membuang parsial, resume menuntaskan", async () => {
  const dir = tmpDir("r19-crash-");
  try {
    const cpDir = path.join(dir, "cp");
    const rawDir = path.join(dir, "raw");
    const { provinces, regencies } = portalFixture(["110100", "110200"]);
    let runner;
    runner = new SchoolsScraperRunner({
      adapter: {
        fetchPortalWilayah: async () => ({ provinces, regencies }),
        searchRegencyFirstPage: async (name) => {
          if (name.includes("2")) {
            runner.requestStop();
            return { total: 0, rows: [], queryUsed: "Q" };
          }
          return { total: 1, rows: [schoolRow("10000001", "SDN Satu")], queryUsed: "Q" };
        },
        searchSchoolsPage: async () => ({ total: 0, rows: [] }),
      },
      checkpoints: new CheckpointManager(cpDir),
      rawDir,
      regencyConcurrency: 1,
      logger: nullLogger(),
      jobName: "r19-crash",
    });
    const part = await runner.run({});
    assert.equal(part.stoppedEarly, true);
    assert.equal(part.processedNow, 1);
    assert.ok(fs.existsSync(path.join(rawDir, "schools", "regencies", "110100.json")));
    assert.ok(!fs.existsSync(path.join(rawDir, "schools", "regencies", "110200.json")));
    let state = await new CheckpointManager(cpDir).load("r19-crash");
    assert.deepEqual(state.completedKeys, ["110100"]);
    // Resume: kab 2 diproses, status selesai.
    const resumed = new SchoolsScraperRunner({
      adapter: {
        fetchPortalWilayah: async () => ({ provinces, regencies }),
        searchRegencyFirstPage: async () => ({ total: 1, rows: [schoolRow("10000002", "SDN Dua")], queryUsed: "Q" }),
        searchSchoolsPage: async () => ({ total: 1, rows: [] }),
      },
      checkpoints: new CheckpointManager(cpDir),
      rawDir,
      regencyConcurrency: 1,
      logger: nullLogger(),
      jobName: "r19-crash",
    });
    const res = await resumed.run({});
    assert.equal(res.stoppedEarly, false);
    assert.equal(res.skippedRegencies, 1);
    assert.equal(res.processedNow, 1);
    state = await new CheckpointManager(cpDir).load("r19-crash");
    assert.deepEqual([...state.completedKeys].sort(), ["110100", "110200"]);
    assert.equal(state.status, "completed");
  } finally {
    rmDir(dir);
  }
});

// r19 (h): tulis atomik gagal = target tak muncul + tanpa sampah .tmp.
test("r19 atomik: tulis gagal membersihkan tmp, target tak setengah-tulis", async () => {
  const dir = tmpDir("r19-atom-");
  try {
    await assert.rejects(writeJsonAtomic(path.join(dir, "bad\0name.json"), { a: 1 }));
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    rmDir(dir);
  }
});
