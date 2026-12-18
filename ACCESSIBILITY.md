# Pernyataan Aksesibilitas IkiApi

IkiApi berkomitmen agar data terbuka Indonesia bisa diakses semua orang,
termasuk pengguna pembaca layar, navigasi keyboard, dan koneksi lambat.

## Yang sudah didukung

- Semua demo bisa dioperasikan tanpa mouse. `:focus-visible` jelas di tombol, tautan, dan input.
- Skip link "Lewati ke konten" di setiap halaman.
- Animasi count-up dan reveal mati bila `prefers-reduced-motion`.
- Landmark `header`/`main`/`footer`, label di semua input, tabel hasil dengan `<th>`.
- `<noscript>` mengarah ke `v1/catalog.json` mentah.
- Kontras teks memenuhi WCAG AA (4,5:1) di tema gelap. Aksen merah hanya dekorasi, bukan satu-satunya penanda makna.

## Keterbatasan yang diketahui

- Peta Leaflet tidak sepenuhnya terbaca pembaca layar. Data yang sama tersedia
  sebagai tabel (halaman Sekolah) dan GeoJSON mentah.
- Logo aksara Jawa butuh font Javanese (bawaan Windows 10+). Tanpa font itu
  tampil sebagai kotak. Murni dekoratif, tidak membawa informasi.

## Melaporkan hambatan

Buka issue Bug dengan judul diawali `[a11y]`, sertakan halaman,
teknologi asistif dan browser yang dipakai, dan hambatan yang dialami.
Maintainer menambahkan label `website`. Target respons: 7 hari.
