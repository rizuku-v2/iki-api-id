import { createIkiApiClient } from "../sdk/iki-api.mjs";

const WIDGET_STYLES = `
  :host {
    display: block;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    --nd-bg: #111a27;
    --nd-input: #172334;
    --nd-border: #26384f;
    --nd-text: #e6eef8;
    --nd-muted: #93a7c0;
    --nd-accent: #7ee2b8;
    --nd-accent-2: #85d4ff;
    --nd-hover: #1e2f46;
  }
  :host([theme="light"]) {
    --nd-bg: #ffffff;
    --nd-input: #f8fafc;
    --nd-border: #cbd5e1;
    --nd-text: #0f172a;
    --nd-muted: #475569;
    --nd-accent: #0f766e;
    --nd-accent-2: #0284c7;
    --nd-hover: #e2e8f0;
  }
  .box {
    background: var(--nd-bg);
    border: 1px solid var(--nd-border);
    border-radius: 12px;
    padding: 14px;
    color: var(--nd-text);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
    gap: 10px;
  }
  label {
    display: block;
    font-size: 12px;
    color: var(--nd-muted);
    margin-bottom: 4px;
    font-weight: 600;
  }
  select, input {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 10px;
    border-radius: 8px;
    border: 1px solid var(--nd-border);
    background: var(--nd-input);
    color: var(--nd-text);
    font-size: 13px;
    outline: none;
  }
  select:focus, input:focus {
    border-color: var(--nd-accent);
  }
  .list {
    margin-top: 8px;
    max-height: 240px;
    overflow-y: auto;
    display: grid;
    gap: 6px;
  }
  .item {
    padding: 8px 10px;
    border-radius: 8px;
    border: 1px solid var(--nd-border);
    background: var(--nd-input);
    cursor: pointer;
    text-align: left;
    color: var(--nd-text);
  }
  .item:hover {
    background: var(--nd-hover);
    border-color: var(--nd-accent-2);
  }
  .item-title {
    font-size: 13px;
    font-weight: 700;
  }
  .item-sub {
    font-size: 11px;
    color: var(--nd-muted);
    margin-top: 2px;
  }
  .status {
    margin-top: 6px;
    font-size: 11px;
    color: var(--nd-muted);
  }
`;

export class IkiApiRegionPicker extends (globalThis.HTMLElement || class {}) {
  static get observedAttributes() {
    return ["base-url", "theme"];
  }

  constructor() {
    super();
    // SSR/Node: HTMLElement pengganti tanpa attachShadow tidak boleh crash.
    if (typeof this.attachShadow === "function") this.attachShadow({ mode: "open" });
    this.state = { province: null, regency: null, district: null };
    this._seq = 0;
  }

