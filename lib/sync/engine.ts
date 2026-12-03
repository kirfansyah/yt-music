import type { RoomState } from "../types";

/**
 * Logika sinkronisasi pemutaran — ditulis sebagai fungsi murni agar bisa
 * diuji tanpa browser maupun YouTube player.
 *
 * Gagasan dasarnya: server tidak mengirim "posisi sekarang" secara berkala.
 * Server hanya mencatat "lagu X berada di posisi P pada waktu T". Setiap
 * klien lalu menghitung sendiri posisi yang seharusnya, kapan pun ia mau,
 * tanpa perlu bertanya lagi. Realtime hanya dipakai untuk mengabari bahwa
 * catatan itu berubah (skip, pause, lagu habis).
 */

/* ------------------------------------------------------------------ */
/* Ambang koreksi                                                      */
/* ------------------------------------------------------------------ */

/**
 * Di atas ambang ini lakukan seek paksa. Seek menimbulkan jeda audio yang
 * terdengar, jadi ambangnya dibuat longgar — hanya untuk kasus benar-benar
 * meleset seperti habis buffering atau koneksi terputus.
 */
export const HARD_SEEK_THRESHOLD_MS = 1500;

/** Di bawah ambang ini jangan apa-apakan: selisihnya tidak terasa. */
export const NUDGE_THRESHOLD_MS = 300;

/** Besar perubahan kecepatan saat menyusul/menahan secara halus. */
export const NUDGE_RATE_DELTA = 0.05;

/**
 * Toleransi beda durasi sebelum sebuah pemutaran dianggap iklan.
 *
 * Dibuat 5 detik karena durasi dari hasil pencarian kadang selisih 1-2 detik
 * dari durasi video sebenarnya. Iklan selisihnya jauh lebih besar dari itu.
 */
export const AD_DURATION_TOLERANCE_MS = 5000;

/* ------------------------------------------------------------------ */
/* Perhitungan posisi                                                  */
/* ------------------------------------------------------------------ */

/**
 * Posisi lagu yang seharusnya saat ini, menurut state server.
 *
 * `serverNow` harus berasal dari createServerClock() di lib/sync/clock.ts,
 * BUKAN dari Date.now() mentah — lihat alasannya di file tersebut.
 */
export function targetPositionMs(
  state: Pick<RoomState, "is_playing" | "position_ms" | "updated_at">,
  serverNow: number,
  durationMs?: number,
): number {
  const base = state.position_ms;

  const raw = state.is_playing
    ? base + (serverNow - new Date(state.updated_at).getTime())
    : base;

  const floored = Math.max(0, raw);
  return durationMs && durationMs > 0 ? Math.min(floored, durationMs) : floored;
}

/* ------------------------------------------------------------------ */
/* Keputusan koreksi                                                   */
/* ------------------------------------------------------------------ */

export type Correction =
  | { kind: "none" }
  | { kind: "seek"; toMs: number }
  | { kind: "rate"; rate: number };

/**
 * Menentukan tindakan koreksi untuk selisih posisi saat ini.
 *
 * Bertingkat tiga supaya sinkron tanpa terdengar diperbaiki:
 *   > 1500 ms          -> seek paksa
 *   300..1500 ms       -> ubah kecepatan sedikit, lagu tetap mengalir
 *   < 300 ms           -> diamkan, dan pulihkan kecepatan ke 1.0
 *
 * `nudgeSupported` ditentukan saat runtime: tidak semua player menghormati
 * kecepatan pecahan seperti 1.05 (getAvailablePlaybackRates() hanya memuat
 * pilihan untuk UI). Bila tidak didukung, selisih menengah DIBIARKAN alih-alih
 * dipaksa seek — di kantor dengan 30 PC terpisah, selisih di bawah 1,5 detik
 * tidak terdengar, sementara seek yang terlalu sering justru mengganggu.
 *
 * `baseRate` adalah kecepatan yang DIPILIH PENGGUNA di panel suara (lokal per
 * PC). Koreksi drift MENGALIKAN di atasnya, bukan menimpanya:
 *
 *   basis 1.25x + perlu dipercepat -> 1.25 * 1.05
 *   basis 1.25x + sudah sinkron    -> kembali ke 1.25, BUKAN ke 1.0
 *
 * Tanpa ini, orang yang menyetel 1.25x akan melihat setelannya "melompat
 * sendiri" ke 1.0 dalam hitungan detik — karena koreksilah yang terakhir
 * menulis kecepatan, dan dulu ia selalu menulis 1.0 sebagai "normal".
 */
