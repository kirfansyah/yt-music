/**
 * Aturan wewenang antrean — dipakai BERSAMA oleh server dan klien.
 *
 * Diletakkan di modul sendiri, tanpa impor apa pun yang khusus server, supaya
 * komponen klien bisa memakainya tanpa ikut menarik klien Supabase service-role.
 *
 * Kalau aturan ini ditulis dua kali, tampilan dan penegakan bisa berbeda: tombol
 * terlihat aktif tetapi server menolak, atau sebaliknya tombol hilang padahal
 * sebenarnya boleh.
 */

/**
 * Boleh tidak seseorang mengeluarkan lagu ini dari antrean, di luar jalur
 * pengatur.
 *
 * Tiga syarat harus terpenuhi sekaligus:
 *   1. clientId peminta sama dengan pemilik lagu
 *   2. lagu belum pernah diputar
 *   3. lagu bukan yang sedang diputar
 *
 * Memakai clientId, bukan nickname: nickname dideklarasikan sendiri oleh klien,
 * jadi kepemilikan berbasis nama tidak bisa ditegakkan — cukup mengetik nama
 * orang lain. clientId adalah UUID acak di localStorage dan tidak bisa ditebak.
 */
export function mayDeleteOwnItem(opts: {
  itemClientId: string | null;
  requestClientId: string | null;
  playedAt: string | null;
  isCurrent: boolean;
}): boolean {
  const { itemClientId, requestClientId, playedAt, isCurrent } = opts;

  // Lagu lama (ditambahkan sebelum kolom kepemilikan ada) tidak punya pemilik,
  // dan clientId kosong bukan identitas. Keduanya ditolak, bukan dianggap cocok
  // — kalau tidak, null === null akan memberi semua orang akses ke lagu lama.
  if (!itemClientId || !requestClientId) return false;
  if (itemClientId !== requestClientId) return false;
  if (playedAt !== null) return false;
  if (isCurrent) return false;

  return true;
}