  getClient() {
    const rawAttr = typeof this.getAttribute === "function" ? this.getAttribute("base-url") : null;
    const baseUrl = String(rawAttr ?? "").trim() || "https://rizuku-v2.github.io/iki-api-id";
    if (!this._client || this._clientBase !== baseUrl) {
      this._client = createIkiApiClient({ baseUrl });
      this._clientBase = baseUrl;
    }
    return this._client;
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this.shadowRoot?.getElementById("prov")) return;
    // base-url dinamis memuat ulang agar opsi tidak basi menunjuk host lama.
    // Pilihan hilir ikut direset: tanpa ini opsi kab/kota dan kecamatan lama
    // (dari host sebelumnya) tetap tampil dan state menunjuk data basi.
    if (name === "base-url") {
      this.resetDownstream();
      this.loadProvinces();
    }
  }

  resetDownstream() {
    this.state = { province: null, regency: null, district: null };
    this._regs = [];
    this._dists = [];
    const reg = this.shadowRoot.getElementById("reg");
    const dist = this.shadowRoot.getElementById("dist");
    if (reg) {
      reg.innerHTML = `<option value="">Pilih provinsi</option>`;
      reg.disabled = true;
    }
    if (dist) {
      dist.innerHTML = `<option value="">Pilih kab/kota</option>`;
      dist.disabled = true;
    }
    this.emitChange();
  }

  connectedCallback() {
    // Render sekali: shadow DOM ikut pindah saat host dipindah, jadi render
    // ulang saat connect ke-2 hanya menghapus pilihan pengguna dan fetch lagi.
    if (!this.shadowRoot || this._rendered) return;
    this._rendered = true;
    this.render();
    this.loadProvinces();
  }

  disconnectedCallback() {
    // Batalkan validitas fetch dalam-jalan agar tidak menulis ke DOM lepas.
    this._seq += 1;
  }

  render() {
    this.shadowRoot.innerHTML = `
      <style>${WIDGET_STYLES}</style>
      <div class="box">
        <div class="grid">
          <div>
            <label>Provinsi</label>
            <select id="prov"><option value="">Memuat...</option></select>
          </div>
          <div>
            <label>Kabupaten / Kota</label>
            <select id="reg" disabled><option value="">Pilih provinsi</option></select>
          </div>
          <div>
            <label>Kecamatan</label>
            <select id="dist" disabled><option value="">Pilih kab/kota</option></select>
          </div>
        </div>
        <div class="status" id="st">Powered by IkiApi Open API</div>
      </div>
    `;

    this.shadowRoot.getElementById("prov").addEventListener("change", (e) => this.onProvinceChange(e));
    this.shadowRoot.getElementById("reg").addEventListener("change", (e) => this.onRegencyChange(e));
    this.shadowRoot.getElementById("dist").addEventListener("change", (e) => this.onDistrictChange(e));
  }

  async loadProvinces() {
    if (!this.shadowRoot) return;
    const sel = this.shadowRoot.getElementById("prov");
    const mySeq = ++this._seq;
    try {
      const provs = await this.getClient().getProvinces({ national: true });
      // base-url ganti cepat atau disconnect saat fetch: hasil basi dibuang.
      if (mySeq !== this._seq || !this.shadowRoot) return;
      this._provs = provs;
      sel.innerHTML = `<option value="">-- Pilih Provinsi (${provs.length}) --</option>`;
      for (const p of provs) {
        const opt = document.createElement("option");
        opt.value = p.dapodik_code;
        opt.textContent = p.name;
        sel.appendChild(opt);
      }
    } catch (err) {
      if (mySeq !== this._seq || !this.shadowRoot) return;
      sel.innerHTML = `<option value="">Gagal memuat provinsi</option>`;
      this.shadowRoot.getElementById("st").textContent = err.message;
    }
  }

  async onProvinceChange(e) {
    const code = e.target.value;
    const regSel = this.shadowRoot.getElementById("reg");
    const distSel = this.shadowRoot.getElementById("dist");
    this.state.province = (this._provs || []).find((p) => p.dapodik_code === code) || null;
    this.state.regency = null;
    this.state.district = null;

    distSel.innerHTML = `<option value="">Pilih kab/kota</option>`;
    distSel.disabled = true;

    if (!code) {
      regSel.innerHTML = `<option value="">Pilih provinsi</option>`;
      regSel.disabled = true;
      this.emitChange();
      return;
    }

    regSel.innerHTML = `<option value="">Memuat kab/kota...</option>`;
    regSel.disabled = true;
    const mySeq = ++this._seq;
    try {
      const regs = await this.getClient().getRegencies(code, { by: "dapodik" });
      if (mySeq !== this._seq) return;
      this._regs = regs;
      regSel.innerHTML = `<option value="">-- Pilih Kab/Kota (${regs.length}) --</option>`;
      for (const r of regs) {
        const opt = document.createElement("option");
        opt.value = r.dapodik_code;
        opt.textContent = r.name;
        regSel.appendChild(opt);
      }
      regSel.disabled = false;
      } catch (err) {
        if (mySeq !== this._seq) return;
        regSel.innerHTML = `<option value="">Data kab/kota tidak tersedia</option>`;
        this.shadowRoot.getElementById("st").textContent = `Gagal memuat kab/kota: ${err.message}`;
      }
    this.emitChange();
  }

  async onRegencyChange(e) {
    const code = e.target.value;
    const distSel = this.shadowRoot.getElementById("dist");
    this.state.regency = (this._regs || []).find((r) => r.dapodik_code === code) || null;
    this.state.district = null;

    if (!code) {
      distSel.innerHTML = `<option value="">Pilih kab/kota</option>`;
      distSel.disabled = true;
      this.emitChange();
      return;
    }

    distSel.innerHTML = `<option value="">Memuat kecamatan...</option>`;
    distSel.disabled = true;
    const mySeq = ++this._seq;
    try {
      const dists = await this.getClient().getDistricts(code);
      if (mySeq !== this._seq) return;
      this._dists = dists;
      distSel.innerHTML = `<option value="">-- Pilih Kecamatan (${dists.length}) --</option>`;
      for (const d of dists) {
        const opt = document.createElement("option");
        opt.value = d.code;
        opt.textContent = d.name;
        distSel.appendChild(opt);
      }
      distSel.disabled = false;
      } catch (err) {
        if (mySeq !== this._seq) return;
        this._dists = [];
        distSel.innerHTML = `<option value="">(Belum ada shard kecamatan)</option>`;
        this.shadowRoot.getElementById("st").textContent = `Gagal memuat kecamatan: ${err.message}`;
      }
    this.emitChange();
  }

  onDistrictChange(e) {
    const code = e.target.value;
    this.state.district = (this._dists || []).find((d) => d.code === code) || null;
    this.emitChange();
  }

  emitChange() {
    this.dispatchEvent(
      new CustomEvent("iki-api-change", {
        bubbles: true,
        composed: true,
        detail: { ...this.state },
      })
    );
  }
}

