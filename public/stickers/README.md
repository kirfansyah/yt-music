# Stiker buatan sendiri

Taruh berkas gambar (PNG/WebP/GIF) di folder ini, lalu daftarkan namanya di
`manifest.json`:

```json
["kopi.webp", "lembur.png", "semangat.gif"]
```

Tab **Stiker** di chat membaca `manifest.json` itu. Tanpa manifest, tab-nya
menampilkan keterangan "belum ada stiker" — bukan gambar pecah — dan dua sumber
lainnya (emoji dan GIF) tetap berjalan.

Berkas di folder ini disajikan **publik** oleh Next.js: siapa pun yang tahu
alamatnya bisa membukanya langsung di `/stickers/<nama>`. Untuk stiker memang
itu yang diinginkan.

Ukuran yang disarankan: sisi terpanjang 256 px. Tiap stiker diunduh oleh setiap
PC yang membuka chat, jadi berkas besar terasa di jaringan kantor.
