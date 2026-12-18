import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { HttpClient } from "../src/core/http-client.js";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { readJsonSafe, writeJsonAtomic } from "../src/core/fs-utils.js";
import { KemendikdasmenAdapter } from "../src/scrapers/kemendikdasmen-adapter.js";
import { WilayahScraperRunner, computeGeometryStats, detectRegencyType, normalizeDagriCode } from "../src/scrapers/wilayah-runner.js";
import { buildWilayahStaticApi } from "../src/builders/wilayah-builder.js";
import { buildSchoolsStaticApi } from "../src/builders/schools-sharder.js";

test("detectRegencyType & normalizeDagriCode tahan ejaan tepi", () => {
  assert.equal(detectRegencyType("Kota Depok"), "kota");
  assert.equal(detectRegencyType("Kota Adm. Jakarta Selatan"), "kota");
  assert.equal(detectRegencyType("Kota. Bogor"), "kota");
  assert.equal(detectRegencyType("Kabupaten Kotawaringin Barat"), "kabupaten");
  assert.equal(detectRegencyType("Kotawaringin Timur"), "kabupaten");
  assert.equal(detectRegencyType("Kab. Sleman"), "kabupaten");
  assert.equal(normalizeDagriCode("31"), "31");
  assert.equal(normalizeDagriCode("9"), "09");
  assert.equal(normalizeDagriCode("320101", 2), "32");
  assert.equal(normalizeDagriCode("320101", 4), "3201");
  assert.equal(normalizeDagriCode("", 2), null);
});

function createMockWilayahFetch({ kabupatenAvailable = true } = {}) {
  return async (urlStr) => {
    const url = new URL(urlStr);

    if (url.pathname.endsWith("/v2/districts")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          districts: [
            { kodeWilayah: "360", parentKodeWilayah: "", namaWilayah: "Indonesia", levelWilayah: 0 },
            { kodeWilayah: "010000", parentKodeWilayah: "360", namaWilayah: "DKI Jakarta", levelWilayah: 1, kodeWilayahBps: "31" },
            { kodeWilayah: "020000", parentKodeWilayah: "360", namaWilayah: "Jawa Barat", levelWilayah: 1, kodeWilayahBps: "32" },
            { kodeWilayah: "016300", parentKodeWilayah: "010000", namaWilayah: "Kota Adm. Jakarta Selatan", levelWilayah: 2, kodeWilayahBps: "3171" },
            { kodeWilayah: "026600", parentKodeWilayah: "020000", namaWilayah: "Kota Depok", levelWilayah: 2, kodeWilayahBps: "3276" },
          ],
        }),
      };
    }

    if (url.pathname.endsWith("/v2/geojson/provinsi")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => [
          {
            id: "prov-dki",
            kode: "010000",
            nama: "DKI Jakarta",
            kodeDagri: "31",
            polygon: {
              type: "Polygon",
              coordinates: [[[106.7, -6.3], [106.9, -6.3], [106.9, -6.1], [106.7, -6.1], [106.7, -6.3]]],
            },
          },
          {
            id: "prov-jabar",
            kode: "020000",
            nama: "Jawa Barat",
            kodeDagri: "32",
            polygon: {
              type: "Polygon",
              coordinates: [[[106.4, -7.8], [108.8, -7.8], [108.8, -5.9], [106.4, -5.9], [106.4, -7.8]]],
            },
          },
        ],
      };
    }

    if (url.pathname.endsWith("/v2/geojson/kabupaten")) {
      if (!kabupatenAvailable) {
        return { ok: false, status: 404, headers: new Headers(), body: { cancel: async () => {} } };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => [
          {
            type: "Feature",
            id: "kab-depok",
            properties: {
              kode: "026600",
              nama: "Kota Depok",
              kodeDagri: "3276",
            },
            geometry: {
              type: "Polygon",
              coordinates: [[[106.72, -6.45], [106.92, -6.45], [106.92, -6.31], [106.72, -6.31], [106.72, -6.45]]],
            },
          },
        ],
      };
    }

    return { ok: false, status: 404, headers: new Headers(), body: { cancel: async () => {} } };
  };
}

test("computeGeometryStats menghitung bbox & centroid GeoJSON secara akurat", () => {
  const stats = computeGeometryStats({
    type: "Polygon",
    coordinates: [[[106.7, -6.3], [106.9, -6.3], [106.9, -6.1], [106.7, -6.1], [106.7, -6.3]]],
  });
  assert.deepEqual(stats.bbox, [106.7, -6.3, 106.9, -6.1]);
  assert.deepEqual(stats.centroid, { lat: -6.2, lng: 106.8 });
  assert.equal(stats.vertex_count, 5);
});