export function decideCorrection(opts: {
  targetMs: number;
  actualMs: number;
  nudgeSupported: boolean;
  currentRate: number;
  /** Kecepatan pilihan pengguna. Default 1 supaya pemanggil lama tetap benar. */
  baseRate?: number;
}): Correction {
  const base =
    typeof opts.baseRate === "number" && Number.isFinite(opts.baseRate) && opts.baseRate > 0
      ? opts.baseRate
      : 1;
  const drift = opts.targetMs - opts.actualMs;
  const magnitude = Math.abs(drift);

  if (magnitude > HARD_SEEK_THRESHOLD_MS) {
    return { kind: "seek", toMs: opts.targetMs };
  }

  if (magnitude > NUDGE_THRESHOLD_MS) {
    if (!opts.nudgeSupported) return { kind: "none" };

    // drift positif berarti klien ini TERTINGGAL, jadi perlu dipercepat.
    const factor = drift > 0 ? 1 + NUDGE_RATE_DELTA : 1 - NUDGE_RATE_DELTA;

    // Dibatasi ke rentang yang diterima player YouTube; basis 2x dikali 1.05
    // akan menghasilkan 2.1 yang ditolak begitu saja.
    const rate = Math.min(2, Math.max(0.25, base * factor));

    return opts.currentRate === rate
      ? { kind: "none" }
      : { kind: "rate", rate };
  }

  // Sudah sinkron: kembalikan ke kecepatan PILIHAN PENGGUNA, bukan ke 1.0.
  return opts.currentRate === base
    ? { kind: "none" }
    : { kind: "rate", rate: base };
}

/* ------------------------------------------------------------------ */
/* Deteksi iklan                                                       */
/* ------------------------------------------------------------------ */

/**
 * Menebak apakah player sedang memutar iklan, bukan lagunya.
 *
 * IFrame API tidak menyediakan cara resmi untuk menanyakan ini. Namun saat
 * iklan berjalan, getDuration() mengembalikan durasi IKLAN, dan getCurrentTime()
 * mengembalikan posisi di dalam iklan. Beda durasi inilah yang dipakai.
 *
 * Konsekuensinya saat iklan: koreksi drift dihentikan (kalau tidak, klien akan
 * menyeek iklan itu sendiri), lalu setelah iklan selesai klien melakukan seek
 * paksa untuk menyusul. Jadi iklan hanya membuat SATU PC tertinggal sementara.
 */
export function isLikelyAd(
  playerDurationMs: number,
  trackDurationMs: number,
): boolean {
  if (playerDurationMs <= 0 || trackDurationMs <= 0) return false;
  return (
    Math.abs(playerDurationMs - trackDurationMs) > AD_DURATION_TOLERANCE_MS
  );
}

/* ------------------------------------------------------------------ */
/* Akhir lagu                                                          */
/* ------------------------------------------------------------------ */

/** Jaring pengaman: ambang kelebihan posisi sebelum lagu dianggap habis. */
export const OVERRUN_GRACE_MS = 3000;

/**
 * Jaring pengaman bila event onStateChange(ENDED) tidak pernah datang —
 * bisa terjadi saat tab di-throttle browser atau player tersangkut.
 *
 * Aman dipanggil oleh klien mana pun karena /api/room/[id]/advance memeriksa
 * `version`: permintaan kedua dan seterusnya akan ditolak sebagai usang.
 */
export function hasOverrun(targetMs: number, durationMs: number): boolean {
  if (durationMs <= 0) return false;
  return targetMs > durationMs + OVERRUN_GRACE_MS;
}

/**
 * Apakah lagu seharusnya sudah lewat, dihitung dari state room.
 *
 * INI MEMPERBAIKI BUG NYATA, bukan merapikan.
 *
 * Sebelumnya hook memanggil `hasOverrun(target, durasi)` dengan `target` yang
 * berasal dari `targetPositionMs(state, now, durasi)` — dan fungsi itu MEMBATASI
 * hasilnya ke `durasi`. Jadi syarat `targetMs > durasi + 3000` tidak pernah bisa
 * benar, dan seluruh jaring pengaman akhir lagu adalah kode mati.
 *
 * Akibatnya: bila event ENDED dari YouTube tidak pernah datang — tab di-throttle
 * browser, atau player tersangkut — antrean berhenti dan musik mati sampai ada
 * yang menekan skip secara manual. Justru keadaan itulah yang mestinya
 * ditangani jaring pengaman ini.
 *
 * Perbaikannya ditaruh di SINI, bukan ditambal di hook, karena yang salah adalah
 * pemasangannya: `hasOverrun` sendiri benar, dan tes yang memanggilnya langsung
 * akan tetap hijau berapa kali pun bug ini terulang. Dengan posisi tak terbatas
 * dihitung di dalam fungsi ini, tesnya menguji jalur yang sebenarnya dipakai.
 *
 * Aman dipanggil klien mana pun: /api/room/[id]/advance memeriksa `version`,
 * jadi permintaan kedua dan seterusnya ditolak sebagai usang.
 */
export function shouldAdvanceOnOverrun(
  state: Pick<RoomState, "is_playing" | "position_ms" | "updated_at">,
  serverNow: number,
  durationMs: number,
): boolean {
  // Lagu yang dijeda tidak pernah "kelewat": posisinya memang berhenti.
  if (!state.is_playing) return false;

  // Tanpa argumen durasi, targetPositionMs TIDAK membatasi hasilnya — dan
  // justru nilai tak terbatas itulah yang dibutuhkan di sini.
  const unclamped = targetPositionMs(state, serverNow);
  return hasOverrun(unclamped, durationMs);
}
