#!/usr/bin/env bash
#
# Memvalidasi supabase/migrations/0001_init.sql terhadap Postgres SUNGGUHAN
# di dalam container sekali pakai.
#
# Kenapa ini perlu ada: `npm test` dan `npm run build` tidak menyentuh
# database sama sekali, jadi keduanya TIDAK BISA menangkap kesalahan SQL.
# Skrip ini pernah menemukan `alter table ... set replica identity full`
# (sintaks yang benar tidak memakai `set`) — kesalahan yang menghentikan
# seluruh migration di tengah jalan dan hanya terlihat saat dijalankan.
#
# Yang diperiksa:
#   1. migration jalan tanpa error di database kosong
#   2. migration jalan ULANG tanpa error (idempoten)
#   3. hak akses persis sesuai rancangan: anon hanya SELECT
#   4. anon benar-benar DITOLAK saat mencoba menulis
#   5. anon TIDAK BISA membaca app_settings (tabel berisi PIN pengatur)
#   6. top_played_tracks mengurutkan hasilnya dengan benar dan bisa dipanggil
#      anon
#   7. PIN global lama BENAR-BENAR berpindah ke PIN room bawaan, dan tidak ada
#      kolom di `rooms` yang bisa menampung PIN
#   8. setiap tabel yang dibaca realtime benar-benar ada di publication
#   9. kolom repeat_mode ada, bawaannya 'off', dan nilai liar ditolak
#
# Butuh Docker. Pemakaian: npm run db:check

set -euo pipefail

CONTAINER=ytmusic-pgcheck
MIGRATION="supabase/migrations/0001_init.sql"

cleanup() { docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; }
trap cleanup EXIT

if ! docker info >/dev/null 2>&1; then
  echo "Docker tidak berjalan. Jalankan Docker Desktop lalu coba lagi." >&2
  exit 1
fi

cleanup
echo "==> Menjalankan Postgres sekali pakai"
docker run -d --name "$CONTAINER" \
  -e POSTGRES_PASSWORD=x -e POSTGRES_DB=app \
  postgres:16-alpine >/dev/null

psql_run() { docker exec -i "$CONTAINER" psql -U postgres -d app "$@"; }

# pg_isready bisa melaporkan siap saat initdb masih berjalan, jadi tunggu
# sampai query sungguhan berhasil.
for _ in $(seq 1 60); do
  if docker exec "$CONTAINER" psql -U postgres -d app -tAc "select 1" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

echo "==> Menyiapkan role & publication yang di Supabase sudah ada"
psql_run -v ON_ERROR_STOP=1 -q >/dev/null 2>&1 <<'SQL'
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create publication supabase_realtime;
SQL

# Output psql HARUS ditangkap dulu, bukan langsung disalurkan ke grep.
# Menyalurkannya membuat status keluar yang dibaca adalah status grep, bukan
# status psql, sehingga error SQL tercetak di layar tapi skrip tetap lulus.
run_migration() {
  local label="$1" out
  if ! out=$(psql_run -v ON_ERROR_STOP=1 -q < "$MIGRATION" 2>&1); then
    echo "$out" | sed 's/^/    /' >&2
    echo "GAGAL: $label" >&2
    exit 1
  fi
  echo "$out" | grep -vi "notice:\|skipping" | sed 's/^/    /' || true
}

echo "==> [1/9] Migration di database kosong"
run_migration "migration gagal di database kosong"

echo "==> [2/9] Migration dijalankan ulang (uji idempoten)"
run_migration "migration tidak idempoten — gagal saat dijalankan kedua kali"

