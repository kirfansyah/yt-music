import type { LyricLine, Lyrics } from "./types";

/**
 * Pemilihan baris lirik yang sedang berbunyi.
 *
 * Dipisah sebagai fungsi murni agar bisa diuji tanpa browser — dan karena
 * inilah satu-satunya logika yang menentukan apakah sorotan terasa tepat.
 */

/**
 * Indeks baris yang rentang waktunya memuat `positionMs`.
 *
 * Mengembalikan -1 bila belum ada baris yang dimulai, atau bila liriknya tidak
 * bersinkron waktu.
 *
 * Memakai pencarian biner: fungsi ini dipanggil beberapa kali per detik, dan
 * lirik bisa berisi ratusan baris.
 */
export function findActiveLineIndex(
  lines: LyricLine[],
  positionMs: number,
): number {
  if (lines.length === 0) return -1;

  let low = 0;
  let high = lines.length - 1;
  let found = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const line = lines[mid];

    if (positionMs < line.startMs) {
      high = mid - 1;
    } else if (positionMs >= line.endMs) {
      // Tetap catat sebagai kandidat: baris terakhir sering punya endMs yang
      // lebih pendek dari lagunya, dan membiarkannya aktif lebih baik daripada
      // sorotan hilang di akhir lagu.
      found = mid;
      low = mid + 1;
    } else {
      return mid;
    }
  }

  return found;
}

/** Apakah liriknya punya penanda waktu, bukan sekadar teks utuh. */
export function isSynced(lyrics: Lyrics | null): boolean {
  return Boolean(lyrics && lyrics.lines.length > 0);
}

/**
 * Baris yang isinya hanya penanda instrumental (mis. "♪").
 *
 * Ditampilkan redup alih-alih sebagai teks biasa, supaya jeda musik tidak
 * terbaca sebagai lirik.
 */
export function isInstrumentalLine(text: string): boolean {
  const stripped = text.replace(/[\s♪♩♫♬·.\-–—]/g, "");
  return stripped.length === 0;
}
