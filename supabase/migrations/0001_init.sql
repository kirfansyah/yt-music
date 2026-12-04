-- =====================================================================
-- Pemutar Musik Bersama — skema awal
--
-- Model sinkronisasi: server hanya menyimpan state otoritatif
-- (lagu apa, sedang jalan/berhenti, posisi, kapan dicatat). Klien
-- menghitung posisi target sendiri, jadi tidak perlu polling.
--
-- PENTING: kolom updated_at SELALU ditulis oleh route handler Next.js
-- memakai Date.now() dari Node, BUKAN now() milik Postgres. Alasannya
-- /api/time juga memakai clock Node, sehingga klien, updated_at, dan
-- endpoint waktu berada pada satu domain clock yang sama.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- Rooms
-- ---------------------------------------------------------------------
create table if not exists rooms (
  id         text primary key,
  name       text not null,
  created_at timestamptz not null default now()
);

-- Pembuat room, untuk ditampilkan di daftar room.
-- Sama seperti queue_items.added_by: nama yang DIDEKLARASIKAN KLIEN dan tidak
-- diverifikasi, jadi ini label, bukan bukti kepemilikan. Yang menentukan
-- wewenang tetap PIN.
alter table rooms add column if not exists created_by text not null default 'anon';

-- PENANDA apakah room ini punya PIN. BUKAN PIN-nya.
--
-- Perbedaan ini penting dan bukan sekadar penamaan: `rooms` diberi hak select
-- kepada role `anon` (lihat blok GRANT di bawah), dan browser memang membaca
-- Supabase langsung dengan anon key. Kolom berisi PIN di tabel ini akan terbaca
-- publik hanya dengan satu panggilan curl.
--
-- Karena itu PIN-nya sendiri disimpan di app_settings dengan kunci
-- `admin_pin:<roomId>` — tabel service_role-only. Kolom boolean ini hanya untuk
-- menampilkan ikon gembok di daftar room, dan tidak membocorkan apa pun.
alter table rooms add column if not exists has_pin boolean not null default false;

-- ---------------------------------------------------------------------
-- Antrean lagu
--
-- sort_order bertipe double precision supaya reorder (drag & drop)
-- cukup menyisipkan nilai tengah antara dua tetangga, tanpa perlu
-- menulis ulang seluruh baris.
--
-- Siklus hidup sebuah item:
--   played_at IS NULL  dan  id <> room_state.current_item_id  -> "berikutnya"
--   id = room_state.current_item_id                           -> sedang diputar
--   played_at IS NOT NULL                                     -> riwayat
-- ---------------------------------------------------------------------
create table if not exists queue_items (
  id            uuid primary key default gen_random_uuid(),
  room_id       text not null references rooms(id) on delete cascade,
  video_id      text not null,
  title         text not null,
  artist        text not null default '',
  album         text,
  duration_ms   integer not null default 0,
  thumbnail_url text,
  added_by      text not null default 'anon',
  sort_order    double precision not null,
  played_at     timestamptz,
  unplayable    boolean not null default false,
  created_at    timestamptz not null default now()
);

create index if not exists queue_items_upnext_idx
  on queue_items (room_id, sort_order)
  where played_at is null;

create index if not exists queue_items_history_idx
  on queue_items (room_id, played_at desc);

-- ---------------------------------------------------------------------
-- Kepemilikan lagu, untuk aturan "boleh menghapus lagu sendiri".
--
-- Memakai clientId (UUID acak di localStorage, yang juga dipakai memilih
-- conductor), BUKAN added_by. Nickname bisa diaku siapa saja — cukup mengetik
-- nama orang lain saat masuk — sehingga kepemilikan berbasis nama tidak bisa
-- ditegakkan. clientId tidak bisa ditebak.
--
-- Lagu yang sudah ada sebelum kolom ini bernilai null, jadi hanya pengatur yang
-- bisa menghapusnya. Itu konsekuensi yang wajar dan aman.
-- ---------------------------------------------------------------------
alter table queue_items
  add column if not exists added_by_client_id text;

create index if not exists queue_items_owner_idx
  on queue_items (room_id, added_by_client_id)
  where played_at is null;

-- ---------------------------------------------------------------------
-- State pemutaran per room (satu baris per room)
--
-- version dinaikkan pada SETIAP perubahan. Dipakai untuk optimistic
-- concurrency: klien "conductor" mengirim version yang ia ketahui saat
-- lagu habis; kalau sudah usang berarti ada yang mendahului dan
-- permintaan ditolak. Inilah yang mencegah 30 PC melakukan skip 30x.
-- ---------------------------------------------------------------------
create table if not exists room_state (
  room_id         text primary key references rooms(id) on delete cascade,
  current_item_id uuid references queue_items(id) on delete set null,
  is_playing      boolean not null default false,
  position_ms     integer not null default 0,
  updated_at      timestamptz not null default now(),
  version         integer not null default 0
);

