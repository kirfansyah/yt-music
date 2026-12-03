import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Pembuatan dan pemeriksaan token sesi pengatur.
 *
 * Dipisah dari lib/auth.ts yang mengimpor `next/headers` dan `next/server`,
 * supaya logika kriptonya bisa diuji dengan runner Node biasa tanpa menyeret
 * seluruh runtime Next.
 *
 * Token terverifikasi sendiri: `${expiresAt}.${hmac}`, dengan hmac =
 * HMAC-SHA256 berkunci PIN atas string `admin|${roomId}|${expiresAt}`. Karena
 * itu tidak perlu tabel sesi — tidak ada tambahan beban database dan tidak ada
 * yang perlu dibersihkan berkala.
 *
 * KENAPA roomId MASUK KE DALAM TANDA TANGAN, dan ini bukan kehati-hatian
 * berlebihan:
 *
 * Kuncinya adalah PIN room itu sendiri. Tanpa roomId di dalam pesan yang
 * ditandatangani, dua room yang kebetulan memakai PIN yang SAMA akan
 * menghasilkan tanda tangan yang identik — sehingga token pengatur room A lolos
 * verifikasi di room B. Dan orang memang akan memakai `1234` di mana-mana.
 *
 * Akibatnya persis kebalikan dari "1 room 1 pengatur", tanpa satu pun pesan
 * kesalahan yang menunjukkannya. Nama cookie yang terpisah per room TIDAK
 * cukup: nama cookie ditentukan klien, dan klien bisa mengirim nilai cookie
 * room A dengan nama cookie room B.
 */

/** 30 hari, supaya pengatur tidak perlu mengetik PIN setiap hari. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Perbandingan yang tidak membocorkan kecocokan lewat lama waktu eksekusi. */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  // timingSafeEqual melempar bila panjang berbeda, jadi panjang dibandingkan
  // lebih dulu. Panjang PIN bukan rahasia yang berarti.
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Jenis token: wewenang mengatur, atau sekadar izin masuk room.
 *
 * Dibedakan DI DALAM pesan yang ditandatangani, bukan hanya di nama cookie.
 * Nama cookie ditentukan klien, jadi ia bisa mengirim nilai token masuk dengan
 * nama cookie pengatur. Tanpa pembeda di pesannya, dan bila kedua PIN room itu
 * kebetulan sama — dan orang MEMANG akan memakai PIN yang sama untuk keduanya
 * — token masuk akan lolos sebagai token pengatur.
 */
export type TokenKind = "admin" | "entry";

function sign(
  secret: string,
  kind: TokenKind,
  roomId: string,
  expiresAt: number,
): string {
  return createHmac("sha256", secret)
    .update(`${kind}|${roomId}|${expiresAt}`)
    .digest("hex");
}

/** Membuat nilai cookie sesi pengatur untuk SATU room. */
export function createToken(
  secret: string,
  roomId: string,
  kind: TokenKind = "admin",
  now: number = Date.now(),
): { value: string; maxAgeSeconds: number; expiresAt: number } {
  const expiresAt = now + SESSION_TTL_MS;
  return {
    value: `${expiresAt}.${sign(secret, kind, roomId, expiresAt)}`,
    maxAgeSeconds: Math.floor(SESSION_TTL_MS / 1000),
    expiresAt,
  };
}

/**
 * Memeriksa nilai cookie.
 *
 * Menolak bila: bukan string, bentuknya salah, kedaluwarsa, tanda tangannya
 * tidak cocok dengan PIN yang berlaku, ATAU token itu diterbitkan untuk room
 * lain. Mengganti PIN di server otomatis membatalkan semua token lama untuk
 * room itu, karena PIN itulah kuncinya.
 */
export function checkToken(
  secret: string,
  roomId: string,
  value: unknown,
  kind: TokenKind = "admin",
  now: number = Date.now(),
): boolean {
  if (!secret) return false;
  if (!roomId) return false;
  if (typeof value !== "string") return false;

  const separator = value.lastIndexOf(".");
  if (separator <= 0) return false;

  const expiresAt = Number(value.slice(0, separator));
  const signature = value.slice(separator + 1);

  if (!Number.isFinite(expiresAt) || expiresAt <= now) return false;

  return safeEqual(signature, sign(secret, kind, roomId, expiresAt));
}
