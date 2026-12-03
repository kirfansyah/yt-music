# Musik Kantor — Pemutar Musik Bersama

Pemutar musik bergaya YouTube Music untuk dipakai bersama di kantor. Satu
antrean untuk semua: siapa pun menambahkan lagu, dan **semua komputer
mendengar lagu yang sama pada detik yang sama**.

Dirancang untuk ±30 PC dan berjalan **seluruhnya di free tier**.

---

## Cara kerjanya

```
                    VERCEL (free)                SUPABASE (free)
              +--------------------+         +--------------------+
   TULIS ---> | /api/room/.../*    | ------> | Postgres           |
              | /api/search        |         |  rooms             |
              | /api/time          |         |  room_state        |
              +--------------------+         |  queue_items       |
                                             |  playlists         |
   BACA ------------------------------------>|                    |
   KABAR <-----------------------------------| Realtime (WS)      |
                                             +--------------------+
         PC-A        PC-B        PC-C   ... 30 PC
      [hidden YouTube IFrame player di tiap browser]
                        |
                 audio: YouTube CDN -> browser langsung
```

**Audio tidak pernah lewat server.** Setiap browser punya hidden YouTube
IFrame player resmi. Server hanya mencatat *"lagu X berada di posisi P pada
waktu T"*, lalu setiap klien menghitung sendiri posisi yang seharusnya dan
menyesuaikan playernya.

Akibatnya:

- Biaya bandwidth server **nol**
- Google yang menangani PO token, SABR, dan signature — jadi **tidak ada
  perawatan rutin** dan tidak akan rusak sendiri saat YouTube berubah
- Pembacaan data langsung dari browser ke Supabase, dan realtime lewat
  WebSocket Supabase, sehingga **Vercel tidak pernah menahan koneksi terbuka**

### Konsekuensi yang perlu diketahui

| Hal | Keterangan |
|---|---|
| **Iklan** | Pengguna non-Premium akan kena iklan sesekali. PC itu akan tertinggal selama iklan, lalu **menyusul otomatis** setelah selesai. PC lain tidak terpengaruh. |
| **Perlu 1x klik** | Browser hanya mengizinkan audio dimulai akibat gerakan pengguna. Pada kunjungan pertama itu tombol "Gabung"; setelahnya nama tidak ditanya lagi dan izin audio diminta lewat bilah kecil yang tidak memblokir apa pun. |
| **Track tertentu** | Sebagian kecil lagu dilarang disematkan oleh pemiliknya; lagu seperti itu ditandai dan **dilewati otomatis**. |

---

## Setup

### 1. Buat project Supabase

