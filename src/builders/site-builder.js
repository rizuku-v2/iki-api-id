// Orkestrator situs multi-halaman IkiApi: 9 halaman + aset bersama.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteFile, ensureDir } from "../core/fs-utils.js";
import { escAttr, shell, siteCss, siteJs } from "./site-theme.js";
import { allPages, extraPages } from "./site-pages.js";

const FONT_SRC = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "assets",
  "fonts",
  "iki-aksara.woff2"
);

export async function buildSitePages({ distDir, repoSlug, pagesBaseUrl, hasPng = false }) {
  if (!distDir || !repoSlug || !pagesBaseUrl) {
    throw new Error("distDir, repoSlug, dan pagesBaseUrl wajib diisi untuk buildSitePages.");
  }
  // Validasi bentuk: repoSlug/pagesBaseUrl disuntik ke href, kanonis, JSON-LD, dan
  // string JS. Tolak kutip, kurung sudut, backslash, dan baris baru sejak awal.
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoSlug) || /(^|\/)\.\.?(\/|$)/.test(repoSlug)) {
    throw new Error("repoSlug tidak valid (format pemilik/repo, tanpa spasi atau karakter khusus).");
  }
  if (!/^https?:\/\/\S+$/.test(pagesBaseUrl) || /["'<>\\]/.test(pagesBaseUrl)) {
    throw new Error("pagesBaseUrl tidak valid (https://... tanpa spasi, kutip, atau kurung sudut).");
  }
  // Tag eksplisit: shortcut /latest resolve ke rilis TERBARU (prov-*, dump 1 provinsi),
  // bukan tag "latest" (dump nasional penuh). Salah tautan = unduhan 81 KB dikira 32 MB.
  const releaseBase = `https://github.com/${repoSlug}/releases/download/latest`;
  // Pangkas garis miring akhir agar kanonis/sitemap/placeholder tidak dobel (konsisten dengan rewrite 404).
  const baseUrl = pagesBaseUrl.replace(/\/+$/, "");
  await ensureDir(path.join(distDir, "assets"));
  await atomicWriteFile(path.join(distDir, "assets", "site.css"), siteCss());
  await atomicWriteFile(path.join(distDir, "assets", "site.js"), siteJs());
  const files = ["assets/site.css", "assets/site.js"];
  // Subset aksara 1,5 KB: brand ꦲꦶꦏꦶ tampil di OS tanpa font Jawa.
  try {
    const { copyFile } = await import("node:fs/promises");
    await ensureDir(path.join(distDir, "assets", "fonts"));
    await copyFile(FONT_SRC, path.join(distDir, "assets", "fonts", "iki-aksara.woff2"));
    files.push("assets/fonts/iki-aksara.woff2");
  } catch (err) {
    // Samarkan path absolut mesin build (dan dist) dari pesan error agar tidak bocor ke log CI.
    const safeMsg = String(err.message || err).split(FONT_SRC).join("assets/fonts/iki-aksara.woff2").split(distDir).join("<dist>");
    throw new Error(`Font aksara hilang (assets/fonts/iki-aksara.woff2): ${safeMsg}`, { cause: err });
  }
  const sitemapUrls = allPages()
    .map((p) => `  <url><loc>${escAttr(baseUrl)}/${p.file === "index.html" ? "" : p.file}</loc></url>`)
    .join("\n");
  await atomicWriteFile(
    path.join(distDir, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls}\n</urlset>\n`
  );
  files.push("sitemap.xml");
  const render = (page, extra = {}) =>
    shell({
      page: page.file,
      title: page.title,
      desc: page.desc,
      body: page.body,
      head: page.head || "",
      script: page.script || "",
      pagesBaseUrl: baseUrl,
      hasPng,
      noindex: extra.noindex === true,
    })
      .replaceAll("__REPO_SLUG__", repoSlug)
      .replaceAll("__PAGES_BASE_URL__", baseUrl)
      .replaceAll("__RELEASE_BASE__", releaseBase);
  for (const page of allPages()) {
    await atomicWriteFile(path.join(distDir, page.file), render(page));
    files.push(page.file);
  }
  // 404 + offline: di luar sitemap/nav, tapi ikut tema + cache SW. Noindex agar tidak terindeks.
  // 404 disajikan Pages pada URL yang hilang (bisa subpath dalam): href/src relatif 404
  // dibuat absolut agar CSS, ikon, dan nav tetap termuat dari path mana pun.
  for (const page of extraPages()) {
    let html = render(page, { noindex: true });
    if (page.file === "404.html") {
      const base = escAttr(baseUrl);
      html = html.split('href="./').join('href="' + base + "/");
      html = html.split('src="./').join('src="' + base + "/");
      html = html.split('register("./sw.js")').join('register("' + base + '/sw.js")');
    }
    await atomicWriteFile(path.join(distDir, page.file), html);
    files.push(page.file);
  }
  return { files };
}
