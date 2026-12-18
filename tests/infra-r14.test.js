import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const workflows = ["ci.yml", "sync-national.yml", "health-monitor.yml", "enrich-rolling.yml", "deploy-preview.yml"]
  .map((f) => path.join(ROOT, ".github", "workflows", f));
const read = (p) => fs.readFileSync(p, "utf8");

function forTokens(src, marker) {
  const m = src.match(new RegExp(marker + "[\\s\\S]*?for f in ([^;]+); do"));
  assert.ok(m, `loop ${marker} tidak ketemu`);
  return m[1].trim().split(/\s+/);
}

describe("infra-r14: workflow sehat", () => {
  for (const f of workflows) {
    const src = read(f);
    it(`${path.basename(f)} tanpa tab dan indentasi genap`, () => {
      assert.ok(!src.includes("\t"), "ada karakter tab");
      for (const line of src.split("\n")) {
        if (!line.trim() || line.trim().startsWith("#")) continue;
        const indent = line.match(/^ */)[0].length;
        assert.equal(indent % 2, 0, `indentasi ganjil: ${line}`);
      }
    });
    it(`${path.basename(f)} tiap job punya timeout dan actions terpin`, () => {
      const jobsSrc = src.slice(src.indexOf("\njobs:"));
      assert.ok(jobsSrc.length > 5, "blok jobs tidak ketemu");
      const jobs = [...jobsSrc.matchAll(/^  ([\w-]+):\s*$/gm)].map((m) => m[1]);
      assert.ok(jobs.length > 0, "tidak ada job terdeteksi");
      for (const job of jobs) {
        const body = jobsSrc.slice(jobsSrc.indexOf(`\n  ${job}:`));
        const next = [...body.matchAll(/^  [\w-]+:\s*$/gm)][1];
        const scope = next ? body.slice(0, next.index) : body;
        assert.ok(/timeout-minutes:\s*\d+/.test(scope), `job ${job} tanpa timeout-minutes`);
      }
      for (const u of [...src.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1])) {
        assert.match(u, /@(v\d+(\.\d+)*|[0-9a-f]{40})$/, `pin longgar: ${u}`);
      }
    });
    it(`${path.basename(f)} permissions minimal`, () => {
      assert.ok(/permissions:\s*\n(\s+\S+:\s*(read|write|none)\s*\n?)+/.test(src), "blok permissions hilang");
      assert.ok(!src.includes("permissions: write"), "permissions write tanpa batas");
    });
  }

  it("ci dan preview batalkan run tersalip, sync dan enrich antre aman", () => {
    for (const f of ["ci.yml", "deploy-preview.yml"]) {
      const src = read(path.join(ROOT, ".github", "workflows", f));
      assert.ok(src.includes("cancel-in-progress: true"), `${f} tanpa cancel-in-progress`);
    }
    const sync = read(path.join(ROOT, ".github", "workflows", "sync-national.yml"));
    assert.ok(sync.includes("cancel-in-progress: false"), "deploy pages harus antre, bukan batal");
    const enrich = read(path.join(ROOT, ".github", "workflows", "enrich-rolling.yml"));
    assert.ok(/group: "iki-api-enrich-/.test(enrich), "antrean per provinsi hilang");
  });

  it("purge jsDelivr selaras bundle _site dan guard allowlist", () => {
    const sync = read(path.join(ROOT, ".github", "workflows", "sync-national.yml"));
    const purge = forTokens(sync, "Purge jsDelivr");
    const wajib = [
      "v1/catalog.json", "openapi.json", "robots.txt", "sitemap.xml",
      "index.html", "sekolah.html", "wilayah.html", "kampus.html", "peta.html",
      "analitik.html", "kualitas.html", "unduh.html", "sumber.html",
      "404.html", "offline.html",
      "assets/site.css", "assets/site.js", "assets/fonts/iki-aksara.woff2",
      "sw.js", "manifest.webmanifest",
      "favicon.svg", "icon-192.svg", "icon-512.svg", "icon-maskable.svg", "apple-touch-icon.svg",
      "icon-192.png", "icon-512.png", "icon-maskable.png", "apple-touch-icon.png",
      "sdk/iki-api.mjs", "sdk/iki_api.py", "sdk/IkiApiClient.php", "sdk/iki-api.d.ts",
      "widgets/iki-api-widgets.mjs",
    ];
    for (const f of wajib) assert.ok(purge.includes(f), `purge kurang: ${f}`);
    const guard = forTokens(sync, "Guard allowlist");
    for (const f of guard) assert.ok(purge.includes(f), `guard _site/${f} tidak di-purge`);
  });

  it("enrich validasi concurrency dan delay sesuai batas dok", () => {
    const src = read(path.join(ROOT, ".github", "workflows", "enrich-rolling.yml"));
    assert.ok(src.includes("^[1-6]$"), "batas concurrency 1-6 hilang");
    assert.ok(src.includes('-lt 120'), "batas delay minimal 120 hilang");
  });

  it("template issue dan dependabot valid struktural", () => {
    for (const f of ["bug.yml", "data.yml"]) {
      const src = read(path.join(ROOT, ".github", "ISSUE_TEMPLATE", f));
      assert.ok(/^name: /m.test(src), `${f} tanpa name`);
    }
    const config = read(path.join(ROOT, ".github", "ISSUE_TEMPLATE", "config.yml"));
    assert.ok(config.includes("contact_links:"), "config.yml tanpa contact_links");
    for (const f of ["bug.yml", "data.yml"]) {
      const src = read(path.join(ROOT, ".github", "ISSUE_TEMPLATE", f));
      assert.ok(/validations:\s*\n\s+required: true/.test(src), `${f} tanpa required`);
    }
    const dep = read(path.join(ROOT, ".github", "dependabot.yml"));
    for (const eco of ["npm", "github-actions", "docker"]) {
      assert.ok(dep.includes(`"${eco}"`), `dependabot kurang ${eco}`);
    }
  });
});
