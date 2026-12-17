// Orkestrator situs multi-halaman IkiApi: 9 halaman + aset bersama.
import path from "node:path";
import { atomicWriteFile, ensureDir } from "../core/fs-utils.js";
import { shell, siteCss, siteJs } from "./site-theme.js";
import { allPages } from "./site-pages.js";

export async function buildSitePages({ distDir, repoSlug, pagesBaseUrl }) {
  if (!distDir || !repoSlug || !pagesBaseUrl) {
    throw new Error("distDir, repoSlug, dan pagesBaseUrl wajib diisi untuk buildSitePages.");
  }
  const releaseBase = `https://github.com/${repoSlug}/releases/latest/download`;
  await ensureDir(path.join(distDir, "assets"));
  await atomicWriteFile(path.join(distDir, "assets", "site.css"), siteCss());
  await atomicWriteFile(path.join(distDir, "assets", "site.js"), siteJs());
  const files = ["assets/site.css", "assets/site.js"];
  const sitemapUrls = allPages()
    .map((p) => `  <url><loc>${pagesBaseUrl}/${p.file === "index.html" ? "" : p.file}</loc></url>`)
    .join("\n");
  await atomicWriteFile(
    path.join(distDir, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls}\n</urlset>\n`
  );
  files.push("sitemap.xml");
  for (const page of allPages()) {
    const html = shell({
      page: page.file,
      title: page.title,
      desc: page.desc,
      body: page.body,
      head: page.head || "",
      script: page.script || "",
      pagesBaseUrl,
    })
      .replaceAll("__REPO_SLUG__", repoSlug)
      .replaceAll("__PAGES_BASE_URL__", pagesBaseUrl)
      .replaceAll("__RELEASE_BASE__", releaseBase);
    await atomicWriteFile(path.join(distDir, page.file), html);
    files.push(page.file);
  }
  return { files };
}
