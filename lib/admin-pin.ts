import { getSupabaseAdmin } from "./supabase/server";
import { isValidRoomId } from "./room-id";

/**
 * Sumber PIN pengatur, SATU PIN PER ROOM.
 *
 * Setiap room punya pengaturnya sendiri, jadi PIN disimpan per room dengan
 * kunci `admin_pin:<roomId>` di tabel `app_settings`.
 *
 * KENAPA DI SITU, DAN BUKAN SEBAGAI KOLOM DI `rooms`:
 *
 * `rooms` diberi hak `select` kepada role `anon` (lihat migration), dan browser
 * memang membaca Supabase secara langsung dengan anon key. Kolom PIN di `rooms`
 * karena itu akan terbaca publik hanya dengan satu panggilan curl. Sementara
 * `app_settings` sudah service_role-only, RLS aktif tanpa policy anon, dan
 * sudah dijaga asersi khusus di scripts/check-migration.sh — jadi menumpang di
 * sana tidak menambah permukaan serangan baru sama sekali.
 *
 * PIN disimpan apa adanya (raw). Yang di-HMAC adalah cookie sesinya, di
 * lib/admin-token.ts — itu hal berbeda dan harus tetap ada, karena tanda tangan
 * itulah yang membuat cookie pengatur tidak bisa dikarang sendiri.
 */

/** Kunci baris `app_settings` untuk PIN sebuah room. */
export function pinKey(roomId: string): string {
  return `admin_pin:${roomId}`;
}

/**
 * Room yang mewarisi `ADMIN_PIN` dari env.
 *
 * Cadangan env SENGAJA hanya berlaku untuk satu room ini. Kalau env dipakai
 * sebagai cadangan untuk SEMUA room, satu variabel akan membuka setiap room
 * yang belum punya PIN sendiri — persis kebalikan dari "1 room 1 pengatur".
 */
export function defaultRoomId(): string {
  const configured = process.env.NEXT_PUBLIC_DEFAULT_ROOM?.trim();
  return configured && isValidRoomId(configured) ? configured : "kantor";
}

/**
 * Nilai env yang boleh dipakai sebagai cadangan untuk sebuah room.
 *
 * Dipisah jadi fungsi murni karena inilah keputusan yang menentukan apakah satu
 * variabel env bisa membuka SEMUA room sekaligus. Kalau dibiarkan menyatu di
 * dalam getRoomPin, aturannya hanya bisa dibuktikan lewat database sungguhan,
 * dan kesalahannya tidak akan terlihat sampai ada yang mencoba PIN room lain.
 */
export function envPinFor(
  roomId: string,
  defaultRoom: string,
  envValue: string | null | undefined,
): string | undefined {
  return roomId === defaultRoom ? (envValue ?? undefined) : undefined;
}

/**
 * Lama cache di memori.
 *
 * `isAdminRequest()` dipanggil pada setiap pemuatan halaman room — dengan 30 PC
 * itu banyak — ditambah setiap aksi istimewa. Tanpa cache, masing-masing butuh
 * satu pembacaan database.
 *
 * Konsekuensi yang harus diketahui: PIN yang diganti dari dashboard Supabase
 * berlaku dalam waktu sampai 30 detik, bukan seketika. Yang diganti lewat menu
 * "Ubah PIN" berlaku langsung, karena setRoomPin membuang cache room itu.
 */
export const PIN_CACHE_TTL_MS = 30_000;

/**
 * Menentukan PIN yang berlaku dari dua sumber.
 *
 * Urutannya: nilai database menang, env jadi cadangan.
 *
 * Nilai yang hanya berisi spasi dianggap BELUM DISET, bukan PIN berisi spasi —
 * kalau tidak, kolom yang tidak sengaja diisi spasi akan menghasilkan PIN yang
 * praktis tidak mungkin dimasukkan siapa pun.
 *
 * Mengembalikan null bila dua-duanya kosong; pemanggil memperlakukan itu
 * sebagai "pembatasan mati" untuk room tersebut.
 *
 * Fungsi murni, supaya urutan sumber ini bisa diuji langsung.
 */
export function resolvePin(
  dbValue: string | null | undefined,
  envValue: string | null | undefined,
): string | null {
  const fromDb = typeof dbValue === "string" ? dbValue.trim() : "";
  if (fromDb) return fromDb;

  const fromEnv = typeof envValue === "string" ? envValue.trim() : "";
  if (fromEnv) return fromEnv;

  return null;
}

type Entry = { pin: string | null; expiresAt: number };

const cache = new Map<string, Entry>();

/**
 * Membuang cache untuk satu room, atau seluruhnya bila roomId tidak diberikan.
 *
 * Dipakai setelah PIN diubah lewat kode, dan oleh pengujian.
 */
export function invalidatePinCache(roomId?: string): void {
  if (roomId === undefined) cache.clear();
  else cache.delete(roomId);
}

