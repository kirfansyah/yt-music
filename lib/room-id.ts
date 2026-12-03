/**
 * Bentuk id room yang sah.
 *
 * Sebelumnya id room sama sekali tidak divalidasi: `app/room/[roomId]/page.tsx`
 * menerima string apa pun dari URL dan `ensureRoom` membuatnya begitu saja.
 * Itu masih bisa dimaklumi ketika id room hanya menjadi kunci baris database.
 *
 * Sekarang TIDAK lagi: nama cookie sesi pengatur diturunkan dari id room
 * (`mk_admin_<roomId>`). Nama cookie tidak boleh mengandung spasi, titik koma,
 * koma, atau sama dengan, dan id yang mengandung `/` atau `..` juga ikut masuk
 * ke path URL. Jadi validasi ini adalah syarat, bukan kerapian.
 *
 * Murni dan tanpa dependensi, supaya aturannya bisa diuji langsung.
 */

/**
 * Huruf kecil, angka, dan tanda hubung. Harus diawali dan diakhiri karakter
 * alfanumerik, jadi `-kantor`, `kantor-`, dan `--` ditolak.
 *
 * Panjang 3–32 karakter: cukup pendek untuk diketik di URL, cukup panjang untuk
 * nama divisi.
 */
export const ROOM_ID_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;

export const ROOM_ID_MIN = 3;
export const ROOM_ID_MAX = 32;

/** Apakah nilai ini sah dipakai sebagai id room, apa adanya. */
export function isValidRoomId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.length < ROOM_ID_MIN || value.length > ROOM_ID_MAX) return false;
  return ROOM_ID_RE.test(value);
}

/**
 * Merapikan id yang diketik pengguna menjadi bentuk sah, atau null bila tidak
 * ada yang tersisa.
 *
 * Hanya merapikan hal yang jelas tidak disengaja — spasi di ujung dan huruf
 * besar. Karakter yang tidak sah TIDAK dibuang diam-diam: `room/../etc` yang
 * berubah menjadi `roometc` akan membuat orang mengira id-nya diterima apa
 * adanya. Lebih baik ditolak supaya pesan kesalahannya jujur.
 */
export function normalizeRoomId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().toLowerCase();
  return isValidRoomId(cleaned) ? cleaned : null;
}

/**
 * Mengubah nama room yang diketik manusia menjadi usulan id.
 *
 * Dipakai hanya sebagai SARAN di form pembuatan room — hasilnya masih bisa
 * disunting, dan tetap melewati isValidRoomId sebelum dipakai. Di sini
 * membuang karakter aneh memang yang diinginkan, karena yang diketik adalah
 * nama ("Divisi Keuangan"), bukan id.
 */
export function slugifyRoomName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, ROOM_ID_MAX)
    // Pemotongan di atas bisa menyisakan tanda hubung di ujung.
    .replace(/-+$/g, "");
}
