#!/usr/bin/env node
// Konversi dataset resmi "Data Perguruan Tinggi Tahun 2025" (Kemdiktisaintek,
// via Satu Data Indonesia data.go.id) dari XLSX menjadi seed CSV tracked.
//
// Sumber  : https://data.go.id/dataset/dataset/data-perguruan-tinggi-tahun-2025
// Unduhan : https://data.kemdiktisaintek.go.id/download/datasets/6 ("Perguruan Tinggi.xlsx")
// Lisensi : Data terbuka pemerintah (Satu Data Indonesia), bebas dipakai
//           dengan atribusi ke Kementerian Pendidikan Tinggi, Sains, dan Teknologi.
// Keterbatasan sumber: tidak ada kolom akreditasi; 34 provinsi (tanpa
//           provinsi baru hasil pemekaran Papua); beberapa website tanpa skema.
//
// Pakai:
//   node scripts/convert-pt-datagoid.mjs [--src <xlsx|url>] [--out data/seed/universities-national.csv]
//
// Tanpa dependensi (zip/deflate via node:zlib, XML via regex) karena
// package.json proyek ini dependency-free.

import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { compareKeys } from "../src/builders/read-lenient.js";
import { escapeCsvCell as csvField } from "../src/utils/normalizer.js";
import { atomicWriteFile } from "../src/core/fs-utils.js";

const DEFAULT_URL = "https://data.kemdiktisaintek.go.id/download/datasets/6";
const DEFAULT_OUT = "data/seed/universities-national.csv";

const PROVINCE_FIX = {
  "D.K.I. Jakarta": "DKI Jakarta",
  "D.I. Yogyakarta": "DI Yogyakarta",
};

function cleanProvince(raw) {
  let p = String(raw || "").trim().replace(/^Prov\.\s*/i, "").trim();
  return PROVINCE_FIX[p] || p || null;
}

function cleanStatus(raw) {
  const s = String(raw || "").trim().toUpperCase();
  return s || null;
}

function cleanWebsite(raw) {
  let w = String(raw || "").trim().replace(/\s+/g, "");
  if (!w) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(w)) w = `https://${w}`;
  return w;
}

// --- ZIP reader minimal (cukup untuk XLSX: metode store/deflate) ---
function readZipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 65536; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("EOCD ZIP tidak ditemukan (bukan XLSX valid).");
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let n = 0; n < count; n += 1) {
    if (off < 0 || off + 46 > buf.length) throw new Error("Central directory ZIP rusak (offset di luar berkas).");
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error("Central directory ZIP rusak.");
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    if (localOff < 0 || localOff + 30 > buf.length) throw new Error("Local header ZIP rusak (offset di luar berkas).");
    const name = buf.toString("utf8", off + 46, off + 46 + nameLen);
    if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error(`Local header ${name} rusak.`);
    const lhNameLen = buf.readUInt16LE(localOff + 26);
    const lhExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lhNameLen + lhExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : null;
    if (!data) throw new Error(`Metode kompresi tak didukung untuk ${name}.`);
    if (!name.endsWith("/")) files.set(name, data);
    off += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

// Kupas tag XML via pemindaian karakter (bukan regex) + decode entitas dasar.
// Regex strip-tag bisa diakali input malformasi (CodeQL js/incomplete-multi-character-sanitization).
function stripXmlTags(s) {
  let out = "";
  let inTag = false;
  for (const ch of String(s || "")) {
    if (ch === "<") {
      inTag = true;
      continue;
    }
    if (ch === ">") {
      inTag = false;
      continue;
    }
    if (!inTag) out += ch;
  }
  return out
    .split("&lt;").join("<")
    .split("&gt;").join(">")
    .split("&quot;").join('"')
    .split("&apos;").join("'")
    .split("&amp;").join("&");
}

function parseSheet(sharedXml, sheetXml) {
  const strs = [...sharedXml.matchAll(/<si>(.*?)<\/si>/gs)]
    .map((m) => stripXmlTags(m[1]));
  const val = (attrs, v) => (/t="s"/.test(attrs) ? strs[Number(v)] || "" : v || "");
  const rows = [...sheetXml.matchAll(/<row[^>]*>(.*?)<\/row>/gs)].map((m) => m[1]);
  return rows.map((r) => {
    const o = {};
    for (const m of r.matchAll(/<c r="([A-Z]+)\d+"([^>]*)>(?:<v>(.*?)<\/v>)?/gs)) {
      o[m[1]] = val(m[2], m[3]);
    }
    return o;
  });
}

function mapRow(r) {
  const code = String(r.A || "").trim();
  const name = String(r.E || "").trim().replace(/\s+/g, " ");
  if (!code || !name) return null;
  return {
    code,
    name,
    type: String(r.G || "").trim() || null,
    status: cleanStatus(r.B),
    accreditation: null,
    address: String(r.I || "").trim().replace(/\s+/g, " ") || null,
    province_name: cleanProvince(r.H),
    regency_name: String(r.K || "").trim().replace(/\s+/g, " ") || null,
    website: cleanWebsite(r.L),
  };
}

async function loadXlsx(src) {
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src, { headers: { "User-Agent": "iki-api-id/1.2 (+https://github.com/rizuku-v2/iki-api-id)" } });
    if (!res.ok) throw new Error(`Unduh XLSX gagal: HTTP ${res.status} (${src}).`);
    return Buffer.from(await res.arrayBuffer());
  }
  return readFile(src);
}

