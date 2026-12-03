/**
 * Perhitungan `sort_order` untuk antrean.
 *
 * Dipakai BERSAMA oleh server (lib/room.ts) dan pembaruan optimistis di klien
 * (hooks/useRoomState.ts). Kalau rumusnya ditulis dua kali, urutan sementara
 * yang ditampilkan klien bisa berbeda dari hasil akhir server, dan lagu akan
 * terlihat berpindah dua kali.
 */

export const SORT_STEP = 1000;

/**
 * Ambang jarak minimum antar tetangga sebelum penomoran ulang diperlukan.
 *
 * `sort_order` bertipe double precision, dan menyisipkan berulang di antara dua
 * tetangga yang SAMA terus membelah jaraknya: 1000 -> 500 -> 250 -> ... Setelah
 * sekitar lima puluh kali, jaraknya menjadi terlalu kecil untuk diwakili dengan
 * aman dan dua lagu bisa berakhir dengan nilai identik — urutannya lalu menjadi
 * tidak menentu dan bisa berbeda antar pemuatan.
 *
 * Ambangnya dipasang jauh sebelum titik itu, sehingga penomoran ulang terjadi
 * saat masih sepenuhnya aman.
 */
export const MIN_GAP = 1e-3;

/**
 * Nilai sort_order untuk menyisipkan sebuah item di antara dua tetangga.
 *
 * Kirim `null` untuk tetangga yang tidak ada (ujung daftar).
 *
 * Mengembalikan:
 *  - angka    -> pakai nilai ini
 *  - `null`   -> tidak ada tetangga yang diketahui; urutan tidak perlu diubah
 *  - `"renumber"` -> jarak kedua tetangga sudah terlalu rapat; daftar harus
 *                    dinomori ulang lebih dulu, lalu hitung kembali
 */
export function computeInsertOrder(
  prevOrder: number | null,
  nextOrder: number | null,
): number | null | "renumber" {
  const hasPrev = prevOrder !== null && Number.isFinite(prevOrder);
  const hasNext = nextOrder !== null && Number.isFinite(nextOrder);

  if (hasPrev && hasNext) {
    if (Math.abs(nextOrder - prevOrder) < MIN_GAP) return "renumber";
    return (prevOrder + nextOrder) / 2;
  }

  if (hasPrev) return prevOrder + SORT_STEP;
  if (hasNext) return nextOrder - SORT_STEP;

  return null;
}

/** Nomor urut baru untuk penomoran ulang seluruh daftar. */
export function renumbered(index: number): number {
  return (index + 1) * SORT_STEP;
}

/**
 * Nomor urut untuk menyisipkan `count` lagu DI DEPAN semua yang sudah ada.
 *
 * Dipakai oleh "putar sekarang": lagu yang dipilih harus langsung diputar tanpa
 * menunggu, tetapi lagu yang sudah diantre orang lain TIDAK boleh hilang —
 * cukup bergeser ke belakang.
 *
 * Hasilnya MENAIK dan semuanya di bawah `minOrder`, sehingga urutan playlist
 * terjaga apa adanya. Kalau urutannya terbalik, seisi playlist akan terputar
 * dari belakang — kesalahan yang tidak kelihatan sampai ada yang
 * mendengarkannya.
 *
 * `minOrder` null berarti belum ada lagu yang menunggu, jadi mulai dari
 * SORT_STEP seperti antrean baru.
 */
export function frontInsertOrders(
  minOrder: number | null,
  count: number,
): number[] {
  if (count <= 0) return [];

  const base =
    minOrder === null || !Number.isFinite(minOrder)
      ? (count + 1) * SORT_STEP
      : minOrder;

  const orders: number[] = [];
  for (let i = 0; i < count; i += 1) {
    // i = 0 menjadi yang terjauh di bawah base, jadi lagu pertama playlist
    // tetap yang paling awal.
    orders.push(base - (count - i) * SORT_STEP);
  }
  return orders;
}
