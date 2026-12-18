import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { ensureDir, writeJsonAtomic, writeGzipLinesAtomic } from "../core/fs-utils.js";
import { buildTimestamp, readJsonLenient } from "./read-lenient.js";

function escapeSqlString(val) {
  if (val === null || val === undefined) return "NULL";
  return `'${String(val).replace(/'/g, "''")}'`;
}

function toSqlValue(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "boolean") return v ? "1" : "0";
  return escapeSqlString(v);
}

async function* fileChunkGenerator(filePath) {
  yield* createReadStream(filePath);
}

function* sqlSeedGenerator(schools, generatedAt) {
  yield `-- IkiApi seed (generated ${generatedAt})\n`;
  yield `CREATE TABLE IF NOT EXISTS schools (\n`;
  yield `  npsn TEXT PRIMARY KEY,\n`;
  yield `  name TEXT,\n  stage TEXT,\n  status TEXT,\n  accreditation TEXT,\n`;
  yield `  address TEXT,\n  postal_code TEXT,\n  lat REAL,\n  lng REAL,\n`;
  yield `  province_code TEXT,\n  province_name TEXT,\n`;
  yield `  regency_code TEXT,\n  regency_name TEXT,\n`;
  yield `  district_code TEXT,\n  district_name TEXT,\n`;
  yield `  phone TEXT,\n  email TEXT,\n  curriculum TEXT,\n  students INTEGER,\n  teachers INTEGER\n`;
  yield `);\n`;
  for (const s of schools) {
    if (!s || typeof s !== "object") continue;
    const dap = s.region?.dapodik || {};
    const row = [
      toSqlValue(s.npsn),
      toSqlValue(s.name),
      toSqlValue(s.stage),
      toSqlValue(s.status),
      toSqlValue(s.accreditation),
      toSqlValue(s.address),
      toSqlValue(s.postal_code),
      toSqlValue(s.coordinates?.lat ?? null),
      toSqlValue(s.coordinates?.lng ?? null),
      toSqlValue(dap.province_code ?? s.province_code ?? null),
      toSqlValue(dap.province_name ?? s.province_name ?? null),
      toSqlValue(dap.regency_code ?? s.regency_code ?? null),
      toSqlValue(dap.regency_name ?? s.regency_name ?? null),
      toSqlValue(dap.district_code ?? s.district_code ?? null),
      toSqlValue(dap.district_name ?? s.district_name ?? null),
      toSqlValue(s.contact?.phone ?? null),
      toSqlValue(s.contact?.email ?? null),
      toSqlValue(s.curriculum ?? null),
      toSqlValue(s.stats?.students ?? null),
      toSqlValue(s.stats?.teachers ?? null),
    ];
    yield `INSERT OR REPLACE INTO schools VALUES (${row.join(", ")});\n`;
  }
}

