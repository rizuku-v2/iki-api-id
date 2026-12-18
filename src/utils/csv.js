// Parser CSV kanonis (RFC 4180 garis besar): BOM dikupas, medan kutip boleh
// memuat koma/CRLF/newline, "" di dalam kutip jadi ", baris kosong dilewati.
// Dipakai pt-runner (seed universitas) + villages-runner (seed desa) agar
// kapabilitas tak drift: villages dulu split-per-baris sehingga newline dalam
// kutip memecah baris dan menggeser kolom sunyi.
export function parseCsvRows(content) {
  const text = String(content || "").replace(/^﻿/, "");
  const rows = [];
  let cur = [];
  const field = [];
  let quoted = false;
  let i = 0;
  const pushField = () => { cur.push(field.join("")); field.length = 0; };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field.push('"'); i += 2; continue; }
        quoted = false;
        i += 1;
        continue;
      }
      field.push(ch);
      i += 1;
      continue;
    }
    if (ch === '"') { quoted = true; i += 1; continue; }
    if (ch === ",") { pushField(); i += 1; continue; }
    if (ch === "\r" || ch === "\n") {
      pushField();
      if (cur.some((c) => c.trim() !== "")) rows.push(cur);
      cur = [];
      if (ch === "\r" && text[i + 1] === "\n") i += 2; else i += 1;
      continue;
    }
    field.push(ch);
    i += 1;
  }
  pushField();
  if (cur.some((c) => c.trim() !== "")) rows.push(cur);
  return rows;
}
