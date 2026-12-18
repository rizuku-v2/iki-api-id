const GATEWAY_BLOCK_MARKERS = ["permintaan diblokir", "gateway kemdiktisaintek", "halaman tidak ditemukan"];

// Upstream kadang mengembalikan objek tunggal ({data: {...}}) bukan larik.
// Tanpa ini list.map meledak TypeError dan runner mati.
function toArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

// Teks mentah tanpa String() buta: skalar non-string (objek/array/boolean)
// menjadi "" agar tidak lolos sebagai "[object Object]". Identik dengan
// String() untuk string/number.
function rawText(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

export function isGatewayBlockPayload(text) {
  const lower = String(text || "").toLowerCase();
  return GATEWAY_BLOCK_MARKERS.some((m) => lower.includes(m));
}

export function mapPddiktiRow(raw) {
  if (!raw || typeof raw !== "object") return null;
  const code = rawText(raw.kode_pt ?? raw.kode ?? raw.id ?? "").trim();
  const name = rawText(raw.nama_pt ?? raw.nama ?? raw.nm_lemb ?? "").trim();
  if (!code || !name) return null;
  return {
    code,
    name,
    name_raw: rawText(raw.nama_pt ?? raw.nama ?? raw.nm_lemb ?? ""),
    type: rawText(raw.jenis ?? raw.bentuk_pendidikan ?? "").trim() || null,
    status: rawText(raw.status ?? "").trim().toUpperCase() || null,
    accreditation: rawText(raw.akreditasi ?? "").trim().toUpperCase() || null,
    address: rawText(raw.alamat ?? raw.jalan ?? "").trim() || null,
    province_name: rawText(raw.provinsi ?? raw.nama_provinsi ?? "").trim() || null,
    regency_name: rawText(raw.kab_kota ?? raw.kabupaten_kota ?? "").trim() || null,
    website: rawText(raw.website ?? raw.laman ?? "").trim() || null,
    source: { provider: "pddikti-kemdiktisaintek", enriched: false },
  };
}

export class PddiktiAdapter {
  constructor({ httpClient, baseUrl = "https://api-pddikti.kemdiktisaintek.go.id", siteUrl = "https://pddikti.kemdiktisaintek.go.id", logger = null } = {}) {
    if (!httpClient) {
      throw new Error("httpClient wajib diisi untuk PddiktiAdapter.");
    }
    this.http = httpClient;
    this.baseUrl = String(baseUrl).replace(/\/+$/, "");
    this.siteUrl = String(siteUrl).replace(/\/+$/, "");
    this.logger = logger;
  }

  siteHeaders() {
    return {
      Origin: this.siteUrl,
      Referer: `${this.siteUrl}/perguruan-tinggi`,
      Accept: "application/json, text/plain, */*",
      "X-Requested-With": "XMLHttpRequest",
    };
  }

  async rawGet(path) {
    const url = `${this.baseUrl}${path}`;
    const text = await this.http.getText(url, { headers: this.siteHeaders() });
    if (isGatewayBlockPayload(text)) {
      const err = new Error(`Gateway PDDikti memblokir akses programatik (${path}).`);
      err.code = "PDDIKTI_GATEWAY_BLOCK";
      throw err;
    }
    try {
      return JSON.parse(String(text).replace(/^\uFEFF/, ""));
    } catch (parseErr) {
      // Cuplikan satu baris agar diagnosis tak butuh repro ulang; cause
      // menyimpan detail sintaks JSON asli.
      const sample = String(text ?? "").replace(/[\r\n]+/g, " ").slice(0, 160);
      const err = new Error(`Respons non-JSON dari PDDikti (${path}): ${sample}`, { cause: parseErr });
      err.code = "PDDIKTI_BAD_RESPONSE";
      throw err;
    }
  }

  async searchUniversities(keyword = "", { limit = 50 } = {}) {
    const q = encodeURIComponent(String(keyword || "").trim());
    const payload = await this.rawGet(`/api/search_pt?keyword=${q}`);
    const list = Array.isArray(payload) ? payload : toArray(payload?.data ?? payload?.rows);
    const safeLimit = Number.isFinite(limit) ? Math.max(1, limit) : 50;
    return list.map(mapPddiktiRow).filter(Boolean).slice(0, safeLimit);
  }

  async listProvinces() {
    const payload = await this.rawGet("/api/list_provinsi");
    const list = Array.isArray(payload) ? payload : toArray(payload?.data);
    return list
      .map((r) => {
        if (!r || typeof r !== "object") return null;
        return {
          code: rawText(r.kode ?? r.id ?? "").trim(),
          name: rawText(r.nama ?? r.label ?? "").trim(),
        };
      })
      .filter((r) => r && r.code && r.name);
  }

  async probe() {
    const started = Date.now();
    try {
      const siteRes = await this.http.getText(`${this.siteUrl}/perguruan-tinggi`, {});
      const siteOk = siteRes.includes("perguruan") || siteRes.length > 1000;
      let apiStatus = "blocked";
      let sampleCount = 0;
      try {
        const rows = await this.searchUniversities("universitas", { limit: 5 });
        apiStatus = "ok";
        sampleCount = rows.length;
      } catch (err) {
        apiStatus = err.code === "PDDIKTI_GATEWAY_BLOCK" ? "blocked" : "error";
      }
      return {
        ok: siteOk,
        elapsedMs: Date.now() - started,
        siteUrl: this.siteUrl,
        baseUrl: this.baseUrl,
        apiStatus,
        sampleCount,
      };
    } catch (err) {
      return { ok: false, elapsedMs: Date.now() - started, error: err.message, apiStatus: "error" };
    }
  }
}