/**
 * PIN yang berlaku untuk sebuah room, atau null bila room itu belum punya PIN.
 *
 * Kegagalan membaca database TIDAK dianggap "tidak ada PIN". Kalau dianggap
 * begitu, satu gangguan koneksi ke Supabase akan membuka seluruh kontrol untuk
 * semua orang. Saat gagal, nilai cache lama dipakai bila masih ada.
 */
export async function getRoomPin(roomId: string): Promise<string | null> {
  // Id yang tidak sah tidak pernah punya PIN. Dijaga di sini juga, bukan hanya
  // di lapisan atas, supaya tidak ada jalan memanggil ini dengan id mentah
  // dari URL.
  if (!isValidRoomId(roomId)) return null;

  const now = Date.now();
  const cached = cache.get(roomId);
  if (cached && cached.expiresAt > now) return cached.pin;

  // Hanya room bawaan yang mewarisi env; room lain murni dari database.
  const envValue = envPinFor(roomId, defaultRoomId(), process.env.ADMIN_PIN);

  let dbValue: string | null = null;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("app_settings")
      .select("value")
      .eq("key", pinKey(roomId))
      .maybeSingle();

    if (error) throw error;
    dbValue = (data?.value as string | null) ?? null;
  } catch (error) {
    // Tabelnya mungkin belum ada karena migration belum dijalankan, atau
    // koneksinya sedang bermasalah. Beri pesan yang menunjuk penyebabnya.
    console.warn(
      "[admin-pin] Gagal membaca app_settings — jalankan ulang " +
        "supabase/migrations/0001_init.sql bila tabelnya belum ada. " +
        "Sementara memakai nilai terakhir atau ADMIN_PIN dari env.",
      error,
    );

    // Jangan sampai kegagalan baca membuka kontrol untuk semua orang.
    if (cached) return cached.pin;
  }

  const pin = resolvePin(dbValue, envValue);
  cache.set(roomId, { pin, expiresAt: now + PIN_CACHE_TTL_MS });
  return pin;
}

/**
 * Menghapus baris PIN sebuah room sepenuhnya.
 *
 * Beda dari `setRoomPin(roomId, null)`, dan bedanya nyata: yang itu hanya
 * mengosongkan kolom `value` sehingga BARISNYA TETAP TERTINGGAL. Secara
 * wewenang keduanya sama-sama berarti "room tanpa PIN", tapi baris yang
 * tertinggal menumpuk satu per room yang pernah dihapus, dan tidak akan pernah
 * dibersihkan siapa pun.
 *
 * Dipakai saat room dihapus. `app_settings` tidak punya foreign key ke `rooms`,
 * jadi barisnya tidak ikut terhapus sendiri lewat cascade.
 */
export async function clearRoomPin(roomId: string): Promise<void> {
  if (!isValidRoomId(roomId)) return;

  const { error } = await getSupabaseAdmin()
    .from("app_settings")
    .delete()
    .eq("key", pinKey(roomId));
  if (error) throw error;

  invalidatePinCache(roomId);
}

/**
 * Menyimpan PIN sebuah room.
 *
 * Mengirim `null` mencabut PIN, yang berarti room itu kembali terbuka untuk
 * semua orang.
 *
 * `rooms.has_pin` ikut diperbarui. Kolom itu hanya PENANDA, bukan PIN-nya —
 * dipakai daftar room untuk menampilkan ikon gembok, dan karena itu aman
 * dibaca anon. Kegagalan memperbaruinya tidak dianggap fatal: yang menentukan
 * wewenang tetap `app_settings`, dan ikon gembok yang keliru jauh lebih ringan
 * akibatnya daripada menggagalkan penggantian PIN.
 */
export async function setRoomPin(
  roomId: string,
  pin: string | null,
): Promise<void> {
  if (!isValidRoomId(roomId)) {
    throw new Error(`Id room tidak sah: ${roomId}`);
  }

  const value = pin === null ? null : pin.trim() || null;
  const admin = getSupabaseAdmin();

  const { error } = await admin.from("app_settings").upsert(
    { key: pinKey(roomId), value, updated_at: new Date().toISOString() },
    { onConflict: "key" },
  );
  if (error) throw error;

  // Cache dibuang SETELAH penulisan berhasil, supaya PIN baru langsung berlaku.
  invalidatePinCache(roomId);

  const { error: flagError } = await admin
    .from("rooms")
    .update({ has_pin: value !== null })
    .eq("id", roomId);

  if (flagError) {
    console.warn(
      "[admin-pin] PIN tersimpan, tapi penanda has_pin gagal diperbarui — " +
        "ikon gembok di daftar room bisa keliru. Jalankan ulang " +
        "supabase/migrations/0001_init.sql bila kolomnya belum ada.",
      flagError.message,
    );
  }
}
