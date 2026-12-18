import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const WF = (f) => path.join(ROOT, ".github", "workflows", f);
const read = (p) => fs.readFileSync(p, "utf8");
const WORKFLOWS = ["ci.yml", "sync-national.yml", "health-monitor.yml", "enrich-rolling.yml", "deploy-preview.yml"];

// Kumpulkan baris di dalam blok `run: |` (level indent lebih dalam dari `run:`).
function runBlockLines(src) {
  const lines = src.split("\n");
  const out = [];
  let indent = -1;
  for (const line of lines) {
    if (indent >= 0) {
      if (line.trim() === "" || /^\s+/.test(line)) {
        const cur = line.length - line.trimStart().length;
        if (line.trim() === "" || cur > indent) {
          out.push(line);
          continue;
        }
      }
      indent = -1;
    }
    const m = line.match(/^(\s*)run: \|\s*$/);
    if (m) indent = m[1].length;
  }
  return out;
}

describe("infra-r15: audit ronde 15", () => {
  for (const f of WORKFLOWS) {
    it(`${f} tanpa tab dan ekspresi \${{ }} seimbang`, () => {
      const src = read(WF(f));
      assert.ok(!src.includes("\t"), "ada karakter tab");
      const open = (src.match(/\$\{\{/g) || []).length;
      const close = (src.match(/\}\}/g) || []).length;
      assert.ok(open > 0 && open === close, `buka=${open} tutup=${close}`);
    });

    it(`${f} blok run: tak interpolasi inputs langsung (anti injeksi shell)`, () => {
      const hits = runBlockLines(read(WF(f))).filter((l) => l.includes("${{ inputs."));
      assert.deepEqual(hits, [], `interpolasi inputs di run:: ${hits.join(" / ")}`);
    });
  }

  it("sync: baseline cache restore terpisah dari save saat sukses", () => {
    const src = read(WF("sync-national.yml"));
    assert.ok(/uses: actions\/cache\/restore@[0-9a-f]{40}/.test(src), "restore hilang");
    assert.ok(/uses: actions\/cache\/save@[0-9a-f]{40}/.test(src), "save hilang");
    assert.ok(/Save snapshot baseline cache[\s\S]*?if: success\(\)/.test(src), "save tanpa if: success()");
    assert.ok(!src.match(/uses: actions\/cache@v\d+\s*$/m), "cache gabungan masih ada");
  });

  it("sync: celah overlay GPS tercatat di step summary", () => {
    const src = read(WF("sync-national.yml"));
    assert.ok(src.includes("enriched-skipped.txt"), "file skip hilang");
    assert.ok(src.includes("GITHUB_STEP_SUMMARY"), "summary hilang");
  });

  it("sync: push gh-pages dan upload latest retry 3x lalu gagal tegas", () => {
    const src = read(WF("sync-national.yml"));
    assert.ok(src.includes("push gh-pages gagal 3x"), "retry mirror hilang");
    assert.ok(src.includes("upload rilis latest gagal 3x"), "retry rilis hilang");
  });

  it("enrich: inputs lewat env dan upload prov retry 3x", () => {
    const src = read(WF("enrich-rolling.yml"));
    assert.ok(src.includes("PROVINCE_CODE: ${{ inputs.province_code }}"), "env prov hilang");
    assert.ok(src.includes("process.env.PROVINCE_CODE"), "verifikasi masih interpolasi");
    assert.ok(src.includes("upload rilis prov-$PROVINCE_CODE gagal 3x"), "retry prov hilang");
  });

  it("preview: pemicu mencakup scripts, seed, lock; validate crash gagal", () => {
    const src = read(WF("deploy-preview.yml"));
    for (const p of ['"scripts/**"', '"data/seed/**"', '"package-lock.json"']) {
      assert.ok(src.includes(p), `paths kurang ${p}`);
    }
    assert.ok(!src.includes("npm run validate ||"), "validate masih menelan crash");
  });

  it("health: gagal file satu issue per insiden (anti spam)", () => {
    const src = read(WF("health-monitor.yml"));
    assert.ok(src.includes("issues: write"), "permission issues hilang");
    assert.ok(src.includes("if: failure()"), "kondisi failure hilang");
    assert.ok(src.includes("gh issue create"), "pembuat issue hilang");
    assert.ok(src.includes('gh issue list --state open'), "deduplikasi hilang");
  });

  it("Dockerfile non-root + healthcheck + port konsisten", () => {
    const src = read(path.join(ROOT, "Dockerfile"));
    assert.ok(src.includes("USER node"), "USER node hilang");
    assert.ok(src.includes("HEALTHCHECK"), "HEALTHCHECK hilang");
    assert.ok(src.includes("EXPOSE 8787") && src.includes("IKI_API_PORT=8787"), "port tak konsisten");
  });

  it("wrangler: vars upstream dan TTL ada, tanpa binding tak terpakai", () => {
    const src = read(path.join(ROOT, "workers", "wrangler.toml"));
    assert.ok(src.includes('IKI_UPSTREAM_URL = "https://rizuku-v2.github.io/iki-api-id"'), "upstream hilang");
    assert.ok(src.includes('IKI_CACHE_TTL = "1800"'), "TTL hilang");
    assert.ok(!src.includes("kv_namespaces"), "kv tak dipakai worker");
  });

  it("LICENSE: rentang tahun hak cipta dan atribusi lengkap", () => {
    const src = read(path.join(ROOT, "LICENSE.md"));
    assert.ok(/Copyright \(c\) 2026-2027 RizukiDesz/.test(src), "tahun hak cipta salah");
    for (const s of ["Kemendikdasmen", "Kemdiktisaintek", "cahyadsn", "edwardsamuel"]) {
      assert.ok(src.includes(s), `atribusi kurang ${s}`);
    }
  });

  it("konkurensi deploy antre aman (tak ada force-push balapan)", () => {
    const sync = read(WF("sync-national.yml"));
    assert.ok(sync.includes('group: "iki-api-pages"'), "grup pages hilang");
    assert.ok(sync.includes("cancel-in-progress: false"), "deploy harus antre");
    const enrich = read(WF("enrich-rolling.yml"));
    assert.ok(enrich.includes("iki-api-enrich-"), "grup per provinsi hilang");
  });
});
