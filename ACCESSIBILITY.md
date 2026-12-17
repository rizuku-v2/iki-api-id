# Pernyataan Aksesibilitas IkiApi

IkiApi berkomitmen agar data terbuka Indonesia bisa diakses semua orang,
termasuk pengguna pembaca layar, navigasi keyboard, dan koneksi lambat.

## Yang sudah didukung

- **Keyboard penuh:** semua demo bisa dioperasikan tanpa mouse; `:focus-visible`
  jelas di tombol, tautan, dan input.
- **Skip link** "Lewati ke konten" di setiap halaman.
- **Motion aman:** animasi count-up/reveal mati bila `prefers-reduced-motion`.
- **Semantik:** landmark `header`/`main`/`footer`, label di semua input,
  tabel hasil dengan `<th>`.
- **Fallback tanpa JS:** `<noscript>` mengarah ke `v1/catalog.json` mentah.
- **Kontras:** teks utama ≥ 7:1 di atas putih; aksen merah hanya untuk dekorasi,
  bukan satu-satunya penanda makna.

## Keterbatasan yang diketahui

- Peta Leaflet tidak sepenuhnya terbaca pembaca layar — data yang sama tersedia
  sebagai tabel (halaman Sekolah) dan GeoJSON mentah.
- Logo aksara Jawa butuh font Javanese (bawaan Windows 10+); tanpa font itu
  tampil sebagai kotak — murni dekoratif, tidak membawa informasi.

## Melaporkan hambatan

Buka issue label `website` dengan judul diawali `[a11y]`, sertakan: halaman,
teknologi asistif + browser yang dipakai, dan hambatan yang dialami.
Target respons: 7 hari.
