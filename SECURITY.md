# Kebijakan Keamanan IkiApi

## Melaporkan kerentanan

**Jangan** buka issue publik untuk kerentanan keamanan. Gunakan salah satu:

1. [Private vulnerability reporting](https://github.com/rizuku-v2/iki-api-id/security/advisories/new) (disarankan), atau
2. Email maintainer via [rizuku.my.id](https://www.rizuku.my.id/).

Sertakan deskripsi, langkah reproduksi, dampak, dan versi atau komit yang terdampak.

## Cakupan

| Komponen | Didukung |
|---|---|
| `main` terbaru (pipeline, SDK, widget, situs) | Ya |
| Rilis `latest` di GitHub Releases | Ya |
| Komit lama / fork | Tidak (upgrade dulu) |

## Catatan model ancaman

IkiApi adalah file JSON statis dan kode zero-dependency, tanpa database.
Inti baca-saja; server hanya lapisan sajian opsional. Permukaan serangan:

- Script build/scrape. Input dari respons upstream disanitasi dan divalidasi skema.
- SDK/widget yang dipakai situs lain. Data dirender sebagai teks, bukan HTML.
- Server sajian opsional (`iki-api serve`, image Docker, Edge Worker). Tanpa
  database; proteksi kunci API opsional via `IKI_API_KEY` (jangan hardcode,
  isi lewat env/secrets), ada flag `--rate-limit`. Bila diekspos publik,
  jalankan di belakang reverse proxy (TLS + batas laju) dan jaga `dist/`
  hanya-baca.
- Workflow CI. Actions dipin ke commit SHA (Dependabot memutakhirkan), image Docker dipin digest, tanpa secrets selain `GITHUB_TOKEN` bawaan dengan izin minimal per job.

Target respons: konfirmasi maksimal 3 hari, perbaikan maksimal 14 hari untuk
tingkat tinggi atau kritis.
