# Berkas statis

## `qris.jpg` — kode QRIS untuk tombol dukungan

Gambar QRIS untuk popup "Dukung aplikasi ini" (ikon hati di header).

**Hanya berkas di dalam `public/` yang disajikan Next.js.** Sumber aslinya ada
di `assets/qris.jpeg`; yang disalin ke sini adalah yang benar-benar diakses
browser lewat `/qris.jpg`. Menaruhnya hanya di `assets/` tidak akan bekerja —
folder itu tidak pernah disajikan ke browser.

Selama berkasnya belum ada, popup tetap berfungsi: ia menampilkan keterangan
bahwa gambarnya belum dipasang beserta NMID merchant, supaya tetap bisa dibayar
secara manual. Lihat `components/DonateDialog.tsx`.

Catatan: berkas di folder ini disajikan **publik** oleh Next.js — siapa pun
yang tahu alamatnya bisa membukanya langsung di `/qris.jpg`. Untuk kode QRIS
pembayaran itu memang yang diinginkan.
