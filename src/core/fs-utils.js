import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip, gzipSync } from "node:zlib";
import crypto from "node:crypto";

const WINDOWS_LOCK_ERRORS = new Set(["EPERM", "EACCES", "EBUSY"]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function renameWithRetry(srcPath, destPath, retries = 5) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      await rename(srcPath, destPath);
      return;
    } catch (err) {
      if (!err || !WINDOWS_LOCK_ERRORS.has(err.code) || attempt >= retries) {
        throw err;
      }
      await sleep(30 * (attempt + 1));
    }
  }
}

export async function ensureDir(dirPath) {
  await mkdir(dirPath, { recursive: true });
  return dirPath;
}

export async function atomicWriteFile(filePath, data) {
  const dir = path.dirname(filePath);
  await ensureDir(dir);
  const tmpName = `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  const tmpPath = path.join(dir, tmpName);

  try {
    await writeFile(tmpPath, data);
    await renameWithRetry(tmpPath, filePath);
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

export async function writeJsonAtomic(filePath, payload, { pretty = false } = {}) {
  const serialized = pretty ? JSON.stringify(payload, null, 2) + "\n" : JSON.stringify(payload);
  await atomicWriteFile(filePath, serialized);
}

export async function writeGzipJsonAtomic(filePath, payload) {
  const compressed = gzipSync(Buffer.from(JSON.stringify(payload), "utf8"), { level: 9, mtime: 0 });
  await atomicWriteFile(filePath, compressed);
}

export async function writeGzipLinesAtomic(filePath, chunkIterable) {
  const dir = path.dirname(filePath);
  await ensureDir(dir);
  const tmpName = `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  const tmpPath = path.join(dir, tmpName);

  try {
    const source = Readable.from(chunkIterable);
    const gzip = createGzip({ level: 9, mtime: 0 });
    const out = createWriteStream(tmpPath);
    await pipeline(source, gzip, out);
    await renameWithRetry(tmpPath, filePath);
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

export async function readJsonSafe(filePath, fallback = null) {
  try {
    const raw = await readFile(filePath, "utf8");
    // JSON.parse menolak BOM (file simpanan Excel/editor Windows): kupas dulu
    // agar cache valid ber-BOM tidak terbaca sebagai korup.
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (err) {
    if (err && err.code === "ENOENT") return fallback;
    throw err;
  }
}