async function collectNdjson(distDir, out) {
  const ndjsonGz = path.join(distDir, "releases", "schools-full.ndjson.gz");
  try {
    await stat(ndjsonGz);
  } catch {
    return false;
  }
  try {
    const { createGunzip } = await import("node:zlib");
    const { default: readline } = await import("node:readline");
    const fileStream = createReadStream(ndjsonGz);
    const gunzip = createGunzip();
    fileStream.on("error", (err) => gunzip.destroy(err));
    const rl = readline.createInterface({ input: fileStream.pipe(gunzip), crlfDelay: Infinity });
    for await (const line of rl) {
      const t = line.trim();
      if (!t) continue;
      try {
        const obj = JSON.parse(t);
        if (obj && typeof obj === "object") out.push(obj);
        // baris korup atau JSON valid bukan objek (null/angka/string) dilewati
      } catch {
        // skip baris korup
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function collectSchools(distDir, logger = null) {
  const out = [];
  // Shard district diutamakan (segar); NDJSON hanya fallback bila shard belum
  // ada. Urutan lama (NDJSON dulu) mengekspor snapshot BASI diam-diam bila
  // releases lama tertinggal setelah rebuild schools --no-releases.
  const root = path.join(distDir, "v1", "schools", "district");
  let provDirs = [];
  try {
    provDirs = (await readdir(root)).sort();
  } catch {
    provDirs = [];
  }
  for (const prov of provDirs) {
    let files = [];
    try {
      files = (await readdir(path.join(root, prov))).filter((f) => f.endsWith(".json")).sort();
    } catch {
      continue;
    }
    for (const f of files) {
      const shard = await readJsonLenient(path.join(root, prov, f), null, logger);
      if (!shard || !Array.isArray(shard.data)) continue;
      for (const s of shard.data) {
        if (s && typeof s === "object") out.push(s);
      }
    }
  }
  if (out.length === 0) {
    await collectNdjson(distDir, out);
  }
  return out;
}

export async function buildDatabaseExports({ distDir, includeSqlite = true, logger = null } = {}) {
  if (!distDir) {
    throw new Error("distDir wajib diisi untuk buildDatabaseExports.");
  }

  const releasesDir = path.join(distDir, "releases");
  await ensureDir(releasesDir);

  const schools = await collectSchools(distDir, logger);
  if (schools.length === 0) {
    throw new Error("Tidak ada data sekolah untuk diekspor ke database. Jalankan build schools dulu.");
  }

  const artifacts = [];
  const generatedAt = buildTimestamp();

  // 1. SQL seed .sql.gz
  const sqlGzPath = path.join(releasesDir, "iki-api-seed.sql.gz");
  await writeGzipLinesAtomic(sqlGzPath, sqlSeedGenerator(schools, generatedAt));
  artifacts.push("releases/iki-api-seed.sql.gz");

  // 2. SQLite FTS5 .sqlite.gz (best-effort)
  let sqliteEnabled = false;
  const sqliteGzPath = path.join(releasesDir, "iki-api.sqlite.gz");
  if (includeSqlite) {
    try {
      const sqliteMod = await import("node:sqlite");
      const DbClass = sqliteMod.DatabaseSync || sqliteMod.Database;
      if (!DbClass) throw new Error("node:sqlite tidak menyediakan DatabaseSync.");
      const tmpDbPath = path.join(releasesDir, ".iki-api-tmp.sqlite");
      // Build crash sebelumnya bisa tinggalkan DB parsial; DatabaseSync MEMBUKA
      // file lama (bukan menimpa) sehingga baris basi ikut ke ekspor.
      await rm(tmpDbPath, { force: true }).catch(() => {});
      const db = new DbClass(tmpDbPath);
      try {
        db.exec(`
          CREATE TABLE IF NOT EXISTS schools(npsn TEXT PRIMARY KEY, name TEXT, stage TEXT, status TEXT, accreditation TEXT, address TEXT, postal_code TEXT, lat REAL, lng REAL, province_code TEXT, province_name TEXT, regency_code TEXT, regency_name TEXT, district_name TEXT, students INTEGER, teachers INTEGER);
          CREATE VIRTUAL TABLE IF NOT EXISTS schools_fts USING fts5(npsn, name, address, district_name, regency_name, province_name);
        `);
        const insert = db.prepare(
          `INSERT OR REPLACE INTO schools VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        );
        const insertFts = db.prepare(
          `INSERT INTO schools_fts (npsn, name, address, district_name, regency_name, province_name) VALUES (?,?,?,?,?,?)`
        );
        // Satu transaksi untuk 558rb+ baris: tanpa ini tiap INSERT = 1 fsync (puluhan menit).
        db.exec("BEGIN");
        try {
          for (const s of schools) {
            const dap = s.region?.dapodik || {};
            insert.run(
              s.npsn, s.name, s.stage || null, s.status || null, s.accreditation || null,
              s.address || null, s.postal_code || null,
              s.coordinates?.lat ?? null, s.coordinates?.lng ?? null,
              dap.province_code ?? null, dap.province_name ?? null,
              dap.regency_code ?? null, dap.regency_name ?? null,
              dap.district_name ?? null, s.stats?.students ?? null, s.stats?.teachers ?? null
            );
            try {
              insertFts.run(s.npsn, s.name, s.address || "", dap.district_name || "", dap.regency_name || "", dap.province_name || "");
            } catch {
              // FTS opsional
            }
          }
          db.exec("COMMIT");
        } catch (err) {
          try { db.exec("ROLLBACK"); } catch { /* abaikan */ }
          throw err;
        }
      } finally {
        try {
          db.close();
        } catch {
          // abaikan
        }
      }
      // gzip db file via streaming: DB 561rb baris ratusan MB, readFile +
      // gzipSync menahan 3x ukuran di RAM (raw + gzip + output) hingga OOM.
      await writeGzipLinesAtomic(sqliteGzPath, fileChunkGenerator(tmpDbPath));
      const { rm: rmFile } = await import("node:fs/promises");
      await rmFile(tmpDbPath, { force: true }).catch(() => {});
      artifacts.push("releases/iki-api.sqlite.gz");
      sqliteEnabled = true;
      } catch (err) {
        logger?.warn(`SQLite FTS5 dilewati: ${err.message}`);
        sqliteEnabled = false;
        // Bersihkan DB parsial agar tak disangka hasil valid; build berikut
        // menghapus ulang sebelum mulai, tapi jangan tinggalkan sampah kini.
        await rm(tmpDbPath, { force: true }).catch(() => {});
      }
  }
  if (!sqliteEnabled) {
    // Rebuild dengan --no-sqlite (atau tanpa node:sqlite) setelah build yang
    // ber-FTS5 meninggalkan iki-api.sqlite.gz basi yang tak lagi terdaftar di
    // db-meta: hapus agar artefak dist selalu selaras dengan meta.
    await rm(sqliteGzPath, { force: true }).catch(() => {});
  }

  // Checksum info ringan
  const checksums = {};
  for (const art of artifacts) {
    try {
      const buf = await readFile(path.join(distDir, art));
      checksums[art] = createHash("sha256").update(buf).digest("hex");
    } catch {
      // abaikan
    }
  }

  const meta = {
    module: "database-exports",
    version: "v1",
    generated_at: generatedAt,
    totals: { schools: schools.length },
    artifacts,
    sqlite_fts5_enabled: sqliteEnabled,
    checksums,
    endpoints: {
      sql_seed: "/releases/iki-api-seed.sql.gz",
      ...(sqliteEnabled ? { sqlite_fts5: "/releases/iki-api.sqlite.gz" } : {}),
    },
  };

  await writeJsonAtomic(path.join(distDir, "v1", "db-meta.json"), meta, { pretty: true });

  logger?.info(`Build Database selesai: ${schools.length} sekolah → ${artifacts.join(", ")} (FTS5=${sqliteEnabled ? "ON" : "OFF"})`);
  return meta;
}
