import type { Track } from "./types";

/**
 * Muatan seret-lepas untuk lagu.
 *
 * JENIS MIME TERSENDIRI, BUKAN `text/plain`, dan ini bukan kerapian:
 * `Queue.handleDrop` sudah membaca `text/plain` sebagai id baris antrean untuk
 * menata urutan. Kalau kartu beranda memakai jenis yang sama, lagu yang
 * dijatuhkan akan dibaca sebagai perintah memindahkan baris dengan id yang
 * tidak ada — gagal diam-diam, tanpa pesan apa pun.
 */
export const TRACK_MIME = "application/x-musik-track";

export function encodeTrack(track: Track): string {
  return JSON.stringify({
    videoId: track.videoId,
    title: track.title,
    artist: track.artist ?? "",
    album: track.album ?? null,
    durationMs: Number(track.durationMs) || 0,
    thumbnailUrl: track.thumbnailUrl ?? null,
  });
}

/**
 * Membaca muatan seret menjadi Track, atau null bila tidak masuk akal.
 *
 * TIDAK BOLEH dipercaya begitu saja: seretan bisa berasal dari halaman atau
 * aplikasi lain yang kebetulan dibuka pengguna, dan isinya apa pun. Lagu tanpa
 * `videoId` akan masuk ke antrean sebagai baris yang tidak pernah bisa
 * diputar, dan tanpa `title` akan tampil sebagai baris kosong.
 */
export function decodeTrack(raw: unknown): Track | null {
  if (typeof raw !== "string" || !raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const o = parsed as Record<string, unknown>;
  const videoId = typeof o.videoId === "string" ? o.videoId.trim() : "";
  const title = typeof o.title === "string" ? o.title.trim() : "";
  if (!videoId || !title) return null;

  return {
    videoId,
    title,
    artist: typeof o.artist === "string" ? o.artist : "",
    album: typeof o.album === "string" ? o.album : null,
    durationMs: Number(o.durationMs) || 0,
    thumbnailUrl: typeof o.thumbnailUrl === "string" ? o.thumbnailUrl : null,
  };
}

/**
 * Apakah seretan yang sedang berlangsung membawa sebuah lagu.
 *
 * Dipakai saat `dragover`, ketika `getData` memang TIDAK bisa dibaca demi
 * keamanan — tapi daftar jenisnya bisa. Itulah yang menyalakan sorotan
 * sasaran.
 */
export function isTrackDrag(transfer: DataTransfer | null): boolean {
  if (!transfer) return false;
  return Array.from(transfer.types).includes(TRACK_MIME);
}
