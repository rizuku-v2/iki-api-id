import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { readJsonSafe, writeJsonAtomic } from "../src/core/fs-utils.js";
import { buildSchoolsStaticApi } from "../src/builders/schools-sharder.js";

test("buildSchoolsStaticApi membuat shard wilayah, district lengkap, NPSN 2/5, sanitasi, dan gzip", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-build-"));
  try {
    const rawDir = path.join(tmpDir, "raw");
    const distDir = path.join(tmpDir, "dist");

    await writeJsonAtomic(path.join(rawDir, "schools", "districts", "026601.json"), {
      semester_id: "20252",
      province: { code: "020000", name: "Prov. Jawa Barat" },
      regency: { code: "026600", name: "Kota Depok" },
      district: { code: "026601", name: "Kec. Cimanggis" },
      schools: [
        {
          npsn: "20228801",
          name: "SDN Harjamukti 1",
          stage: "SD",
          status: "N",
          accreditation: "A",
          address: "Jl. Alternatif Cibubur, No. 1",
          coordinates: { lat: -6.3738, lng: 106.8901 },
          region: {
            dapodik: {
              province_code: "020000",
              province_name: "Prov. Jawa Barat",
              regency_code: "026600",
              regency_name: "Kota Depok",
              district_code: "026601",
              district_name: "Kec. Cimanggis",
            },
          },
          stats: { students: 420, teachers: 22, classrooms: 14 },
          source: { semester_id: "20252" },
        },
        {
          npsn: "20228801",
          name: "DUPLIKAT HARUS DIABAIKAN",
          stage: "SD",
          status: "N",
        },
        {
          npsn: "../INVALID",
          name: "MALFORMED NPSN HARUS DIABAIKAN",
          stage: "SD",
          status: "N",
        },
        {
          npsn: "P9984383",
          name: "PKBM Madani",
          stage: "PKBM",
          status: "S",
          accreditation: null,
          address: null,
          coordinates: null,
          region: {
            dapodik: {
              province_code: "020000",
              province_name: "Prov. Jawa Barat",
              regency_code: "026600",
              regency_name: "Kota Depok",
              district_code: "026601",
              district_name: "Kec. Cimanggis",
            },
          },
          stats: { students: 85, teachers: 8, classrooms: 4 },
          source: { semester_id: "20252" },
        },
      ],
    });

    const { meta } = await buildSchoolsStaticApi({ rawDir, distDir });
    assert.equal(meta.totals.schools, 2);
    assert.equal(meta.totals.duplicates_skipped, 1);
    assert.equal(meta.totals.invalid_skipped, 1);
    assert.equal(meta.shards.district_files, 1);
    assert.equal(meta.shards.npsn_files, 2);

    const npsnFormal = await readJsonSafe(path.join(distDir, "v1", "schools", "npsn", "20", "20228.json"));
    assert.deepEqual(npsnFormal["20228801"], ["020000", "026601"]);

    const npsnNonFormal = await readJsonSafe(path.join(distDir, "v1", "schools", "npsn", "P9", "P9984.json"));
    assert.deepEqual(npsnNonFormal["P9984383"], ["020000", "026601"]);

    const districtShard = await readJsonSafe(
      path.join(distDir, "v1", "schools", "district", "020000", "026601.json")
    );
    assert.equal(districtShard.total, 2);
    assert.equal(districtShard.district_name, "Kec. Cimanggis");
    assert.equal(districtShard.regency_name, "Kota Depok");
    assert.equal(districtShard.province_name, "Prov. Jawa Barat");

    const ndjsonLines = gunzipSync(await readFile(path.join(distDir, "releases", "schools-full.ndjson.gz")))
      .toString("utf8")
      .trim()
      .split("\n");
    assert.equal(ndjsonLines.length, 2);

    const csvText = gunzipSync(await readFile(path.join(distDir, "releases", "schools-full.csv.gz")))
      .toString("utf8");
    assert.ok(csvText.includes('"Jl. Alternatif Cibubur, No. 1"'));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
