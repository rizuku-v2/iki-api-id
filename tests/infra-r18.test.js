import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = async (p) => (await readFile(path.join(ROOT, p), "utf8")).replace(/\r\n/g, "\n");

const WORKFLOWS = [
  ".github/workflows/ci.yml",
  ".github/workflows/enrich-rolling.yml",
  ".github/workflows/sync-national.yml",
  ".github/workflows/health-monitor.yml",
  ".github/workflows/deploy-preview.yml",
];

// Kumpulkan baris di dalam blok `run: |` (di sinilah injeksi shell bisa hidup;
// `env:`/`if:`/`name:` tidak dievaluasi shell).
function runBlockLines(yml) {
  const out = [];
  const lines = yml.split("\n");
  let indent = -1;
  for (const line of lines) {
    if (indent < 0) {
      const m = line.match(/^(\s*)run:\s*\|\s*$/);
      if (m) indent = m[1].length;
      continue;
    }
    if (line.trim() === "" || /^\s+/.test(line) || line.length > indent) {
      if (line.trim() !== "" && line.search(/\S/) <= indent) {
        indent = -1;
        continue;
      }
      out.push(line);
      continue;
    }
    indent = -1;
  }
  return out;
}

test("r18 infra: tanpa interpolasi input-user di blok run (anti script-injection)", async () => {
  // Vektor: inputs/event/ref/head_ref bisa dikuasai pendispatch/cabang jahat.
  const dangerous = ["inputs.", "github.event", "github.ref", "github.head_ref", "github.base_ref"];
  for (const wf of WORKFLOWS) {
    const runs = runBlockLines(await read(wf)).join("\n");
    for (const vec of dangerous) {
      assert.ok(
        !runs.includes("${{ " + vec) && !runs.includes("${{" + vec),
        `${wf}: blok run menginterpolasi \${{ ${vec}... }} (pindah ke env:)`,
      );
    }
  }
});

test("r18 infra: sanitasi enriched_provinces sebelum tulis GITHUB_OUTPUT", async () => {
  const yml = await read(".github/workflows/sync-national.yml");
  const san = yml.indexOf("tr -cd '0-9,'");
  const out = yml.indexOf('echo "provinces=$PROVS"');
  assert.ok(san > 0 && out > san, "sanitasi tr -cd harus ada sebelum tulis provinces ke GITHUB_OUTPUT");
  assert.ok(yml.includes("national-enriched|national-index"), "MODE harus di-whitelist");
});

test("r18 infra: guard overlay pakai perbandingan numerik + ambang parsial", async () => {
  const yml = await read(".github/workflows/sync-national.yml");
  assert.ok(yml.includes('[ "$COUNT" -eq 0 ]'), "wc -l harus dibandingkan -eq (padding spasi)");
  assert.ok(!yml.includes('[ "$COUNT" = "0" ]'), "perbandingan string COUNT dilarang");
  assert.ok(yml.includes("id: overlay"), "step overlay harus punya id untuk output skipped");
  assert.ok(yml.includes('echo "skipped='), "overlay harus mengemisikan hitung skipped");
  assert.ok(yml.includes('[ "$SKIPPED_N" -gt 3 ]'), "gate parsial >3 provinsi harus gagal tertutup");
});

test("r18 infra: artefak penyelamat rilis + debug gagal + ringkasan sukses", async () => {
  const yml = await read(".github/workflows/sync-national.yml");
  assert.ok(yml.includes("name: dist-releases-"), "salinan dist/releases untuk pemulihan manual");
  assert.ok(yml.includes("continue-on-error: true"), "salinan penyelamat best-effort, tak boleh gagalkan deploy");
  assert.ok(yml.includes("name: debug-build-"), "bukti debug saat build gagal");
  assert.ok(yml.includes("Ringkasan sync nasional"), "ringkasan angka sukses ke summary");
  const enrich = await read(".github/workflows/enrich-rolling.yml");
  assert.ok(enrich.includes("Enrich terbit: prov-"), "run enrich hijau harus mencatat apa yang terbit");
});

test("r18 infra: health monitor retry URL kritis + retry gh api", async () => {
  const yml = await read(".github/workflows/health-monitor.yml");
  assert.ok(yml.includes("tries = isCritical ? 2 : 1"), "URL kritis harus dicoba 2x sebelum insiden");
  assert.ok(yml.includes("gh issue create"), "pembuat issue insiden harus ada");
  const createIdx = yml.indexOf("gh issue create");
  const loopIdx = yml.lastIndexOf("for attempt in 1 2 3", createIdx);
  assert.ok(loopIdx > 0 && createIdx - loopIdx < 600, "gh issue create harus di dalam loop retry");
  const listIdx = yml.indexOf("gh issue list");
  const listLoop = yml.lastIndexOf("for attempt in 1 2 3", listIdx);
  assert.ok(listLoop > 0 && listIdx - listLoop < 600, "gh issue list harus di dalam loop retry");
});

test("r18 infra: CI mencatat versi toolchain", async () => {
  const ci = await read(".github/workflows/ci.yml");
  assert.ok(ci.includes("python3 --version") && ci.includes("php --version"), "jejak versi python/php wajib");
});

test("r18 infra: SECURITY.md jujur soal server sajian opsional", async () => {
  const sec = await read("SECURITY.md");
  assert.ok(!sec.includes("Tidak ada server"), "klaim tanpa-server basi (ada serve/Docker/Workers)");
  assert.ok(sec.includes("IKI_API_KEY"), "model ancaman harus bahas kunci API");
  assert.ok(sec.includes("--rate-limit"), "model ancaman harus sebut batas laju");
  assert.ok(sec.includes("reverse proxy"), "panduan ekspos publik harus ada");
});

test("r18 infra: PR template pakai tautan absolut", async () => {
  const tpl = await read(".github/pull_request_template.md");
  assert.ok(!tpl.includes("../blob/main/"), "tautan relatif ../blob/main rusak dari mana pun basisnya");
  assert.ok(tpl.includes("https://github.com/rizuku-v2/iki-api-id/blob/main/CONTRIBUTING.md"), "tautan CONTRIBUTING absolut");
});

test("r18 infra: logika sanitasi GITHUB_OUTPUT satu-baris (sh)", async (t) => {
  let sh = "sh";
  try {
    execFileSync(sh, ["-c", "true"]);
  } catch {
    t.skip("sh tak tersedia di platform ini");
    return;
  }
  // Serangan: newline menyuntik pasangan kunci=baru ke GITHUB_OUTPUT.
  const evil = "010000\npwned=1,020000\nMAL=2";
  const clean = execFileSync(sh, ["-c", "tr -cd '0-9,'"], { input: evil, encoding: "utf8" });
  // Filter karakter: newline/=huruf hilang (tak ada injeksi kunci=baru);
  // token sampah tersisa ("0100001") ditolak gate ^[0-9]{6}$ di step overlay.
  assert.equal(clean, "0100001,0200002");
  assert.ok(!clean.includes("\n") && /^[0-9,]*$/.test(clean), "hasil sanitasi satu baris digit+koma");
});

test("r18 infra: YAML workflow tanpa tab + step kunci bernama", async () => {
  for (const wf of WORKFLOWS) {
    const yml = await read(wf);
    assert.ok(!yml.includes("\t"), `${wf}: tab dilarang di YAML`);
    assert.ok(yml.includes("permissions:"), `${wf}: izin per-job wajib`);
  }
});
