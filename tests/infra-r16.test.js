import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = async (p) => (await readFile(path.join(ROOT, p), "utf8")).replace(/\r\n/g, "\n");

const WORKFLOWS = [
  ".github/workflows/ci.yml",
  ".github/workflows/deploy-preview.yml",
  ".github/workflows/enrich-rolling.yml",
  ".github/workflows/sync-national.yml",
  ".github/workflows/health-monitor.yml",
];

function jobBlock(yml, job) {
  const start = yml.search(new RegExp(`^  ${job}:\\s*$`, "m"));
  assert.ok(start !== -1, `job ${job} ada`);
  const rest = yml.slice(start).replace(/^[^\n]*\n/, "");
  const next = rest.search(/^  [a-z0-9][a-z0-9-]*:\s*$/m);
  return next === -1 ? rest : rest.slice(0, next);
}

test("r16 infra: semua uses: dipin commit SHA + komentar versi (tanpa tag mutable)", async () => {
  for (const f of WORKFLOWS) {
    const yml = await read(f);
    const uses = [...yml.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map((m) => m[1]);
    assert.ok(uses.length > 0, `${f} punya uses:`);
    for (const u of uses) {
      assert.match(u, /^[^@]+@[0-9a-f]{40}$/, `${f}: ${u} harus commit SHA 40-hex`);
    }
    const bare = yml.match(/uses:\s*\S+@v\d+\s*$/gm);
    assert.ok(!bare, `${f} tanpa tag mutable: ${bare}`);
  }
});

test("r16 infra: izin GITHUB_TOKEN eksplisit per job (tanpa blok top-level)", async () => {
  const jobs = {
    ".github/workflows/ci.yml": ["test"],
    ".github/workflows/deploy-preview.yml": ["build-sample"],
    ".github/workflows/enrich-rolling.yml": ["enrich-province-matrix", "publish-province-bundle"],
    ".github/workflows/sync-national.yml": ["scrape-wilayah", "scrape-schools-matrix", "build-and-publish"],
    ".github/workflows/health-monitor.yml": ["check-health"],
  };
  for (const [f, names] of Object.entries(jobs)) {
    const yml = await read(f);
    assert.ok(!/^permissions:/m.test(yml), `${f} tanpa permissions top-level`);
    for (const job of names) {
      assert.match(jobBlock(yml, job), /^    permissions:/m, `${f} job ${job} punya permissions`);
    }
  }
});

test("r16 infra: job scrape hanya baca, tulis hanya di job publish", async () => {
  const sync = await read(".github/workflows/sync-national.yml");
  for (const job of ["scrape-wilayah", "scrape-schools-matrix"]) {
    const block = jobBlock(sync, job);
    assert.ok(block.includes("contents: read"), `${job} read`);
    assert.ok(!block.includes("contents: write"), `${job} tanpa write`);
  }
  const build = jobBlock(sync, "build-and-publish");
  assert.ok(build.includes("contents: write") && build.includes("pages: write") && build.includes("id-token: write"));
  const enrich = await read(".github/workflows/enrich-rolling.yml");
  const matrix = jobBlock(enrich, "enrich-province-matrix");
  assert.ok(matrix.includes("contents: read") && !matrix.includes("contents: write"));
  assert.ok(jobBlock(enrich, "publish-province-bundle").includes("contents: write"));
  const health = await read(".github/workflows/health-monitor.yml");
  assert.ok(jobBlock(health, "check-health").includes("issues: write"));
  assert.ok(!health.includes("contents: write"));
});

test("r16 infra: checkout tanpa kredensial persisten di git config", async () => {
  for (const f of WORKFLOWS) {
    const yml = await read(f);
    const checkouts = (yml.match(/uses:\s*actions\/checkout@/g) || []).length;
    const nopersist = (yml.match(/persist-credentials:\s*false/g) || []).length;
    assert.equal(nopersist, checkouts, `${f}: ${checkouts} checkout semua persist-credentials false`);
  }
});

test("r16 infra: purge jsDelivr pakai retry/timeout + agregat gagal ke ringkasan", async () => {
  const sync = await read(".github/workflows/sync-national.yml");
  assert.ok(sync.includes("--retry 2"), "curl retry");
  assert.ok(sync.includes("--connect-timeout 10"), "curl connect timeout");
  assert.ok(sync.includes("--max-time 30"), "curl max time");
  assert.ok(sync.includes("PURGE_FAIL"), "counter gagal purge");
  assert.ok(sync.includes("gagal purge") && sync.includes("GITHUB_STEP_SUMMARY"), "peringatan campur versi ke ringkasan");
});

test("r16 infra: SHA256SUMS.txt diunggah terakhir (tanpa jendela checksum basi)", async () => {
  const sync = await read(".github/workflows/sync-national.yml");
  const gzAt = sync.indexOf('gh release upload "$TAG" dist/releases/*.gz');
  const shaAt = sync.indexOf('gh release upload "$TAG" dist/releases/SHA256SUMS.txt');
  assert.ok(gzAt !== -1 && shaAt !== -1 && gzAt < shaAt, "data .gz dulu, SHA256SUMS terakhir");
  assert.ok(!sync.includes('gh release upload "$TAG" dist/releases/* --clobber'), "tanpa glob campur sekali jalan");
  const createAt = sync.indexOf("gh release create");
  assert.ok(createAt !== -1 && sync.indexOf("dist/releases/SHA256SUMS.txt", createAt) > sync.indexOf("dist/releases/*.gz", createAt));
});

test("r16 infra: overlay GPS kosong total menggagalkan build national-enriched", async () => {
  const sync = await read(".github/workflows/sync-national.yml");
  assert.ok(sync.includes("Gagalkan build bila overlay GPS kosong total"), "step guard ada");
  assert.ok(sync.includes("ls /tmp/enriched/*.json"), "hitung file enrich");
});

test("r16 infra: mirror gh-pages gagal tulis panduan pemulihan ke ringkasan", async () => {
  const sync = await read(".github/workflows/sync-national.yml");
  const at = sync.indexOf("## FATAL: mirror gh-pages gagal");
  assert.ok(at !== -1, "peringatan campur versi Pages vs jsDelivr");
  assert.ok(sync.indexOf("git push --force origin gh-pages", at) !== -1, "ada perintah pemulihan manual");
});

test("r16 infra: Dockerfile pin digest, non-root, tanpa install, port ikut env", async () => {
  const df = await read("Dockerfile");
  assert.match(df, /^FROM node:26-alpine@sha256:[0-9a-f]{64}/m, "base image pin digest");
  assert.ok(!/npm\s+(ci|install)/.test(df), "tanpa npm install di image runtime");
  assert.ok(df.includes("USER node"), "jalan sebagai non-root");
  assert.ok(df.includes("NODE_ENV=production"), "NODE_ENV produksi");
  const cmd = df.match(/^CMD \[.*\]$/m)[0];
  assert.ok(!cmd.includes("--port"), "CMD tanpa --port agar IKI_API_PORT efektif");
  assert.ok(cmd.includes("--host"), "CMD tetap pin --host kontainer");
  assert.ok(df.includes("process.env.IKI_API_PORT"), "HEALTHCHECK ikut port env");
  assert.ok(df.includes("EXPOSE 8787"), "EXPOSE bawaan 8787");
});

test("r16 infra: .dockerignore memangkas konteks tapi menyimpan LICENSE", async () => {
  const di = await read(".dockerignore");
  for (const p of ["data/", "node_modules/", "tests/", "scripts/", "workers/", ".git/"]) {
    assert.ok(di.includes(p), `abaikan ${p}`);
  }
  assert.ok(di.includes("!LICENSE.md"), "LICENSE tetap masuk image");
});

test("r16 infra: wrangler compatibility_date segar format ISO", async () => {
  const toml = await read("workers/wrangler.toml");
  const m = toml.match(/^compatibility_date\s*=\s*"(\d{4}-\d{2}-\d{2})"/m);
  assert.ok(m, "compatibility_date ada");
  assert.ok(m[1] >= "2026-12-01", `tanggal ${m[1]} tidak usang`);
});

test("r16 infra: SECURITY.md klaim pin SHA dan izin minimal", async () => {
  const sec = await read("SECURITY.md");
  assert.ok(sec.includes("commit SHA"), "klaim pin SHA");
  assert.ok(sec.includes("digest"), "klaim pin digest");
  assert.ok(sec.includes("izin minimal per job"), "klaim izin minimal");
});

test("r16 infra: hygiene YAML tanpa tab, kunci wajib ada", async () => {
  const ymlFiles = [...WORKFLOWS, ".github/dependabot.yml", ".github/ISSUE_TEMPLATE/bug.yml", ".github/ISSUE_TEMPLATE/data.yml", ".github/ISSUE_TEMPLATE/config.yml"];
  for (const f of ymlFiles) {
    const yml = await read(f);
    assert.ok(!yml.includes("\t"), `${f} tanpa tab`);
  }
  for (const f of WORKFLOWS) {
    const yml = await read(f);
    assert.match(yml, /^name: /m, `${f} punya name`);
    assert.match(yml, /^on:/m, `${f} punya on`);
    assert.match(yml, /^jobs:/m, `${f} punya jobs`);
  }
});

test("r16 infra: resvg pin eksak tanpa postinstall (rantai pasok stabil)", async () => {
  const pkg = JSON.parse(await read("package.json"));
  assert.equal(pkg.devDependencies["@resvg/resvg-js"], "2.6.2", "versi eksak tanpa rentang");
  const scripts = JSON.stringify(pkg.scripts);
  assert.ok(!scripts.includes("postinstall"), "tanpa skrip postinstall");
});