-- Mode ulangi, ditambahkan belakangan.
--
-- SE-ROOM, bukan per PC: mode ini menentukan KE MANA antrean maju saat lagu
-- habis, dan yang memajukannya cuma satu klien (conductor). Kalau disimpan
-- lokal, tiap PC akan punya pendapat berbeda tentang lagu berikutnya.
--
-- Pakai `add column if not exists` supaya migration ini tetap bisa dijalankan
-- ulang di database yang sudah berisi.
alter table room_state
  add column if not exists repeat_mode text not null default 'off';

-- Batasannya disengaja. Tanpa ini, nilai salah ketik tidak menimbulkan error
-- di mana pun: advanceRoom hanya akan jatuh ke cabang "lainnya" dan mode
-- ulanginya diam-diam tidak bekerja.
do $$
begin
  alter table room_state
    add constraint room_state_repeat_mode_check
    check (repeat_mode in ('off', 'all', 'one'));
exception
  when duplicate_object then null;
end
$$;

-- ---------------------------------------------------------------------
-- Playlist tersimpan
-- ---------------------------------------------------------------------
create table if not exists playlists (
  id         uuid primary key default gen_random_uuid(),
  room_id    text not null references rooms(id) on delete cascade,
  name       text not null,
  created_by text not null default 'anon',
  created_at timestamptz not null default now()
);

create table if not exists playlist_items (
  id            uuid primary key default gen_random_uuid(),
  playlist_id   uuid not null references playlists(id) on delete cascade,
  video_id      text not null,
  title         text not null,
  artist        text not null default '',
  album         text,
  duration_ms   integer not null default 0,
  thumbnail_url text,
  sort_order    double precision not null,
  created_at    timestamptz not null default now()
);

create index if not exists playlist_items_order_idx
  on playlist_items (playlist_id, sort_order);

-- ---------------------------------------------------------------------
-- Riwayat aksi
--
-- Mencatat siapa melakukan apa, supaya perubahan pada pemutaran bersama tidak
-- terasa datang entah dari mana.
--
-- Tentang dua kolom pelaku, dan bedanya penting:
--   actor     -> nama yang DIDEKLARASIKAN KLIEN. Sama seperti queue_items.added_by,
--                nilainya tidak diverifikasi: siapa pun bisa mengetik nama lain.
--   is_admin  -> DIVERIFIKASI SERVER dari cookie ber-HMAC, jadi bisa dipercaya.
--
-- Jadi lencana "pengatur" di UI boleh dipercaya, sedangkan namanya tidak.
-- Ini cukup untuk jukebox kantor, tapi bukan jejak audit yang tahan sengketa.
--
-- PIN tidak pernah dicatat di sini, dalam bentuk apa pun.
--
-- Pertumbuhan: sekitar 200 baris/hari untuk 30 PC, di bawah 10 MB/tahun.
-- Pembacaan dibatasi 50 baris terbaru oleh klien.
-- ---------------------------------------------------------------------
create table if not exists activity_log (
  id         bigint generated always as identity primary key,
  room_id    text not null references rooms(id) on delete cascade,
  actor      text not null default 'anon',
  is_admin   boolean not null default false,
  action     text not null,
  detail     text,
  created_at timestamptz not null default now()
);

create index if not exists activity_log_room_idx
  on activity_log (room_id, created_at desc);

-- ---------------------------------------------------------------------
-- Chat room
--
-- Obrolan ringan selagi mendengarkan bersama.
--
-- `kind` membatasi bentuk isinya ke daftar tertutup; `body` bermakna berbeda
-- per jenis:
--   text    -> teks pesannya
--   emoji   -> satu emoji, ditampilkan besar
--   sticker -> nama berkas di public/stickers/
--   gif     -> URL gambar. HOST-nya diperiksa daftar-putih di server sebelum
--              disimpan — tanpa itu satu pesan bisa membuat seluruh PC di room
--              mengunduh dari alamat mana pun.
--
-- client_id dipakai untuk aturan "boleh menghapus pesan sendiri", alasan yang
-- sama dengan queue_items.added_by_client_id: nickname bisa diaku siapa saja.
--
-- Pertumbuhan dijaga di sisi aplikasi: setelah tiap pesan masuk, baris di luar
-- 200 terbaru per room dihapus.
-- ---------------------------------------------------------------------
create table if not exists messages (
  id         bigint generated always as identity primary key,
  room_id    text not null references rooms(id) on delete cascade,
  client_id  text,
  nickname   text not null default 'anon',
  kind       text not null default 'text',
  body       text not null,
  created_at timestamptz not null default now()
);

