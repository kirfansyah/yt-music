import { getSupabaseAdmin } from "./supabase/server";

/**
 * Sumber PIN pengatur.
 *
 * PIN disimpan di tabel `app_settings` (baris `admin_pin`) supaya bisa diganti
 * dari dashboard Supabase tanpa mengubah env dan tanpa redeploy.
 *
 * Tabel itu HANYA bisa diakses service_role. Alasannya ada di komentar
 * migration: browser membaca Supabase langsung dengan anon key, jadi tabel apa
 * pun yang anon punya hak atasnya praktis publik.
 *
 * PIN disimpan apa adanya (raw). Yang di-HMAC adalah cookie sesinya, di
 * lib/admin-token.ts — itu hal berbeda dan harus tetap ada, karena tanda tangan
 * itulah yang membuat cookie pengatur tidak bisa dikarang sendiri.
 */

export const ADMIN_PIN_KEY = "admin_pin";

/**
 * Lama cache di memori.
 *
 * `isAdminRequest()` dipanggil pada setiap pemuatan halaman room — dengan 30 PC
 * itu banyak — ditambah setiap aksi istimewa. Tanpa cache, masing-masing butuh
 * satu pembacaan database.
 *
 * Konsekuensi yang harus diketahui: PIN yang baru diganti berlaku dalam waktu
 * sampai 30 detik, bukan seketika.
 */
export const PIN_CACHE_TTL_MS = 30_000;

/**
 * Menentukan PIN yang berlaku dari dua sumber.
 *
 * Urutannya: nilai database menang, env jadi cadangan. Env dipertahankan supaya
 * deploy yang sudah mengisinya tidak mendadak kehilangan pembatasan.
 *
 * Nilai yang hanya berisi spasi dianggap BELUM DISET, bukan PIN berisi spasi —
 * kalau tidak, kolom yang tidak sengaja diisi spasi akan menghasilkan PIN yang
 * praktis tidak mungkin dimasukkan siapa pun.
 *
 * Mengembalikan null bila dua-duanya kosong; pemanggil memperlakukan itu
 * sebagai "pembatasan mati".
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

type Cache = { pin: string | null; expiresAt: number };

let cache: Cache | null = null;

/** Membuang cache. Dipakai setelah PIN diubah lewat kode, dan oleh pengujian. */
export function invalidatePinCache(): void {
  cache = null;
}

/**
 * PIN yang berlaku saat ini, atau null bila pembatasan sedang tidak aktif.
 *
 * Kegagalan membaca database TIDAK dianggap "tidak ada PIN". Kalau dianggap
 * begitu, satu gangguan koneksi ke Supabase akan membuka seluruh kontrol untuk
 * semua orang. Saat gagal, nilai cache lama dipakai bila masih ada; kalau tidak
 * ada pun, jatuh ke env.
 */
export async function getAdminPin(): Promise<string | null> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.pin;

  const envValue = process.env.ADMIN_PIN;

  let dbValue: string | null = null;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("app_settings")
      .select("value")
      .eq("key", ADMIN_PIN_KEY)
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
    if (cache) return cache.pin;
  }

  const pin = resolvePin(dbValue, envValue);
  cache = { pin, expiresAt: now + PIN_CACHE_TTL_MS };
  return pin;
}
