# Kebijakan Keamanan IkiApi

## Melaporkan kerentanan

**Jangan** buka issue publik untuk kerentanan keamanan. Gunakan salah satu:

1. [Private vulnerability reporting](https://github.com/rizuku-v2/iki-api-id/security/advisories/new) (disarankan), atau
2. Email maintainer via [rizuku.my.id](https://www.rizuku.my.id/).

Sertakan: deskripsi, langkah reproduksi, dampak, dan versi/komit yang terdampak.

## Cakupan

| Komponen | Didukung |
|---|---|
| `main` terbaru (pipeline, SDK, widget, situs) | ✅ |
| Rilis `latest` di GitHub Releases | ✅ |
| Komit lama / fork | ❌ (silakan upgrade dulu) |

## Catatan model ancaman

IkiApi adalah **file JSON statis + kode zero-dependency** — tidak ada server
aplikasi, database, atau kredensial. Permukaan serangan praktis:

- Script build/scrape (injeksi via respons upstream → kami sanitasi + validasi skema).
- SDK/widget yang dikonsumsi situs lain (XSS via data → SDK me-render teks, bukan HTML).
- Workflow CI (pin Actions terbaru, tanpa secrets selain `GITHUB_TOKEN` bawaan).

Respons target: konfirmasi ≤ 3 hari, perbaikan ≤ 14 hari untuk tingkat tinggi/kritis.
Terima kasih sudah menjaga data terbuka Indonesia tetap aman. 🙏
