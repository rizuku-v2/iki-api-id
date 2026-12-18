const UPPERCASE_TOKENS = new Set([
  "SD", "SDN", "SDS", "SDIT", "SDK", "SDI", "SDMP",
  "SMP", "SMPN", "SMPS", "SMPIT", "SMPK", "SMPI",
  "SMA", "SMAN", "SMAS", "SMAIT", "SMAK", "SMAI",
  "SMK", "SMKN", "SMKS", "SMKIT", "SMKK", "SMKI",
  "SLB", "SLBN", "SLBS",
  "TK", "TKN", "TKS", "TKIT", "TKK", "TKI",
  "KB", "TPA", "SPS", "PAUD", "PAUDQ", "PKBM", "SKB", "SPK",
  "MIN", "MIS", "MAN", "MAK",
  "PP", "YPI", "YP", "YPAC", "PGRI", "NU", "MUH", "IT", "AI", "BPK", "LPK",
  "DKI", "DIY", "NTB", "NTT", "NAD", "RI", "TNI", "POLRI", "BUMN", "SILN",
  "RT", "RW", "KM",
]);

// Singkatan jenjang yang bisa bertabrakan dengan kata nama tempat (mis. "Pancoran Mas")
// Hanya dipertahankan kapital penuh saat berada di kata pertama nama sekolah.
const FIRST_WORD_ONLY_UPPERCASE = new Set([
  "RA", "BA", "TA", "MI", "MA", "MAS",
]);

const REGION_UPPERCASE_TOKENS = new Set([
  "DKI", "DI", "DIY", "NTB", "NTT", "NAD", "RI",
]);

const MIXED_CASE_TOKENS = new Map([
  ["mts", "MTs"],
  ["mtsn", "MTsN"],
  ["mtss", "MTsS"],
  ["al", "Al"],
  ["ar", "Ar"],
  ["as", "As"],
  ["at", "At"],
  ["az", "Az"],
  ["an", "An"],
]);

const LOWERCASE_PARTICLES = new Set([
  "di", "ke", "dari", "dan", "yang", "untuk", "pada", "dalam", "atau", "bin", "binti",
]);

const ROMAN_REGEX = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i;

function formatSubWord(subWord, isFirstWord, { regionMode = false } = {}) {
  if (!subWord) return "";
  const match = subWord.match(/^([^A-Za-z0-9]*)([A-Za-z0-9]+)([^A-Za-z0-9]*)$/);
  if (!match) return subWord;

  const [, lead, core, trail] = match;
  const lower = core.toLowerCase();
  const upper = core.toUpperCase();

  if (regionMode) {
    if (REGION_UPPERCASE_TOKENS.has(upper)) {
      return `${lead}${upper}${trail}`;
    }
    if (!isFirstWord && LOWERCASE_PARTICLES.has(lower)) {
      return `${lead}${lower}${trail}`;
    }
    if (ROMAN_REGEX.test(core)) {
      return `${lead}${upper}${trail}`;
    }
    return `${lead}${lower.charAt(0).toUpperCase()}${lower.slice(1)}${trail}`;
  }

  if (MIXED_CASE_TOKENS.has(lower)) {
    return `${lead}${MIXED_CASE_TOKENS.get(lower)}${trail}`;
  }
  if (UPPERCASE_TOKENS.has(upper)) {
    return `${lead}${upper}${trail}`;
  }
  if (isFirstWord && FIRST_WORD_ONLY_UPPERCASE.has(upper)) {
    return `${lead}${upper}${trail}`;
  }
  if (ROMAN_REGEX.test(core)) {
    return `${lead}${upper}${trail}`;
  }
  if (!isFirstWord && LOWERCASE_PARTICLES.has(lower)) {
    return `${lead}${lower}${trail}`;
  }
  if (/^\d+[a-z]+$/i.test(core)) {
    return `${lead}${upper}${trail}`;
  }

  return `${lead}${lower.charAt(0).toUpperCase()}${lower.slice(1)}${trail}`;
}

function formatWords(cleaned, options = {}) {
  const words = cleaned.split(" ");
  return words
    .map((word, index) => {
      if (word.includes("-")) {
        return word
          .split("-")
          .map((part, partIdx) => formatSubWord(part, index === 0 && partIdx === 0, options))
          .join("-");
      }
      if (word.includes("/")) {
        return word
          .split("/")
          .map((part, partIdx) => formatSubWord(part, index === 0 && partIdx === 0, options))
          .join("/");
      }
      return formatSubWord(word, index === 0, options);
    })
    .join(" ");
}