export class IkiApiSchoolPicker extends (globalThis.HTMLElement || class {}) {
  static get observedAttributes() {
    return ["base-url", "regency-code", "stage", "placeholder", "theme"];
  }

  constructor() {
    super();
    // SSR/Node: HTMLElement pengganti tanpa attachShadow tidak boleh crash.
    if (typeof this.attachShadow === "function") this.attachShadow({ mode: "open" });
    this._timer = null;
    this._seq = 0;
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this.shadowRoot?.getElementById("q")) return;
    // Perubahan filter saat runtime langsung memicu pencarian ulang bila ada query.
    if ((name === "regency-code" || name === "stage" || name === "base-url") && this.shadowRoot.getElementById("q").value.trim().length >= 2) {
      this.search(this.shadowRoot.getElementById("q").value.trim());
    }
    if (name === "placeholder") {
      this.shadowRoot.getElementById("q").placeholder = newValue || "";
    }
  }

  getClient() {
    const rawAttr = typeof this.getAttribute === "function" ? this.getAttribute("base-url") : null;
    const baseUrl = String(rawAttr ?? "").trim() || "https://rizuku-v2.github.io/iki-api-id";
    if (!this._client || this._clientBase !== baseUrl) {
      this._client = createIkiApiClient({ baseUrl });
      this._clientBase = baseUrl;
    }
    return this._client;
  }

  connectedCallback() {
    // Render sekali: connect ulang (host dipindah) tidak boleh menghapus query.
    if (!this.shadowRoot || this._rendered) return;
    this._rendered = true;
    const placeholder =
      this.getAttribute("placeholder") || "Ketik nama sekolah atau NPSN (mis. SMAN 1 Depok)...";
    const safePlaceholder = String(placeholder).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    this.shadowRoot.innerHTML = `
      <style>${WIDGET_STYLES}</style>
      <div class="box">
        <label>Cari Satuan Pendidikan</label>
        <input id="q" type="search" placeholder="${safePlaceholder}" />
        <div class="status" id="st">Ketik minimal 2 karakter atau NPSN 8 karakter</div>
        <div class="list" id="list"></div>
      </div>
    `;

    this.shadowRoot.getElementById("q").addEventListener("input", (e) => {
      clearTimeout(this._timer);
      const val = e.target.value.trim();
      this._timer = setTimeout(() => this.search(val), 220);
    });
  }

  disconnectedCallback() {
    clearTimeout(this._timer);
    this._timer = null;
    this._seq += 1;
  }

  async search(query) {
    if (!this.shadowRoot) return;
    const stEl = this.shadowRoot.getElementById("st");
    const listEl = this.shadowRoot.getElementById("list");
    const mySeq = ++this._seq;

    if (query.length < 2) {
      listEl.innerHTML = "";
      stEl.textContent = "Ketik minimal 2 karakter atau NPSN 8 karakter";
      return;
    }

    stEl.textContent = "Mencari...";
    try {
      const res = await this.getClient().searchSchools({
        q: query,
        regencyCode: this.getAttribute("regency-code") || "",
        stage: this.getAttribute("stage") || "",
        limit: 10,
      });
      // Respons lambat dari ketikan lama tidak boleh menimpa hasil terbaru.
      if (mySeq !== this._seq) return;

      listEl.innerHTML = "";
      stEl.textContent = `Ditemukan ${res.meta.total.toLocaleString("id-ID")} sekolah (menampilkan ${res.data.length})`;

      for (const s of res.data) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "item";

        const title = document.createElement("div");
        title.className = "item-title";
        title.textContent = `${s.name} (${s.npsn})`;

        const sub = document.createElement("div");
        sub.className = "item-sub";
        sub.textContent = [s.stage, s.accreditation ? `Akred ${s.accreditation}` : null, s.district_name, s.regency_name]
          .filter(Boolean)
          .join(" · ");

        btn.appendChild(title);
        btn.appendChild(sub);
        btn.addEventListener("click", () => {
          this.shadowRoot.getElementById("q").value = `${s.name} (${s.npsn})`;
          listEl.innerHTML = "";
          stEl.textContent = `Terpilih: ${s.npsn}, ${s.name}`;
          this.dispatchEvent(
            new CustomEvent("iki-api-select", {
              bubbles: true,
              composed: true,
              detail: s,
            })
          );
        });
        listEl.appendChild(btn);
      }
    } catch (err) {
      if (mySeq !== this._seq) return;
      stEl.textContent = `Gagal memuat: ${err.message}`;
    }
  }
}

export function registerIkiApiWidgets() {
  if (typeof globalThis.customElements === "undefined") return false;
  if (!globalThis.customElements.get("iki-api-region-picker")) {
    globalThis.customElements.define("iki-api-region-picker", IkiApiRegionPicker);
  }
  if (!globalThis.customElements.get("iki-api-school-picker")) {
    globalThis.customElements.define("iki-api-school-picker", IkiApiSchoolPicker);
  }
  return true;
}

registerIkiApiWidgets();
