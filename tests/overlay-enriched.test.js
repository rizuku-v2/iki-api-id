import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mergeEnrichedSchool, overlayEnriched } from "../scripts/overlay-enriched.mjs";

test("CLI overlay berjalan lintas platform: tanpa argumen tampilkan bantuan + exit 2", () => {
  const scriptPath = fileURLToPath(new URL("../scripts/overlay-enriched.mjs", import.meta.url));
  let code = 0;
  let stderr = "";
  try {
    execFileSync(process.execPath, [scriptPath], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    code = err.status ?? 1;
    stderr = String(err.stderr || "");
  }
  assert.equal(code, 2);
  assert.match(stderr, /Pakai: node scripts\/overlay-enriched\.mjs/);
});

test("mergeEnrichedSchool hanya mengisi yang null, nilai segar menang", () => {
  const fresh = {
    npsn: "20223819",
    name: "SMAN 1 Kota Depok",
    accreditation: "A",
    address: null,
    coordinates: null,
    stats: { students: 1000, teachers: null },
    source: { school_id: "x", enriched: false },
  };
  const enriched = {
    npsn: "20223819",
    accreditation: "B",
    address: "Jl. Baru",
    coordinates: { lat: -6.39, lng: 106.81 },
    stats: { students: 900, teachers: 50 },
    source: { school_id: "x", enriched: true },
  };
  const filled = mergeEnrichedSchool(fresh, enriched);
  assert.equal(fresh.accreditation, "A");
  assert.equal(fresh.address, "Jl. Baru");
  assert.deepEqual(fresh.coordinates, { lat: -6.39, lng: 106.81 });
  assert.equal(fresh.stats.students, 1000);
  assert.equal(fresh.stats.teachers, 50);
  assert.equal(fresh.source.enriched, false);
  assert.equal(filled, 3);
});

test("mergeEnrichedSchool tidak menyentuh field non-enrich", () => {
  const fresh = { npsn: "1", name: "Baru", stage: "SMA" };
  const enriched = { npsn: "1", name: "Lama", stage: "SMK", coordinates: { lat: 1, lng: 2 } };
  mergeEnrichedSchool(fresh, enriched);
  assert.equal(fresh.name, "Baru");
  assert.equal(fresh.stage, "SMA");
  assert.deepEqual(fresh.coordinates, { lat: 1, lng: 2 });
});

test("overlayEnriched: sekolah baru dipertahankan, hilang dilewati", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-ovl-"));
  try {
    const freshDir = path.join(tmp, "fresh");
    const enrDir = path.join(tmp, "enr");
    await import("node:fs/promises").then((m) => Promise.all([m.mkdir(freshDir), m.mkdir(enrDir)]));
    await writeFile(path.join(freshDir, "016000.json"), JSON.stringify({
      total: 2,
      schools: [
        { npsn: "20100104", name: "SMK Kartini", coordinates: null },
        { npsn: "20199999", name: "Sekolah Baru Upstream", coordinates: null },
      ],
    }));
    await writeFile(path.join(enrDir, "016000.json"), JSON.stringify({
      scraped_at: "2026-12-01",
      schools: [
        { npsn: "20100104", name: "SMK Kartini", coordinates: { lat: -6.1, lng: 106.8 } },
        { npsn: "20000000", name: "Sudah Tutup", coordinates: { lat: 0, lng: 0 } },
      ],
    }));
    const stats = overlayEnriched({ freshDir, enrichedDir: enrDir });
    assert.equal(stats.files, 1);
    assert.equal(stats.matched, 1);
    assert.equal(stats.freshOnly, 1);
    assert.equal(stats.enrichedOnly, 1);
    const out = JSON.parse(await readFile(path.join(freshDir, "016000.json"), "utf8"));
    assert.equal(out.schools.length, 2);
    assert.deepEqual(out.schools[0].coordinates, { lat: -6.1, lng: 106.8 });
    assert.equal(out.schools[1].coordinates, null);
    assert.ok(out.enriched_overlay.applied_at);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("overlayEnriched menandai enriched=true pada sekolah yang menerima field", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "iki-api-ovf-"));
  try {
    const freshDir = path.join(tmp, "fresh");
    const enrDir = path.join(tmp, "enr");
    await import("node:fs/promises").then((m) => Promise.all([m.mkdir(freshDir), m.mkdir(enrDir)]));
    await writeFile(path.join(freshDir, "026600.json"), JSON.stringify({
      schools: [{ npsn: "20223819", coordinates: null, source: { school_id: "x", enriched: false } }],
    }));
    await writeFile(path.join(enrDir, "026600.json"), JSON.stringify({
      schools: [{ npsn: "20223819", coordinates: { lat: 1, lng: 2 }, source: { school_id: "x", enriched: true, enriched_at: "2026-12-01" } }],
    }));
    overlayEnriched({ freshDir, enrichedDir: enrDir });
    const out = JSON.parse(await readFile(path.join(freshDir, "026600.json"), "utf8"));
    assert.equal(out.schools[0].source.enriched, true);
    assert.equal(out.schools[0].source.enriched_at, "2026-12-01");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
