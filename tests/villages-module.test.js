import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { HttpClient } from "../src/core/http-client.js";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { VillagesScraperRunner, parseCsv, matchDistrictName } from "../src/scrapers/villages-runner.js";
import { buildVillagesStaticApi } from "../src/builders/villages-builder.js";
import { readJsonSafe, writeJsonAtomic, ensureDir } from "../src/core/fs-utils.js";

const SAMPLE = {
  "provinces.csv": "32,JAWA BARAT\n",
  "regencies.csv": "3276,32,KOTA DEPOK\n",
  "districts.csv": "3276010,3276,PANCORAN MAS\n3276020,3276,BEJI\n",
  "villages.csv": "3276010001,3276010,DEPOK JAYA\n3276010002,3276010,PANCORAN MAS\n3276020001,3276020,BEJI\n",
};

test("buildVillagesStaticApi menolak payload desa kosong (array kosong truthy)", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ikiapi-vil-empty-"));
  try {
    await writeJsonAtomic(path.join(tmpDir, "raw", "wilayah-villages", "villages-national.json"), {
      districts: [],
      villages: [],
    });
    await assert.rejects(
      () => buildVillagesStaticApi({ rawDir: path.join(tmpDir, "raw"), distDir: path.join(tmpDir, "dist") }),
      /kosong/
    );
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("parseCsv dan matchDistrictName menangani nama kecamatan", () => {
  assert.deepEqual(parseCsv("a,b,c\n")[0], ["a", "b", "c"]);
  assert.deepEqual(parseCsv('"a""b",c\n')[0], ['a"b', "c"]);
  assert.deepEqual(parseCsv('"a,b",c\n')[0], ["a,b", "c"]);
  assert.equal(matchDistrictName("Kec. Pancoran Mas", "PANCORAN MAS"), true);
  assert.equal(matchDistrictName("Kec. Beji", "PANCORAN MAS"), false);
});

test("VillagesScraperRunner + builder menulis shard per kab dan index", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ikiapi-vil-"));
  try {
    const mockFetch = async (url) => {
      const file = String(url).split("/").pop();
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => SAMPLE[file] || "",
        json: async () => ({}),
      };
    };
    const http = new HttpClient({ minDelayMs: 0, maxRetries: 0, fetchImpl: mockFetch });
    const checkpoints = new CheckpointManager(path.join(tmpDir, "cp"));
    const runner = new VillagesScraperRunner({ httpClient: http, checkpoints, rawDir: path.join(tmpDir, "raw"), source: "edwardsamuel" });
    const res = await runner.run({ minVillages: 0 });
    assert.equal(res.provincesCount, 1);
    assert.equal(res.villagesCount, 3);
    await assert.rejects(() => runner.run(), /tampak rusak/);

    // siapkan crosswalk + district sekolah agar match terhitung
    const v1w = path.join(tmpDir, "dist", "v1", "wilayah");
    await ensureDir(path.join(v1w, "districts"));
    await writeJsonAtomic(path.join(v1w, "crosswalk.json"), {
      regencies_dapodik_to_kemendagri: { "026600": "3276" },
      regencies_kemendagri_to_dapodik: { "3276": "026600" },
      provinces_dapodik_to_kemendagri: { "020000": "32" },
      provinces_kemendagri_to_dapodik: { "32": "020000" },
    });
    await writeJsonAtomic(path.join(v1w, "districts", "026600.json"), [
      { code: "026600-kec-pancoran-mas", regency_code: "026600", province_code: "020000", province_name: "Jawa Barat", regency_name: "Kota Depok", name: "Kec. Pancoran Mas" },
      { code: "026600-kec-beji", regency_code: "026600", province_code: "020000", province_name: "Jawa Barat", regency_name: "Kota Depok", name: "Kec. Beji" },
    ]);

    const { meta } = await buildVillagesStaticApi({
      rawDir: path.join(tmpDir, "raw"),
      distDir: path.join(tmpDir, "dist"),
    });
    assert.equal(meta.totals.villages, 3);
    assert.equal(meta.totals.districts, 2);

    const shard = await readJsonSafe(path.join(tmpDir, "dist", "v1", "wilayah", "villages", "regency", "3276.json"));
    assert.equal(shard.total_villages, 3);
    assert.equal(shard.regency_dapodik_code, "026600");
    const names = Object.fromEntries(shard.districts.map((d) => [d.dapodik_district_code, d.village_count]));
    assert.equal(names["026600-kec-pancoran-mas"], 2);
    assert.equal(names["026600-kec-beji"], 1);
    assert.equal(meta.totals.matched_districts, 2);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