echo "==> [3/9] Memeriksa hak akses"
GRANTS=$(psql_run -tAc "
  select grantee || '=' || string_agg(distinct privilege_type, ',' order by privilege_type)
  from information_schema.role_table_grants
  where table_schema='public' and grantee in ('anon','service_role')
  group by grantee order by grantee;")
echo "$GRANTS" | sed 's/^/    /'

if ! echo "$GRANTS" | grep -qx "anon=SELECT"; then
  echo "GAGAL: anon harus punya SELECT saja. Hak tulis pada anon = lubang keamanan," >&2
  echo "       karena anon key tertanam di bundle browser." >&2
  exit 1
fi
if ! echo "$GRANTS" | grep -qx "service_role=DELETE,INSERT,SELECT,UPDATE"; then
  echo "GAGAL: service_role butuh SELECT, INSERT, UPDATE, DELETE." >&2
  exit 1
fi

echo "==> [4/9] Memastikan anon ditolak saat menulis"
DENIED=$(psql_run -tAc "
  set role anon;
  insert into queue_items (room_id, video_id, title, duration_ms, sort_order)
    values ('kantor','x','x',1,1);" 2>&1 || true)

if ! echo "$DENIED" | grep -qi "permission denied"; then
  echo "GAGAL: anon berhasil menulis ke queue_items. Seharusnya ditolak." >&2
  exit 1
fi
echo "    anon ditolak sesuai harapan"

echo "==> [5/9] Memastikan anon TIDAK BISA membaca PIN pengatur"

# Asersi ini berdiri sendiri, TIDAK bisa digantikan oleh pemeriksaan [3/5].
#
# Pemeriksaan itu mengelompokkan hak akses per role lalu membandingkan himpunan
# privilege-nya, sehingga tabel BARU yang salah grant tetap lolos: anon tetap
# terlihat "=SELECT" karena ia memang punya SELECT di tabel-tabel lain.
#
# Dan kalau yang lolos itu adalah app_settings, akibatnya PIN pengatur bisa
# dibaca siapa pun dengan anon key — langsung dari browser, karena klien
# memang membaca Supabase secara langsung.
SETTINGS_GRANTS=$(psql_run -tAc "
  select coalesce(string_agg(privilege_type, ','), '')
  from information_schema.role_table_grants
  where table_schema='public' and grantee='anon' and table_name='app_settings';")

if [ -n "$(echo "$SETTINGS_GRANTS" | tr -d '[:space:]')" ]; then
  echo "GAGAL: anon punya hak [$SETTINGS_GRANTS] pada app_settings." >&2
  echo "       Tabel itu memuat PIN pengatur, dan klien membaca Supabase" >&2
  echo "       langsung dengan anon key — jadi hak sekecil apa pun di sini" >&2
  echo "       membuat PIN terbaca publik." >&2
  exit 1
fi
echo "    anon tidak punya hak apa pun pada app_settings"

DENIED_READ=$(psql_run -tAc "
  set role anon;
  select value from app_settings where key='admin_pin';" 2>&1 || true)

if ! echo "$DENIED_READ" | grep -qi "permission denied"; then
  echo "GAGAL: anon berhasil membaca app_settings. Seharusnya ditolak." >&2
  echo "       Jawaban: $DENIED_READ" >&2
  exit 1
fi
echo "    anon ditolak saat membaca PIN"

# service_role harus tetap bisa, kalau tidak aplikasinya sendiri tidak jalan.
if ! psql_run -tAc "
  set role service_role;
  select 1 from app_settings where key='admin_pin';" >/dev/null 2>&1; then
  echo "GAGAL: service_role tidak bisa membaca app_settings." >&2
  exit 1
fi
echo "    service_role tetap bisa membacanya"

echo "==> [6/9] Memeriksa fungsi top_played_tracks"

# Agregat ini dihitung di database, jadi `npm test` tidak bisa menyentuhnya
# sama sekali. Yang diuji di sini bukan apakah fungsinya ADA, melainkan apakah
# URUTANNYA benar — kalau terbalik, beranda akan memajang lagu yang paling
# JARANG diputar dengan judul "Sering diputar di kantor", dan tidak ada yang
# akan menyadarinya.
psql_run -v ON_ERROR_STOP=1 -q >/dev/null <<'SQL'
insert into rooms (id, name) values ('uji-rpc', 'Uji') on conflict do nothing;

-- "sering" diputar tiga kali, "jarang" sekali.
insert into queue_items
  (room_id, video_id, title, artist, duration_ms, sort_order, played_at)
values
  ('uji-rpc','sering','Lagu Sering','A',1000,1,now() - interval '3 hour'),
  ('uji-rpc','sering','Lagu Sering','A',1000,2,now() - interval '2 hour'),
  ('uji-rpc','sering','JUDUL TERBARU','A',1000,3,now() - interval '1 hour'),
  ('uji-rpc','jarang','Lagu Jarang','B',1000,4,now()),
  -- Belum diputar: tidak boleh ikut terhitung.
  ('uji-rpc','belum','Belum Pernah','C',1000,5,null);

-- Room lain, untuk memastikan hasilnya tidak bocor antar room.
insert into rooms (id, name) values ('uji-lain', 'Lain') on conflict do nothing;
insert into queue_items
  (room_id, video_id, title, artist, duration_ms, sort_order, played_at)
values ('uji-lain','asing','Lagu Room Lain','D',1000,1,now());
SQL

# `set role` membuat psql mencetak baris "SET" lebih dulu, jadi hasil query
# ada di baris TERAKHIR.
#
# row_number() over () dipakai untuk membaca urutan baris APA ADANYA dari
# fungsinya. Versi pertama asersi ini memakai `string_agg(... order by
# play_count desc)`, dan itu mengurutkan ulang hasilnya sendiri — sehingga
# asersinya tetap hijau walau urutan di dalam fungsinya dibalik. Terbukti
# dengan mengubah `order by count(*) desc` menjadi `asc`: lolos.
TOP=$(psql_run -tAc "
  set role anon;
  select string_agg(video_id || ':' || play_count, ',' order by rn)
  from (
    select row_number() over () as rn, video_id, play_count
    from top_played_tracks('uji-rpc', 12)
  ) t;" 2>&1 | tail -n 1)

if [ "$(echo "$TOP" | tr -d '[:space:]')" != "sering:3,jarang:1" ]; then
  echo "GAGAL: urutan top_played_tracks tidak sesuai." >&2
  echo "       Diharapkan 'sering:3,jarang:1', didapat: $TOP" >&2
  exit 1
fi
echo "    anon bisa memanggilnya, urutannya menurun menurut jumlah pemutaran"

# Metadata harus berasal dari pemutaran TERBARU, bukan baris sembarang.
NEWEST=$(psql_run -tAc "
  set role anon;
  select title from top_played_tracks('uji-rpc', 12) where video_id='sering';"   | tail -n 1)

if [ "$(echo "$NEWEST" | tr -d '[:space:]')" != "JUDULTERBARU" ]; then
  echo "GAGAL: metadata tidak diambil dari pemutaran terbaru." >&2
  echo "       Diharapkan 'JUDUL TERBARU', didapat: $NEWEST" >&2
  exit 1
fi
echo "    metadata diambil dari pemutaran terbaru"

# security invoker + RLS: fungsi ini tidak boleh jadi jalan membaca room lain.
LEAK=$(psql_run -tAc "
  set role anon;
  select count(*) from top_played_tracks('uji-rpc', 12) where video_id='asing';"   | tail -n 1)

if [ "$(echo "$LEAK" | tr -d '[:space:]')" != "0" ]; then
  echo "GAGAL: hasil top_played_tracks bocor dari room lain." >&2
  exit 1
fi
echo "    hasilnya tidak bocor antar room"

echo "==> [7/9] Memeriksa perpindahan PIN dan keamanan kolom rooms"

# -------------------------------------------------------------------
# 7a. PIN global lama harus berpindah ke `admin_pin:kantor`
#
# Ini kegagalan yang paling mahal dan paling tidak kelihatan di seluruh
# perubahan ini. Kalau perpindahannya tidak jalan, getRoomPin('kantor') tidak
# menemukan PIN, menyimpulkan room itu "belum punya PIN", dan PEMBATASAN MATI —
# semua orang jadi pengatur tanpa satu pun pesan kesalahan.
#
# Diuji dengan menanam PIN pada baris LAMA, menjalankan ulang migration, lalu
# memastikan nilainya muncul di kunci BARU.
# -------------------------------------------------------------------
psql_run -v ON_ERROR_STOP=1 -q >/dev/null <<'SQL'
update app_settings set value = 'PIN-LAMA-4321' where key = 'admin_pin';
delete from app_settings where key = 'admin_pin:kantor';
update rooms set has_pin = false where id = 'kantor';
SQL

# Memakai run_migration, bukan psql langsung: fungsi itu MENANGKAP status keluar
# psql. Menyalurkan keluarannya ke /dev/null akan membuat migration yang gagal
# di tengah jalan tidak terlihat sama sekali, dan asersi di bawahnya lalu
# menguji keadaan yang tidak pernah terbentuk.
run_migration "migration gagal saat menguji perpindahan PIN"

PINDAH=$(psql_run -tAc "
  select coalesce(value, '(kosong)') from app_settings where key = 'admin_pin:kantor';")

if [ "$(echo "$PINDAH" | tr -d '[:space:]')" != "PIN-LAMA-4321" ]; then
  echo "GAGAL: PIN lama tidak berpindah ke admin_pin:kantor." >&2
  echo "       Didapat: $PINDAH" >&2
  echo "       Akibatnya pembatasan di room kantor MATI diam-diam setelah" >&2
  echo "       deploy, dan semua orang jadi pengatur." >&2
  exit 1
fi
echo "    PIN global lama berpindah ke admin_pin:kantor"

# Penanda gembok harus ikut menyala, kalau tidak daftar room berbohong.
GEMBOK=$(psql_run -tAc "select has_pin from rooms where id = 'kantor';")
if [ "$(echo "$GEMBOK" | tr -d '[:space:]')" != "t" ]; then
  echo "GAGAL: has_pin room kantor tidak menyala setelah PIN berpindah." >&2
  exit 1
fi
echo "    penanda has_pin ikut diselaraskan"

# Perpindahan tidak boleh MENIMPA PIN room yang sudah diatur sendiri.
psql_run -v ON_ERROR_STOP=1 -q >/dev/null <<'SQL'
update app_settings set value = 'PIN-SENDIRI-9999' where key = 'admin_pin:kantor';
SQL
run_migration "migration gagal saat menguji penimpaan PIN"

TIMPA=$(psql_run -tAc "select value from app_settings where key = 'admin_pin:kantor';")
if [ "$(echo "$TIMPA" | tr -d '[:space:]')" != "PIN-SENDIRI-9999" ]; then
  echo "GAGAL: menjalankan ulang migration menimpa PIN room yang sudah diatur." >&2
  echo "       Didapat: $TIMPA" >&2
  exit 1
fi
echo "    menjalankan ulang tidak menimpa PIN yang sudah diatur"

# -------------------------------------------------------------------
# 7b. Tidak boleh ada kolom penampung PIN di `rooms`
#
# `rooms` bisa dibaca anon, jadi kolom apa pun di sana praktis publik. Asersi
# ini menjaga agar PIN tidak pernah "dipindahkan ke tempat yang lebih praktis"
# oleh perubahan di kemudian hari. has_pin boleh ada, tapi HARUS boolean —
# boolean tidak bisa menampung PIN.
# -------------------------------------------------------------------
KOLOM_PIN=$(psql_run -tAc "
  select coalesce(string_agg(column_name || ':' || data_type, ','), '')
  from information_schema.columns
  where table_schema = 'public' and table_name = 'rooms'
    and column_name like '%pin%'
    and data_type <> 'boolean';")

if [ -n "$(echo "$KOLOM_PIN" | tr -d '[:space:]')" ]; then
  echo "GAGAL: rooms punya kolom [$KOLOM_PIN] yang bisa menampung PIN." >&2
  echo "       Tabel itu bisa dibaca anon, jadi isinya praktis publik." >&2
  echo "       PIN harus tetap di app_settings (service_role-only)." >&2
  exit 1
fi
echo "    rooms tidak punya kolom penampung PIN"

echo "==> [8/9] Memeriksa pendaftaran tabel ke publication realtime"

# -------------------------------------------------------------------
# Tabel yang dibaca klien lewat langganan realtime HARUS ada di publication.
#
# Ini kelas kesalahan yang tidak menimbulkan error di mana pun: langganannya
# terpasang, statusnya SUBSCRIBED, dan tidak ada apa pun yang pernah datang.
# Tampilan sekadar terlihat "basi", dan penyebabnya tidak kelihatan dari sisi
# klien sama sekali.
#
# `rooms` sempat terlewat persis seperti itu: room yang dihapus tetap tampil
# di PC lain sampai halamannya dimuat ulang.
# -------------------------------------------------------------------
WAJIB_REALTIME="rooms room_state queue_items playlists playlist_items activity_log messages"

for tabel in $WAJIB_REALTIME; do
  ADA=$(psql_run -tAc "
    select count(*) from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = '$tabel';")

  if [ "$(echo "$ADA" | tr -d '[:space:]')" != "1" ]; then
    echo "GAGAL: tabel '$tabel' tidak terdaftar di publication supabase_realtime." >&2
    echo "       Langganan realtime untuk tabel ini akan SUBSCRIBED tanpa" >&2
    echo "       pernah menerima apa pun, dan tidak ada error yang muncul." >&2
    exit 1
  fi
done
echo "    semua tabel realtime terdaftar: $WAJIB_REALTIME"

echo "==> [9/9] Memeriksa kolom repeat_mode di room_state"

# -------------------------------------------------------------------
# Mode ulangi menentukan KE MANA antrean maju saat lagu habis. Nilai yang
# tidak sah tidak menimbulkan error di mana pun: advanceRoom hanya jatuh ke
# cabang "lainnya", mode ulanginya diam-diam mati, dan tidak ada satu pun
# pesan yang menunjukkan penyebabnya. Karena itu batasannya diuji, bukan
# cuma keberadaan kolomnya.
# -------------------------------------------------------------------
BAWAAN=$(psql_run -tAc "
  select column_default || '|' || is_nullable
  from information_schema.columns
  where table_schema = 'public' and table_name = 'room_state'
    and column_name = 'repeat_mode';")

case "$(echo "$BAWAAN" | tr -d '[:space:]')" in
  "'off'::text|NO") echo "    kolom ada, bawaannya 'off', not null" ;;
  "")
    echo "GAGAL: room_state tidak punya kolom repeat_mode." >&2
    exit 1 ;;
  *)
    echo "GAGAL: repeat_mode punya definisi tak terduga [$BAWAAN]." >&2
    exit 1 ;;
esac

psql_run -v ON_ERROR_STOP=1 -q >/dev/null <<'SQL'
insert into rooms (id, name) values ('ujirepeat', 'Uji repeat')
  on conflict (id) do nothing;
insert into room_state (room_id) values ('ujirepeat')
  on conflict (room_id) do nothing;
SQL

for nilai in off all one; do
  if ! psql_run -v ON_ERROR_STOP=1 -q -c       "update room_state set repeat_mode = '$nilai' where room_id = 'ujirepeat';" >/dev/null 2>&1; then
    echo "GAGAL: nilai sah '$nilai' justru ditolak database." >&2
    exit 1
  fi
done
echo "    ketiga nilai sah diterima: off all one"

# Harus DITOLAK. Kalau lolos, batasannya tidak terpasang dan pemeriksaan di
# atas tidak membuktikan apa pun.
if psql_run -q -c     "update room_state set repeat_mode = 'ngawur' where room_id = 'ujirepeat';" >/dev/null 2>&1; then
  echo "GAGAL: nilai liar 'ngawur' DITERIMA — check constraint tidak terpasang." >&2
  exit 1
fi
echo "    nilai liar ditolak check constraint"

psql_run -v ON_ERROR_STOP=1 -q -c "delete from rooms where id = 'ujirepeat';" >/dev/null

echo
echo "SEMUA PEMERIKSAAN MIGRATION LULUS"
