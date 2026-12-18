import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = async (p) => (await readFile(path.join(ROOT, p), "utf8")).replace(/\r\n/g, "\n");

test("r19 infra: tautan covenant kanonis tanpa redirect 301", async () => {
  const coc = await read("CODE_OF_CONDUCT.md");
  assert.ok(!coc.includes("code_of_conduct.html"), "varian .html redirect 301, pakai URL kanonis");
  assert.ok(
    coc.includes("https://www.contributor-covenant.org/version/2/1/code_of_conduct/"),
    "tautan kanonis trailing-slash (HTTP 200 langsung)",
  );
});

test("r19 infra: a11y dirutekan via template Bug, bukan label manual", async () => {
  const a11y = await read("ACCESSIBILITY.md");
  assert.ok(a11y.includes("[a11y]"), "prefiks judul [a11y] wajib disebut");
  assert.ok(!a11y.includes("Buka issue label"), "pelapor tak bisa menyetel label sendiri");
  assert.ok(a11y.includes("website"), "label website tetap disebut sebagai tanggung jawab maintainer");
  const bug = await read(".github/ISSUE_TEMPLATE/bug.yml");
  const config = await read(".github/ISSUE_TEMPLATE/config.yml");
  assert.ok(bug.includes("name:") && config.includes("blank_issues_enabled: false"), "rute Bug valid");
});

test("r19 infra: smoke preview menyebut file hilang (gagal menunjuk penyebab)", async () => {
  const yml = await read(".github/workflows/deploy-preview.yml");
  const smoke = yml.slice(yml.indexOf("Smoke test studio"));
  assert.ok(!smoke.includes("do test -f dist/$p.html; done"), "loop test bisu dilarang");
  assert.ok(
    smoke.includes('test -f "dist/$f" || { echo "FATAL: dist/$f hilang'),
    "kegagalan harus mencetak nama file yang hilang",
  );
  for (const f of ["index.html", "404.html", "offline.html", "v1/catalog.json", "sdk/iki-api.mjs", "icon-512.png"]) {
    assert.ok(smoke.includes(f), `cakupan smoke harus tetap memuat ${f}`);
  }
});

test("r19 infra: artefak debug hanya berisi file yang job hasilkan", async () => {
  const yml = await read(".github/workflows/sync-national.yml");
  const dbg = yml.slice(yml.indexOf("name: debug-build-"), yml.indexOf("retention-days: 7"));
  const paths = dbg.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  assert.ok(paths.some((l) => l === "dist/v1/quality-report.json"), "quality-report wajib ada");
  assert.ok(paths.some((l) => l === "dist/v1/anomalies-sample.json"), "anomalies-sample wajib ada");
  assert.ok(!paths.some((l) => l.startsWith("logs/")), "path logs/ mati (runProbe stdout saja, tanpa step probe)");
});

test("r19 infra: dependabot grup minor+patch, major tetap satuan", async () => {
  const yml = await read(".github/dependabot.yml");
  const groups = yml.match(/^\s+groups:/gm) || [];
  assert.equal(groups.length, 3, "tiap ekosistem (npm, actions, docker) punya groups");
  assert.ok(yml.includes('"minor"') && yml.includes('"patch"'), "grup mencakup minor+patch");
  assert.ok(!yml.includes('"major"'), "major tak boleh masuk grup (wajib review manual)");
});

test("r19 infra: dockerignore paritas gitignore tanpa memotong input build", async () => {
  const ign = await read(".dockerignore");
  assert.ok(ign.split("\n").some((l) => l.trim() === ".env*"), ".env* wajib diabaikan (secret lokal)");
  assert.ok(ign.split("\n").some((l) => l.trim() === "archives/"), "archives/ wajib diabaikan (bloat konteks)");
  assert.ok(ign.includes("!LICENSE.md"), "pengecualian LICENSE.md wajib dipertahankan");
  const rules = ign.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  assert.ok(!rules.some((l) => l === "src/" || l === "src"), "src/ wajib tetap masuk konteks");
  assert.ok(!rules.some((l) => l.includes("package.json")), "package.json wajib tetap masuk konteks");
});
