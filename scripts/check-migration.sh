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

echo "==> [1/5] Migration di database kosong"
run_migration "migration gagal di database kosong"

echo "==> [2/5] Migration dijalankan ulang (uji idempoten)"
run_migration "migration tidak idempoten — gagal saat dijalankan kedua kali"

echo "==> [3/5] Memeriksa hak akses"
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

echo "==> [4/5] Memastikan anon ditolak saat menulis"
DENIED=$(psql_run -tAc "
  set role anon;
  insert into queue_items (room_id, video_id, title, duration_ms, sort_order)
    values ('kantor','x','x',1,1);" 2>&1 || true)

if ! echo "$DENIED" | grep -qi "permission denied"; then
  echo "GAGAL: anon berhasil menulis ke queue_items. Seharusnya ditolak." >&2
  exit 1
fi
echo "    anon ditolak sesuai harapan"

echo "==> [5/5] Memastikan anon TIDAK BISA membaca PIN pengatur"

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

echo
echo "SEMUA PEMERIKSAAN MIGRATION LULUS"
