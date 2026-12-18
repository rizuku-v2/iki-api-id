// Raster ikon PWA ke PNG via @resvg/resvg-js (devDependency).
//
// Kenapa file terpisah, bukan di docs-builder: agar build inti tetap zero-dependency.
// docs-builder mengimpor modul ini secara dinamis; bila resvg belum terinstal
// (npm test tanpa npm ci), build lanjut dengan ikon SVG saja + peringatan.
//
// Font Noto Sans Javanese (OFL, lihat OFL.txt) dibundel agar render aksara
// ꦲꦶꦏꦶ deterministik di semua OS/CI (font sistem tidak dijamin ada).
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteFile } from "../src/core/fs-utils.js";
import { Resvg } from "@resvg/resvg-js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FONT_PATH = path.join(HERE, "..", "src", "assets", "fonts", "NotoSansJavanese-Regular.ttf");

const JOBS = [
  ["icon-192.svg", "icon-192.png", 192],
  ["icon-512.svg", "icon-512.png", 512],
  ["icon-maskable.svg", "icon-maskable.png", 512],
  ["apple-touch-icon.svg", "apple-touch-icon.png", 180],
];

export async function buildPngIcons({ distDir, logger = null } = {}) {
  if (!distDir) {
    throw new Error("distDir wajib diisi untuk buildPngIcons.");
  }
  try {
    await stat(FONT_PATH);
  } catch {
    throw new Error(`Font aksara Jawa tidak ditemukan di ${FONT_PATH} (cek OFL.txt di folder yang sama). Tanpa font ini render glyph tidak deterministik, ikon PNG dibatalkan.`);
  }
  const files = [];
  for (const [svgName, pngName, width] of JOBS) {
    const svg = await readFile(path.join(distDir, svgName));
    const resvg = new Resvg(svg, {
      fitTo: { mode: "width", value: width },
      font: {
        loadSystemFonts: false,
        fontFiles: [FONT_PATH],
        defaultFontFamily: "Noto Sans Javanese",
      },
    });
    const png = resvg.render().asPng();
    if (!png || png.length < 1024) {
      throw new Error(`Render ${pngName} gagal: output ${png?.length ?? 0} byte.`);
    }
    await atomicWriteFile(path.join(distDir, pngName), png);
    files.push(pngName);
    logger?.info(`Ikon PNG: ${pngName} (${width}px, ${(png.length / 1024).toFixed(1)} KB).`);
  }
  return { files };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const USAGE = "Pakai: node scripts/build-icons.mjs [distDir]\nKode keluar: 0 sukses, 1 error runtime, 2 salah pakai.";
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    process.exit(0);
  }
  const unknown = args.find((a) => a.startsWith("--"));
  if (unknown) {
    console.error(`Argumen tak dikenal: ${unknown}\n${USAGE}`);
    process.exit(2);
  }
  const distDir = args[0] || "dist";
  try {
    await buildPngIcons({ distDir });
    console.log(`OK: ${JOBS.length} PNG ditulis ke ${distDir}/`);
  } catch (err) {
    console.error(`Gagal: ${err?.message || err}`);
    process.exit(1);
  }
}
