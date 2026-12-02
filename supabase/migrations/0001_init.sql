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
  rooms, room_state, queue_items, playlists, playlist_items
  to service_role;

grant select on
  rooms, room_state, queue_items, playlists, playlist_items
  to anon;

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

drop policy if exists "anon read rooms"          on rooms;
drop policy if exists "anon read queue_items"    on queue_items;
drop policy if exists "anon read room_state"     on room_state;
drop policy if exists "anon read playlists"      on playlists;
drop policy if exists "anon read playlist_items" on playlist_items;

create policy "anon read rooms"          on rooms          for select using (true);
create policy "anon read queue_items"    on queue_items    for select using (true);
create policy "anon read room_state"     on room_state     for select using (true);
create policy "anon read playlists"      on playlists      for select using (true);
create policy "anon read playlist_items" on playlist_items for select using (true);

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

do $$
begin
  alter publication supabase_realtime add table queue_items;
exception
  when duplicate_object then null;
end $$;

-- REPLICA IDENTITY FULL diperlukan agar payload DELETE pada queue_items
-- menyertakan room_id, supaya filter realtime per-room tetap bekerja.
--
-- Perhatikan: sintaksnya TANPA kata "set" (ALTER TABLE ... REPLICA IDENTITY),
-- berbeda dari sebagian besar sub-perintah ALTER TABLE lain.
alter table queue_items replica identity full;

-- ---------------------------------------------------------------------
-- Seed room default
-- ---------------------------------------------------------------------
insert into rooms (id, name)
values ('kantor', 'Musik Kantor')
on conflict (id) do nothing;

insert into room_state (room_id)
values ('kantor')
on conflict (room_id) do nothing;