create index if not exists messages_room_idx
  on messages (room_id, created_at desc);

-- ---------------------------------------------------------------------
-- Pengaturan aplikasi
--
-- Menyimpan PIN pengatur, supaya bisa diganti dari dashboard Supabase tanpa
-- mengubah environment variable dan tanpa redeploy.
--
-- PENTING, DAN INI SYARAT BUKAN PREFERENSI:
--
-- Tabel ini TIDAK BOLEH bisa dibaca role `anon`. Browser membaca Supabase
-- secara langsung memakai anon key (lihat lib/supabase/client.ts dan hook-hook
-- di hooks/), jadi tabel apa pun yang anon punya hak atasnya praktis bersifat
-- publik — cukup satu panggilan curl dengan anon key untuk membacanya. Kalau
-- PIN ada di sana, siapa pun bisa menyalinnya lalu masuk sebagai pengatur, dan
-- seluruh pembatasan hilang tanpa jejak.
--
-- Karena itu: RLS aktif, TANPA policy untuk anon, dan grant HANYA untuk
-- service_role. Dua lapis, supaya satu kelalaian tidak langsung membocorkan.
--
-- Tabel ini juga SENGAJA tidak dimasukkan ke publication realtime: tidak ada
-- alasan menyiarkan isinya, dan tidak menambahkannya menutup satu jalan
-- kebocoran sejak awal.
--
-- PIN disimpan apa adanya (raw), sesuai permintaan. Konsekuensinya: siapa pun
-- yang bisa membuka dashboard Supabase atau memegang service role key bisa
-- membacanya.
-- ---------------------------------------------------------------------
create table if not exists app_settings (
  key        text primary key,
  value      text,
  updated_at timestamptz not null default now()
);

-- Barisnya disiapkan kosong supaya terlihat di dashboard dan tinggal diisi.
-- TIDAK diberi nilai bawaan: PIN bawaan yang bisa ditebak lebih buruk daripada
-- tidak ada PIN sama sekali.
--
-- Baris `admin_pin` tanpa akhiran adalah bentuk LAMA, dari masa satu PIN untuk
-- seluruh aplikasi. Sekarang setiap room punya barisnya sendiri dengan kunci
-- `admin_pin:<roomId>`; baris lama ini dipertahankan hanya sebagai tempat
-- memindahkan nilainya (lihat blok di bawah) dan sebagai arsip.
insert into app_settings (key, value)
values ('admin_pin', null)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- Memindahkan PIN global lama menjadi PIN room bawaan
--
-- INI BUKAN KERAPIAN, INI MENCEGAH KEGAGALAN DIAM.
--
-- Tanpa langkah ini, PIN yang sedang dipakai berhenti berlaku begitu kode baru
-- di-deploy: `getRoomPin('kantor')` mencari kunci `admin_pin:kantor` yang belum
-- ada, tidak menemukannya, dan menyimpulkan room itu "belum punya PIN". Dan
-- room tanpa PIN berarti PEMBATASAN MATI — semua orang mendadak jadi pengatur,
-- tanpa satu pun pesan kesalahan yang menunjukkannya.
--
-- `nullif(trim(value), '')` memastikan kolom yang berisi spasi saja tidak ikut
-- dipindahkan sebagai PIN, sejalan dengan resolvePin di lib/admin-pin.ts.
-- ---------------------------------------------------------------------
insert into app_settings (key, value)
select 'admin_pin:kantor', value
from app_settings
where key = 'admin_pin' and nullif(trim(value), '') is not null
on conflict (key) do nothing;

-- Menyelaraskan penanda gembok dengan keadaan sebenarnya. Dijalankan setiap
-- kali migration dijalankan, jadi penanda yang sempat melenceng ikut dibetulkan.
update rooms r
set has_pin = exists (
  select 1 from app_settings s
  where s.key = 'admin_pin:' || r.id
    and nullif(trim(s.value), '') is not null
)
where r.has_pin is distinct from exists (
  select 1 from app_settings s
  where s.key = 'admin_pin:' || r.id
    and nullif(trim(s.value), '') is not null
);

