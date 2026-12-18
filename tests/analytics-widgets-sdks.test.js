import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { readJsonSafe, writeGzipLinesAtomic, writeJsonAtomic } from "../src/core/fs-utils.js";
import { buildAnalyticsApi } from "../src/builders/analytics-builder.js";
import { buildSearchAndSdk } from "../src/builders/search-builder.js";
import { buildDocsSite } from "../src/builders/docs-builder.js";
import { SlidingWindowLimiter, resolveClientIp, safeKeyEqual, startIkiApiServer } from "../src/server/api-server.js";

test("limiter: Retry-After presisi + eviksi bucket basi dulu", () => {
  const lim = new SlidingWindowLimiter({ windowMs: 60000, maxRequests: 2 });
  assert.equal(lim.check("1.1.1.1").allowed, true);
  assert.equal(lim.check("1.1.1.1").allowed, true);
  const blocked = lim.check("1.1.1.1");
  assert.equal(blocked.allowed, false);
  // Baru saja menghabiskan kuota: tunggu ~60 dtk, bukan default mentah bila logika berubah.
  assert.ok(blocked.retryAfterSec >= 59 && blocked.retryAfterSec <= 60, `retryAfter=${blocked.retryAfterSec}`);

  // Eviksi: bucket basi (semua hit kedaluwarsa) dihapus dulu, penyerang aktif dipertahankan.
  const now = Date.now();
  lim.buckets.set("basi", [now - 61000, now - 62000]);
  lim.buckets.set("aktif", [now - 1000, now - 2000]);
  lim.evictStaleBucket(now);
  assert.equal(lim.buckets.has("basi"), false);
  assert.equal(lim.buckets.has("aktif"), true);
});