const USAGE = "Pakai: node scripts/convert-pt-datagoid.mjs [--src <xlsx|url>] [--out data/seed/universities-national.csv]";

// Ketat: argumen tak dikenal/nilai hilang dulu diam-diam diabaikan sehingga
// skrip malah mengunduh dari internet dan menimpa seed tracked (kejutan).
function parseArgs(argv) {
  const out = {};
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(`${USAGE}\nKode keluar: 0 sukses, 1 error runtime, 2 salah pakai.`);
    process.exit(0);
  }
  for (let i = 0; i < argv.length; i += 1) {
    const t = argv[i];
    const key = t === "--src" ? "src" : t === "--out" ? "out" : null;
    if (!key) {
      console.error(`Argumen tak dikenal: ${t}\n${USAGE}`);
      process.exit(2);
    }
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) {
      console.error(`Flag ${t} butuh nilai.\n${USAGE}`);
      process.exit(2);
    }
    out[key] = v;
    i += 1;
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const src = args.src || DEFAULT_URL;
  const outPath = args.out || DEFAULT_OUT;
  console.log(`Unduh/baca XLSX: ${src}`);
  const buf = await loadXlsx(src);
  const files = readZipEntries(buf);
  const shared = files.get("xl/sharedStrings.xml")?.toString("utf8");
  const sheetName = [...files.keys()].find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
  if (!shared || !sheetName) throw new Error("Struktur XLSX tak dikenal (sharedStrings/sheet hilang).");
  const rows = parseSheet(shared, files.get(sheetName).toString("utf8"));
  const header = rows[0] || {};
  console.log(`Header: ${["A","B","C","D","E","F","G","H","I","J","K","L","M","N"].map((c) => header[c]).join(" | ")}`);

  const seen = new Set();
  const mapped = [];
  for (const r of rows.slice(1)) {
    const m = mapRow(r);
    if (!m || seen.has(m.code)) continue;
    seen.add(m.code);
    mapped.push(m);
  }
  mapped.sort((a, b) => compareKeys(a.code, b.code));

  // Tata kolom XLSX bisa bergeser (mapRow null semua): jangan timpa seed tracked
  // dengan CSV kosong. Seed sah = 4.304 baris file (header + 4.303 kampus).
  if (mapped.length < 1000) {
    throw new Error(`Hasil konversi hanya ${mapped.length} kampus (< 1000): tata kolom XLSX berubah? Seed tidak ditimpa.`);
  }

  const headerOut = ["code", "name", "type", "status", "accreditation", "address", "province_name", "regency_name", "website"];
  const lines = [headerOut.join(",")];
  for (const m of mapped) {
    lines.push(headerOut.map((k) => csvField(m[k])).join(","));
  }
  await mkdir(path.dirname(outPath), { recursive: true });
  await atomicWriteFile(outPath, `${lines.join("\n")}\n`);
  const provs = new Set(mapped.map((m) => m.province_name));
  console.log(`OK: ${mapped.length} kampus, ${provs.size} provinsi -> ${outPath}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    await main();
  } catch (err) {
    console.error(`Gagal: ${err?.message || err}`);
    process.exit(1);
  }
}