export function cleanWhitespace(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    // NFKC dulu: digit/huruf full-width (salin-tempel IME CJK) menjadi ASCII
    // agar NPSN/kode downstream tetap terurai.
    .normalize("NFKC")
    // Format tak-kasatmata: ZWSP/ZWJ/BOM + kendali bidi (RLO/LRO/isolate/PDI,
    // mark LRM/RLM, ALM) + soft hyphen + word joiner. RLO (U+202E) bisa
    // membalik tampilan nama dan memalsukan identitas sekolah.
    .replace(/[\u200B-\u200D\uFEFF\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C\u00AD\u2060]/g, "")
    // Sekuens OSC (ESC ] ... BEL) dikupas utuh; tanpa ini residu "]0;title"
    // tertinggal di nama tersimpan (ESC/BEL-nya saja yang kena pagar C0).
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    // Sekuens ANSI CSI penuh (ESC [ ... huruf) dikupas utuh agar tak tersisa teks semu macam "[2J".
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    // Kontrol C0/DEL tak bermakna di nama.
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/[\u00A0\t\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Kolom teks dari baris upstream: hanya string/number yang diterima.
// Bentuk JSON menyimpang (objek/array/boolean) menjadi "" agar tidak lolos
// sebagai record sampah "[object Object]". Identik dengan cleanWhitespace
// untuk semua input waras (string/number/null).
export function cleanField(value) {
  if (typeof value === "string") return cleanWhitespace(value);
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

export function normalizeSchoolName(rawName) {
  const cleaned = cleanWhitespace(rawName);
  if (!cleaned) return "";
  return formatWords(cleaned, { regionMode: false });
}

export function normalizeNpsn(rawNpsn) {
  const cleaned = String(rawNpsn ?? "")
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "");
  if (/^\d{8}$/.test(cleaned)) return cleaned;
  if (/^[A-Z]\d{7}$/.test(cleaned)) return cleaned;
  return null;
}

// Provinsi SLN (Sekolah Luar Negeri): kode 350000/990000 atau nama mengandung
// "luar negeri". Satu definisi untuk dapodik-adapter + kemendikdasmen-adapter
// agar batas allowGlobal koordinat tak bisa drift antar-adapter.
export function isOverseasProvince(provCode, provName) {
  const code = String(provCode || "");
  return (
    code === "350000" ||
    code === "990000" ||
    /luar negeri/i.test(String(provName || ""))
  );
}

export function normalizeWilayahCode(rawCode) {
  const digits = String(rawCode ?? "").normalize("NFKC").replace(/\D+/g, "");
  if (!digits) return null;
  if (digits.length === 6) return digits;
  if (digits.length > 6) return digits.slice(0, 6);
  return digits.padEnd(6, "0");
}

// Prefiks level kecamatan di Indonesia: Kec./Kecamatan (umum), Distrik (Papua),
// Kapanewon/Kemantren (DIY), Kota (mis. "Kota Kisaran Barat"). Dikupas sebelum join.
const DISTRICT_PREFIX_RE = /^(kecamatan|kec|distrik|kapanewon|kemantren|kota)\.?[\s.]+/i;

export function stripDistrictPrefix(rawName) {
  // Rekursif: "Kec. Kota Sigli" -> "Sigli" (dua lapis prefiks, dua sisi konsisten).
  let prev = cleanWhitespace(rawName);
  for (;;) {
    const next = prev.replace(DISTRICT_PREFIX_RE, "").trim();
    if (next === prev) return prev;
    prev = next;
  }
}

// Angka Romawi tunggal di AKHIR nama -> kata ("Ilir Barat II" -> "... Dua").
// Trailing-only: "IV Nagari" (leading) tidak tersentuh agar suffix-match lama utuh.
const ROMAN_WORD = {
  i: "satu", ii: "dua", iii: "tiga", iv: "empat", v: "lima",
  vi: "enam", vii: "tujuh", viii: "delapan", ix: "sembilan", x: "sepuluh",
};

// Singkatan baku toponimi (token utuh saja): Sei/S->Sungai, Gn->Gunung, Kep->Kepulauan.
// "S" tunggal aman: satu-satunya di Indonesia ("S. Tualang Raso").
const TOKEN_EXPANSIONS = { sei: "sungai", s: "sungai", gn: "gunung", kep: "kepulauan" };

export function expandDistrictTokens(name) {
  // Token = kata utuh (pisah spasi); apostrof TIDAK memecah token agar "Ri'i"
  // tetap satu token (bukan "ri"+"i" yang dikira angka Romawi).
  const tokens = String(name || "")
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
    .filter(Boolean);
  const last = tokens.length - 1;
  return tokens
    .map((t, i) => {
      if (i === last && ROMAN_WORD[t]) return ROMAN_WORD[t];
      if (TOKEN_EXPANSIONS[t]) return TOKEN_EXPANSIONS[t];
      return t.replace(/[^a-z0-9]+/g, "");
    })
    .join("");
}

// Nama rapat untuk join: kupas alias kurung ("Bua Ponrang (Bupon)"),
// tanpa prefiks, ekspansi token, huruf kecil, alfanumerik saja.
export function squishName(rawName) {
  const noAlias = String(rawName || "").replace(/\([^)]*\)/g, " ");
  return expandDistrictTokens(stripDistrictPrefix(noAlias));
}

// Kecocokan sufiks: nama Kemendagri sering berprefiks nama kota/kab
// ("Padangsidimpuan Batunadua" vs "Batu Nadua"). Aman bila sisi pendek >= 6 huruf.
export function suffixMatch(a, b, minLen = 6) {
  const s = squishName(a);
  const t = squishName(b);
  if (s.length < minLen || t.length < minLen) return false;
  return s.endsWith(t) || t.endsWith(s);
}

// Levenshtein klasik dengan batas: berhenti dini bila baris minimum > maxDist.
// Dipakai untuk fuzzy match nama kecamatan dalam satu kab/kota.
// Batas DoS: distance O(n*m); dua string 8k nyaris-sama butuh 700ms+,
// string 1MB hostile menggantung fuzzy-match. Nama kecamatan riil < 100 char.
const MAX_LEVENSHTEIN_LEN = 500;

export function levenshtein(a, b, maxDist = 2) {
  const s = String(a || "");
  const t = String(b || "");
  if (s === t) return 0;
  if (s.length > MAX_LEVENSHTEIN_LEN || t.length > MAX_LEVENSHTEIN_LEN) return maxDist + 1;
  if (Math.abs(s.length - t.length) > maxDist) return maxDist + 1;
  let prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i += 1) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev = cur;
  }
  return prev[t.length];
}

