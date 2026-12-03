/**
 * Emoji, stiker, dan GIF untuk chat.
 *
 * Tiga sumber, sesuai permintaan — dan masing-masing punya konsekuensi yang
 * berbeda:
 *
 *   emoji   -> daftar tetap di bawah. Nol berkas, nol permintaan keluar.
 *   sticker -> berkas di public/stickers/. Disediakan pemilik aplikasi.
 *   gif     -> Tenor/Giphy. SATU-SATUNYA bagian aplikasi ini yang
 *              menghubungi pihak luar selain YouTube.
 */

/** Jenis isi pesan yang diterima. Daftar TERTUTUP. */
export const MESSAGE_KINDS = ["text", "emoji", "sticker", "gif"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export function isMessageKind(value: unknown): value is MessageKind {
  return (
    typeof value === "string" &&
    (MESSAGE_KINDS as readonly string[]).includes(value)
  );
}

/** Panjang maksimum isi pesan. */
export const MESSAGE_MAX = 500;

/**
 * Emoji pilihan untuk kantor.
 *
 * Daftar tetap, bukan seluruh set Unicode: yang dibutuhkan obrolan sambil
 * mendengarkan musik hanya segelintir, dan memuat ~1800 emoji beserta
 * kategorinya hanya menambah berat tanpa dipakai.
 */
export const EMOJI = [
  "😀", "😂", "🥹", "😍", "🤩", "😎", "🤔", "😴",
  "👍", "👎", "👏", "🙏", "🤝", "💪", "✌️", "🫶",
  "🔥", "✨", "🎉", "💯", "❤️", "🧡", "💚", "💙",
  "🎵", "🎶", "🎤", "🎧", "🥁", "🎸", "🎹", "📻",
  "☕", "🍵", "🍚", "🍜", "🍕", "🍰", "🧋", "🍫",
  "😭", "🥲", "😤", "🫠", "🤯", "🙈", "👀", "💤",
] as const;

/**
 * Host GIF yang diterima.
 *
 * INI PENGAMAN, BUKAN KERAPIAN. Tanpa daftar-putih, siapa pun bisa mengirim
 * pesan `kind: "gif"` berisi URL apa pun — dan setiap PC di room akan otomatis
 * mengunduhnya. Satu pesan cukup untuk membuat seluruh kantor menghubungi
 * alamat pilihan pengirim: jalan mudah untuk melacak alamat IP kantor, atau
 * membebani jaringannya.
 *
 * Dicocokkan pada host-nya, bukan dengan `includes()` pada seluruh URL —
 * `https://jahat.test/?x=media.tenor.com` akan lolos pemeriksaan semacam itu.
 */
export const GIF_HOSTS = [
  "media.tenor.com",
  "tenor.com",
  "c.tenor.com",
  "media.giphy.com",
  "i.giphy.com",
] as const;

export function isAllowedGifUrl(raw: unknown): boolean {
  if (typeof raw !== "string" || !raw) return false;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }

  // http: ditolak: memuat gambar tidak aman dari halaman https akan diblokir
  // browser, dan isinya bisa diubah di jalan.
  if (url.protocol !== "https:") return false;

  return (GIF_HOSTS as readonly string[]).includes(url.hostname);
}

/** Membersihkan isi pesan sesuai jenisnya; null berarti tidak diterima. */
export function sanitizeBody(kind: MessageKind, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const body = raw.trim();
  if (!body) return null;

  if (kind === "gif") return isAllowedGifUrl(body) ? body : null;

  if (kind === "emoji") {
    // Satu emoji saja. Dibatasi panjangnya karena satu emoji bisa terdiri dari
    // beberapa titik kode (varian warna kulit, ZWJ).
    return body.length <= 16 ? body : null;
  }

  if (kind === "sticker") {
    // Nama berkas saja — tanpa path, tanpa naik direktori. Nilainya ditempel ke
    // /stickers/<body>, jadi "../" di sini akan keluar dari foldernya.
    return /^[A-Za-z0-9._-]{1,64}$/.test(body) && !body.includes("..")
      ? body
      : null;
  }

  return body.slice(0, MESSAGE_MAX);
}