test("Modul 1 & Modul 2 saling sinkron: build:schools tidak menghapus output Modul 2 & school_count terisi", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-mod2-"));
  try {
    const rawDir = path.join(tmpDir, "raw");
    const distDir = path.join(tmpDir, "dist");
    const cpDir = path.join(tmpDir, "checkpoints");

    // Seed 1 raw school in Depok with legacy "Kec. Pancoran MAS" to verify build-time re-normalization
    await writeJsonAtomic(path.join(rawDir, "schools", "regencies", "026600.json"), {
      province: { code: "020000", name: "Prov. Jawa Barat" },
      regency: { code: "026600", name: "Kota Depok" },
      schools: [
        {
          npsn: "20223819",
          name: "SMAN 1 Kota Depok",
          stage: "SMA",
          status: "N",
          hamlet: "-",
          region: {
            dapodik: {
              province_code: "020000",
              province_name: "Prov. Jawa Barat",
              regency_code: "026600",
              regency_name: "Kota Depok",
              district_code: "026600-kec-pancoran-mas",
              district_name: "Kec. Pancoran MAS",
            },
          },
          source: { enriched: true },
        },
      ],
    });

    const http = new HttpClient({ minDelayMs: 0, maxRetries: 0, fetchImpl: createMockWilayahFetch() });
    const adapter = new KemendikdasmenAdapter({ httpClient: http });
    const checkpoints = new CheckpointManager(cpDir);
    const runner = new WilayahScraperRunner({ adapter, checkpoints, rawDir });

    const scrapeRes = await runner.run({ includeKabupatenGeo: true });
    assert.equal(scrapeRes.provincesCount, 2);
    assert.equal(scrapeRes.regenciesCount, 2);
    assert.equal(scrapeRes.geoProvincesCount, 2);
    assert.equal(scrapeRes.geoRegenciesCount, 1);
    assert.equal(scrapeRes.checkpointStatus, "completed");

    // Build Modul 1 -> Modul 2 -> Modul 1 lagi (cek anti-collision)
    await buildSchoolsStaticApi({ rawDir, distDir });
    const { meta } = await buildWilayahStaticApi({ rawDir, distDir });
    await buildSchoolsStaticApi({ rawDir, distDir });

    assert.equal(meta.totals.provinces, 2);
    assert.equal(meta.totals.regencies, 2);
    assert.equal(meta.totals.geojson_provinces, 2);
    assert.equal(meta.totals.geojson_regencies, 1);

    // Pastikan buildSchoolsStaticApi ke-2 tidak menghapus file Modul 2
    const crosswalk = await readJsonSafe(path.join(distDir, "v1", "wilayah", "crosswalk.json"));
    assert.equal(crosswalk.provinces_dapodik_to_kemendagri["010000"], "31");
    assert.equal(crosswalk.provinces_kemendagri_to_dapodik["32"], "020000");
    assert.equal(crosswalk.bps_to_dapodik["3276"], "026600");

    // Pastikan school_count terisi di provinces & regencies Modul 2
    const natProvs = await readJsonSafe(path.join(distDir, "v1", "wilayah", "national", "provinces.json"));
    const jabarProv = natProvs.find((p) => p.dapodik_code === "020000");
    assert.equal(jabarProv.school_count, 1);

    const jabarRegsByDagri = await readJsonSafe(
      path.join(distDir, "v1", "wilayah", "by-dagri", "regencies", "32.json")
    );
    assert.equal(jabarRegsByDagri.length, 1);
    assert.equal(jabarRegsByDagri[0].name_short, "Kota Depok");
    assert.equal(jabarRegsByDagri[0].school_count, 1);

    // Pastikan build-time re-normalization memperbaiki "Kec. Pancoran MAS" -> "Kec. Pancoran Mas"
    const distShard = await readJsonSafe(
      path.join(distDir, "v1", "schools", "district", "020000", "026600-kec-pancoran-mas.json")
    );
    assert.equal(distShard.district_name, "Kec. Pancoran Mas");
    assert.equal(distShard.data[0].district_name, "Kec. Pancoran Mas");

    const jabarGeo = await readJsonSafe(path.join(distDir, "v1", "geojson", "provinsi", "32.geojson"));
    assert.equal(jabarGeo.type, "Feature");
    assert.equal(jabarGeo.properties.kemendagri_code, "32");

    const csvText = gunzipSync(await readFile(path.join(distDir, "releases", "wilayah-indonesia.csv.gz")))
      .toString("utf8");
    assert.ok(csvText.includes("026600"));
    assert.ok(csvText.includes("3276"));

    const geoGz = JSON.parse(
      gunzipSync(await readFile(path.join(distDir, "releases", "provinces-indonesia.geojson.gz"))).toString("utf8")
    );
    assert.equal(geoGz.type, "FeatureCollection");
    assert.equal(geoGz.features.length, 2);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("WilayahScraperRunner tetap sukses jika GeoJSON kabupaten mengembalikan 404", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-mod2-fallback-"));
  try {
    const http = new HttpClient({
      minDelayMs: 0,
      maxRetries: 0,
      fetchImpl: createMockWilayahFetch({ kabupatenAvailable: false }),
    });
    const adapter = new KemendikdasmenAdapter({ httpClient: http });
    const checkpoints = new CheckpointManager(path.join(tmpDir, "cp"));
    const runner = new WilayahScraperRunner({ adapter, checkpoints, rawDir: path.join(tmpDir, "raw") });

    const res = await runner.run({ includeKabupatenGeo: true });
    assert.equal(res.geoProvincesCount, 2);
    assert.equal(res.geoRegenciesCount, 0);
    assert.equal(res.checkpointStatus, "completed");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