1. Daftar di [supabase.com](https://supabase.com), buat project baru (plan Free).
2. Buka **SQL Editor**, tempel seluruh isi
   [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql),
   lalu jalankan. Skrip ini membuat tabel, **hak akses (GRANT)**, policy RLS,
   dan mendaftarkan tabel ke Realtime. Aman dijalankan berulang — kalau
   nanti ada yang perlu diperbaiki, cukup jalankan ulang seluruh filenya.
3. Buka **Project Settings → API**, catat tiga nilai:
   - Project URL
   - `anon` public key
   - `service_role` secret key

### 2. Jalankan di komputer sendiri

```bash
npm install
cp .env.example .env.local     # lalu isi nilainya
npm run dev
```

Buka <http://localhost:3000>.

### 3. Deploy ke Vercel

```bash
npx vercel
```

Lalu di dashboard Vercel → **Settings → Environment Variables**, isi:

| Variable | Nilai |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL dari Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role secret key |
| `NEXT_PUBLIC_DEFAULT_ROOM` | `kantor` |

Bagikan URL hasil deploy ke 30 PC. Selesai.

> **Catatan:** project Supabase free akan **pause setelah 7 hari tanpa
> aktivitas**. Untuk pemakaian harian di kantor ini tidak jadi masalah; kalau
> sempat pause, aktifkan kembali dari dashboard Supabase.

---

## Pemakaian

> **WAJIB dijalankan ulang setelah update ini.** Tempel ulang seluruh
> [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) di
> **SQL Editor** Supabase (aman diulang).
>
> Yang dilakukannya:
>
> - tabel **`messages`** untuk chat, beserta grant, RLS, dan pendaftaran realtime
> - mendaftarkan **`rooms`** ke publication realtime — tanpa itu, room yang
>   dihapus atau diganti namanya tetap tampil di PC lain sampai di-refresh
> - menambah kolom `rooms.created_by` dan `rooms.has_pin`
> - **memindahkan PIN lama** dari baris `admin_pin` ke `admin_pin:kantor`
>
> Tanpa langkah terakhir itu, PIN yang sekarang berhenti berlaku dan pembatasan
> di room `kantor` **mati diam-diam** — semua orang mendadak jadi pengatur,
> tanpa satu pun pesan kesalahan.
>
> Sebelum dijalankan, sebagian besar aplikasi tetap hidup; yang tidak akan
> bekerja adalah **chat** (tabelnya belum ada) dan **daftar room yang ikut
> berubah sendiri**.

- **Room**: URL `/room/kantor`. Mau room terpisah per divisi? Buat lewat menu
  nama room di header, atau buka `/room` untuk daftar semuanya. Id room harus
  huruf kecil, angka, dan tanda hubung (3–32 karakter) — divalidasi ketat karena
  nama cookie sesi pengatur diturunkan darinya.

  Room **tidak lagi terbentuk dari alamat**. Dulu membuka `/room/apa-saja`
  langsung melahirkan room baru, jadi salah ketik satu huruf menghasilkan room
  kosong dan daftar room perlahan terisi sampah. Sekarang alamat yang belum ada
  menampilkan halaman "room ini belum ada" beserta tombol untuk membuatnya
  lewat form — dengan PIN dan pengaturnya sekalian.
- **Siapa online**: klik jumlah online di header. Menampilkan daftar nama,
  penanda **(kamu)**, dan siapa yang sedang menjadi *conductor* — browser yang
  memajukan antrean untuk semua orang. Nama diisi sendiri masing-masing dan
  **tidak diverifikasi**.
- **Suara**: ikon speaker di header. Volume, bisukan, preset cepat
  (Senyap/Kerja/Kencang), dan kecepatan putar — semuanya **lokal per PC**.
- **Masuk**: isi nama sekali. Kunjungan berikutnya **tidak ditanya lagi** —
  nama tersimpan di browser. Klik nama di kanan atas untuk menggantinya.
- **Menambah lagu**: cari, lalu tekan **Antre**. Semua PC langsung melihatnya.
- **Menata antrean**: **geser (drag and drop)** baris di daftar Berikutnya.
  Tombol panah juga tetap ada untuk perangkat sentuh dan pemakaian keyboard.
- **Kontrol** (play/pause/skip/geser posisi): berlaku untuk **seluruh room**.
- **Volume & mute**: **lokal di tiap PC**, disimpan di browser masing-masing.
  Mengubahnya tidak mengganggu orang lain.
- **Playlist**: tekan ikon playlist di baris hasil pencarian, di player bar,
  atau **di baris antrean** — lagu yang sedang mengantre pun bisa disimpan ke
  playlist. Klik sebuah playlist untuk membuka isinya; **klik namanya untuk
  mengganti nama**. **Antre semua** memuat seisi playlist.
- **Putar sekarang** (pengatur): tombol ▶ di samping playlist memutar seisi
  playlist saat itu juga, dan tombol ▶ per lagu memutar satu lagu saja. Lagu
  yang sudah diantre orang lain **tidak dihapus**, hanya bergeser ke belakang —
  setelah playlist habis, antrean lanjut seperti biasa.
- **Beranda**: saat kotak pencarian kosong, yang tampil adalah rak kartu bergaya
  YT Music: **Sering diputar di kantor** (dihitung dari riwayat room) dan
  **Mirip dengan "<lagu>"** (radio YT Music dari lagu yang sedang diputar).
  Aksi di kartu hanya **antre**, terbuka untuk semua. Room yang belum punya
  riwayat menampilkan chip genre sebagai titik awal.
- **Video atau Lirik**: saklar di atas area utama. **Video** menampilkan
  videonya lengkap dengan kontrol bawaan YouTube — termasuk **picture-in-picture**
  dan layar penuh. **Lirik** menampilkan lirik bersinkron; player bar dan antrean
  tetap bisa dipakai di keduanya. Pilihannya **lokal per PC**.

  Catatan yang disengaja: dengan kontrol YouTube menyala, siapa pun bisa
  menggeser videonya SENDIRI — mesin sinkronisasi menariknya kembali dalam ~1
  detik, jadi room tidak ikut rusak. Itu satu-satunya jalan ke PiP: videonya ada
  di iframe lintas-origin, dan aplikasi ini tidak bisa memanggil PiP sendiri.
- **Seret dan lepas**: kartu lagu di beranda bisa **diseret** ke panel antrean
  atau ke baris playlist. Baris antrean bisa diseret ke **area tempat sampah**
  yang muncul saat menyeret, untuk dikeluarkan. Dilepas di tempat lain tidak
  menghapus apa pun — pengeluaran lagu tidak bisa dibatalkan, jadi niatnya harus
  jelas.
- **Chat**: tab keempat di panel kanan. Teks, **emoji besar**, **stiker
  sendiri** (dari `public/stickers/`), dan **GIF**. Pesan bisa ditarik kembali
  oleh pengirimnya; pengatur bisa menghapus pesan siapa pun. Riwayat dijaga di
  200 pesan terakhir per room. Karena posisi pemutaran sudah disinkronkan ke
  clock server, **baris yang sama menyala di semua PC pada saat yang sama** —
  jadi bisa ditonton bareng di satu monitor. Gulir sendiri untuk membaca ke
  depan; gulir otomatis berhenti sebentar lalu menyusul kembali.
- **Aktivitas**: tab ketiga di panel kanan. Mencatat siapa menambahkan lagu apa
  dan siapa mengubah pemutaran, muncul realtime tanpa refresh.
- **Lebar panel**: tarik pembatas antara pencarian dan panel kanan. Klik ganda
  untuk mengembalikan. Tersimpan **lokal per PC**, tidak mengubah tampilan
  orang lain.
- **Pindah room**: klik nama room di header, atau buka `/room` untuk daftar
  lengkapnya (lengkap dengan jumlah lagu menunggu dan ikon gembok untuk room
  yang sudah punya pengatur). Nama, volume, dan identitas tersimpan di browser
  tanpa terikat room, jadi pindah room **tidak menanyakan nama lagi**.
- **Mode TV**: ikon TV di header. Layar penuh berisi cover besar, judul, lirik
  bersinkron, dan antrean berikutnya — untuk monitor bersama. Sengaja **tanpa
  tombol kontrol apa pun**: monitor bersama biasanya tidak dijaga siapa pun.
- **Pintasan keyboard**:

  | Tombol | Aksi | Siapa |
  |---|---|---|
  | `Spasi` / `K` | putar / jeda | pengatur |
  | `←` `→` | geser 5 detik | pengatur |
  | `N` / `P` | lagu berikutnya / sebelumnya | pengatur |
  | `M` | mute (lokal per PC) | semua |
  | `L` | buka/tutup lirik | semua |
  | `/` | lompat ke kotak pencarian | semua |

  Semuanya **mati total selagi mengetik** di kotak pencarian atau isian mana
  pun. Tanpa itu, menekan spasi saat mengetik akan menjeda musik satu kantor
  dan yang mengetik tidak akan mengerti kenapa. Diuji dengan penekanan tombol
  sungguhan lewat CDP, bukan event buatan.

### Kalau audio tidak terdengar saat halaman dibuka

Browser hanya mengizinkan audio dimulai sebagai akibat klik. Saat autoplay
diblokir, lagu **tetap diputar dalam keadaan bisu** sehingga PC itu tetap
sinkron, dan muncul bilah merah *"Audio dibisukan browser — klik untuk
mendengarkan"*. Sekali klik, audio langsung terdengar pada detik yang tepat.

Bilah itu tidak muncul di PC yang pemakainya memang sengaja membisukan.

### Dua hal yang TIDAK bisa dibuat, dan sebabnya sama

Audionya diputar di dalam **iframe YouTube yang beda origin**, jadi halaman ini
tidak pernah memegang suaranya. Dua permintaan yang wajar jadi buntu karenanya:

**Pemutaran latar di HP.** Embed YouTube **menjeda dirinya sendiri** begitu
halaman tersembunyi — ia memantau Page Visibility API dan berhenti atas
kemauannya sendiri. Itu dipasang YouTube dengan sengaja supaya pemutaran latar
di HP hanya untuk pelanggan Premium. Memanggil `playVideo()` lagi tidak andal:
panggilannya bisa mendarat selagi embed masih menyelesaikan jeda-nya lalu
tertimpa, dan karena halaman jadi senyap, Chrome memperlambat timer-nya.

Yang dikerjakan — **upaya terbaik, bukan jaminan**:

- **Mencoba melanjutkan** saat halaman tersembunyi: `playVideo()` dipanggil
  ulang setelah jeda, sampai 5 kali dengan jeda menaik. Sengaja tidak dipanggil
  seketika — panggilan yang bersamaan dengan `visibilitychange` bisa mendarat
  selagi embed masih menyelesaikan jeda-nya sendiri lalu tertimpa.
- **Wake Lock** menahan layar agar tidak tidur **selagi lagu berjalan**. Diminta
  ulang pada setiap `visibilitychange`, karena browser melepasnya sendiri saat
  halaman tersembunyi dan tidak mengembalikannya.
- **Susul seketika saat kembali**: begitu tab terlihat lagi, posisi langsung
  di-seek ke detik room — tidak menunggu siklus koreksi berikutnya.

Hasilnya per platform, dinyatakan apa adanya:

| Keadaan | Hasil |
|---|---|
| Android (Chrome/Edge), browser di-minimize | **sering berhasil** |
| iPhone (semua browser di iOS), di-minimize | **tidak bisa** — iOS menghentikan audio iframe lintas-origin di latar |
| Browser **ditutup**, perangkat mana pun | **tidak mungkin** — halamannya sudah tidak ada |

Supaya musik kantor tidak pernah putus: biarkan **satu PC tetap terbuka**. Room
ini tersinkron, jadi PC itulah yang membunyikan musiknya dan HP cukup jadi
remote.

**Equalizer.** Butuh Web Audio API memegang audionya, dan
`createMediaElementSource` pada media lintas-origin menghasilkan **senyap**
karena CORS. IFrame API hanya menyediakan `setVolume` dan `setPlaybackRate` —
tidak ada satu pun kontrol nada. Jadi panel **Suara** hanya memuat yang
benar-benar bekerja: volume, bisukan, preset, dan kecepatan putar. Slider
bass/treble yang tidak mengubah apa pun sengaja TIDAK dipasang.

> Kecepatan pilihan pengguna menjadi **basis**, dan koreksi drift mengalikan di
> atasnya — bukan menimpanya. Tanpa itu, setelan 1.25× akan melompat sendiri ke
> 1.0 dalam hitungan detik, karena koreksilah yang terakhir menulis kecepatan.

---

## Wewenang — dua tingkat, per room

**Setiap room punya dua PIN sendiri.** Pengatur room A tidak punya wewenang apa
pun di room B.

| Tingkat | Untuk apa | Cookie |
|---|---|---|
| **PIN masuk** | boleh membuka room & ikut mendengarkan | `mk_entry_<roomId>` |
| **PIN pengatur** | memutar, menjeda, menata, mengatur room | `mk_admin_<roomId>` |

PIN masuk **opsional**: room tanpa PIN masuk terbuka untuk siapa pun yang tahu
alamatnya — itu keadaan room lama, dan membuatnya tertutup diam-diam akan
mengunci orang keluar dari room yang selama ini mereka pakai. Pengatur bisa
memasangnya lewat **Pengaturan room → PIN masuk**.

> **Batas yang perlu dinyatakan:** PIN masuk mengunci **aplikasinya**, bukan
> datanya. Browser membaca Supabase langsung dengan anon key — yang memang
> diperlukan agar realtime bekerja — jadi orang yang memegang anon key tetap
> bisa membaca antrean room mana pun lewat `curl`. Untuk menghentikan orang
> berpindah-pindah room: cukup. Sebagai rahasia: tidak.

Cara mendapatkannya:

- **Membuat room** → klik nama room di header → *Buat room baru*. Isi nama, id,
  dan PIN. Yang membuat **langsung menjadi pengatur** room itu.
- **Room yang belum punya PIN** (room lama, atau room yang dibuat sebelum
  perubahan ini) terbuka untuk semua orang. Siapa pun di dalamnya bisa
  mengklaimnya lewat **Pengatur?** → *Pasang PIN*.
- **Mengganti PIN** → tombol **Pengatur** (setelah masuk) → tab *PIN pengatur*.
  Perlu PIN lama, PIN baru, dan konfirmasinya.

Status tersimpan 30 hari sebagai cookie `HttpOnly` **per room**
(`mk_admin_<roomId>`), jadi satu orang bisa menjadi pengatur beberapa room
sekaligus tanpa saling menimpa.

`ADMIN_PIN` di environment masih didukung sebagai cadangan, tapi **hanya untuk
room bawaan** (`NEXT_PUBLIC_DEFAULT_ROOM`). Kalau ia berlaku untuk semua room,
satu variabel env akan membuka setiap room yang belum punya PIN — kebalikan dari
yang dimaksud.

### Empat hal yang perlu diketahui tentang PIN

**PIN tersimpan apa adanya (raw).** Siapa pun yang bisa membuka dashboard
Supabase, atau memegang `SUPABASE_SERVICE_ROLE_KEY`, bisa membacanya. Itu
memang disengaja.

**PIN per room disimpan di `app_settings`, BUKAN sebagai kolom di `rooms`.**
Ini syarat, bukan pilihan gaya. Tabel `rooms` diberi hak `select` kepada `anon`,
dan browser membaca Supabase secara **langsung** dengan anon key — jadi kolom
PIN di sana akan terbaca publik hanya dengan satu panggilan `curl`. Kuncinya
`admin_pin:<roomId>`, di tabel yang `service_role`-only. `rooms.has_pin` hanya
**penanda boolean** untuk ikon gembok, dan tidak membocorkan apa pun.
`npm run db:check` menegaskan keduanya — termasuk asersi bahwa `rooms` tidak
punya kolom bertipe teks yang namanya mengandung `pin`.

**Token sesi terikat ke room-nya.** Tanda tangannya mencakup id room
(`admin|<roomId>|<expiresAt>`). Tanpa itu, dua room yang kebetulan memakai PIN
yang sama akan menghasilkan tanda tangan identik, sehingga pengatur room A
otomatis menjadi pengatur room B — dan orang **akan** memakai `1234` di
mana-mana. Nama cookie yang terpisah tidak cukup: nama cookie ditentukan klien.
Diuji langsung, termasuk mengirim nilai token room A dengan nama cookie room B.

**Mengganti PIN mengeluarkan semua pengatur room itu.** Cookie sesi
ditandatangani dengan PIN sebagai kunci, jadi begitu PIN diganti semua sesi lama
tidak sah lagi. Yang mengganti langsung menerima cookie baru — tanpa itu ia akan
mengeluarkan dirinya sendiri tepat setelah berhasil. Room lain tidak terpengaruh.

**Mengganti PIN tetap meminta PIN lama**, walaupun yang meminta sudah terbukti
pengatur. Cookie bertahan 30 hari, jadi PC yang ditinggal dalam keadaan login di
meja terbuka tidak boleh bisa mengganti PIN room hanya dengan membuka menunya.

### Kenapa PIN, bukan nama

Yang di-HMAC adalah **cookie sesinya**, bukan PIN-nya — dua hal berbeda.
Tanda tangan di cookie itulah yang membuat cookie pengatur tidak bisa dikarang
sendiri.

`nickname` dideklarasikan sendiri oleh klien — dikirim di body request dan hanya
dibersihkan panjangnya. Memeriksa `nickname === "rafif"` tidak memberi
perlindungan: siapa pun bisa mengetik nama itu, atau memanggil API langsung
dengan nama tersebut. Hanya PIN yang tidak bisa dipalsukan.

`NEXT_PUBLIC_ADMIN_LABEL` hanya label tampilan dan **tidak** memberi wewenang.

### Siapa boleh apa

| Aksi | Pengatur | Peserta |
|---|---|---|
| Cari lagu | ya | **ya** |
| **Tambah lagu ke antrean** | ya | **ya** |
| Antre seisi playlist | ya | **ya** |
| Antre lagu dari kartu rekomendasi | ya | **ya** |
| Volume & mute (lokal per PC) | ya | **ya** |
| Lihat antrean, riwayat, playlist | ya | **ya** |
| Play / pause / skip / sebelumnya | ya | tidak |
| Geser posisi lagu | ya | tidak |
| Hapus lagu dari antrean | ya | hanya lagunya sendiri, sebelum diputar |
| Urutkan antrean (drag) | ya | tidak |
| **Buat playlist** | ya | **ya** |
| **Simpan lagu ke playlist** | ya | **ya** |
| **Keluarkan lagu dari playlist** | ya | **ya** |
| **Hapus playlist** | ya | **ya** (dengan konfirmasi) |
| **Buat room baru** | ya | **ya** |
| **Pindah room** | ya | **ya** |
| **Putar sekarang** (lagu / playlist) | ya | tidak |
| Ganti nama room / ubah PIN / hapus room | ya | tidak |

Garis pemisahnya bukan "mengubah data bersama", melainkan **"mengganggu orang
lain saat itu juga"**. Menyusun playlist tidak mengganggu siapa pun dan bisa
dibereskan kapan saja; memotong lagu yang sedang didengar satu ruangan tidak
bisa dibatalkan dan langsung terdengar semua orang.

Hapus playlist terbuka untuk semua, sesuai permintaan, tapi lewat dialog
konfirmasi — itu mencegah **kekeliruan**, bukan membatasi wewenang. Siapa pun
yang memanggil endpoint-nya langsung tetap diizinkan.

### Dua hal yang sengaja dirancang begitu

**`ADMIN_PIN` kosong = pembatasan mati.** Kalau gagal ke arah terkunci, deploy
baru tidak akan bisa memutar apa pun sama sekali. UI menampilkan pemberitahuan
saat pembatasan tidak aktif.

**Putar sekarang itu wewenang pengatur, bukan wewenang antrean.** Yang
dilakukannya adalah menyela lagu yang sedang didengar seluruh kantor, jadi
wewenangnya sama dengan play/pause — bukan sama dengan "antre". Lagu yang
tersela ditandai **sudah diputar**, bukan dikembalikan ke antrean:
mengembalikannya akan membuatnya mulai dari detik 0 lagi, dan mendengar ulang
lagu dari awal lebih mengganggu daripada melewatinya.

**Maju otomatis saat lagu habis TIDAK dikunci.** Itu dipicu browser conductor,
bukan manusia. Kalau ikut dikunci, musik berhenti total begitu pengatur tidak
online. Pengamanannya tetap ada lewat pemeriksaan `version`, bukan lewat
identitas.

### Kepemilikan lagu memakai clientId

Aturan "boleh menghapus lagu sendiri" diperiksa lewat kolom
`added_by_client_id`, bukan `added_by`. Nickname bisa diaku siapa saja — cukup
mengetik nama orang lain — sehingga kepemilikan berbasis nama tidak bisa
ditegakkan. `clientId` adalah UUID acak di `localStorage` dan tidak bisa ditebak.

Lagu yang ditambahkan **sebelum** kolom ini ada bernilai null, jadi hanya
pengatur yang bisa mengeluarkannya.

> Kolom itu datang dari migration. Kalau kode sudah ter-deploy tetapi SQL-nya
> belum dijalankan, menambah lagu tetap berhasil — hanya tanpa catatan
> kepemilikan — dan peringatan tercatat di log server. Perilakunya pulih sendiri
> setelah migration dijalankan.

### Batas kepercayaan pada riwayat aksi

Tab **Aktivitas** mencatat dua hal yang tingkat kepercayaannya berbeda:

| Field | Asal | Bisa dipercaya? |
|---|---|---|
| lencana **pengatur** | cookie ber-HMAC, diverifikasi server | **ya** |
| nama pelaku | dikirim klien, seperti `added_by` di antrean | **tidak** |

Jadi "pengatur menjeda lagu" bisa dipercaya; "rafif" di sebelahnya hanya label
yang dikirim browser. Cukup untuk jukebox kantor, tapi bukan jejak audit yang
tahan sengketa.

PIN **tidak pernah** dicatat maupun ditampilkan.

### Menyembunyikan tombol bukan kontrol akses

Penegakannya ada di setiap route handler, bukan di tampilan. Buktinya bisa
diperiksa tanpa browser:

```bash
# Harus 403
curl -X POST localhost:3000/api/room/kantor/control   -H 'Content-Type: application/json' -d '{"action":"pause"}'

# Tetap 403 — nama tidak memberi wewenang
curl -X POST localhost:3000/api/room/kantor/control   -H 'Content-Type: application/json'   -d '{"action":"pause","nickname":"rafif"}'

# Harus 200 — ini yang memang terbuka untuk semua
curl -X POST localhost:3000/api/room/kantor/queue   -H 'Content-Type: application/json'   -d '{"track":{"videoId":"...","title":"..."},"nickname":"Budi"}'
```

---

### Satu-satunya hal yang menghubungi pihak luar selain YouTube

**Pencarian GIF di chat** mengirim kata kuncinya ke Tenor (atau Giphy), dan
setiap GIF yang tampil di chat diunduh oleh setiap PC langsung dari server
mereka — jadi mereka melihat alamat IP kantor. API key-nya tetap di server dan
tidak pernah sampai ke browser, tapi itu tidak mengubah fakta di atas.

Fiturnya **tidak aktif** kecuali `GIF_API_KEY` diisi. Tanpa itu, tab GIF
menampilkan keterangan "belum diatur", sementara **emoji** dan **stiker
sendiri** tetap berjalan tanpa menghubungi siapa pun.

Host GIF yang diterima dibatasi daftar-putih **di server** sebelum disimpan.
Tanpa itu, satu pesan `kind: "gif"` berisi URL apa pun akan membuat seluruh PC
di room mengunduh dari alamat pilihan pengirim.

---

## Arsitektur sinkronisasi

Tiga hal di bawah ini yang membuat sinkronisasi benar-benar terasa tepat.

### 1. Koreksi selisih jam antar PC

Jam Windows antar komputer bisa selisih beberapa detik. Karena posisi lagu
dihitung dari selisih waktu, memakai `Date.now()` mentah akan membuat setiap
PC meleset sebesar error jamnya sendiri.

`lib/sync/clock.ts` mengukur offset ke `/api/time` dengan cara ala NTP: ambil
5 sampel, pakai yang **round-trip-nya tercepat** (bukan reratanya — sampel
tercepat paling sedikit terkena antrean jaringan, jadi asumsi latensi simetris
paling mendekati benar di sana).

Konsekuensinya seluruh kode server menulis `updated_at` memakai `Date.now()`
dari Node, **bukan** `now()` milik Postgres, supaya semuanya berada pada satu
kerangka waktu.

### 2. Koreksi drift bertingkat

Di `lib/sync/engine.ts`, diperiksa setiap 1 detik:

| Selisih | Tindakan |
|---|---|
| > 1500 ms | `seekTo()` — seek paksa |
| 300–1500 ms | ubah `playbackRate` ke 1.05 / 0.95 — lagu tetap mengalir, tidak terdengar |
| < 300 ms | diamkan, dan pulihkan kecepatan ke 1.0 |

Dukungan kecepatan pecahan **diuji saat runtime**, karena tidak semua player
menghormati nilai seperti 1.05. Bila tidak didukung, selisih menengah sengaja
**dibiarkan** — seek yang terlalu sering lebih mengganggu daripada selisih
yang sebenarnya tidak terdengar.

### 3. Conductor + pemeriksaan versi

Vercel tidak punya proses yang hidup terus, jadi tidak ada yang bisa memajukan
antrean saat lagu habis. Pekerjaan itu diberikan ke salah satu browser:
peserta paling lama bergabung, dipilih lewat Supabase Presence.

Tapi mengandalkan itu saja rapuh. Jadi `room_state.version` dinaikkan pada
setiap perubahan, dan setiap UPDATE menyertakan syarat `version` **di dalam
pernyataan SQL-nya**. Dua permintaan bersamaan tidak mungkin dua-duanya
berhasil — yang kalah dibalas `409`, yang merupakan hasil **normal**, bukan
error.

Inilah yang menjamin satu lagu berakhir hanya memajukan antrean **satu
langkah**, bukan tiga puluh.

---

## Pengujian

```bash
npm test         # 177 unit test: sinkronisasi, antrean, wewenang, lirik, PIN
npm run build    # produksi + typecheck
npm run db:check # validasi migration terhadap Postgres sungguhan (butuh Docker)
npm run check:browser  # perilaku di browser sungguhan (butuh Chrome + dev server)
```

`npm run check:browser` ada karena satu kelas bug tidak mungkin tertangkap
`tsc`, `eslint`, maupun unit test: pustaka pihak ketiga yang memutasi DOM saat
runtime. YouTube IFrame API **mengganti** elemen host yang dioper ke
`new YT.Player(el)` dengan `<iframe>`; kalau elemen itu dirender React, React
tetap memegangnya sebagai titik acuan dan melempar
`NotFoundError: insertBefore` begitu ada dialog dibuka. Itu pernah lolos ke
commit dengan semua pemeriksaan hijau. Skrip ini menjalankan Chrome headless
lewat CDP dan menegaskan hal yang hanya terlihat saat benar-benar dijalankan.

Unit test mencakup hal yang tidak mungkin diperiksa dengan mata di browser —
termasuk pembuktian bahwa dua PC dengan selisih jam 30 detik menghitung posisi
target yang **identik**, dan bahwa menggeser lagu ke posisi paling bawah benar-
benar mendarat di akhir (bukan kedua dari akhir, kesalahan khas kalau item yang
ditarik tidak dikeluarkan dari daftar lebih dulu).

`npm run db:check` menjalankan migration di container Postgres sekali pakai.
Ini penting karena **`npm test` dan `npm run build` tidak menyentuh database
sama sekali**, jadi keduanya tidak bisa menangkap kesalahan SQL. Yang diperiksa:

1. migration jalan tanpa error di database kosong
2. migration jalan ulang tanpa error (idempoten)
3. `anon` hanya punya `SELECT`, `service_role` punya keempat hak
4. `anon` benar-benar ditolak saat mencoba menulis
5. `anon` tidak punya hak apa pun pada `app_settings` (tabel berisi PIN)
6. `top_played_tracks` mengurutkan hasilnya **menurun** menurut jumlah
   pemutaran, mengambil metadata dari pemutaran terbaru, dan tidak bocor antar
   room

Asersi nomor 6 sempat salah dan **hijau padahal tidak menguji apa pun**: versi
pertamanya memakai `string_agg(... order by play_count desc)`, yang mengurutkan
ulang hasilnya sendiri. Dibuktikan dengan membalik `order by count(*) desc`
menjadi `asc` di dalam fungsinya — asersinya tetap lolos. Sekarang urutan baris
dibaca apa adanya lewat `row_number() over ()`, dan uji negatif yang sama
langsung gagal sebagaimana mestinya.

Jalankan ini setiap kali menyentuh `0001_init.sql`.

### Uji manual yang masih perlu dilakukan

Setelah Supabase terisi, buka **3 jendela browser** dengan nama berbeda:

| Uji | Yang harus terjadi |
|---|---|
| Tambah lagu dari jendela A | Muncul instan di B dan C |
| Tekan skip di B | A dan C ikut skip, **tepat satu kali** (bukan 3x) |
| Biarkan satu lagu habis | Maju **tepat satu lagu** |
| Bandingkan posisi | Selisih antar jendela < 300 ms |
| Geser jam Windows satu PC maju 30 detik | Tetap sinkron — ini yang membuktikan koreksi offset bekerja |
| Tutup jendela conductor | Jendela lain mengambil alih, lagu berikutnya tetap jalan |
| Putus koneksi satu PC sebentar | Setelah tersambung, langsung menyusul posisi room |

---

## Troubleshooting

### `42501 permission denied for table rooms`

```
[queue:GET] { code: '42501', message: 'permission denied for table rooms' }
```

**Jalankan ulang seluruh isi `supabase/migrations/0001_init.sql`.**

Penyebabnya hak akses tabel belum diberikan. Sejak **30 Oktober 2026**,
Supabase tidak lagi memberi tabel baru di schema `public` hak akses Data API
secara otomatis — setiap tabel butuh `GRANT` eksplisit, dan itu sekarang sudah
ada di dalam migration.

Yang penting dipahami: **`GRANT` dan RLS adalah dua lapisan berbeda, dan
keduanya harus ada.**

| Lapisan | Menentukan |
|---|---|
| `GRANT` | boleh/tidak sebuah role menyentuh tabelnya sama sekali |
| Policy RLS | baris mana yang boleh dilihat role itu |

Punya policy tanpa `GRANT` tetap menghasilkan 42501.

Jangan tergoda menuruti `hint` di pesan errornya saja (`GRANT ... ON
public.rooms TO service_role`). Itu hanya menyebut tabel pertama yang
tersentuh, jadi error berikutnya akan muncul satu per satu — dan `anon`
juga butuh `SELECT`, yang kalau kurang membuat **Realtime diam tanpa error
sama sekali**. Migration sudah memberikan keduanya sekaligus.

Memeriksa hasilnya di SQL Editor:

```sql
select grantee, table_name,
       string_agg(privilege_type, ', ' order by privilege_type) as privileges
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee in ('anon', 'service_role')
group by grantee, table_name
order by grantee, table_name;
```

Yang benar: `service_role` punya `DELETE, INSERT, SELECT, UPDATE` di kelima
tabel, dan `anon` **hanya `SELECT`**. Kalau `anon` punya hak tulis, itu
masalah keamanan — anon key tertanam di bundle browser dan bisa dibaca siapa
pun.

### Antrean tidak ikut berubah di PC lain

Gejala paling menipu, karena **tidak memunculkan error apa pun**. Hampir selalu
karena `anon` kehilangan hak `SELECT`: Realtime memeriksa hak akses sebagai
role yang berlangganan, dan kalau ditolak ia hanya diam. Jalankan query
pemeriksaan di atas, lalu jalankan ulang migration bila perlu.

### `Cannot find module './638.js'` atau semua `/_next/static/*` jadi 404

```
Error: Cannot find module './638.js'
Require stack:
- .next/server/webpack-runtime.js
- .next/server/app/api/time/route.js
```

**Hentikan dev server, lalu jalankan `npm run dev:clean`.**

Penyebabnya artefak build yang tertinggal: menjalankan `npm run build`
(produksi) lalu `npm run dev` di direktori yang sama membuat `.next` berisi
campuran keduanya. Dev server lalu memuat file produksi yang menunjuk nomor
chunk dari build lama — chunk yang sudah tidak ada.

Gejala pengenalnya: **setiap** permintaan jadi 500, termasuk route paling
sederhana seperti `/api/time` yang tidak punya dependency apa pun, dan semua
`/_next/static/*` balik 404.

Kalau pernah menjalankan `npm run build`, pakai `npm run dev:clean` alih-alih
`npm run dev` untuk kembali ke mode pengembangan.

### Semua route 500 setelah `npm install` atau upgrade

Gejalanya menyesatkan: **setiap** permintaan gagal, termasuk `/api/time` yang
tidak punya dependensi apa pun. Di log muncul hal seperti
`Incompatible React versions` atau `ENOENT ...node_modules/next/...`.

Penyebabnya `node_modules` ditimpa **sementara `next dev` masih berjalan**, jadi
proses lama memegang module graph yang sudah tidak ada. Perbaikannya: hentikan
dev server, lalu `npm run dev:clean`.

Jangan jalankan `npm install` atau upgrade saat `next dev` hidup.

### Pencarian lagu gagal

Perbarui `YTMUSIC_CLIENT_VERSION` — lihat bagian Pemeliharaan di bawah.

---

## Struktur kode

```
app/
  room/[roomId]/page.tsx          halaman room
  api/
    search/                       pencarian YouTube Music
    time/                         referensi waktu untuk koreksi jam
    room/[roomId]/
      queue/                      tambah / hapus / urutkan antrean
      control/                    play, pause, seek, skip, prev
      advance/                    maju otomatis (wajib pakai version)
      report-unplayable/          lapor lagu yang dilarang disematkan
    playlists/                    playlist tersimpan

lib/
  ytmusic.ts                      klien InnerTube WEB_REMIX
  room.ts                         semua mutasi state + pemeriksaan versi
  playlists.ts                    operasi playlist
  sync/clock.ts                   estimasi offset jam ala NTP
  sync/engine.ts                  perhitungan posisi + keputusan koreksi
  youtube-iframe.ts               pemuat IFrame API + tipe player
  nickname.ts                     nickname & volume lokal per PC

hooks/
  useRoomState.ts                 langganan realtime state + antrean
  usePresence.ts                  daftar pendengar + pemilihan conductor
  useServerClock.ts               pembaca waktu server terkoreksi
  useYouTubeEngine.ts             hidden player + probe dukungan nudge
  useSyncedPlayback.ts            loop koreksi drift + penanganan iklan
  usePlaylists.ts                 playlist tersimpan

lib/sort-order.ts                 perhitungan sort_order (server + klien)
  lib/queue-order.ts                terjemahan hasil drag-and-drop
  lib/lyrics.ts                     pemilihan baris lirik aktif
  lib/activity.ts                   pencatatan riwayat (best-effort)
  lib/auth.ts                       wewenang pengatur
  lib/admin-pin.ts                  sumber PIN (database -> env) + cache
  lib/admin-token.ts                token sesi (HMAC)

components/
  AddToPlaylistButton.tsx           menu pilih playlist (pengganti window.prompt)
  LyricsOverlay.tsx                 lirik layar penuh, baris aktif disorot
  ActivityPanel.tsx                 riwayat siapa melakukan apa
  AdminPinDialog.tsx                masuk sebagai pengatur
  PlaylistPanel.tsx                 daftar playlist + tampilan isinya
  Queue.tsx                         antrean dengan drag-and-drop

tests/sync-engine.test.ts         unit test logika sinkronisasi
tests/queue-order.test.ts         unit test penataan urutan antrean
supabase/migrations/0001_init.sql skema + GRANT + RLS + realtime
```

---

## Pemeliharaan

Satu-satunya bagian yang sewaktu-waktu bisa perlu disesuaikan adalah versi
klien API pencarian YouTube Music. Kalau suatu hari pencarian mulai gagal,
ubah env berikut di Vercel — **tanpa perlu ubah kode**:

```
YTMUSIC_CLIENT_VERSION=1.20241127.01
```

Nilai terbarunya bisa dilihat dari `music.youtube.com` di DevTools.