-- ---------------------------------------------------------------------
-- Hak akses tabel (GRANT)
--
-- WAJIB sejak perubahan Supabase 30 Oktober 2026: tabel di schema public
-- tidak lagi otomatis menerima hak akses Data API. Sebelum tanggal itu
-- Supabase memberikannya sendiri, sehingga blok ini tidak dibutuhkan.
--
-- GRANT dan RLS adalah DUA LAPISAN BERBEDA, dan keduanya harus ada:
--   GRANT  -> boleh/tidak role itu menyentuh tabelnya sama sekali
--   Policy -> baris mana yang boleh dilihat role itu
-- Tanpa GRANT, policy sebagus apa pun tetap menghasilkan error
-- "42501 permission denied for table".
--
-- anon sengaja hanya diberi SELECT. Anon key tertanam di bundle browser
-- dan bisa dibaca siapa pun, jadi memberinya hak tulis sama dengan membuka
-- seluruh database ke publik. Semua penulisan tetap lewat route handler
-- yang memakai service key.
--
-- authenticated tidak diberi hak apa pun: aplikasi ini tidak memakai
-- autentikasi Supabase (identitas hanya nickname di localStorage).
-- ---------------------------------------------------------------------
grant usage on schema public to anon, service_role;

grant select, insert, update, delete on
  rooms, room_state, queue_items, playlists, playlist_items, activity_log,
  messages
  to service_role;

grant select on
  rooms, room_state, queue_items, playlists, playlist_items, activity_log,
  messages
  to anon;

-- activity_log memakai identity column, jadi sequence-nya perlu diberi akses
-- terpisah agar service_role bisa menyisipkan baris.
grant usage, select on all sequences in schema public to service_role;

-- app_settings memuat PIN pengatur, jadi HANYA service_role.
-- Perhatikan tabel ini TIDAK ada di daftar `grant select ... to anon` di atas,
-- dan itu memang disengaja. scripts/check-migration.sh menegaskannya dengan
-- asersi khusus, karena pemeriksaan hak akses yang mengelompokkan per role
-- tidak akan menangkap tabel baru yang salah grant.
grant select, insert, update, delete on app_settings to service_role;

-- ---------------------------------------------------------------------
-- Row Level Security
--
-- Pembagian tugas yang menjaga kuota Vercel tetap kecil:
--   BACA  : browser -> Supabase langsung (anon key). Vercel tidak dilewati.
--   TULIS : browser -> route handler Vercel -> Supabase (service role).
--           Service role mem-bypass RLS, jadi tidak perlu policy tulis.
--
-- Tanpa login (sesuai pilihan nickname-only), sehingga anon boleh baca.
--
-- Catatan: mem-bypass RLS TIDAK berarti mem-bypass GRANT. Service role
-- tetap membutuhkan hak akses tabel di blok GRANT di atas.
-- ---------------------------------------------------------------------
alter table rooms          enable row level security;
alter table queue_items    enable row level security;
alter table room_state     enable row level security;
alter table playlists      enable row level security;
alter table playlist_items enable row level security;
alter table activity_log   enable row level security;
alter table messages       enable row level security;
alter table app_settings   enable row level security;

drop policy if exists "anon read rooms"          on rooms;
drop policy if exists "anon read queue_items"    on queue_items;
drop policy if exists "anon read room_state"     on room_state;
drop policy if exists "anon read playlists"      on playlists;
drop policy if exists "anon read playlist_items" on playlist_items;
drop policy if exists "anon read activity_log"   on activity_log;
drop policy if exists "anon read messages"       on messages;

create policy "anon read rooms"          on rooms          for select using (true);
create policy "anon read queue_items"    on queue_items    for select using (true);
create policy "anon read room_state"     on room_state     for select using (true);
create policy "anon read playlists"      on playlists      for select using (true);
create policy "anon read playlist_items" on playlist_items for select using (true);
create policy "anon read activity_log"   on activity_log   for select using (true);
create policy "anon read messages"       on messages       for select using (true);

-- ---------------------------------------------------------------------
-- Realtime: browser menerima perubahan lewat WebSocket langsung dari
-- Supabase, sehingga Vercel tidak pernah menahan koneksi terbuka.
-- ---------------------------------------------------------------------
-- Dibungkus agar migration aman dijalankan ulang: menambahkan tabel yang
-- sudah ada di publication akan melempar error dan menghentikan sisa skrip.
do $$
begin
  alter publication supabase_realtime add table room_state;
exception
  when duplicate_object then null;
end $$;