test("server: XFF hanya dari proxy privat, kunci timing-safe", async () => {
  const req = (ip, xff) => ({ socket: { remoteAddress: ip }, headers: xff ? { "x-forwarded-for": xff } : {} });
  assert.equal(resolveClientIp(req("203.0.113.9", "1.2.3.4")), "203.0.113.9");
  assert.equal(resolveClientIp(req("127.0.0.1", "1.2.3.4")), "1.2.3.4");
  assert.equal(resolveClientIp(req("172.18.0.1", "1.2.3.4")), "1.2.3.4");
  assert.equal(resolveClientIp(req("::ffff:10.0.0.2", "1.2.3.4")), "1.2.3.4");
  assert.equal(resolveClientIp(req("203.0.113.9", null)), "203.0.113.9");
  assert.equal(safeKeyEqual("kunci-rahasia", "kunci-rahasia"), true);
  assert.equal(safeKeyEqual("salah", "kunci-rahasia"), false);
  assert.equal(safeKeyEqual("", "kunci-rahasia"), false);
  assert.equal(safeKeyEqual("kunci-rahasia", ""), false);

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-auth-"));
  try {
    await writeJsonAtomic(path.join(tmpDir, "v1", "quality-report.json"), { overall_status: "passed" });
    const started = await startIkiApiServer({ distDir: tmpDir, host: "127.0.0.1", port: 0, apiKey: "kunci-rahasia" });
    try {
      const base = `http://127.0.0.1:${started.port}`;
      assert.equal((await fetch(`${base}/v1/quality`)).status, 401);
      assert.equal((await fetch(`${base}/v1/quality`, { headers: { "X-API-Key": "salah" } })).status, 401);
      assert.equal((await fetch(`${base}/v1/quality`, { headers: { "X-API-Key": "kunci-rahasia" } })).status, 200);
      assert.equal((await fetch(`${base}/v1/quality`, { headers: { Authorization: "Bearer kunci-rahasia" } })).status, 200);
      assert.equal((await fetch(`${base}/v1/health`)).status, 200);
    } finally {
      await new Promise((resolve) => started.server.close(resolve));
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("buildAnalyticsApi menghitung agregasi nasional, provinsi, rasio guru-siswa, infrastruktur, & rankings", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-analytics-"));
  try {
    await writeGzipLinesAtomic(path.join(tmpDir, "releases", "schools-full.ndjson.gz"), [
      JSON.stringify({
        npsn: "20223819",
        name: "SMAN 1 Kota Depok",
        stage: "SMA",
        status: "N",
        accreditation: "A",
        postal_code: "16432",
        coordinates: { lat: -6.3951, lng: 106.8146 },
        region: { dapodik: { province_code: "020000", province_name: "Jawa Barat", regency_code: "026600", regency_name: "Kota Depok" } },
        infrastructure: { electricity_source: "PLN", internet_primary: "Fibre Optic" },
        stats: { students: 1000, teachers: 50, study_groups: 30 },
        source: { enriched: true },
      }) + "\n",
      JSON.stringify({
        npsn: "20229901",
        name: "SMKS Harapan Depok",
        stage: "SMK",
        status: "S",
        accreditation: "B",
        postal_code: "16432",
        coordinates: null,
        region: { dapodik: { province_code: "020000", province_name: "Jawa Barat", regency_code: "026600", regency_name: "Kota Depok" } },
        infrastructure: { electricity_source: "PLN", internet_primary: "Tidak Ada" },
        stats: { students: 400, teachers: 20, study_groups: 12 },
        source: { enriched: true },
      }) + "\n",
    ]);

    const res = await buildAnalyticsApi({ distDir: tmpDir });
    assert.equal(res.totals.schools, 2);
    assert.equal(res.totals.students, 1400);
    assert.equal(res.totals.teachers, 70);

    const national = await readJsonSafe(path.join(tmpDir, "v1", "analytics", "national.json"));
    assert.equal(national.rates_pct.accreditation_a_pct, 50);
    assert.equal(national.rates_pct.negeri_pct, 50);
    assert.equal(national.rates_pct.pln_pct, 100);
    assert.equal(national.rates_pct.internet_pct, 50);
    assert.equal(national.ratios.student_per_teacher, 20);

    const prov = await readJsonSafe(path.join(tmpDir, "v1", "analytics", "province", "020000.json"));
    assert.equal(prov.regencies_count, 1);
    assert.equal(prov.regencies[0].code, "026600");

    const rankings = await readJsonSafe(path.join(tmpDir, "v1", "analytics", "rankings.json"));
    assert.equal(rankings.top_provinces_by_schools[0].code, "020000");

    // Verify REST API server exposes /v1/analytics/national
    const started = await startIkiApiServer({ distDir: tmpDir, host: "127.0.0.1", port: 0 });
    try {
      const r = await fetch(`http://127.0.0.1:${started.port}/v1/analytics/national`);
      assert.equal(r.status, 200);
      const body = await r.json();
      assert.equal(body.data.totals.schools, 2);

      // Soket mati / tulis gagal tidak boleh melempar keluar handler.
      const deadRes = {
        destroyed: false,
        writableEnded: false,
        headersSent: false,
        on() {},
        setHeader() {},
        writeHead() {
          throw new Error("socket mati");
        },
        end() {},
      };
      started.server.emit(
        "request",
        { method: "GET", url: "/v1/analytics/national", headers: {}, socket: { remoteAddress: "127.0.0.1" } },
        deadRes
      );
      started.server.emit(
        "request",
        { method: "OPTIONS", url: "/", headers: {}, socket: { remoteAddress: "127.0.0.1" } },
        deadRes
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
      const r2 = await fetch(`http://127.0.0.1:${started.port}/v1/analytics/national`);
      assert.equal(r2.status, 200);
    } finally {
      await new Promise((resolve) => started.server.close(resolve));
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("buildSearchAndSdk & buildDocsSite menyalin Multi-Language SDKs, Web Components, dan aset PWA", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-pwa-"));
  try {
    await writeJsonAtomic(path.join(tmpDir, "v1", "catalog.json"), {
      name: "IkiApi",
      generated_at: "2026-12-06T12:00:00.000Z",
    });
    await buildSearchAndSdk({ distDir: tmpDir });
    await buildDocsSite({ distDir: tmpDir });

    const pySdk = await readFile(path.join(tmpDir, "sdk", "iki-api.py"), "utf8");
    const phpSdk = await readFile(path.join(tmpDir, "sdk", "IkiApiClient.php"), "utf8");
    const widgetJs = await readFile(path.join(tmpDir, "widgets", "iki-api-widgets.mjs"), "utf8");
    const manifest = await readJsonSafe(path.join(tmpDir, "manifest.webmanifest"));
    const sw = await readFile(path.join(tmpDir, "sw.js"), "utf8");
    const landing = await readFile(path.join(tmpDir, "index.html"), "utf8");
    const sekolah = await readFile(path.join(tmpDir, "sekolah.html"), "utf8");

    assert.ok(pySdk.includes("class IkiApiClient"));
    assert.ok(phpSdk.includes("class IkiApiClient"));
    assert.ok(widgetJs.includes("iki-api-region-picker"));
    assert.ok(widgetJs.includes("iki-api-school-picker"));
    assert.equal(manifest.short_name, "IkiApi");
    assert.ok(sw.includes("CACHE_NAME"));
    assert.ok(landing.includes("./sekolah.html"));
    assert.ok(sekolah.includes("btn-export-csv") && sekolah.includes("btn-export-geo"));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
