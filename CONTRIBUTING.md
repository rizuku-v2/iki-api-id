# Berkontribusi ke IkiApi

IkiApi hidup dari data publik dan kerja komunitas. Baca halaman ini dulu
sebelum buka PR.

## Aturan keras (wajib)

1. **Zero-dependency runtime.** `package.json` tidak boleh punya
   `dependencies`. `devDependencies` boleh untuk perkakas build saja
   (mis. raster ikon) dengan syarat: impor dinamis + fallback tanpa-dep
   agar `npm test` tetap jalan tanpa `npm ci`.
2. **Statis dulu.** Fitur data baru wajib bisa disajikan sebagai file di
   `dist/v1/`. Tidak ada server dinamis.
3. **Jujur soal gap.** Data kosong tampil sebagai empty-state yang jelas,
   bukan angka palsu.
4. **Tes hijau.** `npm test` wajib 100% lolos; bug fix wajib bawa test regresi.

## Alur kerja

```bash
npm ci                # sekali saja (devDependencies build)
npm run doctor        # cek environment
npm test              # 238 test, harus hijau sebelum dan sesudah perubahan
npm run build:all     # bila menyentuh builder (berat, ~10 menit)
```

- Branch dari `main`, satu PR satu topik, tulis `Fixes #N` bila menutup issue.
- CI (`test` + `build-sample`) wajib hijau, karena branch protection menolak merge merah.
- Pesan komit: `feat|fix|docs|chore|test|refactor(scope): ringkasan bahasa Indonesia`.

## Menambah sumber data

1. Cek lisensi sumber (pemerintah/MIT/CC; tolak yang login-wall).
2. Tambah adapter di `src/scrapers/` + builder di `src/builders/`.
3. Cantumkan atribusi di `README.md`, `LICENSE.md`, dan halaman Sumber situs.
4. Dokumentasikan batas data di Wiki → Roadmap bila belum lengkap.

## Melaporkan bug / minta data

Pakai template issue (Bug, Permintaan data, Pertanyaan). Untuk kerentanan
keamanan baca [SECURITY.md](SECURITY.md). Jangan via issue publik.

## Kode etik

Dengan berkontribusi, kamu tunduk pada [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