export function normalizeWilayahName(rawName) {
  const cleaned = cleanWhitespace(rawName);
  if (!cleaned) return "";
  return formatWords(cleaned, { regionMode: true })
    .replace(/\bProv\.?(?=\s)/gi, "Prov.")
    .replace(/\bKab\.?(?=\s)/gi, "Kab.")
    .replace(/\bKec\.?(?=\s)/gi, "Kec.")
    .replace(/\bAdm\.?(?=\s)/gi, "Adm.")
    .replace(/\bKep\.?(?=\s)/gi, "Kep.")
    .replace(/\bD\.k\.i\./gi, "DKI")
    .replace(/\bD\.i\./gi, "DI");
}

export function normalizeStatus(rawStatus) {
  const val = cleanWhitespace(rawStatus).toUpperCase();
  if (val === "N" || val === "NEGERI" || val === "1") return "N";
  if (val === "S" || val === "SWASTA" || val === "2") return "S";
  return null;
}

export function normalizeAccreditation(rawAcc) {
  const val = cleanWhitespace(rawAcc).toUpperCase();
  if (["A", "B", "C"].includes(val)) return val;
  if (val === "TT" || val === "TIDAK TERAKREDITASI") return "TT";
  if (val === "BT" || val === "BELUM TERAKREDITASI" || val === "-" || !val) return null;
  return val;
}

export function normalizeCoordinate(value, type = "lat", { allowGlobal = false } = {}) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number.parseFloat(String(value).replace(",", "."));
  if (!Number.isFinite(num) || num === 0) return null;

  if (allowGlobal) {
    if (type === "lat" && (num < -90 || num > 90)) return null;
    if (type === "lng" && (num < -180 || num > 180)) return null;
  } else {
    if (type === "lat" && (num < -12 || num > 7)) return null;
    if (type === "lng" && (num < 94 || num > 142)) return null;
  }
  return Number(num.toFixed(6));
}

export function normalizeAddress(rawAddress) {
  const cleaned = cleanWhitespace(rawAddress);
  if (!cleaned || cleaned === "-" || cleaned === "0") return null;
  return normalizeSchoolName(cleaned)
    .replace(/\bJl\.?(?=\s|$)/gi, "Jl.")
    .replace(/\bGg\.?(?=\s|$)/gi, "Gg.")
    .replace(/\bNo\.?(?=\s|$)/gi, "No.");
}

export function normalizeNonNegativeInt(value) {
  if (value === null || value === undefined || value === "") return null;
  // parseInt memotong diam-diam: "1e5" -> 1, 1e21 ("1e+21") -> 1, dan presisi
  // hilang di atas 2^53 ("9007199254740993" -> ...992). Terima hanya nilai
  // yang benar-benar mewakili bilangan bulat aman.
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    const floored = Math.floor(value);
    return Number.isSafeInteger(floored) ? floored : null;
  }
  const str = String(value).trim();
  if (!str) return null;
  if (/^\d+$/.test(str)) {
    const num = Number(str);
    return Number.isSafeInteger(num) ? num : null;
  }
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0) return null;
  const floored = Math.floor(num);
  return Number.isSafeInteger(floored) ? floored : null;
}

// Escape sel CSV (RFC 4180) + anti formula-injection: sel diawali = + - @
// dieksekusi Excel/Sheets sebagai formula bila file dibuka langsung.
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (/^[=+\-@]/.test(str)) str = `'${str}`;
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function slugify(text) {
  return cleanWhitespace(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
