/**
 * Siapa yang boleh menghapus sebuah pesan chat.
 *
 * Fungsi MURNI dan dipakai BERSAMA oleh klien dan server, pola yang sama dengan
 * lib/queue-permissions.ts. Kalau aturannya ditulis dua kali, tombol yang
 * tampil bisa berbeda dari yang sebenarnya diizinkan — dan perbedaan itu baru
 * ketahuan saat ada yang menekan tombolnya lalu ditolak.
 */

export type MayDeleteArgs = {
  /** clientId pengirim pesan. Bisa null untuk baris lama. */
  messageClientId: string | null | undefined;
  /** clientId orang yang sedang memakai aplikasi. */
  requestClientId: string | null | undefined;
  /** Pengatur boleh menghapus pesan siapa pun. */
  isAdmin: boolean;
};

export function mayDeleteMessage({
  messageClientId,
  requestClientId,
  isAdmin,
}: MayDeleteArgs): boolean {
  if (isAdmin) return true;

  /*
   * null DITOLAK di KEDUA sisi, dan ini bukan kehati-hatian berlebihan.
   *
   * Tanpa pemeriksaan ini, `null === null` bernilai true — sehingga setiap
   * orang yang clientId-nya belum terbaca bisa menghapus setiap pesan lama
   * yang juga tidak punya clientId. Kesalahan yang sama pernah dijaga di
   * queue-permissions.ts, dengan alasan yang persis sama.
   */
  if (!messageClientId || !requestClientId) return false;

  return messageClientId === requestClientId;
}
