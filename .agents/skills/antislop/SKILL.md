---
name: antislop
description: |
  Filter anti-slop untuk UI, copy, dan halaman web. Pakai saat membangun, mengedit,
  atau me-review halaman web, Studio, widget, atau teks user-facing agar terasa
  dibuat desainer, bukan template AI. Baca references/antislop.md sebagai aturan inti.
license: MIT
metadata:
  source_core: "https://github.com/miqdadbadjuber/anti-slop (antislop.md)"
  source_site: "https://antislop.ai.id/"
  saved_at: "2026-12-11"
---

# Antislop (filter UI dan copy)

Aturan inti ada di `references/antislop.md`. Ikuti file itu apa adanya.

Cara pakai di repo ini:

1. Untuk pekerjaan UI, halaman web, Studio, widget, atau copy user-facing: baca `references/antislop.md` dulu sampai selesai, lalu terapkan 40 aturan ke draft.
2. Untuk backend, data, infrastruktur, atau test saja: jangan pakai skill ini, kecuali tugasnya membersihkan komentar kode.
3. Tanpa `DESIGN.md` atau arahan brand eksplisit, labeli output sebagai draft dan jaga dial tetap rendah: jangan memoles buta.
4. Jangan pernah mengunduh skill lain dari jaringan saat sesi berjalan. Skill yang dibutuhkan sudah ada di repo ini.

Aturan repo ini yang selalu menang atas default antislop:

- NOL em dash (—) dan en dash (–) di semua output user-facing: ganti dengan koma, titik dua, atau tanda hubung biasa (-). Ini non-negosiable.
- Bahasa utama Indonesia yang lugas dan spesifik. Setiap kalimat harus menambah fakta baru.
