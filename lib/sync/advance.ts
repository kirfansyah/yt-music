/**
 * Siapa yang memajukan antrean saat lagu habis, dan kapan.
 *
 * MASALAH YANG DISELESAIKAN:
 *
 * Dulu hanya SATU browser yang boleh memajukan antrean — "conductor", yaitu
 * peserta yang paling lama bergabung. Pembatasan itu masuk akal untuk menekan
 * beban: tanpanya, 30 PC akan mengirim 30 permintaan untuk satu lagu yang
 * habis.
 *
 * Tapi ia menciptakan satu titik gagal, dan titik itu memang sering gagal:
 * embed YouTube MENJEDA DIRINYA SENDIRI saat halaman tersembunyi. Jadi begitu
 * tab conductor ditinggal, `ENDED` tidak pernah terjadi di sana, dan antrean
 * berhenti untuk SEMUA ORANG — padahal PC lain mendengar lagunya habis.
 * Jaring pengaman berbasis posisi pun ikut mati, karena penjaganya sama.
 *
 * SOLUSINYA: semua klien boleh memajukan, tapi BERGILIRAN.
 *
 * Conductor mengirim seketika seperti dulu. Klien lain menunggu sesuai
 * urutannya, dan membatalkan niatnya begitu melihat antrean sudah maju. Jadi
 * pada keadaan normal tetap satu permintaan; saat conductor diam, PC berikutnya
 * mengambil alih dalam hitungan detik.
 *
 * Aman karena server memeriksa `expectedVersion` (lihat advanceRoom): permintaan
 * yang kalah balapan dibalas 409 dan tidak mengubah apa pun. Pembatasan ke
 * conductor memang soal BEBAN, bukan kebenaran.
 */

/** Jeda klien pertama setelah conductor. */
export const FIRST_FALLBACK_MS = 1500;

/** Jarak antar klien berikutnya. */
export const FALLBACK_STEP_MS = 500;

/** Batas atas, supaya room dengan banyak PC tidak menunggu terlalu lama. */
export const MAX_FALLBACK_MS = 8000;

/**
 * Berapa lama klien ber-rank `rank` harus menunggu sebelum memajukan antrean.
 *
 * rank 0 (conductor) -> 0 ms, persis seperti perilaku lama.
 */
export function advanceDelayMs(rank: number): number {
  if (!Number.isFinite(rank) || rank <= 0) return 0;

  const delay = FIRST_FALLBACK_MS + (Math.floor(rank) - 1) * FALLBACK_STEP_MS;
  return Math.min(delay, MAX_FALLBACK_MS);
}

/**
 * Hash kecil dan stabil untuk sebuah clientId.
 *
 * Dipakai saat daftar peserta tidak terbaca. SENGAJA bukan nilai acak: nilai
 * acak berubah di setiap render, sehingga jeda bisa bergeser di tengah
 * hitungan — dan perilakunya jadi tidak bisa diuji sama sekali.
 */
function hashRank(clientId: string): number {
  let hash = 0;
  for (let i = 0; i < clientId.length; i += 1) {
    hash = (hash * 31 + clientId.charCodeAt(i)) | 0;
  }
  // 1..8 — tidak pernah 0, karena rank 0 berarti "kirim seketika" dan itu
  // hanya milik conductor.
  return (Math.abs(hash) % 8) + 1;
}

/**
 * Urutan giliran klien ini.
 *
 * `ids` harus urutan peserta yang SUDAH ditetapkan usePresence — urutan yang
 * sama dihitung semua klien, jadi tidak ada dua klien yang mendapat giliran
 * sama.
 *
 * Klien yang tidak ada di daftar (presence belum menyatu, atau koneksinya
 * putus) TIDAK mendapat rank 0. Kalau mendapat 0, PC yang baru masuk akan
 * mengirim seketika bersama conductor — persis tabrakan yang ingin dihindari.
 */
export function participantRank(
  ids: string[],
  clientId: string | null,
): number {
  if (!clientId) return hashRank("anon");

  const index = ids.indexOf(clientId);
  if (index >= 0) return index;

  return hashRank(clientId);
}
