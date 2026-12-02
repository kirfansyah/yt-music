import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { checkToken, createToken, safeEqual } from "./admin-token";
import { getAdminPin } from "./admin-pin";

/**
 * Wewenang "pengatur" (admin).
 *
 * Kenapa berbasis PIN, bukan nama:
 *
 * `nickname` sepenuhnya dideklarasikan klien — dikirim di body request lalu
 * hanya dibersihkan panjangnya. Memeriksa `nickname === "rafif"` tidak memberi
 * perlindungan apa pun: siapa pun bisa mengetik nama itu saat masuk, atau
 * memanggil API langsung dengan nama tersebut. Yang menentukan wewenang di sini
 * adalah PIN, dan buktinya disimpan sebagai cookie HttpOnly yang diperiksa di
 * server pada setiap endpoint istimewa.
 *
 * PIN-nya sendiri tersimpan di tabel `app_settings` (lihat lib/admin-pin.ts),
 * jadi bisa diganti dari dashboard Supabase tanpa redeploy.
 *
 * Token sesinya terverifikasi sendiri (HMAC + waktu kedaluwarsa), jadi tidak
 * perlu tabel sesi: tidak ada tambahan beban database dan tidak ada yang perlu
 * dibersihkan berkala.
 */

export const ADMIN_COOKIE = "mk_admin";

/**
 * Apakah pembatasan sedang aktif.
 *
 * Bila PIN belum diset — baik di `app_settings` maupun di env — pembatasan MATI
 * dan semua orang dianggap pengatur. Ini pilihan yang sengaja diambil: kalau
 * gagal ke arah terkunci, deploy baru akan menghasilkan aplikasi yang tidak
 * bisa memutar apa pun sama sekali. Gagal ke arah terbuka jauh lebih mudah
 * disadari dan diperbaiki.
 */
export async function adminEnabled(): Promise<boolean> {
  return (await getAdminPin()) !== null;
}

export async function verifyPin(pin: unknown): Promise<boolean> {
  const secret = await getAdminPin();
  if (!secret) return false;
  if (typeof pin !== "string" || pin.length === 0) return false;
  return safeEqual(pin, secret);
}

/**
 * Membuat nilai cookie sesi pengatur.
 *
 * Ditandatangani dengan PIN sebagai kunci — ini disengaja. Begitu PIN diganti,
 * semua sesi pengatur yang lama otomatis tidak sah lagi, tanpa perlu tabel
 * sesi. Jadi kalau PIN bocor, menggantinya sekaligus mengeluarkan semua orang.
 */
export async function issueToken(): Promise<{
  value: string;
  maxAgeSeconds: number;
} | null> {
  const secret = await getAdminPin();
  if (!secret) return null;
  return createToken(secret);
}

export async function verifyToken(value: unknown): Promise<boolean> {
  const secret = await getAdminPin();
  if (!secret) return false;
  return checkToken(secret, value);
}

/** Apakah permintaan ini datang dari pengatur. */
export async function isAdminRequest(): Promise<boolean> {
  // Pembatasan mati = semua orang pengatur.
  if (!(await adminEnabled())) return true;

  const store = await cookies();
  return verifyToken(store.get(ADMIN_COOKIE)?.value);
}

/**
 * Penjagaan untuk route handler.
 *
 * Mengembalikan respons 403 bila bukan pengatur, atau `null` bila boleh lanjut —
 * sehingga handler cukup dua baris di awal:
 *
 *   const denied = await requireAdmin();
 *   if (denied) return denied;
 */
export async function requireAdmin(): Promise<NextResponse | null> {
  if (await isAdminRequest()) return null;

  return NextResponse.json(
    {
      error:
        "Aksi ini hanya untuk pengatur. Masuk sebagai pengatur lebih dulu.",
      forbidden: true,
    },
    { status: 403 },
  );
}

/** Atribut cookie sesi. */
export function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    // `Secure` hanya di produksi: kalau dipasang saat diakses lewat
    // http://localhost, browser menolak menyimpan cookie-nya sama sekali.
    secure: process.env.NODE_ENV === "production",
    maxAge: maxAgeSeconds,
  };
}