-- `rooms` juga disiarkan.
--
-- Tanpa ini, room yang DIHAPUS atau DIGANTI NAMANYA tetap tampil di pemindah
-- room dan di halaman /room pada PC lain sampai halamannya dimuat ulang —
-- datanya sudah benar di database, hanya tampilannya yang basi.
--
-- `replica identity full` sengaja TIDAK dipasang di sini, berbeda dari
-- queue_items dan playlists. Keduanya butuh itu karena payload DELETE-nya
-- dipakai menyaring per room. Di sini payloadnya tidak dibaca sama sekali:
-- perubahan apa pun hanya memicu pemuatan ulang daftar, dan primary key yang
-- memang selalu ikut sudah cukup.
do $$
begin
  alter publication supabase_realtime add table rooms;
exception
  when duplicate_object then null;
end $$;

-- Chat tanpa realtime bukan chat: pesan baru harus sampai tanpa refresh.
do $$
begin
  alter publication supabase_realtime add table messages;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table queue_items;
exception
  when duplicate_object then null;
end $$;

-- Playlist juga perlu disiarkan.
--
-- Sebelumnya hanya room_state dan queue_items yang masuk publication, sehingga
-- perubahan playlist dari PC lain tidak pernah sampai ke klien — dan itu, bukan
-- hanya kurangnya langganan di sisi klien, adalah separuh penyebab playlist
-- terasa "tidak realtime".
do $$
begin
  alter publication supabase_realtime add table playlists;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table playlist_items;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table activity_log;
exception
  when duplicate_object then null;
end $$;

-- REPLICA IDENTITY FULL diperlukan agar payload DELETE pada queue_items
-- menyertakan room_id, supaya filter realtime per-room tetap bekerja.
--
-- Perhatikan: sintaksnya TANPA kata "set" (ALTER TABLE ... REPLICA IDENTITY),
-- berbeda dari sebagian besar sub-perintah ALTER TABLE lain.
alter table queue_items replica identity full;

-- Alasan yang sama untuk playlist: tanpa ini, payload DELETE hanya memuat
-- primary key, sehingga klien tidak bisa mengetahui playlist mana yang
-- terpengaruh.
alter table playlists      replica identity full;
alter table playlist_items replica identity full;

-- ---------------------------------------------------------------------
-- Seed room default
-- ---------------------------------------------------------------------
insert into rooms (id, name)
values ('kantor', 'Musik Kantor')
on conflict (id) do nothing;

insert into room_state (room_id)
values ('kantor')
on conflict (room_id) do nothing;

-- ---------------------------------------------------------------------
-- Rekomendasi: lagu yang paling sering diputar di room
-- ---------------------------------------------------------------------
-- Dihitung DI DATABASE, bukan di browser.
--
-- Awalnya agregat ini dicoba lewat PostgREST langsung dari klien, dan
-- ditolak dengan PGRST123 — PostgREST tidak menerima fungsi agregat di
-- parameter `select`. Pilihan lainnya adalah menarik seluruh queue_items ke
-- browser lalu menghitung di sana, dan itu berarti setiap PC mengunduh
-- seluruh riwayat pemutaran kantor hanya untuk menampilkan dua belas kartu.
--
-- Metadata diambil dari pemutaran TERBARU per lagu, bukan baris sembarang,
-- supaya judul dan artisnya konsisten kalau sebuah lagu pernah masuk antrean
-- dengan metadata yang sedikit berbeda.
--
-- `security invoker` dipakai dengan sengaja: fungsi ini berjalan dengan hak
-- pemanggil, sehingga RLS tetap berlaku dan fungsi ini tidak menjadi jalan
-- pintas untuk membaca riwayat room lain.
create or replace function top_played_tracks(p_room_id text, p_limit int default 12)
returns table (
  video_id text,
  title text,
  artist text,
  album text,
  duration_ms int,
  thumbnail_url text,
  play_count bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    q.video_id,
    (array_agg(q.title         order by q.played_at desc))[1],
    (array_agg(q.artist        order by q.played_at desc))[1],
    (array_agg(q.album         order by q.played_at desc))[1],
    (array_agg(q.duration_ms   order by q.played_at desc))[1],
    (array_agg(q.thumbnail_url order by q.played_at desc))[1],
    count(*)
  from queue_items q
  where q.room_id = p_room_id
    and q.played_at is not null
  group by q.video_id
  order by count(*) desc, max(q.played_at) desc
  limit least(greatest(coalesce(p_limit, 12), 1), 50);
$$;

-- Dipanggil langsung dari browser (anon key), sejalan dengan jalur BACA di
-- atas: pembacaan tidak melewati Vercel.
grant execute on function top_played_tracks(text, int) to anon, service_role;
