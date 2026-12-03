import type { PlaylistItem, QueueItem, Track } from "./types";

/**
 * Pemetaan baris database menjadi `Track`.
 *
 * Dikumpulkan di satu tempat karena pemetaan ini dibutuhkan di beberapa tempat
 * sekaligus — player bar, baris antrean, dan isi playlist — dan tiga salinan
 * yang ditulis terpisah bisa berbeda diam-diam. Kesalahannya pun tidak terlihat
 * sampai ada lagu tersimpan ke playlist dengan judul atau durasi yang keliru.
 *
 * Perhatikan penamaannya memang berubah bentuk: kolom database memakai
 * snake_case (`video_id`, `thumbnail_url`), sedangkan `Track` yang dipakai
 * klien dan InnerTube memakai camelCase.
 */

/** Antrean -> Track. */
export function trackFromQueueItem(item: QueueItem): Track {
  return {
    videoId: item.video_id,
    title: item.title,
    artist: item.artist ?? "",
    album: item.album,
    // Kolomnya `not null default 0`, tapi baris lama atau data yang belum
    // lengkap bisa mengirim null lewat JSON. Dijadikan 0, bukan dibiarkan
    // undefined: durasi undefined membuat perhitungan posisi menghasilkan NaN.
    durationMs: Number(item.duration_ms) || 0,
    thumbnailUrl: item.thumbnail_url,
  };
}

/** Isi playlist -> Track. */
export function trackFromPlaylistItem(item: PlaylistItem): Track {
  return {
    videoId: item.video_id,
    title: item.title,
    artist: item.artist ?? "",
    album: item.album,
    durationMs: Number(item.duration_ms) || 0,
    thumbnailUrl: item.thumbnail_url,
  };
}
